import * as THREE from "three";
import { wholeView, type Silhouette } from "@/components/almaty-city/camera";
import { warmUp } from "@/components/almaty-city/warm-up";
import {
  deg,
  dragTurn,
  easeInOutCubic,
  frameDue,
  hopOf,
  introAt,
  mixViews,
  pinOpacity,
  placeDistance,
  smoothstep,
  swing,
  turnTo,
  type AssemblyOrder,
  type Bezier,
  type MotionParams,
  type View,
} from "@/components/cad-scene/motion";

/**
 * The scene animator: the 404 page's way of moving (components/almaty-city-scene.tsx) taken out of React and out of
 * the city, for any 3D scene that implements `ScenePort` (a CAD model: components/cad-scene/scene.ts).
 *
 * What it carries over, with the numbers in `MotionParams` (motion.ts, the 404 page's own by default):
 * - the intro: a curtain with a title holds over the scene, then slides down (app/not-found.css), while the model
 *   assembles under it; the canvas fades in;
 * - the camera circles the whole model, slowly; a place is circled slower, or swayed around where there are slopes;
 * - flights to a place: eased in and out, the distance changes in log space, the camera hops between far places,
 *   turns to the side the place is seen from, and the shadows follow it halfway;
 * - turning by hand (horizontal drag; vertical swipes scroll the page), the turn resumes after a pause;
 * - pins over the places fade in the close-ups; hovering shows a name, a click flies there; parts under the pointer
 *   are lit and named too, and a click flies to the part;
 * - at most `frame.fps` frames a second; nothing runs off screen or in a hidden tab; «reduce motion» — no intro, no
 *   turning, the view jumps.
 * Creates its own renderer and camera in `host`, and disposes everything in `dispose`.
 */

export type SceneTheme = "light" | "dark";
type Point = { x: number; y: number; z: number };

/** A place the camera can fly to. `from` — the compass side it is seen from (0 — south, 90 — east); `sway` — swing ± degrees instead of circling. */
export type ScenePlace = { id: string; label: string; centre: Point; radius: number; summit: Point; from: number; sway?: number; elevation?: number };
export type SceneHit = { id: string; label: string; place: ScenePlace };

/** What a scene gives the animator. Units are the scene's own (the CAD scene: metres). */
export type ScenePort = {
  group: THREE.Object3D;
  /** Radius of the model around the vertical axis. */
  radius: number;
  /** The model's outline from any side: fits the whole of it into the frame. */
  silhouette: Silhouette;
  places: ScenePlace[];
  /** Height of the ground (the camera keeps above it; pins behind it are hidden). */
  groundAt: (x: number, z: number) => number;
  /** The assembly at `build` (0–1): every part takes `window` of it with `ease`, rising from `rise` × radius below. */
  setBuild: (build: number, window: number, ease: Bezier, rise: number) => void;
  setOrder?: (order: AssemblyOrder) => void;
  pick?: (raycaster: THREE.Raycaster) => SceneHit | null;
  highlight?: (id: string | null) => void;
  pins: {
    group: THREE.Object3D;
    update: (opacity: number, active: string | null) => void;
    ballOf: (id: string) => THREE.Vector3 | null;
    ids: string[];
    setStyle?: (size: number, lift: number) => void;
  };
  focusShadows?: (place: (Point & { reach: number }) | null) => void;
  /** True once after anything that casts a shadow has moved: the shadows are drawn on request only. */
  takeShadowChange?: () => boolean;
  setTheme: (theme: SceneTheme) => void;
  dispose: () => void;
};

export type AnimatorEvents = {
  /** The first frame is on screen. */
  onReady?: () => void;
  /** The camera goes to a place (`null` — the whole model). */
  onFocus?: (id: string | null) => void;
  /** A pin or a part under the pointer (or the button in focus). */
  onHover?: (hit: { id: string; label: string } | null) => void;
  /** The intro, about ten times a second: the curtain (0–1), the assembly (0–1), whether it is over. */
  onIntro?: (state: { curtain: number; build: number; done: boolean }) => void;
};

export type SceneAnimator = {
  setParams: (params: MotionParams) => void;
  flyTo: (id: string | null) => void;
  /** The name of a place over its pin (a button in focus, as on the 404 page). */
  highlight: (id: string | null) => void;
  /** The intro and the assembly from the start. */
  replay: () => void;
  /** Hold the assembly at `build` (0–1); `null` — let it finish. */
  scrub: (build: number | null) => void;
  /** The model's outline has changed (layers hidden or floated apart): fit the whole of it again. */
  refit: () => void;
  setTheme: (theme: SceneTheme) => void;
  dispose: () => void;
};

const CURTAIN_CLASS = "cad-scene-curtain";

/**
 * `since` — when the page put the curtain up (performance.now()), before the model was loaded: the curtain's hold counts
 * from it, as on the 404 page, where the curtain covers the loading. Without it the hold starts with the scene.
 */
export function createSceneAnimator(
  host: HTMLElement,
  port: ScenePort,
  initial: MotionParams,
  theme: SceneTheme,
  events: AnimatorEvents = {},
  since?: number,
): SceneAnimator {
  let params = initial;
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  const isReduced = () => params.reducedMotion === "reduce" || (params.reducedMotion === "system" && media.matches);
  let reduced = isReduced();

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Shadows are drawn on request: when something that casts them has moved.
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.domElement.setAttribute("aria-hidden", "true");
  host.classList.add("cad-scene");
  host.prepend(renderer.domElement);
  host.style.touchAction = params.turn.tilt ? "none" : "pan-y";

  const label = document.createElement("div");
  label.className = "cad-scene-label";
  label.setAttribute("aria-hidden", "true");
  label.hidden = true;
  host.append(label);
  const curtain = document.createElement("div");
  curtain.className = CURTAIN_CLASS;
  curtain.setAttribute("aria-hidden", "true");
  const curtainLayer = document.createElement("div");
  const curtainTitle = document.createElement("strong");
  curtainLayer.append(curtainTitle);
  curtain.append(curtainLayer);
  host.append(curtain);

  const scene = new THREE.Scene();
  scene.add(port.group);
  const camera = new THREE.PerspectiveCamera(params.camera.fov, 1, port.radius * 0.005, port.radius * 40);
  const raycaster = new THREE.Raycaster();

  // ---------- camera: a view (target, distance, elevation) and the turning azimuth ----------
  // π looks from the north, as on the 404 page.
  let azimuth = Math.PI;
  let focus: ScenePlace | null = null;
  let pinned: string | null = null;
  let hover: SceneHit | null = null;
  let flight: { from: View; to: View; start: number; hop: number; turn: { from: number; by: number } | null; isLit: boolean } | null = null;
  let dragging: { x: number; y: number; startX: number; startY: number; id: number; moved: boolean } | null = null;
  let resumeAt = 0;
  let arc: { middle: number; half: number; phase: number } | null = null;

  const halfFov = () => {
    const vertical = THREE.MathUtils.degToRad(camera.fov / 2);
    return { vertical, horizontal: Math.atan(Math.tan(vertical) * camera.aspect) };
  };
  let whole: { key: string; view: View } | null = null;
  const overview = (): View => {
    const key = `${camera.aspect}|${params.camera.elevation}|${params.camera.fill}`;
    if (whole?.key !== key) {
      const { vertical, horizontal } = halfFov();
      const view = wholeView(port.silhouette, deg(params.camera.elevation), { vertical: Math.tan(vertical), horizontal: Math.tan(horizontal) });
      // wholeView fills 97 % of the frame; another share scales the distance.
      whole = { key, view: { ...view, distance: view.distance * (0.97 / Math.max(0.3, params.camera.fill)) } };
    }
    return whole.view;
  };
  const closeUp = (place: ScenePlace): View => {
    const { vertical, horizontal } = halfFov();
    const distance = placeDistance(place.radius, Math.min(vertical, horizontal), params.camera.closeFit, [Math.max(place.radius * 1.1, port.radius * 0.06), overview().distance * 0.9]);
    return { x: place.centre.x, y: place.centre.y, z: place.centre.z, distance, elevation: deg(place.elevation ?? params.camera.stopElevation) };
  };
  let current: View = overview();

  const aimShadows = () => {
    const view = focus ? closeUp(focus) : null;
    port.focusShadows?.(view ? { x: view.x, y: view.y, z: view.z, reach: Math.max(port.radius * 0.3, view.distance * 0.6) } : null);
  };

  const placeCamera = () => {
    const horizontal = Math.cos(current.elevation) * current.distance;
    const x = current.x + Math.sin(azimuth) * horizontal;
    const z = current.z + Math.cos(azimuth) * horizontal;
    let y = current.y + Math.sin(current.elevation) * current.distance;
    // Close to the model the camera stays above the ground.
    if (Math.hypot(x, z) < port.radius * 1.2) y = Math.max(y, port.groundAt(x, z) + port.radius * 0.012);
    camera.position.set(x, y, z);
    camera.lookAt(current.x, current.y, current.z);
    // The depth range follows the camera: near at 3 % of the distance, far just past the model. A fixed range of
    // 0.005–40 radii left about 1 cm of depth precision in the overview, and faces 1–2 cm apart (a steel flange on a
    // wall, two touching members) flickered as the camera turned; this way it stays under a millimetre or so.
    const near = Math.max(port.radius * 0.002, current.distance * 0.03);
    const far = Math.hypot(x, y, z) + port.radius * 2.5;
    if (Math.abs(near - camera.near) > camera.near * 0.02 || Math.abs(far - camera.far) > camera.far * 0.02) {
      camera.near = near;
      camera.far = far;
      camera.updateProjectionMatrix();
    }
  };

  // ---------- pins and parts on the screen ----------
  const screen = new THREE.Vector3();
  const between = new THREE.Vector3();
  const onScreenAt = (point: THREE.Vector3): { x: number; y: number } | null => {
    for (let i = 1; i < 30; i += 1) {
      between.lerpVectors(point, camera.position, i / 60);
      if (Math.hypot(between.x, between.z) < port.radius && between.y < port.groundAt(between.x, between.z)) return null;
    }
    screen.copy(point).project(camera);
    if (screen.z > 1) return null;
    return { x: ((screen.x + 1) / 2) * host.clientWidth, y: ((1 - screen.y) / 2) * host.clientHeight };
  };
  const pinOnScreen = (id: string) => {
    const ball = port.pins.ballOf(id);
    return ball && port.pins.group.visible ? onScreenAt(ball) : null;
  };
  const pickPin = (event: PointerEvent): string | null => {
    const box = host.getBoundingClientRect();
    let best: string | null = null;
    let nearest = event.pointerType === "touch" ? params.pins.pickRadius * 1.4 : params.pins.pickRadius;
    for (const id of port.pins.ids) {
      const at = pinOnScreen(id);
      const distance = at ? Math.hypot(at.x - (event.clientX - box.left), at.y - (event.clientY - box.top)) : Infinity;
      if (distance < nearest) {
        nearest = distance;
        best = id;
      }
    }
    return best;
  };
  const ndc = new THREE.Vector2();
  const pickPart = (event: PointerEvent): SceneHit | null => {
    if (!port.pick || !params.pins.hoverParts || build < 1) return null;
    const box = host.getBoundingClientRect();
    ndc.set(((event.clientX - box.left) / box.width) * 2 - 1, -((event.clientY - box.top) / box.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    return port.pick(raycaster);
  };

  // ---------- frames ----------
  let build = 1;
  let scrubbed: number | null = null;
  let introStart = 0;
  let introDone = true;
  let lastIntroEvent = 0;
  let started = false;
  const applyBuild = (value: number) => {
    build = value;
    port.setBuild(value, params.assembly.window, params.assembly.ease, params.assembly.rise);
  };

  const render = () => {
    placeCamera();
    camera.updateMatrixWorld();
    const share = current.distance / overview().distance;
    // Pins come with the finished model: over a half-built one they hung over empty ground.
    port.pins.update(pinOpacity(share, params.pins) * smoothstep(build, 0.85, 1), pinned);
    const anchor = hover ? new THREE.Vector3(hover.place.summit.x, hover.place.summit.y, hover.place.summit.z) : pinned ? port.pins.ballOf(pinned) : null;
    const at = anchor ? onScreenAt(anchor) : null;
    const text = hover?.label ?? port.places.find((place) => place.id === pinned)?.label ?? "";
    label.hidden = !at || !text;
    if (at && text) {
      label.textContent = text;
      label.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px) translate(-50%, calc(-100% - 14px))`;
    }
    if (port.takeShadowChange?.()) renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
  };

  const resize = () => {
    const width = Math.max(host.clientWidth, 1);
    const height = Math.max(host.clientHeight, 1);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    // Keep the framing for the new size.
    const view = focus ? closeUp(focus) : overview();
    if (flight) flight.to = view;
    else current = view;
  };
  const resizeObserver = new ResizeObserver(() => {
    resize();
    render();
  });
  resizeObserver.observe(host);
  resize();

  let raf = 0;
  let last = performance.now();
  let lastDraw = 0;
  let onScreen = true;
  const moving = () => (!reduced && params.turn.auto) || flight !== null || !introDone || dragging !== null;
  const tick = (now: number) => {
    raf = 0;
    if (!started || !onScreen || document.hidden) return;
    if (moving()) {
      raf = requestAnimationFrame(tick);
      // The frame cap (the 404 page's 30 a second) is for the slow turn on its own. Turning by hand, a flight and the
      // assembly go at the screen's rate: at 30 a second a drag lagged behind the pointer and read as stutter.
      const interactive = dragging !== null || flight !== null || !introDone;
      if (!interactive && !frameDue(now, lastDraw, params.frame.fps)) return;
    }
    const delta = Math.min(0.1, (now - last) / 1000);
    last = now;
    lastDraw = now;

    if (!introDone) {
      const state = introAt(now - introStart, params, reduced);
      applyBuild(scrubbed ?? state.build);
      if (state.done && scrubbed === null) introDone = true;
      if (now - lastIntroEvent > 100 || introDone) {
        lastIntroEvent = now;
        events.onIntro?.({ ...state, build });
      }
    }
    if (!reduced && params.turn.auto && !dragging && !flight?.turn && now >= resumeAt) {
      const step = delta * ((Math.PI * 2) / Math.max(1, focus ? params.turn.close : params.turn.overview));
      if (arc) {
        arc.phase += step / arc.half;
        azimuth = swing(arc, arc.phase);
      } else azimuth -= step;
    }
    if (flight) {
      const t = Math.min(1, (now - flight.start) / Math.max(1, params.flight.duration));
      const e = easeInOutCubic(t);
      current = mixViews(flight.from, flight.to, e, flight.hop, params.flight.hop);
      if (flight.turn) azimuth = flight.turn.from + flight.turn.by * e;
      // At full speed the change of the shadows is not seen.
      if (!flight.isLit && e > 0.5) {
        flight.isLit = true;
        aimShadows();
      }
      if (t >= 1) {
        current = flight.to;
        flight = null;
      }
    }
    render();
  };
  const wake = () => {
    if (raf || !started || !onScreen || document.hidden) return;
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
  const onMotionPreference = () => {
    reduced = isReduced();
    wake();
  };
  media.addEventListener("change", onMotionPreference);

  // ---------- the intro: the curtain and the assembly ----------
  let intro: Animation[] = [];
  const beginIntro = (from = performance.now()) => {
    intro.forEach((animation) => animation.cancel());
    intro = [];
    introStart = from;
    introDone = false;
    scrubbed = null;
    applyBuild(reduced || !params.assembly.enabled ? 1 : 0);
    const title = params.intro.title.trim();
    const showCurtain = params.intro.enabled && !reduced;
    curtain.hidden = !showCurtain;
    curtainTitle.textContent = title;
    if (showCurtain) {
      const [x1, y1, x2, y2] = params.intro.ease;
      intro.push(curtainLayer.animate([{ transform: "none" }, { transform: "translateY(100%)" }], {
        // On the same clock as introAt: part of the hold may have passed while the model loaded (negative is fine).
        delay: params.intro.hold - (performance.now() - from),
        duration: params.intro.slide,
        easing: `cubic-bezier(${x1}, ${y1}, ${x2}, ${y2})`,
        fill: "both",
      }));
      intro[0].onfinish = () => {
        curtain.hidden = true;
      };
    }
    if (!reduced && params.intro.fade > 0) {
      intro.push(renderer.domElement.animate([{ opacity: 0, transform: "scale(.97)" }, { opacity: 1, transform: "none" }], {
        duration: params.intro.fade,
        easing: "cubic-bezier(.2, .8, .2, 1)",
        fill: "backwards",
      }));
    }
    wake();
  };

  // ---------- flights ----------
  const flyToPlace = (place: ScenePlace | null) => {
    const view = place ? closeUp(place) : overview();
    focus = place;
    pinned = null;
    const by = place ? turnTo(azimuth, deg(place.from)) : 0;
    arc = place?.sway ? { middle: azimuth + by, half: deg(place.sway), phase: 0 } : null;
    if (reduced) {
      current = view;
      azimuth += by;
      flight = null;
      aimShadows();
    } else {
      flight = { from: { ...current }, to: view, start: performance.now(), hop: hopOf(current, view, port.radius), turn: place ? { from: azimuth, by } : null, isLit: false };
      resumeAt = 0;
    }
    events.onFocus?.(place?.id ?? null);
    wake();
  };
  /** What is under the pointer: a pin (named over its ball) or a part (lit and named over its top), or nothing. */
  let hovered: string | null = null;
  const setHover = (pin: string | null, part: SceneHit | null) => {
    pinned = pin;
    if (part?.id !== hover?.id) {
      hover = part;
      port.highlight?.(part?.id ?? null);
    }
    host.classList.toggle("is-over-pin", Boolean(pin || part));
    const id = pin ?? part?.id ?? null;
    if (id !== hovered) {
      hovered = id;
      const name = pin ? port.places.find((place) => place.id === pin)?.label ?? "" : part?.label ?? "";
      events.onHover?.(id ? { id, label: name } : null);
    }
    wake();
  };

  // ---------- by hand: drag turns (and tilts), a click on a pin or a part flies there, the wheel zooms ----------
  const onPointerDown = (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0 || !started) return;
    dragging = { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, id: event.pointerId, moved: false };
    if (flight && !arc) flight.turn = null;
    host.setPointerCapture(event.pointerId);
    host.classList.add("is-dragging");
    wake();
  };
  let pendingHover: PointerEvent | null = null;
  const onPointerMove = (event: PointerEvent) => {
    if (!dragging) {
      if (event.pointerType !== "mouse") return;
      // One look-up per frame at most: a raycast through the model is not free.
      if (!pendingHover) {
        requestAnimationFrame(() => {
          const move = pendingHover;
          pendingHover = null;
          if (!move || dragging) return;
          const pin = pickPin(move);
          setHover(pin, pin ? null : pickPart(move));
        });
      }
      pendingHover = event;
      return;
    }
    if (event.pointerId !== dragging.id) return;
    if (Math.hypot(event.clientX - dragging.startX, event.clientY - dragging.startY) > 5) dragging.moved = true;
    const by = dragTurn(event.clientX - dragging.x, host.clientWidth, params.turn.dragDegrees);
    const tilt = params.turn.tilt ? ((event.clientY - dragging.y) / Math.max(host.clientHeight, 1)) * Math.PI * 0.6 : 0;
    dragging.x = event.clientX;
    dragging.y = event.clientY;
    if (!arc) azimuth -= by;
    else if (!flight) {
      const side = THREE.MathUtils.clamp((arc.middle - azimuth + by) / arc.half, -1, 1);
      azimuth = arc.middle - side * arc.half;
      arc.phase = Math.asin(side);
    }
    if (tilt && !flight) current = { ...current, elevation: THREE.MathUtils.clamp(current.elevation + tilt, deg(6), deg(85)) };
    wake();
  };
  const onPointerUp = (event: PointerEvent) => {
    if (!dragging || event.pointerId !== dragging.id) return;
    const isClick = !dragging.moved && event.type === "pointerup";
    dragging = null;
    resumeAt = performance.now() + params.turn.resumeAfterDrag;
    host.classList.remove("is-dragging");
    if (!isClick) return;
    const pin = pickPin(event);
    const place = pin ? port.places.find((item) => item.id === pin) ?? null : pickPart(event)?.place ?? null;
    if (place) flyToPlace(place);
  };
  const onPointerLeave = () => {
    pendingHover = null;
    if (!dragging) setHover(null, null);
  };
  const onWheel = (event: WheelEvent) => {
    if (!params.turn.wheelZoom || !started || flight) return;
    event.preventDefault();
    current = { ...current, distance: THREE.MathUtils.clamp(current.distance * Math.exp(event.deltaY * 0.0012), port.radius * 0.05, overview().distance * 1.8) };
    resumeAt = performance.now() + params.turn.resumeAfterDrag;
    wake();
  };
  host.addEventListener("pointerdown", onPointerDown);
  host.addEventListener("pointermove", onPointerMove);
  host.addEventListener("pointerup", onPointerUp);
  host.addEventListener("pointercancel", onPointerUp);
  host.addEventListener("pointerleave", onPointerLeave);
  host.addEventListener("wheel", onWheel, { passive: false });

  // ---------- start: shaders compiled aside, then the first frame and the intro ----------
  const controller = new AbortController();
  port.setTheme(theme);
  aimShadows();
  void warmUp(renderer, scene, camera, controller.signal)
    .then(() => {
      if (controller.signal.aborted) return;
      started = true;
      host.classList.add("is-ready");
      beginIntro(since);
      render();
      events.onReady?.();
    })
    .catch(() => undefined);

  return {
    setParams: (next) => {
      const before = params;
      params = next;
      reduced = isReduced();
      host.style.touchAction = next.turn.tilt ? "none" : "pan-y";
      if (before.camera.fov !== next.camera.fov) {
        camera.fov = next.camera.fov;
        camera.updateProjectionMatrix();
      }
      if (before.camera.fov !== next.camera.fov || before.camera.elevation !== next.camera.elevation || before.camera.fill !== next.camera.fill || before.camera.stopElevation !== next.camera.stopElevation || before.camera.closeFit !== next.camera.closeFit) {
        whole = null;
        resize();
      }
      if (before.assembly.order !== next.assembly.order) port.setOrder?.(next.assembly.order);
      if (before.pins.size !== next.pins.size || before.pins.lift !== next.pins.lift) port.pins.setStyle?.(next.pins.size, next.pins.lift);
      if (introDone) applyBuild(scrubbed ?? 1);
      wake();
    },
    flyTo: (id) => flyToPlace(id ? port.places.find((place) => place.id === id) ?? null : null),
    highlight: (id) => {
      if (id === pinned) return;
      pinned = id;
      wake();
    },
    replay: () => {
      if (!started) return;
      beginIntro();
    },
    scrub: (value) => {
      if (!started) return;
      intro.forEach((animation) => animation.finish());
      if (value === null) {
        scrubbed = null;
        introDone = true;
        applyBuild(1);
      } else {
        scrubbed = Math.min(1, Math.max(0, value));
        introDone = true;
        applyBuild(scrubbed);
      }
      wake();
    },
    refit: () => {
      whole = null;
      resize();
      wake();
    },
    setTheme: (next) => {
      port.setTheme(next);
      wake();
    },
    dispose: () => {
      controller.abort();
      stop();
      intro.forEach((animation) => animation.cancel());
      visibility.disconnect();
      resizeObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      media.removeEventListener("change", onMotionPreference);
      host.removeEventListener("pointerdown", onPointerDown);
      host.removeEventListener("pointermove", onPointerMove);
      host.removeEventListener("pointerup", onPointerUp);
      host.removeEventListener("pointercancel", onPointerUp);
      host.removeEventListener("pointerleave", onPointerLeave);
      host.removeEventListener("wheel", onWheel);
      host.classList.remove("cad-scene", "is-ready", "is-over-pin", "is-dragging");
      label.remove();
      curtain.remove();
      port.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
