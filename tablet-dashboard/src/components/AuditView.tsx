import { useState, useMemo } from "react";
import { ALLOWED_DOMAIN } from "@/config";
import type {
  SignLogRecord,
  SingleBorrowRecord,
  SheetRow,
  VerifiedUser,
} from "@/types";
import { formatKeyId, normalizeAuditStatus } from "@/lib/utils";
import { useGoogleAuth } from "@/hooks/useGoogleAuth";
import TabletMetaBadges from "@/components/TabletMetaBadges";
import {
  AuditStatusBadge,
  AuditReviewDialog,
  type AuditTargetItem,
} from "@/components/AuditControls";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
} from "lucide-react";

interface AuditViewProps {
  logData: SignLogRecord[];
  singleLogData: SingleBorrowRecord[];
  tabletData: SheetRow[];
  loading: boolean;
  verifiedUser: VerifiedUser | null;
  onUserVerified: (user: VerifiedUser) => void;
  onUserReset: () => void;
  onRefreshData: () => Promise<void> | void;
}

interface UnifiedAuditRow {
  key: string;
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

export default function AuditView({
  logData,
  singleLogData,
  tabletData,
  loading,
  verifiedUser,
  onUserVerified,
  onUserReset,
  onRefreshData,
}: AuditViewProps) {
  const [sourceFilter, setSourceFilter] = useState<"all" | "cart" | "single">("all");
  const [search, setSearch] = useState("");
  const [reviewTarget, setReviewTarget] = useState<AuditTargetItem | null>(null);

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
      const keyNo = formatKeyId(log["鑰匙編號"]);
      return {
        key: log._rowId || `cart_${log["紀錄ID"]}_${i}`,
        targetType: "cart",
        recordId: String(log["紀錄ID"] || "").trim(),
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
      const tid = String(log["設備ID"] || "").trim();
      const liveTablet = tabletById[tid];
      return {
        key: log._rowId || `single_${log["紀錄ID"]}_${i}`,
        targetType: "single",
        recordId: String(log["紀錄ID"] || "").trim(),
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

  const openReview = (row: UnifiedAuditRow) => {
    setReviewTarget({
      targetType: row.targetType,
      recordId: row.recordId,
      title: `${row.targetType === "cart" ? "平板車" : "平板"} ${row.primaryLabel} · ${row.actionType}`,
      subtitle: `${row.person}（${row.secondaryLabel}）· ${row.recordTime}${
        row.targetType === "single" ? "（同批次一併核定）" : ""
      }`,
      currentStatus: row.auditStatus,
      currentNote: row.auditNote,
    });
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

      {/* ── 2. 待審核資料 ─────────────────────────────────────────── */}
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
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow className="text-xs">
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
                      colSpan={7}
                      className="text-center py-10 text-xs sm:text-sm text-emerald-700 bg-emerald-50/40"
                    >
                      目前沒有未審核的借還資料
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredPending.map((row) => (
                    <TableRow key={row.key} className="text-xs bg-amber-50/65 hover:bg-amber-100/65">
                      <TableCell className="whitespace-nowrap">
                        <Button
                          type="button"
                          size="sm"
                          className="h-7 px-3 text-xs rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-semibold"
                          onClick={() => openReview(row)}
                        >
                          審核
                        </Button>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <div className="flex flex-col gap-1 items-start">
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
                  ))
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
                          onClick={() => openReview(row)}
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
        target={reviewTarget}
        verifiedUser={verifiedUser}
        onClose={() => setReviewTarget(null)}
        onSuccess={onRefreshData}
      />
    </div>
  );
}
