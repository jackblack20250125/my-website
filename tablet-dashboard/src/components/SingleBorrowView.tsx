import { useState, useEffect, useRef, useMemo } from "react";
import SignaturePad from "signature_pad";
import { API_URL, ALLOWED_DOMAIN } from "@/config";
import type { SheetRow, VerifiedUser } from "@/types";
import { formatTabletSummary, isBorrowedStatus, isIssueStatus } from "@/lib/utils";
import { useGoogleAuth } from "@/hooks/useGoogleAuth";
import TabletMetaBadges from "@/components/TabletMetaBadges";
import SingleBorrowQrDialog from "@/components/SingleBorrowQrDialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tablet,
  Bus,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Eraser,
  Send,
  ArrowLeft,
  ExternalLink,
  Loader2,
  UserCheck,
  LogOut,
  CalendarClock,
  Search,
  QrCode,
  X,
  Pin,
} from "lucide-react";

const UNASSIGNED_CART = "__UNASSIGNED__";

interface SingleBorrowReceipt {
  recordId: string;
  timestamp: string;
  verifiedEmail: string;
  sigUrl: string;
  actionType: string;
  cartId: string;
  labels: string[];
  classroom: string;
  borrowerName: string;
}

interface SingleBorrowViewProps {
  initialCartId?: string;
  initialTabletId?: string;
  cartData: SheetRow[];
  tabletData: SheetRow[];
  loading: boolean;
  isStandalone: boolean;
  initialUser?: VerifiedUser | null;
  onUserVerified?: (user: VerifiedUser) => void;
  onUserReset?: () => void;
  onBack?: () => void;
  onSigned: () => Promise<void> | void;
}

export default function SingleBorrowView({
  initialCartId = "",
  initialTabletId = "",
  cartData,
  tabletData,
  loading,
  isStandalone,
  initialUser = null,
  onUserVerified,
  onUserReset,
  onBack,
  onSigned,
}: SingleBorrowViewProps) {
  const initialTabletRow = useMemo(() => {
    if (!initialTabletId) return null;
    return (
      tabletData.find(
        (t) => String(t["設備ID"] || "").trim() === initialTabletId.trim()
      ) || null
    );
  }, [tabletData, initialTabletId]);

  const [selectedCartId, setSelectedCartId] = useState(() => {
    if (initialTabletId) {
      const found = tabletData.find(
        (t) => String(t["設備ID"] || "").trim() === initialTabletId.trim()
      );
      if (found) return String(found["平板車ID"] || "").trim() || UNASSIGNED_CART;
    }
    return initialCartId;
  });
  const [actionType, setActionType] = useState<"單機借出" | "單機歸還">(() => {
    if (initialTabletId) {
      const found = tabletData.find(
        (t) => String(t["設備ID"] || "").trim() === initialTabletId.trim()
      );
      if (found && isBorrowedStatus(found["設備狀態"])) return "單機歸還";
    }
    return "單機借出";
  });
  const [selectedIds, setSelectedIds] = useState<string[]>(
    initialTabletId ? [initialTabletId.trim()] : []
  );
  const [tabletSearch, setTabletSearch] = useState("");

  // 表單欄位
  const [classroom, setClassroom] = useState("教師備課");
  const [borrowerName, setBorrowerName] = useState(
    initialUser ? initialUser.name : ""
  );
  const [dueDate, setDueDate] = useState("");
  const [note, setNote] = useState("");

  // 簽名板
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sigPadRef = useRef<SignaturePad | null>(null);
  const [hasSignedStroke, setHasSignedStroke] = useState(false);

  // 送出狀態 & 列表容器參照
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const syncedInitialKeyRef = useRef<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<SingleBorrowReceipt | null>(null);
  const [showQrModal, setShowQrModal] = useState(false);

  const {
    gsiBtnRef,
    gsiReady,
    verifying,
    authError,
    verifiedUser,
    resetAuth,
  } = useGoogleAuth({
    active: !receipt,
    initialUser,
    onVerified: (u) => {
      onUserVerified?.(u);
      setBorrowerName(u.name || "");
    },
    onReset: onUserReset,
  });

  // 依帶入的 tablet / cart 參數自動選定車號與動作（僅於參數變更或資料初次載入時同步，避免鎖死車號切換）
  useEffect(() => {
    if (initialTabletRow) {
      const tid = String(initialTabletRow["設備ID"] || "").trim();
      const cid = String(initialTabletRow["平板車ID"] || "").trim() || UNASSIGNED_CART;
      const borrowed = isBorrowedStatus(initialTabletRow["設備狀態"]);
      const syncKey = `${tid}|${cid}|${borrowed ? "1" : "0"}`;
      if (syncedInitialKeyRef.current !== syncKey) {
        syncedInitialKeyRef.current = syncKey;
        setSelectedCartId(cid);
        setActionType(borrowed ? "單機歸還" : "單機借出");
        if (tid) {
          setSelectedIds((prev) => (prev.includes(tid) ? prev : [tid]));
        }
        listScrollRef.current?.scrollTo({ top: 0 });
      }
      return;
    }
    if (initialCartId && syncedInitialKeyRef.current !== `cart:${initialCartId}`) {
      syncedInitialKeyRef.current = `cart:${initialCartId}`;
      setSelectedCartId(initialCartId);
    } else if (!selectedCartId && cartData.length > 0) {
      setSelectedCartId(String(cartData[0]["平板車ID編號"] || ""));
    }
  }, [initialCartId, initialTabletRow, cartData, selectedCartId]);

  const currentCart = useMemo(
    () =>
      selectedCartId === UNASSIGNED_CART
        ? null
        : cartData.find(
            (c) => String(c["平板車ID編號"] || "").trim() === selectedCartId.trim()
          ) || null,
    [cartData, selectedCartId]
  );

  const currentSpecialNote = useMemo(
    () => String(currentCart?.["特殊記事"] ?? currentCart?.["記事"] ?? "").trim(),
    [currentCart]
  );

  // 各平板車目前外借中台數 & 未歸屬車台數
  const { borrowedCountByCart, unassignedCount, borrowedUnassignedCount } = useMemo(() => {
    const map: Record<string, number> = {};
    let noCartTotal = 0;
    let noCartBorrowed = 0;
    tabletData.forEach((t) => {
      const cid = String(t["平板車ID"] || "").trim();
      const borrowed = isBorrowedStatus(t["設備狀態"]);
      if (!cid) {
        noCartTotal++;
        if (borrowed) noCartBorrowed++;
        return;
      }
      if (borrowed) {
        map[cid] = (map[cid] || 0) + 1;
      }
    });
    return {
      borrowedCountByCart: map,
      unassignedCount: noCartTotal,
      borrowedUnassignedCount: noCartBorrowed,
    };
  }, [tabletData]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  // 目前選定車內的平板：先以「位置編號／設備ID」排序，供明細與清單共用
  const cartTablets = useMemo(() => {
    if (!selectedCartId) return [];
    return tabletData
      .filter((t) => {
        const cid = String(t["平板車ID"] || "").trim();
        return selectedCartId === UNASSIGNED_CART
          ? cid === ""
          : cid === selectedCartId.trim();
      })
      .sort((a, b) => {
        if (actionType === "單機歸還") {
          const ab = isBorrowedStatus(a["設備狀態"]) ? 0 : 1;
          const bb = isBorrowedStatus(b["設備狀態"]) ? 0 : 1;
          if (ab !== bb) return ab - bb;
        }
        const slotA = String(a["平板位置編號"] || "").trim();
        const slotB = String(b["平板位置編號"] || "").trim();
        if (slotA && slotB) {
          const cmp = slotA.localeCompare(slotB, "zh-TW", { numeric: true });
          if (cmp !== 0) return cmp;
        } else if (slotA || slotB) {
          return slotA ? -1 : 1;
        }
        return String(a["設備ID"] || "").localeCompare(
          String(b["設備ID"] || ""),
          "zh-TW",
          { numeric: true }
        );
      });
  }, [tabletData, selectedCartId, actionType]);

  // 已勾選設備明細（依選取順序，確保兩台以上也能在最上方依序檢視）
  const selectedTabletRows = useMemo(() => {
    const byId: Record<string, SheetRow> = {};
    cartTablets.forEach((t) => {
      const id = String(t["設備ID"] || "").trim();
      if (id) byId[id] = t;
    });
    return selectedIds
      .map((id) => byId[id])
      .filter((r): r is SheetRow => Boolean(r));
  }, [cartTablets, selectedIds]);

  const borrowedInCurrentCart = useMemo(
    () => cartTablets.filter((t) => isBorrowedStatus(t["設備狀態"])).length,
    [cartTablets]
  );

  // 顯示清單：永遠把已勾選的平板排在最上方（支援 1 台或 2 台以上），其餘依序接在下方
  const filteredCartTablets = useMemo(() => {
    const q = tabletSearch.trim().toLowerCase();
    const base = !q
      ? cartTablets
      : cartTablets.filter((t) =>
          [
            t["設備ID"],
            t["型號"],
            t["設備類型"],
            t["平板位置編號"],
            t["財產編號"],
            t["設備序號"],
            t["外借備註"],
          ].some((v) => String(v || "").toLowerCase().includes(q))
        );

    const checkedRows: SheetRow[] = [];
    const uncheckedRows: SheetRow[] = [];
    base.forEach((t) => {
      const id = String(t["設備ID"] || "").trim();
      if (selectedSet.has(id)) {
        checkedRows.push(t);
      } else {
        uncheckedRows.push(t);
      }
    });
    // 已勾選群組依 selectedIds 順序維持穩定，或依原車格順序皆可；保留與明細一致的選取順序
    checkedRows.sort((a, b) => {
      const ia = selectedIds.indexOf(String(a["設備ID"] || "").trim());
      const ib = selectedIds.indexOf(String(b["設備ID"] || "").trim());
      return ia - ib;
    });
    return [...checkedRows, ...uncheckedRows];
  }, [cartTablets, tabletSearch, selectedSet, selectedIds]);

  const checkedInFilteredCount = useMemo(
    () =>
      filteredCartTablets.filter((t) =>
        selectedSet.has(String(t["設備ID"] || "").trim())
      ).length,
    [filteredCartTablets, selectedSet]
  );

  // 切換動作時濾掉不可選的設備（避免借出模式殘留已外借或損壞設備，反之亦然）
  useEffect(() => {
    if (cartTablets.length === 0) return;
    setSelectedIds((prev) =>
      prev.filter((id) => {
        const row = cartTablets.find(
          (t) => String(t["設備ID"] || "").trim() === id
        );
        if (!row) return false;
        const borrowed = isBorrowedStatus(row["設備狀態"]);
        const issue = isIssueStatus(row["設備狀態"]);
        return actionType === "單機借出" ? !borrowed && !issue : borrowed;
      })
    );
  }, [actionType, cartTablets]);

  // 初始化手寫簽名板
  useEffect(() => {
    if (!verifiedUser || receipt) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const setupCanvas = () => {
      const ratio = Math.max(window.devicePixelRatio || 1, 1);
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0) return;

      canvas.width = rect.width * ratio;
      canvas.height = rect.height * ratio;
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.scale(ratio, ratio);

      sigPadRef.current?.off();
      const pad = new SignaturePad(canvas, {
        penColor: "#0f172a",
        backgroundColor: "rgba(255,255,255,0)",
        minWidth: 0.9,
        maxWidth: 2.6,
      });
      pad.addEventListener("endStroke", () => {
        setHasSignedStroke(!pad.isEmpty());
      });
      sigPadRef.current = pad;
      setHasSignedStroke(false);
    };

    const frame = requestAnimationFrame(setupCanvas);
    return () => {
      cancelAnimationFrame(frame);
      sigPadRef.current?.off();
    };
  }, [verifiedUser, receipt]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifiedUser) {
      setSubmitError("請先登入學校 Google 帳號完成身分驗證");
      return;
    }
    if (selectedIds.length === 0) {
      setSubmitError(
        actionType === "單機借出"
          ? "請至少勾選 1 台要借出的平板"
          : "請至少勾選 1 台要歸還的平板"
      );
      return;
    }
    if (!classroom.trim() || !borrowerName.trim()) {
      setSubmitError("請填寫使用班級/用途與借用人姓名");
      return;
    }
    if (!sigPadRef.current || sigPadRef.current.isEmpty()) {
      setSubmitError("請於下方簽名區手寫簽名確認");
      return;
    }

    setSubmitting(true);
    setSubmitError(null);

    try {
      const sigBase64 = sigPadRef.current.toDataURL("image/png");
      const cartDisplayLabel =
        selectedCartId === UNASSIGNED_CART
          ? "未歸屬平板車 / 備用機"
          : selectedCartId;
      const items = selectedIds.map((id) => {
        const row = cartTablets.find((t) => String(t["設備ID"] || "").trim() === id);
        return {
          tabletId: id,
          cartId: row
            ? String(row["平板車ID"] || "").trim()
            : selectedCartId === UNASSIGNED_CART
            ? ""
            : selectedCartId,
          slot: row ? String(row["平板位置編號"] || "").trim() : "",
        };
      });
      const labels = selectedIds.map((id) => {
        const row = cartTablets.find((t) => String(t["設備ID"] || "").trim() === id);
        return row ? formatTabletSummary(row) : id;
      });

      const res = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "submitSingleBorrow",
          idToken: verifiedUser.idToken,
          actionType,
          items,
          borrowerName: borrowerName.trim(),
          classroom: classroom.trim(),
          dueDate: actionType === "單機借出" ? dueDate.trim() : "",
          signatureBase64: sigBase64,
          note: note.trim(),
        }),
      });
      const json = await res.json();
      if (json.status !== "success") {
        throw new Error(json.message || "送出單機借還紀錄失敗");
      }

      setReceipt({
        recordId: json.recordId,
        timestamp: json.timestamp,
        verifiedEmail: json.verifiedEmail,
        sigUrl: json.sigUrl || "",
        actionType,
        cartId: cartDisplayLabel,
        labels,
        classroom: classroom.trim(),
        borrowerName: borrowerName.trim(),
      });
      await onSigned();
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : "連線伺服器時發生錯誤");
    } finally {
      setSubmitting(false);
    }
  };

  if (receipt) {
    return (
      <div className="max-w-lg mx-auto w-full py-4 space-y-4">
        <Card className="border-amber-300/70">
          <CardHeader className="bg-amber-500/10 border-b border-amber-200/70 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-amber-600 text-white flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <CardTitle className="text-lg sm:text-xl font-bold text-slate-900">
                  {receipt.actionType}完成
                </CardTitle>
                <p className="text-sm text-slate-700 mt-0.5">
                  已更新平板資料狀態並同步標記所屬平板車顏色
                </p>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-5 space-y-4 text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 ios-glass-subtle p-4 rounded-xl">
              <div>
                <div className="text-xs text-slate-500">紀錄編號</div>
                <div className="font-mono font-semibold text-slate-900 mt-0.5">
                  {receipt.recordId}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">時間</div>
                <div className="font-mono text-slate-900 mt-0.5">
                  {receipt.timestamp}
                </div>
              </div>
              <div
                className={`sm:col-span-2 rounded-xl border p-3.5 space-y-2 ${
                  receipt.actionType === "單機借出"
                    ? "bg-amber-50/95 border-amber-300/90"
                    : "bg-emerald-50/95 border-emerald-300/90"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-bold text-slate-800">
                    所屬平板車 / 設備明細（{receipt.cartId}）
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold shadow-sm ${
                      receipt.actionType === "單機借出"
                        ? "bg-orange-600 text-white"
                        : "bg-emerald-600 text-white"
                    }`}
                  >
                    共{" "}
                    <span className="text-base font-black text-yellow-200">
                      {receipt.labels.length}
                    </span>{" "}
                    台
                  </span>
                </div>
                <div className="flex flex-col gap-1.5">
                  {receipt.labels.map((label, idx) => (
                    <div
                      key={idx}
                      className={`font-mono font-semibold rounded-lg px-3 py-2 text-xs border ${
                        receipt.actionType === "單機借出"
                          ? "bg-amber-100/85 border-amber-300 text-amber-950"
                          : "bg-emerald-100/85 border-emerald-300 text-emerald-950"
                      }`}
                    >
                      {label}
                    </div>
                  ))}
                </div>
              </div>
              <div className="sm:col-span-2">
                <div className="text-xs text-slate-500">使用班級 / 簽領人</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  {receipt.classroom} · {receipt.borrowerName}
                </div>
              </div>
              <div className="sm:col-span-2">
                <div className="text-xs text-slate-500">Google 驗證信箱</div>
                <div className="font-mono text-teal-700 mt-0.5 break-all">
                  {receipt.verifiedEmail}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5 pt-2">
              {receipt.sigUrl && (
                <Button variant="outline" size="default" asChild className="text-sm h-10 rounded-xl">
                  <a href={receipt.sigUrl} target="_blank" rel="noreferrer">
                    <ExternalLink className="w-4 h-4 mr-1.5" />
                    檢視簽名存檔
                  </a>
                </Button>
              )}
              <Button
                variant="outline"
                size="default"
                className="text-sm h-10 rounded-xl"
                onClick={() => {
                  setReceipt(null);
                  setSelectedIds([]);
                  setClassroom("教師備課");
                  setNote("");
                }}
              >
                繼續借還其他設備
              </Button>
              {onBack && (
                <Button
                  size="default"
                  className="text-sm h-10 rounded-xl bg-gradient-to-r from-teal-500 to-cyan-600 text-white ml-auto"
                  onClick={onBack}
                >
                  {isStandalone ? "進入管理後台" : "返回平板資料"}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto w-full pb-12 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          {onBack && (
            <Button
              variant="outline"
              size="sm"
              className="h-9 px-3 text-sm rounded-xl bg-white/70 border-white/80"
              onClick={onBack}
            >
              <ArrowLeft className="w-4 h-4 mr-1" />
              {isStandalone ? "回系統總覽" : "返回"}
            </Button>
          )}
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900">
              平板借出 / 歸還電子簽名
            </h1>
            <p className="text-xs sm:text-sm text-slate-600">
              寫入借還紀錄、自動註記並同步變色提醒
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!isStandalone && selectedIds.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 px-2.5 text-xs rounded-full bg-white/80 border-amber-300 text-amber-900 hover:bg-amber-50"
              onClick={() => setShowQrModal(true)}
            >
              <QrCode className="w-3.5 h-3.5 mr-1 text-amber-600" />
              手機掃碼簽名
            </Button>
          )}
          <Badge className="bg-amber-500/15 text-amber-900 border-amber-300/70 font-medium text-xs sm:text-sm px-2.5 py-1 rounded-full">
            <ShieldCheck className="w-3.5 h-3.5 mr-1" /> 借還追蹤模式
          </Badge>
        </div>
      </div>

      <SingleBorrowQrDialog
        open={showQrModal}
        onOpenChange={setShowQrModal}
        tabletRow={
          selectedIds.length > 0
            ? tabletData.find(
                (t) => String(t["設備ID"] || "").trim() === selectedIds[0]
              ) || null
            : null
        }
      />

      {/* 1. 選擇動作與勾選平板 */}
      <Card>
        <CardHeader className="py-3.5 px-4 sm:px-5 border-b border-white/60 flex flex-row items-center justify-between gap-2">
          <CardTitle className="text-base sm:text-lg font-bold text-slate-800 flex items-center gap-2">
            <Tablet className="w-5 h-5 text-amber-600 shrink-0" />
            1. 選擇借還動作與平板
          </CardTitle>
          {borrowedInCurrentCart > 0 && (
            <Badge className="bg-amber-500 text-white border-0 text-xs sm:text-sm rounded-full px-3 py-0.5 shadow-sm">
              此車外借中{" "}
              <span className="text-sm sm:text-base font-black text-yellow-200 mx-0.5">
                {borrowedInCurrentCart}
              </span>{" "}
              台
            </Badge>
          )}
        </CardHeader>
        <CardContent className="p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-2 gap-2.5">
            {(["單機借出", "單機歸還"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setActionType(t)}
                className={`py-3 px-3 rounded-xl text-sm sm:text-base font-bold border transition-all ${
                  actionType === t
                    ? t === "單機借出"
                      ? "bg-gradient-to-r from-amber-500 to-orange-500 text-white border-amber-500 shadow-md shadow-amber-500/20"
                      : "bg-gradient-to-r from-emerald-500 to-teal-600 text-white border-emerald-500 shadow-md shadow-emerald-500/20"
                    : "ios-glass-subtle text-slate-700 hover:bg-white/80"
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="space-y-2">
            <Label className="text-sm sm:text-base font-semibold text-slate-700 flex items-center gap-1.5">
              <Bus className="w-4 h-4 text-teal-600" />
              選擇所屬平板車
            </Label>
            <Select
              value={selectedCartId}
              onValueChange={(v) => {
                setSelectedCartId(v);
                setSelectedIds([]);
                setTabletSearch("");
              }}
              disabled={loading || cartData.length === 0}
            >
              <SelectTrigger className="h-11 text-sm sm:text-base bg-white/70 border-white/80 rounded-xl">
                <SelectValue placeholder={loading ? "載入平板車資料中..." : "請選擇平板車"} />
              </SelectTrigger>
              <SelectContent>
                {unassignedCount > 0 && (
                  <SelectItem value={UNASSIGNED_CART} className="text-sm sm:text-base py-2">
                    未歸屬平板車 / 備用機（{unassignedCount} 台）
                    {borrowedUnassignedCount > 0 ? ` — 外借 ${borrowedUnassignedCount} 台` : ""}
                  </SelectItem>
                )}
                {cartData.map((c) => {
                  const id = String(c["平板車ID編號"] || "");
                  const borrowed = borrowedCountByCart[id] || 0;
                  return (
                    <SelectItem key={c._rowId || id} value={id} className="text-sm sm:text-base py-2">
                      {id}（{c["所在位置"] || "未填"}）
                      {borrowed > 0 ? ` — 外借 ${borrowed} 台` : ""}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>

          {currentSpecialNote && (
            <div className="rounded-xl bg-rose-50/95 border border-rose-300 px-3.5 py-2.5 text-sm text-rose-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">特殊記事提醒：</span>
                <span>{currentSpecialNote}</span>
              </div>
            </div>
          )}

          {selectedCartId && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-slate-600">
                <span>
                  {actionType === "單機借出"
                    ? "請勾選要借走的設備（已勾選自動置頂）"
                    : "請勾選要歸還的「外借中」設備（已勾選自動置頂）"}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs sm:text-sm font-bold shadow-sm transition-colors ${
                    selectedIds.length === 0
                      ? "bg-slate-200 text-slate-600"
                      : actionType === "單機借出"
                      ? "bg-gradient-to-r from-orange-500 to-amber-500 text-white"
                      : "bg-gradient-to-r from-emerald-600 to-teal-600 text-white"
                  }`}
                >
                  <span>已選</span>
                  <span
                    className={`text-base sm:text-lg font-black leading-none px-1.5 py-0.5 rounded-md ${
                      selectedIds.length === 0
                        ? "text-slate-700"
                        : "bg-white/25 text-yellow-200"
                    }`}
                  >
                    {selectedIds.length}
                  </span>
                  <span>台</span>
                </span>
              </div>

              {cartTablets.length > 0 && (
                <div className="space-y-2">
                  <div className="relative">
                    <Search className="absolute left-3 top-3 w-4 h-4 text-slate-400" />
                    <Input
                      placeholder="搜尋設備ID、位置編號、財產編號、序號..."
                      className="pl-9 h-10 text-sm bg-white/70 border-white/80 rounded-xl"
                      value={tabletSearch}
                      onChange={(e) => setTabletSearch(e.target.value)}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>標籤顏色：</span>
                    <span className="px-1.5 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-300/80 font-medium">
                      位置編號
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-purple-50 text-purple-800 border border-purple-300/80 font-medium">
                      財產編號
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-300/80 font-medium">
                      設備序號
                    </span>
                  </div>
                </div>
              )}

              <div
                ref={listScrollRef}
                className="max-h-80 overflow-y-auto divide-y divide-slate-200/70 border border-white/80 rounded-xl bg-white/45"
              >
                {cartTablets.length === 0 ? (
                  <div className="p-4 text-center text-sm text-slate-500">
                    此車目前無綁定載具資料
                  </div>
                ) : filteredCartTablets.length === 0 ? (
                  <div className="p-4 text-center text-sm text-slate-500">
                    找不到符合「{tabletSearch}」的設備
                  </div>
                ) : (
                  filteredCartTablets.map((t, index) => {
                    const id = String(t["設備ID"] || "").trim();
                    const borrowed = isBorrowedStatus(t["設備狀態"]);
                    const damagedOrMissing = isIssueStatus(t["設備狀態"]);
                    const selectable =
                      actionType === "單機借出"
                        ? !borrowed && !damagedOrMissing
                        : borrowed;
                    const checked = selectedSet.has(id);
                    const isFirstChecked = index === 0 && checkedInFilteredCount > 0;
                    const isFirstUnchecked =
                      checkedInFilteredCount > 0 && index === checkedInFilteredCount;

                    return (
                      <div key={t._rowId || id}>
                        {isFirstChecked && (
                          <div
                            className={`px-3 py-1.5 text-xs font-bold flex items-center justify-between sticky top-0 z-10 border-b ${
                              actionType === "單機借出"
                                ? "bg-amber-200/95 text-amber-950 border-amber-300"
                                : "bg-emerald-200/95 text-emerald-950 border-emerald-300"
                            }`}
                          >
                            <span className="flex items-center gap-1.5">
                              <Pin className="w-3.5 h-3.5" />
                              已勾選置頂（本次{actionType === "單機借出" ? "借出" : "歸還"}）
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-white/80 text-xs font-black">
                              {checkedInFilteredCount} 台
                            </span>
                          </div>
                        )}
                        {isFirstUnchecked && (
                          <div className="px-3 py-1 text-xs font-semibold text-slate-500 bg-slate-100/90 border-b border-slate-200">
                            其餘可選 / 車內設備
                          </div>
                        )}
                        <button
                          type="button"
                          disabled={!selectable}
                          onClick={() => toggleSelect(id)}
                          className={`w-full px-3 py-2.5 flex items-start justify-between gap-2 text-left transition-colors ${
                            checked
                              ? actionType === "單機借出"
                                ? "bg-amber-100/95 border-l-4 border-l-amber-500 text-amber-950"
                                : "bg-emerald-100/95 border-l-4 border-l-emerald-600 text-emerald-950"
                              : damagedOrMissing
                              ? "bg-rose-100/75 text-rose-950"
                              : borrowed
                              ? "bg-amber-50/90 text-amber-900"
                              : "hover:bg-white/65 text-slate-800"
                          } ${!selectable ? "opacity-65 cursor-not-allowed" : "cursor-pointer"}`}
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <Checkbox
                              checked={checked}
                              disabled={!selectable}
                              className="h-5 w-5 mt-0.5 shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="font-mono font-bold text-base text-slate-900">
                                  {id}
                                </span>
                                <span className="text-sm font-medium text-slate-700 truncate">
                                  {t["型號"] || t["設備類型"] || ""}
                                </span>
                              </div>
                              <TabletMetaBadges row={t} />
                              {borrowed && t["外借備註"] && (
                                <div className="text-xs text-amber-900 font-medium mt-1 break-all">
                                  {String(t["外借備註"])}
                                </div>
                              )}
                            </div>
                          </div>

                          <Badge
                            className={`shrink-0 text-xs mt-0.5 ${
                              damagedOrMissing
                                ? "bg-rose-600 text-white border-0"
                                : borrowed
                                ? "bg-amber-600 text-white border-0"
                                : "bg-emerald-500/15 text-emerald-800 border border-emerald-300/60"
                            }`}
                          >
                            {String(t["設備狀態"] || "正常")}
                          </Badge>
                        </button>
                      </div>
                    );
                  })
                )}
              </div>

              {/* 本次借出／歸還設備明細（上底色強調） */}
              {selectedTabletRows.length > 0 && (
                <div
                  className={`rounded-xl border p-3.5 space-y-2.5 shadow-sm ${
                    actionType === "單機借出"
                      ? "bg-amber-100/75 border-amber-300"
                      : "bg-emerald-100/75 border-emerald-300"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`text-xs sm:text-sm font-bold ${
                        actionType === "單機借出"
                          ? "text-amber-950"
                          : "text-emerald-950"
                      }`}
                    >
                      本次{actionType === "單機借出" ? "借出" : "歸還"}設備明細
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold text-white ${
                        actionType === "單機借出"
                          ? "bg-orange-600"
                          : "bg-emerald-600"
                      }`}
                    >
                      共
                      <span className="text-sm sm:text-base font-black text-yellow-200 mx-0.5">
                        {selectedTabletRows.length}
                      </span>
                      台
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {selectedTabletRows.map((row) => {
                      const rid = String(row["設備ID"] || "").trim();
                      return (
                        <div
                          key={`summary_${rid}`}
                          className={`rounded-lg px-3 py-2 border flex items-start justify-between gap-2 ${
                            actionType === "單機借出"
                              ? "bg-amber-50/95 border-amber-300/90"
                              : "bg-emerald-50/95 border-emerald-300/90"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                              <span className="font-mono font-bold text-slate-900">
                                {rid}
                              </span>
                              <span className="text-slate-700 font-medium truncate">
                                {row["型號"] || row["設備類型"] || ""}
                              </span>
                            </div>
                            <TabletMetaBadges row={row} compact />
                          </div>
                          <button
                            type="button"
                            onClick={() => toggleSelect(rid)}
                            title="取消勾選此台"
                            className="p-1 rounded-md text-slate-500 hover:text-rose-700 hover:bg-white/80 shrink-0"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 2. Google 學校帳號驗證 */}
      <Card>
        <CardHeader className="py-3.5 px-4 sm:px-5 border-b border-white/60">
          <CardTitle className="text-base sm:text-lg font-bold text-slate-800 flex items-center gap-2">
            <UserCheck className="w-5 h-5 text-teal-600 shrink-0" />
            2. 學校 Google 帳號驗證
          </CardTitle>
        </CardHeader>
        <CardContent className="p-4 sm:p-5">
          {verifiedUser ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-emerald-500/10 border border-emerald-300/70 rounded-xl p-3.5">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-sm sm:text-base font-bold text-emerald-900">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  已通過校內身分驗證
                </div>
                <div className="text-sm font-mono text-emerald-800 break-all">
                  {verifiedUser.email}
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 px-3 text-sm bg-white/80 rounded-xl shrink-0"
                onClick={resetAuth}
              >
                <LogOut className="w-4 h-4 mr-1.5" /> 切換帳號
              </Button>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-3 space-y-3 text-center">
              <p className="text-sm sm:text-base text-slate-700">
                請使用 <span className="font-mono font-bold text-teal-700">@{ALLOWED_DOMAIN}</span> 帳號登入作為簽名驗證憑證
              </p>
              <div ref={gsiBtnRef} className="min-h-[44px] flex items-center justify-center" />
              {!gsiReady && !verifying && (
                <div className="text-sm text-slate-500 flex items-center gap-1.5">
                  <Loader2 className="w-4 h-4 animate-spin" /> 載入 Google 登入元件中...
                </div>
              )}
              {verifying && (
                <div className="text-sm text-teal-700 font-medium flex items-center gap-1.5">
                  <Loader2 className="w-4 h-4 animate-spin" /> 驗證校內帳號中...
                </div>
              )}
              {authError && (
                <div className="text-sm text-rose-700 bg-rose-50/90 border border-rose-200 px-3.5 py-2.5 rounded-xl flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{authError}</span>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 3. 借用資訊與手寫簽名 */}
      {verifiedUser && (
        <form onSubmit={handleSubmit}>
          <Card>
            <CardHeader className="py-3.5 px-4 sm:px-5 border-b border-white/60">
              <CardTitle className="text-base sm:text-lg font-bold text-slate-800">
                3. 填寫資料與手寫簽名
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-2">
                  <Label htmlFor="single-classroom" className="text-sm sm:text-base font-semibold text-slate-700">
                    使用班級 / 用途
                  </Label>
                  <Input
                    id="single-classroom"
                    placeholder="例：教師備課 / 508班 / 教師研習"
                    className="h-11 text-base bg-white/70 border-white/80 rounded-xl"
                    value={classroom}
                    onChange={(e) => setClassroom(e.target.value)}
                    required
                  />
                  {verifiedUser.classroom && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {["教師備課", verifiedUser.classroom].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setClassroom(preset)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                            classroom === preset
                              ? "bg-teal-600 text-white border-teal-600"
                              : "bg-white/70 text-slate-700 border-slate-200 hover:bg-white"
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="single-borrower" className="text-sm sm:text-base font-semibold text-slate-700">
                    簽領 / 歸還人姓名
                  </Label>
                  <Input
                    id="single-borrower"
                    placeholder="請輸入中文姓名"
                    className="h-11 text-base bg-white/70 border-white/80 rounded-xl"
                    value={borrowerName}
                    onChange={(e) => setBorrowerName(e.target.value)}
                    required
                  />
                </div>
              </div>

              {actionType === "單機借出" && (
                <div className="space-y-2">
                  <Label htmlFor="single-due" className="text-sm sm:text-base font-semibold text-slate-700 flex items-center gap-1.5">
                    <CalendarClock className="w-4 h-4 text-amber-600" />
                    預計歸還時間（選填）
                  </Label>
                  <Input
                    id="single-due"
                    placeholder="例：今日第7節後 / 12/20 下班前"
                    className="h-11 text-base bg-white/70 border-white/80 rounded-xl"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                  />
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="single-note" className="text-sm sm:text-base font-semibold text-slate-700">
                  備註（選填）
                </Label>
                <Textarea
                  id="single-note"
                  rows={2}
                  placeholder="例：附觸控筆、充電器..."
                  className="text-base resize-none bg-white/70 border-white/80 rounded-xl p-3"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-sm sm:text-base font-semibold text-slate-700">
                    手寫簽名
                  </Label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 px-2.5 text-sm text-slate-600 hover:text-slate-900"
                    onClick={() => {
                      sigPadRef.current?.clear();
                      setHasSignedStroke(false);
                    }}
                  >
                    <Eraser className="w-4 h-4 mr-1" /> 清除重簽
                  </Button>
                </div>
                <div className="relative border-2 border-dashed border-slate-300/90 rounded-2xl bg-white/75 overflow-hidden touch-none">
                  <canvas
                    ref={canvasRef}
                    className="block w-full h-52 cursor-crosshair"
                  />
                  {!hasSignedStroke && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm sm:text-base text-slate-400">
                      請在此區域手寫簽名
                    </div>
                  )}
                </div>
              </div>

              {submitError && (
                <div className="text-sm text-rose-700 bg-rose-50/90 border border-rose-200 px-3.5 py-2.5 rounded-xl flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{submitError}</span>
                </div>
              )}

              {selectedTabletRows.length > 0 && (
                <div
                  className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                    actionType === "單機借出"
                      ? "bg-amber-100/75 border-amber-300 text-amber-950"
                      : "bg-emerald-100/75 border-emerald-300 text-emerald-950"
                  }`}
                >
                  <div className="flex items-center justify-between font-bold">
                    <span>確認本次{actionType === "單機借出" ? "借出" : "歸還"}明細</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-white ${
                        actionType === "單機借出" ? "bg-orange-600" : "bg-emerald-600"
                      }`}
                    >
                      共{" "}
                      <span className="text-sm font-black text-yellow-200">
                        {selectedTabletRows.length}
                      </span>{" "}
                      台
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedTabletRows.map((row) => {
                      const rid = String(row["設備ID"] || "").trim();
                      const slot = String(row["平板位置編號"] || "").trim();
                      return (
                        <span
                          key={`confirm_${rid}`}
                          className={`px-2 py-0.5 rounded-md font-mono font-semibold border ${
                            actionType === "單機借出"
                              ? "bg-amber-50 border-amber-300 text-amber-950"
                              : "bg-emerald-50 border-emerald-300 text-emerald-950"
                          }`}
                        >
                          {slot ? `#${slot} · ` : ""}
                          {rid}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              <Button
                type="submit"
                disabled={submitting}
                className={`w-full h-12 rounded-xl text-white text-base font-bold shadow-lg ${
                  actionType === "單機借出"
                    ? "bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 shadow-amber-500/25"
                    : "bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 shadow-emerald-500/25"
                }`}
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-5 h-5 mr-2 animate-spin" />
                    正在寫入雲端與同步變色...
                  </>
                ) : (
                  <>
                    <Send className="w-5 h-5 mr-2" />
                    <span>確認{actionType}（</span>
                    <span className="px-2 py-0.5 rounded-md bg-white/25 text-yellow-200 text-lg font-black mx-0.5">
                      {selectedIds.length}
                    </span>
                    <span>台）並送出</span>
                  </>
                )}
              </Button>
            </CardContent>
          </Card>
        </form>
      )}
    </div>
  );
}
