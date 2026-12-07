import { damPlan } from "../components/almaty-city/dam";
import { AREA_KIND, BOX_STRIDE, LINE_KIND, LINE_WIDTH, TREE_KIND, boxCorners, landmarkScale, quantize, shapePoints, terrainHeightAt, type CityModel } from "../lib/almaty-model/format";
import { GroundMask } from "./almaty-ground-mask";

/**
 * Plants the trees of the maquette: parks and forests from OpenStreetMap areas and rows along the streets of the centre.
 * Two coarse masks say where trees may stand. Done once in the build: every visitor would get the same result.
 */

/** Trees in the file. */
const BUDGET = 27000;
/** Side of a mask's cell, m: the rows along a street stay clear of its own roadway. */
const CELL = 6;
/** Broadleaf below, spruce above, then bare slopes (m above sea level). */
const CONIFERS_FROM = 1400;
const TREE_LINE = 2700;
/** Shares of the budget: streets, the city's parks; the rest grows on the slopes. */
const STREETS = 0.24;
const PARKS = 0.36;

/** Share of the ground covered with trees, by area kind; where areas overlap, the later one counts. */
const DENSITY: Array<[number, number]> = [
  [AREA_KIND.scrub, 0.2],
  [AREA_KIND.park, 1],
  [AREA_KIND.cemetery, 0.7],
  [AREA_KIND.forest, 0.8],
  [AREA_KIND.water, 0],
  [AREA_KIND.plaza, 0],
  [AREA_KIND.pitch, 0],
  [AREA_KIND.glacier, 0],
];
/** No trees on these, and parks keep a little further from them, m. */
const WAYS: number[] = [LINE_KIND.major, LINE_KIND.primary, LINE_KIND.secondary, LINE_KIND.tertiary, LINE_KIND.street, LINE_KIND.river, LINE_KIND.rail];
const VERGE = 3;
const AROUND_BUILDINGS = 11;

/** A repeatable pseudo-random sequence: the same trees on every visit. */
function sequence(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `weight` — how likely it is to be kept. */
type Tree = { x: number; z: number; kind: number; weight: number };

type Masks = {
  /** How densely trees may stand (0–255): from the areas. */
  density: GroundMask;
  /** Where no tree stands at all (1): the streets, the buildings, the dedicated models and the dam. */
  occupied: GroundMask;
};

function plantingMasks(model: CityModel): Masks {
  const { areas, boxes, footprints, lines, meta } = model;
  const [density, occupied] = [0, 1].map(() => new GroundMask(Math.round((2 * meta.extent) / CELL), meta.extent));
  for (const [kind, share] of DENSITY) {
    for (let i = 0; i < areas.kind.length; i += 1) {
      if (areas.kind[i] !== kind) continue;
      density.polygon(shapePoints(areas, i, meta.extent), Math.round(share * 255));
    }
  }
  for (let i = 0; i < lines.kind.length; i += 1) {
    if (!WAYS.includes(lines.kind[i])) continue;
    const half = LINE_WIDTH[lines.kind[i]] / 2;
    const points = shapePoints(lines, i, meta.extent);
    for (let v = 0; v + 1 < points.length; v += 1) {
      density.line(points[v], points[v + 1], half + VERGE, 0);
      occupied.line(points[v], points[v + 1], half, 1);
    }
  }
  for (let o = 0; o < boxes.length; o += BOX_STRIDE) {
    occupied.polygon(boxCorners(boxes, o, meta.extent, AROUND_BUILDINGS), 1);
  }
  const outline = (points: Array<[number, number]>, reach: number) => {
    occupied.polygon(points, 1);
    points.forEach((point, i) => occupied.line(point, points[(i + 1) % points.length], reach, 1));
  };
  for (let f = 0; f < footprints.kind.length; f += 1) {
    if (footprints.minHeight[f] >= 20) continue;
    outline(shapePoints(footprints, f, meta.extent), AROUND_BUILDINGS);
  }
  for (const { kind, x, z, length, width, tracks } of model.landmarks) {
    if (kind === "building") continue;
    // Ski jumps are long and narrow: only their runs are cleared.
    if (tracks) for (const [k, x0, z0, , , x1, z1] of tracks) occupied.line([x + x0, z + z0], [x + x1, z + z1], 8 + k * 0.15, 1);
    // Medeu is placed by its ice: the stands and the main building are around it.
    else occupied.line([x, z], [x, z], (Math.hypot(length, width) / 2) * landmarkScale(kind).across + (kind === "medeu" ? 48 : 12), 1);
  }
  const dam = damPlan(model);
  if (dam) outline([...dam.toe, dam.crest[dam.crest.length - 1], ...[...dam.heel].reverse(), dam.crest[0]], 8);
  return { density, occupied };
}

/** Rows of trees on both sides of the streets inside the true-scale disc. */
function streetTrees(model: CityModel, random: () => number): Tree[] {
  const { lines, meta } = model;
  const scale = (2 * meta.extent) / 65535;
  const offsets: Partial<Record<number, number>> = { [LINE_KIND.primary]: 17, [LINE_KIND.secondary]: 14, [LINE_KIND.tertiary]: 11, [LINE_KIND.street]: 8.5 };
  const trees: Tree[] = [];
  for (let i = 0; i < lines.kind.length; i += 1) {
    const offset = offsets[lines.kind[i]];
    if (!offset) continue;
    let left = 14 * random();
    const at = lines.start[i] * 2;
    for (let v = 0; v + 1 < lines.count[i]; v += 1) {
      const x0 = lines.coords[at + v * 2] * scale - meta.extent;
      const z0 = lines.coords[at + v * 2 + 1] * scale - meta.extent;
      const dx = lines.coords[at + v * 2 + 2] * scale - meta.extent - x0;
      const dz = lines.coords[at + v * 2 + 3] * scale - meta.extent - z0;
      const length = Math.hypot(dx, dz);
      if (length < 1 || Math.hypot(x0 + meta.offset.x, z0 + meta.offset.z) > meta.trueRadius) continue;
      for (; left < length; left += 21) {
        for (const side of [-1, 1]) {
          const t = left / length;
          trees.push({ x: x0 + dx * t - (dz / length) * offset * side, z: z0 + dz * t + (dx / length) * offset * side, kind: TREE_KIND.street, weight: 1 });
        }
      }
      left -= length;
    }
  }
  return trees;
}

/** `sorted` — puts neighbours side by side. */
export function plantTrees(model: CityModel, sorted: <T>(items: T[], at: (item: T) => [number, number]) => T[]): CityModel["trees"] {
  const { density, occupied } = plantingMasks(model);
  const random = sequence(20261204);
  const { meta } = model;
  const trees: Tree[] = [];
  /** Keeps an even share of the candidates, at most `most` trees. */
  const thin = (candidates: Tree[], most: number) => {
    const total = candidates.reduce((sum, tree) => sum + tree.weight, 0);
    const share = Math.min(1, most / Math.max(1, total));
    for (const tree of candidates) if (random() < tree.weight * share) trees.push(tree);
  };
  const radius = meta.modelRadius - 40;
  const isFree = (x: number, z: number) => Math.hypot(x, z) < radius && !occupied.at(x, z);
  // One candidate per cell of a jittered grid: the flat city, then the slopes behind it.
  const parks: Tree[] = [];
  const slopes: Tree[] = [];
  const step = 17;
  for (let gx = -radius; gx < radius; gx += step) {
    for (let gz = -radius; gz < radius; gz += step) {
      const x = gx + random() * step;
      const z = gz + random() * step;
      const weight = density.at(x, z) / 255;
      if (weight < 0.05 || !isFree(x, z)) continue;
      const elevation = meta.baseElevation + terrainHeightAt(model, x, z);
      if (elevation > TREE_LINE) continue;
      if (elevation < 1000 && Math.hypot(x + meta.offset.x, z + meta.offset.z) < meta.trueRadius) parks.push({ x, z, kind: TREE_KIND.park, weight });
      else slopes.push({ x, z, kind: elevation > CONIFERS_FROM - 120 * random() ? TREE_KIND.conifer : TREE_KIND.slope, weight: weight * Math.min(1, (TREE_LINE - elevation) / 500) });
    }
  }
  thin(streetTrees(model, random).filter((tree) => isFree(tree.x, tree.z)), BUDGET * STREETS);
  thin(parks, BUDGET * PARKS);
  thin(slopes, BUDGET - trees.length);
  const list = Object.values(TREE_KIND).flatMap((kind) => sorted(trees.filter((tree) => tree.kind === kind), ({ x, z }) => [x, z]));
  // Places to the nearest metre and a half: nobody sees the difference, and the file is smaller.
  const coarse = (value: number) => Math.min(65528, Math.round(quantize(value, meta.extent) / 8) * 8);
  return { kind: Uint8Array.from(list, ({ kind }) => kind), coords: Uint16Array.from(list.flatMap(({ x, z }) => [coarse(x), coarse(z)])) };
}
