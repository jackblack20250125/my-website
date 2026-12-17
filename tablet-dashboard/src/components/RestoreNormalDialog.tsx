import { useState, useEffect } from "react";
import { API_URL, ALLOWED_DOMAIN } from "@/config";
import type { SheetRow, VerifiedUser } from "@/types";
import { useGoogleAuth } from "@/hooks/useGoogleAuth";
import TabletMetaBadges from "@/components/TabletMetaBadges";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  CheckCircle2,
  UserCheck,
  LogOut,
  Loader2,
  AlertTriangle,
} from "lucide-react";

interface RestoreNormalDialogProps {
  tabletRow: SheetRow | null;
  initialUser?: VerifiedUser | null;
  onUserVerified?: (user: VerifiedUser) => void;
  onUserReset?: () => void;
  onClose: () => void;
  onSuccess: () => Promise<void> | void;
}

export default function RestoreNormalDialog({
  tabletRow,
  initialUser = null,
  onUserVerified,
  onUserReset,
  onClose,
  onSuccess,
}: RestoreNormalDialogProps) {
  const open = Boolean(tabletRow);
  const tabletId = String(tabletRow?.["設備ID"] || "").trim();
  const cartId = String(tabletRow?.["平板車ID"] || "").trim();
  const model = String(tabletRow?.["型號"] || tabletRow?.["設備類型"] || "").trim();
  const curStatus = String(tabletRow?.["設備狀態"] || "").trim();

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const {
    gsiBtnRef,
    gsiReady,
    verifying,
    authError,
    verifiedUser,
    resetAuth,
  } = useGoogleAuth({
    active: open,
    initialUser,
    onVerified: onUserVerified,
    onReset: onUserReset,
  });

  useEffect(() => {
    if (tabletRow) {
      setError(null);
      setSubmitting(false);
    }
  }, [tabletRow]);

  const handleConfirm = async () => {
    if (!tabletRow || !verifiedUser) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "restoreTabletNormal",
          idToken: verifiedUser.idToken,
          tabletId,
        }),
      });
      const json = await res.json();
      if (json.status !== "success") {
        throw new Error(json.message || "更新設備狀態失敗");
      }
      await onSuccess();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "連線伺服器時發生錯誤");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base sm:text-lg font-bold flex items-center gap-2 text-slate-900">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            確認修復完畢 · 恢復正常狀態
          </DialogTitle>
          <DialogDescription className="text-xs sm:text-sm">
            確認平板已維修完成或恢復可用後，將試算表「設備狀態」改回「正常」。
          </DialogDescription>
        </DialogHeader>

        {tabletRow && (
          <div className="space-y-4">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-sm text-slate-900">
                    {tabletId}
                  </span>
                  {cartId && (
                    <Badge variant="outline" className="text-xs font-mono bg-white">
                      {cartId}車
                    </Badge>
                  )}
                  {model && <span className="text-xs text-slate-600">{model}</span>}
                </div>
                <Badge className="text-xs bg-rose-600 text-white border-0">
                  目前：{curStatus || "異常"}
                </Badge>
              </div>
              <TabletMetaBadges row={tabletRow} compact />
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3">
              {verifiedUser ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs sm:text-sm text-emerald-800 font-medium min-w-0">
                    <UserCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="truncate font-mono">
                      {verifiedUser.name ? `${verifiedUser.name} · ` : ""}
                      {verifiedUser.email}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2.5 text-xs rounded-lg"
                    onClick={resetAuth}
                  >
                    <LogOut className="w-3 h-3 mr-1" />
                    切換帳號
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col items-center py-2 space-y-2 text-center">
                  <p className="text-xs sm:text-sm text-slate-700">
                    請以 <span className="font-mono font-bold text-teal-700">@{ALLOWED_DOMAIN}</span> 帳號驗證身分
                  </p>
                  <div ref={gsiBtnRef} className="min-h-[40px] flex items-center justify-center" />
                  {!gsiReady && !verifying && (
                    <div className="text-xs text-slate-400 flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> 載入登入按鈕...
                    </div>
                  )}
                  {verifying && (
                    <div className="text-xs text-teal-700 flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> 驗證校內帳號中...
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

            {error && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-xl"
                onClick={onClose}
                disabled={submitting}
              >
                取消
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={submitting || !verifiedUser}
                className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white"
                onClick={handleConfirm}
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                    更新中...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4 mr-1.5" />
                    確認恢復為「正常」
                  </>
                )}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
