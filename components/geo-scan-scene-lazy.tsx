"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { TerrainSceneProps } from "@/components/geo-scan-scene";

/**
 * The 3D terrain (geo-scan-scene.tsx, Three.js ~140 KB gzip) off the critical path.
 *
 * Imported directly, Three.js went to every Puck page, even those without a terrain, and the scene was built while the
 * first screen was still loading (60 long tasks on a mid phone). Here its code is a separate chunk fetched only where a
 * scene is shown. After the page has loaded, the browser loads and runs that code in one idle moment and builds the
 * scene in the next, so neither becomes one long freeze. Until then the frame shows its dark background and labels.
 */
const loadScene = () => import("@/components/geo-scan-scene").then((m) => m.GeoScanScene);
const GeoScanScene = dynamic(loadScene, { ssr: false });

function whenIdle(callback: () => void): () => void {
  let idle = 0;
  let timer = 0;
  const run = () => {
    if (typeof window.requestIdleCallback === "function") idle = window.requestIdleCallback(callback, { timeout: 2500 });
    else timer = window.setTimeout(callback, 200);
  };
  if (document.readyState === "complete") run();
  else window.addEventListener("load", run, { once: true });
  return () => {
    window.removeEventListener("load", run);
    if (idle) window.cancelIdleCallback(idle);
    if (timer) window.clearTimeout(timer);
  };
}

export function LazyGeoScanScene(props: TerrainSceneProps) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let cancelNext = () => {};
    let alive = true;
    const cancelFirst = whenIdle(() => {
      void loadScene().then(() => {
        if (alive) cancelNext = whenIdle(() => setReady(true));
      }, () => {
        if (alive) setReady(true);
      });
    });
    return () => {
      alive = false;
      cancelFirst();
      cancelNext();
    };
  }, []);
  return ready ? <GeoScanScene {...props} /> : null;
}
