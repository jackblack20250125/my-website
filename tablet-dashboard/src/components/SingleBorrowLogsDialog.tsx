import { useState, useMemo } from "react";
import type { SingleBorrowRecord, SheetRow, VerifiedUser } from "@/types";
import { isBorrowedStatus, normalizeAuditStatus } from "@/lib/utils";
import TabletMetaBadges from "@/components/TabletMetaBadges";
import {
  AuditToolbar,
  AuditStatusBadge,
  AdminLoginDialog,
  AuditReviewDialog,
  type AuditStatusFilter,
  type AuditTargetItem,
} from "@/components/AuditControls";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Search, ExternalLink, History, QrCode } from "lucide-react";

interface SingleBorrowLogsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  singleLogData: SingleBorrowRecord[];
  tabletData: SheetRow[];
  onReturnTablet: (cartId: string, tabletId: string) => void;
  onOpenQr: (tabletRow: SheetRow) => void;
  verifiedUser?: VerifiedUser | null;
  onUserVerified?: (user: VerifiedUser) => void;
  onUserReset?: () => void;
  onRefreshData?: () => Promise<void> | void;
}

export default function SingleBorrowLogsDialog({
  open,
  onOpenChange,
  singleLogData,
  tabletData,
  onReturnTablet,
  onOpenQr,
  verifiedUser = null,
  onUserVerified,
  onUserReset,
  onRefreshData,
}: SingleBorrowLogsDialogProps) {
  const [actionFilter, setActionFilter] = useState<string>("all");
  const [auditFilter, setAuditFilter] = useState<AuditStatusFilter>("all");
  const [search, setSearch] = useState("");
  const [showAdminLogin, setShowAdminLogin] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<AuditTargetItem | null>(null);

  const tabletById = useMemo(() => {
    const map: Record<string, SheetRow> = {};
    tabletData.forEach((t) => {
      const id = String(t["設備ID"] || "").trim();
      if (id) map[id] = t;
    });
    return map;
  }, [tabletData]);

  // 記錄每台設備目前最新一筆紀錄，以識別尚未歸還的當筆借出紀錄
  const latestBorrowKeyByTablet = useMemo(() => {
    const sorted = [...singleLogData].sort((a, b) =>
      String(b["借還時間"] || "").localeCompare(String(a["借還時間"] || ""))
    );
    const seen = new Set<string>();
    const activeBorrowKey: Record<string, string> = {};
    sorted.forEach((log) => {
      const tid = String(log["設備ID"] || "").trim();
      if (!tid || seen.has(tid)) return;
      seen.add(tid);
      if (log["動作類型"] === "單機借出") {
        activeBorrowKey[tid] = `${log["紀錄ID"]}_${log["借還時間"]}`;
      }
    });
    return activeBorrowKey;
  }, [singleLogData]);

  const pendingAuditCount = useMemo(
    () =>
      singleLogData.filter((l) => normalizeAuditStatus(l["審核狀態"]) === "待審核")
        .length,
    [singleLogData]
  );

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...singleLogData]
      .sort((a, b) =>
        String(b["借還時間"] || "").localeCompare(String(a["借還時間"] || ""))
      )
      .filter((log) => {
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
        const liveRow = tabletById[String(log["設備ID"] || "").trim()];
        return [
          log["紀錄ID"],
          log["設備ID"],
          log["所屬平板車ID"],
          log["位置編號"],
          liveRow?.["財產編號"],
          liveRow?.["設備序號"],
          liveRow?.["型號"],
          log["借用人"],
          log["驗證信箱"],
          log["班級用途"],
          log["備註"],
          log["審核人"],
          log["審核備註"],
        ].some((v) => String(v || "").toLowerCase().includes(q));
      });
  }, [singleLogData, actionFilter, auditFilter, search, tabletById]);

  const buildFallbackRow = (log: SingleBorrowRecord): SheetRow => ({
    設備ID: log["設備ID"],
    平板車ID: log["所屬平板車ID"],
    平板位置編號: log["位置編號"],
    設備狀態: "外借中",
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[85vh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="px-5 py-4 border-b border-slate-200/80 space-y-1 shrink-0">
          <DialogTitle className="text-base sm:text-lg font-bold flex items-center gap-2">
            <History className="w-5 h-5 text-amber-600" />
            借還紀錄（共 {filteredLogs.length} 筆）
          </DialogTitle>
          <DialogDescription className="text-xs sm:text-sm">
            橘色列代表該設備目前仍為外借中，可在借出紀錄最前方直接點選「歸還」或掃描「QR Code」歸還。
          </DialogDescription>
        </DialogHeader>

        <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2.5 bg-slate-50/70 shrink-0">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
            {[
              { val: "all", label: "全部" },
              { val: "單機借出", label: "借出" },
              { val: "單機歸還", label: "歸還" },
            ].map((opt) => (
              <button
                key={opt.val}
                type="button"
                onClick={() => setActionFilter(opt.val)}
                className={`px-3 py-1 rounded-md font-medium transition-colors ${
                  actionFilter === opt.val
                    ? "bg-amber-500 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-slate-400" />
            <Input
              placeholder="搜尋設備ID、位置、序號、借用人..."
              className="pl-8 h-8 text-xs bg-white"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <AuditToolbar
          pendingCount={pendingAuditCount}
          auditFilter={auditFilter}
          onAuditFilterChange={setAuditFilter}
          verifiedUser={verifiedUser}
          onOpenLogin={() => setShowAdminLogin(true)}
          onResetAuth={() => onUserReset?.()}
        />

        <div className="flex-1 overflow-auto min-h-0">
          <Table>
            <TableHeader className="bg-slate-50 sticky top-0 z-10">
              <TableRow className="text-xs">
                <TableHead className="whitespace-nowrap">操作</TableHead>
                <TableHead className="whitespace-nowrap">組長審核</TableHead>
                <TableHead className="whitespace-nowrap">借還時間</TableHead>
                <TableHead className="whitespace-nowrap">動作</TableHead>
                <TableHead className="whitespace-nowrap">平板車 / 設備與編號</TableHead>
                <TableHead className="whitespace-nowrap">借用人 / 驗證信箱</TableHead>
                <TableHead className="whitespace-nowrap">班級用途</TableHead>
                <TableHead className="whitespace-nowrap">預計歸還</TableHead>
                <TableHead className="whitespace-nowrap">備註</TableHead>
                <TableHead className="whitespace-nowrap">簽名</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredLogs.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={10}
                    className="text-center py-12 text-xs text-slate-400"
                  >
                    目前尚無借還紀錄
                  </TableCell>
                </TableRow>
              ) : (
                filteredLogs.map((log, i) => {
                  const isBorrow = log["動作類型"] === "單機借出";
                  const tid = String(log["設備ID"] || "").trim();
                  const liveRow = tabletById[tid];
                  const cid = String(
                    liveRow?.["平板車ID"] ?? log["所屬平板車ID"] ?? ""
                  ).trim();
                  const rowKey = `${log["紀錄ID"]}_${log["借還時間"]}`;
                  const liveStillBorrowed =
                    isBorrow &&
                    liveRow &&
                    isBorrowedStatus(liveRow["設備狀態"]) &&
                    latestBorrowKeyByTablet[tid] === rowKey;
                  const targetRowForQr = liveRow || buildFallbackRow(log);

                  return (
                    <TableRow
                      key={log._rowId || `${rowKey}_${i}`}
                      className={`text-xs ${
                        liveStillBorrowed
                          ? "bg-amber-50/90 hover:bg-amber-100/75 font-medium"
                          : "hover:bg-slate-50/80"
                      }`}
                    >
                      <TableCell className="whitespace-nowrap">
                        {isBorrow ? (
                          <div className="flex items-center gap-1.5">
                            {liveStillBorrowed ? (
                              <Button
                                type="button"
                                size="sm"
                                className="h-7 px-2.5 text-xs rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm"
                                onClick={() => {
                                  onOpenChange(false);
                                  onReturnTablet(cid, tid);
                                }}
                              >
                                歸還
                              </Button>
                            ) : (
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 text-xs">
                                已歸還
                              </span>
                            )}
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              title="開啟此平板借還 QR Code"
                              className="h-7 w-7 rounded-lg border-slate-200 bg-white text-slate-600 hover:text-amber-700 hover:border-amber-300"
                              onClick={() => {
                                onOpenChange(false);
                                onOpenQr(targetRowForQr);
                              }}
                            >
                              <QrCode className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </TableCell>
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
                                  targetType: "single",
                                  recordId: String(log["紀錄ID"] || ""),
                                  title: `${log["設備ID"]} · ${log["動作類型"].replace("單機", "")}`,
                                  subtitle: `${log["借用人"]} (${log["班級用途"]}) · ${log["借還時間"]}（同批次一併核定）`,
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
                        {log["借還時間"]}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <Badge
                          className={`text-xs ${
                            isBorrow
                              ? "bg-amber-500 text-white border-0"
                              : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          }`}
                        >
                          {log["動作類型"]}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-slate-800 min-w-[200px]">
                        <div className="font-mono font-semibold whitespace-nowrap">
                          {log["所屬平板車ID"] || "未歸屬"} · {log["設備ID"]}
                          {liveRow?.["型號"] ? ` (${liveRow["型號"]})` : ""}
                        </div>
                        <TabletMetaBadges
                          row={liveRow}
                          slotFallback={log["位置編號"]}
                          compact
                        />
                      </TableCell>
                      <TableCell className="min-w-[170px]">
                        <div className="font-medium text-slate-800">
                          {log["借用人"]}
                        </div>
                        <div className="font-mono text-xs text-teal-700">
                          {log["驗證信箱"]}
                        </div>
                      </TableCell>
                      <TableCell className="font-medium text-slate-800 whitespace-nowrap">
                        {log["班級用途"]}
                      </TableCell>
                      <TableCell className="text-xs text-slate-600 whitespace-nowrap">
                        {log["預計歸還"] || "—"}
                      </TableCell>
                      <TableCell className="text-xs text-slate-600 max-w-[200px] truncate">
                        {log["備註"] || "—"}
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
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </DialogContent>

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
    </Dialog>
  );
}
