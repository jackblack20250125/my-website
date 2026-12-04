import { useState, useEffect } from "react";
import {
  applyFontSize,
  getSavedFontSize,
  type FontSizeLevel,
} from "@/lib/utils";

const OPTIONS: { id: FontSizeLevel; label: string; title: string }[] = [
  { id: "sm", label: "小", title: "標準字級 (16px)" },
  { id: "md", label: "中", title: "放大好讀字級 (18px)" },
  { id: "lg", label: "大", title: "大字級 (20px)" },
  { id: "xl", label: "特大", title: "特大清晰字級 (22px)" },
];

export default function FontSizeSwitcher() {
  const [size, setSize] = useState<FontSizeLevel>(() => getSavedFontSize());

  useEffect(() => {
    applyFontSize(size);
  }, [size]);

  return (
    <div
      className="inline-flex items-center rounded-xl ios-glass-subtle p-0.5 shrink-0"
      role="group"
      aria-label="全站字級切換"
    >
      <span className="text-xs text-slate-500 font-semibold px-1.5 hidden sm:inline">
        字
      </span>
      {OPTIONS.map((opt) => {
        const active = size === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            title={opt.title}
            onClick={() => setSize(opt.id)}
            className={`px-1.5 sm:px-2 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition-all ${
              active
                ? "bg-gradient-to-r from-teal-500 to-cyan-600 text-white shadow-sm"
                : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
