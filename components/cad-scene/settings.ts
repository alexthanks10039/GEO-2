import type { SceneTheme } from "@/components/cad-scene/animator";
import { MOTION_404, type AssemblyOrder, type Bezier, type MotionParams, type ReducedMotion } from "@/components/cad-scene/motion";
import type { LayerLook } from "@/components/cad-scene/scene";

/**
 * The settings of a CAD scene as data: the range of every number, the look by default, and reading both back from JSON
 * or browser storage. Whatever comes in, the result is whole and valid: wrong types keep the current value (or the 404
 * page's), numbers stay in the ranges the preview's sliders allow, a field that is not there is not changed.
 * No Three.js and no DOM here: unit-tested in tests/unit/cad-scene.test.ts.
 */

export type Range = readonly [number, number];

export type CadSceneLook = {
  /** «site» follows the theme switch of the site. */
  theme: "site" | SceneTheme;
  shadows: boolean;
  /** Contour step, m; 0 — none. */
  contours: number;
  /** Lift the layers apart: 0 — in place, 1 — the most. */
  explode: number;
  /** By CAD layer name. */
  layers: Record<string, LayerLook>;
};

export const DEFAULT_LOOK: CadSceneLook = { theme: "site", shadows: true, contours: 0.5, explode: 0, layers: {} };

type MotionGroup = Exclude<keyof MotionParams, "reducedMotion">;
type NumberKeys<T> = { [K in keyof T]: T[K] extends number ? K : never }[keyof T];

/** The range of every number of the motion. */
export const MOTION_LIMITS: { readonly [G in MotionGroup]: { readonly [K in NumberKeys<MotionParams[G]>]: Range } } = {
  intro: { hold: [0, 6000], slide: [100, 5000], fade: [0, 3000] },
  assembly: { delay: [-3000, 3000], duration: [200, 15000], window: [0.02, 1], rise: [0, 0.5] },
  turn: { overview: [10, 600], close: [10, 600], resumeAfterDrag: [0, 10000], dragDegrees: [45, 720] },
  flight: { duration: [200, 6000], hop: [0, 1.5] },
  camera: { fov: [15, 75], elevation: [5, 85], stopElevation: [5, 85], fill: [0.4, 1], closeFit: [0.6, 4] },
  pins: { size: [0.005, 0.08], lift: [0, 0.3], fadeFrom: [0, 1], fadeTo: [0, 1.5], pickRadius: [6, 60] },
  frame: { fps: [10, 60] },
};
/** A curve's x is time and stays in 0–1; its y may overshoot. */
export const CURVE_LIMITS: { readonly x: Range; readonly y: Range } = { x: [0, 1], y: [-1, 2] };
export const LOOK_LIMITS: { readonly contours: Range; readonly explode: Range } = { contours: [0, 5], explode: [0, 1] };

const ASSEMBLY_ORDERS: readonly AssemblyOrder[] = ["layers", "height", "centre", "scatter"];
const REDUCED_MOTION: readonly ReducedMotion[] = ["system", "reduce", "no-preference"];
const THEMES: ReadonlyArray<CadSceneLook["theme"]> = ["site", "light", "dark"];
const COLOUR = /^#[0-9a-f]{6}$/i;
const TITLE_LENGTH = 120;

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {});
const keep = (value: number, [min, max]: Range) => Math.min(max, Math.max(min, value));

function numberAt(source: Fields, key: string, fallback: number, range: Range): number {
  const own = source[key];
  return typeof own === "number" && Number.isFinite(own) ? keep(own, range) : fallback;
}
function flagAt(source: Fields, key: string, fallback: boolean): boolean {
  const own = source[key];
  return typeof own === "boolean" ? own : fallback;
}
function textAt(source: Fields, key: string, fallback: string): string {
  const own = source[key];
  return typeof own === "string" ? own.slice(0, TITLE_LENGTH) : fallback;
}
const oneOf = <T extends string>(value: unknown, options: readonly T[], fallback: T): T => options.find((option) => option === value) ?? fallback;

function curveAt(source: Fields, key: string, fallback: Bezier): Bezier {
  const own: unknown = source[key];
  if (!Array.isArray(own) || own.length !== 4) return fallback;
  const parts: unknown[] = own;
  if (!parts.every((part) => typeof part === "number" && Number.isFinite(part))) return fallback;
  const [x1, y1, x2, y2] = parts.map(Number);
  return [keep(x1, CURVE_LIMITS.x), keep(y1, CURVE_LIMITS.y), keep(x2, CURVE_LIMITS.x), keep(y2, CURVE_LIMITS.y)];
}

/** The motion from JSON or storage, over `base`. */
export function readMotion(value: unknown, base: MotionParams = MOTION_404): MotionParams {
  const all = fieldsOf(value);
  const limits = MOTION_LIMITS;
  const intro = fieldsOf(all.intro);
  const assembly = fieldsOf(all.assembly);
  const turn = fieldsOf(all.turn);
  const flight = fieldsOf(all.flight);
  const camera = fieldsOf(all.camera);
  const pins = fieldsOf(all.pins);
  const frame = fieldsOf(all.frame);
  return {
    intro: {
      enabled: flagAt(intro, "enabled", base.intro.enabled),
      title: textAt(intro, "title", base.intro.title),
      hold: numberAt(intro, "hold", base.intro.hold, limits.intro.hold),
      slide: numberAt(intro, "slide", base.intro.slide, limits.intro.slide),
      ease: curveAt(intro, "ease", base.intro.ease),
      fade: numberAt(intro, "fade", base.intro.fade, limits.intro.fade),
    },
    assembly: {
      enabled: flagAt(assembly, "enabled", base.assembly.enabled),
      delay: numberAt(assembly, "delay", base.assembly.delay, limits.assembly.delay),
      duration: numberAt(assembly, "duration", base.assembly.duration, limits.assembly.duration),
      window: numberAt(assembly, "window", base.assembly.window, limits.assembly.window),
      order: oneOf(assembly.order, ASSEMBLY_ORDERS, base.assembly.order),
      rise: numberAt(assembly, "rise", base.assembly.rise, limits.assembly.rise),
      ease: curveAt(assembly, "ease", base.assembly.ease),
    },
    turn: {
      auto: flagAt(turn, "auto", base.turn.auto),
      overview: numberAt(turn, "overview", base.turn.overview, limits.turn.overview),
      close: numberAt(turn, "close", base.turn.close, limits.turn.close),
      resumeAfterDrag: numberAt(turn, "resumeAfterDrag", base.turn.resumeAfterDrag, limits.turn.resumeAfterDrag),
      dragDegrees: numberAt(turn, "dragDegrees", base.turn.dragDegrees, limits.turn.dragDegrees),
      wheelZoom: flagAt(turn, "wheelZoom", base.turn.wheelZoom),
      tilt: flagAt(turn, "tilt", base.turn.tilt),
    },
    flight: {
      duration: numberAt(flight, "duration", base.flight.duration, limits.flight.duration),
      hop: numberAt(flight, "hop", base.flight.hop, limits.flight.hop),
    },
    camera: {
      fov: numberAt(camera, "fov", base.camera.fov, limits.camera.fov),
      elevation: numberAt(camera, "elevation", base.camera.elevation, limits.camera.elevation),
      stopElevation: numberAt(camera, "stopElevation", base.camera.stopElevation, limits.camera.stopElevation),
      fill: numberAt(camera, "fill", base.camera.fill, limits.camera.fill),
      closeFit: numberAt(camera, "closeFit", base.camera.closeFit, limits.camera.closeFit),
    },
    pins: {
      show: flagAt(pins, "show", base.pins.show),
      size: numberAt(pins, "size", base.pins.size, limits.pins.size),
      lift: numberAt(pins, "lift", base.pins.lift, limits.pins.lift),
      fadeFrom: numberAt(pins, "fadeFrom", base.pins.fadeFrom, limits.pins.fadeFrom),
      fadeTo: numberAt(pins, "fadeTo", base.pins.fadeTo, limits.pins.fadeTo),
      pickRadius: numberAt(pins, "pickRadius", base.pins.pickRadius, limits.pins.pickRadius),
      hoverParts: flagAt(pins, "hoverParts", base.pins.hoverParts),
    },
    frame: { fps: numberAt(frame, "fps", base.frame.fps, limits.frame.fps) },
    reducedMotion: oneOf(all.reducedMotion, REDUCED_MOTION, base.reducedMotion),
  };
}

/** The look from JSON or storage, over `base`; a layer is taken only with both colours as #rrggbb. */
export function readLook(value: unknown, base: CadSceneLook = DEFAULT_LOOK): CadSceneLook {
  const source = fieldsOf(value);
  const layers = Object.fromEntries(
    Object.entries(fieldsOf(source.layers)).flatMap(([name, entry]) => {
      const layer = fieldsOf(entry);
      const { light, dark } = layer;
      if (typeof light !== "string" || typeof dark !== "string" || !COLOUR.test(light) || !COLOUR.test(dark)) return [];
      const look: LayerLook = { light, dark, visible: flagAt(layer, "visible", base.layers[name]?.visible ?? true) };
      return [[name, look] as const];
    }),
  );
  return {
    theme: oneOf(source.theme, THEMES, base.theme),
    shadows: flagAt(source, "shadows", base.shadows),
    contours: numberAt(source, "contours", base.contours, LOOK_LIMITS.contours),
    explode: numberAt(source, "explode", base.explode, LOOK_LIMITS.explode),
    layers: { ...base.layers, ...layers },
  };
}

/** `{ motion, look }` — as «Скопировать» gives it — over the current settings; null when neither is there. */
export function readSettings(value: unknown, base: { motion: MotionParams; look: CadSceneLook } = { motion: MOTION_404, look: DEFAULT_LOOK }) {
  if (!isFields(value) || (value.motion === undefined && value.look === undefined)) return null;
  return { motion: readMotion(value.motion, base.motion), look: readLook(value.look, base.look) };
}

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * What an editor changed in saved settings: the fields that differ from the defaults they were saved over, as a patch
 * for `readSettings`. Used to carry an editor's own choices over when the defaults change (storage key v1 → v2).
 * `skip` — fields whose meaning changed, as "group.field".
 */
export function settingsChanges(saved: { motion: MotionParams; look: CadSceneLook }, defaults: { motion: MotionParams; look: CadSceneLook }, skip: readonly string[] = []) {
  const changes = (now: unknown, before: unknown, path: string): Fields => {
    const patch: Fields = {};
    const old = fieldsOf(before);
    for (const [key, value] of Object.entries(fieldsOf(now))) {
      const at = path ? `${path}.${key}` : key;
      if (skip.includes(at) || sameValue(value, old[key])) continue;
      // Groups field by field (motion.intro.hold), anything else — layers, a curve — whole.
      const nested = isFields(value) && path.split(".").length < 2 && key !== "layers" ? changes(value, old[key], at) : null;
      if (nested && !Object.keys(nested).length) continue;
      patch[key] = nested ?? value;
    }
    return patch;
  };
  return { motion: changes(saved.motion, defaults.motion, ""), look: changes(saved.look, defaults.look, "") };
}
