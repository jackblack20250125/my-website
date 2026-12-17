import { useState, useMemo, useRef, useEffect, useCallback, type ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Search,
  LayoutGrid,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  X,
  ChevronDown,
  ArrowLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react";
import type { ColDef, SheetRow, TableViewState } from "@/types";
import { formatKeyId, isBorrowedStatus, isIssueStatus } from "@/lib/utils";

interface DataTableProps {
  title: string;
  allColumns: ColDef[];
  data: SheetRow[];
  loading: boolean;
  error: string | null;
  statusKey: string;
  headerAction?: ReactNode;
  rowActionsLabel?: string;
  renderRowActions?: (row: SheetRow) => ReactNode;
  viewState?: TableViewState;
  onViewStateChange?: (next: TableViewState) => void;
  backAction?: { label: string; onClick: () => void } | null;
  linkColumn?: {
    key: string;
    title?: string;
    onClick: (value: string, row: SheetRow) => void;
  };
}

const PAGE_SIZE_OPTIONS = [
  { value: 25, label: "25" },
  { value: 50, label: "50" },
  { value: 100, label: "100" },
  { value: 0, label: "全部" },
] as const;

export default function DataTable({
  title,
  allColumns,
  data,
  loading,
  error,
  statusKey,
  headerAction,
  rowActionsLabel = "操作",
  renderRowActions,
  viewState,
  onViewStateChange,
  backAction,
  linkColumn,
}: DataTableProps) {
  const [internalViewState, setInternalViewState] = useState<TableViewState>({
    searchTerm: "",
    filters: {},
    sortConfig: null,
    page: 1,
  });

  const activeState = viewState ?? internalViewState;
  const { searchTerm, filters, sortConfig, page } = activeState;

  const updateViewState = useCallback(
    (updater: (prev: TableViewState) => TableViewState) => {
      if (onViewStateChange && viewState) {
        onViewStateChange(updater(viewState));
      } else {
        setInternalViewState(updater);
      }
    },
    [onViewStateChange, viewState]
  );

  const [pageSize, setPageSize] = useState<number>(50);
  const [visibleColumns, setVisibleColumns] = useState<Record<string, boolean>>(() =>
    allColumns.reduce((acc, c) => ({ ...acc, [c.key]: c.defaultVisible }), {})
  );

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const topScrollRef = useRef<HTMLDivElement | null>(null);
  const syncingScrollRef = useRef<"main" | "top" | null>(null);
  const [scrollInfo, setScrollInfo] = useState({
    overflowX: false,
    scrollWidth: 0,
    canScrollLeft: false,
    canScrollRight: false,
  });

  const toggleColumn = (k: string) => setVisibleColumns((p) => ({ ...p, [k]: !p[k] }));
  const toggleAll = (v: boolean) =>
    setVisibleColumns(allColumns.reduce((a, c) => ({ ...a, [c.key]: v }), {}));

  const handleSort = (key: string) =>
    updateViewState((p) => ({
      ...p,
      page: 1,
      sortConfig:
        p.sortConfig?.key === key
          ? p.sortConfig.direction === "asc"
            ? { key, direction: "desc" }
            : null
          : { key, direction: "asc" },
    }));

  const processed = useMemo(() => {
    let r = [...data];
    if (searchTerm) {
      const t = searchTerm.toLowerCase();
      r = r.filter((row) =>
        allColumns.some((c) => String(row[c.key] || "").toLowerCase().includes(t))
      );
    }
    // 同欄位多選為 OR，跨欄位為 AND
    Object.entries(filters).forEach(([k, selectedValues]) => {
      if (selectedValues && selectedValues.length > 0) {
        r = r.filter((row) => {
          const raw = String(row[k] || "").trim();
          const matchVal = raw === "" ? "(空白 / 未填寫)" : raw;
          return selectedValues.includes(matchVal);
        });
      }
    });
    if (sortConfig) {
      r.sort((a, b) => {
        const cmp = String(a[sortConfig.key] || "").localeCompare(
          String(b[sortConfig.key] || ""),
          "zh-TW",
          { numeric: true }
        );
        return sortConfig.direction === "asc" ? cmp : -cmp;
      });
    }
    return r;
  }, [data, searchTerm, filters, sortConfig, allColumns]);

  const totalPages =
    pageSize === 0 ? 1 : Math.max(1, Math.ceil(processed.length / pageSize));
  const safePage = Math.min(Math.max(page, 1), totalPages);
  const startIndex = pageSize === 0 ? 0 : (safePage - 1) * pageSize;
  const pagedRows = useMemo(
    () =>
      pageSize === 0
        ? processed
        : processed.slice(startIndex, startIndex + pageSize),
    [processed, pageSize, startIndex]
  );

  // 監測容器寬度與表格內容寬度，決定是否顯示頂部同步橫向捲軸
  const measureHorizontalScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const sw = el.scrollWidth;
    const cw = el.clientWidth;
    const sl = el.scrollLeft;
    const overflowX = sw > cw + 2;
    const canScrollLeft = sl > 2;
    const canScrollRight = sl + cw < sw - 2;
    setScrollInfo((prev) =>
      prev.overflowX === overflowX &&
      prev.scrollWidth === sw &&
      prev.canScrollLeft === canScrollLeft &&
      prev.canScrollRight === canScrollRight
        ? prev
        : { overflowX, scrollWidth: sw, canScrollLeft, canScrollRight }
    );
    if (topScrollRef.current && topScrollRef.current.scrollLeft !== sl) {
      topScrollRef.current.scrollLeft = sl;
    }
  }, []);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const raf = requestAnimationFrame(measureHorizontalScroll);
    const observer = new ResizeObserver(measureHorizontalScroll);
    observer.observe(el);
    if (el.firstElementChild) {
      observer.observe(el.firstElementChild);
    }
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [measureHorizontalScroll, pagedRows.length, visibleColumns, loading]);

  const handleMainScroll = () => {
    const main = scrollContainerRef.current;
    if (!main) return;
    if (syncingScrollRef.current === "top") {
      syncingScrollRef.current = null;
      return;
    }
    if (topScrollRef.current) {
      syncingScrollRef.current = "main";
      topScrollRef.current.scrollLeft = main.scrollLeft;
    }
    measureHorizontalScroll();
  };

  const handleTopScroll = () => {
    const top = topScrollRef.current;
    const main = scrollContainerRef.current;
    if (!top || !main) return;
    if (syncingScrollRef.current === "main") {
      syncingScrollRef.current = null;
      return;
    }
    syncingScrollRef.current = "top";
    main.scrollLeft = top.scrollLeft;
    measureHorizontalScroll();
  };

  const scrollHorizontalBy = (delta: number) => {
    scrollContainerRef.current?.scrollBy({ left: delta, behavior: "smooth" });
  };

  const handleMainWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const main = scrollContainerRef.current;
    if (!main || !scrollInfo.overflowX) return;
    // Windows 桌面滑鼠按住 Shift + 滾輪直接橫向捲動
    if (e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      main.scrollLeft += e.deltaY;
    }
  };

  const handleTopWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const main = scrollContainerRef.current;
    if (!main || !scrollInfo.overflowX) return;
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (delta !== 0) {
      e.preventDefault();
      main.scrollLeft += delta;
    }
  };

  const clearFilters = () => {
    updateViewState(() => ({
      searchTerm: "",
      filters: {},
      sortConfig: null,
      page: 1,
    }));
  };

  const removeSingleFilter = (key: string, val?: string) => {
    updateViewState((p) => {
      if (!val) {
        const next = { ...p.filters };
        delete next[key];
        return { ...p, filters: next, page: 1 };
      }
      const updated = (p.filters[key] || []).filter((item) => item !== val);
      return { ...p, filters: { ...p.filters, [key]: updated }, page: 1 };
    });
  };

  const goToPage = (nextPage: number) => {
    const clamped = Math.min(Math.max(nextPage, 1), totalPages);
    updateViewState((p) => ({ ...p, page: clamped }));
    scrollContainerRef.current?.scrollTo({ top: 0 });
  };

  const hasFilter =
    Object.values(filters).some((vals) => vals && vals.length > 0) ||
    searchTerm !== "" ||
    !!sortConfig;

  // 篩選後的狀態統計
  const filteredStats = useMemo(() => {
    const total = processed.length;
    const good = processed.filter((d) =>
      ["在庫", "可借用", "正常", "正常使用"].some((s) => String(d[statusKey] || "").includes(s))
    ).length;
    const inUse = processed.filter((d) => isBorrowedStatus(d[statusKey])).length;
    const bad = processed.filter((d) => isIssueStatus(d[statusKey])).length;
    return { total, good, inUse, bad };
  }, [processed, statusKey]);

  const visibleColCount =
    allColumns.filter((c) => visibleColumns[c.key]).length +
    (renderRowActions ? 1 : 0);

  return (
    <Card className="overflow-hidden flex flex-col flex-1 min-h-0">
      <CardHeader className="p-3 sm:pb-3 sm:p-5 border-b border-white/60 shrink-0">
        <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-2.5 sm:gap-3">
          {/* 左側：返回上一頁（若為跨頁跳轉進入）、標題與篩選結果標籤 */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            {backAction && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 px-2.5 text-xs rounded-xl bg-blue-50/90 hover:bg-blue-100 border-blue-300 text-blue-800 font-semibold shadow-sm"
                onClick={backAction.onClick}
              >
                <ArrowLeft className="w-3.5 h-3.5 mr-1" />
                回到上一頁（{backAction.label}）
              </Button>
            )}
            <CardTitle className="text-sm sm:text-base font-bold text-slate-800">{title}</CardTitle>
            <Badge variant="outline" className="text-xs font-normal bg-slate-50 text-slate-700 border-slate-200">
              篩選結果：{filteredStats.total} / {data.length} 筆
            </Badge>
            {filteredStats.good > 0 && (
              <Badge className="text-xs bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 font-normal">
                妥善/正常 {filteredStats.good}
              </Badge>
            )}
            {filteredStats.inUse > 0 && (
              <Badge className="text-xs bg-amber-100 text-amber-800 border-amber-300 hover:bg-amber-200 font-normal">
                外借/借出 {filteredStats.inUse}
              </Badge>
            )}
            {filteredStats.bad > 0 && (
              <Badge className="text-xs bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100 font-normal">
                維修/故障 {filteredStats.bad}
              </Badge>
            )}
            {/* 啟用的欄位篩選 Badge */}
            {Object.entries(filters).flatMap(([k, values]) =>
              (values || []).map((v) => (
                <Badge
                  key={`${k}_${v}`}
                  variant="secondary"
                  className="text-xs bg-indigo-50 text-indigo-700 border-indigo-200 font-normal flex items-center gap-1 cursor-pointer hover:bg-indigo-100"
                  onClick={() => removeSingleFilter(k, v)}
                  title="點擊清除此篩選項目"
                >
                  {k}: {v}
                  <X className="w-3 h-3 hover:text-indigo-900" />
                </Badge>
              ))
            )}
          </div>

          {/* 右側操作：清除按鈕、搜尋、顯示欄位選單、外部操作按鈕 */}
          <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto">
            {headerAction}
            {hasFilter && (
              <Button
                variant="ghost"
                size="sm"
                className="text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 h-8 px-2 sm:px-3"
                onClick={clearFilters}
              >
                重設篩選
              </Button>
            )}
            <div className="relative flex-1 sm:w-56 min-w-[130px]">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <Input
                placeholder="搜尋關鍵字..."
                className="pl-8 h-8 text-xs bg-slate-50 border-slate-200 focus:bg-white transition-colors"
                value={searchTerm}
                onChange={(e) =>
                  updateViewState((p) => ({
                    ...p,
                    searchTerm: e.target.value,
                    page: 1,
                  }))
                }
              />
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-8 text-xs flex items-center gap-1.5 border-slate-200 shrink-0">
                  <LayoutGrid className="w-3.5 h-3.5 text-slate-500" />
                  <span className="hidden sm:inline">顯示欄位</span> ({allColumns.filter((c) => visibleColumns[c.key]).length})
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56 max-h-[400px] overflow-y-auto">
                <DropdownMenuLabel className="text-xs">顯示欄位控制</DropdownMenuLabel>
                <div className="flex px-2 py-1.5 gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    className="flex-1 text-xs h-7"
                    onClick={(e) => {
                      e.preventDefault();
                      toggleAll(true);
                    }}
                  >
                    全部選取
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="flex-1 text-xs h-7"
                    onClick={(e) => {
                      e.preventDefault();
                      toggleAll(false);
                    }}
                  >
                    全部取消
                  </Button>
                </div>
                <DropdownMenuSeparator />
                {allColumns.map((c) => (
                  <DropdownMenuCheckboxItem
                    key={c.key}
                    checked={visibleColumns[c.key]}
                    onCheckedChange={() => toggleColumn(c.key)}
                    className="text-xs"
                  >
                    {c.label}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </CardHeader>

      {/* 頂部同步橫向捲動控制列（桌面 / 手機於欄位超出寬度時顯示） */}
      {scrollInfo.overflowX && (
        <div className="px-3 py-1.5 bg-slate-50/90 border-b border-slate-200/80 flex items-center gap-2 shrink-0 select-none">
          <Button
            type="button"
            variant="outline"
            size="icon"
            disabled={!scrollInfo.canScrollLeft}
            onClick={() => scrollHorizontalBy(-280)}
            title="向左捲動欄位"
            className="h-6 w-6 rounded-md border-slate-200 bg-white shrink-0"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </Button>
          <div
            ref={topScrollRef}
            onScroll={handleTopScroll}
            onWheel={handleTopWheel}
            title="拖曳此橫向捲軸，或於表格中按住 Shift + 滾輪左右捲動"
            className="flex-1 overflow-x-auto table-scroll-bar"
          >
            <div style={{ width: scrollInfo.scrollWidth, height: 1 }} />
          </div>
          <Button
            type="button"
            variant="outline"
            size="icon"
            disabled={!scrollInfo.canScrollRight}
            onClick={() => scrollHorizontalBy(280)}
            title="向右捲動欄位"
            className="h-6 w-6 rounded-md border-slate-200 bg-white shrink-0"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </Button>
          <span className="hidden md:inline text-[11px] text-slate-500 whitespace-nowrap">
            Shift+滾輪或拖曳捲軸左右看更多欄位
          </span>
          <span className="md:hidden text-[11px] text-slate-500 whitespace-nowrap">
            ↔ 左右滑動
          </span>
        </div>
      )}

      {/* 單一外層雙向捲動容器，避免巢狀 overflow-auto 導致表頭無法黏住與底端捲軸被推到底 */}
      <CardContent
        ref={scrollContainerRef}
        onScroll={handleMainScroll}
        onWheel={handleMainWheel}
        className="p-0 flex-1 min-h-0 relative overflow-auto table-scroll-bar"
      >
        <Table wrapperClassName="overflow-visible" className="min-w-max border-collapse">
          <TableHeader className="bg-slate-50 sticky top-0 z-20 shadow-[0_1px_0_0_#e2e8f0]">
            <TableRow className="hover:bg-slate-50 border-b border-slate-200">
              {renderRowActions && (
                <TableHead className="font-medium text-slate-700 whitespace-nowrap align-top pt-2.5 pb-2 text-xs">
                  {rowActionsLabel}
                </TableHead>
              )}
              {allColumns.map(
                (c) =>
                  visibleColumns[c.key] && (
                    <TableHead
                      key={c.key}
                      className="font-medium text-slate-700 whitespace-nowrap align-top pt-2.5 pb-2 min-w-[110px]"
                    >
                      <div className="flex flex-col gap-1.5">
                        <div
                          className="flex items-center gap-1 cursor-pointer select-none hover:text-blue-600 group text-xs"
                          onClick={() => handleSort(c.key)}
                        >
                          <span>{c.label}</span>
                          {sortConfig?.key === c.key ? (
                            sortConfig.direction === "asc" ? (
                              <ArrowUp className="w-3 h-3 text-blue-600" />
                            ) : (
                              <ArrowDown className="w-3 h-3 text-blue-600" />
                            )
                          ) : (
                            <ArrowUpDown className="w-3 h-3 text-slate-300 opacity-40 group-hover:opacity-100 transition-opacity" />
                          )}
                        </div>
                        {c.filterable && (() => {
                          const selected = filters[c.key] || [];
                          const allOptions = Array.from(
                            new Set(
                              data
                                .map((d) => String(d[c.key] || "").trim())
                                .map((v) => (v === "" ? "(空白 / 未填寫)" : v))
                            )
                          ).sort((a, b) => {
                            if (a === "(空白 / 未填寫)") return 1;
                            if (b === "(空白 / 未填寫)") return -1;
                            return a.localeCompare(b, "zh-TW", { numeric: true });
                          });

                          return (
                            <Popover>
                              <PopoverTrigger asChild>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className={`h-6 text-xs px-2 flex items-center justify-between font-normal w-full max-w-[130px] transition-colors ${
                                    selected.length > 0
                                      ? "border-blue-500 text-blue-700 bg-blue-50/50 font-medium"
                                      : "border-slate-200 text-slate-600 bg-white hover:border-blue-400"
                                  }`}
                                >
                                  <span className="truncate">
                                    {selected.length === 0
                                      ? "全部"
                                      : `已選 ${selected.length} 項`}
                                  </span>
                                  <ChevronDown className="w-3 h-3 text-slate-400 shrink-0 ml-1" />
                                </Button>
                              </PopoverTrigger>
                              <PopoverContent
                                align="start"
                                className="w-56 p-2 bg-white shadow-lg border border-slate-200 text-xs z-50"
                              >
                                <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-slate-100">
                                  <span className="font-semibold text-slate-700">
                                    {c.label} ({selected.length}/{allOptions.length})
                                  </span>
                                  <div className="flex items-center gap-2 text-xs">
                                    {selected.length > 0 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateViewState((p) => ({
                                            ...p,
                                            filters: { ...p.filters, [c.key]: [] },
                                            page: 1,
                                          }))
                                        }
                                        className="text-rose-600 hover:underline"
                                      >
                                        清除
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateViewState((p) => ({
                                          ...p,
                                          filters: {
                                            ...p.filters,
                                            [c.key]:
                                              selected.length === allOptions.length
                                                ? []
                                                : [...allOptions],
                                          },
                                          page: 1,
                                        }))
                                      }
                                      className="text-blue-600 hover:underline"
                                    >
                                      {selected.length === allOptions.length
                                        ? "重設"
                                        : "全選"}
                                    </button>
                                  </div>
                                </div>
                                <div className="max-h-52 overflow-y-auto space-y-0.5 pr-1">
                                  {allOptions.map((opt) => {
                                    const checked = selected.includes(opt);
                                    return (
                                      <label
                                        key={opt}
                                        className={`flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer select-none transition-colors ${
                                          checked
                                            ? "bg-blue-50 text-blue-900 font-medium"
                                            : "hover:bg-slate-50 text-slate-700"
                                        }`}
                                      >
                                        <Checkbox
                                          checked={checked}
                                          onCheckedChange={(val) => {
                                            updateViewState((prev) => {
                                              const cur = prev.filters[c.key] || [];
                                              const next = val
                                                ? [...cur, opt]
                                                : cur.filter((x) => x !== opt);
                                              return {
                                                ...prev,
                                                filters: { ...prev.filters, [c.key]: next },
                                                page: 1,
                                              };
                                            });
                                          }}
                                        />
                                        <span className="truncate">{opt}</span>
                                      </label>
                                    );
                                  })}
                                </div>
                              </PopoverContent>
                            </Popover>
                          );
                        })()}
                      </div>
                    </TableHead>
                  )
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && data.length === 0 ? (
              Array.from({ length: 8 }).map((_, i) => (
                <TableRow key={i}>
                  {renderRowActions && (
                    <TableCell className="py-3">
                      <Skeleton className="h-6 w-24" />
                    </TableCell>
                  )}
                  {allColumns.map(
                    (c, j) =>
                      visibleColumns[c.key] && (
                        <TableCell key={j} className="py-3">
                          <Skeleton className="h-4 w-20" />
                        </TableCell>
                      )
                  )}
                </TableRow>
              ))
            ) : pagedRows.length === 0 && !loading && !error ? (
              <TableRow>
                <TableCell
                  colSpan={visibleColCount}
                  className="text-center py-20 text-slate-400 text-sm"
                >
                  未找到符合篩選條件的資料。
                </TableCell>
              </TableRow>
            ) : (
              pagedRows.map((row, i) => {
                const rowStatusVal = String(row[statusKey] ?? "").trim();
                const hasSingleLoan = String(row["單機外借"] ?? "").trim() !== "";
                const hasSpecialNote =
                  String(row["特殊記事"] ?? row["記事"] ?? "").trim() !== "";
                const isRowBorrowed =
                  hasSingleLoan || isBorrowedStatus(rowStatusVal);
                const isRowIssue =
                  hasSpecialNote || isIssueStatus(rowStatusVal);

                return (
                <TableRow
                  key={row._rowId || `${row["設備ID"] || row["平板車ID編號"] || "row"}_${row["平板車ID"] || ""}_${startIndex + i}`}
                  className={`transition-colors border-b text-xs ${
                    isRowIssue
                      ? "bg-rose-100/80 hover:bg-rose-200/75 border-rose-200 text-rose-950 font-medium"
                      : isRowBorrowed
                      ? "bg-amber-100/80 hover:bg-amber-200/75 border-amber-200 text-amber-950 font-medium"
                      : "hover:bg-blue-50/40 border-slate-100 text-slate-700"
                  }`}
                >
                  {renderRowActions && (
                    <TableCell className="whitespace-nowrap py-2">
                      {renderRowActions(row)}
                    </TableCell>
                  )}
                  {allColumns.map((c) => {
                    if (!visibleColumns[c.key]) return null;
                    const val = String(
                      c.key === "特殊記事"
                        ? (row["特殊記事"] ?? row["記事"] ?? "")
                        : (row[c.key] ?? "")
                    ).trim();

                    // 可點擊跳轉連結欄位（以藍色底線膠囊明顯提示有連結）
                    if (linkColumn && c.key === linkColumn.key && val) {
                      return (
                        <TableCell key={c.key} className="whitespace-nowrap py-2">
                          <button
                            type="button"
                            onClick={() => linkColumn.onClick(val, row)}
                            title={linkColumn.title || `點擊前往查看 ${val}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono font-semibold text-blue-700 bg-blue-50/95 hover:bg-blue-100 hover:text-blue-900 border border-blue-300 underline decoration-blue-400 underline-offset-2 transition-colors cursor-pointer shadow-[0_1px_2px_rgba(37,99,235,0.08)]"
                          >
                            <span>{val}</span>
                            <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-blue-600" />
                          </button>
                        </TableCell>
                      );
                    }

                    if (c.key === "特殊記事") {
                      return (
                        <TableCell key={c.key} className="py-2.5 max-w-[260px]">
                          {val ? (
                            <span className="inline-block px-2 py-0.5 rounded-md bg-rose-600/10 border border-rose-300 text-rose-900 font-semibold">
                              {val}
                            </span>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </TableCell>
                      );
                    }
                    if (c.key === "外借備註") {
                      return (
                        <TableCell key={c.key} className="py-2.5 max-w-[260px]">
                          {val ? (
                            <span className="inline-block px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/70 text-amber-950 font-medium">
                              {val}
                            </span>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </TableCell>
                      );
                    }
                    if (c.key === "單機外借") {
                      return (
                        <TableCell key={c.key} className="whitespace-nowrap py-2.5">
                          {val ? (
                            <Badge className="text-xs font-semibold bg-amber-500 text-white border-0">
                              {val}
                            </Badge>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </TableCell>
                      );
                    }
                    if (c.key === "設備狀態" || c.key === "狀態") {
                      const isExternalLoan = val.includes("外借");
                      const isGood =
                        val.includes("在庫") ||
                        val === "可借用" ||
                        val.includes("正常") ||
                        val.includes("正常使用");
                      const isInUse =
                        val.includes("借出") ||
                        val.includes("班級駐點") ||
                        val.includes("使用中");
                      const isBad =
                        val.includes("維修") ||
                        val.includes("報廢") ||
                        val.includes("故障") ||
                        val.includes("損壞") ||
                        val.includes("缺機");
                      return (
                        <TableCell key={c.key} className="whitespace-nowrap py-2.5">
                          <Badge
                            className={`text-xs font-normal ${
                              isExternalLoan
                                ? "bg-amber-600 text-white border-0 font-semibold"
                                : isGood
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                : isInUse
                                ? "bg-blue-50 text-blue-700 border-blue-200"
                                : isBad
                                ? "bg-rose-100 text-rose-800 border-rose-300"
                                : "bg-slate-100 text-slate-700 border-slate-200"
                            }`}
                          >
                            {val || "未註記"}
                          </Badge>
                        </TableCell>
                      );
                    }
                    const displayVal = c.key === "鑰匙編號" ? formatKeyId(val) : val;
                    return (
                      <TableCell key={c.key} className="whitespace-nowrap py-2.5">
                        {displayVal || "-"}
                      </TableCell>
                    );
                  })}
                </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </CardContent>

      {/* 分頁與顯示筆數控制列（減少長清單捲動負擔） */}
      {processed.length > 0 && (
        <div className="px-3 sm:px-5 py-2 border-t border-white/60 bg-white/55 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 shrink-0 select-none">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              顯示第{" "}
              <span className="font-semibold text-slate-800">
                {startIndex + 1}–{Math.min(startIndex + pagedRows.length, processed.length)}
              </span>{" "}
              筆（共 <span className="font-semibold text-slate-800">{processed.length}</span> 筆）
            </span>
            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100/90 p-0.5">
              <span className="px-1.5 text-[11px] text-slate-500">每頁</span>
              {PAGE_SIZE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setPageSize(opt.value);
                    updateViewState((p) => ({ ...p, page: 1 }));
                    scrollContainerRef.current?.scrollTo({ top: 0 });
                  }}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors ${
                    pageSize === opt.value
                      ? "bg-white text-slate-900 shadow-sm font-semibold"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {pageSize !== 0 && totalPages > 1 && (
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-7 w-7 rounded-lg bg-white"
                disabled={safePage <= 1}
                onClick={() => goToPage(1)}
                title="第一頁"
              >
                <ChevronsLeft className="w-3.5 h-3.5" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-7 w-7 rounded-lg bg-white"
                disabled={safePage <= 1}
                onClick={() => goToPage(safePage - 1)}
                title="上一頁"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </Button>
              <span className="px-2 font-mono text-xs text-slate-700">
                {safePage} / {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-7 w-7 rounded-lg bg-white"
                disabled={safePage >= totalPages}
                onClick={() => goToPage(safePage + 1)}
                title="下一頁"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-7 w-7 rounded-lg bg-white"
                disabled={safePage >= totalPages}
                onClick={() => goToPage(totalPages)}
                title="最後一頁"
              >
                <ChevronsRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
