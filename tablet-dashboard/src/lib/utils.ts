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
