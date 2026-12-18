const APP_CONFIG = {
  // 1. 學校全銜
  SCHOOL_NAME: "高雄市立路竹高級中學",

  // 2. 請在下方雙引號內貼回您的 Apps Script 網址（/exec 結尾，注意保留前後雙引號與結尾逗號）
  GAS_WEB_APP_URL: "https://script.google.com/macros/s/AKfycbxEfPcwkIGethg8F1lBLxwGSUh5jkLtFBtfGURvm1MJCSVs9WM0VJ_Dcmn8O8n4qrb4lw/exec",

  // 3. 按下對話框「確定」後的跳轉網址（留空 "" 代表直接關閉分頁或切換為已安全離開畫面；也可填入學校首頁如 "https://www.lchs.kh.edu.tw/"）
  EXIT_REDIRECT_URL: ""
};

document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll(".js-school-name").forEach(el => {
    el.textContent = APP_CONFIG.SCHOOL_NAME;
  });
  const todayStr = new Date().toLocaleDateString("zh-TW", {
    year: "numeric", month: "2-digit", day: "2-digit"
  });
  document.querySelectorAll(".js-today-date").forEach(el => {
    el.textContent = todayStr;
  });
});

async function callGasApi(payload) {
  if (!APP_CONFIG.GAS_WEB_APP_URL || APP_CONFIG.GAS_WEB_APP_URL.includes("請貼上")) {
    throw new Error("系統尚未於 assets/signature.js 設定 GAS 網頁應用程式網址");
  }
  const res = await fetch(APP_CONFIG.GAS_WEB_APP_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload)
  });
  const result = await res.json();
  if (!result.ok) {
    throw new Error(result.error || "後端處理失敗");
  }
  return result;
}

function escapeHtmlClient(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function showCompletionModal({ serialNo, timestamp, mailStatus, showMail }) {
  const existing = document.getElementById("completion-modal");
  if (existing) existing.remove();

  const mailLine = (showMail && mailStatus)
    ? `<div><strong>副本寄送：</strong>${escapeHtmlClient(mailStatus)}</div>`
    : "";

  const overlay = document.createElement("div");
  overlay.id = "completion-modal";
  overlay.className = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal-box" role="dialog" aria-modal="true">
      <div class="modal-icon">✓</div>
      <h2 class="modal-title">簽署完成並已歸檔！</h2>
      <div class="modal-info">
        <div><strong>簽署流水號：</strong><code>${escapeHtmlClient(serialNo)}</code></div>
        <div><strong>簽署時間：</strong>${escapeHtmlClient(timestamp)}</div>
        ${mailLine}
      </div>
      <button type="button" id="modal-confirm-btn" class="btn btn-primary">確定</button>
    </div>
  `;

  document.body.appendChild(overlay);
  const confirmBtn = document.getElementById("modal-confirm-btn");
  confirmBtn.focus();

  confirmBtn.addEventListener("click", () => {
    exitSignaturePage(serialNo);
  });
}

function exitSignaturePage(serialNo) {
  // 1. 若 APP_CONFIG 有設定 EXIT_REDIRECT_URL（例如學校官網首頁），直接導向離開
  if (APP_CONFIG.EXIT_REDIRECT_URL && String(APP_CONFIG.EXIT_REDIRECT_URL).trim() !== "") {
    window.location.replace(String(APP_CONFIG.EXIT_REDIRECT_URL).trim());
    return;
  }

  // 2. 嘗試直接關閉分頁
  try {
    window.open("", "_self");
    window.close();
  } catch (e) {}

  // 3. 若瀏覽器安全機制限制腳本直接關閉分頁，清空表單並切換為已安全離開畫面
  setTimeout(() => {
    window.scrollTo(0, 0);
    document.body.innerHTML = `
      <div class="container" style="margin-top: 64px;">
        <div class="card" style="text-align: center; padding: 44px 28px;">
          <div class="modal-icon">✓</div>
          <h1 style="margin-bottom: 10px;">您已安全離開簽署頁面</h1>
          <p class="subtitle" style="margin-bottom: 0;">
            簽署資料已加密歸檔（流水號：<code>${escapeHtmlClient(serialNo)}</code>）。<br>
            您現在可以直接關閉此瀏覽器分頁或視窗。
          </p>
        </div>
      </div>
    `;
  }, 150);
}

function setupSignatureForm({ formId, formType, buildPayload }) {
  const canvas = document.getElementById("signature-pad");
  const clearBtn = document.getElementById("clear-sig-btn");
  const form = document.getElementById(formId);
  const submitBtn = document.getElementById("submit-btn");
  const statusBox = document.getElementById("status-box");

  if (!canvas || !form) return;

  const ctx = canvas.getContext("2d");
  let isDrawing = false;
  let hasSignature = false;
  let strokeDistance = 0;
  let lastX = 0;
  let lastY = 0;
  let lastWidth = 0;

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    if (Math.abs(rect.width - lastWidth) < 2) return;
    lastWidth = rect.width;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = "#0f172a";
    hasSignature = false;
    strokeDistance = 0;
  }

  resizeCanvas();
  window.addEventListener("resize", resizeCanvas);

  function getPos(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  canvas.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    isDrawing = true;
    const pos = getPos(e);
    lastX = pos.x;
    lastY = pos.y;
    ctx.beginPath();
    ctx.moveTo(lastX, lastY);
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!isDrawing) return;
    e.preventDefault();
    const pos = getPos(e);
    strokeDistance += Math.hypot(pos.x - lastX, pos.y - lastY);
    if (strokeDistance > 18) hasSignature = true;
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
    lastX = pos.x;
    lastY = pos.y;
  });

  function stopDrawing() {
    if (!isDrawing) return;
    isDrawing = false;
    ctx.closePath();
  }

  canvas.addEventListener("pointerup", stopDrawing);
  canvas.addEventListener("pointercancel", stopDrawing);

  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      const dpr = window.devicePixelRatio || 1;
      ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);
      hasSignature = false;
      strokeDistance = 0;
    });
  }

  function showError(htmlMsg) {
    if (!statusBox) {
      alert(htmlMsg);
      return;
    }
    statusBox.className = "status-banner error";
    statusBox.innerHTML = htmlMsg;
    statusBox.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (statusBox) {
      statusBox.className = "status-banner";
    }

    if (!hasSignature) {
      showError("請先於下方簽名框內完成親筆手寫簽名後再送出。");
      return;
    }

    const payload = {
      ...buildPayload(form),
      formType: formType,
      signatureDataUrl: canvas.toDataURL("image/png"),
      userAgent: navigator.userAgent
    };

    submitBtn.disabled = true;
    const originalBtnText = submitBtn.textContent;
    submitBtn.textContent = "簽署資料加密傳送與產生 PDF 中，請稍候...";

    try {
      const result = await callGasApi(payload);
      form.reset();
      if (clearBtn) clearBtn.click();

      showCompletionModal({
        serialNo: result.serialNo,
        timestamp: result.timestamp,
        mailStatus: result.mailStatus,
        showMail: formType === "confidentiality"
      });
    } catch (err) {
      showError(`送出失敗：${escapeHtmlClient(err.message)}`);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = originalBtnText;
    }
  });
}