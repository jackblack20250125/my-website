import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { SheetRow, VerifiedUser } from "@/types";

const VERIFIED_SESSION_KEY = "tablet_dashboard_verified_user";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * 判斷設備狀態是否為外借／借出使用中
 */
export function isBorrowedStatus(status: unknown): boolean {
  const s = String(status ?? "");
  return s.includes("外借") || s.includes("借出") || s.includes("出借");
}

/**
 * 判斷設備狀態是否為異常 / 損壞 / 維修中
 */
export function isIssueStatus(status: unknown): boolean {
  const s = String(status ?? "");
  return (
    s.includes("維修") ||
    s.includes("報廢") ||
    s.includes("故障") ||
    s.includes("損壞") ||
    s.includes("缺機")
  );
}

/**
 * 檢查 Google ID Token JWT 是否仍在有效時間內（預留 60 秒緩衝）
 */
export function isGoogleTokenAlive(idToken: string): boolean {
  try {
    const part = idToken.split(".")[1];
    if (!part) return false;
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(atob(base64)) as { exp?: number };
    return typeof json.exp === "number" && json.exp > Date.now() / 1000 + 60;
  } catch {
    return false;
  }
}

export function saveVerifiedSession(user: VerifiedUser) {
  try {
    sessionStorage.setItem(VERIFIED_SESSION_KEY, JSON.stringify(user));
  } catch {
    // 忽略無痕模式或儲存限制
  }
}

export function loadVerifiedSession(): VerifiedUser | null {
  try {
    const raw = sessionStorage.getItem(VERIFIED_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as VerifiedUser;
    if (parsed?.idToken && isGoogleTokenAlive(parsed.idToken)) {
      return parsed;
    }
    sessionStorage.removeItem(VERIFIED_SESSION_KEY);
  } catch {
    // 忽略損毀資料
  }
  return null;
}

export function clearVerifiedSession() {
  try {
    sessionStorage.removeItem(VERIFIED_SESSION_KEY);
  } catch {
    // 忽略儲存限制
  }
}

/**
 * 從報修紀錄 desc 解析 `[平板報修] 設備ID：...`
 */
export function parseTabletIdFromRepairDesc(desc: unknown): string {
  const m = String(desc ?? "").match(/\[平板報修\][\s\S]*?設備ID：\s*([^｜|\n\r]+)/);
  return m ? m[1].trim() : "";
}

/**
 * 標準化紀錄的審核狀態（舊紀錄未填視為「待審核」）
 */
export function normalizeAuditStatus(raw: unknown): "待審核" | "已審核" | "異常退回" {
  const s = String(raw ?? "").trim();
  if (s === "已審核") return "已審核";
  if (s === "異常退回") return "異常退回";
  return "待審核";
}

/**
 * 保留鑰匙編號前導零（試算表數字欄位常將 007、051 轉成 7、51，統一補齊至 3 碼）
 */
export function formatKeyId(val: unknown): string {
  const s = String(val ?? "").trim();
  if (!s) return "";
  return /^\d+$/.test(s) ? s.padStart(3, "0") : s;
}

/**
 * 擷取平板之位置編號、財產編號與設備序號
 */
export function getTabletMeta(row?: SheetRow | null, slotFallback = "") {
  const slot = String(row?.["平板位置編號"] ?? slotFallback ?? "").trim();
  const assetNo = String(row?.["財產編號"] ?? "").trim();
  const serialNo = String(row?.["設備序號"] ?? "").trim();
  return { slot, assetNo, serialNo };
}

/**
 * 組合單台平板完整識別文字（供簽領收據與搜尋比對使用）
 */
export function formatTabletSummary(row: SheetRow): string {
  const id = String(row["設備ID"] || "").trim();
  const { slot, assetNo, serialNo } = getTabletMeta(row);
  const parts = [
    slot ? `位置 ${slot}` : "",
    assetNo ? `財產 ${assetNo}` : "",
    serialNo ? `序號 ${serialNo}` : "",
  ].filter(Boolean);
  return parts.length > 0 ? `${id}（${parts.join("｜")}）` : id;
}

export type FontSizeLevel = "sm" | "md" | "lg" | "xl";

const FONT_SIZE_STORAGE_KEY = "tablet_dashboard_font_size";

export function getSavedFontSize(): FontSizeLevel {
  try {
    const saved = localStorage.getItem(FONT_SIZE_STORAGE_KEY);
    if (saved === "sm" || saved === "md" || saved === "lg" || saved === "xl") {
      return saved;
    }
  } catch {
    // 忽略無痕模式或儲存限制
  }
  return "md";
}

export function applyFontSize(level: FontSizeLevel) {
  document.documentElement.dataset.fontSize = level;
  try {
    localStorage.setItem(FONT_SIZE_STORAGE_KEY, level);
  } catch {
    // 忽略儲存限制
  }
}
