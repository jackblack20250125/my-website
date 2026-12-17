import { useState, useMemo } from "react";
import type { SheetRow, SingleBorrowRecord, RepairTicket } from "@/types";
import {
  isBorrowedStatus,
  isIssueStatus,
  parseTabletIdFromRepairDesc,
} from "@/lib/utils";
import TabletMetaBadges from "@/components/TabletMetaBadges";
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
import {
  Search,
  Laptop,
  Wrench,
  QrCode,
  ExternalLink,
  CheckCircle2,
  History,
  ArrowRight,
} from "lucide-react";

export type DashboardDetailMode = "inUse" | "repairing" | null;

interface DashboardStatusModalProps {
  mode: DashboardDetailMode;
  onOpenChange: (open: boolean) => void;
  tabletData: SheetRow[];
  singleLogData: SingleBorrowRecord[];
  repairTickets: RepairTicket[];
  onReturnTablet: (cartId: string, tabletId: string) => void;
  onOpenQr: (tabletRow: SheetRow) => void;
  onOpenRepair: (tabletRow: SheetRow) => void;
  onOpenRestore: (tabletRow: SheetRow) => void;
  onOpenLogs: () => void;
  onGoToTablets: () => void;
}

export default function DashboardStatusModal({
  mode,
  onOpenChange,
  tabletData,
  singleLogData,
  repairTickets,
  onReturnTablet,
  onOpenQr,
  onOpenRepair,
  onOpenRestore,
  onOpenLogs,
  onGoToTablets,
}: DashboardStatusModalProps) {
  const [search, setSearch] = useState("");
  const open = mode !== null;

  // 每台設備最新一筆「借出」紀錄反查表
  const latestBorrowByTablet = useMemo(() => {
    const map: Record<string, SingleBorrowRecord> = {};
    const sorted = [...singleLogData]
      .filter((l) => l["動作類型"] === "單機借出")
      .sort((a, b) =>
        String(b["借還時間"] || "").localeCompare(String(a["借還時間"] || ""))
      );
    sorted.forEach((log) => {
      const tid = String(log["設備ID"] || "").trim();
      if (tid && !map[tid]) map[tid] = log;
    });
    return map;
  }, [singleLogData]);

  // 每台設備最新報修單 & 全校平板報修紀錄清單
  const { latestTicketByTablet, recentTabletTickets } = useMemo(() => {
    const map: Record<string, RepairTicket> = {};
    const list: Array<RepairTicket & { parsedTabletId: string }> = [];
    repairTickets.forEach((t) => {
      const tid = parseTabletIdFromRepairDesc(t.desc);
      if (!tid) return;
      list.push({ ...t, parsedTabletId: tid });
      if (!map[tid]) map[tid] = t;
    });
    return { latestTicketByTablet: map, recentTabletTickets: list };
  }, [repairTickets]);

  const targetTablets = useMemo(() => {
    if (!mode) return [];
    const base = tabletData.filter((row) =>
      mode === "inUse"
        ? isBorrowedStatus(row["設備狀態"])
        : isIssueStatus(row["設備狀態"])
    );
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter((row) => {
      const tid = String(row["設備ID"] || "").trim();
      const borrowLog = latestBorrowByTablet[tid];
      const ticket = latestTicketByTablet[tid];
      return [
        row["設備ID"],
        row["平板車ID"],
        row["平板位置編號"],
        row["財產編號"],
        row["設備序號"],
        row["型號"],
        row["設備狀態"],
        row["外借備註"],
        row["備註"],
        borrowLog?.["借用人"],
        borrowLog?.["班級用途"],
        ticket?.name,
        ticket?.desc,
        ticket?.summary,
      ].some((v) => String(v || "").toLowerCase().includes(q));
    });
  }, [mode, tabletData, search, latestBorrowByTablet, latestTicketByTablet]);

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) setSearch("");
        onOpenChange(isOpen);
      }}
    >
      <DialogContent className="max-w-5xl max-h-[85vh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="px-5 py-4 border-b border-slate-200/80 space-y-1 shrink-0">
          <DialogTitle className="text-base sm:text-lg font-bold flex items-center gap-2">
            {mode === "inUse" ? (
              <>
                <Laptop className="w-5 h-5 text-sky-600" />
                目前借出中平板明細（共 {targetTablets.length} 台）
              </>
            ) : (
              <>
                <Wrench className="w-5 h-5 text-amber-600" />
                維修 / 故障平板明細（共 {targetTablets.length} 台）
              </>
            )}
          </DialogTitle>
          <DialogDescription className="text-xs sm:text-sm">
            {mode === "inUse"
              ? "檢視目前外借／使用中平板的借用人、歸還日期與備註，可直接點擊歸還或產生掃碼 QR Code。"
              : "檢視目前待維修／損壞設備與學校報修進度，維修完成後可直接點擊「恢復正常」。"}
          </DialogDescription>
        </DialogHeader>

        <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2.5 bg-slate-50/70 shrink-0">
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-slate-400" />
            <Input
              placeholder="搜尋設備ID、位置、序號、人員..."
              className="pl-8 h-8 text-xs bg-white"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {mode === "inUse" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs bg-white"
                onClick={() => {
                  onOpenChange(false);
                  onOpenLogs();
                }}
              >
                <History className="w-3.5 h-3.5 mr-1.5 text-amber-600" />
                完整借還紀錄 ({singleLogData.length})
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                asChild
                className="h-8 text-xs bg-white"
              >
                <a href="../repair.html" target="_blank" rel="noreferrer">
                  <ExternalLink className="w-3.5 h-3.5 mr-1.5 text-rose-600" />
                  學校報修系統
                </a>
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              className="h-8 text-xs bg-slate-800 hover:bg-slate-700 text-white"
              onClick={() => {
                onOpenChange(false);
                onGoToTablets();
              }}
            >
              前往平板資料
              <ArrowRight className="w-3.5 h-3.5 ml-1" />
            </Button>
          </div>
        </div>

        <div className="flex-1 overflow-auto min-h-0">
          {mode === "inUse" ? (
            <Table>
              <TableHeader className="bg-slate-50 sticky top-0 z-10">
                <TableRow className="text-xs">
                  <TableHead className="whitespace-nowrap">操作</TableHead>
                  <TableHead className="whitespace-nowrap">平板車 / 設備與編號</TableHead>
                  <TableHead className="whitespace-nowrap">狀態</TableHead>
                  <TableHead className="whitespace-nowrap">借用人 / 班級用途</TableHead>
                  <TableHead className="whitespace-nowrap">借出時間 / 預計歸還</TableHead>
                  <TableHead className="whitespace-nowrap">外借備註 / 簽名</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {targetTablets.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="text-center py-12 text-xs sm:text-sm text-slate-400"
                    >
                      目前沒有借出中的平板
                    </TableCell>
                  </TableRow>
                ) : (
                  targetTablets.map((row, idx) => {
                    const tid = String(row["設備ID"] || "").trim();
                    const cid = String(row["平板車ID"] || "").trim();
                    const model = String(row["型號"] || row["設備類型"] || "").trim();
                    const borrowLog = latestBorrowByTablet[tid];
                    return (
                      <TableRow
                        key={row._rowId || `${tid}_${idx}`}
                        className="text-xs bg-amber-50/75 hover:bg-amber-100/70"
                      >
                        <TableCell className="whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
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
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              title="顯示此平板 QR Code"
                              className="h-7 w-7 rounded-lg border-slate-200 bg-white text-slate-600 hover:text-amber-700 hover:border-amber-300"
                              onClick={() => {
                                onOpenChange(false);
                                onOpenQr(row);
                              }}
                            >
                              <QrCode className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                        <TableCell className="min-w-[210px]">
                          <div className="font-mono font-semibold text-slate-900 whitespace-nowrap">
                            {cid ? `${cid}車` : "未歸屬"} · {tid}
                            {model ? ` (${model})` : ""}
                          </div>
                          <TabletMetaBadges row={row} compact />
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <Badge className="text-xs bg-amber-600 text-white border-0">
                            {String(row["設備狀態"] || "外借中")}
                          </Badge>
                        </TableCell>
                        <TableCell className="min-w-[160px]">
                          {borrowLog ? (
                            <div>
                              <div className="font-semibold text-slate-800">
                                {borrowLog["借用人"]}
                                {borrowLog["班級用途"] ? ` · ${borrowLog["班級用途"]}` : ""}
                              </div>
                              <div className="font-mono text-xs text-teal-700">
                                {borrowLog["驗證信箱"]}
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-400">試算表直接標記</span>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-slate-600">
                          {borrowLog ? (
                            <div className="space-y-0.5 font-mono">
                              <div>{borrowLog["借還時間"]}</div>
                              {borrowLog["預計歸還"] && (
                                <div className="text-amber-800 font-semibold">
                                  預還：{borrowLog["預計歸還"]}
                                </div>
                              )}
                            </div>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        <TableCell className="max-w-[240px]">
                          <div className="space-y-1">
                            {row["外借備註"] && (
                              <div className="text-amber-950 font-medium break-words">
                                {String(row["外借備註"])}
                              </div>
                            )}
                            {borrowLog?.["簽名檔連結"] && (
                              <Button
                                variant="outline"
                                size="sm"
                                asChild
                                className="h-6 px-2 text-xs bg-white"
                              >
                                <a
                                  href={borrowLog["簽名檔連結"]}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  <ExternalLink className="w-3 h-3 mr-1" />
                                  簽名圖
                                </a>
                              </Button>
                            )}
                            {!row["外借備註"] && !borrowLog?.["簽名檔連結"] && (
                              <span className="text-slate-300">—</span>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          ) : (
            <div className="space-y-4">
              <Table>
                <TableHeader className="bg-slate-50 sticky top-0 z-10">
                  <TableRow className="text-xs">
                    <TableHead className="whitespace-nowrap">操作</TableHead>
                    <TableHead className="whitespace-nowrap">平板車 / 設備與編號</TableHead>
                    <TableHead className="whitespace-nowrap">設備狀態</TableHead>
                    <TableHead className="whitespace-nowrap">報修系統進度</TableHead>
                    <TableHead className="whitespace-nowrap">問題說明 / 備註</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {targetTablets.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        className="text-center py-10 text-xs sm:text-sm text-slate-400"
                      >
                        目前沒有維修或故障中的平板
                      </TableCell>
                    </TableRow>
                  ) : (
                    targetTablets.map((row, idx) => {
                      const tid = String(row["設備ID"] || "").trim();
                      const cid = String(row["平板車ID"] || "").trim();
                      const model = String(row["型號"] || row["設備類型"] || "").trim();
                      const ticket = latestTicketByTablet[tid];
                      return (
                        <TableRow
                          key={row._rowId || `${tid}_${idx}`}
                          className="text-xs bg-rose-50/75 hover:bg-rose-100/70"
                        >
                          <TableCell className="whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                className="h-7 px-2.5 text-xs rounded-lg bg-teal-600 hover:bg-teal-700 text-white"
                                onClick={() => {
                                  onOpenChange(false);
                                  onOpenRestore(row);
                                }}
                              >
                                <CheckCircle2 className="w-3 h-3 mr-1" />
                                恢復正常
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 px-2 text-xs rounded-lg border-rose-300 text-rose-700 bg-white hover:bg-rose-50"
                                onClick={() => {
                                  onOpenChange(false);
                                  onOpenRepair(row);
                                }}
                              >
                                <Wrench className="w-3 h-3 mr-1" />
                                報修
                              </Button>
                            </div>
                          </TableCell>
                          <TableCell className="min-w-[210px]">
                            <div className="font-mono font-semibold text-slate-900 whitespace-nowrap">
                              {cid ? `${cid}車` : "未歸屬"} · {tid}
                              {model ? ` (${model})` : ""}
                            </div>
                            <TabletMetaBadges row={row} compact />
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <Badge className="text-xs bg-rose-600 text-white border-0">
                              {String(row["設備狀態"] || "損壞")}
                            </Badge>
                          </TableCell>
                          <TableCell className="min-w-[160px]">
                            {ticket ? (
                              <div className="space-y-0.5">
                                <Badge
                                  variant="outline"
                                  className="text-xs bg-white text-slate-800 border-slate-300"
                                >
                                  {ticket.status || "報修中"}
                                </Badge>
                                <div className="text-xs text-slate-500 font-mono">
                                  {ticket.time}
                                  {ticket.name ? ` · ${ticket.name}` : ""}
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-400">尚未對應線上報修單</span>
                            )}
                          </TableCell>
                          <TableCell className="max-w-[280px] text-slate-700">
                            <div className="space-y-0.5 break-words">
                              {ticket?.desc && <div>{ticket.desc}</div>}
                              {ticket?.summary && (
                                <div className="text-emerald-700 font-medium">
                                  處理：{ticket.summary}
                                </div>
                              )}
                              {!ticket?.desc && (row["備註"] || row["外借備註"]) && (
                                <div>
                                  {String(row["備註"] || row["外借備註"])}
                                </div>
                              )}
                              {!ticket?.desc && !row["備註"] && !row["外借備註"] && (
                                <span className="text-slate-300">—</span>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>

              {recentTabletTickets.length > 0 && (
                <div className="px-5 pb-4 space-y-2">
                  <div className="text-xs font-bold text-slate-600">
                    近期學校報修系統平板案件（{recentTabletTickets.length} 筆）
                  </div>
                  <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                    <Table>
                      <TableHeader className="bg-slate-50">
                        <TableRow className="text-xs">
                          <TableHead className="whitespace-nowrap">報修時間</TableHead>
                          <TableHead className="whitespace-nowrap">設備ID</TableHead>
                          <TableHead className="whitespace-nowrap">進度</TableHead>
                          <TableHead className="whitespace-nowrap">報修人 / 地點</TableHead>
                          <TableHead className="whitespace-nowrap">說明 / 處理概況</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {recentTabletTickets.slice(0, 10).map((t, i) => (
                          <TableRow key={`${t.parsedTabletId}_${t.time}_${i}`} className="text-xs">
                            <TableCell className="font-mono whitespace-nowrap text-slate-600">
                              {t.time || "—"}
                            </TableCell>
                            <TableCell className="font-mono font-semibold whitespace-nowrap">
                              {t.parsedTabletId}
                            </TableCell>
                            <TableCell className="whitespace-nowrap">
                              <Badge
                                className={`text-xs border-0 ${
                                  t.status === "已完成"
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "bg-amber-100 text-amber-800"
                                }`}
                              >
                                {t.status || "報修中"}
                              </Badge>
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-slate-700">
                              {[t.name, t.location].filter(Boolean).join(" · ") || "—"}
                            </TableCell>
                            <TableCell className="max-w-[260px] text-slate-600 truncate">
                              {t.summary ? `[處理] ${t.summary}` : t.desc || "—"}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
