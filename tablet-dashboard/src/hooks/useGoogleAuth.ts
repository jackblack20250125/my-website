import { useState, useEffect, useRef } from "react";
import { API_URL, ALLOWED_DOMAIN, GOOGLE_CLIENT_ID } from "@/config";
import type { VerifiedUser } from "@/types";
import {
  clearVerifiedSession,
  isGoogleTokenAlive,
  loadVerifiedSession,
  saveVerifiedSession,
} from "@/lib/utils";

interface UseGoogleAuthOptions {
  active: boolean;
  initialUser?: VerifiedUser | null;
  onVerified?: (user: VerifiedUser) => void;
  onReset?: () => void;
}

/**
 * 管理校內 Google OAuth Sign-In 按鈕渲染與 GAS 身分驗證（支援彈窗延遲掛載）
 */
export function useGoogleAuth({
  active,
  initialUser = null,
  onVerified,
  onReset,
}: UseGoogleAuthOptions) {
  const gsiBtnRef = useRef<HTMLDivElement | null>(null);
  const onVerifiedRef = useRef(onVerified);
  onVerifiedRef.current = onVerified;
  const onResetRef = useRef(onReset);
  onResetRef.current = onReset;

  const [verifiedUser, setVerifiedUser] = useState<VerifiedUser | null>(() => {
    if (initialUser && isGoogleTokenAlive(initialUser.idToken)) return initialUser;
    return loadVerifiedSession();
  });
  const [gsiReady, setGsiReady] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (
      active &&
      !verifiedUser &&
      initialUser &&
      isGoogleTokenAlive(initialUser.idToken)
    ) {
      setVerifiedUser(initialUser);
    }
  }, [active, initialUser, verifiedUser]);

  useEffect(() => {
    if (!active || verifiedUser) return;

    let cancelled = false;
    let timer: number | undefined;

    const initGsi = () => {
      if (cancelled) return;
      const gsi = window.google?.accounts?.id;
      if (!gsi || !gsiBtnRef.current) {
        timer = window.setTimeout(initGsi, 200);
        return;
      }

      setGsiReady(true);
      gsi.initialize({
        client_id: GOOGLE_CLIENT_ID,
        hosted_domain: ALLOWED_DOMAIN,
        auto_select: true,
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
            const verified: VerifiedUser = {
              idToken: response.credential,
              email: u.email,
              name: u.name || u.googleName || "",
              classroom: u.classroom || "",
              registered: Boolean(u.registered),
              isAdmin: Boolean(u.isAdmin),
              recalledFromLogs: Boolean(u.recalledFromLogs),
            };
            saveVerifiedSession(verified);
            setVerifiedUser(verified);
            onVerifiedRef.current?.(verified);
          } catch (err: unknown) {
            setAuthError(
              err instanceof Error ? err.message : "驗證時發生錯誤"
            );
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
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [active, verifiedUser]);

  const resetAuth = () => {
    clearVerifiedSession();
    setVerifiedUser(null);
    setAuthError(null);
    onResetRef.current?.();
  };

  return {
    gsiBtnRef,
    gsiReady,
    verifying,
    authError,
    verifiedUser,
    setVerifiedUser,
    resetAuth,
  };
}
