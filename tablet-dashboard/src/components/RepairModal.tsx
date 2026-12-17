import { useState, useEffect, useMemo } from "react";
import { API_URL, REPAIR_API_URL, ALLOWED_DOMAIN } from "@/config";
import type { SheetRow, VerifiedUser } from "@/types";
import { getTabletMeta, isIssueStatus } from "@/lib/utils";
import { useGoogleAuth } from "@/hooks/useGoogleAuth";
import TabletMetaBadges from "@/components/TabletMetaBadges";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Wrench,
  UserCheck,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  LogOut,
  Send,
  Paperclip,
  X,
  ExternalLink,
  GraduationCap,
  User,
} from "lucide-react";

const QUICK_FAULT_PRESETS = [
  "無法開機",
  "螢幕破裂 / 顯示異常",
  "觸控不良",
  "無法充電 / 電池異常",
  "Wi-Fi 連線異常",
  "系統當機 / 卡死",
  "喇叭 / 麥克風異常",
  "配件遺失或損壞",
];

type ReporterMode = "teacher" | "student" | "guest";

interface AttachedFileState {
  base64: string;
  mimeType: string;
  fileName: string;
}

interface RepairModalProps {
  tabletRow: SheetRow | null;
  cartData: SheetRow[];
  initialUser?: VerifiedUser | null;
  onUserVerified?: (user: VerifiedUser) => void;
  onUserReset?: () => void;
  onClose: () => void;
  onSuccess: () => Promise<void> | void;
}

function getClassOptions(system: string): string[] {
  const classes: string[] = [];
  if (system === "高中部") {
    [4, 5, 6].forEach((grade) => {
      for (let i = 1; i <= 7; i++) {
        classes.push(`${grade}${String(i).padStart(2, "0")}`);
      }
    });
  } else if (system === "國中部") {
    for (let i = 1; i <= 11; i++) classes.push(`1${String(i).padStart(2, "0")}`);
    for (let i = 1; i <= 12; i++) classes.push(`2${String(i).padStart(2, "0")}`);
    for (let i = 1; i <= 12; i++) classes.push(`3${String(i).padStart(2, "0")}`);
  }
  return classes;
}

const SEAT_OPTIONS = [
  ...Array.from({ length: 40 }, (_, i) => String(i + 1).padStart(2, "0")),
  "其他",
];

function readCompressedAttachment(file: File): Promise<AttachedFileState> {
  return new Promise((resolve, reject) => {
    if (file.size > 15 * 1024 * 1024) {
      reject(new Error("檔案過大，請選擇 15MB 以內的檔案"));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error("讀取附件失敗"));

    if (file.type.startsWith("image/")) {
      reader.onload = (ev) => {
        const img = new Image();
        img.onerror = () => reject(new Error("圖片解析失敗"));
        img.onload = () => {
          const MAX_WIDTH = 1000;
          const scale = img.width > MAX_WIDTH ? MAX_WIDTH / img.width : 1;
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            reject(new Error("無法壓縮圖片"));
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.7);
          resolve({
            base64: dataUrl.split(",")[1] || "",
            mimeType: "image/jpeg",
            fileName: `${file.name.replace(/\.[^/.]+$/, "")}.jpg`,
          });
        };
        img.src = String(ev.target?.result || "");
      };
      reader.readAsDataURL(file);
      return;
    }

    reader.onload = (ev) => {
      const result = String(ev.target?.result || "");
      resolve({
        base64: result.split(",")[1] || "",
        mimeType: file.type || "application/octet-stream",
        fileName: file.name,
      });
    };
    reader.readAsDataURL(file);
  });
}

export default function RepairModal({
  tabletRow,
  cartData,
  initialUser = null,
  onUserVerified,
  onUserReset,
  onClose,
  onSuccess,
}: RepairModalProps) {
  const open = Boolean(tabletRow);
  const tabletId = String(tabletRow?.["設備ID"] || "").trim();
  const cartId = String(tabletRow?.["平板車ID"] || "").trim();
  const model = String(tabletRow?.["型號"] || tabletRow?.["設備類型"] || "").trim();
  const currentStatus = String(tabletRow?.["設備狀態"] || "").trim();
  const { slot, assetNo, serialNo } = getTabletMeta(tabletRow);

  const defaultLocation = useMemo(() => {
    if (!tabletRow) return "";
    const cart = cartData.find(
      (c) => String(c["平板車ID編號"] || "").trim() === cartId
    );
    const cartPlace = String(cart?.["所在位置"] || "").trim();
    const cartDetail = cartId
      ? `${cartId}車${slot ? ` #${slot}` : ""}`
      : "未歸屬平板車";
    return cartPlace ? `${cartPlace}（${cartDetail}）` : cartDetail;
  }, [tabletRow, cartData, cartId, slot]);

  const [reporterMode, setReporterMode] = useState<ReporterMode>("teacher");
  const [reporterName, setReporterName] = useState(
    initialUser ? initialUser.name : ""
  );
  const [stuSystem, setStuSystem] = useState("");
  const [stuClass, setStuClass] = useState("");
  const [stuSeat, setStuSeat] = useState("");

  const [extension, setExtension] = useState("");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [enableNotify, setEnableNotify] = useState(Boolean(initialUser?.email));
  const [notifyEmail, setNotifyEmail] = useState(
    initialUser ? initialUser.email : ""
  );
  const [attachedFile, setAttachedFile] = useState<AttachedFileState | null>(
    null
  );
  const [fileError, setFileError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [partialWarning, setPartialWarning] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const {
    gsiBtnRef,
    gsiReady,
    verifying,
    authError,
    verifiedUser,
    resetAuth,
  } = useGoogleAuth({
    active: open && !done && reporterMode === "teacher",
    initialUser,
    onVerified: (u) => {
      onUserVerified?.(u);
      setReporterMode("teacher");
      if (u.name) setReporterName(u.name);
      if (u.email) {
        setNotifyEmail(u.email);
        setEnableNotify(true);
      }
    },
    onReset: () => {
      onUserReset?.();
      setReporterName("");
      setNotifyEmail("");
    },
  });

  const classOptions = useMemo(() => getClassOptions(stuSystem), [stuSystem]);

  // 切換報修對象時帶入地點預設值與登入教師姓名
  useEffect(() => {
    if (!tabletRow) return;
    setLocation(defaultLocation);
    setDescription("");
    setAttachedFile(null);
    setFileError(null);
    setSubmitError(null);
    setPartialWarning(null);
    setDone(false);
    if (verifiedUser) {
      setReporterMode("teacher");
      setReporterName(verifiedUser.name || verifiedUser.email.split("@")[0] || "");
      setNotifyEmail(verifiedUser.email || "");
      setEnableNotify(Boolean(verifiedUser.email));
    }
  }, [tabletRow, defaultLocation, verifiedUser]);

  const appendFaultPreset = (text: string) => {
    setDescription((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return text;
      if (trimmed.includes(text)) return prev;
      return `${trimmed}、${text}`;
    });
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setFileError(null);
    if (!file) {
      setAttachedFile(null);
      return;
    }
    try {
      const parsed = await readCompressedAttachment(file);
      setAttachedFile(parsed);
    } catch (err: unknown) {
      setFileError(err instanceof Error ? err.message : "附件處理失敗");
      e.target.value = "";
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tabletRow) return;

    let finalName = "";
    if (reporterMode === "student") {
      if (!stuSystem || !stuClass || !stuSeat) {
        setSubmitError("請完整選擇學制、班級與座號");
        return;
      }
      finalName = `${stuSystem}${stuClass}班${stuSeat}號`;
    } else {
      finalName = reporterName.trim();
      if (!finalName) {
        setSubmitError("請填寫報修人姓名（或登入學校帳號自動帶入）");
        return;
      }
    }

    if (!location.trim() || !description.trim()) {
      setSubmitError("請完整填寫所在位置與故障狀況說明");
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    setPartialWarning(null);

    const metaParts = [
      `設備ID：${tabletId}`,
      cartId ? `平板車：${cartId}` : "",
      slot ? `位置編號：${slot}` : "",
      assetNo ? `財產編號：${assetNo}` : "",
      serialNo ? `設備序號：${serialNo}` : "",
      model ? `型號：${model}` : "",
    ]
      .filter(Boolean)
      .join("｜");

    const fullDescription = `[平板報修] ${metaParts}\n問題說明：${description.trim()}`;

    try {
      // 1. 送出至學校資訊組既有 repair.html 後端
      const repairRes = await fetch(REPAIR_API_URL, {
        method: "POST",
        body: JSON.stringify({
          action: "submitForm",
          userEmail: enableNotify ? notifyEmail.trim() : "",
          finalName,
          description: fullDescription,
          location: location.trim(),
          extension: reporterMode === "teacher" ? extension.trim() : "",
          myFile: attachedFile?.base64 || "",
          mimeType: attachedFile?.mimeType || "",
          fileName: attachedFile?.fileName || "",
        }),
      });
      const repairJson = await repairRes.json();
      if (repairJson.status === "error") {
        throw new Error(repairJson.message || "送出至報修系統失敗");
      }

      try {
        localStorage.removeItem("LCHS_REPAIR_CACHE");
      } catch {
        // 忽略本地快取清除限制
      }

      // 2. 同步將【平板資料】該台平板狀態改為「損壞」（登入帶 token，免登入帶填報人資訊）
      const sheetRes = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "markTabletDamaged",
          idToken: verifiedUser?.idToken || "",
          tabletId,
          reporterName: finalName,
          location: location.trim(),
        }),
      });
      const sheetJson = await sheetRes.json();
      if (sheetJson.status !== "success") {
        setPartialWarning(
          `報修單已成功送至資訊組報修系統，但「平板資料」狀態更新失敗：${
            sheetJson.message || "請確認 GAS 後台已更新並部署新版本"
          }`
        );
        await onSuccess();
        return;
      }

      setDone(true);
      await onSuccess();
    } catch (err: unknown) {
      setSubmitError(
        err instanceof Error ? err.message : "連線伺服器時發生錯誤"
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base sm:text-lg font-bold flex items-center gap-2 text-slate-900">
            <Wrench className="w-5 h-5 text-rose-600 shrink-0" />
            快速報修平板並標記損壞
          </DialogTitle>
          <DialogDescription className="text-xs sm:text-sm">
            送出後將建立資訊組報修單，並同步把試算表該設備狀態設為「損壞」。
          </DialogDescription>
        </DialogHeader>

        {tabletRow && (
          <div className="space-y-4">
            {/* 設備基本識別卡片 */}
            <div className="rounded-xl bg-slate-50/90 border border-slate-200 p-3 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-sm sm:text-base text-slate-900">
                    {tabletId}
                  </span>
                  {cartId && (
                    <Badge variant="outline" className="text-xs font-mono bg-white">
                      {cartId}車
                    </Badge>
                  )}
                  {model && (
                    <span className="text-xs sm:text-sm text-slate-600">
                      {model}
                    </span>
                  )}
                </div>
                <Badge
                  className={`text-xs ${
                    isIssueStatus(currentStatus)
                      ? "bg-rose-600 text-white border-0"
                      : "bg-slate-200 text-slate-800 border-0"
                  }`}
                >
                  目前：{currentStatus || "正常"}
                </Badge>
              </div>
              <TabletMetaBadges row={tabletRow} compact />
            </div>

            {done ? (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-5 text-center space-y-3">
                <div className="w-11 h-11 rounded-full bg-emerald-600 text-white flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-emerald-950">
                    報修送出完成
                  </h3>
                  <p className="text-xs sm:text-sm text-emerald-800">
                    已送交資訊組報修系統，並同步將「{tabletId}」標記為「損壞」。
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2 pt-2">
                  <Button variant="outline" size="sm" asChild className="rounded-xl">
                    <a href="../repair.html" target="_blank" rel="noreferrer">
                      <ExternalLink className="w-3.5 h-3.5 mr-1.5" />
                      檢視學校報修清單
                    </a>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white"
                    onClick={onClose}
                  >
                    完成關閉
                  </Button>
                </div>
              </div>
            ) : (
              <>
                {partialWarning && (
                  <div className="rounded-xl bg-amber-50 border border-amber-300 px-3.5 py-2.5 text-xs sm:text-sm text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-1.5">
                      <p>{partialWarning}</p>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs bg-white"
                        onClick={onClose}
                      >
                        我知道了
                      </Button>
                    </div>
                  </div>
                )}

                {/* 身分切換：教師（可登入自動帶入）/ 學生 / 其他免登入 */}
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 text-xs">
                  {[
                    { id: "teacher" as const, label: "教師（登入/手填）", Icon: UserCheck },
                    { id: "student" as const, label: "學生（免登入）", Icon: GraduationCap },
                    { id: "guest" as const, label: "其他人（免登入）", Icon: User },
                  ].map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setReporterMode(id);
                        setSubmitError(null);
                      }}
                      className={`py-1.5 px-2 rounded-lg font-semibold flex items-center justify-center gap-1 transition-all ${
                        reporterMode === id
                          ? "bg-white text-slate-900 shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  ))}
                </div>

                {/* 教師模式：顯示選填 Google 登入卡片，登入後自動帶入姓名與信箱 */}
                {reporterMode === "teacher" && (
                  <div className="rounded-xl border border-slate-200 bg-white/80 p-3">
                    {verifiedUser ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs sm:text-sm text-emerald-800 font-medium min-w-0">
                          <div className="flex items-center gap-1.5 font-semibold">
                            <UserCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span>已登入學校帳號（自動帶入姓名與信箱）</span>
                          </div>
                          <div className="font-mono text-xs text-emerald-700 truncate mt-0.5">
                            {verifiedUser.name ? `${verifiedUser.name} · ` : ""}
                            {verifiedUser.email}
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2.5 text-xs rounded-lg shrink-0"
                          onClick={resetAuth}
                        >
                          <LogOut className="w-3 h-3 mr-1" />
                          切換帳號
                        </Button>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center py-1.5 space-y-2 text-center">
                        <p className="text-xs text-slate-600">
                          選填：以 <span className="font-mono font-bold text-teal-700">@{ALLOWED_DOMAIN}</span> 登入可自動帶入姓名，或直接在下方手動輸入姓名送出
                        </p>
                        <div ref={gsiBtnRef} className="min-h-[40px] flex items-center justify-center" />
                        {!gsiReady && !verifying && (
                          <div className="text-xs text-slate-400 flex items-center gap-1.5">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" /> 載入登入按鈕...
                          </div>
                        )}
                        {verifying && (
                          <div className="text-xs text-teal-700 flex items-center gap-1.5">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" /> 驗證帳號並帶入姓名中...
                          </div>
                        )}
                        {authError && (
                          <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-lg">
                            {authError}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-3.5">
                  {reporterMode === "student" ? (
                    <div className="space-y-1.5">
                      <Label className="text-xs sm:text-sm font-semibold">
                        學生班級座號（免登入） *
                      </Label>
                      <div className="grid grid-cols-3 gap-2">
                        <Select
                          value={stuSystem}
                          onValueChange={(v) => {
                            setStuSystem(v);
                            setStuClass("");
                          }}
                        >
                          <SelectTrigger className="h-9 text-xs sm:text-sm">
                            <SelectValue placeholder="學制" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="高中部">高中部</SelectItem>
                            <SelectItem value="國中部">國中部</SelectItem>
                          </SelectContent>
                        </Select>

                        <Select
                          value={stuClass}
                          onValueChange={setStuClass}
                          disabled={!stuSystem}
                        >
                          <SelectTrigger className="h-9 text-xs sm:text-sm">
                            <SelectValue placeholder="班級" />
                          </SelectTrigger>
                          <SelectContent className="max-h-56">
                            {classOptions.map((c) => (
                              <SelectItem key={c} value={c}>
                                {c}班
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>

                        <Select value={stuSeat} onValueChange={setStuSeat}>
                          <SelectTrigger className="h-9 text-xs sm:text-sm">
                            <SelectValue placeholder="座號" />
                          </SelectTrigger>
                          <SelectContent className="max-h-56">
                            {SEAT_OPTIONS.map((s) => (
                              <SelectItem key={s} value={s}>
                                {s === "其他" ? "其他" : `${s}號`}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className={reporterMode === "teacher" ? "sm:col-span-2 space-y-1.5" : "sm:col-span-3 space-y-1.5"}>
                        <Label htmlFor="repair-reporter" className="text-xs sm:text-sm font-semibold">
                          {reporterMode === "teacher" ? "報修教師姓名 *" : "報修人員姓名 / 單位 *"}
                        </Label>
                        <Input
                          id="repair-reporter"
                          placeholder={
                            reporterMode === "teacher"
                              ? "登入後自動帶入，或直接輸入姓名"
                              : "例：實習老師、行政人員姓名"
                          }
                          className="h-9 text-sm"
                          value={reporterName}
                          onChange={(e) => setReporterName(e.target.value)}
                          required
                        />
                      </div>
                      {reporterMode === "teacher" && (
                        <div className="space-y-1.5">
                          <Label htmlFor="repair-ext" className="text-xs sm:text-sm font-semibold">
                            聯絡分機（選填）
                          </Label>
                          <Input
                            id="repair-ext"
                            placeholder="例：123"
                            className="h-9 text-sm"
                            value={extension}
                            onChange={(e) => setExtension(e.target.value)}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor="repair-location" className="text-xs sm:text-sm font-semibold">
                      所在位置 / 班級平板車 *
                    </Label>
                    <Input
                      id="repair-location"
                      placeholder="例：602班（A車 #03）"
                      className="h-9 text-sm"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="repair-desc" className="text-xs sm:text-sm font-semibold">
                      故障狀況說明 *
                    </Label>
                    <div className="flex flex-wrap gap-1.5 pb-1">
                      {QUICK_FAULT_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => appendFaultPreset(preset)}
                          className="px-2 py-0.5 rounded-full text-xs border border-slate-200 bg-slate-50 hover:bg-rose-50 hover:border-rose-300 hover:text-rose-800 transition-colors"
                        >
                          + {preset}
                        </button>
                      ))}
                    </div>
                    <Textarea
                      id="repair-desc"
                      rows={3}
                      placeholder="請描述設備問題（系統會自動附上設備ID、財產編號與序號）"
                      className="text-sm resize-none"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      required
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div className="space-y-1.5">
                      <label className="flex items-center gap-2 text-xs sm:text-sm font-medium cursor-pointer select-none">
                        <Checkbox
                          checked={enableNotify}
                          onCheckedChange={(val) => setEnableNotify(Boolean(val))}
                        />
                        <span>寄送修繕進度通知信</span>
                      </label>
                      {enableNotify && (
                        <Input
                          type="email"
                          placeholder={`選填通知 E-mail（@${ALLOWED_DOMAIN}）`}
                          className="h-8 text-xs font-mono"
                          value={notifyEmail}
                          onChange={(e) => setNotifyEmail(e.target.value)}
                        />
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-xs sm:text-sm font-medium">
                        現場照片附件（選填）
                      </Label>
                      <div className="flex items-center gap-2">
                        <label className="flex-1 flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg border border-dashed border-slate-300 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer truncate">
                          <Paperclip className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">
                            {attachedFile ? attachedFile.fileName : "上傳照片 / 檔案"}
                          </span>
                          <input
                            type="file"
                            accept="image/*,.pdf"
                            className="hidden"
                            onChange={handleFileChange}
                          />
                        </label>
                        {attachedFile && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-slate-400 hover:text-rose-600"
                            onClick={() => setAttachedFile(null)}
                            title="移除附件"
                          >
                            <X className="w-4 h-4" />
                          </Button>
                        )}
                      </div>
                      {fileError && (
                        <p className="text-xs text-rose-600">{fileError}</p>
                      )}
                    </div>
                  </div>

                  {submitError && (
                    <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs sm:text-sm text-rose-700 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{submitError}</span>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                    <Button
                      type="button"
                      variant="outline"
                      className="rounded-xl text-xs sm:text-sm"
                      onClick={onClose}
                      disabled={submitting}
                    >
                      取消
                    </Button>
                    <Button
                      type="submit"
                      disabled={submitting}
                      className="rounded-xl text-xs sm:text-sm bg-rose-600 hover:bg-rose-700 text-white"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                          送出報修並同步狀態...
                        </>
                      ) : (
                        <>
                          <Send className="w-4 h-4 mr-1.5" />
                          送出報修並標記損壞
                        </>
                      )}
                    </Button>
                  </div>
                </form>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
