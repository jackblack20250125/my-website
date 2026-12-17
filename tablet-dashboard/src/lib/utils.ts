import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { SheetRow } from "@/types";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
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
