import { useState } from "react";
import { ALLOWED_DOMAIN } from "@/config";
import type {
  AuditApplyPayload,
  AuditTargetItem,
  VerifiedUser,
} from "@/types";
import { useGoogleAuth } from "@/hooks/useGoogleAuth";
import { normalizeAuditStatus, submitAuditReview } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Clock,
  Loader2,
  LogOut,
  AlertTriangle,
} from "lucide-react";

export type AuditStatusFilter = "all" | "待審核" | "已審核" | "異常退回";

export function AuditStatusBadge({
  status,
  reviewer,
  auditTime,
  auditNote,
}: {
  status?: string;
  reviewer?: string;
  auditTime?: string;
  auditNote?: string;
}) {
  const norm = normalizeAuditStatus(status);
  return (
    <div className="space-y-0.5">
      <Badge
        className={`text-xs border-0 ${
          norm === "已審核"
            ? "bg-emerald-100 text-emerald-800"
            : norm === "異常退回"
            ? "bg-rose-600 text-white"
            : "bg-amber-100 text-amber-800"
        }`}
      >
        {norm === "已審核" && <CheckCircle2 className="w-3 h-3 mr-1" />}
        {norm === "異常退回" && <XCircle className="w-3 h-3 mr-1" />}
        {norm === "待審核" && <Clock className="w-3 h-3 mr-1" />}
        {norm}
      </Badge>
      {(reviewer || auditTime) && (
        <div className="text-[11px] text-slate-500 whitespace-nowrap">
          {reviewer || ""}
          {auditTime ? ` · ${String(auditTime).slice(5, 16)}` : ""}
        </div>
      )}
      {auditNote && (
        <div className="text-[11px] text-rose-700 font-medium max-w-[180px] truncate" title={auditNote}>
          註：{auditNote}
        </div>
      )}
    </div>
  );
}

interface AuditToolbarProps {
  pendingCount: number;
  auditFilter: AuditStatusFilter;
  onAuditFilterChange: (next: AuditStatusFilter) => void;
  verifiedUser: VerifiedUser | null;
  onOpenLogin: () => void;
  onResetAuth: () => void;
}

export function AuditToolbar({
  pendingCount,
  auditFilter,
  onAuditFilterChange,
  verifiedUser,
  onOpenLogin,
  onResetAuth,
}: AuditToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-2.5 bg-slate-50/85 border-b border-slate-200/80 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-slate-600">審核篩選：</span>
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
          {[
            { val: "all" as const, label: "全部" },
            {
              val: "待審核" as const,
              label: pendingCount > 0 ? `待審核 (${pendingCount})` : "待審核",
            },
            { val: "已審核" as const, label: "已審核" },
            { val: "異常退回" as const, label: "異常退回" },
          ].map((opt) => (
            <button
              key={opt.val}
              type="button"
              onClick={() => onAuditFilterChange(opt.val)}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                auditFilter === opt.val
                  ? opt.val === "待審核"
                    ? "bg-amber-500 text-white shadow-sm"
                    : "bg-slate-800 text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-2">
        {verifiedUser ? (
          verifiedUser.isAdmin ? (
            <div className="flex items-center gap-1.5">
              <Badge className="bg-teal-600 text-white border-0 text-xs">
                <ShieldCheck className="w-3.5 h-3.5 mr-1" />
                審核管理員：{verifiedUser.name || verifiedUser.email}
              </Badge>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs rounded-lg bg-white"
                onClick={onResetAuth}
                title="登出／切換帳號"
              >
                <LogOut className="w-3 h-3 mr-1" />
                切換
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <Badge variant="outline" className="text-xs bg-white text-slate-600">
                非審核名單（{verifiedUser.email}）
              </Badge>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs rounded-lg bg-white"
                onClick={onResetAuth}
              >
                切換帳號
              </Button>
            </div>
          )
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2.5 text-xs rounded-lg border-teal-300 text-teal-800 bg-teal-50/70 hover:bg-teal-100"
            onClick={onOpenLogin}
          >
            <ShieldCheck className="w-3.5 h-3.5 mr-1 text-teal-600" />
            組長審核登入
          </Button>
        )}
      </div>
    </div>
  );
}

interface AdminLoginDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialUser?: VerifiedUser | null;
  onUserVerified?: (user: VerifiedUser) => void;
  onUserReset?: () => void;
}

export function AdminLoginDialog({
  open,
  onOpenChange,
  initialUser = null,
  onUserVerified,
  onUserReset,
}: AdminLoginDialogProps) {
  const { gsiBtnRef, gsiReady, verifying, authError, verifiedUser, resetAuth } =
    useGoogleAuth({
      active: open,
      initialUser,
      onVerified: (u) => {
        onUserVerified?.(u);
        if (u.isAdmin) {
          onOpenChange(false);
        }
      },
      onReset: onUserReset,
    });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-teal-600" />
            資訊組長 / 審核管理員登入
          </DialogTitle>
          <DialogDescription className="text-xs sm:text-sm">
            登入學校帳號後，系統會自動比對試算表【審核管理員】名單，符合即可進行審核。
          </DialogDescription>
        </DialogHeader>

        <div className="py-3 flex flex-col items-center space-y-3 text-center">
          {verifiedUser ? (
            verifiedUser.isAdmin ? (
              <div className="text-sm text-emerald-700 font-semibold">
                已驗證管理員身分：{verifiedUser.name || verifiedUser.email}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
                  目前登入帳號 <span className="font-mono font-bold">{verifiedUser.email}</span> 尚未列入【審核管理員】工作表。
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={resetAuth}
                >
                  <LogOut className="w-3.5 h-3.5 mr-1" />
                  切換其他管理員帳號
                </Button>
              </div>
            )
          ) : (
            <>
              <p className="text-xs text-slate-600">
                請使用 <span className="font-mono font-bold text-teal-700">@{ALLOWED_DOMAIN}</span> 登入
              </p>
              <div ref={gsiBtnRef} className="min-h-[44px] flex items-center justify-center" />
              {!gsiReady && !verifying && (
                <div className="text-xs text-slate-400 flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> 載入登入按鈕...
                </div>
              )}
              {verifying && (
                <div className="text-xs text-teal-700 flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> 驗證審核權限中...
                </div>
              )}
              {authError && (
                <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-lg">
                  {authError}
                </div>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface AuditReviewDialogProps {
  targets: AuditTargetItem[];
  verifiedUser: VerifiedUser | null;
  onClose: () => void;
  onSuccess: (applied: AuditApplyPayload) => void;
}

export function AuditReviewDialog({
  targets,
  verifiedUser,
  onClose,
  onSuccess,
}: AuditReviewDialogProps) {
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = targets.length > 0;
  const isBatch = targets.length > 1;
  const first = targets[0] || null;

  const handleSubmit = async (auditStatus: "已審核" | "異常退回" | "待審核") => {
    if (!open || !verifiedUser) return;
    if (auditStatus === "異常退回" && !note.trim()) {
      setError("選擇「異常退回」時請填寫審核備註說明原因");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const applied = await submitAuditReview({
        idToken: verifiedUser.idToken,
        targets,
        auditStatus,
        auditNote: note.trim(),
      });
      setNote("");
      onSuccess(applied);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "連線伺服器時發生錯誤");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          setNote("");
          setError(null);
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-teal-600" />
            {isBatch ? `批次審核確認（共 ${targets.length} 筆）` : "組長審核確認"}
          </DialogTitle>
          <DialogDescription className="text-xs sm:text-sm">
            {isBatch
              ? "將套用相同審核結果與備註至所有已勾選的紀錄。"
              : "確認老師借出／歸還清點狀況後，可核可或標記異常退回。"}
          </DialogDescription>
        </DialogHeader>

        {first && (
          <div className="space-y-4">
            {isBatch ? (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1.5 text-xs max-h-40 overflow-y-auto">
                <div className="font-bold text-slate-700 mb-1">
                  待審核項目清單（{targets.length} 筆）：
                </div>
                {targets.map((t) => (
                  <div
                    key={`${t.targetType}_${t.recordId}`}
                    className="flex items-center justify-between gap-2 py-1 border-b border-slate-200/70 last:border-b-0"
                  >
                    <span className="font-semibold text-slate-900 truncate">
                      {t.title}
                    </span>
                    <span className="text-slate-500 shrink-0 truncate max-w-[160px]">
                      {t.subtitle.split("·")[0]}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1 text-xs">
                <div className="font-bold text-slate-900 text-sm">{first.title}</div>
                <div className="text-slate-600">{first.subtitle}</div>
                <div className="pt-1 flex items-center gap-2">
                  <span className="text-slate-500">目前審核狀態：</span>
                  <AuditStatusBadge
                    status={first.currentStatus}
                    auditNote={first.currentNote}
                  />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="audit-note" className="text-xs sm:text-sm font-semibold">
                審核備註（選填；異常退回時必填）
              </Label>
              <Textarea
                id="audit-note"
                rows={2}
                placeholder="例：配件已點收齊全 / 缺充電線待補交..."
                className="text-sm resize-none"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>

            {error && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-xl text-xs"
                onClick={onClose}
                disabled={submitting}
              >
                取消
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-xl text-xs border-rose-300 text-rose-700 hover:bg-rose-50"
                disabled={submitting}
                onClick={() => handleSubmit("異常退回")}
              >
                <XCircle className="w-3.5 h-3.5 mr-1" />
                {isBatch ? `批次異常退回 (${targets.length})` : "異常退回"}
              </Button>
              <Button
                type="button"
                size="sm"
                className="rounded-xl text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                disabled={submitting}
                onClick={() => handleSubmit("已審核")}
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                )}
                {isBatch ? `批次核可 (${targets.length})` : "核可（已審核）"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
