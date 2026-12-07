"use client";

import { useRouter } from "next/navigation";
import { LogOut, LockOpen } from "lucide-react";
import { useEffect, useState } from "react";

/** The hint shown instead of «Выйти» when the password is switched off (debug list 29). */
export const AUTH_DISABLED_HINT =
  "Вход в Studio отключён настройкой STUDIO_AUTH_DISABLED (только для разработки): Studio открыта без пароля, выйти из неё нельзя.";

/**
 * «Выйти». With STUDIO_AUTH_DISABLED (development only) there is no session to leave: the logout cleared the cookie,
 * the login page found the password switched off and sent the editor straight back — the button «did nothing»
 * (debug list 29). Then it shows «Без пароля» with the reason instead.
 */
export function StudioLogout() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [authDisabled, setAuthDisabled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/session", { cache: "no-store" })
      .then((response) => response.json() as Promise<{ authDisabled?: boolean }>)
      .then((payload) => {
        if (!cancelled) setAuthDisabled(payload.authDisabled === true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  async function logout() {
    setBusy(true);
    try {
      await fetch("/api/admin/auth/logout", { method: "POST" });
    } finally {
      router.replace("/studio/login");
      router.refresh();
    }
  }

  if (authDisabled) {
    return (
      <span className="studio-logout is-off" role="note" title={AUTH_DISABLED_HINT} aria-label={AUTH_DISABLED_HINT}>
        <LockOpen size={13} />
        Без пароля
      </span>
    );
  }

  return (
    <button type="button" className="studio-logout" onClick={() => void logout()} disabled={busy}>
      <LogOut size={13} />
      {busy ? "Выход…" : "Выйти"}
    </button>
  );
}
