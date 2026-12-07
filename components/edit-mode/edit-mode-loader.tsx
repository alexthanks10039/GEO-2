"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const EditBar = dynamic(() => import("@/components/edit-mode/edit-bar"), { ssr: false });

export type EditorSession = { authenticated: boolean; draftMode: boolean; authDisabled: boolean };

/**
 * Loads the Edit Mode bar only for editors. Visitors without the `malaya_editor` hint cookie
 * make no request and download no editor code. In development the session is always probed,
 * so `STUDIO_AUTH_DISABLED=true` also shows the bar.
 */
export function EditModeLoader() {
  const pathname = usePathname();
  const [session, setSession] = useState<EditorSession | null>(null);
  const inStudio = pathname.startsWith("/studio");

  useEffect(() => {
    if (inStudio) return;
    // F40: inside Studio's preview iframe the bar (with logout and the draft switch) would sit on the preview.
    if (window.self !== window.top) return;
    const hinted = document.cookie.split(";").some((part) => part.trim() === "malaya_editor=1");
    if (!hinted && process.env.NODE_ENV === "production") return;
    let cancelled = false;
    fetch("/api/admin/session", { cache: "no-store" })
      .then((response) => response.json() as Promise<EditorSession & { ok?: boolean }>)
      .then((payload) => {
        if (!cancelled) setSession(payload.authenticated ? payload : null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [pathname, inStudio]);

  if (inStudio || !session) return null;
  return <EditBar session={session} />;
}
