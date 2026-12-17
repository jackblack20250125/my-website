import { useState, useMemo, useRef } from "react";
import { QRCodeCanvas } from "qrcode.react";
import type { SheetRow } from "@/types";
import { getTabletMeta } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { QrCode, Copy, Check, Download } from "lucide-react";

interface SingleBorrowQrDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cartData: SheetRow[];
  tabletData: SheetRow[];
  initialCartId?: string;
  initialTabletId?: string;
}

function SingleBorrowQrBody({
  cartData,
  tabletData,
  initialCartId = "",
  initialTabletId = "",
}: Omit<SingleBorrowQrDialogProps, "open" | "onOpenChange">) {
  const [scope, setScope] = useState<"global" | "cart" | "tablet">(() =>
    initialTabletId ? "tablet" : initialCartId ? "cart" : "global"
  );
  const [selectedCartId, setSelectedCartId] = useState(() => {
    if (initialTabletId) {
      const row = tabletData.find(
        (t) => String(t["設備ID"] || "").trim() === initialTabletId.trim()
      );
      return String(row?.["平板車ID"] || initialCartId || "").trim();
    }
    if (initialCartId) return initialCartId;
    return cartData.length > 0 ? String(cartData[0]["平板車ID編號"] || "") : "";
  });
  const [selectedTabletId, setSelectedTabletId] = useState(() => {
    if (initialTabletId) return initialTabletId;
    if (initialCartId) return "";
    return tabletData.length > 0 ? String(tabletData[0]["設備ID"] || "") : "";
  });
  const [copied, setCopied] = useState(false);
  const qrWrapRef = useRef<HTMLDivElement | null>(null);

  const sortedTablets = useMemo(() => {
    return [...tabletData].sort((a, b) => {
      const ca = String(a["平板車ID"] || "").trim();
      const cb = String(b["平板車ID"] || "").trim();
      if (ca !== cb) return ca.localeCompare(cb, "zh-TW", { numeric: true });
      const sa = String(a["平板位置編號"] || "").trim();
      const sb = String(b["平板位置編號"] || "").trim();
      if (sa && sb) return sa.localeCompare(sb, "zh-TW", { numeric: true });
      return String(a["設備ID"] || "").localeCompare(
        String(b["設備ID"] || ""),
        "zh-TW",
        { numeric: true }
      );
    });
  }, [tabletData]);

  const targetTablet = useMemo(() => {
    if (scope !== "tablet" || !selectedTabletId) return null;
    return (
      tabletData.find(
        (t) => String(t["設備ID"] || "").trim() === selectedTabletId.trim()
      ) || null
    );
  }, [scope, selectedTabletId, tabletData]);

  const qrUrl = useMemo(() => {
    const base = `${window.location.origin}${window.location.pathname}`;
    const params = new URLSearchParams({ mode: "single" });
    if (scope === "cart" && selectedCartId) {
      params.set("cart", selectedCartId);
    } else if (scope === "tablet" && selectedTabletId) {
      const cid = String(
        targetTablet?.["平板車ID"] || selectedCartId || ""
      ).trim();
      if (cid) params.set("cart", cid);
      params.set("tablet", selectedTabletId);
    }
    return `${base}?${params.toString()}`;
  }, [scope, selectedCartId, selectedTabletId, targetTablet]);

  const stickerTitle = useMemo(() => {
    if (scope === "cart" && selectedCartId) {
      return `平板車 ${selectedCartId} · 單機借還`;
    }
    if (scope === "tablet" && selectedTabletId) {
      const cid = String(targetTablet?.["平板車ID"] || "").trim();
      const { slot } = getTabletMeta(targetTablet);
      return [
        cid ? `${cid}車` : "",
        slot ? `#${slot}` : "",
        selectedTabletId,
      ]
        .filter(Boolean)
        .join(" · ");
    }
    return "單機平板借出 / 歸還";
  }, [scope, selectedCartId, selectedTabletId, targetTablet]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(qrUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // 忽略瀏覽器剪貼簿限制
    }
  };

  const handleDownload = () => {
    const srcCanvas = qrWrapRef.current?.querySelector("canvas");
    if (!srcCanvas) return;

    const pad = 28;
    const footerH = 68;
    const out = document.createElement("canvas");
    out.width = srcCanvas.width + pad * 2;
    out.height = srcCanvas.height + pad * 2 + footerH;

    const ctx = out.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(srcCanvas, pad, pad);

    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 18px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(stickerTitle, out.width / 2, srcCanvas.height + pad + 30);

    ctx.fillStyle = "#b45309";
    ctx.font = "13px sans-serif";
    ctx.fillText(
      "手機／平板掃描，即可線上簽名借用或歸還",
      out.width / 2,
      srcCanvas.height + pad + 54
    );

    const a = document.createElement("a");
    a.href = out.toDataURL("image/png");
    const suffix =
      scope === "tablet" && selectedTabletId
        ? selectedTabletId
        : scope === "cart" && selectedCartId
        ? `CART_${selectedCartId}`
        : "SINGLE";
    a.download = `QR_${suffix}.png`;
    a.click();
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 text-xs">
        {[
          { id: "global" as const, label: "通用入口" },
          { id: "cart" as const, label: "指定平板車" },
          { id: "tablet" as const, label: "指定單台平板" },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setCopied(false);
              setScope(item.id);
              if (item.id === "tablet" && !selectedTabletId && sortedTablets.length > 0) {
                setSelectedTabletId(String(sortedTablets[0]["設備ID"] || ""));
              }
            }}
            className={`py-1.5 rounded-lg font-semibold transition-all ${
              scope === item.id
                ? "bg-amber-500 text-white shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {scope === "cart" && (
        <Select
          value={selectedCartId}
          onValueChange={(v) => {
            setCopied(false);
            setSelectedCartId(v);
          }}
        >
          <SelectTrigger className="h-9 text-xs sm:text-sm">
            <SelectValue placeholder="請選擇平板車" />
          </SelectTrigger>
          <SelectContent>
            {cartData.map((c) => {
              const id = String(c["平板車ID編號"] || "");
              return (
                <SelectItem key={c._rowId || id} value={id} className="text-xs sm:text-sm">
                  {id}（{c["所在位置"] || "未填寫"}）
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>
      )}

      {scope === "tablet" && (
        <Select
          value={selectedTabletId}
          onValueChange={(v) => {
            setCopied(false);
            setSelectedTabletId(v);
          }}
        >
          <SelectTrigger className="h-9 text-xs sm:text-sm">
            <SelectValue placeholder="請選擇單台平板" />
          </SelectTrigger>
          <SelectContent className="max-h-64">
            {sortedTablets.map((t) => {
              const tid = String(t["設備ID"] || "").trim();
              const cid = String(t["平板車ID"] || "").trim();
              const { slot } = getTabletMeta(t);
              return (
                <SelectItem key={t._rowId || tid} value={tid} className="text-xs sm:text-sm">
                  {cid ? `${cid}車` : "未歸屬"}
                  {slot ? ` #${slot}` : ""} · {tid}
                  {t["型號"] ? `（${t["型號"]}）` : ""}
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>
      )}

      <div className="flex flex-col items-center space-y-3 py-1">
        <div
          ref={qrWrapRef}
          className="p-4 bg-white border border-slate-200 rounded-xl shadow-sm"
        >
          <QRCodeCanvas
            value={qrUrl}
            size={210}
            level="M"
            includeMargin={false}
          />
        </div>

        <div className="text-xs font-semibold text-slate-700 text-center">
          {stickerTitle}
        </div>

        <div className="w-full text-xs font-mono text-slate-500 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-2 break-all">
          {qrUrl}
        </div>

        <div className="flex w-full gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="flex-1 text-xs rounded-xl"
            onClick={handleCopy}
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 mr-1 text-emerald-600" />
                已複製
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 mr-1" />
                複製連結
              </>
            )}
          </Button>
          <Button
            type="button"
            size="sm"
            className="flex-1 text-xs rounded-xl bg-amber-500 hover:bg-amber-600 text-white"
            onClick={handleDownload}
          >
            <Download className="w-3.5 h-3.5 mr-1" />
            下載貼紙圖
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function SingleBorrowQrDialog({
  open,
  onOpenChange,
  cartData,
  tabletData,
  initialCartId = "",
  initialTabletId = "",
}: SingleBorrowQrDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base sm:text-lg font-bold flex items-center gap-2">
            <QrCode className="w-5 h-5 text-amber-600 shrink-0" />
            單機借用 / 歸還掃碼 QR Code
          </DialogTitle>
          <DialogDescription className="text-xs sm:text-sm">
            老師以手機或平板掃描後，即可登入學校帳號並手寫簽名完成借出或歸還。
          </DialogDescription>
        </DialogHeader>

        {open && (
          <SingleBorrowQrBody
            key={`${initialCartId}_${initialTabletId}`}
            cartData={cartData}
            tabletData={tabletData}
            initialCartId={initialCartId}
            initialTabletId={initialTabletId}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
