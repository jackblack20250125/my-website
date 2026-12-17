import type { SheetRow } from "@/types";
import { getTabletMeta } from "@/lib/utils";

interface TabletMetaBadgesProps {
  row?: SheetRow | null;
  slotFallback?: string;
  compact?: boolean;
}

/**
 * 以不同顏色區分顯示平板位置編號（青）、財產編號（紫）、設備序號（藍），無值則不顯示
 */
export default function TabletMetaBadges({
  row,
  slotFallback = "",
  compact = false,
}: TabletMetaBadgesProps) {
  const { slot, assetNo, serialNo } = getTabletMeta(row, slotFallback);
  if (!slot && !assetNo && !serialNo) return null;

  const sizeClass = compact
    ? "px-1.5 py-0.5 text-xs rounded"
    : "px-2 py-0.5 text-xs rounded-md";

  return (
    <div className="flex flex-wrap items-center gap-1.5 mt-1">
      {slot && (
        <span
          className={`${sizeClass} font-mono font-semibold bg-teal-50/95 text-teal-800 border border-teal-300/80`}
        >
          位置 {slot}
        </span>
      )}
      {assetNo && (
        <span
          className={`${sizeClass} font-mono font-semibold bg-purple-50/95 text-purple-800 border border-purple-300/80`}
        >
          財產 {assetNo}
        </span>
      )}
      {serialNo && (
        <span
          className={`${sizeClass} font-mono font-semibold bg-sky-50/95 text-sky-800 border border-sky-300/80`}
        >
          序號 {serialNo}
        </span>
      )}
    </div>
  );
}
