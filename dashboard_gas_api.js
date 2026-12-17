// ★★★ 學校平板專用 Dashboard 後台 API ★★★
const CONFIG = {
  SHEET_ID: '1d55V0DpbvS-o9qjEw1LuULYzAR_JSKfVDpvlb7WbgnM',
  GOOGLE_CLIENT_ID: '262853581516-ljpub79d54dcesuoreqlk3039hdmg58a.apps.googleusercontent.com',
  ALLOWED_DOMAINS: ['lchs.kh.edu.tw'],
  SIGNATURE_FOLDER_ID: '1FhZOfTO7kTJ5eMTkNEmpArC6uvSPAUtf',
  REPAIR_API_URL: 'https://script.google.com/macros/s/AKfycbx1nbtXm-RphN_o_lN6cXnome7TQztFlM8kau8aZRG4wofNmisyz9Ui34XbCRwI6Wus_g/exec',

  SHEETS: {
    TABLET: '平板資料',
    CART: '平板車資料',
    LOG: '駐點簽領紀錄',
    SINGLE_LOG: '單機借還紀錄',
    TEACHER: '班級導師對照',
  },
};

function doGet(e) {
  try {
    const ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);
    const sheetName = e && e.parameter && e.parameter.sheetName ? e.parameter.sheetName : '工作表1';

    // 禁止匿名 GET 直接讀取全校導師名單與信箱
    if (sheetName === CONFIG.SHEETS.TEACHER) {
      return jsonOut({ status: 'error', message: '此工作表受保護，請透過登入驗證讀取' });
    }

    const sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      return jsonOut({ status: 'error', message: '找不到工作表: ' + sheetName });
    }

    const data = sheet.getDataRange().getDisplayValues();
    if (data.length <= 1) {
      return jsonOut({ status: 'success', data: [] });
    }

    const headers = data[0];
    const result = [];
    for (let i = 1; i < data.length; i++) {
      const row = data[i];
      if (row.join('').trim() === '') continue;

      const obj = {};
      for (let j = 0; j < headers.length; j++) {
        const key = (headers[j] || '').toString().trim();
        if (key !== '') {
          obj[key] = (row[j] || '').toString().trim();
        }
      }
      result.push(obj);
    }

    return jsonOut({ status: 'success', data: result });
  } catch (err) {
    return jsonOut({ status: 'error', message: err.toString() });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    const payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const action = payload.action;
    const ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);

    // ── 免 OAuth 例外 A：同步報修已完成（向 repair.html 後端雙向驗證） ──
    if (action === 'syncRepairCompleted') {
      const tabletSheet = ss.getSheetByName(CONFIG.SHEETS.TABLET);
      if (!tabletSheet) {
        return jsonOut({ status: 'error', message: '找不到【平板資料】工作表' });
      }
      const tabletId = String(payload.tabletId || '').trim();
      if (!tabletId) {
        return jsonOut({ status: 'error', message: '缺少設備ID' });
      }

      const check = verifyCompletedRepairTicket_(tabletId);
      if (!check.completed) {
        return jsonOut({ status: 'error', message: check.reason || '尚未確認該設備報修已結案' });
      }

      const props = PropertiesService.getScriptProperties();
      const propKey = 'SYNC_REPAIR_' + tabletId;
      if (props.getProperty(propKey) === check.signature) {
        return jsonOut({ status: 'success', tabletId, updated: false, message: '此結案紀錄已同步過' });
      }

      const updated = markTabletStatusById_(tabletSheet, tabletId, '正常', true);
      props.setProperty(propKey, check.signature);
      return jsonOut({
        status: 'success',
        tabletId,
        updated,
        newStatus: '正常',
      });
    }

    // ── 免 OAuth 例外 B：學生 / 未登入人員報修同時標記為損壞（有傳 idToken 仍會嚴格驗證） ──
    if (action === 'markTabletDamaged') {
      let verifiedEmail = '';
      if (payload.idToken) {
        const tokenCheck = verifyGoogleToken_(payload.idToken);
        if (!tokenCheck.valid) {
          return jsonOut({ status: 'error', message: tokenCheck.message });
        }
        verifiedEmail = tokenCheck.email;
      } else {
        const reporterName = String(payload.reporterName || '').trim();
        const location = String(payload.location || '').trim();
        if (!reporterName || !location) {
          return jsonOut({ status: 'error', message: '免登入報修請提供報修人姓名／班級座號與地點' });
        }
      }

      const tabletSheet = ss.getSheetByName(CONFIG.SHEETS.TABLET);
      if (!tabletSheet) {
        return jsonOut({ status: 'error', message: '找不到【平板資料】工作表' });
      }
      const tabletId = String(payload.tabletId || '').trim();
      if (!tabletId) {
        return jsonOut({ status: 'error', message: '缺少設備ID' });
      }

      const updated = markTabletStatusById_(tabletSheet, tabletId, '損壞');
      if (!updated) {
        return jsonOut({ status: 'error', message: '在【平板資料】找不到設備ID：' + tabletId });
      }

      return jsonOut({
        status: 'success',
        tabletId,
        newStatus: '損壞',
        verifiedEmail,
      });
    }

    // ── 其餘所有寫入 / 簽領操作皆強制驗證學校 Google 身分 ──
    const auth = verifyGoogleToken_(payload.idToken);
    if (!auth.valid) {
      return jsonOut({ status: 'error', message: auth.message });
    }

    // ── Action 1：登入後查詢導師身分（若無則自動回溯歷史簽領姓名） ──
    if (action === 'verifyUser') {
      const teacher = lookupTeacher_(ss, auth.email);
      const recalledName = teacher.found ? '' : lookupNameFromLogs_(ss, auth.email);
      return jsonOut({
        status: 'success',
        user: {
          email: auth.email,
          googleName: auth.name,
          registered: teacher.found,
          recalledFromLogs: Boolean(recalledName),
          name: teacher.found ? teacher.name : (recalledName || auth.name),
          classroom: teacher.found ? teacher.classroom : '',
        },
      });
    }

    // ── Action 2：送出平板車駐點簽領 / 臨時借用 / 歸還 / 交接 ──────
    if (action === 'submitCartSign') {
      const logSheet = ss.getSheetByName(CONFIG.SHEETS.LOG);
      const cartSheet = ss.getSheetByName(CONFIG.SHEETS.CART);
      if (!logSheet || !cartSheet) {
        return jsonOut({ status: 'error', message: '找不到必要工作表，請先執行 setupClassroomCartSheets' });
      }

      const now = Utilities.formatDate(new Date(), 'GMT+8', 'yyyy/MM/dd HH:mm:ss');
      const datePrefix = Utilities.formatDate(new Date(), 'GMT+8', 'yyyyMMdd-HHmmss');
      const recordId = `SIGN-${datePrefix}`;

      const cartId = String(payload.cartId || '').trim();
      const actionType = String(payload.actionType || '領取駐點').trim();
      const classroom = String(payload.classroom || '').trim();
      const teacherName = String(payload.teacherName || auth.name).trim();

      if (!cartId || !classroom || !teacherName) {
        return jsonOut({ status: 'error', message: '缺少必要欄位（車號 / 班級 / 導師姓名）' });
      }

      // 1. 簽名檔轉存 Google Drive
      const sigUrl = saveSignaturePng_(
        payload.signatureBase64,
        `${now.slice(0, 10).replace(/\//g, '-')}_${cartId}_${classroom}_${teacherName}.png`
      );

      const rawKeyId = String(payload.keyId || '').trim();
      const safeKeyId = rawKeyId ? `'${rawKeyId}` : '';

      // 2. 寫入【駐點簽領紀錄】（對應 14 欄）
      logSheet.appendRow([
        recordId,
        now,
        actionType,
        cartId,
        safeKeyId,
        payload.keyCount || '',
        classroom,
        teacherName,
        auth.email,
        Number(payload.tabletCount || 0),
        payload.tabletSnapshot || '',
        payload.checklist || '',
        sigUrl,
        payload.note || '',
      ]);

      // 3. 同步更新【平板車資料】最新狀態（臨時借用僅寫紀錄，不覆蓋原駐點）
      if (actionType !== '臨時借用') {
        const isReturn = actionType === '學期歸還';
        const nextLocation = payload.nextLocation
          ? String(payload.nextLocation).trim()
          : (isReturn ? '資訊中心' : classroom);
        updateCartStatus_(cartSheet, cartId, {
          location: nextLocation,
          manager: isReturn ? '資訊組' : teacherName,
          status: isReturn ? '正常' : '班級駐點',
        });
      }

      return jsonOut({
        status: 'success',
        recordId,
        timestamp: now,
        verifiedEmail: auth.email,
        sigUrl,
      });
    }

    // ── Action 3：單台平板借出 / 歸還（寫紀錄 + 更新平板狀態與備註） ──
    if (action === 'submitSingleBorrow') {
      const singleSheet = ss.getSheetByName(CONFIG.SHEETS.SINGLE_LOG);
      const tabletSheet = ss.getSheetByName(CONFIG.SHEETS.TABLET);
      if (!singleSheet || !tabletSheet) {
        return jsonOut({
          status: 'error',
          message: '找不到【單機借還紀錄】或【平板資料】，請先在 GAS 執行 setupSingleBorrowModule',
        });
      }

      const items = Array.isArray(payload.items) ? payload.items : [];
      const actionType = String(payload.actionType || '單機借出').trim();
      const borrowerName = String(payload.borrowerName || auth.name).trim();
      const classroom = String(payload.classroom || '').trim();
      const dueDate = String(payload.dueDate || '').trim();
      const note = String(payload.note || '').trim();

      if (items.length === 0 || !borrowerName || !classroom) {
        return jsonOut({ status: 'error', message: '請至少選擇 1 台平板並填寫姓名與使用班級' });
      }

      const now = Utilities.formatDate(new Date(), 'GMT+8', 'yyyy/MM/dd HH:mm:ss');
      const datePrefix = Utilities.formatDate(new Date(), 'GMT+8', 'yyyyMMdd-HHmmss');
      const batchId = `ONE-${datePrefix}`;

      const sigUrl = saveSignaturePng_(
        payload.signatureBase64,
        `${now.slice(0, 10).replace(/\//g, '-')}_SINGLE_${actionType}_${borrowerName}.png`
      );

      // 逐台寫入【單機借還紀錄】並準備批次更新【平板資料】
      const tabletIds = [];
      items.forEach((item, idx) => {
        const tid = String(item.tabletId || '').trim();
        const cid = String(item.cartId || '').trim();
        const rawSlot = String(item.slot || '').trim();
        const safeSlot = rawSlot ? `'${rawSlot}` : '';
        if (!tid) return;

        tabletIds.push(tid);
        const recId = items.length > 1 ? `${batchId}-${idx + 1}` : batchId;
        singleSheet.appendRow([
          recId,
          now,
          actionType,
          tid,
          cid,
          safeSlot,
          borrowerName,
          auth.email,
          classroom,
          dueDate,
          sigUrl,
          note,
        ]);
      });

      const isBorrow = actionType === '單機借出';
      const shortTime = now.slice(5, 16);
      const borrowMemo = `[外借] ${borrowerName} (${classroom}) · ${shortTime}${dueDate ? ` · 預還 ${dueDate}` : ''}${isBorrow && note ? ` · ${note}` : ''}`;

      updateTabletBorrowStatus_(tabletSheet, tabletIds, {
        isBorrow,
        borrowMemo,
        returnNote: note,
      });

      return jsonOut({
        status: 'success',
        recordId: batchId,
        timestamp: now,
        verifiedEmail: auth.email,
        sigUrl,
        count: tabletIds.length,
      });
    }

    // ── Action 4：人工確認修復完成，將【平板資料】設備狀態恢復為「正常」 ──
    if (action === 'restoreTabletNormal') {
      const tabletSheet = ss.getSheetByName(CONFIG.SHEETS.TABLET);
      if (!tabletSheet) {
        return jsonOut({ status: 'error', message: '找不到【平板資料】工作表' });
      }
      const tabletId = String(payload.tabletId || '').trim();
      if (!tabletId) {
        return jsonOut({ status: 'error', message: '缺少設備ID' });
      }

      const updated = markTabletStatusById_(tabletSheet, tabletId, '正常');
      if (!updated) {
        return jsonOut({ status: 'error', message: '在【平板資料】找不到設備ID：' + tabletId });
      }

      return jsonOut({
        status: 'success',
        tabletId,
        newStatus: '正常',
        verifiedEmail: auth.email,
      });
    }

    return jsonOut({ status: 'error', message: '不支援的 action: ' + action });
  } catch (err) {
    return jsonOut({ status: 'error', message: err.toString() });
  } finally {
    lock.releaseLock();
  }
}

function saveSignaturePng_(signatureBase64, fileName) {
  if (!signatureBase64) return '';
  const rawBase64 = String(signatureBase64).replace(/^data:image\/\w+;base64,/, '');
  const blob = Utilities.newBlob(Utilities.base64Decode(rawBase64), 'image/png', fileName);
  const folder = DriveApp.getFolderById(CONFIG.SIGNATURE_FOLDER_ID);
  const file = folder.createFile(blob);
  return file.getUrl();
}

function verifyGoogleToken_(idToken) {
  if (!idToken) return { valid: false, message: '缺少 Google 登入憑證' };

  const res = UrlFetchApp.fetch(
    'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken),
    { muteHttpExceptions: true }
  );
  if (res.getResponseCode() !== 200) {
    return { valid: false, message: 'Google 登入憑證無效或已過期，請重新登入' };
  }

  const info = JSON.parse(res.getContentText());
  if (info.aud !== CONFIG.GOOGLE_CLIENT_ID) {
    return { valid: false, message: 'OAuth Client ID 不符' };
  }
  if (String(info.email_verified) !== 'true') {
    return { valid: false, message: '此 Google 信箱尚未完成驗證' };
  }
  if (CONFIG.ALLOWED_DOMAINS.length > 0 && !CONFIG.ALLOWED_DOMAINS.includes(info.hd)) {
    return {
      valid: false,
      message: `請使用學校帳號 (${CONFIG.ALLOWED_DOMAINS.join(' / ')}) 登入`,
    };
  }

  return { valid: true, email: String(info.email).toLowerCase(), name: info.name || '' };
}

function lookupTeacher_(ss, email) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.TEACHER);
  if (!sheet || sheet.getLastRow() <= 1) return { found: false };

  const data = sheet.getDataRange().getDisplayValues();
  const headers = data[0].map((h) => String(h).trim());
  const idxEmail = headers.indexOf('信箱');
  const idxName = headers.indexOf('姓名');
  const idxClass = headers.indexOf('班級');
  if (idxEmail === -1) return { found: false };

  const target = email.trim().toLowerCase();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][idxEmail]).trim().toLowerCase() === target) {
      return {
        found: true,
        name: idxName !== -1 ? String(data[i][idxName]).trim() : '',
        classroom: idxClass !== -1 ? String(data[i][idxClass]).trim() : '',
      };
    }
  }
  return { found: false };
}

/**
 * 若不在導師對照表內，從簽領紀錄與單機借還紀錄由新到舊找回曾填過的姓名
 */
function lookupNameFromLogs_(ss, email) {
  const target = email.trim().toLowerCase();
  const sources = [
    { name: CONFIG.SHEETS.SINGLE_LOG, nameCol: '借用人' },
    { name: CONFIG.SHEETS.LOG, nameCol: '保管導師' },
  ];

  for (const src of sources) {
    const sheet = ss.getSheetByName(src.name);
    if (!sheet || sheet.getLastRow() <= 1) continue;
    const data = sheet.getDataRange().getDisplayValues();
    const headers = data[0].map((h) => String(h).trim());
    const idxEmail = headers.indexOf('驗證信箱');
    const idxName = headers.indexOf(src.nameCol);
    if (idxEmail === -1 || idxName === -1) continue;

    for (let i = data.length - 1; i >= 1; i--) {
      if (String(data[i][idxEmail]).trim().toLowerCase() === target) {
        const name = String(data[i][idxName]).trim();
        if (name) return name;
      }
    }
  }
  return '';
}

function updateCartStatus_(cartSheet, cartId, updates) {
  const data = cartSheet.getDataRange().getDisplayValues();
  if (data.length <= 1) return;

  const headers = data[0].map((h) => String(h).trim());
  const idxId = headers.indexOf('平板車ID編號');
  const idxLoc = headers.indexOf('所在位置');
  const idxMgr = headers.indexOf('管理者');
  const idxStatus = headers.indexOf('狀態');
  if (idxId === -1) return;

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][idxId]).trim() === cartId) {
      const rowNum = i + 1;
      if (idxLoc !== -1) cartSheet.getRange(rowNum, idxLoc + 1).setValue(updates.location);
      if (idxMgr !== -1) cartSheet.getRange(rowNum, idxMgr + 1).setValue(updates.manager);
      if (idxStatus !== -1) cartSheet.getRange(rowNum, idxStatus + 1).setValue(updates.status);
      break;
    }
  }
}

/**
 * 同步更新【平板資料】設備狀態與【外借備註】（不動原本的【備註】、平板車ID 與 平板位置編號）
 */
function updateTabletBorrowStatus_(tabletSheet, tabletIds, opts) {
  const data = tabletSheet.getDataRange().getDisplayValues();
  if (data.length <= 1) return;

  const headers = data[0].map((h) => String(h).trim());
  const idxId = headers.indexOf('設備ID');
  const idxStatus = headers.indexOf('設備狀態');
  const idxBorrowNote = headers.indexOf('外借備註');
  if (idxId === -1 || idxStatus === -1) return;
  if (idxBorrowNote === -1) {
    throw new Error('【平板資料】缺少「外借備註」欄位，已中止更新以保護原本的「備註」欄位');
  }

  const targetSet = new Set(tabletIds.map((id) => String(id).trim()));

  for (let i = 1; i < data.length; i++) {
    const rowId = String(data[i][idxId]).trim();
    if (!targetSet.has(rowId)) continue;

    const rowNum = i + 1;
    tabletSheet.getRange(rowNum, idxStatus + 1).setValue(opts.isBorrow ? '外借中' : '正常');

    const nextBorrowNote = opts.isBorrow
      ? opts.borrowMemo
      : (opts.returnNote ? `[歸還備註] ${opts.returnNote}` : '');
    tabletSheet.getRange(rowNum, idxBorrowNote + 1).setValue(nextBorrowNote);
  }
}

/**
 * 依設備ID更新【平板資料】的設備狀態（issueOnly=true 時僅當原狀態為損壞/維修/故障/缺機才更新）
 */
function markTabletStatusById_(tabletSheet, tabletId, nextStatus, issueOnly) {
  const data = tabletSheet.getDataRange().getDisplayValues();
  if (data.length <= 1) return false;

  const headers = data[0].map((h) => String(h).trim());
  const idxId = headers.indexOf('設備ID');
  const idxStatus = headers.indexOf('設備狀態');
  if (idxId === -1 || idxStatus === -1) return false;

  const targetId = String(tabletId).trim();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][idxId]).trim() !== targetId) continue;
    if (issueOnly) {
      const cur = String(data[i][idxStatus]).trim();
      if (!/維修|報廢|損壞|故障|缺機/.test(cur)) return false;
    }
    tabletSheet.getRange(i + 1, idxStatus + 1).setValue(nextStatus);
    return true;
  }
  return false;
}

/**
 * 向 repair.html API 驗證該平板是否確有已結案且無未結案中的報修單
 */
function verifyCompletedRepairTicket_(tabletId) {
  const res = UrlFetchApp.fetch(
    CONFIG.REPAIR_API_URL + '?action=getRepairs',
    { muteHttpExceptions: true }
  );
  if (res.getResponseCode() !== 200) {
    return { completed: false, reason: '無法連線報修系統驗證結案狀態' };
  }
  const json = JSON.parse(res.getContentText() || '{}');
  const list = Array.isArray(json.data) ? json.data : [];

  const targetId = String(tabletId).trim();
  let completedCount = 0;
  let pendingCount = 0;
  let latestMarker = '';

  list.forEach((item) => {
    const desc = String(item.desc || '');
    const m = desc.match(/\[平板報修\][\s\S]*?設備ID：\s*([^｜|\n\r]+)/);
    const parsedId = m ? m[1].trim() : '';
    if (parsedId !== targetId) return;

    const st = String(item.status || '').trim();
    if (st === '已完成') {
      completedCount++;
      if (!latestMarker) {
        latestMarker = `${item.finishTime || ''}|${item.time || ''}`;
      }
    } else if (st === '報修中' || st === '處理中') {
      pendingCount++;
    }
  });

  if (completedCount === 0) {
    return { completed: false, reason: '報修系統查無此設備的已完成紀錄' };
  }
  if (pendingCount > 0) {
    return { completed: false, reason: '報修系統仍有尚未結案的維修單' };
  }
  return {
    completed: true,
    signature: `${completedCount}|${latestMarker}`,
  };
}

/**
 * 一次性初始化（可重複執行）：
 * 1. 建立【單機借還紀錄】工作表
 * 2. 在【平板車資料】新增「單機外借」跨表自動統計欄
 * 3. 為【平板資料】與【平板車資料】設定條件式格式自動變色規則
 */
function setupSingleBorrowModule() {
  const ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);

  // 1. 建立【單機借還紀錄】工作表
  const singleHeaders = [
    '紀錄ID',
    '借還時間',
    '動作類型',
    '設備ID',
    '所屬平板車ID',
    '位置編號',
    '借用人',
    '驗證信箱',
    '班級用途',
    '預計歸還',
    '簽名檔連結',
    '備註',
  ];
  const singleWidths = [165, 160, 105, 110, 110, 95, 110, 220, 130, 120, 250, 220];

  let singleSheet = ss.getSheetByName(CONFIG.SHEETS.SINGLE_LOG);
  if (!singleSheet) {
    singleSheet = ss.insertSheet(CONFIG.SHEETS.SINGLE_LOG);
  }
  if (singleSheet.getLastRow() === 0) {
    if (singleSheet.getMaxColumns() > singleHeaders.length) {
      singleSheet.deleteColumns(singleHeaders.length + 1, singleSheet.getMaxColumns() - singleHeaders.length);
    } else if (singleSheet.getMaxColumns() < singleHeaders.length) {
      singleSheet.insertColumnsAfter(singleSheet.getMaxColumns(), singleHeaders.length - singleSheet.getMaxColumns());
    }
    singleSheet
      .getRange(1, 1, 1, singleHeaders.length)
      .setValues([singleHeaders])
      .setBackground('#b45309')
      .setFontColor('#ffffff')
      .setFontWeight('bold')
      .setHorizontalAlignment('center')
      .setVerticalAlignment('middle');
    singleSheet.setRowHeight(1, 34);
    singleSheet.setFrozenRows(1);
    singleWidths.forEach((w, idx) => singleSheet.setColumnWidth(idx + 1, w));

    const dataRows = singleSheet.getMaxRows() - 1;
    const rule = SpreadsheetApp.newDataValidation()
      .requireValueInList(['單機借出', '單機歸還'], true)
      .setAllowInvalid(false)
      .build();
    singleSheet.getRange(2, 3, dataRows, 1).setDataValidation(rule);
    singleSheet.getRange(2, 2, dataRows, 1).setNumberFormat('yyyy/mm/dd hh:mm:ss');
  }

  // 2. 取得【平板資料】欄位字母並設定變色條件式格式
  const tabletSheet = ss.getSheetByName(CONFIG.SHEETS.TABLET);
  const cartSheet = ss.getSheetByName(CONFIG.SHEETS.CART);
  if (!tabletSheet || !cartSheet) {
    throw new Error('找不到【平板資料】或【平板車資料】工作表');
  }

  const tabletHeaders = tabletSheet.getRange(1, 1, 1, tabletSheet.getLastColumn()).getDisplayValues()[0].map((h) => String(h).trim());
  const tCartColIdx = tabletHeaders.indexOf('平板車ID');
  const tStatusColIdx = tabletHeaders.indexOf('設備狀態');
  if (tCartColIdx === -1 || tStatusColIdx === -1) {
    throw new Error('【平板資料】缺少 平板車ID 或 設備狀態 欄位');
  }
  const tCartColLetter = colToLetter_(tCartColIdx + 1);
  const tStatusColLetter = colToLetter_(tStatusColIdx + 1);

  const tabletRange = tabletSheet.getRange(2, 1, Math.max(tabletSheet.getMaxRows() - 1, 1), tabletSheet.getLastColumn());
  const borrowFormula = `=REGEXMATCH($${tStatusColLetter}2, "外借|借出")`;
  const issueFormula = `=REGEXMATCH($${tStatusColLetter}2, "缺機|損壞|故障|維修")`;

  applyConditionalRules_(tabletSheet, [
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied(borrowFormula)
      .setBackground('#fef3c7')
      .setFontColor('#9a3412')
      .setBold(true)
      .setRanges([tabletRange])
      .build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied(issueFormula)
      .setBackground('#ffe4e6')
      .setFontColor('#9f1239')
      .setRanges([tabletRange])
      .build(),
  ], [borrowFormula, issueFormula]);

  // 3. 在【平板車資料】新增/更新「單機外借」連動公式欄與變色規則（含特殊記事/記事變色）
  const cartHeaders = cartSheet.getRange(1, 1, 1, cartSheet.getLastColumn()).getDisplayValues()[0].map((h) => String(h).trim());
  const cIdColIdx = cartHeaders.indexOf('平板車ID編號');
  if (cIdColIdx === -1) {
    throw new Error('【平板車資料】缺少 平板車ID編號 欄位');
  }
  const cIdColLetter = colToLetter_(cIdColIdx + 1);

  let cLoanColIdx = cartHeaders.indexOf('單機外借');
  if (cLoanColIdx === -1) {
    cLoanColIdx = cartSheet.getLastColumn();
    cartSheet.insertColumnAfter(cLoanColIdx);
    const headerCell = cartSheet.getRange(1, cLoanColIdx + 1);
    headerCell.setValue('單機外借').setFontWeight('bold').setHorizontalAlignment('center');
    cartSheet.setColumnWidth(cLoanColIdx + 1, 125);
  }
  const cLoanColLetter = colToLetter_(cLoanColIdx + 1);

  // 清除該欄舊值後寫入自動延伸的 MAP + COUNTIFS 公式
  const clearRows = Math.max(cartSheet.getMaxRows() - 1, 1);
  cartSheet.getRange(2, cLoanColIdx + 1, clearRows, 1).clearContent();
  const mapFormula = `=MAP(${cIdColLetter}2:${cIdColLetter}, LAMBDA(id, IF(id="", "", IF(COUNTIFS('${CONFIG.SHEETS.TABLET}'!$${tCartColLetter}:$${tCartColLetter}, id, '${CONFIG.SHEETS.TABLET}'!$${tStatusColLetter}:$${tStatusColLetter}, "*外借*")>0, "外借中 " & COUNTIFS('${CONFIG.SHEETS.TABLET}'!$${tCartColLetter}:$${tCartColLetter}, id, '${CONFIG.SHEETS.TABLET}'!$${tStatusColLetter}:$${tStatusColLetter}, "*外借*") & " 台", ""))))`;
  cartSheet.getRange(2, cLoanColIdx + 1).setFormula(mapFormula);

  const cartRange = cartSheet.getRange(2, 1, clearRows, cartSheet.getLastColumn());
  const cartLoanFormula = `=$${cLoanColLetter}2<>""`;
  const cartRules = [
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied(cartLoanFormula)
      .setBackground('#ffedd5')
      .setFontColor('#9a3412')
      .setBold(true)
      .setRanges([cartRange])
      .build(),
  ];
  const managedCartFormulas = [cartLoanFormula];

  // 支援【特殊記事】或舊欄名【記事】有填寫資料時整列變玫瑰紅
  let cSpecialIdx = cartHeaders.indexOf('特殊記事');
  if (cSpecialIdx === -1) {
    cSpecialIdx = cartHeaders.indexOf('記事');
  }
  if (cSpecialIdx !== -1) {
    const cSpecialLetter = colToLetter_(cSpecialIdx + 1);
    const cartSpecialFormula = `=TRIM($${cSpecialLetter}2)<>""`;
    cartRules.unshift(
      SpreadsheetApp.newConditionalFormatRule()
        .whenFormulaSatisfied(cartSpecialFormula)
        .setBackground('#ffe4e6')
        .setFontColor('#9f1239')
        .setBold(true)
        .setRanges([cartRange])
        .build()
    );
    managedCartFormulas.push(cartSpecialFormula);
  }

  applyConditionalRules_(cartSheet, cartRules, managedCartFormulas);

  Logger.log('單機借還模組與條件式格式變色規則初始化完成');
}

function applyConditionalRules_(sheet, newRules, managedFormulas) {
  const existing = sheet.getConditionalFormatRules().filter((r) => {
    const cond = r.getBooleanCondition();
    if (!cond) return true;
    const vals = cond.getCriteriaValues() || [];
    return !vals.some((v) => managedFormulas.includes(String(v)));
  });
  // 新規則置於最前優先權最高
  sheet.setConditionalFormatRules([...newRules, ...existing]);
}

function colToLetter_(colNum) {
  let letter = '';
  let n = colNum;
  while (n > 0) {
    const mod = (n - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    n = Math.floor((n - mod) / 26);
  }
  return letter;
}

/**
 * 一次性更新：替【駐點簽領紀錄】C 欄下拉選單補入「臨時借用」
 */
function upgradeActionTypeValidation() {
  const ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  const sheet = ss.getSheetByName(CONFIG.SHEETS.LOG);
  if (!sheet) return;
  const dataRows = sheet.getMaxRows() - 1;
  const rule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['領取駐點', '臨時借用', '學期歸還', '異動交接'], true)
    .setAllowInvalid(false)
    .build();
  sheet.getRange(2, 3, dataRows, 1).setDataValidation(rule);
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
