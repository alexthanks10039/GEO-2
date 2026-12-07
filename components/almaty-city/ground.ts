import * as THREE from "three";
import { AREA_KIND, BOX_STRIDE, LINE_KIND, LINE_WIDTH, boxCorners, dequantize, type CityModel, type Shapes } from "@/lib/almaty-model/format";
import type { Palette } from "./palettes";

/**
 * The ground of the maquette as one painted texture: height tint, parks and water, contour lines in the mountains,
 * streets at their real width and a soft shade around buildings. Repainted when the theme changes.
 *
 * Canvas paths slow down sharply with the number of shapes in one path (26 000 rectangles took seconds), so big sets
 * are painted in batches. The pixels are never read back: that would wait for the graphics card (see docs/3d/almaty-model.md).
 */

/** Heights of the relief are raised a little: at the size of a page the slopes read better. */
export const TERRAIN_EXAGGERATION = 1.25;

const AREA_ORDER = [AREA_KIND.forest, AREA_KIND.scrub, AREA_KIND.park, AREA_KIND.cemetery, AREA_KIND.pitch, AREA_KIND.plaza, AREA_KIND.glacier, AREA_KIND.water];
/** Cable cars and the dam are not here: they are built in 3D (cableways.ts, dam.ts). */
const LINE_ORDER = [
  LINE_KIND.stream,
  LINE_KIND.river,
  LINE_KIND.street,
  LINE_KIND.tertiary,
  LINE_KIND.secondary,
  LINE_KIND.primary,
  LINE_KIND.major,
  LINE_KIND.tram,
  LINE_KIND.rail,
];
/** Contour lines start above the city: there the streets draw the relief. */
const CONTOUR_FROM = 1050;
const CONTOUR_STEP = 100;
/**
 * The national park covers all the mountains with one colour: over the slopes the height tint comes back, the higher
 * the more — the peaks are white (height above sea level, m → its share).
 */
const MOUNTAIN_TINT: Array<[number, number]> = [[1050, 0], [1500, 0.66], [2300, 0.72], [2800, 1]];
/** Corners in one path. */
const BATCH = 1200;

const hexRgb = (hex: string): [number, number, number] => {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
};

function mountainTint(elevation: number): number {
  const next = MOUNTAIN_TINT.findIndex(([height]) => elevation < height);
  if (next < 1) return next ? 1 : 0;
  const [e0, s0] = MOUNTAIN_TINT[next - 1];
  const [e1, s1] = MOUNTAIN_TINT[next];
  return s0 + ((s1 - s0) * (elevation - e0)) / (e1 - e0);
}

/** Elevation tint in sRGB (written straight into canvas pixels, so no linear-space THREE.Color here). */
function rampRgb(ramp: Array<[number, [number, number, number]]>, elevation: number): [number, number, number] {
  if (elevation <= ramp[0][0]) return ramp[0][1];
  for (let i = 1; i < ramp.length; i += 1) {
    if (elevation <= ramp[i][0]) {
      const [e0, c0] = ramp[i - 1];
      const [e1, c1] = ramp[i];
      const t = (elevation - e0) / (e1 - e0);
      return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t];
    }
  }
  return ramp[ramp.length - 1][1];
}

/** Draws the wanted polygons or lines on a canvas `size` pixels wide, a batch at a time: `draw` fills or strokes them. */
function* drawShapes(context: CanvasRenderingContext2D, shapes: Shapes, size: number, wanted: (index: number) => boolean, isClosed: boolean, draw: () => void): Generator<void, void> {
  const scale = size / 65535;
  let corners = 0;
  context.beginPath();
  for (let i = 0; i < shapes.kind.length; i += 1) {
    if (!wanted(i)) continue;
    const start = shapes.start[i] * 2;
    context.moveTo(shapes.coords[start] * scale, shapes.coords[start + 1] * scale);
    for (let v = 1; v < shapes.count[i]; v += 1) context.lineTo(shapes.coords[start + v * 2] * scale, shapes.coords[start + v * 2 + 1] * scale);
    if (isClosed) context.closePath();
    corners += shapes.count[i];
    if (corners < BATCH) continue;
    draw();
    yield;
    corners = 0;
    context.beginPath();
  }
  if (corners) draw();
  yield;
}

/** Contour lines of the terrain grid (marching squares), in canvas pixels. */
function traceContours(context: CanvasRenderingContext2D, model: CityModel, size: number, wanted: (level: number) => boolean) {
  const { size: n, heights } = model.terrain;
  const base = model.meta.baseElevation;
  const step = size / (n - 1);
  const limit = model.meta.modelRadius / model.meta.extent + 0.02;
  for (let iz = 0; iz + 1 < n; iz += 1) {
    for (let ix = 0; ix + 1 < n; ix += 1) {
      if (Math.hypot((ix / (n - 1)) * 2 - 1, (iz / (n - 1)) * 2 - 1) > limit) continue;
      const a = base + heights[iz * n + ix] / 10;
      const b = base + heights[iz * n + ix + 1] / 10;
      const c = base + heights[(iz + 1) * n + ix + 1] / 10;
      const d = base + heights[(iz + 1) * n + ix] / 10;
      const high = Math.max(a, b, c, d);
      if (high < CONTOUR_FROM) continue;
      const low = Math.min(a, b, c, d);
      for (let level = Math.max(CONTOUR_FROM - (CONTOUR_FROM % CONTOUR_STEP) + CONTOUR_STEP, Math.ceil(low / CONTOUR_STEP) * CONTOUR_STEP); level <= high; level += CONTOUR_STEP) {
        if (!wanted(level)) continue;
        const points: Array<[number, number]> = [];
        const cross = (v0: number, v1: number, x0: number, z0: number, x1: number, z1: number) => {
          if (v0 < level === v1 < level) return;
          const t = (level - v0) / (v1 - v0);
          points.push([(ix + x0 + (x1 - x0) * t) * step, (iz + z0 + (z1 - z0) * t) * step]);
        };
        cross(a, b, 0, 0, 1, 0);
        cross(b, c, 1, 0, 1, 1);
        cross(c, d, 1, 1, 0, 1);
        cross(d, a, 0, 1, 0, 0);
        for (let i = 0; i + 1 < points.length; i += 2) {
          context.moveTo(points[i][0], points[i][1]);
          context.lineTo(points[i + 1][0], points[i + 1][1]);
        }
      }
    }
  }
}

/** Everything built, as opacity: full under the buildings, half in a band around them. The colour is up to the user. */
function* createBuiltMask(model: CityModel, size: number): Generator<void, HTMLCanvasElement> {
  const { boxes, footprints, meta } = model;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  const perMetre = size / (2 * meta.extent);
  const draw = function* (margin: number) {
    for (let from = 0; from < boxes.length; from += (BATCH / 4) * BOX_STRIDE) {
      context.beginPath();
      for (let o = from; o < Math.min(boxes.length, from + (BATCH / 4) * BOX_STRIDE); o += BOX_STRIDE) {
        const corners = boxCorners(boxes, o, meta.extent, margin);
        corners.forEach(([x, z], k) => (k ? context.lineTo((x + meta.extent) * perMetre, (z + meta.extent) * perMetre) : context.moveTo((x + meta.extent) * perMetre, (z + meta.extent) * perMetre)));
        context.closePath();
      }
      context.fill();
      yield;
    }
    context.lineWidth = margin * 2 * perMetre;
    context.lineJoin = "round";
    yield* drawShapes(context, footprints, size, (i) => footprints.minHeight[i] < 20, true, () => {
      context.fill();
      context.stroke();
    });
  };
  yield* draw(11);
  context.globalCompositeOperation = "destination-in";
  context.fillStyle = "rgba(0,0,0,.45)";
  context.fillRect(0, 0, size, size);
  context.globalCompositeOperation = "source-over";
  context.fillStyle = "#000";
  yield* draw(4.5);
  return canvas;
}

/** `paint` works in steps (slices.ts) and shows its result at the end. */
export type Ground = { texture: THREE.CanvasTexture; paint: (palette: Palette) => Generator<void, void> };

export function* createGround(model: CityModel, size: number): Generator<void, Ground> {
  const { meta, areas, lines } = model;
  const built = yield* createBuiltMask(model, size / 2);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const perMetre = size / (2 * meta.extent);

  // Lines of the compressed ring are narrower.
  const isOuter = new Uint8Array(lines.kind.length);
  for (let i = 0; i < lines.kind.length; i += 1) {
    const at = lines.start[i] * 2;
    const x = dequantize(lines.coords[at], meta.extent) + meta.offset.x;
    const z = dequantize(lines.coords[at + 1], meta.extent) + meta.offset.z;
    if (Math.hypot(x, z) > meta.trueRadius) isOuter[i] = 1;
  }

  /** Height tint over the whole map (`opacity` by elevation). */
  const paintTint = (palette: Palette, opacity: (elevation: number) => number) => {
    const grid = model.terrain.size;
    const tint = document.createElement("canvas");
    tint.width = grid;
    tint.height = grid;
    const tintContext = tint.getContext("2d");
    if (!context || !tintContext) return;
    const image = tintContext.createImageData(grid, grid);
    const ramp = palette.ramp.map(([elevation, hex]): [number, [number, number, number]] => [elevation, hexRgb(hex)]);
    for (let i = 0; i < grid * grid; i += 1) {
      const elevation = meta.baseElevation + model.terrain.heights[i] / 10;
      const [r, g, b] = rampRgb(ramp, elevation);
      image.data[i * 4] = Math.round(r);
      image.data[i * 4 + 1] = Math.round(g);
      image.data[i * 4 + 2] = Math.round(b);
      image.data[i * 4 + 3] = Math.round(255 * opacity(elevation));
    }
    tintContext.putImageData(image, 0, 0);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(tint, 0, 0, size, size);
  };

  const paint = function* (palette: Palette): Generator<void, void> {
    if (!context) return;
    paintTint(palette, () => 1);
    yield;
    for (const kind of AREA_ORDER) {
      // Water and snow lie over the mountains' tint, everything else under it.
      if (kind === AREA_KIND.glacier) {
        paintTint(palette, mountainTint);
        yield;
      }
      context.fillStyle = palette.areas[kind];
      yield* drawShapes(context, areas, size, (i) => areas.kind[i] === kind, true, () => context.fill());
    }

    context.lineCap = "round";
    context.lineJoin = "round";
    for (const [colour, width, wanted] of [
      [palette.contour, 1.3, (level: number) => level % 500 !== 0],
      [palette.contourBold, 2.1, (level: number) => level % 500 === 0],
    ] as const) {
      context.strokeStyle = colour;
      context.lineWidth = Math.max(0.7, (width * size) / 4096);
      context.beginPath();
      traceContours(context, model, size, wanted);
      context.stroke();
      yield;
    }

    const stroke = function* (kind: number, colour: string, extra: number) {
      context.strokeStyle = colour;
      for (const outer of [0, 1]) {
        context.lineWidth = Math.max(0.7, (LINE_WIDTH[kind] * (outer ? 0.6 : 1) + extra) * perMetre);
        yield* drawShapes(context, lines, size, (i) => lines.kind[i] === kind && isOuter[i] === outer, false, () => context.stroke());
      }
    };
    // The edges of all avenues first, so crossings stay open.
    for (const kind of [LINE_KIND.tertiary, LINE_KIND.secondary, LINE_KIND.primary, LINE_KIND.major]) yield* stroke(kind, palette.casing, 5);
    for (const kind of LINE_ORDER) {
      context.setLineDash(kind === LINE_KIND.rail ? [14 * perMetre, 11 * perMetre] : []);
      yield* stroke(kind, palette.lines[kind], 0);
    }
    context.setLineDash([]);

    // Soft contact shade: buildings sit on the ground instead of floating over it.
    const shade = built.getContext("2d");
    if (shade) {
      shade.globalCompositeOperation = "source-in";
      shade.fillStyle = palette.contact.color;
      shade.fillRect(0, 0, built.width, built.height);
      context.globalAlpha = palette.contact.opacity;
      context.drawImage(built, 0, 0, size, size);
      context.globalAlpha = 1;
    }
    texture.needsUpdate = true;
  };
  return { texture, paint };
}
