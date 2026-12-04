import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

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
