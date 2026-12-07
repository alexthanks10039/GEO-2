"use client";

import { useEffect, useRef, useState } from "react";
import { createSceneAnimator, type AnimatorEvents, type SceneAnimator, type SceneTheme } from "@/components/cad-scene/animator";
import type { MotionParams } from "@/components/cad-scene/motion";
import { createCadScene, type CadScene } from "@/components/cad-scene/scene";
import type { CadSceneLook } from "@/components/cad-scene/settings";
import { decodeCadModel, type CadModel } from "@/lib/cad-model/format";
import "@/components/cad-scene/cad-scene.css";

/**
 * A CAD model in a WebGL scene that moves like the 404 page (components/cad-scene). Loads the model, builds the scene,
 * hands it to the animator, and passes every change of the settings on without rebuilding anything.
 */

export type { CadSceneLook };

export type CadSceneControls = Pick<SceneAnimator, "flyTo" | "highlight" | "replay" | "scrub">;

type Props = AnimatorEvents & {
  modelUrl: string;
  motion: MotionParams;
  look: CadSceneLook;
  /** The model is loaded: its layers and the places the camera can fly to. */
  onModel?: (model: CadModel, places: Array<{ id: string; label: string }>) => void;
  onControls?: (controls: CadSceneControls | null) => void;
  className?: string;
  label: string;
};

const siteTheme = (): SceneTheme => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

async function loadModel(url: string, signal: AbortSignal): Promise<CadModel> {
  // «no-cache»: ask the server every time, but a model that has not changed comes from the browser's cache (ETag, 304).
  const response = await fetch(url, { signal, cache: "no-cache" });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new Error(payload?.message ?? `Модель не загружена (${response.status})`);
  }
  // The server sends the file with Content-Encoding, so the browser has unpacked it; a gzip body without the header
  // (an older server) is unpacked here.
  const raw = await response.arrayBuffer();
  const head = new Uint8Array(raw, 0, 2);
  if (head[0] !== 0x1f || head[1] !== 0x8b) return decodeCadModel(raw);
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"));
  return decodeCadModel(await new Response(stream).arrayBuffer());
}

export function CadSceneView({ modelUrl, motion, look, onModel, onControls, onReady, onFocus, onHover, onIntro, className, label }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<CadScene | null>(null);
  const animatorRef = useRef<SceneAnimator | null>(null);
  // The newest settings and callbacks, read when the model arrives (the effect below runs once per model).
  const latest = useRef({ motion, look, onModel, onControls, events: { onReady, onFocus, onHover, onIntro } });
  useEffect(() => {
    latest.current = { motion, look, onModel, onControls, events: { onReady, onFocus, onHover, onIntro } };
  });
  const [error, setError] = useState("");
  // The curtain goes up at once and covers the loading, as on the 404 page; the animator takes it over.
  const [waiting, setWaiting] = useState(true);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const controller = new AbortController();
    let disposed = false;
    // The curtain's hold counts from here, not from when the model has come (createSceneAnimator `since`).
    const since = performance.now();
    const theme = () => (latest.current.look.theme === "site" ? siteTheme() : latest.current.look.theme);
    loadModel(modelUrl, controller.signal)
      .then((model) => {
        if (disposed) return;
        const { look: now, motion: params } = latest.current;
        const scene = createCadScene(model, { theme: theme(), looks: now.layers, shadows: now.shadows, contours: now.contours, explode: now.explode, order: params.assembly.order });
        sceneRef.current = scene;
        // Events are read through the ref: a new callback from the page needs no new animator.
        const events: AnimatorEvents = {
          onReady: () => latest.current.events.onReady?.(),
          onFocus: (id) => latest.current.events.onFocus?.(id),
          onHover: (hit) => latest.current.events.onHover?.(hit),
          onIntro: (state) => latest.current.events.onIntro?.(state),
        };
        const animator = createSceneAnimator(host, scene, params, theme(), events, since);
        animatorRef.current = animator;
        setWaiting(false);
        latest.current.onModel?.(model, scene.places.map(({ id, label: name }) => ({ id, label: name })));
        latest.current.onControls?.({ flyTo: animator.flyTo, highlight: animator.highlight, replay: animator.replay, scrub: animator.scrub });
      })
      .catch((reason: unknown) => {
        if (!disposed) setError(reason instanceof Error ? reason.message : "Модель не загружена");
      });
    // The site theme switch, when the scene follows it.
    const observer = new MutationObserver(() => {
      if (latest.current.look.theme === "site") animatorRef.current?.setTheme(siteTheme());
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      disposed = true;
      controller.abort();
      observer.disconnect();
      latest.current.onControls?.(null);
      animatorRef.current?.dispose();
      animatorRef.current = null;
      sceneRef.current = null;
      setError("");
    };
  }, [modelUrl]);

  useEffect(() => {
    animatorRef.current?.setParams(motion);
  }, [motion]);

  useEffect(() => {
    const scene = sceneRef.current;
    const animator = animatorRef.current;
    if (!scene || !animator) return;
    animator.setTheme(look.theme === "site" ? siteTheme() : look.theme);
    scene.setShadows(look.shadows);
    scene.setContours(look.contours);
    scene.setExplode(look.explode);
    for (const [name, layer] of Object.entries(look.layers)) scene.setLook(name, layer);
    // Hidden or floated layers change the outline: fit the whole model again.
    animator.refit();
  }, [look]);

  return (
    <div ref={hostRef} className={className} role="img" aria-label={label}>
      {waiting && !error && motion.intro.enabled && motion.reducedMotion !== "reduce" ? (
        <div className="cad-scene-curtain is-waiting" aria-hidden="true">
          <div>
            <strong>{motion.intro.title}</strong>
          </div>
        </div>
      ) : null}
      {error ? <p className="cad-scene-error" role="alert">{error}</p> : null}
    </div>
  );
}
