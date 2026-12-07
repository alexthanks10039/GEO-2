"use client";

import { useEffect, useRef, useState } from "react";
import { preload } from "react-dom";
import * as THREE from "three";
import { wholeView, type View } from "@/components/almaty-city/camera";
import { createCityScene, type CityScene, type CityTheme } from "@/components/almaty-city/city-scene";
import { createPins, type Pins } from "@/components/almaty-city/pins";
import { warmUp } from "@/components/almaty-city/warm-up";
import { decodeCityModel } from "@/lib/almaty-model/format";
import { MODEL_REVISION } from "@/lib/almaty-model/revision";

/**
 * 3D maquette of Almaty on a slowly turning base (404 page; reusable).
 * Data: `public/models/almaty-city.bin.gz`, built from OpenStreetMap and Terrain Tiles by
 * `npm run model:almaty` (docs/3d/almaty-model.md). The true-scale centre (old town, Republic square, Esentai,
 * Sunkar, Kok-Tobe) and a compressed ring with the mountains and Medeu.
 *
 * The camera circles the maquette; dragging turns it by hand. The stop buttons and the pins over the city fly the
 * camera to a landmark and circle it there — at the size of the whole city the modelled shapes are only a few pixels.
 *
 * Comfort and performance: the model is built in short slices and appears when it is ready (the page text does not
 * wait for it); ≤ 30 fps; stops off screen and in a hidden tab; `prefers-reduced-motion` → no turning and no flights
 * (the view jumps); shadows are drawn once; colours follow the site theme; leaving the page stops the building and
 * disposes everything; without WebGL or the data file the page simply shows its text.
 */

const MODEL_URL = `/models/almaty-city.bin.gz?v=${MODEL_REVISION}`;
/** A full turn of the whole city, and around one landmark. */
const TURN_SECONDS = 90;
const CLOSE_TURN_SECONDS = 150;
const FLIGHT_MS = 1900;
const RESUME_AFTER_DRAG_MS = 2500;
const PICK_RADIUS = 18;
const deg = (value: number) => (value * Math.PI) / 180;
const OVERVIEW_ELEVATION = deg(34);

/**
 * Places the camera can fly to, in the order of the buttons; a button shows only when the model has the landmark.
 * `from` — the compass side the camera arrives at (degrees: 0 — south, 90 — east, 180 — north, 270 — west);
 * `sway` — it keeps to this many degrees on both sides of it and does not go round (there are slopes behind).
 */
type Stop = { id: string; label: string; elevation: number; distance: [number, number]; from: number; sway?: number };
const STOPS: Stop[] = [
  { id: "independence", label: "Площадь Республики", elevation: deg(25), distance: [0.66, 2.6], from: 122 },
  { id: "cathedral", label: "Вознесенский собор", elevation: deg(25), distance: [0.42, 2.6], from: 220 },
  { id: "opera", label: "Театр оперы", elevation: deg(27), distance: [0.45, 2.6], from: 200 },
  { id: "hotel-kazakhstan", label: "«Казахстан»", elevation: deg(20), distance: [0.6, 2.6], from: 315 },
  { id: "central-museum", label: "Центральный музей", elevation: deg(28), distance: [0.45, 2.6], from: 250 },
  { id: "circus", label: "Цирк", elevation: deg(26), distance: [0.42, 2.6], from: 200 },
  { id: "tv-tower", label: "Кок-Тюбе", elevation: deg(17), distance: [1, 2.6], from: 225 },
  { id: "esentai-tower", label: "Esentai", elevation: deg(22), distance: [0.8, 2.6], from: 325 },
  { id: "sunkar", label: "Трамплины", elevation: deg(22), distance: [0.7, 0.95], from: 200 },
  { id: "medeu", label: "Медеу", elevation: deg(27), distance: [0.8, 1.15], from: 215, sway: 46 },
];

type Controls = { flyTo: (id: string | null) => void; highlight: (id: string | null) => void };

const currentTheme = (): CityTheme => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

async function loadModel(signal: AbortSignal) {
  const response = await fetch(MODEL_URL, { signal });
  if (!response.ok) throw new Error(`City model: HTTP ${response.status}`);
  const raw = await response.arrayBuffer();
  const head = new Uint8Array(raw, 0, 2);
  // Stored gzip-compressed; a server may already have decoded it on the way.
  if (head[0] === 0x1f && head[1] === 0x8b) {
    if (typeof DecompressionStream === "undefined") throw new Error("City model: no DecompressionStream");
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"));
    return decodeCityModel(await new Response(stream).arrayBuffer());
  }
  return decodeCityModel(raw);
}

/**
 * The curtain of the page's intro (app/not-found.css) is moving or about to: the first frame, the heaviest one for the
 * graphics card, waits until it has passed. Nothing to wait for without the intro or after it.
 */
async function curtainPassed(curtain: HTMLElement | null): Promise<void> {
  const [slide] = curtain?.getAnimations() ?? [];
  if (!slide?.effect) return;
  const delay = slide.effect.getComputedTiming().delay ?? 0;
  if (Number(slide.currentTime) > delay - 450) await slide.finished.catch(() => undefined);
}

export function AlmatyCityScene() {
  // The file is asked for together with the scripts, not after them.
  preload(MODEL_URL, { as: "fetch", crossOrigin: "anonymous" });
  const hostRef = useRef<HTMLDivElement>(null);
  const curtainRef = useRef<HTMLSpanElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<Controls | null>(null);
  const [stops, setStops] = useState<string[] | null>(null);
  const [focus, setFocus] = useState<string | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    const label = labelRef.current;
    if (!host || !label) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
    } catch {
      host.classList.add("is-failed");
      return; // no WebGL: the text of the page is enough
    }
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const quality = host.clientWidth < 640 || renderer.capabilities.maxTextureSize < 8192 ? "compact" : "high";
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === "compact" ? 2 : 1.5));
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Nothing that casts a shadow moves, and the sun stands with the model: one pass is enough.
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    // Asking for the compiler's messages makes the page wait for the graphics card.
    renderer.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
    renderer.domElement.setAttribute("aria-hidden", "true");
    host.prepend(renderer.domElement); // under the label and the curtain

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 200);

    let city: CityScene | null = null;
    let pins: Pins | null = null;
    let radius = 6.7;
    let disposed = false;
    const controller = new AbortController();

    // ---------- camera: a view (target, distance, elevation) and the turning azimuth ----------
    // Azimuth π looks from the north: the old town in front, Kok-Tobe and the mountains behind.
    let azimuth = Math.PI;
    let focusId: string | null = null;
    let highlighted: string | null = null;
    let flight: { from: View; to: View; start: number; hop: number; turn: { from: number; by: number } | null; isLit: boolean } | null = null;
    let dragging: { x: number; startX: number; startY: number; id: number; moved: boolean } | null = null;
    let resumeAt = 0;
    /** Where the camera sways instead of going round: the arc, and the phase of the swing. */
    let arc: { middle: number; half: number; phase: number } | null = null;

    const halfFov = () => {
      const vertical = THREE.MathUtils.degToRad(camera.fov / 2);
      return { vertical, horizontal: Math.atan(Math.tan(vertical) * camera.aspect) };
    };
    // The whole turning disc with its mountains at any aspect ratio; asked for in every frame, so it is kept.
    let whole: { aspect: number; view: View } | null = null;
    const overview = (): View => {
      if (!city) return { x: 0, y: 0, z: 0, distance: radius * 4, elevation: OVERVIEW_ELEVATION };
      if (whole?.aspect !== camera.aspect) {
        const { vertical, horizontal } = halfFov();
        whole = { aspect: camera.aspect, view: wholeView(city.silhouette, OVERVIEW_ELEVATION, { vertical: Math.tan(vertical), horizontal: Math.tan(horizontal) }) };
      }
      return whole.view;
    };
    const closeUp = (id: string): View | null => {
      const stop = STOPS.find((item) => item.id === id);
      const landmark = city?.landmarks.find((item) => item.id === id);
      if (!stop || !landmark) return null;
      const { vertical, horizontal } = halfFov();
      const fit = (landmark.radius * 1.35) / Math.sin(Math.min(vertical, horizontal));
      const distance = Math.min(stop.distance[1], Math.max(stop.distance[0], fit));
      return { x: landmark.centre.x, y: landmark.centre.y, z: landmark.centre.z, distance, elevation: stop.elevation };
    };
    let current: View = overview();

    // Shadows are drawn on request: over the whole city, or sharp ones around the landmark in view.
    const aimShadows = () => {
      const view = focusId ? closeUp(focusId) : null;
      city?.focusShadows(view ? { x: view.x, y: view.y, z: view.z, reach: Math.max(1.1, view.distance * 1.15) } : null);
      renderer.shadowMap.needsUpdate = true;
    };

    const placeCamera = () => {
      const horizontal = Math.cos(current.elevation) * current.distance;
      const x = current.x + Math.sin(azimuth) * horizontal;
      const z = current.z + Math.cos(azimuth) * horizontal;
      let y = current.y + Math.sin(current.elevation) * current.distance;
      // Close to the mountains the camera stays above the slope.
      if (city && Math.hypot(x, z) < radius) y = Math.max(y, city.groundAt(x, z) + 0.08);
      camera.position.set(x, y, z);
      camera.lookAt(current.x, current.y, current.z);
    };

    // ---------- pins: where they are on the screen, and whether a mountain hides them ----------
    const screen = new THREE.Vector3();
    const between = new THREE.Vector3();
    const pinOnScreen = (id: string): { x: number; y: number } | null => {
      const ball = pins?.ballOf(id);
      if (!ball || !city || !pins?.group.visible) return null;
      for (let i = 1; i < 30; i += 1) {
        between.lerpVectors(ball, camera.position, i / 60);
        if (Math.hypot(between.x, between.z) < radius && between.y < city.groundAt(between.x, between.z)) return null;
      }
      screen.copy(ball).project(camera);
      return { x: ((screen.x + 1) / 2) * host.clientWidth, y: ((1 - screen.y) / 2) * host.clientHeight };
    };
    const pickPin = (event: PointerEvent): string | null => {
      const box = host.getBoundingClientRect();
      let best: string | null = null;
      let nearest = event.pointerType === "touch" ? PICK_RADIUS * 1.4 : PICK_RADIUS;
      for (const id of pins?.ids ?? []) {
        const at = pinOnScreen(id);
        const distance = at ? Math.hypot(at.x - (event.clientX - box.left), at.y - (event.clientY - box.top)) : Infinity;
        if (distance < nearest) {
          nearest = distance;
          best = id;
        }
      }
      return best;
    };

    const render = () => {
      placeCamera();
      if (pins) {
        camera.updateMatrixWorld();
        const share = current.distance / overview().distance;
        pins.update(THREE.MathUtils.smoothstep(share, 0.5, 0.85), highlighted);
        const at = highlighted ? pinOnScreen(highlighted) : null;
        label.hidden = !at;
        if (at) label.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px) translate(-50%, calc(-100% - 14px))`;
      }
      renderer.render(scene, camera);
    };

    const resize = () => {
      const width = Math.max(host.clientWidth, 1);
      const height = Math.max(host.clientHeight, 1);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
      // Keep the framing for the new size.
      const view = focusId ? closeUp(focusId) : overview();
      if (!view) return;
      if (flight) flight.to = view;
      else current = view;
    };
    const resizeObserver = new ResizeObserver(() => {
      resize();
      render();
    });
    resizeObserver.observe(host);
    resize();

    // ---------- frames: ≤ 30 fps while turning or flying; one frame per change otherwise ----------
    let raf = 0;
    let last = performance.now();
    let lastDraw = 0;
    let onScreen = true;
    const tick = (now: number) => {
      raf = 0;
      if (!city || !onScreen || document.hidden) return;
      if (!reducedMotion || flight) {
        raf = requestAnimationFrame(tick);
        if (now - lastDraw < 33) return;
      }
      const delta = Math.min(0.1, (now - last) / 1000);
      last = now;
      lastDraw = now;
      if (!reducedMotion) {
        city.animate(now / 1000);
        if (!dragging && !flight?.turn && now >= resumeAt) {
          const step = delta * ((Math.PI * 2) / (focusId ? CLOSE_TURN_SECONDS : TURN_SECONDS));
          if (arc) {
            arc.phase += step / arc.half;
            azimuth = arc.middle - arc.half * Math.sin(arc.phase);
          } else azimuth -= step;
        }
      }
      if (flight) {
        const t = Math.min(1, (now - flight.start) / FLIGHT_MS);
        const e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
        const { from, to, hop, turn } = flight;
        const mix = (a: number, b: number) => a + (b - a) * e;
        current = {
          x: mix(from.x, to.x),
          y: mix(from.y, to.y),
          z: mix(from.z, to.z),
          // Zoom in log space, and rise a little between far-apart places.
          distance: Math.exp(mix(Math.log(from.distance), Math.log(to.distance))) * (1 + hop * 0.45 * Math.sin(Math.PI * e)),
          elevation: mix(from.elevation, to.elevation),
        };
        if (turn) azimuth = turn.from + turn.by * e;
        // At full speed the change is not seen.
        if (!flight.isLit && e > 0.5) {
          flight.isLit = true;
          aimShadows();
        }
        if (t >= 1) {
          current = to;
          flight = null;
        }
      }
      render();
    };
    const wake = () => {
      if (raf || !city || !onScreen || document.hidden) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };
    const visibility = new IntersectionObserver((entries) => {
      onScreen = entries.some((entry) => entry.isIntersecting);
      if (onScreen) wake();
      else stop();
    });
    visibility.observe(host);
    const onVisibility = () => (document.hidden ? stop() : wake());
    document.addEventListener("visibilitychange", onVisibility);

    const flyTo = (id: string | null) => {
      const view = id ? closeUp(id) : overview();
      if (!view) return;
      focusId = id;
      highlighted = null;
      const arrival = STOPS.find((item) => item.id === id);
      const by = arrival ? Math.atan2(Math.sin(deg(arrival.from) - azimuth), Math.cos(deg(arrival.from) - azimuth)) : 0;
      arc = arrival?.sway ? { middle: azimuth + by, half: deg(arrival.sway), phase: 0 } : null;
      if (reducedMotion) {
        current = view;
        azimuth += by;
        flight = null;
        aimShadows();
      } else {
        const travel = Math.hypot(view.x - current.x, view.z - current.z);
        flight = { from: { ...current }, to: view, start: performance.now(), hop: Math.min(1, travel / radius), turn: arrival ? { from: azimuth, by } : null, isLit: false };
        resumeAt = 0;
      }
      setFocus(id);
      wake();
    };
    const highlight = (id: string | null) => {
      if (id === highlighted) return;
      highlighted = id;
      label.textContent = STOPS.find((item) => item.id === id)?.label ?? "";
      wake();
    };

    // ---------- turning by hand (horizontal drag; vertical swipes still scroll the page), pins by click ----------
    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0 || !city) return;
      dragging = { x: event.clientX, startX: event.clientX, startY: event.clientY, id: event.pointerId, moved: false };
      if (flight && !arc) flight.turn = null;
      host.setPointerCapture(event.pointerId);
      host.classList.add("is-dragging");
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!dragging) {
        if (event.pointerType !== "mouse") return;
        const over = pickPin(event);
        host.classList.toggle("is-over-pin", over !== null);
        highlight(over);
        return;
      }
      if (event.pointerId !== dragging.id) return;
      if (Math.hypot(event.clientX - dragging.startX, event.clientY - dragging.startY) > 5) dragging.moved = true;
      const by = ((event.clientX - dragging.x) / Math.max(host.clientWidth, 1)) * Math.PI * 1.2;
      dragging.x = event.clientX;
      if (!arc) azimuth -= by;
      else if (!flight) {
        const side = THREE.MathUtils.clamp((arc.middle - azimuth + by) / arc.half, -1, 1);
        azimuth = arc.middle - side * arc.half;
        arc.phase = Math.asin(side);
      }
      wake();
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!dragging || event.pointerId !== dragging.id) return;
      const isClick = !dragging.moved && event.type === "pointerup";
      dragging = null;
      resumeAt = performance.now() + RESUME_AFTER_DRAG_MS;
      host.classList.remove("is-dragging");
      const pin = isClick ? pickPin(event) : null;
      if (pin) flyTo(pin);
    };
    const onPointerLeave = () => {
      host.classList.remove("is-over-pin");
      if (!dragging) highlight(null);
    };
    host.addEventListener("pointerdown", onPointerDown);
    host.addEventListener("pointermove", onPointerMove);
    host.addEventListener("pointerup", onPointerUp);
    host.addEventListener("pointercancel", onPointerUp);
    host.addEventListener("pointerleave", onPointerLeave);

    // ---------- theme: the model is repainted in slices, and the theme may change again meanwhile ----------
    let isRepainting = false;
    const followTheme = async () => {
      if (!city || isRepainting) return;
      isRepainting = true;
      while (city.theme() !== currentTheme()) {
        const next = currentTheme();
        await city.setTheme(next);
        pins?.setTheme(next);
        render();
      }
      isRepainting = false;
    };
    const onFailure = (error: unknown) => {
      if (disposed) return;
      if (!city) host.classList.add("is-failed");
      console.warn("Almaty city model is not available:", error);
    };
    const themeObserver = new MutationObserver(() => void followTheme().catch(onFailure));
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    const start = async () => {
      const model = await loadModel(controller.signal);
      const built = await createCityScene(model, currentTheme(), quality, controller.signal);
      controller.signal.throwIfAborted();
      const available = STOPS.filter((item) => built.landmarks.some((landmark) => landmark.id === item.id));
      city = built;
      radius = built.radius;
      pins = createPins(
        built.landmarks.filter((landmark) => available.some((item) => item.id === landmark.id)),
        built.theme(),
      );
      scene.add(built.group, pins.group);
      aimShadows();
      resize();
      await curtainPassed(curtainRef.current);
      controller.signal.throwIfAborted();
      await warmUp(renderer, scene, camera, controller.signal);
      render();
      host.classList.add("is-ready");
      controlsRef.current = { flyTo, highlight };
      setStops(available.map((item) => item.id));
      wake();
      await followTheme();
    };
    void start().catch(onFailure);

    return () => {
      disposed = true;
      controlsRef.current = null;
      controller.abort();
      stop();
      visibility.disconnect();
      resizeObserver.disconnect();
      themeObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      host.removeEventListener("pointerdown", onPointerDown);
      host.removeEventListener("pointermove", onPointerMove);
      host.removeEventListener("pointerup", onPointerUp);
      host.removeEventListener("pointercancel", onPointerUp);
      host.removeEventListener("pointerleave", onPointerLeave);
      pins?.dispose();
      city?.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return (
    <>
      <div
        ref={hostRef}
        className="not-found-scene"
        role="img"
        aria-label="3D-модель Алматы по данным OpenStreetMap: старый город, площадь Республики, Кок-Тюбе, Esentai, трамплины «Сункар», Медеу и горы Заилийского Алатау"
      >
        <p className="not-found-wait" aria-hidden="true">Собираем город…</p>
        <div ref={labelRef} className="not-found-pin" aria-hidden="true" hidden />
        <div className="not-found-curtain" aria-hidden="true"><span ref={curtainRef} /></div>
      </div>
      {/* Hidden until the model is ready, but in its place from the start. */}
      <div className={stops ? "not-found-tour is-ready" : "not-found-tour"} role="group" aria-label="Показать на модели">
        <button type="button" aria-pressed={focus === null} onClick={() => controlsRef.current?.flyTo(null)}>
          Весь город
        </button>
        {STOPS.filter((item) => !stops || stops.includes(item.id)).map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={focus === id}
            onClick={() => controlsRef.current?.flyTo(id)}
            onPointerEnter={() => controlsRef.current?.highlight(id)}
            onPointerLeave={() => controlsRef.current?.highlight(null)}
            onFocus={() => controlsRef.current?.highlight(id)}
            onBlur={() => controlsRef.current?.highlight(null)}
          >
            {label}
          </button>
        ))}
      </div>
    </>
  );
}
