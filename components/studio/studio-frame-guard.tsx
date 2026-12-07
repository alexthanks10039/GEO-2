"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import "@/components/studio/studio-frame-guard.css";

const neverChanges = () => () => undefined;
const isFramed = () => window.self !== window.top;

/** The address to open Studio at in the whole window: the same page, without the preview flag. */
function topHref(): string {
  const url = new URL(window.location.href);
  url.searchParams.delete("studioPreview");
  return url.pathname + url.search + url.hash;
}

/**
 * Studio never runs inside a frame (debug list 28). Opened in the preview of Studio itself — by a link of the page or
 * of the local inspector («FULL STUDIO») — it started its own preview inside the preview, Studio within Studio, one
 * level more on every click. In a frame it shows a way out instead: the same page in the whole window.
 */
export function StudioFrameGuard({ children }: { children: ReactNode }) {
  const framed = useSyncExternalStore(neverChanges, isFramed, () => false);
  if (!framed) return <>{children}</>;
  return (
    <div className="studio-frame-guard" role="alert">
      <strong>Studio не открывается внутри предпросмотра</strong>
      <p>Иначе она запустила бы предпросмотр в самой себе.</p>
      <a href={topHref()} target="_top">Открыть Studio в отдельном окне</a>
    </div>
  );
}
