import { useState, useMemo, useRef } from "react";
import { QRCodeCanvas } from "qrcode.react";
import type { SignLogRecord, SheetRow, VerifiedUser } from "@/types";
import { formatKeyId, normalizeAuditStatus } from "@/lib/utils";
import {
  AuditToolbar,
  AuditStatusBadge,
  AdminLoginDialog,
  AuditReviewDialog,
  type AuditStatusFilter,
  type AuditTargetItem,
} from "@/components/AuditControls";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
  MapPin,
  User,
  RotateCcw,
  ChevronDown,
  ChevronUp,
} from "lucide-react";

interface ClassroomViewProps {
  cartData: SheetRow[];
  tabletData: SheetRow[];
  logData: SignLogRecord[];
  loading: boolean;
  onStartSign: (cartId: string) => void;
  verifiedUser?: VerifiedUser | null;
  onUserVerified?: (user: VerifiedUser) => void;
  onUserReset?: () => void;
  onRefreshData?: () => Promise<void> | void;
}

export default function ClassroomView({
  cartData,
  tabletData,
  logData,
  loading,
  onStartSign,
  verifiedUser = null,
  onUserVerified,
  onUserReset,
  onRefreshData,
}: ClassroomViewProps) {
  const [cartFilter, setCartFilter] = useState<"all" | "stationed" | "standby">("all");
  const [showStandby, setShowStandby] = useState(true);
  const [locationFilter, setLocationFilter] = useState<string>("all");
  const [managerFilter, setManagerFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [specialNoteOnly, setSpecialNoteOnly] = useState(false);
  const [cartSearch, setCartSearch] = useState("");
  const [logSearch, setLogSearch] = useState("");
  const [actionFilter, setActionFilter] = useState<string>("all");
  const [auditFilter, setAuditFilter] = useState<AuditStatusFilter>("all");
  const [showAdminLogin, setShowAdminLogin] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<AuditTargetItem | null>(null);

  // QR Code 彈窗狀態
  const [qrCartId, setQrCartId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const qrWrapRef = useRef<HTMLDivElement | null>(null);

  // 設備快照檢視彈窗
  const [snapshotLog, setSnapshotLog] = useState<SignLogRecord | null>(null);
  const [showMatchedList, setShowMatchedList] = useState(false);

  // 設備ID反查表與依平板車分組清單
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
    return {
      tabletById: byId,
      tabletsByCart: byCart,
    };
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

  // 位置與保管人篩選選項
  const { locationOptions, managerOptions, statusOptions } = useMemo(() => {
    const locs = new Set<string>();
    const mgrs = new Set<string>();
    const stats = new Set<string>();
    cartData.forEach((c) => {
      const loc = String(c["所在位置"] || "").trim();
      const mgr = String(c["管理者"] || "").trim();
      const st = String(c["狀態"] || "").trim();
      if (loc) locs.add(loc);
      if (mgr) mgrs.add(mgr);
      if (st) stats.add(st);
    });
    return {
      locationOptions: Array.from(locs).sort((a, b) => a.localeCompare(b, "zh-TW")),
      managerOptions: Array.from(mgrs).sort((a, b) => a.localeCompare(b, "zh-TW")),
      statusOptions: Array.from(stats).sort((a, b) => a.localeCompare(b, "zh-TW")),
    };
  }, [cartData]);

  const specialNoteCount = useMemo(
    () =>
      cartData.filter(
        (c) => String(c["特殊記事"] ?? c["記事"] ?? "").trim() !== ""
      ).length,
    [cartData]
  );

  // 過濾後的平板車卡片清單
  const filteredCarts = useMemo(() => {
    const q = cartSearch.trim().toLowerCase();
    return cartData.filter((c) => {
      const loc = String(c["所在位置"] || "").trim();
      const mgr = String(c["管理者"] || "").trim();
      const status = String(c["狀態"] || "").trim();
      const keyFormatted = formatKeyId(c["鑰匙編號"]);
      const specialNote = String(c["特殊記事"] ?? c["記事"] ?? "").trim();

      if (cartFilter === "stationed" && !status.includes("班級駐點")) {
        return false;
      }
      if (cartFilter === "standby" && status.includes("班級駐點")) {
        return false;
      }
      if (specialNoteOnly && !specialNote) return false;
      if (locationFilter !== "all" && loc !== locationFilter) return false;
      if (managerFilter !== "all" && mgr !== managerFilter) return false;
      if (statusFilter !== "all" && status !== statusFilter) return false;

      if (!q) return true;
      return [
        c["平板車ID編號"],
        loc,
        mgr,
        keyFormatted,
        c["鑰匙編號"],
        specialNote,
      ].some((v) => String(v || "").toLowerCase().includes(q));
    });
  }, [cartData, cartFilter, specialNoteOnly, locationFilter, managerFilter, statusFilter, cartSearch]);

  const hasCartFilters =
    cartFilter !== "all" ||
    specialNoteOnly ||
    locationFilter !== "all" ||
    managerFilter !== "all" ||
    statusFilter !== "all" ||
    cartSearch.trim() !== "";

  const resetCartFilters = () => {
    setCartFilter("all");
    setSpecialNoteOnly(false);
    setLocationFilter("all");
    setManagerFilter("all");
    setStatusFilter("all");
    setCartSearch("");
  };

  // 分流：已駐點 vs 未駐點
  const { stationedCarts, standbyCarts } = useMemo(() => {
    const stationed: SheetRow[] = [];
    const standby: SheetRow[] = [];
    filteredCarts.forEach((c) => {
      if (String(c["狀態"] || "").includes("班級駐點")) {
        stationed.push(c);
      } else {
        standby.push(c);
      }
    });
    return { stationedCarts: stationed, standbyCarts: standby };
  }, [filteredCarts]);

  const pendingAuditCount = useMemo(
    () =>
      sortedLogs.filter((l) => normalizeAuditStatus(l["審核狀態"]) === "待審核")
        .length,
    [sortedLogs]
  );

  // 過濾後的簽領紀錄表
  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return sortedLogs.filter((log) => {
      if (actionFilter !== "all" && log["動作類型"] !== actionFilter) {
        return false;
      }
      if (
        auditFilter !== "all" &&
        normalizeAuditStatus(log["審核狀態"]) !== auditFilter
      ) {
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
        log["審核人"],
        log["審核備註"],
      ].some((v) => String(v || "").toLowerCase().includes(q));
    });
  }, [sortedLogs, actionFilter, auditFilter, logSearch]);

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
    const keyNo = cart ? formatKeyId(cart["鑰匙編號"]) : "";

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
    ctx.fillText(
      `平板車 ${cartId}${keyNo ? ` · 鑰匙 ${keyNo}` : ""}`,
      out.width / 2,
      srcCanvas.height + pad + 30
    );

    ctx.fillStyle = "#64748b";
    ctx.font = "13px sans-serif";
    ctx.fillText(
      "掃描進行電子簽領 / 歸還 / 核對",
      out.width / 2,
      srcCanvas.height + pad + 54
    );

    const a = document.createElement("a");
    a.href = out.toDataURL("image/png");
    a.download = `QR_${cartId}.png`;
    a.click();
  };

  return (
    <div className="space-y-5 pb-8">
      {/* ── 1. 頂部 KPI 摘要 ──────────────────────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500">班級駐點車數</div>
              <div className="text-2xl font-black text-teal-700 mt-1">
                {loading ? <Skeleton className="h-7 w-12" /> : summary.stationedCount}
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-teal-500/15 text-teal-700 flex items-center justify-center">
              <School className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500">駐點平板總數</div>
              <div className="text-2xl font-black text-slate-800 mt-1">
                {loading ? <Skeleton className="h-7 w-12" /> : summary.stationedTablets}
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-blue-500/15 text-blue-700 flex items-center justify-center">
              <Tablet className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500">非駐點 / 待命車數</div>
              <div className="text-2xl font-black text-slate-700 mt-1">
                {loading ? <Skeleton className="h-7 w-12" /> : summary.standbyCount}
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-slate-500/15 text-slate-700 flex items-center justify-center">
              <Bus className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card>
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
      <Card>
        <CardHeader className="py-3.5 px-4 sm:px-5 border-b border-white/60 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-sm sm:text-base font-bold text-slate-800 flex items-center gap-2">
                <Bus className="w-4 h-4 text-teal-600" />
                平板車班級駐點與 QR Code 簽領入口
              </CardTitle>
              <p className="text-xs text-slate-500 mt-0.5">
                顯示結果：{filteredCarts.length} / {cartData.length} 台 · 下載 QR Code 貼於車體與鑰匙牌
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl ios-glass-subtle p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setCartFilter("all")}
                  className={`px-2.5 py-1 rounded-lg font-medium transition-all ${
                    cartFilter === "all"
                      ? "bg-white/90 text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  全部 ({cartData.length})
                </button>
                <button
                  type="button"
                  onClick={() => setCartFilter("stationed")}
                  className={`px-2.5 py-1 rounded-lg font-medium transition-all ${
                    cartFilter === "stationed"
                      ? "bg-white/90 text-teal-700 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  駐點中 ({summary.stationedCount})
                </button>
                <button
                  type="button"
                  onClick={() => setCartFilter("standby")}
                  className={`px-2.5 py-1 rounded-lg font-medium transition-all ${
                    cartFilter === "standby"
                      ? "bg-white/90 text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  未駐點 ({summary.standbyCount})
                </button>
              </div>

              <div className="relative w-44 sm:w-52">
                <Search className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-slate-400" />
                <Input
                  placeholder="搜尋車號、鑰匙、位置、保管..."
                  className="pl-8 h-8 text-xs bg-white/65 border-white/75 rounded-xl"
                  value={cartSearch}
                  onChange={(e) => setCartSearch(e.target.value)}
                />
              </div>
            </div>
          </div>

          {/* 位置 / 保管 / 狀態 多維度篩選列 */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Select value={locationFilter} onValueChange={setLocationFilter}>
              <SelectTrigger className="h-8 w-[140px] sm:w-[155px] text-xs bg-white/65 border-white/75 rounded-xl">
                <SelectValue placeholder="篩選位置" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">位置：全部</SelectItem>
                {locationOptions.map((loc) => (
                  <SelectItem key={loc} value={loc} className="text-xs">
                    {loc}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={managerFilter} onValueChange={setManagerFilter}>
              <SelectTrigger className="h-8 w-[140px] sm:w-[155px] text-xs bg-white/65 border-white/75 rounded-xl">
                <SelectValue placeholder="篩選保管人" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">保管：全部</SelectItem>
                {managerOptions.map((mgr) => (
                  <SelectItem key={mgr} value={mgr} className="text-xs">
                    {mgr}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="h-8 w-[135px] sm:w-[145px] text-xs bg-white/65 border-white/75 rounded-xl">
                <SelectValue placeholder="篩選狀態" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">狀態：全部</SelectItem>
                {statusOptions.map((st) => (
                  <SelectItem key={st} value={st} className="text-xs">
                    {st}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {specialNoteCount > 0 && (
              <button
                type="button"
                onClick={() => setSpecialNoteOnly((v) => !v)}
                className={`h-8 px-3 text-xs font-bold rounded-xl border transition-all flex items-center gap-1 ${
                  specialNoteOnly
                    ? "bg-rose-600 text-white border-rose-600 shadow-sm"
                    : "bg-rose-50/90 text-rose-800 border-rose-300 hover:bg-rose-100"
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                特殊記事 ({specialNoteCount})
              </button>
            )}

            {hasCartFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 px-2.5 text-xs text-rose-600 hover:bg-rose-50/80 rounded-xl"
                onClick={resetCartFilters}
              >
                <RotateCcw className="w-3.5 h-3.5 mr-1" />
                重設篩選
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent className="p-4 sm:p-5 space-y-6">
          {loading && cartData.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {Array.from({ length: 6 }).map((_, idx) => (
                <Skeleton key={idx} className="h-44 rounded-2xl" />
              ))}
            </div>
          ) : filteredCarts.length === 0 ? (
            <div className="text-center py-12 text-xs text-slate-400">
              沒有符合條件的平板車資料
            </div>
          ) : (
            <>
              {/* ── 區塊 A：班級駐點中（大卡片強調） ────────────────────── */}
              {cartFilter !== "standby" && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-teal-500 shadow-[0_0_8px_rgba(20,184,166,0.65)]" />
                      <h3 className="text-sm font-bold text-slate-800">
                        班級駐點中（{stationedCarts.length} 台）
                      </h3>
                    </div>
                    <span className="text-xs text-teal-700 font-medium">
                      由各班導師保管與持有鑰匙
                    </span>
                  </div>

                  {stationedCarts.length === 0 ? (
                    <div className="rounded-2xl ios-glass-subtle p-6 text-center text-xs text-slate-500">
                      目前無符合條件的「班級駐點中」平板車
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                      {stationedCarts.map((cart) => {
                        const cid = String(cart["平板車ID編號"] || "");
                        const keyNo = formatKeyId(cart["鑰匙編號"]);
                        const status = String(cart["狀態"] || "");
                        const liveCount = (tabletsByCart[cid] || []).length;
                        const specialNote = String(cart["特殊記事"] ?? cart["記事"] ?? "").trim();
                        const hasSpecialNote = specialNote !== "";
                        const latest = latestLogByCart[cid];
                        const latestDiff =
                          latest && latest["動作類型"] !== "學期歸還"
                            ? diffSnapshot(latest)
                            : null;
                        const signedCount = latestDiff
                          ? Number(latest["設備數量"] || 0)
                          : null;
                        const hasMismatch =
                          latestDiff !== null &&
                          (latestDiff.hasDiff || signedCount !== liveCount);

                        return (
                          <div
                            key={cart._rowId || cid}
                            className={`rounded-2xl p-4 flex flex-col justify-between gap-3 transition-all duration-200 hover:-translate-y-0.5 ios-glass-card ${
                              hasSpecialNote
                                ? "bg-rose-50/90 ring-2 ring-rose-400/85 border-l-4 border-l-rose-500"
                                : "ring-1 ring-teal-400/60 border-l-4 border-l-teal-500"
                            }`}
                          >
                            <div className="space-y-3">
                              {/* 最上方放大強調：位置 + 保管 */}
                              <div className="flex items-start justify-between gap-2">
                                <div className="space-y-1 min-w-0">
                                  <div className="flex items-center gap-1.5 text-lg sm:text-xl font-black text-slate-900 tracking-tight leading-snug">
                                    <MapPin
                                      className={`w-4 h-4 shrink-0 ${
                                        hasSpecialNote
                                          ? "text-rose-600"
                                          : "text-teal-600"
                                      }`}
                                    />
                                    <span className="truncate">
                                      {cart["所在位置"] || "未指定位置"}
                                    </span>
                                  </div>
                                  <div
                                    className={`flex items-center gap-1.5 text-sm sm:text-base font-bold leading-tight ${
                                      hasSpecialNote
                                        ? "text-rose-900"
                                        : "text-teal-800"
                                    }`}
                                  >
                                    <User
                                      className={`w-3.5 h-3.5 shrink-0 ${
                                        hasSpecialNote
                                          ? "text-rose-600"
                                          : "text-teal-600"
                                      }`}
                                    />
                                    <span className="truncate">
                                      保管：{cart["管理者"] || "未指定"}
                                    </span>
                                  </div>
                                </div>

                                <Badge className="text-xs shrink-0 font-medium rounded-full px-2.5 py-0.5 bg-gradient-to-r from-teal-500 to-cyan-600 text-white border-0 shadow-sm">
                                  {status || "班級駐點"}
                                </Badge>
                              </div>

                              {/* 次要識別：車號、鑰匙編號、綁定台數 */}
                              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                <span className="px-2 py-0.5 rounded-lg bg-slate-900/5 border border-slate-900/10 font-mono font-bold text-slate-800">
                                  車號 {cid}
                                </span>
                                {keyNo && (
                                  <span className="px-2 py-0.5 rounded-lg bg-indigo-500/10 border border-indigo-300/40 font-mono font-semibold text-indigo-800 flex items-center gap-1">
                                    <KeyRound className="w-3 h-3" />
                                    鑰匙 {keyNo}
                                  </span>
                                )}
                                <span className="px-2 py-0.5 rounded-lg bg-slate-900/5 text-slate-700 font-medium">
                                  {liveCount} 台
                                </span>
                                {hasMismatch && latest && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setShowMatchedList(false);
                                      setSnapshotLog(latest);
                                    }}
                                    className="px-2 py-0.5 rounded-lg bg-amber-100/90 hover:bg-amber-200 text-amber-900 font-medium flex items-center gap-1 transition-colors"
                                    title="點擊比對異動設備明細"
                                  >
                                    <AlertTriangle className="w-3 h-3" />
                                    {latestDiff &&
                                    (latestDiff.removed.length > 0 ||
                                      latestDiff.added.length > 0)
                                      ? `異動：少${latestDiff.removed.length}/多${latestDiff.added.length}`
                                      : `簽領 ${signedCount} 台`}
                                  </button>
                                )}
                              </div>

                              {hasSpecialNote && (
                                <div className="text-xs text-rose-900 bg-rose-100/90 border border-rose-300 rounded-xl px-2.5 py-2 flex items-start gap-1.5">
                                  <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                                  <div>
                                    <span className="font-bold">特殊記事：</span>
                                    <span>{specialNote}</span>
                                  </div>
                                </div>
                              )}

                              {latest && (
                                <div className="text-xs text-slate-500 bg-white/60 border border-white/80 rounded-xl px-2.5 py-2 space-y-0.5">
                                  <div className="flex items-center justify-between">
                                    <span className="font-medium text-slate-700">
                                      最近：{latest["動作類型"]}（{latest["保管導師"]}）
                                    </span>
                                    <span className="font-mono text-xs text-slate-400">
                                      {String(latest["簽領時間"] || "").slice(0, 16)}
                                    </span>
                                  </div>
                                  {latest["驗證信箱"] && (
                                    <div className="font-mono text-xs text-teal-700 flex items-center gap-1 truncate">
                                      <UserCheck className="w-3 h-3 shrink-0" />
                                      {latest["驗證信箱"]}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 pt-2 border-t border-white/60">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-8 px-2.5 text-xs rounded-xl bg-white/65 border-white/80 hover:bg-white"
                                onClick={() => {
                                  setCopied(false);
                                  setQrCartId(cid);
                                }}
                              >
                                <QrCode className="w-3.5 h-3.5 mr-1 text-slate-600" />
                                QR Code
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                className="flex-1 h-8 text-xs rounded-xl bg-gradient-to-r from-teal-500 to-cyan-600 hover:from-teal-600 hover:to-cyan-700 text-white shadow-md shadow-teal-500/20"
                                onClick={() => onStartSign(cid)}
                              >
                                <PenTool className="w-3.5 h-3.5 mr-1" />
                                歸還 / 交接
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* ── 區塊 B：未駐點 / 校內待命（可摺疊的緊湊卡片列） ──────── */}
              {cartFilter !== "stationed" && standbyCarts.length > 0 && (
                <div className="space-y-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (cartFilter === "all") setShowStandby((v) => !v);
                    }}
                    className={`w-full flex items-center justify-between rounded-xl px-3.5 py-2.5 ios-glass-subtle transition-colors ${
                      cartFilter === "all"
                        ? "hover:bg-white/75 cursor-pointer"
                        : "cursor-default"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-slate-400" />
                      <span className="text-sm font-bold text-slate-700">
                        未駐點 / 校內待命（{standbyCarts.length} 台）
                      </span>
                    </div>
                    {cartFilter === "all" && (
                      <span className="flex items-center gap-1 text-xs font-medium text-slate-500">
                        {showStandby ? "收合清單" : "展開清單"}
                        {showStandby ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </span>
                    )}
                  </button>

                  {(cartFilter === "standby" || showStandby) && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                      {standbyCarts.map((cart) => {
                        const cid = String(cart["平板車ID編號"] || "");
                        const keyNo = formatKeyId(cart["鑰匙編號"]);
                        const status = String(cart["狀態"] || "");
                        const liveCount = (tabletsByCart[cid] || []).length;
                        const specialNote = String(cart["特殊記事"] ?? cart["記事"] ?? "").trim();
                        const hasSpecialNote = specialNote !== "";

                        return (
                          <div
                            key={cart._rowId || cid}
                            className={`rounded-xl px-3.5 py-2.5 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                              hasSpecialNote
                                ? "bg-rose-100/85 border border-rose-300 ring-1 ring-rose-400/75 hover:bg-rose-100"
                                : "ios-glass-subtle hover:bg-white/75"
                            }`}
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-sm text-slate-900 flex items-center gap-1">
                                  <MapPin
                                    className={`w-3.5 h-3.5 shrink-0 ${
                                      hasSpecialNote
                                        ? "text-rose-700"
                                        : "text-slate-500"
                                    }`}
                                  />
                                  {cart["所在位置"] || "未指定"}
                                </span>
                                <span className="text-xs text-slate-500">
                                  保管：{cart["管理者"] || "未指定"}
                                </span>
                                <Badge
                                  variant="outline"
                                  className={`text-xs rounded-full px-2 py-0 ${
                                    status.includes("正常")
                                      ? "bg-emerald-500/10 text-emerald-700 border-emerald-300/60"
                                      : "bg-amber-500/10 text-amber-800 border-amber-300/60"
                                  }`}
                                >
                                  {status || "未知"}
                                </Badge>
                                {hasSpecialNote && (
                                  <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-xs font-bold">
                                    特殊記事
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                                <span className="font-mono font-semibold text-slate-800">
                                  車號 {cid}
                                </span>
                                {keyNo && (
                                  <span className="font-mono text-indigo-700">
                                    · 鑰匙 {keyNo}
                                  </span>
                                )}
                                <span>· {liveCount} 台</span>
                              </div>
                              {hasSpecialNote && (
                                <div className="text-xs text-rose-900 font-semibold">
                                  ※ {specialNote}
                                </div>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-8 px-2.5 text-xs rounded-lg bg-white/70 border-white/80 hover:bg-white"
                                onClick={() => {
                                  setCopied(false);
                                  setQrCartId(cid);
                                }}
                                title="產生該車 QR Code"
                              >
                                <QrCode className="w-3.5 h-3.5 mr-1 text-slate-600" />
                                QR
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                className="h-8 px-2.5 text-xs rounded-lg bg-slate-800 hover:bg-teal-700 text-white"
                                onClick={() => onStartSign(cid)}
                              >
                                <PenTool className="w-3.5 h-3.5 mr-1" />
                                簽領
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* ── 3. 簽領歷史紀錄表 ─────────────────────────────────────── */}
      <Card>
        <CardHeader className="py-3.5 px-4 sm:px-5 border-b border-white/60 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <CardTitle className="text-sm sm:text-base font-bold text-slate-800 flex items-center gap-2">
              <History className="w-4 h-4 text-teal-600" />
              平板車簽領紀錄 ({filteredLogs.length})
            </CardTitle>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                {[
                  { val: "all", label: "全部" },
                  { val: "領取駐點", label: "領取" },
                  { val: "臨時借用", label: "臨時" },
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
          </div>
        </CardHeader>

        <AuditToolbar
          pendingCount={pendingAuditCount}
          auditFilter={auditFilter}
          onAuditFilterChange={setAuditFilter}
          verifiedUser={verifiedUser}
          onOpenLogin={() => setShowAdminLogin(true)}
          onResetAuth={() => onUserReset?.()}
        />

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow className="text-xs">
                  <TableHead className="whitespace-nowrap">組長審核</TableHead>
                  <TableHead className="whitespace-nowrap">簽領時間</TableHead>
                  <TableHead className="whitespace-nowrap">動作</TableHead>
                  <TableHead className="whitespace-nowrap">平板車</TableHead>
                  <TableHead className="whitespace-nowrap">班級</TableHead>
                  <TableHead className="whitespace-nowrap">簽領人 / 驗證信箱</TableHead>
                  <TableHead className="whitespace-nowrap">鑰匙點交</TableHead>
                  <TableHead className="whitespace-nowrap">設備快照</TableHead>
                  <TableHead className="whitespace-nowrap">簽名</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredLogs.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={9}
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
                      <TableCell className="whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <AuditStatusBadge
                            status={log["審核狀態"]}
                            reviewer={log["審核人"]}
                            auditTime={log["審核時間"]}
                            auditNote={log["審核備註"]}
                          />
                          {verifiedUser?.isAdmin && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-xs rounded-lg border-teal-300 text-teal-800 hover:bg-teal-50 shrink-0"
                              onClick={() =>
                                setReviewTarget({
                                  targetType: "cart",
                                  recordId: String(log["紀錄ID"] || ""),
                                  title: `平板車 ${log["平板車ID"]} · ${log["動作類型"]}`,
                                  subtitle: `${log["班級位置"]} · ${log["保管導師"]} (${log["簽領時間"]})`,
                                  currentStatus: log["審核狀態"] || "待審核",
                                  currentNote: log["審核備註"] || "",
                                })
                              }
                            >
                              審核
                            </Button>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-slate-600 whitespace-nowrap">
                        {log["簽領時間"]}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <Badge
                          variant="outline"
                          className={`text-xs ${
                            log["動作類型"] === "領取駐點"
                              ? "bg-teal-50 text-teal-700 border-teal-200"
                              : log["動作類型"] === "臨時借用"
                              ? "bg-amber-50 text-amber-800 border-amber-200"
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
                        <div className="font-mono text-xs text-teal-700">
                          {log["驗證信箱"]}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-slate-600 whitespace-nowrap font-mono">
                        {log["鑰匙編號"] ? `${formatKeyId(log["鑰匙編號"])} · ` : ""}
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
              下載或複製專屬 QR Code，貼於平板車或鑰匙牌，掃描即可進入簽領與歸還確認。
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

              <div className="w-full text-xs font-mono text-slate-500 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-2 break-all">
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
                              <span className="font-mono font-bold text-rose-900">
                                {current?.["平板位置編號"]
                                  ? `#${current["平板位置編號"]}`
                                  : id}
                              </span>
                              {current && (
                                <span className="text-slate-600 ml-2">
                                  {current["型號"] || current["設備類型"] || ""}
                                  {current["財產編號"] ? ` (${current["財產編號"]})` : ""}
                                </span>
                              )}
                            </div>
                            <span className="text-xs text-rose-800 shrink-0">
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
                                <span className="font-mono font-bold text-blue-900">
                                  {t["平板位置編號"] ? `#${t["平板位置編號"]}` : id}
                                </span>
                                <span className="text-slate-600 ml-2">
                                  {t["型號"] || t["設備類型"] || ""}
                                  {t["財產編號"] ? ` (${t["財產編號"]})` : ""}
                                </span>
                              </div>
                              <span className="text-xs text-blue-800 shrink-0">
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
                        <span className="text-xs text-slate-500">
                          {showMatchedList ? "收合清單" : "展開查看型號"}
                        </span>
                      </button>
                      {showMatchedList && (
                        <div className="px-3 pb-2.5 pt-1 border-t border-slate-200 max-h-44 overflow-y-auto divide-y divide-slate-100">
                          {diff.matched.map(({ id, current }) => (
                            <div key={id} className="py-1 flex items-center justify-between text-xs">
                              <span className="font-mono text-slate-800 font-medium">
                                {current?.["平板位置編號"]
                                  ? `#${current["平板位置編號"]}`
                                  : id}
                              </span>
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
      <AdminLoginDialog
        open={showAdminLogin}
        onOpenChange={setShowAdminLogin}
        initialUser={verifiedUser}
        onUserVerified={onUserVerified}
        onUserReset={onUserReset}
      />

      <AuditReviewDialog
        target={reviewTarget}
        verifiedUser={verifiedUser}
        onClose={() => setReviewTarget(null)}
        onSuccess={() => onRefreshData?.()}
      />
    </div>
  );
}
