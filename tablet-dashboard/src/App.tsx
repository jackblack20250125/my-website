import { useState, useEffect, useCallback } from "react";
import {
  API_URL,
  REPAIR_API_URL,
  TABLET_SHEET,
  CART_SHEET,
  LOG_SHEET,
  SINGLE_LOG_SHEET,
} from "./config";
import {
  tabletColumns,
  cartColumns,
  MENU_ITEMS,
  type SignLogRecord,
  type SingleBorrowRecord,
  type RepairTicket,
  type SheetRow,
  type VerifiedUser,
  type TableViewState,
  type AuditApplyPayload,
} from "./types";
import DashboardView from "./components/DashboardView";
import DataTable from "./components/DataTable";
import ClassroomView from "./components/ClassroomView";
import AuditView from "./components/AuditView";
import CartSignView from "./components/CartSignView";
import SingleBorrowView from "./components/SingleBorrowView";
import SingleBorrowLogsDialog from "./components/SingleBorrowLogsDialog";
import SingleBorrowQrDialog from "./components/SingleBorrowQrDialog";
import RepairModal from "./components/RepairModal";
import RestoreNormalDialog from "./components/RestoreNormalDialog";
import FontSizeSwitcher from "./components/FontSizeSwitcher";
import {
  applyFontSize,
  getSavedFontSize,
  isBorrowedStatus,
  isIssueStatus,
  loadVerifiedSession,
  clearVerifiedSession,
  normalizeAuditStatus,
  parseTabletIdFromRepairDesc,
} from "./lib/utils";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import {
  LayoutDashboard,
  Tablet,
  Bus,
  School,
  RefreshCw,
  ChevronRight,
  Layers,
  AlertTriangle,
  Radio,
  Menu,
  Home,
  ArrowLeft,
  History,
  Wrench,
  QrCode,
  CheckCircle2,
  ShieldCheck,
} from "lucide-react";

export default function App() {
  const initialQuery = new URLSearchParams(window.location.search);
  const initialMode = initialQuery.get("mode");
  const initialIsSignMode = initialMode === "sign" || initialMode === "single";
  const initialCartParam = initialQuery.get("cart") || "";
  const initialTabletParam = initialQuery.get("tablet") || "";

  const [activeTab, setActiveTab] = useState(
    initialMode === "single"
      ? "tablets"
      : initialMode === "sign"
      ? "classrooms"
      : "dashboard"
  );
  const [signingCartId, setSigningCartId] = useState<string | null>(
    initialMode === "sign" ? initialCartParam : null
  );
  const [singleBorrowTarget, setSingleBorrowTarget] = useState<{
    cartId: string;
    tabletId?: string;
  } | null>(
    initialMode === "single"
      ? { cartId: initialCartParam, tabletId: initialTabletParam }
      : null
  );
  const [isStandaloneSign, setIsStandaloneSign] = useState(initialIsSignMode);
  const [sharedVerifiedUser, setSharedVerifiedUser] = useState<VerifiedUser | null>(
    () => loadVerifiedSession()
  );
  const [repairTargetRow, setRepairTargetRow] = useState<SheetRow | null>(null);
  const [restoreTargetRow, setRestoreTargetRow] = useState<SheetRow | null>(null);
  const [qrTargetRow, setQrTargetRow] = useState<SheetRow | null>(null);
  const [showSingleLogs, setShowSingleLogs] = useState(false);
  const [tabletData, setTabletData] = useState<SheetRow[]>([]);
  const [cartData, setCartData] = useState<SheetRow[]>([]);
  const [logData, setLogData] = useState<SignLogRecord[]>([]);
  const [singleLogData, setSingleLogData] = useState<SingleBorrowRecord[]>([]);
  const [repairTickets, setRepairTickets] = useState<RepairTicket[]>([]);
  const [tabletTableState, setTabletTableState] = useState<TableViewState>({
    searchTerm: "",
    filters: {},
    sortConfig: null,
    page: 1,
  });
  const [cartTableState, setCartTableState] = useState<TableViewState>({
    searchTerm: "",
    filters: {},
    sortConfig: null,
    page: 1,
  });
  const [crossNavStack, setCrossNavStack] = useState<
    Array<{
      fromTab: "tablets" | "carts";
      fromLabel: string;
      prevTargetTabState: TableViewState;
    }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string>("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const fetchSheet = async (sheetName: string): Promise<SheetRow[]> => {
        const res = await fetch(
          `${API_URL}?sheetName=${encodeURIComponent(sheetName)}`
        );
        if (!res.ok) throw new Error(`${sheetName} 伺服器請求失敗 (${res.status})`);
        const json = await res.json();
        if (json.status !== "success") {
          throw new Error(json.message || `${sheetName} 讀取失敗`);
        }
        return (json.data || []) as SheetRow[];
      };

      const [tablets, carts, logs, singleLogs, repairRes] = await Promise.all([
        fetchSheet(TABLET_SHEET),
        fetchSheet(CART_SHEET),
        fetchSheet(LOG_SHEET).catch(() => [] as SheetRow[]),
        fetchSheet(SINGLE_LOG_SHEET).catch(() => [] as SheetRow[]),
        fetch(`${REPAIR_API_URL}?action=getRepairs`)
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);

      // 排除無設備ID或空白的列，並賦予唯一識別碼避免 React Key 碰撞
      const cleanTablets: SheetRow[] = tablets
        .filter((r) => String(r["設備ID"] || "").trim() !== "")
        .map((r, idx) => ({
          ...r,
          _rowId: `tablet_${r["設備ID"]}_${r["平板車ID"] || "none"}_${idx}`,
        }));

      const borrowedByCart: Record<string, number> = {};
      cleanTablets.forEach((t) => {
        const st = String(t["設備狀態"] || "");
        if (st.includes("外借") || st.includes("借出")) {
          const cid = String(t["平板車ID"] || "").trim();
          if (cid) borrowedByCart[cid] = (borrowedByCart[cid] || 0) + 1;
        }
      });

      const cleanCarts: SheetRow[] = carts
        .filter((r) => String(r["平板車ID編號"] || "").trim() !== "")
        .map((r, idx) => {
          const cid = String(r["平板車ID編號"] || "").trim();
          const liveLoan = borrowedByCart[cid] || 0;
          const sheetLoan = String(r["單機外借"] || "").trim();
          const specialNote = String(r["特殊記事"] ?? r["記事"] ?? "").trim();
          return {
            ...r,
            單機外借: sheetLoan || (liveLoan > 0 ? `外借中 ${liveLoan} 台` : ""),
            特殊記事: specialNote,
            _rowId: `cart_${cid}_${idx}`,
          };
        });
      const cleanLogs: SignLogRecord[] = (logs as unknown as SignLogRecord[])
        .filter((r) => String(r["紀錄ID"] || "").trim() !== "")
        .map((r, idx) => ({
          ...r,
          _rowId: `log_${r["紀錄ID"]}_${idx}`,
        }));
      const cleanSingleLogs: SingleBorrowRecord[] = (
        singleLogs as unknown as SingleBorrowRecord[]
      )
        .filter((r) => String(r["紀錄ID"] || "").trim() !== "")
        .map((r, idx) => ({
          ...r,
          _rowId: `single_${r["紀錄ID"]}_${idx}`,
        }));

      setTabletData(cleanTablets);
      setCartData(cleanCarts);
      setLogData(cleanLogs);
      setSingleLogData(cleanSingleLogs);

      // 自動比對報修系統：若有已標記損壞但報修單全部已「結案(已完成)」的平板，自動同步恢復為「正常」
      const repairList: RepairTicket[] = Array.isArray(repairRes?.data)
        ? (repairRes.data as RepairTicket[])
        : [];
      setRepairTickets(repairList);
      if (repairList.length > 0) {
        const repairStats: Record<string, { completed: number; pending: number; marker: string }> = {};
        repairList.forEach((item) => {
          const tid = parseTabletIdFromRepairDesc(item.desc);
          if (!tid) return;
          if (!repairStats[tid]) {
            repairStats[tid] = { completed: 0, pending: 0, marker: "" };
          }
          const st = String(item.status || "").trim();
          if (st === "已完成") {
            repairStats[tid].completed++;
            if (!repairStats[tid].marker) {
              repairStats[tid].marker = `${item.finishTime || ""}|${item.time || ""}`;
            }
          } else if (st === "報修中" || st === "處理中") {
            repairStats[tid].pending++;
          }
        });

        cleanTablets.forEach((row) => {
          if (!isIssueStatus(row["設備狀態"])) return;
          const tid = String(row["設備ID"] || "").trim();
          const stat = repairStats[tid];
          if (!stat || stat.completed === 0 || stat.pending > 0) return;

          const sig = `${stat.completed}|${stat.marker}`;
          const cacheKey = `tablet_repair_synced_${tid}`;
          try {
            if (localStorage.getItem(cacheKey) === sig) return;
          } catch {
            // 忽略儲存讀取限制
          }

          void fetch(API_URL, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({ action: "syncRepairCompleted", tabletId: tid }),
          })
            .then((r) => r.json())
            .then((syncJson) => {
              if (syncJson?.status === "success") {
                try {
                  localStorage.setItem(cacheKey, sig);
                } catch {
                  // 忽略儲存寫入限制
                }
                if (syncJson.updated) {
                  setTabletData((prev) =>
                    prev.map((item) =>
                      String(item["設備ID"] || "").trim() === tid &&
                      isIssueStatus(item["設備狀態"])
                        ? { ...item, 設備狀態: "正常" }
                        : item
                    )
                  );
                }
              }
            })
            .catch(() => {
              // 背景同步失敗不影響畫面瀏覽
            });
        });
      }
      const now = new Date();
      setLastUpdated(
        `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}/${String(
          now.getDate()
        ).padStart(2, "0")} ${String(now.getHours()).padStart(2, "0")}:${String(
          now.getMinutes()
        ).padStart(2, "0")}:${String(now.getSeconds()).padStart(2, "0")}`
      );
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "讀取試算表資料時發生錯誤");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    applyFontSize(getSavedFontSize());
    fetchData();
  }, [fetchData]);

  // 圖示對應表
  const renderIcon = (name: string, className = "w-4 h-4") => {
    switch (name) {
      case "LayoutDashboard":
        return <LayoutDashboard className={className} />;
      case "Tablet":
        return <Tablet className={className} />;
      case "Bus":
        return <Bus className={className} />;
      case "School":
        return <School className={className} />;
      case "ShieldCheck":
        return <ShieldCheck className={className} />;
      default:
        return <Layers className={className} />;
    }
  };

  const currentItem =
    MENU_ITEMS.find((m) => m.id === activeTab) || MENU_ITEMS[0];

  const pendingAuditTotal =
    logData.filter((l) => normalizeAuditStatus(l["審核狀態"]) === "待審核").length +
    singleLogData.filter((l) => normalizeAuditStatus(l["審核狀態"]) === "待審核").length;

  // 獨立抽出的側欄內容組件，供桌面版與手機 Drawer 共用
  const renderSidebar = (onItemClick?: () => void) => (
    <div className="flex flex-col h-full ios-glass-sidebar text-slate-200 select-none">
      {/* ── 第一格：返回資訊系統首頁 ───────────────────────── */}
      <div className="p-2.5 border-b border-white/10 bg-white/5 shrink-0">
        <a
          href="../"
          onClick={() => onItemClick?.()}
          className="flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold text-slate-100 bg-white/10 hover:bg-teal-500/80 hover:text-white transition-all shadow-sm border border-white/15 group"
          title="返回路竹高中資訊整合系統首頁"
        >
          <div className="flex items-center gap-2">
            <Home className="w-3.5 h-3.5 text-cyan-300 group-hover:text-white transition-colors" />
            <span>返回資訊系統首頁</span>
          </div>
          <ArrowLeft className="w-3.5 h-3.5 text-slate-300 group-hover:text-white group-hover:-translate-x-0.5 transition-transform" />
        </a>
      </div>

      {/* ── 第二格：系統標題 / Logo 區塊 ───────────────────── */}
      <div className="h-14 border-b border-white/10 px-4 flex items-center justify-between bg-white/[0.03] shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-teal-400 to-cyan-600 flex items-center justify-center text-white font-black text-sm tracking-tight shadow-md shadow-cyan-500/30 shrink-0">
            <Tablet className="w-4 h-4" />
          </div>
          <div>
            <div className="font-bold text-sm tracking-wide text-white leading-tight">
              數位學習平板系統
            </div>
            <div className="text-xs text-cyan-300">高雄市路竹高中</div>
          </div>
        </div>
        <div
          className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)] animate-pulse shrink-0"
          title="雲端資料庫連線中"
        />
      </div>

      {/* 導覽選單項目列表 */}
      <nav className="flex-1 py-3 px-2.5 space-y-1.5 overflow-y-auto">
        {MENU_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                setActiveTab(item.id);
                setSigningCartId(null);
                setSingleBorrowTarget(null);
                setCrossNavStack([]);
                onItemClick?.();
              }}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-medium transition-all group ${
                isActive
                  ? "bg-white/90 text-slate-900 font-bold shadow-[0_6px_20px_rgba(0,0,0,0.22)]"
                  : "text-slate-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              <div className="flex items-center gap-3">
                <span
                  className={
                    isActive
                      ? "text-[#1f2327]"
                      : "text-slate-400 group-hover:text-slate-200"
                  }
                >
                  {renderIcon(item.iconName, "w-4 h-4")}
                </span>
                <span>{item.label}</span>
              </div>

              <div className="flex items-center gap-1.5">
                {item.id === "tablets" && tabletData.length > 0 && (
                  <span
                    className={`text-xs px-1.5 py-0.2 rounded ${
                      isActive
                        ? "bg-slate-300/80 text-slate-800"
                        : "bg-slate-700 text-slate-300"
                    }`}
                  >
                    {tabletData.length}
                  </span>
                )}
                {item.id === "carts" && cartData.length > 0 && (
                  <span
                    className={`text-xs px-1.5 py-0.2 rounded ${
                      isActive
                        ? "bg-slate-300/80 text-slate-800"
                        : "bg-slate-700 text-slate-300"
                    }`}
                  >
                    {cartData.length}
                  </span>
                )}
                {item.id === "audit" && pendingAuditTotal > 0 && (
                  <span
                    className={`text-xs px-1.5 py-0.2 rounded font-bold ${
                      isActive
                        ? "bg-amber-500 text-white"
                        : "bg-amber-500/90 text-white"
                    }`}
                  >
                    {pendingAuditTotal}
                  </span>
                )}
                {item.badge && (
                  <span
                    className={`text-xs px-1.5 py-0.2 rounded ${
                      isActive
                        ? "bg-amber-200 text-amber-900"
                        : "bg-amber-950/60 text-amber-300"
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
                <ChevronRight
                  className={`w-3.5 h-3.5 transition-transform ${
                    isActive
                      ? "text-[#222528] translate-x-0.5"
                      : "text-slate-500 opacity-60 group-hover:opacity-100"
                  }`}
                />
              </div>
            </button>
          );
        })}
      </nav>

      {/* 側欄底部：API 連動資訊 */}
      <div className="p-3 border-t border-[#383d42] bg-[#222528] shrink-0">
        <div className="text-xs text-slate-400 flex items-center justify-between px-1">
          <div className="flex items-center gap-1.5">
            <Radio className="w-3 h-3 text-emerald-400" />
            <span>GAS API 連動</span>
          </div>
          <span className="text-xs text-slate-500">v2.6</span>
        </div>
      </div>
    </div>
  );

  const exitSignMode = () => {
    setSigningCartId(null);
    setSingleBorrowTarget(null);
    if (isStandaloneSign) {
      setIsStandaloneSign(false);
      window.history.replaceState({}, "", window.location.pathname);
    }
    setActiveTab("classrooms");
  };

  const exitSingleBorrowMode = () => {
    setSingleBorrowTarget(null);
    if (isStandaloneSign) {
      setIsStandaloneSign(false);
      window.history.replaceState({}, "", window.location.pathname);
    }
    setActiveTab("tablets");
  };

  const openSingleBorrow = (cartId = "", tabletId = "") => {
    setSigningCartId(null);
    setSingleBorrowTarget({ cartId, tabletId });
    setActiveTab("tablets");
  };

  const jumpToCartFromTablets = (cartId: string) => {
    const cid = cartId.trim();
    if (!cid) return;
    setCrossNavStack((prev) => [
      ...prev,
      {
        fromTab: "tablets",
        fromLabel: "平板資料",
        prevTargetTabState: cartTableState,
      },
    ]);
    setCartTableState({
      searchTerm: "",
      filters: { 平板車ID編號: [cid] },
      sortConfig: null,
      page: 1,
    });
    setActiveTab("carts");
  };

  const jumpToTabletsFromCart = (cartId: string) => {
    const cid = cartId.trim();
    if (!cid) return;
    setCrossNavStack((prev) => [
      ...prev,
      {
        fromTab: "carts",
        fromLabel: "平板車資料",
        prevTargetTabState: tabletTableState,
      },
    ]);
    setTabletTableState({
      searchTerm: "",
      filters: { 平板車ID: [cid] },
      sortConfig: null,
      page: 1,
    });
    setActiveTab("tablets");
  };

  const handleTableBack = () => {
    const last = crossNavStack[crossNavStack.length - 1];
    if (!last) return;
    if (activeTab === "carts") {
      setCartTableState(last.prevTargetTabState);
    } else if (activeTab === "tablets") {
      setTabletTableState(last.prevTargetTabState);
    }
    setCrossNavStack((prev) => prev.slice(0, -1));
    setActiveTab(last.fromTab);
  };

  const applyAuditResult = useCallback((applied: AuditApplyPayload) => {
    const cartSet = new Set(applied.cartIds.map((id) => id.trim()));
    const singleExactSet = new Set(applied.singleIds.map((id) => id.trim()));
    const singlePrefixSet = new Set(
      applied.singleIds.map((id) => id.trim().replace(/-\d+$/, ""))
    );

    if (cartSet.size > 0) {
      setLogData((prev) =>
        prev.map((row) =>
          cartSet.has(String(row["紀錄ID"] || "").trim())
            ? {
                ...row,
                審核狀態: applied.auditStatus,
                審核人: applied.reviewer,
                審核時間: applied.auditTime,
                審核備註: applied.auditNote,
              }
            : row
        )
      );
    }

    if (singleExactSet.size > 0) {
      setSingleLogData((prev) =>
        prev.map((row) => {
          const rid = String(row["紀錄ID"] || "").trim();
          const prefix = rid.replace(/-\d+$/, "");
          if (!singleExactSet.has(rid) && !singlePrefixSet.has(prefix)) {
            return row;
          }
          return {
            ...row,
            審核狀態: applied.auditStatus,
            審核人: applied.reviewer,
            審核時間: applied.auditTime,
            審核備註: applied.auditNote,
          };
        })
      );
    }
  }, []);

  const currentBackNav =
    crossNavStack.length > 0 ? crossNavStack[crossNavStack.length - 1] : null;

  // 若為掃 QR Code 進入的獨立簽領 / 單機借還模式，直接顯示乾淨的手機友善畫面
  if (isStandaloneSign && (signingCartId !== null || singleBorrowTarget !== null)) {
    return (
      <div className="min-h-[100dvh] ios-mesh-bg px-3 py-4 sm:p-6">
        <div className="max-w-xl mx-auto mb-3 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-600">字級大小設定</span>
          <FontSizeSwitcher />
        </div>
        {singleBorrowTarget !== null ? (
          <SingleBorrowView
            initialCartId={singleBorrowTarget.cartId}
            initialTabletId={singleBorrowTarget.tabletId}
            cartData={cartData}
            tabletData={tabletData}
            loading={loading}
            isStandalone={true}
            initialUser={sharedVerifiedUser}
            onUserVerified={setSharedVerifiedUser}
            onUserReset={() => setSharedVerifiedUser(null)}
            onBack={exitSingleBorrowMode}
            onSigned={fetchData}
          />
        ) : (
          <CartSignView
            initialCartId={signingCartId || ""}
            cartData={cartData}
            tabletData={tabletData}
            loading={loading}
            isStandalone={true}
            onBack={exitSignMode}
            onSigned={fetchData}
          />
        )}
      </div>
    );
  }

  return (
    <div className="flex h-[100dvh] w-full ios-mesh-bg font-sans text-slate-800 overflow-hidden">
      {/* ── 桌面版左側選單側欄 (>= lg 顯示) ───────────────────────── */}
      <aside className="hidden lg:flex w-60 xl:w-64 flex-col shrink-0 shadow-xl z-30 select-none">
        {renderSidebar()}
      </aside>

      {/* ── 手機/平板抽屜側欄 (< lg 點擊漢堡選單彈出) ──────────────── */}
      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent
          side="left"
          className="p-0 w-72 bg-transparent border-r border-white/15 text-slate-200 [&>button]:text-white [&>button]:hover:text-slate-300"
        >
          {renderSidebar(() => setMobileMenuOpen(false))}
        </SheetContent>
      </Sheet>

      {/* ── 右側主要工作區域 ───────────────────────────────────────── */}
      <main className="flex-1 flex flex-col h-[100dvh] overflow-hidden bg-transparent min-w-0">
        {/* 頂部功能與路徑導覽列 (Breadcrumbs + 漢堡選單 + 回總首頁 + 重新整理) */}
        <header className="h-14 ios-glass-header px-3 sm:px-5 flex items-center justify-between shrink-0 z-20">
          {/* 左側：手機漢堡選單按鈕 + 回總首頁 + Breadcrumb */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <Button
              variant="ghost"
              size="sm"
              className="lg:hidden h-8 w-8 p-0 text-slate-600 hover:text-slate-900 hover:bg-slate-100 shrink-0"
              onClick={() => setMobileMenuOpen(true)}
              title="開啟導覽選單"
              aria-label="開啟導覽選單"
            >
              <Menu className="w-5 h-5" />
            </Button>

            {/* 一鍵返回資訊整合總首頁 (手機/電腦皆常駐) */}
            <a
              href="../"
              className="flex items-center justify-center h-8 w-8 rounded-md text-slate-500 hover:text-teal-700 hover:bg-teal-50 border border-slate-200 transition-colors shrink-0"
              title="返回學校資訊系統首頁"
              aria-label="返回學校資訊系統首頁"
            >
              <Home className="w-4 h-4" />
            </a>

            <div className="flex items-center gap-1.5 sm:gap-2 text-xs text-slate-600 truncate ml-0.5">
              <a
                href="../"
                className="text-slate-400 hover:text-teal-600 cursor-pointer hidden sm:inline"
                title="前往學校資訊系統首頁"
              >
                總首頁
              </a>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="text-slate-400 hidden md:inline truncate">
                數位學習平板系統
              </span>
              <span className="text-slate-300 hidden md:inline">/</span>
              {activeTab === "tablets" && singleBorrowTarget !== null ? (
                <>
                  <button
                    type="button"
                    onClick={exitSingleBorrowMode}
                    className="text-slate-500 hover:text-teal-700 cursor-pointer truncate"
                  >
                    {currentItem.label}
                  </button>
                  <span className="text-slate-300">/</span>
                  <span className="font-semibold text-slate-800 truncate">
                    借還簽名
                  </span>
                </>
              ) : (
                <span className="font-semibold text-slate-800 truncate">
                  {currentItem.label}
                </span>
              )}
            </div>
          </div>

          {/* 右側：字級切換、更新時間與重新整理按鈕 */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <FontSizeSwitcher />
            {lastUpdated && (
              <span className="text-xs text-slate-500 hidden lg:inline">
                更新於：{lastUpdated}
              </span>
            )}
            <Button
              variant="outline"
              size="sm"
              className="h-8 px-2.5 sm:px-3 text-xs flex items-center gap-1.5 bg-white/65 border-white/80 text-slate-700 hover:bg-white rounded-xl"
              onClick={fetchData}
              disabled={loading}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-slate-500 ${
                  loading ? "animate-spin text-teal-600" : ""
                }`}
              />
              <span className="hidden sm:inline">
                {loading ? "更新中..." : "重新整理"}
              </span>
            </Button>
          </div>
        </header>

        {/* 錯誤警告橫條 */}
        {error && (
          <div className="bg-rose-50 border-b border-rose-200 text-rose-800 px-4 sm:px-5 py-2.5 flex items-center justify-between text-xs shrink-0">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
              <span>{error}</span>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="text-xs h-6 text-rose-700 hover:bg-rose-100"
              onClick={fetchData}
            >
              重試
            </Button>
          </div>
        )}

        {/* 核心內容視圖切換區塊 */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5 lg:p-6 flex flex-col min-h-0">
          {activeTab === "dashboard" && (
            <DashboardView
              tabletData={tabletData}
              cartData={cartData}
              singleLogData={singleLogData}
              repairTickets={repairTickets}
              loading={loading}
              onNavigate={(tab) => {
                setCrossNavStack([]);
                setActiveTab(tab);
              }}
              onReturnTablet={openSingleBorrow}
              onOpenQr={setQrTargetRow}
              onOpenRepair={setRepairTargetRow}
              onOpenRestore={setRestoreTargetRow}
              onOpenLogs={() => setShowSingleLogs(true)}
            />
          )}

          {activeTab === "tablets" &&
            (singleBorrowTarget !== null ? (
              <SingleBorrowView
                initialCartId={singleBorrowTarget.cartId}
                initialTabletId={singleBorrowTarget.tabletId}
                cartData={cartData}
                tabletData={tabletData}
                loading={loading}
                isStandalone={false}
                initialUser={sharedVerifiedUser}
                onUserVerified={setSharedVerifiedUser}
                onUserReset={() => setSharedVerifiedUser(null)}
                onBack={exitSingleBorrowMode}
                onSigned={fetchData}
              />
            ) : (
              <DataTable
                title="全校載具清單"
                allColumns={tabletColumns}
                data={tabletData}
                loading={loading}
                error={error}
                statusKey="設備狀態"
                viewState={tabletTableState}
                onViewStateChange={setTabletTableState}
                backAction={
                  currentBackNav && currentBackNav.fromTab === "carts"
                    ? { label: currentBackNav.fromLabel, onClick: handleTableBack }
                    : null
                }
                linkColumn={{
                  key: "平板車ID",
                  title: "點擊跳轉至「平板車資料」篩選這台平板車",
                  onClick: (val) => jumpToCartFromTablets(val),
                }}
                headerAction={
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs bg-white/80 hover:bg-white border-slate-200 text-slate-700"
                      onClick={() => setShowSingleLogs(true)}
                    >
                      <History className="w-3.5 h-3.5 mr-1.5 text-amber-600" />
                      借還紀錄 ({singleLogData.length})
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      className="h-8 text-xs bg-amber-500 hover:bg-amber-600 text-white"
                      onClick={() => openSingleBorrow()}
                    >
                      <Tablet className="w-3.5 h-3.5 mr-1.5" />
                      平板借還簽名
                    </Button>
                  </div>
                }
                renderRowActions={(row) => {
                  const tid = String(row["設備ID"] || "").trim();
                  const cid = String(row["平板車ID"] || "").trim();
                  const borrowed = isBorrowedStatus(row["設備狀態"]);
                  const issue = isIssueStatus(row["設備狀態"]);
                  return (
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        disabled={!borrowed && issue}
                        title={
                          !borrowed && issue
                            ? "目前設備狀態為異常／損壞，無法外借"
                            : borrowed
                            ? "點擊進入歸還簽名"
                            : "點擊進入外借簽名"
                        }
                        className={`h-7 px-2.5 text-xs rounded-lg font-medium ${
                          borrowed
                            ? "bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm"
                            : issue
                            ? "bg-slate-200 text-slate-400 cursor-not-allowed"
                            : "bg-amber-500 hover:bg-amber-600 text-white shadow-sm"
                        }`}
                        onClick={() => openSingleBorrow(cid, tid)}
                      >
                        {borrowed ? "歸還" : "外借"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        title="產生此平板借還 QR Code（供手機／平板掃碼簽名）"
                        className="h-7 w-7 rounded-lg border-slate-200 bg-white/85 text-slate-600 hover:text-amber-700 hover:border-amber-300"
                        onClick={() => setQrTargetRow(row)}
                      >
                        <QrCode className="w-3.5 h-3.5" />
                      </Button>
                      {issue && (
                        <Button
                          type="button"
                          size="sm"
                          title="已維修完成，點擊將狀態恢復為「正常」"
                          className="h-7 px-2 text-xs rounded-lg bg-teal-600 hover:bg-teal-700 text-white"
                          onClick={() => setRestoreTargetRow(row)}
                        >
                          <CheckCircle2 className="w-3 h-3 mr-1" />
                          恢復正常
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        title={
                          issue
                            ? "此設備已標記損壞／異常，點擊可再次送出報修單"
                            : "快速報修並同步標記為損壞"
                        }
                        className="h-7 px-2.5 text-xs rounded-lg border-rose-300 text-rose-700 bg-white/85 hover:bg-rose-50 hover:text-rose-800"
                        onClick={() => setRepairTargetRow(row)}
                      >
                        <Wrench className="w-3 h-3 mr-1" />
                        報修
                      </Button>
                    </div>
                  );
                }}
              />
            ))}

          {activeTab === "carts" && (
            <DataTable
              title="全校移動平板車清單"
              allColumns={cartColumns}
              data={cartData}
              loading={loading}
              error={error}
              statusKey="狀態"
              viewState={cartTableState}
              onViewStateChange={setCartTableState}
              backAction={
                currentBackNav && currentBackNav.fromTab === "tablets"
                  ? { label: currentBackNav.fromLabel, onClick: handleTableBack }
                  : null
              }
              linkColumn={{
                key: "平板車ID編號",
                title: "點擊跳轉至「平板資料」篩選此車內的平板",
                onClick: (val) => jumpToTabletsFromCart(val),
              }}
            />
          )}

          {activeTab === "classrooms" &&
            (signingCartId !== null ? (
              <CartSignView
                initialCartId={signingCartId}
                cartData={cartData}
                tabletData={tabletData}
                loading={loading}
                isStandalone={false}
                onBack={exitSignMode}
                onSigned={fetchData}
              />
            ) : (
              <ClassroomView
                cartData={cartData}
                tabletData={tabletData}
                logData={logData}
                loading={loading}
                onStartSign={(cartId) => {
                  setSingleBorrowTarget(null);
                  setSigningCartId(cartId);
                }}
              />
            ))}

          {activeTab === "audit" && (
            <AuditView
              logData={logData}
              singleLogData={singleLogData}
              tabletData={tabletData}
              loading={loading}
              verifiedUser={sharedVerifiedUser}
              onUserVerified={setSharedVerifiedUser}
              onUserReset={() => {
                clearVerifiedSession();
                setSharedVerifiedUser(null);
              }}
              onAuditApplied={applyAuditResult}
            />
          )}
        </div>
      </main>

      <SingleBorrowLogsDialog
        open={showSingleLogs}
        onOpenChange={setShowSingleLogs}
        singleLogData={singleLogData}
        tabletData={tabletData}
        onReturnTablet={openSingleBorrow}
        onOpenQr={setQrTargetRow}
      />

      <SingleBorrowQrDialog
        open={Boolean(qrTargetRow)}
        onOpenChange={(open) => !open && setQrTargetRow(null)}
        tabletRow={qrTargetRow}
      />

      <RestoreNormalDialog
        tabletRow={restoreTargetRow}
        initialUser={sharedVerifiedUser}
        onUserVerified={setSharedVerifiedUser}
        onUserReset={() => setSharedVerifiedUser(null)}
        onClose={() => setRestoreTargetRow(null)}
        onSuccess={fetchData}
      />

      <RepairModal
        tabletRow={repairTargetRow}
        cartData={cartData}
        initialUser={sharedVerifiedUser}
        onUserVerified={setSharedVerifiedUser}
        onUserReset={() => setSharedVerifiedUser(null)}
        onClose={() => setRepairTargetRow(null)}
        onSuccess={fetchData}
      />
    </div>
  );
}
