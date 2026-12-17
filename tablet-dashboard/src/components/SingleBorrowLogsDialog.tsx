import { useState, useMemo } from "react";
import type { SingleBorrowRecord, SheetRow } from "@/types";
import { isBorrowedStatus } from "@/lib/utils";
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
import { Search, ExternalLink, History } from "lucide-react";

interface SingleBorrowLogsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  singleLogData: SingleBorrowRecord[];
  tabletData: SheetRow[];
}

export default function SingleBorrowLogsDialog({
  open,
  onOpenChange,
  singleLogData,
  tabletData,
}: SingleBorrowLogsDialogProps) {
  const [actionFilter, setActionFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  const tabletById = useMemo(() => {
    const map: Record<string, SheetRow> = {};
    tabletData.forEach((t) => {
      const id = String(t["設備ID"] || "").trim();
      if (id) map[id] = t;
    });
    return map;
  }, [tabletData]);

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
        ].some((v) => String(v || "").toLowerCase().includes(q));
      });
  }, [singleLogData, actionFilter, search, tabletById]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[85vh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="px-5 py-4 border-b border-slate-200/80 space-y-1 shrink-0">
          <DialogTitle className="text-base sm:text-lg font-bold flex items-center gap-2">
            <History className="w-5 h-5 text-amber-600" />
            單機借還紀錄（共 {filteredLogs.length} 筆）
          </DialogTitle>
          <DialogDescription className="text-xs sm:text-sm">
            橘色列代表該設備目前仍為外借中狀態，可搭配平板資料清單直接點選歸還。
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

        <div className="flex-1 overflow-auto min-h-0">
          <Table>
            <TableHeader className="bg-slate-50 sticky top-0 z-10">
              <TableRow className="text-xs">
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
                    colSpan={8}
                    className="text-center py-12 text-xs text-slate-400"
                  >
                    目前尚無單機借還紀錄
                  </TableCell>
                </TableRow>
              ) : (
                filteredLogs.map((log, i) => {
                  const isBorrow = log["動作類型"] === "單機借出";
                  const liveRow = tabletById[String(log["設備ID"] || "").trim()];
                  const liveStillBorrowed =
                    isBorrow && liveRow && isBorrowedStatus(liveRow["設備狀態"]);

                  return (
                    <TableRow
                      key={log._rowId || `${log["紀錄ID"]}_${i}`}
                      className={`text-xs ${
                        liveStillBorrowed
                          ? "bg-amber-50/90 hover:bg-amber-100/75 font-medium"
                          : "hover:bg-slate-50/80"
                      }`}
                    >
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
    </Dialog>
  );
}
