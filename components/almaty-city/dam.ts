import type * as THREE from "three";
import { LINE_KIND, landmarkScale, shapePoints, type CityModel } from "@/lib/almaty-model/format";
import { fromTriangles, quad, type Point } from "./shapes";
import { surfacePaint, type SurfaceMesh } from "./surface-mesh";

/**
 * The mudflow dam above Medeu: a level crest across the valley, a terraced face that narrows down to the rink with the
 * long staircase in its middle, and a short slope behind it. OpenStreetMap has only the line of its crest, and the map
 * is compressed there, so the face takes the room between the crest and the stands.
 */

type Flat = [number, number];
type Ground = (x: number, z: number) => number;

/** The dam from above: the line of the crest and the feet of its two slopes, point by point. `down` — to the rink. */
export type DamPlan = { crest: Flat[]; toe: Flat[]; heel: Flat[]; down: Flat };

const SPANS = 16;
const HALF_CREST = 9;
const BERM = 5;
const STAIRS = 11;

const between = (a: Flat, b: Flat, t: number): Flat => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** The same line with its points at even distances. */
function evenly(points: Flat[], spans: number): Flat[] {
  const at = [0];
  for (let i = 1; i < points.length; i += 1) at.push(at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const length = at[at.length - 1];
  return Array.from({ length: spans + 1 }, (_, k): Flat => {
    const wanted = (k / spans) * length;
    let i = 0;
    while (i < points.length - 2 && at[i + 1] < wanted) i += 1;
    return between(points[i], points[i + 1], (wanted - at[i]) / Math.max(0.001, at[i + 1] - at[i]));
  });
}

export function damPlan(model: CityModel): DamPlan | null {
  const line = model.lines.kind.indexOf(LINE_KIND.dam);
  const rink = model.landmarks.find((landmark) => landmark.kind === "medeu");
  if (line < 0 || model.lines.count[line] < 2 || !rink) return null;
  const crest = evenly(shapePoints(model.lines, line, model.meta.extent), SPANS);
  const middle = crest[SPANS / 2];
  const ends = [crest[0], crest[SPANS]];
  const wide = Math.hypot(ends[1][0] - ends[0][0], ends[1][1] - ends[0][1]);
  // The rink with its stands is a stadium shape: the closest end of its spine, and how far the stands reach from it.
  const { across } = landmarkScale("medeu");
  const spine = ((rink.length - rink.width) / 2) * across;
  const stands = (rink.width / 2 + 36) * across + 14;
  const [near] = [-1, 1]
    .map((side): Flat => [rink.x + side * Math.cos(rink.angle) * spine, rink.z + side * Math.sin(rink.angle) * spine])
    .sort((a, b) => Math.hypot(a[0] - middle[0], a[1] - middle[1]) - Math.hypot(b[0] - middle[0], b[1] - middle[1]));
  const distance = Math.hypot(near[0] - middle[0], near[1] - middle[1]);
  const run = distance - stands;
  if (run < 40) return null;
  const down: Flat = [(near[0] - middle[0]) / distance, (near[1] - middle[1]) / distance];
  // The valley is narrow at the bottom: the face is a trapezoid.
  const foot = (reach: number, share: number) =>
    crest.map((_, k): Flat => {
      const along = (k / SPANS - 0.5) * wide * share;
      return [middle[0] + down[0] * reach + ((ends[1][0] - ends[0][0]) / wide) * along, middle[1] + down[1] * reach + ((ends[1][1] - ends[0][1]) / wide) * along];
    });
  return { crest, toe: foot(run, 0.36), heel: foot(-95, 0.8), down };
}

/**
 * One line down the slope: down and flat by turns, over the ground everywhere (the upper hull of the terrain under it).
 * Points: the edge of the crest, then the inner and the outer edge of every terrace, then the foot.
 */
function terraced(from: Flat, to: Flat, top: number, terraces: number, ground: Ground): Point[] {
  // On the valley's walls the foot may be over the crest: there the slope stays under the ground.
  const end = Math.min(top - 1, ground(...to) - 2);
  const hull: Flat[] = [[0, top]];
  const samples = 32;
  const run = Math.hypot(to[0] - from[0], to[1] - from[1]);
  for (let k = 1; k <= samples; k += 1) {
    const t = k / samples;
    // The terrain is drawn with a coarser grid than it is stored: a few metres are left for the difference.
    const y = k === samples ? end : Math.min(top, ground(...between(from, to, t)) + Math.min(12, 2 + (1 - t) * run * 0.35));
    while (hull.length > 1) {
      const [a, b] = hull.slice(-2);
      if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (t - a[0]) < 0) break;
      hull.pop();
    }
    hull.push([t, y]);
  }
  const points: Point[] = [[from[0], top, from[1]]];
  for (let j = 1; j < terraces; j += 1) {
    const y = top + ((end - top) * j) / terraces;
    const i = Math.max(1, hull.findIndex((p) => p[1] <= y));
    const t = hull[i - 1][0] + ((hull[i][0] - hull[i - 1][0]) * (hull[i - 1][1] - y)) / Math.max(0.001, hull[i - 1][1] - hull[i][1]);
    for (const place of [between(from, to, t), between(from, to, Math.min(1, t + BERM / run))]) points.push([place[0], y, place[1]]);
  }
  points.push([to[0], end, to[1]]);
  return points;
}

/** Writes the dam into the meshes and returns the box around it. */
export function buildDam({ crest, toe, heel, down }: DamPlan, ground: Ground, ordinary: SurfaceMesh, cultural: SurfaceMesh): THREE.Box3 {
  const first = ordinary.size;
  const top = Math.max(...crest.map(([x, z]) => ground(x, z))) + 9;
  const edge = (side: number) => crest.map(([x, z]): Flat => [x + down[0] * HALF_CREST * side, z + down[1] * HALF_CREST * side]);
  const front = edge(1).map((from, k) => terraced(from, toe[k], top, 8, ground));
  const back = edge(-1).map((from, k) => terraced(from, heel[k], top, 1, ground));
  const slopes: Point[] = [];
  const flats: Point[] = [];
  for (const rows of [front, back]) {
    for (let i = 0; i < SPANS; i += 1) {
      for (let k = 0; k + 1 < rows[i].length; k += 1) (k % 2 ? flats : slopes).push(...quad(rows[i][k], rows[i][k + 1], rows[i + 1][k + 1], rows[i + 1][k]));
    }
    // The sides go down into the valley's walls.
    for (const row of [rows[0], rows[SPANS]]) {
      const foot = (p: Point): Point => [p[0], Math.min(p[1], ground(p[0], p[2]) - 3), p[2]];
      for (let k = 0; k + 1 < row.length; k += 1) slopes.push(...quad(row[k], foot(row[k]), foot(row[k + 1]), row[k + 1]));
    }
  }
  for (let i = 0; i < SPANS; i += 1) flats.push(...quad(front[i][0], front[i + 1][0], back[i + 1][0], back[i][0]));
  for (const i of [0, SPANS]) {
    const low = (p: Point): Point => [p[0], ground(p[0], p[2]) - 3, p[2]];
    slopes.push(...quad(front[i][0], back[i][0], low(back[i][0]), low(front[i][0])));
  }
  // Evenly lit from top to bottom: the dark foot is for walls.
  const deep = () => top - 1000;
  ordinary.add(fromTriangles(slopes), surfacePaint("rock"), deep);
  ordinary.add(fromTriangles(flats), surfacePaint("light"), deep);

  // The staircase: a band over the terraces, from the stands to the crest.
  const middle = SPANS / 2;
  const [a, b] = [toe[0], toe[SPANS]];
  const wide = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const side = (p: Point, offset: number, lift: number): Point => [p[0] + ((b[0] - a[0]) / wide) * offset, p[1] + lift, p[2] + ((b[1] - a[1]) / wide) * offset];
  const stairs: Point[] = [];
  const line = front[middle];
  for (let k = 0; k + 1 < line.length; k += 1) {
    const [p, q] = [line[k], line[k + 1]];
    stairs.push(...quad(side(p, -STAIRS / 2, 2), side(q, -STAIRS / 2, 2), side(q, STAIRS / 2, 2), side(p, STAIRS / 2, 2)));
    for (const s of [-STAIRS / 2, STAIRS / 2]) stairs.push(...quad(side(p, s, 2), side(p, s, -2), side(q, s, -2), side(q, s, 2)));
  }
  cultural.add(fromTriangles(stairs), surfacePaint("light"), deep);
  return ordinary.bounds(first, ordinary.size);
}
