import { useState, useMemo, useRef } from "react";
import { QRCodeCanvas } from "qrcode.react";
import type { SignLogRecord, SheetRow } from "@/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  School,
  Bus,
  KeyRound,
  Tablet,
  QrCode,
  PenTool,
  AlertTriangle,
  CheckCircle2,
  Search,
  Copy,
  Check,
  Download,
  ExternalLink,
  History,
  UserCheck,
} from "lucide-react";

interface ClassroomViewProps {
  cartData: SheetRow[];
  tabletData: SheetRow[];
  logData: SignLogRecord[];
  loading: boolean;
  onStartSign: (cartId: string) => void;
}

export default function ClassroomView({
  cartData,
  tabletData,
  logData,
  loading,
  onStartSign,
}: ClassroomViewProps) {
  const [cartFilter, setCartFilter] = useState<"all" | "stationed">("all");
  const [cartSearch, setCartSearch] = useState("");
  const [logSearch, setLogSearch] = useState("");
  const [actionFilter, setActionFilter] = useState<string>("all");

  // QR Code 彈窗狀態
  const [qrCartId, setQrCartId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const qrWrapRef = useRef<HTMLDivElement | null>(null);

  // 設備快照檢視彈窗
  const [snapshotLog, setSnapshotLog] = useState<SignLogRecord | null>(null);
  const [showMatchedList, setShowMatchedList] = useState(false);

  // 設備ID反查表與依平板車分組的目前設備清單
  const { tabletById, tabletsByCart } = useMemo(() => {
    const byId: Record<string, SheetRow> = {};
    const byCart: Record<string, SheetRow[]> = {};
    tabletData.forEach((t) => {
      const id = String(t["設備ID"] || "").trim();
      const cid = String(t["平板車ID"] || "").trim();
      if (id) byId[id] = t;
      if (cid) {
        if (!byCart[cid]) byCart[cid] = [];
        byCart[cid].push(t);
      }
    });
    return { tabletById: byId, tabletsByCart: byCart };
  }, [tabletData]);

  // 共用：比對某筆簽領快照與目前該車實際設備
  const diffSnapshot = useMemo(() => {
    return (log: SignLogRecord) => {
      const cid = String(log["平板車ID"] || "").trim();
      const snapIds = Array.from(
        new Set(
          String(log["設備ID快照"] || "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        )
      );
      const snapSet = new Set(snapIds);
      const liveRows = tabletsByCart[cid] || [];
      const liveIdSet = new Set(
        liveRows.map((t) => String(t["設備ID"] || "").trim()).filter(Boolean)
      );

      const removed = snapIds
        .filter((id) => !liveIdSet.has(id))
        .map((id) => ({ id, current: tabletById[id] || null }));
      const added = liveRows.filter((t) => {
        const id = String(t["設備ID"] || "").trim();
        return id && !snapSet.has(id);
      });
      const matched = snapIds
        .filter((id) => liveIdSet.has(id))
        .map((id) => ({ id, current: tabletById[id] || null }));

      return {
        snapIds,
        liveCount: liveRows.length,
        removed,
        added,
        matched,
        hasDiff: snapIds.length > 0 && (removed.length > 0 || added.length > 0),
      };
    };
  }, [tabletsByCart, tabletById]);

  // 由新到舊排序的簽領紀錄
  const sortedLogs = useMemo(() => {
    return [...logData].sort((a, b) =>
      String(b["簽領時間"] || "").localeCompare(String(a["簽領時間"] || ""))
    );
  }, [logData]);

  // 找出每台平板車最新一筆簽領紀錄
  const latestLogByCart = useMemo(() => {
    const map: Record<string, SignLogRecord> = {};
    sortedLogs.forEach((log) => {
      const cid = String(log["平板車ID"] || "").trim();
      if (cid && !map[cid]) {
        map[cid] = log;
      }
    });
    return map;
  }, [sortedLogs]);

  // 摘要統計
  const summary = useMemo(() => {
    const stationedCarts = cartData.filter((c) =>
      String(c["狀態"] || "").includes("班級駐點")
    );
    let stationedTablets = 0;
    let mismatchCount = 0;

    stationedCarts.forEach((c) => {
      const cid = String(c["平板車ID編號"] || "").trim();
      const liveCount = (tabletsByCart[cid] || []).length;
      stationedTablets += liveCount;

      const latest = latestLogByCart[cid];
      if (latest && latest["動作類型"] !== "學期歸還") {
        const diff = diffSnapshot(latest);
        if (diff.hasDiff || Number(latest["設備數量"] || 0) !== liveCount) {
          mismatchCount++;
        }
      }
    });

    return {
      stationedCount: stationedCarts.length,
      standbyCount: cartData.length - stationedCarts.length,
      stationedTablets,
      mismatchCount,
    };
  }, [cartData, tabletsByCart, latestLogByCart, diffSnapshot]);

  // 過濾後的平板車卡片清單
  const filteredCarts = useMemo(() => {
    const q = cartSearch.trim().toLowerCase();
    return cartData.filter((c) => {
      const status = String(c["狀態"] || "");
      if (cartFilter === "stationed" && !status.includes("班級駐點")) {
        return false;
      }
      if (!q) return true;
      return [
        c["平板車ID編號"],
        c["所在位置"],
        c["管理者"],
        c["鑰匙編號"],
      ].some((v) => String(v || "").toLowerCase().includes(q));
    });
  }, [cartData, cartFilter, cartSearch]);

  // 過濾後的簽領紀錄表
  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return sortedLogs.filter((log) => {
      if (actionFilter !== "all" && log["動作類型"] !== actionFilter) {
        return false;
      }
      if (!q) return true;
      return [
        log["紀錄ID"],
        log["平板車ID"],
        log["班級位置"],
        log["保管導師"],
        log["驗證信箱"],
        log["備註"],
      ].some((v) => String(v || "").toLowerCase().includes(q));
    });
  }, [sortedLogs, actionFilter, logSearch]);

  const buildSignUrl = (cartId: string) => {
    const base = `${window.location.origin}${window.location.pathname}`;
    return `${base}?mode=sign&cart=${encodeURIComponent(cartId)}`;
  };

  const handleCopyUrl = async (cartId: string) => {
    try {
      await navigator.clipboard.writeText(buildSignUrl(cartId));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // 忽略瀏覽器剪貼簿限制
    }
  };

  // 下載含車號標籤的 QR Code PNG，方便直接列印張貼
  const handleDownloadQr = (cartId: string) => {
    const srcCanvas = qrWrapRef.current?.querySelector("canvas");
    if (!srcCanvas) return;

    const cart = cartData.find((c) => String(c["平板車ID編號"]) === cartId);
    const keyNo = cart ? String(cart["鑰匙編號"] || "") : "";

    const pad = 28;
    const footerH = 64;
    const out = document.createElement("canvas");
    out.width = srcCanvas.width + pad * 2;
    out.height = srcCanvas.height + pad * 2 + footerH;

    const ctx = out.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(srcCanvas, pad, pad);

    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 20px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`平板車 ${cartId}${keyNo ? ` · 鑰匙 ${keyNo}` : ""}`, out.width / 2, srcCanvas.height + pad + 30);

    ctx.fillStyle = "#64748b";
    ctx.font = "13px sans-serif";
    ctx.fillText("掃描進行電子簽領 / 歸還 / 設備核對", out.width / 2, srcCanvas.height + pad + 54);

    const a = document.createElement("a");
    a.href = out.toDataURL("image/png");
    a.download = `QR_${cartId}.png`;
    a.click();
  };

  return (
    <div className="space-y-5 pb-8">
      {/* ── 1. 頂部 KPI 摘要 ──────────────────────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="border-slate-200 bg-white shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500">班級駐點車數</div>
              <div className="text-2xl font-black text-teal-700 mt-1">
                {loading ? <Skeleton className="h-7 w-12" /> : summary.stationedCount}
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center">
              <School className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 bg-white shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500">駐點中載具總數</div>
              <div className="text-2xl font-black text-slate-800 mt-1">
                {loading ? <Skeleton className="h-7 w-12" /> : summary.stationedTablets}
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Tablet className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 bg-white shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500">非駐點 / 待命車數</div>
              <div className="text-2xl font-black text-slate-700 mt-1">
                {loading ? <Skeleton className="h-7 w-12" /> : summary.standbyCount}
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center">
              <Bus className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 bg-white shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500">設備數量異動警示</div>
              <div
                className={`text-2xl font-black mt-1 ${
                  summary.mismatchCount > 0 ? "text-amber-600" : "text-emerald-600"
                }`}
              >
                {loading ? <Skeleton className="h-7 w-12" /> : summary.mismatchCount}
              </div>
            </div>
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                summary.mismatchCount > 0
                  ? "bg-amber-50 text-amber-600"
                  : "bg-emerald-50 text-emerald-600"
              }`}
            >
              {summary.mismatchCount > 0 ? (
                <AlertTriangle className="w-5 h-5" />
              ) : (
                <CheckCircle2 className="w-5 h-5" />
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* ── 2. 各平板車駐點狀態與 QR Code 產製 ─────────────────────── */}
      <Card className="border-slate-200 bg-white shadow-sm">
        <CardHeader className="py-3.5 px-4 sm:px-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-sm sm:text-base font-bold text-slate-800 flex items-center gap-2">
              <Bus className="w-4 h-4 text-teal-600" />
              平板車班級駐點與 QR Code 簽領入口
            </CardTitle>
            <p className="text-xs text-slate-500 mt-0.5">
              下載 QR Code 貼於車體與鑰匙牌，導師手機掃碼登入學校帳號即可簽領或歸還
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setCartFilter("all")}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                  cartFilter === "all"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                全部 ({cartData.length})
              </button>
              <button
                type="button"
                onClick={() => setCartFilter("stationed")}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                  cartFilter === "stationed"
                    ? "bg-white text-teal-700 shadow-sm"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                駐點中 ({summary.stationedCount})
              </button>
            </div>

            <div className="relative w-44 sm:w-52">
              <Search className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-slate-400" />
              <Input
                placeholder="搜尋車號、班級、導師..."
                className="pl-8 h-8 text-xs bg-slate-50"
                value={cartSearch}
                onChange={(e) => setCartSearch(e.target.value)}
              />
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-4 sm:p-5">
          {loading && cartData.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {Array.from({ length: 6 }).map((_, idx) => (
                <Skeleton key={idx} className="h-44 rounded-xl" />
              ))}
            </div>
          ) : filteredCarts.length === 0 ? (
            <div className="text-center py-12 text-xs text-slate-400">
              沒有符合條件的平板車資料
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredCarts.map((cart) => {
                const cid = String(cart["平板車ID編號"] || "");
                const status = String(cart["狀態"] || "");
                const isStationed = status.includes("班級駐點");
                const liveCount = (tabletsByCart[cid] || []).length;
                const latest = latestLogByCart[cid];
                const latestDiff =
                  latest && latest["動作類型"] !== "學期歸還" ? diffSnapshot(latest) : null;
                const signedCount = latestDiff ? Number(latest["設備數量"] || 0) : null;
                const hasMismatch =
                  isStationed &&
                  latestDiff !== null &&
                  (latestDiff.hasDiff || signedCount !== liveCount);

                return (
                  <div
                    key={cart._rowId || cid}
                    className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-shadow hover:shadow-md ${
                      isStationed
                        ? "border-teal-200/80 bg-teal-50/20"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-sm text-slate-900">
                              {cid}
                            </span>
                            {cart["鑰匙編號"] && (
                              <Badge
                                variant="outline"
                                className="text-[10px] font-mono bg-slate-50 text-slate-600"
                              >
                                <KeyRound className="w-2.5 h-2.5 mr-1" />
                                {cart["鑰匙編號"]}
                              </Badge>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 mt-1">
                            位置：
                            <span className="font-semibold text-slate-800">
                              {cart["所在位置"] || "未指定"}
                            </span>
                            {" · "}
                            保管：
                            <span className="font-semibold text-slate-800">
                              {cart["管理者"] || "未指定"}
                            </span>
                          </div>
                        </div>

                        <Badge
                          className={`text-[11px] shrink-0 font-medium ${
                            isStationed
                              ? "bg-teal-600 text-white hover:bg-teal-700"
                              : status.includes("正常")
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                              : "bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100"
                          }`}
                        >
                          {status || "未知"}
                        </Badge>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                          目前載具：{liveCount} 台
                        </span>
                        {hasMismatch && latest && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowMatchedList(false);
                              setSnapshotLog(latest);
                            }}
                            className="px-2 py-0.5 rounded bg-amber-100 hover:bg-amber-200 text-amber-900 font-medium flex items-center gap-1 transition-colors"
                            title="點擊比對異動設備明細"
                          >
                            <AlertTriangle className="w-3 h-3" />
                            {latestDiff && (latestDiff.removed.length > 0 || latestDiff.added.length > 0)
                              ? `異動：少${latestDiff.removed.length} / 多${latestDiff.added.length}（點我看明細）`
                              : `簽領時 ${signedCount} 台（點我看明細）`}
                          </button>
                        )}
                      </div>

                      {latest && (
                        <div className="text-[11px] text-slate-500 bg-white/80 border border-slate-100 rounded-lg px-2.5 py-2 space-y-0.5">
                          <div className="flex items-center justify-between">
                            <span className="font-medium text-slate-700">
                              最近：{latest["動作類型"]}（{latest["保管導師"]}）
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              {String(latest["簽領時間"] || "").slice(0, 16)}
                            </span>
                          </div>
                          {latest["驗證信箱"] && (
                            <div className="font-mono text-[10px] text-teal-700 flex items-center gap-1 truncate">
                              <UserCheck className="w-3 h-3 shrink-0" />
                              {latest["驗證信箱"]}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-1 border-t border-slate-100">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="flex-1 h-8 text-xs"
                        onClick={() => {
                          setCopied(false);
                          setQrCartId(cid);
                        }}
                      >
                        <QrCode className="w-3.5 h-3.5 mr-1.5 text-slate-600" />
                        QR Code
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        className="flex-1 h-8 text-xs bg-teal-600 hover:bg-teal-700 text-white"
                        onClick={() => onStartSign(cid)}
                      >
                        <PenTool className="w-3.5 h-3.5 mr-1.5" />
                        {isStationed ? "歸還 / 交接" : "現場簽領"}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── 3. 駐點簽領歷史紀錄表 ──────────────────────────────────── */}
      <Card className="border-slate-200 bg-white shadow-sm">
        <CardHeader className="py-3.5 px-4 sm:px-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-teal-600" />
            <CardTitle className="text-sm sm:text-base font-bold text-slate-800">
              駐點簽領紀錄（共 {filteredLogs.length} 筆）
            </CardTitle>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              {[
                { val: "all", label: "全部" },
                { val: "領取駐點", label: "領取" },
                { val: "學期歸還", label: "歸還" },
                { val: "異動交接", label: "交接" },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => setActionFilter(opt.val)}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                    actionFilter === opt.val
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="relative w-48 sm:w-56">
              <Search className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-slate-400" />
              <Input
                placeholder="搜尋紀錄、導師、信箱..."
                className="pl-8 h-8 text-xs bg-slate-50"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
              />
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow className="text-xs">
                  <TableHead className="whitespace-nowrap">簽領時間</TableHead>
                  <TableHead className="whitespace-nowrap">動作</TableHead>
                  <TableHead className="whitespace-nowrap">平板車</TableHead>
                  <TableHead className="whitespace-nowrap">班級</TableHead>
                  <TableHead className="whitespace-nowrap">保管導師 / 驗證信箱</TableHead>
                  <TableHead className="whitespace-nowrap">鑰匙點交</TableHead>
                  <TableHead className="whitespace-nowrap">設備快照</TableHead>
                  <TableHead className="whitespace-nowrap">簽名</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredLogs.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={8}
                      className="text-center py-12 text-xs text-slate-400"
                    >
                      目前尚無簽領紀錄
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredLogs.map((log, i) => (
                    <TableRow
                      key={log._rowId || `${log["紀錄ID"]}_${i}`}
                      className="text-xs hover:bg-slate-50/80"
                    >
                      <TableCell className="font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {log["簽領時間"]}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <Badge
                          variant="outline"
                          className={`text-[11px] ${
                            log["動作類型"] === "領取駐點"
                              ? "bg-teal-50 text-teal-700 border-teal-200"
                              : log["動作類型"] === "學期歸還"
                              ? "bg-slate-100 text-slate-700 border-slate-200"
                              : "bg-indigo-50 text-indigo-700 border-indigo-200"
                          }`}
                        >
                          {log["動作類型"]}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono font-semibold text-slate-800 whitespace-nowrap">
                        {log["平板車ID"]}
                      </TableCell>
                      <TableCell className="font-medium text-slate-800 whitespace-nowrap">
                        {log["班級位置"]}
                      </TableCell>
                      <TableCell className="min-w-[170px]">
                        <div className="font-medium text-slate-800">
                          {log["保管導師"]}
                        </div>
                        <div className="font-mono text-[10px] text-teal-700">
                          {log["驗證信箱"]}
                        </div>
                      </TableCell>
                      <TableCell className="text-[11px] text-slate-600 whitespace-nowrap">
                        {log["鑰匙編號"] ? `${log["鑰匙編號"]} · ` : ""}
                        {log["鑰匙交付數"] || "—"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {(() => {
                          const cid = String(log["平板車ID"] || "").trim();
                          const isLatestActive =
                            latestLogByCart[cid]?.["紀錄ID"] === log["紀錄ID"] &&
                            log["動作類型"] !== "學期歸還";
                          const diff = isLatestActive ? diffSnapshot(log) : null;
                          const changed = diff && diff.hasDiff;

                          return (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className={`h-7 px-2 text-xs ${
                                changed
                                  ? "text-amber-700 bg-amber-50 hover:bg-amber-100"
                                  : "text-blue-600 hover:bg-blue-50"
                              }`}
                              onClick={() => {
                                setShowMatchedList(false);
                                setSnapshotLog(log);
                              }}
                            >
                              {log["設備數量"] || 0} 台
                              {diff
                                ? changed
                                  ? ` (異動: -${diff.removed.length}/+${diff.added.length})`
                                  : " (一致)"
                                : " 明細"}
                            </Button>
                          );
                        })()}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {log["簽名檔連結"] ? (
                          <Button variant="outline" size="sm" asChild className="h-7 px-2 text-xs">
                            <a href={log["簽名檔連結"]} target="_blank" rel="noreferrer">
                              <ExternalLink className="w-3 h-3 mr-1" />
                              簽名圖
                            </a>
                          </Button>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* ── QR Code 產生與下載彈窗 ────────────────────────────────── */}
      <Dialog open={Boolean(qrCartId)} onOpenChange={(o) => !o && setQrCartId(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base">
              平板車 {qrCartId} 簽領 QR Code
            </DialogTitle>
            <DialogDescription className="text-xs">
              列印張貼於平板車或鑰匙牌，導師掃描即可使用校內 Google 帳號簽領與歸還。
            </DialogDescription>
          </DialogHeader>
          {qrCartId && (
            <div className="flex flex-col items-center space-y-4 py-2">
              <div
                ref={qrWrapRef}
                className="p-4 bg-white border border-slate-200 rounded-xl shadow-sm"
              >
                <QRCodeCanvas
                  value={buildSignUrl(qrCartId)}
                  size={200}
                  level="M"
                  includeMargin={false}
                />
              </div>

              <div className="w-full text-[11px] font-mono text-slate-500 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-2 break-all">
                {buildSignUrl(qrCartId)}
              </div>

              <div className="flex w-full gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="flex-1 text-xs"
                  onClick={() => handleCopyUrl(qrCartId)}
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
                  className="flex-1 text-xs bg-teal-600 hover:bg-teal-700 text-white"
                  onClick={() => handleDownloadQr(qrCartId)}
                >
                  <Download className="w-3.5 h-3.5 mr-1" />
                  下載貼紙圖
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ── 簽領快照明細與自動比對彈窗 ────────────────────────────── */}
      <Dialog open={Boolean(snapshotLog)} onOpenChange={(o) => !o && setSnapshotLog(null)}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-sm">
              {snapshotLog?.["紀錄ID"]} · 設備快照比對結果
            </DialogTitle>
            <DialogDescription className="text-xs">
              {snapshotLog?.["簽領時間"]} · {snapshotLog?.["平板車ID"]} ·{" "}
              {snapshotLog?.["班級位置"]} ({snapshotLog?.["保管導師"]})
            </DialogDescription>
          </DialogHeader>
          {snapshotLog &&
            (() => {
              const diff = diffSnapshot(snapshotLog);
              return (
                <div className="space-y-3 text-xs">
                  {/* 狀態摘要橫幅 */}
                  <div
                    className={`rounded-lg border p-3 flex items-center justify-between gap-2 ${
                      diff.snapIds.length === 0
                        ? "bg-slate-50 border-slate-200 text-slate-600"
                        : diff.hasDiff
                        ? "bg-amber-50 border-amber-200 text-amber-900"
                        : "bg-emerald-50 border-emerald-200 text-emerald-900"
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold">
                      {diff.hasDiff ? (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      )}
                      <span>
                        {diff.snapIds.length === 0
                          ? "無設備快照資料"
                          : diff.hasDiff
                          ? `與目前「平板資料」比對有差異（移出 ${diff.removed.length} 台、補入 ${diff.added.length} 台）`
                          : `目前車內 ${diff.liveCount} 台與簽領當下完全一致`}
                      </span>
                    </div>
                  </div>

                  {/* 移出 / 遺失設備 + 目前最新去向 */}
                  {diff.removed.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="font-semibold text-rose-700 flex items-center gap-1">
                        <span>● 簽領時在車上，現在已不在此車（{diff.removed.length} 台）</span>
                      </div>
                      <div className="bg-rose-50/70 border border-rose-200 rounded-md divide-y divide-rose-100">
                        {diff.removed.map(({ id, current }) => (
                          <div key={id} className="px-3 py-2 flex items-center justify-between gap-2">
                            <div>
                              <span className="font-mono font-bold text-rose-900">{id}</span>
                              {current && (
                                <span className="text-slate-600 ml-2">
                                  {current["型號"] || current["設備類型"] || ""}
                                  {current["設備編號"] ? ` (${current["設備編號"]})` : ""}
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] text-rose-800 shrink-0">
                              {current
                                ? `目前：${current["平板車ID"] ? `${current["平板車ID"]} 車` : "未綁車"} · ${current["設備狀態"] || "狀態未知"}`
                                : "已從平板資料移除"}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* 後續新補入設備 */}
                  {diff.added.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="font-semibold text-blue-700">
                        ● 簽領後新補入此車（{diff.added.length} 台）
                      </div>
                      <div className="bg-blue-50/70 border border-blue-200 rounded-md divide-y divide-blue-100">
                        {diff.added.map((t) => {
                          const id = String(t["設備ID"] || "");
                          return (
                            <div key={id} className="px-3 py-2 flex items-center justify-between gap-2">
                              <div>
                                <span className="font-mono font-bold text-blue-900">{id}</span>
                                <span className="text-slate-600 ml-2">
                                  {t["型號"] || t["設備類型"] || ""}
                                  {t["設備編號"] ? ` (${t["設備編號"]})` : ""}
                                </span>
                              </div>
                              <span className="text-[11px] text-blue-800 shrink-0">
                                {t["設備狀態"] || "正常"}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 一致設備清單（可摺疊） */}
                  {diff.matched.length > 0 && (
                    <div className="border border-slate-200 rounded-md bg-slate-50/60">
                      <button
                        type="button"
                        onClick={() => setShowMatchedList((v) => !v)}
                        className="w-full px-3 py-2 flex items-center justify-between text-xs font-medium text-emerald-800 hover:bg-slate-100/70 rounded-md"
                      >
                        <span>● 一致無異動設備（{diff.matched.length} 台）</span>
                        <span className="text-[11px] text-slate-500">
                          {showMatchedList ? "收合清單" : "展開查看型號"}
                        </span>
                      </button>
                      {showMatchedList && (
                        <div className="px-3 pb-2.5 pt-1 border-t border-slate-200 max-h-44 overflow-y-auto divide-y divide-slate-100">
                          {diff.matched.map(({ id, current }) => (
                            <div key={id} className="py-1 flex items-center justify-between text-[11px]">
                              <span className="font-mono text-slate-800 font-medium">{id}</span>
                              <span className="text-slate-500">
                                {current
                                  ? `${current["型號"] || current["設備類型"] || "未指定"} · ${current["設備狀態"] || ""}`
                                  : ""}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <div className="text-slate-500 mb-1">配件點交確認</div>
                    <div className="bg-slate-50 border border-slate-100 rounded-md p-2.5 text-slate-700">
                      {snapshotLog["配件檢查"] || "無記錄"}
                    </div>
                  </div>
                  {snapshotLog["備註"] && (
                    <div>
                      <div className="text-slate-500 mb-1">備註</div>
                      <div className="bg-amber-50 border border-amber-100 rounded-md p-2.5 text-amber-900">
                        {snapshotLog["備註"]}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
