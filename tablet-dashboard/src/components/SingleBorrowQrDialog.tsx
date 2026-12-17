import { useState, useMemo, useRef } from "react";
import { QRCodeCanvas } from "qrcode.react";
import type { SheetRow } from "@/types";
import { getTabletMeta, isBorrowedStatus, isIssueStatus } from "@/lib/utils";
import TabletMetaBadges from "@/components/TabletMetaBadges";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { QrCode, Copy, Check, Download } from "lucide-react";

interface SingleBorrowQrDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tabletRow: SheetRow | null;
}

function SingleBorrowQrBody({ tabletRow }: { tabletRow: SheetRow }) {
  const [copied, setCopied] = useState(false);
  const qrWrapRef = useRef<HTMLDivElement | null>(null);

  const tabletId = String(tabletRow["設備ID"] || "").trim();
  const cartId = String(tabletRow["平板車ID"] || "").trim();
  const model = String(tabletRow["型號"] || tabletRow["設備類型"] || "").trim();
  const status = String(tabletRow["設備狀態"] || "").trim();
  const { slot, assetNo, serialNo } = getTabletMeta(tabletRow);

  const qrUrl = useMemo(() => {
    const base = `${window.location.origin}${window.location.pathname}`;
    const params = new URLSearchParams({ mode: "single" });
    if (cartId) params.set("cart", cartId);
    if (tabletId) params.set("tablet", tabletId);
    return `${base}?${params.toString()}`;
  }, [cartId, tabletId]);

  const stickerTitle = useMemo(() => {
    return [cartId ? `${cartId}車` : "", slot ? `位置 ${slot}` : "", tabletId]
      .filter(Boolean)
      .join(" · ");
  }, [cartId, slot, tabletId]);

  const stickerSub = useMemo(() => {
    const meta = [
      assetNo ? `財產 ${assetNo}` : "",
      serialNo ? `序號 ${serialNo}` : "",
    ].filter(Boolean);
    return meta.length > 0
      ? meta.join(" · ")
      : "掃描進行平板借用／歸還簽名";
  }, [assetNo, serialNo]);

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

    const pad = 32;
    const footerH = 74;
    const out = document.createElement("canvas");
    out.width = srcCanvas.width + pad * 2;
    out.height = srcCanvas.height + pad * 2 + footerH;

    const ctx = out.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(srcCanvas, pad, pad);

    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 17px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(stickerTitle, out.width / 2, srcCanvas.height + pad + 28, out.width - 24);

    ctx.fillStyle = "#475569";
    ctx.font = "12px sans-serif";
    ctx.fillText(stickerSub, out.width / 2, srcCanvas.height + pad + 49, out.width - 24);

    ctx.fillStyle = "#b45309";
    ctx.font = "bold 12px sans-serif";
    ctx.fillText(
      "掃描線上簽名借用 / 歸還",
      out.width / 2,
      srcCanvas.height + pad + 67,
      out.width - 24
    );

    const a = document.createElement("a");
    a.href = out.toDataURL("image/png");
    a.download = `QR_${tabletId || "tablet"}.png`;
    a.click();
  };

  const borrowed = isBorrowedStatus(status);
  const issue = isIssueStatus(status);

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-slate-50/90 border border-slate-200 p-3 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono font-bold text-sm sm:text-base text-slate-900">
              {tabletId}
            </span>
            {cartId && (
              <Badge variant="outline" className="text-xs font-mono bg-white">
                {cartId}車
              </Badge>
            )}
            {model && (
              <span className="text-xs sm:text-sm text-slate-600">{model}</span>
            )}
          </div>
          <Badge
            className={`text-xs ${
              issue
                ? "bg-rose-600 text-white border-0"
                : borrowed
                ? "bg-amber-600 text-white border-0"
                : "bg-emerald-50 text-emerald-700 border border-emerald-200"
            }`}
          >
            {status || "正常"}
          </Badge>
        </div>
        <TabletMetaBadges row={tabletRow} compact />
      </div>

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
  tabletRow,
}: SingleBorrowQrDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base sm:text-lg font-bold flex items-center gap-2">
            <QrCode className="w-5 h-5 text-amber-600 shrink-0" />
            平板借用 / 歸還 QR Code
          </DialogTitle>
          <DialogDescription className="text-xs sm:text-sm">
            手機或平板掃描此專屬條碼，即可直接進入這台平板的簽名借還頁面。
          </DialogDescription>
        </DialogHeader>

        {open && tabletRow && (
          <SingleBorrowQrBody
            key={String(tabletRow["設備ID"] || "")}
            tabletRow={tabletRow}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
