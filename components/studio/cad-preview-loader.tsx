"use client";

import dynamic from "next/dynamic";

/**
 * The 3D preview runs in the browser only: it starts from the settings saved in this browser's storage, and WebGL
 * has nothing to render on the server.
 */
export const CadPreviewLoader = dynamic(() => import("@/components/studio/cad-preview").then((module) => module.CadPreview), {
  ssr: false,
  loading: () => <p className="cadp-loading">Загрузка предпросмотра…</p>,
});
