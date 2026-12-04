import { useState, useEffect, useRef, useMemo } from "react";
import SignaturePad from "signature_pad";
import { API_URL, GOOGLE_CLIENT_ID, ALLOWED_DOMAIN } from "@/config";
import type { SheetRow } from "@/types";
import { formatKeyId } from "@/lib/utils";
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
  Bus,
  KeyRound,
  Tablet,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Eraser,
  Send,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  UserCheck,
  LogOut,
} from "lucide-react";

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: {
            client_id: string;
            callback: (res: { credential?: string }) => void;
            hosted_domain?: string;
            auto_select?: boolean;
          }) => void;
          renderButton: (
            el: HTMLElement,
            options: {
              theme?: "outline" | "filled_blue" | "filled_black";
              size?: "large" | "medium" | "small";
              text?: string;
              shape?: string;
              width?: number;
              locale?: string;
            }
          ) => void;
        };
      };
    };
  }
}

interface VerifiedUser {
  idToken: string;
  email: string;
  name: string;
  classroom: string;
  registered: boolean;
}

interface SignReceipt {
  recordId: string;
  timestamp: string;
  verifiedEmail: string;
  sigUrl: string;
  cartId: string;
  actionType: string;
  classroom: string;
  teacherName: string;
}

interface CartSignViewProps {
  initialCartId?: string;
  cartData: SheetRow[];
  tabletData: SheetRow[];
  loading: boolean;
  isStandalone: boolean;
  onBack?: () => void;
  onSigned: () => Promise<void> | void;
}

const CHECKLIST_OPTIONS = [
  "車體門鎖與輪子正常",
  "電源線與充電線完整",
  "車內載具數量與序號核對無誤",
];

const KEY_COUNT_OPTIONS = ["未領", "1把", "2把"] as const;

export default function CartSignView({
  initialCartId = "",
  cartData,
  tabletData,
  loading,
  isStandalone,
  onBack,
  onSigned,
}: CartSignViewProps) {
  const [selectedCartId, setSelectedCartId] = useState(initialCartId);
  const [showTablets, setShowTablets] = useState(false);
  const [flaggedIds, setFlaggedIds] = useState<string[]>([]);

  // Google 登入與導師驗證
  const gsiBtnRef = useRef<HTMLDivElement | null>(null);
  const [gsiReady, setGsiReady] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [verifiedUser, setVerifiedUser] = useState<VerifiedUser | null>(null);

  // 表單欄位
  const [actionType, setActionType] = useState<"領取駐點" | "學期歸還" | "異動交接">("領取駐點");
  const [classroom, setClassroom] = useState("");
  const [teacherName, setTeacherName] = useState("");
  const [keyCount, setKeyCount] = useState<string>("2把");
  const [checkedItems, setCheckedItems] = useState<string[]>([...CHECKLIST_OPTIONS]);
  const [note, setNote] = useState("");

  // 簽名板
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sigPadRef = useRef<SignaturePad | null>(null);
  const [hasSignedStroke, setHasSignedStroke] = useState(false);

  // 送出狀態
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<SignReceipt | null>(null);

  // 若未指定車號且車列表載入完，預設選第一台或保留 initialCartId
  useEffect(() => {
    if (initialCartId) {
      setSelectedCartId(initialCartId);
    } else if (!selectedCartId && cartData.length > 0) {
      setSelectedCartId(String(cartData[0]["平板車ID編號"] || ""));
    }
  }, [initialCartId, cartData, selectedCartId]);

  const currentCart = useMemo(
    () =>
      cartData.find(
        (c) => String(c["平板車ID編號"] || "").trim() === selectedCartId.trim()
      ) || null,
    [cartData, selectedCartId]
  );

  // 依目前車號狀態預選動作類型，換車時清空異常標記
  useEffect(() => {
    setFlaggedIds([]);
    if (!currentCart) return;
    const status = String(currentCart["狀態"] || "");
    if (status.includes("班級駐點")) {
      setActionType("學期歸還");
    } else {
      setActionType("領取駐點");
    }
  }, [currentCart]);

  // 撈出綁在此平板車上的所有載具
  const cartTablets = useMemo(() => {
    if (!selectedCartId) return [];
    return tabletData.filter(
      (t) => String(t["平板車ID"] || "").trim() === selectedCartId.trim()
    );
  }, [tabletData, selectedCartId]);

  const tabletModelSummary = useMemo(() => {
    const map: Record<string, number> = {};
    cartTablets.forEach((t) => {
      const m = String(t["型號"] || t["設備類型"] || "未指定").trim();
      map[m] = (map[m] || 0) + 1;
    });
    return Object.entries(map);
  }, [cartTablets]);

  // 載入並渲染 Google Sign-In 按鈕
  useEffect(() => {
    if (verifiedUser || receipt) return;

    let timer: number | undefined;
    const initGsi = () => {
      const gsi = window.google?.accounts?.id;
      if (!gsi || !gsiBtnRef.current) {
        timer = window.setTimeout(initGsi, 250);
        return;
      }

      setGsiReady(true);
      gsi.initialize({
        client_id: GOOGLE_CLIENT_ID,
        hosted_domain: ALLOWED_DOMAIN,
        callback: async (response) => {
          if (!response.credential) return;
          setVerifying(true);
          setAuthError(null);
          try {
            const res = await fetch(API_URL, {
              method: "POST",
              headers: { "Content-Type": "text/plain;charset=utf-8" },
              body: JSON.stringify({
                action: "verifyUser",
                idToken: response.credential,
              }),
            });
            const json = await res.json();
            if (json.status !== "success") {
              throw new Error(json.message || "Google 帳號驗證失敗");
            }
            const u = json.user;
            setVerifiedUser({
              idToken: response.credential,
              email: u.email,
              name: u.name || u.googleName || "",
              classroom: u.classroom || "",
              registered: Boolean(u.registered),
            });
            setTeacherName(u.name || u.googleName || "");
            if (u.classroom) {
              setClassroom(u.classroom);
            } else if (
              currentCart &&
              String(currentCart["所在位置"] || "").trim() &&
              String(currentCart["所在位置"] || "").trim() !== "資訊中心"
            ) {
              setClassroom(String(currentCart["所在位置"]).trim());
            }
          } catch (err: unknown) {
            setAuthError(err instanceof Error ? err.message : "驗證時發生錯誤");
          } finally {
            setVerifying(false);
          }
        },
      });

      gsiBtnRef.current.innerHTML = "";
      gsi.renderButton(gsiBtnRef.current, {
        theme: "filled_blue",
        size: "large",
        text: "signin_with",
        shape: "pill",
        width: 280,
        locale: "zh-TW",
      });
    };

    initGsi();
    return () => {
      if (timer) window.clearTimeout(timer);
    };
  }, [verifiedUser, receipt, currentCart]);

  // 初始化手寫簽名板（僅在通過驗證且未完成送出時）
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

      if (sigPadRef.current) {
        sigPadRef.current.off();
      }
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

  const handleClearSignature = () => {
    sigPadRef.current?.clear();
    setHasSignedStroke(false);
  };

  const handleToggleChecklist = (item: string) => {
    setCheckedItems((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifiedUser) {
      setSubmitError("請先登入學校 Google 帳號完成身分驗證");
      return;
    }
    if (!selectedCartId) {
      setSubmitError("請選擇平板車");
      return;
    }
    if (!classroom.trim() || !teacherName.trim()) {
      setSubmitError("請填寫班級位置與保管導師姓名");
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
      const snapshotIds = cartTablets.map((t) => String(t["設備ID"] || "").trim()).filter(Boolean);
      const flaggedText =
        flaggedIds.length > 0
          ? `[點交異常設備: ${flaggedIds
              .map((id) => {
                const t = cartTablets.find((r) => String(r["設備ID"] || "").trim() === id);
                const model = t ? String(t["型號"] || t["設備類型"] || "").trim() : "";
                return model ? `${id}(${model})` : id;
              })
              .join("、")}]`
          : "";
      const combinedNote = [flaggedText, note.trim()].filter(Boolean).join(" ");

      const res = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "submitCartSign",
          idToken: verifiedUser.idToken,
          actionType,
          cartId: selectedCartId,
          keyId: currentCart ? formatKeyId(currentCart["鑰匙編號"]) : "",
          keyCount,
          classroom: classroom.trim(),
          teacherName: teacherName.trim(),
          tabletCount: cartTablets.length,
          tabletSnapshot: snapshotIds.join(", "),
          checklist: checkedItems.join("、"),
          signatureBase64: sigBase64,
          note: combinedNote,
        }),
      });
      const json = await res.json();
      if (json.status !== "success") {
        throw new Error(json.message || "送出簽領失敗");
      }

      setReceipt({
        recordId: json.recordId,
        timestamp: json.timestamp,
        verifiedEmail: json.verifiedEmail,
        sigUrl: json.sigUrl || "",
        cartId: selectedCartId,
        actionType,
        classroom: classroom.trim(),
        teacherName: teacherName.trim(),
      });
      await onSigned();
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : "連線伺服器時發生錯誤");
    } finally {
      setSubmitting(false);
    }
  };

  // ── 簽領成功收據畫面 ───────────────────────────────────────────
  if (receipt) {
    return (
      <div className="max-w-lg mx-auto w-full py-4 space-y-4">
        <Card className="border-emerald-300/60">
          <CardHeader className="bg-emerald-50/70 border-b border-emerald-100 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <CardTitle className="text-base font-bold text-emerald-950">
                  電子簽領完成
                </CardTitle>
                <p className="text-xs text-emerald-700 mt-0.5">
                  紀錄已寫入雲端試算表，並同步更新平板車狀態
                </p>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-5 space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-lg border border-slate-100">
              <div>
                <div className="text-slate-400">紀錄編號</div>
                <div className="font-mono font-semibold text-slate-800 mt-0.5">
                  {receipt.recordId}
                </div>
              </div>
              <div>
                <div className="text-slate-400">簽領時間</div>
                <div className="font-mono text-slate-800 mt-0.5">
                  {receipt.timestamp}
                </div>
              </div>
              <div>
                <div className="text-slate-400">動作 / 平板車</div>
                <div className="font-semibold text-slate-800 mt-0.5">
                  {receipt.actionType} · {receipt.cartId}
                </div>
              </div>
              <div>
                <div className="text-slate-400">班級 / 保管導師</div>
                <div className="font-semibold text-slate-800 mt-0.5">
                  {receipt.classroom} · {receipt.teacherName}
                </div>
              </div>
              <div className="col-span-2">
                <div className="text-slate-400">Google 驗證信箱</div>
                <div className="font-mono text-teal-700 mt-0.5">
                  {receipt.verifiedEmail}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              {receipt.sigUrl && (
                <Button variant="outline" size="sm" asChild className="text-xs">
                  <a href={receipt.sigUrl} target="_blank" rel="noreferrer">
                    <ExternalLink className="w-3.5 h-3.5 mr-1.5" />
                    檢視簽名存檔
                  </a>
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                className="text-xs"
                onClick={() => {
                  setReceipt(null);
                  setNote("");
                  setFlaggedIds([]);
                }}
              >
                繼續簽領其他車次
              </Button>
              {onBack && (
                <Button
                  size="sm"
                  className="text-xs bg-teal-600 hover:bg-teal-700 text-white ml-auto"
                  onClick={onBack}
                >
                  {isStandalone ? "進入管理後台" : "返回教室駐點"}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto w-full pb-10 space-y-4">
      {/* 頂部導覽列 */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {onBack && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={onBack}
            >
              <ArrowLeft className="w-3.5 h-3.5 mr-1" />
              {isStandalone ? "回系統總覽" : "返回"}
            </Button>
          )}
          <div>
            <h1 className="text-base font-bold text-slate-800">
              班級平板車與鑰匙電子簽領
            </h1>
            <p className="text-[11px] text-slate-500">
              高雄市路竹高中 · 校內帳號驗證簽核
            </p>
          </div>
        </div>
        <Badge className="bg-teal-50 text-teal-700 border-teal-200 font-normal text-[11px]">
          <ShieldCheck className="w-3 h-3 mr-1" /> 身分驗證保護
        </Badge>
      </div>

      {/* 1. 平板車選擇與設備點交清單 */}
      <Card>
        <CardHeader className="py-3 px-4 border-b border-white/60 flex flex-row items-center justify-between">
          <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
            <Bus className="w-4 h-4 text-teal-600" />
            1. 確認平板車與車內載具
          </CardTitle>
          {currentCart && (
            <Badge
              variant="outline"
              className={`text-[11px] ${
                String(currentCart["狀態"] || "").includes("班級駐點")
                  ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                  : "bg-emerald-50 text-emerald-700 border-emerald-200"
              }`}
            >
              目前狀態：{currentCart["狀態"] || "未填寫"}
            </Badge>
          )}
        </CardHeader>
        <CardContent className="p-4 space-y-3">
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-600">選擇平板車編號</Label>
            <Select
              value={selectedCartId}
              onValueChange={setSelectedCartId}
              disabled={loading || cartData.length === 0}
            >
              <SelectTrigger className="h-9 text-xs bg-slate-50">
                <SelectValue placeholder={loading ? "載入平板車資料中..." : "請選擇平板車"} />
              </SelectTrigger>
              <SelectContent>
                {cartData.map((c) => {
                  const id = String(c["平板車ID編號"] || "");
                  const keyNo = formatKeyId(c["鑰匙編號"]);
                  return (
                    <SelectItem key={c._rowId || id} value={id} className="text-xs">
                      {id}（鑰匙：{keyNo || "無"}｜目前：{c["所在位置"] || "未填"}）
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>

          {currentCart && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 ios-glass-subtle rounded-xl p-3 text-xs">
              <div>
                <div className="text-[11px] text-slate-400 flex items-center gap-1">
                  <KeyRound className="w-3 h-3" /> 鑰匙編號
                </div>
                <div className="font-mono font-bold text-slate-800 mt-0.5">
                  {formatKeyId(currentCart["鑰匙編號"]) || "—"}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400 flex items-center gap-1">
                  <Tablet className="w-3 h-3" /> 綁定台數
                </div>
                <div className="font-bold text-teal-700 mt-0.5">
                  {cartTablets.length} 台
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">目前位置</div>
                <div className="font-medium text-slate-800 mt-0.5 truncate">
                  {currentCart["所在位置"] || "—"}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">目前保管人</div>
                <div className="font-medium text-slate-800 mt-0.5 truncate">
                  {currentCart["管理者"] || "—"}
                </div>
              </div>
            </div>
          )}

          {/* 車內設備明細展開區 */}
          {selectedCartId && (
            <div className="rounded-xl ios-glass-subtle">
              <button
                type="button"
                onClick={() => setShowTablets((v) => !v)}
                className="w-full px-3 py-2 flex items-center justify-between text-xs text-slate-700 hover:bg-slate-50 rounded-lg"
              >
                <span className="font-medium">
                  車內設備明細：{cartTablets.length} 台
                  {tabletModelSummary.length > 0 &&
                    `（${tabletModelSummary.map(([m, n]) => `${m} ×${n}`).join("、")}）`}
                </span>
                {showTablets ? (
                  <ChevronUp className="w-4 h-4 text-slate-400" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-400" />
                )}
              </button>
              {showTablets && (
                <div className="px-3 pb-3 pt-2 border-t border-slate-100 space-y-2">
                  {cartTablets.length === 0 ? (
                    <p className="text-[11px] text-slate-400 py-1">
                      此車目前無綁定載具資料
                    </p>
                  ) : (
                    <>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>點擊任一設備可標記「缺機 / 損壞」，送出時自動附於備註</span>
                        {flaggedIds.length > 0 && (
                          <span className="font-semibold text-rose-600">
                            已標記 {flaggedIds.length} 台異常
                          </span>
                        )}
                      </div>
                      <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded-md">
                        {cartTablets.map((t) => {
                          const id = String(t["設備ID"] || "").trim();
                          const isFlagged = flaggedIds.includes(id);
                          return (
                            <button
                              key={t._rowId || id}
                              type="button"
                              onClick={() =>
                                setFlaggedIds((prev) =>
                                  prev.includes(id)
                                    ? prev.filter((x) => x !== id)
                                    : [...prev, id]
                                )
                              }
                              className={`w-full px-2.5 py-1.5 flex items-center justify-between text-left text-[11px] transition-colors ${
                                isFlagged
                                  ? "bg-rose-50 text-rose-900"
                                  : "hover:bg-slate-50 text-slate-700"
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="font-mono font-semibold">{id}</span>
                                <span className="text-slate-500 truncate">
                                  {t["型號"] || t["設備類型"] || ""}
                                </span>
                              </div>
                              <span
                                className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] ${
                                  isFlagged
                                    ? "bg-rose-600 text-white font-semibold"
                                    : "bg-slate-100 text-slate-600"
                                }`}
                              >
                                {isFlagged ? "標記異常" : String(t["設備狀態"] || "正常")}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 2. Google 學校帳號驗證 */}
      <Card>
        <CardHeader className="py-3 px-4 border-b border-white/60">
          <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-teal-600" />
            2. 學校 Google 帳號驗證
          </CardTitle>
        </CardHeader>
        <CardContent className="p-4">
          {verifiedUser ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-emerald-50/70 border border-emerald-200 rounded-lg p-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  已通過校內身分驗證
                </div>
                <div className="text-xs font-mono text-emerald-800">
                  {verifiedUser.email}
                </div>
                {!verifiedUser.registered && (
                  <div className="text-[11px] text-amber-700">
                    ※ 名單尚無此信箱預設班級，請於下方手動確認班級與姓名
                  </div>
                )}
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs bg-white shrink-0"
                onClick={() => {
                  setVerifiedUser(null);
                  setAuthError(null);
                }}
              >
                <LogOut className="w-3.5 h-3.5 mr-1" /> 切換帳號
              </Button>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-3 space-y-2.5 text-center">
              <p className="text-xs text-slate-600">
                請使用 <span className="font-mono font-semibold text-teal-700">@{ALLOWED_DOMAIN}</span> 帳號登入，系統將自動帶出導師資料並作為簽領憑證
              </p>
              <div ref={gsiBtnRef} className="min-h-[40px] flex items-center justify-center" />
              {!gsiReady && !verifying && (
                <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> 載入 Google 登入元件中...
                </div>
              )}
              {verifying && (
                <div className="text-xs text-teal-700 flex items-center gap-1.5">
                  <Loader2 className="w-4 h-4 animate-spin" /> 驗證校內帳號並讀取導師資料中...
                </div>
              )}
              {authError && (
                <div className="text-xs text-rose-600 bg-rose-50 border border-rose-200 px-3 py-2 rounded-md flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{authError}</span>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 3. 點交明細與手寫簽名（登入後解鎖） */}
      {verifiedUser && (
        <form onSubmit={handleSubmit}>
          <Card>
            <CardHeader className="py-3 px-4 border-b border-white/60">
              <CardTitle className="text-sm font-bold text-slate-800">
                3. 點交確認與手寫簽名
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 space-y-4">
              {/* 動作類型 */}
              <div className="space-y-1.5">
                <Label className="text-xs text-slate-600">簽領動作類型</Label>
                <div className="grid grid-cols-3 gap-2">
                  {(["領取駐點", "學期歸還", "異動交接"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setActionType(t)}
                      className={`py-2 px-2 rounded-lg text-xs font-semibold border transition-all ${
                        actionType === t
                          ? "bg-teal-600 text-white border-teal-600 shadow-sm"
                          : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              {/* 班級、導師姓名 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="classroom" className="text-xs text-slate-600">
                    {actionType === "學期歸還" ? "歸還班級" : "放置班級 / 教室"}
                  </Label>
                  <Input
                    id="classroom"
                    placeholder="例：301班 / 高一2班"
                    className="h-9 text-xs"
                    value={classroom}
                    onChange={(e) => setClassroom(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="teacherName" className="text-xs text-slate-600">
                    保管導師姓名
                  </Label>
                  <Input
                    id="teacherName"
                    placeholder="導師姓名"
                    className="h-9 text-xs"
                    value={teacherName}
                    onChange={(e) => setTeacherName(e.target.value)}
                    required
                  />
                </div>
              </div>

              {/* 鑰匙點交狀況（預設 2把 + 紅字提醒） */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <Label className="text-xs font-semibold text-rose-600 flex items-center gap-1">
                    <KeyRound className="w-3.5 h-3.5" />
                    鑰匙點交狀況（預設：2把）
                  </Label>
                  <span className="text-[11px] font-semibold text-rose-600">
                    ※ 請依實際交付數量點選確認
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {KEY_COUNT_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setKeyCount(opt)}
                      className={`py-2 px-2 rounded-xl text-xs font-semibold border transition-all ${
                        keyCount === opt
                          ? "bg-gradient-to-r from-rose-500 to-rose-600 text-white border-rose-500 shadow-md shadow-rose-500/20"
                          : "ios-glass-subtle text-slate-700 hover:bg-white/80"
                      }`}
                    >
                      {opt === "2把" ? "2把（預設）" : opt}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] font-medium text-rose-600">
                  注意：系統預設交付【2把】鑰匙，若未領取或只領 1 把請務必切換。
                </p>
              </div>

              {/* 點交檢核 */}
              <div className="space-y-2">
                <Label className="text-xs text-slate-600">設備與配件點交確認</Label>
                <div className="space-y-2 bg-slate-50 p-3 rounded-lg border border-slate-100">
                  {CHECKLIST_OPTIONS.map((item) => (
                    <label
                      key={item}
                      className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer select-none"
                    >
                      <Checkbox
                        checked={checkedItems.includes(item)}
                        onCheckedChange={() => handleToggleChecklist(item)}
                      />
                      <span>{item}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* 備註 */}
              <div className="space-y-1.5">
                <Label htmlFor="sign-note" className="text-xs text-slate-600">
                  備註（若設備數量有異動或損壞請說明）
                </Label>
                <Textarea
                  id="sign-note"
                  rows={2}
                  placeholder="無異常可留空"
                  className="text-xs resize-none"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>

              {/* 手寫簽名板 */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs text-slate-600">導師手寫簽名</Label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs text-slate-500 hover:text-slate-800"
                    onClick={handleClearSignature}
                  >
                    <Eraser className="w-3.5 h-3.5 mr-1" /> 清除重簽
                  </Button>
                </div>
                <div className="relative border-2 border-dashed border-slate-300 rounded-xl bg-slate-50/70 overflow-hidden touch-none">
                  <canvas
                    ref={canvasRef}
                    className="block w-full h-44 cursor-crosshair"
                  />
                  {!hasSignedStroke && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-400">
                      請在此區域手寫簽名
                    </div>
                  )}
                </div>
              </div>

              {submitError && (
                <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-md flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{submitError}</span>
                </div>
              )}

              <Button
                type="submit"
                disabled={submitting}
                className="w-full h-10 bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    正在寫入雲端與儲存簽名...
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4 mr-2" />
                    確認無誤並送出簽領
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
