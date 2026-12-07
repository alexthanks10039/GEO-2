import type { CadLayerKind } from "@/lib/cad-model/format";

/**
 * The motion of the 404 page's 3D city — components/almaty-city-scene.tsx and app/not-found.css — as data and pure
 * maths, so another 3D scene moves the same way: a curtain with a title that holds and slides away, the model
 * assembling, a slow turn, flights between places with a hop, turning by hand, pins that fade in the close-ups.
 *
 * `MOTION_404` holds the 404 page's own numbers; every one of them can be changed (the preview page does). No Three.js
 * and no DOM here: unit-tested in tests/unit/cad-scene.test.ts.
 */

export type Bezier = readonly [number, number, number, number];
export type ReducedMotion = "system" | "reduce" | "no-preference";
/** Which parts come first: by layer (ground → buildings → frame → equipment → pipes), from the bottom, from the middle, scattered. */
export type AssemblyOrder = "layers" | "height" | "centre" | "scatter";

export type MotionParams = {
  /** The curtain over the scene (app/not-found.css): `hold` ms in place, then `slide` ms down with `ease`. */
  intro: { enabled: boolean; title: string; hold: number; slide: number; ease: Bezier; fade: number };
  /**
   * The model assembling under the curtain: starts `delay` ms after the hold, lasts `duration` ms; each part takes
   * `window` of its stage (assemblyPlan); beams and equipment come down from `rise` × the model's radius above.
   */
  assembly: { enabled: boolean; delay: number; duration: number; window: number; order: AssemblyOrder; rise: number; ease: Bezier };
  /** A full turn of the whole model and around a place, s; turning by hand. */
  turn: { auto: boolean; overview: number; close: number; resumeAfterDrag: number; dragDegrees: number; wheelZoom: boolean; tilt: boolean };
  /** Flights between places: duration, ms, and how high the camera hops between far-apart places. */
  flight: { duration: number; hop: number };
  /** Field of view, degrees; camera height over the horizon in the overview and at a place, degrees; share of the frame the model takes; air around a place. */
  camera: { fov: number; elevation: number; stopElevation: number; fill: number; closeFit: number };
  /** Pins over the places: ball size and lift as a share of the model's radius; they fade in between `fadeFrom` and `fadeTo` of the overview distance. */
  pins: { show: boolean; size: number; lift: number; fadeFrom: number; fadeTo: number; pickRadius: number; hoverParts: boolean };
  /** At most this many frames a second (the 404 page: 30). */
  frame: { fps: number };
  reducedMotion: ReducedMotion;
};

/** The 404 page, number by number. */
export const MOTION_404: MotionParams = {
  intro: { enabled: true, title: "", hold: 2000, slide: 1300, ease: [0.62, 0, 0.18, 1], fade: 900 },
  assembly: { enabled: true, delay: 300, duration: 2600, window: 0.35, order: "layers", rise: 0.08, ease: [0.2, 0.8, 0.2, 1] },
  turn: { auto: true, overview: 90, close: 150, resumeAfterDrag: 2500, dragDegrees: 216, wheelZoom: false, tilt: false },
  flight: { duration: 1900, hop: 0.45 },
  camera: { fov: 30, elevation: 34, stopElevation: 26, fill: 0.97, closeFit: 1.35 },
  pins: { show: true, size: 0.028, lift: 0.063, fadeFrom: 0.5, fadeTo: 0.85, pickRadius: 18, hoverParts: true },
  frame: { fps: 30 },
  reducedMotion: "system",
};

/**
 * The 404 page's motion for a CAD model: the 404 page's timings — the curtain holds 2 s from the moment the page opens
 * (it covers the loading, as on the 404 page), the assembly takes 2.6 s — with beams lowered into their joints from
 * 2.5 % of the model's radius above (about 2 m over a 170 m site, under 1 m over a 70 m one). `rise` is that height.
 * (A 6.5 s assembly with stages strictly in turn read as a model loading slowly and drawn in pieces — owner, 2026-12-05.)
 */
export const MOTION_CASE: MotionParams = {
  ...MOTION_404,
  assembly: { ...MOTION_404.assembly, rise: 0.025 },
};

export const deg = (value: number) => (value * Math.PI) / 180;
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** A CSS `cubic-bezier()` as a function of time (0–1): the same curve the 404 page gives its CSS animations. */
export function bezierEase([x1, y1, x2, y2]: Bezier): (t: number) => number {
  const at = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  const slope = (a: number, b: number, t: number) => 3 * a * (1 - t) ** 2 + 6 * (b - a) * t * (1 - t) + 3 * (1 - b) * t * t;
  return (time: number) => {
    const x = clamp01(time);
    if (x === 0 || x === 1) return x;
    // Newton for the curve parameter at this time, bisection when the slope is flat.
    let t = x;
    for (let k = 0; k < 8; k += 1) {
      const d = slope(x1, x2, t);
      if (Math.abs(d) < 1e-6) break;
      const next = t - (at(x1, x2, t) - x) / d;
      if (next < 0 || next > 1) break;
      t = next;
    }
    if (Math.abs(at(x1, x2, t) - x) > 1e-5) {
      let low = 0;
      let high = 1;
      for (let k = 0; k < 40; k += 1) {
        t = (low + high) / 2;
        if (at(x1, x2, t) < x) low = t;
        else high = t;
      }
    }
    return at(y1, y2, t);
  };
}

/** The flights' easing on the 404 page. */
export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** A camera view: the point looked at, the distance to it and the height over the horizon (radians). */
export type View = { x: number; y: number; z: number; distance: number; elevation: number };

/** How high to hop on the way: far-apart places (up to the model's radius) — fully. */
export const hopOf = (from: View, to: View, radius: number) => Math.min(1, Math.hypot(to.x - from.x, to.z - from.z) / Math.max(radius, 1e-9));

/** The view on the way (eased time `e`): the distance changes in log space and rises a little between far places. */
export function mixViews(from: View, to: View, e: number, hop: number, rise: number): View {
  const mix = (a: number, b: number) => a + (b - a) * e;
  return {
    x: mix(from.x, to.x),
    y: mix(from.y, to.y),
    z: mix(from.z, to.z),
    distance: Math.exp(mix(Math.log(from.distance), Math.log(to.distance))) * (1 + hop * rise * Math.sin(Math.PI * e)),
    elevation: mix(from.elevation, to.elevation),
  };
}

/** The shortest signed turn from one azimuth to another, radians. */
export const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Where the camera sways instead of going round: the azimuth at a phase of the swing. */
export const swing = (arc: { middle: number; half: number }, phase: number) => arc.middle - arc.half * Math.sin(phase);

/** Turning by hand: a drag of `dx` pixels over a `width`-pixel scene, radians. */
export const dragTurn = (dx: number, width: number, degreesPerWidth: number) => (dx / Math.max(width, 1)) * deg(degreesPerWidth);

export const smoothstep = (x: number, from: number, to: number) => {
  const t = clamp01((x - from) / Math.max(to - from, 1e-9));
  return t * t * (3 - 2 * t);
};

/** Pins show over the whole model and fade on the way to a place. `share` — current distance / overview distance. */
export const pinOpacity = (share: number, pins: MotionParams["pins"]) => (pins.show ? smoothstep(share, pins.fadeFrom, pins.fadeTo) : 0);

/** Where the intro is at `elapsed` ms: the curtain (0 — in place, 1 — gone) and the assembly (0–1, linear time). */
export function introAt(elapsed: number, params: MotionParams, reduced: boolean): { curtain: number; build: number; done: boolean } {
  if (reduced) return { curtain: 1, build: 1, done: true };
  const { intro, assembly } = params;
  const hold = intro.enabled ? intro.hold : 0;
  const curtain = intro.enabled ? bezierEase(intro.ease)((elapsed - hold) / Math.max(intro.slide, 1)) : 1;
  const build = assembly.enabled ? clamp01((elapsed - hold - assembly.delay) / Math.max(assembly.duration, 1)) : 1;
  const end = hold + Math.max(intro.enabled ? intro.slide : 0, assembly.enabled ? assembly.delay + assembly.duration : 0);
  return { curtain: elapsed < hold ? 0 : curtain, build, done: elapsed >= end };
}

/** The part's own progress (0–1) when the whole assembly is at `build`: it moves from `start` for `span` of the time line. */
export const partProgress = (build: number, start: number, span: number) => clamp01((build - start) / Math.max(span, 1e-6));

/** What a part is in the assembly, from its layer kind and its box. */
export type PartRole = "foundation" | "column" | "beam" | "brace" | "wall" | "pipe" | "equipment" | "other";

/**
 * The order of a real site: footings, columns, beams, bracing, walls, pipes, then the fittings and equipment on them.
 */
export const BUILD_STAGES: readonly PartRole[] = ["foundation", "column", "beam", "brace", "wall", "pipe", "equipment", "other"];

export type PartInfo = { kind: CadLayerKind; min: readonly number[]; max: readonly number[] };

/** Steel by its box: upright — a column, lying — a beam, in between (diagonals, X-bracing, gussets) — a brace. */
export function partRole({ kind, min, max }: PartInfo): PartRole {
  switch (kind) {
    case "foundation":
      return "foundation";
    case "building":
    case "walls":
      return "wall";
    case "piping":
      return "pipe";
    case "equipment":
      return "equipment";
    case "steel": {
      const high = max[1] - min[1];
      const wide = Math.max(max[0] - min[0], max[2] - min[2]);
      if (high >= wide * 1.5) return "column";
      if (high <= wide * 0.35) return "beam";
      return "brace";
    }
    default:
      return "other";
  }
}

/** When each part moves on the assembly's time line (0–1): `start` and `span`, and what it is. */
export type AssemblyPlan = { start: Float32Array; span: Float32Array; roles: PartRole[] };

/** Beams and braces go up tier by tier: parts whose feet are within this many metres are one tier. */
const TIER = 1;

/** What a part shows of the model: the surface of its box (a 5 cm floor for flat or thin parts). */
const visibleArea = ({ min, max }: PartInfo) => {
  const [x, y, z] = [0, 1, 2].map((axis) => Math.max(max[axis] - min[axis], 0.05));
  return x * y + y * z + x * z;
};

/**
 * The assembly. The order is a real site's (`BUILD_STAGES`), and inside a stage `mode`: «layers» — the way a crew
 * works, along the longer side of the model (beams and braces tier by tier from the bottom); «height» — from the
 * bottom up; «centre» — from the middle out; «scatter» — a repeatable random order.
 *
 * The time goes by what the eye sees, as in the first version of the scene (the A/B of 2026-12-05): every part moves
 * for `window` of the whole assembly, and the parts start one after another by the visible area put up before them,
 * front-loaded (`start = (1 − window) · share²`): most of the model shows early, the last small parts trail. Shared
 * by the number of parts, hundreds of small steel pieces took most of the time and the walls —
 * four fifths of what is seen — came in the last fifth; parts that moved for 60–400 ms read as popping in. A beam
 * still lands after its columns: it starts later and moves as long.
 */
export function assemblyPlan(parts: readonly PartInfo[], mode: AssemblyOrder, window: number): AssemblyPlan {
  const roles = parts.map(partRole);
  const start = new Float32Array(parts.length);
  const span = new Float32Array(parts.length);
  const share = Math.min(1, Math.max(0.02, window));
  const lo = [Infinity, Infinity];
  const hi = [-Infinity, -Infinity];
  for (const part of parts) {
    lo[0] = Math.min(lo[0], part.min[0]);
    hi[0] = Math.max(hi[0], part.max[0]);
    lo[1] = Math.min(lo[1], part.min[2]);
    hi[1] = Math.max(hi[1], part.max[2]);
  }
  const along = hi[0] - lo[0] >= hi[1] - lo[1] ? 0 : 2;
  const stages = BUILD_STAGES.map((stage) => parts.map((_, index) => index).filter((index) => roles[index] === stage)).filter((list) => list.length);
  const sequence: number[] = [];
  for (const list of stages) {
    const keys = new Map(
      list.map((index) => {
        const part = parts[index];
        const cx = (part.min[0] + part.max[0]) / 2;
        const cz = (part.min[2] + part.max[2]) / 2;
        const bottom = part.min[1];
        const sweep = (part.min[along] + part.max[along]) / 2;
        const tier = roles[index] === "beam" || roles[index] === "brace" ? Math.floor(bottom / TIER) : 0;
        // A repeatable scatter: the same «random» order on every visit.
        const hash = ((Math.imul(index + 1, 0x9e3779b1) >>> 0) % 100003) / 100003;
        const key =
          mode === "height" ? [bottom, sweep] : mode === "centre" ? [Math.hypot(cx, cz), bottom] : mode === "scatter" ? [hash] : [tier, sweep, Math.hypot(cx, cz)];
        return [index, key] as const;
      }),
    );
    sequence.push(
      ...[...list].sort((a, b) => {
        const ka = keys.get(a) ?? [];
        const kb = keys.get(b) ?? [];
        for (let k = 0; k < ka.length; k += 1) if (ka[k] !== kb[k]) return ka[k] - kb[k];
        return a - b;
      }),
    );
  }
  // Starts by the visible area put up before, squared: the last part starts at 1 − window and ends with the assembly.
  const areas = sequence.map((index) => visibleArea(parts[index]));
  const before = areas.reduce((sum, value) => sum + value, 0) - (areas[areas.length - 1] ?? 0);
  let done = 0;
  sequence.forEach((index, place) => {
    start[index] = before > 0 ? (done / before) ** 2 * (1 - share) : 0;
    span[index] = share;
    done += areas[place];
  });
  return { start, span, roles };
}

/** Whether a frame is due at `now` under the frame cap (the 404 page draws at most every 33 ms). */
export const frameDue = (now: number, last: number, fps: number) => fps >= 60 || now - last >= 1000 / Math.max(1, fps) - 1;

/** The distance at which a place of this radius fills the frame, within the allowed range. */
export const placeDistance = (radius: number, halfFov: number, closeFit: number, range: readonly [number, number]) =>
  Math.min(range[1], Math.max(range[0], (radius * closeFit) / Math.sin(halfFov)));
