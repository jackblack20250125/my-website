// ★★★ 學校平板專用 Dashboard 後台 API ★★★
const CONFIG = {
  SHEET_ID: '1d55V0DpbvS-o9qjEw1LuULYzAR_JSKfVDpvlb7WbgnM',
  GOOGLE_CLIENT_ID: '262853581516-ljpub79d54dcesuoreqlk3039hdmg58a.apps.googleusercontent.com',
  ALLOWED_DOMAINS: ['lchs.kh.edu.tw'],
  SIGNATURE_FOLDER_ID: '1FhZOfTO7kTJ5eMTkNEmpArC6uvSPAUtf',

  SHEETS: {
    CART: '平板車資料',
    LOG: '駐點簽領紀錄',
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

    const auth = verifyGoogleToken_(payload.idToken);
    if (!auth.valid) {
      return jsonOut({ status: 'error', message: auth.message });
    }

    const ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);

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

    // ── Action 2：送出平板車駐點簽領 / 歸還 / 交接 ────────────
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
      let sigUrl = '';
      if (payload.signatureBase64) {
        const rawBase64 = String(payload.signatureBase64).replace(/^data:image\/\w+;base64,/, '');
        const safeName = `${now.slice(0, 10).replace(/\//g, '-')}_${cartId}_${classroom}_${teacherName}.png`;
        const blob = Utilities.newBlob(Utilities.base64Decode(rawBase64), 'image/png', safeName);
        const folder = DriveApp.getFolderById(CONFIG.SIGNATURE_FOLDER_ID);
        const file = folder.createFile(blob);
        sigUrl = file.getUrl();
      }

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

    return jsonOut({ status: 'error', message: '不支援的 action: ' + action });
  } catch (err) {
    return jsonOut({ status: 'error', message: err.toString() });
  } finally {
    lock.releaseLock();
  }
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
 * 若不在導師對照表內，從簽領紀錄由新到舊找回該信箱曾填過的姓名
 */
function lookupNameFromLogs_(ss, email) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.LOG);
  if (!sheet || sheet.getLastRow() <= 1) return '';

  const data = sheet.getDataRange().getDisplayValues();
  const headers = data[0].map((h) => String(h).trim());
  const idxEmail = headers.indexOf('驗證信箱');
  const idxName = headers.indexOf('保管導師');
  if (idxEmail === -1 || idxName === -1) return '';

  const target = email.trim().toLowerCase();
  for (let i = data.length - 1; i >= 1; i--) {
    if (String(data[i][idxEmail]).trim().toLowerCase() === target) {
      const name = String(data[i][idxName]).trim();
      if (name) return name;
    }
  }
  return '';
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

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
