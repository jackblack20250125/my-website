import { useState, useMemo } from "react";
import { ALLOWED_DOMAIN } from "@/config";
import type {
  AuditApplyPayload,
  AuditTargetItem,
  SignLogRecord,
  SingleBorrowRecord,
  SheetRow,
  VerifiedUser,
} from "@/types";
import {
  formatKeyId,
  normalizeAuditStatus,
  submitAuditReview,
} from "@/lib/utils";
import { useGoogleAuth } from "@/hooks/useGoogleAuth";
import TabletMetaBadges from "@/components/TabletMetaBadges";
import {
  AuditStatusBadge,
  AuditReviewDialog,
} from "@/components/AuditControls";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ShieldCheck,
  Clock,
  CheckCircle2,
  Loader2,
  LogOut,
  Search,
  ExternalLink,
  FileText,
  Bus,
  Tablet,
  Lock,
  AlertTriangle,
  Check,
  X,
} from "lucide-react";

interface AuditViewProps {
  logData: SignLogRecord[];
  singleLogData: SingleBorrowRecord[];
  tabletData: SheetRow[];
  loading: boolean;
  verifiedUser: VerifiedUser | null;
  onUserVerified: (user: VerifiedUser) => void;
  onUserReset: () => void;
  onAuditApplied: (applied: AuditApplyPayload) => void;
}

interface UnifiedAuditRow {
  key: string;
  groupKey: string;
  targetType: "cart" | "single";
  recordId: string;
  recordTime: string;
  actionType: string;
  primaryLabel: string;
  secondaryLabel: string;
  person: string;
  email: string;
  detail: string;
  sigUrl: string;
  pdfUrl: string;
  note: string;
  auditStatus: "待審核" | "已審核" | "異常退回";
  reviewer: string;
  auditTime: string;
  auditNote: string;
  liveTablet?: SheetRow;
  slotFallback?: string;
}

function toAuditTarget(row: UnifiedAuditRow, batchCount = 1): AuditTargetItem {
  return {
    targetType: row.targetType,
    recordId: row.recordId,
    title: `${row.targetType === "cart" ? "平板車" : "平板"} ${row.primaryLabel} · ${row.actionType}${
      batchCount > 1 ? `（同批 ${batchCount} 台）` : ""
    }`,
    subtitle: `${row.person}（${row.secondaryLabel}）· ${row.recordTime}${
      row.targetType === "single" && batchCount > 1 ? "（同批次一併核定）" : ""
    }`,
    currentStatus: row.auditStatus,
    currentNote: row.auditNote,
  };
}

export default function AuditView({
  logData,
  singleLogData,
  tabletData,
  loading,
  verifiedUser,
  onUserVerified,
  onUserReset,
  onAuditApplied,
}: AuditViewProps) {
  const [sourceFilter, setSourceFilter] = useState<"all" | "cart" | "single">("all");
  const [search, setSearch] = useState("");
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [reviewTargets, setReviewTargets] = useState<AuditTargetItem[]>([]);
  const [quickBusyKey, setQuickBusyKey] = useState<string | null>(null);
  const [quickError, setQuickError] = useState<string | null>(null);

  const isAuthorized = Boolean(verifiedUser?.isAdmin);

  const { gsiBtnRef, gsiReady, verifying, authError, resetAuth } = useGoogleAuth({
    active: !isAuthorized,
    initialUser: verifiedUser,
    onVerified: onUserVerified,
    onReset: onUserReset,
  });

  const tabletById = useMemo(() => {
    const map: Record<string, SheetRow> = {};
    tabletData.forEach((t) => {
      const id = String(t["設備ID"] || "").trim();
      if (id) map[id] = t;
    });
    return map;
  }, [tabletData]);

  // 合併平板車簽領紀錄與平板借還紀錄
  const unifiedRows = useMemo<UnifiedAuditRow[]>(() => {
    const cartRows: UnifiedAuditRow[] = logData.map((log, i) => {
      const recId = String(log["紀錄ID"] || "").trim();
      const keyNo = formatKeyId(log["鑰匙編號"]);
      return {
        key: log._rowId || `cart_${recId}_${i}`,
        groupKey: `cart:${recId}`,
        targetType: "cart",
        recordId: recId,
        recordTime: String(log["簽領時間"] || "").trim(),
        actionType: String(log["動作類型"] || "").trim(),
        primaryLabel: String(log["平板車ID"] || "").trim() || "—",
        secondaryLabel: String(log["班級位置"] || "").trim() || "—",
        person: String(log["保管導師"] || "").trim(),
        email: String(log["驗證信箱"] || "").trim(),
        detail: [
          `${log["設備數量"] || 0} 台`,
          keyNo ? `鑰匙 ${keyNo}` : "",
          log["鑰匙交付數"] || "",
        ]
          .filter(Boolean)
          .join(" · "),
        sigUrl: String(log["簽名檔連結"] || "").trim(),
        pdfUrl: String(log["收據PDF"] || "").trim(),
        note: String(log["備註"] || "").trim(),
        auditStatus: normalizeAuditStatus(log["審核狀態"]),
        reviewer: String(log["審核人"] || "").trim(),
        auditTime: String(log["審核時間"] || "").trim(),
        auditNote: String(log["審核備註"] || "").trim(),
      };
    });

    const singleRows: UnifiedAuditRow[] = singleLogData.map((log, i) => {
      const recId = String(log["紀錄ID"] || "").trim();
      const batchPrefix = recId.replace(/-\d+$/, "");
      const tid = String(log["設備ID"] || "").trim();
      const liveTablet = tabletById[tid];
      return {
        key: log._rowId || `single_${recId}_${i}`,
        groupKey: `single:${batchPrefix}`,
        targetType: "single",
        recordId: recId,
        recordTime: String(log["借還時間"] || "").trim(),
        actionType: String(log["動作類型"] || "").trim().replace("單機", ""),
        primaryLabel: `${log["所屬平板車ID"] || "未歸屬"} · ${tid}`,
        secondaryLabel: String(log["班級用途"] || "").trim() || "—",
        person: String(log["借用人"] || "").trim(),
        email: String(log["驗證信箱"] || "").trim(),
        detail: log["預計歸還"] ? `預還：${log["預計歸還"]}` : "",
        sigUrl: String(log["簽名檔連結"] || "").trim(),
        pdfUrl: String(log["收據PDF"] || "").trim(),
        note: String(log["備註"] || "").trim(),
        auditStatus: normalizeAuditStatus(log["審核狀態"]),
        reviewer: String(log["審核人"] || "").trim(),
        auditTime: String(log["審核時間"] || "").trim(),
        auditNote: String(log["審核備註"] || "").trim(),
        liveTablet,
        slotFallback: String(log["位置編號"] || "").trim(),
      };
    });

    return [...cartRows, ...singleRows];
  }, [logData, singleLogData, tabletById]);

  const pendingAll = useMemo(
    () =>
      unifiedRows
        .filter((r) => r.auditStatus === "待審核")
        .sort((a, b) => b.recordTime.localeCompare(a.recordTime)),
    [unifiedRows]
  );

  // 同批借出／歸還多台時計算同批數量，方便在介面上標註提示
  const pendingCountByGroup = useMemo(() => {
    const map: Record<string, number> = {};
    pendingAll.forEach((r) => {
      map[r.groupKey] = (map[r.groupKey] || 0) + 1;
    });
    return map;
  }, [pendingAll]);

  const pendingCartCount = useMemo(
    () => pendingAll.filter((r) => r.targetType === "cart").length,
    [pendingAll]
  );

  const pendingSingleCount = useMemo(
    () => pendingAll.filter((r) => r.targetType === "single").length,
    [pendingAll]
  );

  const filteredPending = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pendingAll.filter((r) => {
      if (sourceFilter !== "all" && r.targetType !== sourceFilter) return false;
      if (!q) return true;
      return [
        r.recordId,
        r.actionType,
        r.primaryLabel,
        r.secondaryLabel,
        r.person,
        r.email,
        r.detail,
        r.note,
      ].some((v) => v.toLowerCase().includes(q));
    });
  }, [pendingAll, sourceFilter, search]);

  // 有效勾選（只保留目前仍屬於待審核清單的 groupKey）
  const activePendingGroupSet = useMemo(
    () => new Set(pendingAll.map((r) => r.groupKey)),
    [pendingAll]
  );

  const validSelectedGroups = useMemo(
    () => selectedGroups.filter((gk) => activePendingGroupSet.has(gk)),
    [selectedGroups, activePendingGroupSet]
  );

  const selectedGroupSet = useMemo(
    () => new Set(validSelectedGroups),
    [validSelectedGroups]
  );

  const selectedPendingRowCount = useMemo(
    () => pendingAll.filter((r) => selectedGroupSet.has(r.groupKey)).length,
    [pendingAll, selectedGroupSet]
  );

  const filteredGroupKeys = useMemo(
    () => Array.from(new Set(filteredPending.map((r) => r.groupKey))),
    [filteredPending]
  );

  const allFilteredSelected =
    filteredGroupKeys.length > 0 &&
    filteredGroupKeys.every((gk) => selectedGroupSet.has(gk));

  // 將已勾選的 groupKey 轉成去重後的 AuditTargetItem 陣列（每批只送 1 筆即可）
  const selectedAuditTargets = useMemo<AuditTargetItem[]>(() => {
    const seen = new Set<string>();
    const list: AuditTargetItem[] = [];
    pendingAll.forEach((row) => {
      if (!selectedGroupSet.has(row.groupKey) || seen.has(row.groupKey)) return;
      seen.add(row.groupKey);
      list.push(toAuditTarget(row, pendingCountByGroup[row.groupKey] || 1));
    });
    return list;
  }, [pendingAll, selectedGroupSet, pendingCountByGroup]);

  // 審核完成清單：僅顯示最新 10 筆
  const completedLatest10 = useMemo(
    () =>
      unifiedRows
        .filter((r) => r.auditStatus !== "待審核")
        .sort((a, b) =>
          (b.auditTime || b.recordTime).localeCompare(a.auditTime || a.recordTime)
        )
        .slice(0, 10),
    [unifiedRows]
  );

  const toggleGroup = (groupKey: string) => {
    setSelectedGroups((prev) => {
      const cleaned = prev.filter((gk) => activePendingGroupSet.has(gk));
      return cleaned.includes(groupKey)
        ? cleaned.filter((gk) => gk !== groupKey)
        : [...cleaned, groupKey];
    });
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const removeSet = new Set(filteredGroupKeys);
      setSelectedGroups((prev) => prev.filter((gk) => !removeSet.has(gk)));
      return;
    }
    setSelectedGroups((prev) =>
      Array.from(
        new Set([
          ...prev.filter((gk) => activePendingGroupSet.has(gk)),
          ...filteredGroupKeys,
        ])
      )
    );
  };

  const handleAuditCompleted = (applied: AuditApplyPayload) => {
    const cartDoneSet = new Set(applied.cartIds);
    const singlePrefixDoneSet = new Set(
      applied.singleIds.map((id) => id.replace(/-\d+$/, ""))
    );
    setSelectedGroups((prev) =>
      prev.filter((gk) => {
        if (gk.startsWith("cart:")) return !cartDoneSet.has(gk.slice(5));
        if (gk.startsWith("single:")) return !singlePrefixDoneSet.has(gk.slice(7));
        return true;
      })
    );
    onAuditApplied(applied);
  };

  const runQuickApprove = async (targets: AuditTargetItem[], busyKey: string) => {
    if (!verifiedUser || targets.length === 0) return;
    setQuickBusyKey(busyKey);
    setQuickError(null);
    try {
      const applied = await submitAuditReview({
        idToken: verifiedUser.idToken,
        targets,
        auditStatus: "已審核",
        auditNote: "",
      });
      handleAuditCompleted(applied);
    } catch (err: unknown) {
      setQuickError(err instanceof Error ? err.message : "審核送出失敗，請重試");
    } finally {
      setQuickBusyKey(null);
    }
  };

  // 尚未通過審核管理員認證 → 顯示認證閘門，不顯示審核操作資料
  if (!isAuthorized) {
    return (
      <div className="max-w-lg mx-auto w-full py-8 sm:py-14">
        <Card className="border-teal-200/80 shadow-lg">
          <CardHeader className="text-center pb-3 space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-teal-500 to-cyan-600 text-white flex items-center justify-center mx-auto shadow-md shadow-teal-500/25">
              <Lock className="w-6 h-6" />
            </div>
            <CardTitle className="text-lg sm:text-xl font-bold text-slate-900">
              借還審核 · 管理員認證
            </CardTitle>
            <p className="text-xs sm:text-sm text-slate-600">
              此頁面僅限試算表【審核管理員】名單內的學校帳號進入操作
            </p>
          </CardHeader>
          <CardContent className="p-5 sm:p-6 flex flex-col items-center space-y-4 text-center">
            {verifiedUser ? (
              <div className="w-full space-y-3">
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-xs sm:text-sm text-amber-900 space-y-1">
                  <div className="font-bold">目前帳號無審核權限</div>
                  <div className="font-mono break-all">{verifiedUser.email}</div>
                  <div className="text-xs text-amber-800/90 pt-1">
                    請確認此信箱是否已新增至試算表【審核管理員】工作表，或切換其他管理員帳號。
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-xl"
                  onClick={resetAuth}
                >
                  <LogOut className="w-4 h-4 mr-1.5" />
                  切換管理員帳號
                </Button>
              </div>
            ) : (
              <>
                <p className="text-xs sm:text-sm text-slate-700">
                  請使用 <span className="font-mono font-bold text-teal-700">@{ALLOWED_DOMAIN}</span> 帳號登入驗證
                </p>
                <div ref={gsiBtnRef} className="min-h-[44px] flex items-center justify-center" />
                {!gsiReady && !verifying && (
                  <div className="text-xs text-slate-500 flex items-center gap-1.5">
                    <Loader2 className="w-4 h-4 animate-spin" /> 載入 Google 登入元件中...
                  </div>
                )}
                {verifying && (
                  <div className="text-xs sm:text-sm text-teal-700 font-medium flex items-center gap-1.5">
                    <Loader2 className="w-4 h-4 animate-spin" /> 驗證審核管理員權限中...
                  </div>
                )}
                {authError && (
                  <div className="text-xs sm:text-sm text-rose-700 bg-rose-50 border border-rose-200 px-3.5 py-2.5 rounded-xl">
                    {authError}
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-8">
      {/* ── 1. 管理員狀態列與 KPI 摘要 ─────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <Badge className="bg-teal-600 text-white border-0 text-xs sm:text-sm px-3 py-1 rounded-full">
            <ShieldCheck className="w-3.5 h-3.5 mr-1.5" />
            審核管理員：{verifiedUser?.name || verifiedUser?.email}
          </Badge>
          <span className="text-xs text-slate-500 font-mono hidden sm:inline">
            {verifiedUser?.email}
          </span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 px-3 text-xs rounded-xl bg-white/80"
          onClick={resetAuth}
        >
          <LogOut className="w-3.5 h-3.5 mr-1" />
          登出 / 切換帳號
        </Button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className={pendingAll.length > 0 ? "ring-2 ring-amber-400/75 bg-amber-50/80" : ""}>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500">待審核總筆數</div>
              <div className={`text-2xl font-black mt-1 ${pendingAll.length > 0 ? "text-amber-600" : "text-slate-800"}`}>
                {loading ? "—" : pendingAll.length}
              </div>
            </div>
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${pendingAll.length > 0 ? "bg-amber-500 text-white" : "bg-slate-200/70 text-slate-600"}`}>
              <Clock className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500">平板車簽領待審</div>
              <div className="text-2xl font-black text-teal-700 mt-1">
                {loading ? "—" : pendingCartCount}
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-teal-500/15 text-teal-700 flex items-center justify-center">
              <Bus className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500">平板借還待審</div>
              <div className="text-2xl font-black text-orange-600 mt-1">
                {loading ? "—" : pendingSingleCount}
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-orange-500/15 text-orange-600 flex items-center justify-center">
              <Tablet className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500">已完成顯示（最新）</div>
              <div className="text-2xl font-black text-emerald-600 mt-1">
                {completedLatest10.length} / 10
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-700 flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* ── 2. 待審核資料（支援勾選多筆批次審核與單筆一鍵核可） ───── */}
      <Card>
        <CardHeader className="py-3.5 px-4 sm:px-5 border-b border-white/60 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <CardTitle className="text-sm sm:text-base font-bold text-slate-800 flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-600" />
              未審核資料（{filteredPending.length} 筆）
            </CardTitle>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                {[
                  { val: "all" as const, label: `全部 (${pendingAll.length})` },
                  { val: "cart" as const, label: `平板車 (${pendingCartCount})` },
                  { val: "single" as const, label: `平板 (${pendingSingleCount})` },
                ].map((opt) => (
                  <button
                    key={opt.val}
                    type="button"
                    onClick={() => setSourceFilter(opt.val)}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      sourceFilter === opt.val
                        ? "bg-amber-500 text-white shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="relative w-48 sm:w-56">
                <Search className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-slate-400" />
                <Input
                  placeholder="搜尋車號、設備、教師..."
                  className="pl-8 h-8 text-xs bg-white"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>
          </div>

          {/* 多筆勾選批次操作列 */}
          {selectedPendingRowCount > 0 && (
            <div className="rounded-xl bg-teal-50/95 border border-teal-300 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-teal-950">
                <span>
                  已勾選{" "}
                  <span className="px-1.5 py-0.5 rounded bg-teal-600 text-white font-black">
                    {selectedPendingRowCount}
                  </span>{" "}
                  筆待審資料
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedGroups([])}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900 flex items-center gap-0.5"
                >
                  <X className="w-3.5 h-3.5" /> 取消全選
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={quickBusyKey !== null}
                  className="h-8 px-3 text-xs rounded-xl bg-white border-slate-300 text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-300"
                  onClick={() => setReviewTargets(selectedAuditTargets)}
                >
                  批次填寫備註 / 退回
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={quickBusyKey !== null}
                  className="h-8 px-3.5 text-xs rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm"
                  onClick={() => runQuickApprove(selectedAuditTargets, "__BATCH__")}
                >
                  {quickBusyKey === "__BATCH__" ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                      批次寫入中...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                      一鍵核可 ({selectedPendingRowCount} 筆)
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}

          {quickError && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700 flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {quickError}
              </span>
              <button
                type="button"
                onClick={() => setQuickError(null)}
                className="text-rose-500 hover:text-rose-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow className="text-xs">
                  <TableHead className="w-10 text-center">
                    <div className="flex items-center justify-center">
                      <Checkbox
                        aria-label="全選目前待審資料"
                        checked={allFilteredSelected}
                        disabled={filteredPending.length === 0}
                        onCheckedChange={toggleSelectAllFiltered}
                      />
                    </div>
                  </TableHead>
                  <TableHead className="whitespace-nowrap">操作</TableHead>
                  <TableHead className="whitespace-nowrap">類型</TableHead>
                  <TableHead className="whitespace-nowrap">時間</TableHead>
                  <TableHead className="whitespace-nowrap">設備 / 車號</TableHead>
                  <TableHead className="whitespace-nowrap">人員 / 班級用途</TableHead>
                  <TableHead className="whitespace-nowrap">明細 / 備註</TableHead>
                  <TableHead className="whitespace-nowrap">附件</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredPending.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={8}
                      className="text-center py-10 text-xs sm:text-sm text-emerald-700 bg-emerald-50/40"
                    >
                      目前沒有未審核的借還資料
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredPending.map((row) => {
                    const checked = selectedGroupSet.has(row.groupKey);
                    const batchCount = pendingCountByGroup[row.groupKey] || 1;
                    const rowBusy = quickBusyKey === row.groupKey || quickBusyKey === "__BATCH__";

                    return (
                    <TableRow
                      key={row.key}
                      className={`text-xs transition-colors ${
                        checked
                          ? "bg-teal-50/90 hover:bg-teal-100/75"
                          : "bg-amber-50/65 hover:bg-amber-100/65"
                      }`}
                    >
                      <TableCell className="text-center">
                        <div className="flex items-center justify-center">
                          <Checkbox
                            aria-label={`勾選 ${row.primaryLabel}`}
                            checked={checked}
                            onCheckedChange={() => toggleGroup(row.groupKey)}
                          />
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            disabled={quickBusyKey !== null}
                            className="h-7 px-2.5 text-xs rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                            onClick={() =>
                              runQuickApprove([toAuditTarget(row, batchCount)], row.groupKey)
                            }
                            title="一鍵直接核可此筆紀錄"
                          >
                            {rowBusy ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <>
                                <Check className="w-3 h-3 mr-0.5" />
                                核可
                              </>
                            )}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={quickBusyKey !== null}
                            className="h-7 px-2 text-xs rounded-lg border-slate-300 bg-white text-slate-700 hover:bg-rose-50 hover:text-rose-700"
                            onClick={() =>
                              setReviewTargets([toAuditTarget(row, batchCount)])
                            }
                          >
                            備註/退回
                          </Button>
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <div className="flex flex-wrap gap-1 items-center">
                          <Badge
                            variant="outline"
                            className={`text-xs ${
                              row.targetType === "cart"
                                ? "bg-teal-50 text-teal-800 border-teal-200"
                                : "bg-orange-50 text-orange-800 border-orange-200"
                            }`}
                          >
                            {row.targetType === "cart" ? "平板車" : "平板"} · {row.actionType}
                          </Badge>
                          {batchCount > 1 && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-white text-[10px] font-semibold">
                              同批 {batchCount} 台
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-slate-600 whitespace-nowrap">
                        {row.recordTime}
                      </TableCell>
                      <TableCell className="min-w-[190px]">
                        <div className="font-mono font-semibold text-slate-900 whitespace-nowrap">
                          {row.primaryLabel}
                        </div>
                        {row.targetType === "single" && (
                          <TabletMetaBadges
                            row={row.liveTablet}
                            slotFallback={row.slotFallback}
                            compact
                          />
                        )}
                      </TableCell>
                      <TableCell className="min-w-[170px]">
                        <div className="font-semibold text-slate-800">
                          {row.person} · {row.secondaryLabel}
                        </div>
                        <div className="font-mono text-teal-700 text-[11px]">
                          {row.email}
                        </div>
                      </TableCell>
                      <TableCell className="max-w-[220px] text-slate-700">
                        {row.detail && <div>{row.detail}</div>}
                        {row.note && (
                          <div className="text-amber-900 truncate" title={row.note}>
                            註：{row.note}
                          </div>
                        )}
                        {!row.detail && !row.note && <span className="text-slate-300">—</span>}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          {row.sigUrl && (
                            <Button variant="outline" size="sm" asChild className="h-7 px-2 text-xs bg-white">
                              <a href={row.sigUrl} target="_blank" rel="noreferrer">
                                <ExternalLink className="w-3 h-3 mr-1" />
                                簽名
                              </a>
                            </Button>
                          )}
                          {row.pdfUrl && (
                            <Button variant="outline" size="sm" asChild className="h-7 px-2 text-xs bg-white">
                              <a href={row.pdfUrl} target="_blank" rel="noreferrer">
                                <FileText className="w-3 h-3 mr-1" />
                                PDF
                              </a>
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* ── 3. 審核完成資料（僅顯示最新 10 筆） ─────────────────────── */}
      <Card>
        <CardHeader className="py-3.5 px-4 sm:px-5 border-b border-white/60">
          <CardTitle className="text-sm sm:text-base font-bold text-slate-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            審核完成紀錄（最新 10 筆）
          </CardTitle>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow className="text-xs">
                  <TableHead className="whitespace-nowrap">審核狀態</TableHead>
                  <TableHead className="whitespace-nowrap">類型</TableHead>
                  <TableHead className="whitespace-nowrap">借還 / 簽領時間</TableHead>
                  <TableHead className="whitespace-nowrap">設備 / 車號</TableHead>
                  <TableHead className="whitespace-nowrap">人員 / 班級用途</TableHead>
                  <TableHead className="whitespace-nowrap">附件</TableHead>
                  <TableHead className="whitespace-nowrap">調整</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {completedLatest10.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={7}
                      className="text-center py-10 text-xs text-slate-400"
                    >
                      目前尚無已完成審核的紀錄
                    </TableCell>
                  </TableRow>
                ) : (
                  completedLatest10.map((row) => (
                    <TableRow key={`done_${row.key}`} className="text-xs hover:bg-slate-50/80">
                      <TableCell className="whitespace-nowrap">
                        <AuditStatusBadge
                          status={row.auditStatus}
                          reviewer={row.reviewer}
                          auditTime={row.auditTime}
                          auditNote={row.auditNote}
                        />
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <Badge variant="outline" className="text-xs bg-white">
                          {row.targetType === "cart" ? "平板車" : "平板"} · {row.actionType}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-slate-600 whitespace-nowrap">
                        {row.recordTime}
                      </TableCell>
                      <TableCell className="min-w-[180px]">
                        <div className="font-mono font-semibold text-slate-800 whitespace-nowrap">
                          {row.primaryLabel}
                        </div>
                        {row.targetType === "single" && (
                          <TabletMetaBadges
                            row={row.liveTablet}
                            slotFallback={row.slotFallback}
                            compact
                          />
                        )}
                      </TableCell>
                      <TableCell className="min-w-[150px]">
                        <div className="font-medium text-slate-800">
                          {row.person} · {row.secondaryLabel}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          {row.sigUrl && (
                            <Button variant="outline" size="sm" asChild className="h-7 px-2 text-xs">
                              <a href={row.sigUrl} target="_blank" rel="noreferrer">
                                <ExternalLink className="w-3 h-3 mr-1" />
                                簽名
                              </a>
                            </Button>
                          )}
                          {row.pdfUrl && (
                            <Button variant="outline" size="sm" asChild className="h-7 px-2 text-xs">
                              <a href={row.pdfUrl} target="_blank" rel="noreferrer">
                                <FileText className="w-3 h-3 mr-1" />
                                PDF
                              </a>
                            </Button>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs text-slate-600 hover:text-teal-700"
                          onClick={() => setReviewTargets([toAuditTarget(row)])}
                        >
                          修改
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <AuditReviewDialog
        targets={reviewTargets}
        verifiedUser={verifiedUser}
        onClose={() => setReviewTargets([])}
        onSuccess={handleAuditCompleted}
      />
    </div>
  );
}
