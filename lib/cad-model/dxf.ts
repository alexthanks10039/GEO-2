import { cadPartEdges } from "@/lib/cad-model/edges";
import { GROUND_ERROR, groundLevel, groundMesh } from "@/lib/cad-model/ground-mesh";
import { cylinderFaces, cylinderPoints, roundCylinder, type CadCylinder } from "@/lib/cad-model/shapes";
import {
  CAD_HOLE,
  CAD_LAYER_KINDS,
  cadStep,
  quantizeCoord,
  type CadLayer,
  type CadLayerKind,
  type CadModel,
  type CadModelMeta,
  type CadPart,
  type CadTerrain,
  type Vec3,
} from "@/lib/cad-model/format";

/**
 * DXF → CAD model (lib/cad-model/format.ts).
 *
 * Reads polyface meshes (POLYLINE flag 64), polygon meshes (flag 16), 3DFACE entities and circles with a thickness
 * (CIRCLE, code 39) of the ENTITIES section, layer by layer. A circle with a thickness is how AutoCAD keeps a straight
 * pipe or a round post: a closed cylinder along the circle's extrusion direction. Z-up drawing → Y-up scene,
 * units → metres, the middle of the model at x = z = 0 and its lowest point at y = 0. The terrain layer becomes a
 * height grid that covers the whole site without holes. Lines, flat circles, text and blocks (INSERT) are left out.
 * Pure: used by scripts/build-cad-model.ts and unit tests.
 */

/**
 * `run` — for a cylinder made from a circle: its axis (both ends of it) and radius; `cylinder` — the numbers it is made
 * from, so the model can keep them instead of its vertices (lib/cad-model/shapes.ts). Drawing coordinates.
 */
export type DxfMesh = { layer: string; points: Vec3[]; faces: number[][]; run?: { from: Vec3; to: Vec3; radius: number }; cylinder?: CadCylinder };

type Group = [string, string];
type Entity = { type: string; groups: Group[] };

const num = (groups: Group[], code: string, fallback = 0) => {
  const found = groups.find(([key]) => key === code);
  return found ? Number(found[1]) : fallback;
};
const text = (groups: Group[], code: string) => groups.find(([key]) => key === code)?.[1] ?? "";
const point = (groups: Group[], index: number): Vec3 => [num(groups, `1${index}`), num(groups, `2${index}`), num(groups, `3${index}`)];

/** Sides of a cylinder made from a circle: as many as the elbows of the drawing have (16), smooth with smooth shading. */
export const CYLINDER_SIDES = 16;

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: Vec3): Vec3 => {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
};

/**
 * The axes of an entity's own coordinate system (OCS) in the drawing's (WCS): DXF's «arbitrary axis algorithm».
 * A circle's centre is stored in the OCS of its extrusion direction `normal`.
 */
export function ocsAxes(normal: Vec3): { x: Vec3; y: Vec3; z: Vec3 } {
  const z = unit(normal);
  const x = unit(Math.abs(z[0]) < 1 / 64 && Math.abs(z[1]) < 1 / 64 ? cross([0, 1, 0], z) : cross([0, 0, 1], z));
  return { x, y: unit(cross(z, x)), z };
}

/**
 * A circle with a thickness as a closed cylinder, drawing coordinates: the side as quads, both ends as polygons. The
 * ends have their own copies of the rim points, so that a smooth-shaded pipe gets no dark ring at its edge.
 */
export function circleCylinder(layer: string, centre: Vec3, radius: number, thickness: number, normal: Vec3, sides = CYLINDER_SIDES): DxfMesh {
  const { x, y, z } = ocsAxes(normal);
  const at = (u: number, v: number, w: number): Vec3 => [
    u * x[0] + v * y[0] + w * z[0],
    u * x[1] + v * y[1] + w * z[1],
    u * x[2] + v * y[2] + w * z[2],
  ];
  const origin = at(centre[0], centre[1], centre[2]);
  const cylinder: CadCylinder = { origin, x, z, radius, length: thickness, sides };
  return {
    layer,
    points: cylinderPoints(cylinder),
    faces: cylinderFaces(sides, thickness),
    run: { from: origin, to: at(centre[0], centre[1], centre[2] + thickness), radius },
    cylinder,
  };
}

/** The 3D meshes of a DXF drawing, in its own coordinates (Z up). */
export function parseDxfMeshes(source: string): DxfMesh[] {
  const lines = source.split(/\r?\n/);
  const meshes: DxfMesh[] = [];
  const faces3d = new Map<string, DxfMesh>();
  let section = "";
  let expectName = false;
  let entity: Entity | null = null;
  let polyline: { layer: string; flags: number; m: number; n: number; vertices: Array<{ flags: number; p: Vec3; refs: number[] }> } | null = null;

  const finishPolyline = () => {
    if (!polyline) return;
    const { layer, flags, m, n, vertices } = polyline;
    if (flags & 64) {
      const points = vertices.filter((vertex) => vertex.flags & 64).map((vertex) => vertex.p);
      const faces = vertices
        .filter((vertex) => vertex.flags & 128 && !(vertex.flags & 64))
        .map((vertex) => vertex.refs.filter((ref) => ref !== 0).map((ref) => Math.abs(ref) - 1))
        .filter((face) => face.length >= 3 && face.every((index) => index < points.length));
      if (faces.length) meshes.push({ layer, points, faces });
    } else if (flags & 16 && m > 1 && n > 1 && vertices.length >= m * n) {
      const points = vertices.slice(0, m * n).map((vertex) => vertex.p);
      const faces: number[][] = [];
      const closedM = Boolean(flags & 1);
      const closedN = Boolean(flags & 32);
      for (let i = 0; i < (closedM ? m : m - 1); i += 1) {
        for (let j = 0; j < (closedN ? n : n - 1); j += 1) {
          const i1 = (i + 1) % m;
          const j1 = (j + 1) % n;
          faces.push([i * n + j, i * n + j1, i1 * n + j1, i1 * n + j]);
        }
      }
      meshes.push({ layer, points, faces });
    }
    polyline = null;
  };

  const handle = ({ type, groups }: Entity) => {
    if (type === "POLYLINE") {
      finishPolyline();
      polyline = { layer: text(groups, "8"), flags: num(groups, "70"), m: num(groups, "71"), n: num(groups, "72"), vertices: [] };
    } else if (type === "VERTEX" && polyline) {
      polyline.vertices.push({ flags: num(groups, "70"), p: point(groups, 0), refs: ["71", "72", "73", "74"].map((code) => num(groups, code)) });
    } else if (type === "SEQEND") {
      finishPolyline();
    } else if (type === "3DFACE") {
      const layer = text(groups, "8");
      const mesh = faces3d.get(layer) ?? { layer, points: [], faces: [] };
      faces3d.set(layer, mesh);
      const corners = [0, 1, 2, 3].map((index) => point(groups, index));
      const last = corners[3].every((value, axis) => value === corners[2][axis]) ? 3 : 4;
      const start = mesh.points.length;
      mesh.points.push(...corners.slice(0, last));
      mesh.faces.push(Array.from({ length: last }, (_, index) => start + index));
    } else if (type === "CIRCLE") {
      // Only circles with a thickness are solids; a flat circle is a drawing line.
      const thickness = num(groups, "39");
      const radius = num(groups, "40");
      if (Math.abs(thickness) > 1e-9 && radius > 1e-9) {
        meshes.push(circleCylinder(text(groups, "8"), point(groups, 0), radius, thickness, [num(groups, "210"), num(groups, "220"), num(groups, "230", 1)]));
      }
    }
  };

  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i].trim();
    const value = lines[i + 1].trim();
    if (code === "0") {
      if (entity) handle(entity);
      entity = null;
      if (value === "SECTION") expectName = true;
      else if (value === "ENDSEC") section = "";
      else if (section === "ENTITIES") entity = { type: value, groups: [] };
      continue;
    }
    if (expectName && code === "2") {
      section = value;
      expectName = false;
      continue;
    }
    entity?.groups.push([code, value]);
  }
  if (entity) handle(entity);
  finishPolyline();
  return [...meshes, ...faces3d.values()];
}

export type CadBuildOptions = {
  meta: Omit<CadModelMeta, "triangles">;
  layers: Record<string, { label: string; kind: CadLayerKind }>;
  /** Grid points of the resampled terrain, about. */
  terrainCells?: number;
  /** Add pedestals under hanging columns (`addedSupports`) and joints of the pipe runs (`addedPipeJoints`); on by default. */
  supports?: boolean;
};

type Triangle = [Vec3, Vec3, Vec3];

/** Drawing (Z up, source units) → scene (Y up, metres). */
const toScene = ([x, y, z]: Vec3, scale: number): Vec3 => [x * scale, z * scale, -y * scale];

function triangles(faces: number[][]): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  for (const face of faces) {
    for (let k = 1; k + 1 < face.length; k += 1) {
      const tri: [number, number, number] = [face[0], face[k], face[k + 1]];
      if (tri[0] !== tri[1] && tri[1] !== tri[2] && tri[0] !== tri[2]) out.push(tri);
    }
  }
  return out;
}

const area = ([a, b, c]: Triangle) => {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
};

/** The terrain triangles as a height grid over x/z (the highest surface where they overlap). */
export function resampleTerrain(tris: Triangle[], cells = 16000): CadTerrain {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const tri of tris) {
    for (const [x, , z] of tri) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
  }
  const step = Math.max(0.05, Math.round(Math.sqrt(((maxX - minX) * (maxZ - minZ)) / cells) * 100) / 100);
  const cols = Math.floor((maxX - minX) / step) + 1;
  const rows = Math.floor((maxZ - minZ) / step) + 1;
  const heights = new Float32Array(cols * rows).fill(Number.NaN);
  for (const [a, b, c] of tris) {
    const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(det) < 1e-12) continue;
    const i0 = Math.max(0, Math.ceil((Math.min(a[0], b[0], c[0]) - minX) / step - 1e-9));
    const i1 = Math.min(cols - 1, Math.floor((Math.max(a[0], b[0], c[0]) - minX) / step + 1e-9));
    const j0 = Math.max(0, Math.ceil((Math.min(a[2], b[2], c[2]) - minZ) / step - 1e-9));
    const j1 = Math.min(rows - 1, Math.floor((Math.max(a[2], b[2], c[2]) - minZ) / step + 1e-9));
    for (let j = j0; j <= j1; j += 1) {
      const z = minZ + j * step;
      for (let i = i0; i <= i1; i += 1) {
        const x = minX + i * step;
        const l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det;
        const l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det;
        const l3 = 1 - l1 - l2;
        if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
        const y = l1 * a[1] + l2 * b[1] + l3 * c[1];
        const k = j * cols + i;
        if (!(heights[k] >= y)) heights[k] = y;
      }
    }
  }
  return {
    cols,
    rows,
    minX,
    minZ,
    step,
    heights: Int16Array.from(heights, (value) => (Number.isNaN(value) ? CAD_HOLE : Math.max(-32767, Math.min(32767, Math.round(value * 100))))),
  };
}

export type Footprint = { minX: number; maxX: number; minZ: number; maxZ: number };

/**
 * Holes of a grid filled by «push-pull»: the known values are averaged down a pyramid of ever coarser grids until
 * every cell of the coarsest one has a value, then each unknown cell takes the value of the coarser grid at its place
 * (bilinear), level by level back up. Smooth in one pass of O(n), with no fans or rings around the known points.
 */
function pushPull(values: Float64Array, known: Uint8Array, cols: number, rows: number): Float64Array {
  if (cols <= 1 && rows <= 1) return values;
  const coarseCols = Math.ceil(cols / 2);
  const coarseRows = Math.ceil(rows / 2);
  const sum = new Float64Array(coarseCols * coarseRows);
  const weight = new Float64Array(coarseCols * coarseRows);
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < cols; i += 1) {
      const k = j * cols + i;
      if (!known[k]) continue;
      const c = (j >> 1) * coarseCols + (i >> 1);
      sum[c] += values[k];
      weight[c] += 1;
    }
  }
  const coarseKnown = Uint8Array.from(weight, (w) => (w > 0 ? 1 : 0));
  const coarse = pushPull(Float64Array.from(sum, (total, c) => (weight[c] > 0 ? total / weight[c] : 0)), coarseKnown, coarseCols, coarseRows);
  const at = (i: number, j: number) => coarse[Math.min(coarseRows - 1, Math.max(0, j)) * coarseCols + Math.min(coarseCols - 1, Math.max(0, i))];
  const out = Float64Array.from(values);
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < cols; i += 1) {
      const k = j * cols + i;
      if (known[k]) continue;
      // The cell's centre on the coarse grid.
      const x = (i + 0.5) / 2 - 0.5;
      const y = (j + 0.5) / 2 - 0.5;
      const i0 = Math.floor(x);
      const j0 = Math.floor(y);
      const fx = x - i0;
      const fy = y - j0;
      out[k] = (at(i0, j0) * (1 - fx) + at(i0 + 1, j0) * fx) * (1 - fy) + (at(i0, j0 + 1) * (1 - fx) + at(i0 + 1, j0 + 1) * fx) * fy;
    }
  }
  return out;
}

/**
 * The ground as a clean rectangular base: the grid grows (on its own step, the surveyed points stay where they are)
 * to cover `footprint` and a margin around it, and every point without a survey — a hole in the middle or the new
 * margin — gets a smooth height from the survey (`pushPull`), then relaxes towards its neighbours with the survey held
 * fixed. The outer `trim` rings of the survey are re-made the same way: a TIN's border triangles are long and thin and
 * give stray heights, which read as a crease along the edge of the survey. No saw-tooth edges, no fans, and nothing of
 * the model stands over a void.
 */
export function extendTerrain(terrain: CadTerrain, footprint: Footprint, margin: number, passes = 40, trim = 2): CadTerrain {
  const { step } = terrain;
  const before = (from: number, to: number) => Math.max(0, Math.ceil((from - to) / step - 1e-9));
  const left = before(terrain.minX, footprint.minX - margin);
  const top = before(terrain.minZ, footprint.minZ - margin);
  const oldMaxX = terrain.minX + (terrain.cols - 1) * step;
  const oldMaxZ = terrain.minZ + (terrain.rows - 1) * step;
  const cols = left + terrain.cols + Math.max(0, Math.ceil((footprint.maxX + margin - oldMaxX) / step - 1e-9));
  const rows = top + terrain.rows + Math.max(0, Math.ceil((footprint.maxZ + margin - oldMaxZ) / step - 1e-9));
  const height = new Float64Array(cols * rows);
  let surveyed = new Uint8Array(cols * rows);
  for (let j = 0; j < terrain.rows; j += 1) {
    for (let i = 0; i < terrain.cols; i += 1) {
      const value = terrain.heights[j * terrain.cols + i];
      if (value === CAD_HOLE) continue;
      const k = (j + top) * cols + i + left;
      height[k] = value;
      surveyed[k] = 1;
    }
  }
  if (!surveyed.some(Boolean)) return { ...terrain };
  const isEdge = (mask: Uint8Array, k: number) => {
    const i = k % cols;
    const j = (k - i) / cols;
    return i === 0 || j === 0 || i === cols - 1 || j === rows - 1 || !mask[k - 1] || !mask[k + 1] || !mask[k - cols] || !mask[k + cols];
  };
  for (let ring = 0; ring < trim; ring += 1) {
    const inner = Uint8Array.from(surveyed, (on, k) => (on && !isEdge(surveyed, k) ? 1 : 0));
    if (!inner.some(Boolean)) break;
    surveyed = inner;
  }
  const filled = pushPull(height, surveyed, cols, rows);
  // Evened out: the filled points relax towards their eight neighbours, the surveyed ones hold.
  const free = Array.from({ length: cols * rows }, (_, k) => k).filter((k) => !surveyed[k]);
  for (let pass = 0; pass < passes; pass += 1) {
    for (const k of free) {
      const i = k % cols;
      const j = (k - i) / cols;
      let total = 0;
      let count = 0;
      for (let dj = -1; dj <= 1; dj += 1) {
        for (let di = -1; di <= 1; di += 1) {
          if ((!di && !dj) || i + di < 0 || i + di >= cols || j + dj < 0 || j + dj >= rows) continue;
          total += filled[(j + dj) * cols + i + di];
          count += 1;
        }
      }
      filled[k] = total / count;
    }
  }
  return {
    cols,
    rows,
    minX: terrain.minX - left * step,
    minZ: terrain.minZ - top * step,
    step,
    heights: Int16Array.from(filled, (value) => Math.max(-32767, Math.min(32767, Math.round(value)))),
  };
}

/**
 * The ground evened out by a 3 × 3 binomial filter, `passes` times. The terrain of a drawing often comes as several
 * TIN pieces with sharp break lines; on a grid of 0.2–0.4 m they read as saw teeth and stair-stepped contour lines.
 * One pass keeps the shape (a ditch stays a ditch) and takes the teeth away. Holes stay holes.
 */
export function smoothTerrain(terrain: CadTerrain, passes = 1): CadTerrain {
  const { cols, rows } = terrain;
  let heights = Int16Array.from(terrain.heights);
  for (let pass = 0; pass < passes; pass += 1) {
    const next = Int16Array.from(heights);
    for (let j = 0; j < rows; j += 1) {
      for (let i = 0; i < cols; i += 1) {
        const k = j * cols + i;
        if (heights[k] === CAD_HOLE) continue;
        let sum = 0;
        let weight = 0;
        for (let dj = -1; dj <= 1; dj += 1) {
          for (let di = -1; di <= 1; di += 1) {
            const ii = i + di;
            const jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= cols || jj >= rows) continue;
            const value = heights[jj * cols + ii];
            if (value === CAD_HOLE) continue;
            const w = (di ? 1 : 2) * (dj ? 1 : 2);
            sum += value * w;
            weight += w;
          }
        }
        next[k] = Math.round(sum / weight);
      }
    }
    heights = next;
  }
  return { ...terrain, heights };
}

/**
 * The ground's height at a point of the plan (drawing coordinates, Z up): the highest terrain triangle over it; null
 * off the terrain. Without terrain layers — the floor, the lowest point of everything else.
 */
function groundOf(meshes: DxfMesh[], isTerrain: (layer: string) => boolean) {
  const ground: Triangle[] = [];
  for (const mesh of meshes.filter((item) => isTerrain(item.layer))) {
    for (const [a, b, c] of triangles(mesh.faces)) ground.push([mesh.points[a], mesh.points[b], mesh.points[c]]);
  }
  let floor = Infinity;
  for (const mesh of meshes) if (!isTerrain(mesh.layer)) for (const p of mesh.points) floor = Math.min(floor, p[2]);
  const at = (x: number, y: number): number | null => {
    let best = -Infinity;
    for (const [a, b, c] of ground) {
      if (x < Math.min(a[0], b[0], c[0]) || x > Math.max(a[0], b[0], c[0]) || y < Math.min(a[1], b[1], c[1]) || y > Math.max(a[1], b[1], c[1])) continue;
      const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.abs(det) < 1e-12) continue;
      const l1 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / det;
      const l2 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / det;
      const l3 = 1 - l1 - l2;
      if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
      best = Math.max(best, l1 * a[2] + l2 * b[2] + l3 * c[2]);
    }
    return Number.isFinite(best) ? best : ground.length ? null : floor;
  };
  return Object.assign(at, { onTerrain: ground.length > 0, floor });
}

/** The layer of the pedestals the build adds under columns that stand above the ground. */
export const ADDED_SUPPORTS = { name: "SUPPORTS_ADDED", label: "Опоры (дорисованы)", kind: "foundation" } as const;

type Box = { min: Vec3; max: Vec3 };
const boxOf = (points: Vec3[]): Box => {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of points) {
    for (let axis = 0; axis < 3; axis += 1) {
      min[axis] = Math.min(min[axis], p[axis]);
      max[axis] = Math.max(max[axis], p[axis]);
    }
  }
  return { min, max };
};

/** A closed box as a mesh (drawing coordinates, Z up). */
export function boxMesh(layer: string, min: Vec3, max: Vec3): DxfMesh {
  const points: Vec3[] = [];
  for (const z of [min[2], max[2]]) for (const [x, y] of [[min[0], min[1]], [max[0], min[1]], [max[0], max[1]], [min[0], max[1]]]) points.push([x, y, z]);
  return { layer, points, faces: [[3, 2, 1, 0], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]] };
}

/**
 * Pedestals under columns that hang above the ground: a slender upright part (under 1 m across, at least 1 m high
 * and 1.5 times as high as it is wide) whose foot is 5 cm – 1.5 m over the ground with nothing under it. The drawings
 * of the preview leave out the concrete under their steel; without it a column floats. The pedestal is a box twice
 * the column's width (at least 0.6 m) from 15 cm into sloping ground (flush with a floor) up to the column's foot, on
 * its own layer so that it can be told apart and hidden.
 * Drawing coordinates (Z up), `scale` — drawing units → metres; the ground is the terrain layers or, without them,
 * the lowest point of everything else (the floor).
 */
export function addedSupports(meshes: DxfMesh[], scale: number, isTerrain: (layer: string) => boolean): DxfMesh[] {
  const solids = meshes.filter((mesh) => !isTerrain(mesh.layer)).map((mesh) => ({ mesh, box: boxOf(mesh.points) }));
  if (!solids.length) return [];
  const groundAt = groundOf(meshes, isTerrain);
  const metre = 1 / scale;
  const added: DxfMesh[] = [];
  for (const { mesh, box } of solids) {
    const wide = Math.max(box.max[0] - box.min[0], box.max[1] - box.min[1]);
    const high = box.max[2] - box.min[2];
    // A column: slender (under 1 m across), upright and at least a metre high.
    if (high < metre || high < wide * 1.5 || wide > metre) continue;
    const cx = (box.min[0] + box.max[0]) / 2;
    const cy = (box.min[1] + box.max[1]) / 2;
    const half = Math.max(wide, 0.3 * metre);
    const corners = [[cx - half, cy - half], [cx + half, cy - half], [cx + half, cy + half], [cx - half, cy + half], [cx, cy]].map(([x, y]) => groundAt(x, y));
    const known = corners.filter((value): value is number => value !== null);
    if (!known.length) continue;
    const gap = box.min[2] - Math.max(...known);
    if (gap < 0.05 * metre || gap > 1.5 * metre) continue;
    // Something already under the foot (a wall, a slab, a beam): the column stands on it.
    const under = solids.some((other) =>
      other.mesh !== mesh &&
      other.box.max[2] <= box.min[2] + 0.05 * metre &&
      other.box.max[2] >= box.min[2] - gap + 0.02 * metre &&
      other.box.min[0] < box.max[0] && other.box.max[0] > box.min[0] && other.box.min[1] < box.max[1] && other.box.max[1] > box.min[1],
    );
    if (under) continue;
    // Into sloping ground a little, so that no edge of it hangs; on a floor, flush with it.
    const foot = groundAt.onTerrain ? Math.min(...known) - 0.15 * metre : groundAt.floor;
    added.push(boxMesh(ADDED_SUPPORTS.name, [cx - half, cy - half, foot], [cx + half, cy + half, box.min[2]]));
  }
  return added;
}

/** The layer of the joints the build adds to pipe runs. */
export const ADDED_JOINTS = { name: "PIPE_JOINTS_ADDED", label: "Узлы труб (дорисованы)", kind: "equipment" } as const;

const distanceToSegment = (p: Vec3, a: Vec3, b: Vec3) => {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const length = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1;
  const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / length));
  return Math.hypot(p[0] - a[0] - ab[0] * t, p[1] - a[1] - ab[1] * t, p[2] - a[2] - ab[2] * t);
};

/**
 * Joints of the straight pipe runs (cylinders made from circles, `DxfMesh.run`, on layers `isPipe` says are pipes). The drawings butt a run against an
 * elbow, a flange or the side of another pipe with nothing at the seam, and leave some runs open in the air. Each end
 * that meets something gets a collar (a ring 1.2 × the pipe's radius, 0.6 × it long — a weld or a coupling), each end
 * in the air (more than 30 cm over the ground, nothing within reach) a blind flange (1.35 × the radius, 0.35 × it
 * thick); an end at or under the ground is left as it is — the pipe goes on underground. On a layer of their own.
 */
export function addedPipeJoints(meshes: DxfMesh[], scale: number, isTerrain: (layer: string) => boolean, isPipe: (layer: string) => boolean): DxfMesh[] {
  const runs = meshes.filter((mesh): mesh is DxfMesh & { run: NonNullable<DxfMesh["run"]> } => Boolean(mesh.run) && isPipe(mesh.layer));
  if (!runs.length) return [];
  const groundAt = groundOf(meshes, isTerrain);
  // What a run's end can meet: fittings and any solid that is not itself a run (a round steel post is a run, too).
  const isRun = new Set<DxfMesh>(runs);
  const others = meshes.filter((mesh) => !isRun.has(mesh) && !isTerrain(mesh.layer));
  const metre = 1 / scale;
  const added: DxfMesh[] = [];
  for (const pipe of runs) {
    const { from, to, radius } = pipe.run;
    const length = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    if (length < radius) continue;
    const axis: Vec3 = [(to[0] - from[0]) / length, (to[1] - from[1]) / length, (to[2] - from[2]) / length];
    for (const [end, outwards] of [[from, -1], [to, 1]] as const) {
      // Another run's side or end within its radius and ours, or a point of a fitting within reach of the seam.
      const meets =
        runs.some((other) => other !== pipe && distanceToSegment(end, other.run.from, other.run.to) <= other.run.radius + radius * 0.5 + 0.01 * metre) ||
        others.some((mesh) => mesh.points.some((p) => Math.hypot(p[0] - end[0], p[1] - end[1], p[2] - end[2]) <= radius * 1.6 + 0.01 * metre));
      const ground = groundAt(end[0], end[1]);
      const inAir = ground === null || end[2] - ground > 0.3 * metre;
      if (!meets && !inAir) continue;
      const [ring, long] = meets ? [radius * 1.2, radius * 0.6] : [radius * 1.35, radius * 0.35];
      // A collar sits across the seam; a blind flange on the end, outside the pipe.
      const shift = meets ? -long / 2 : 0;
      const start: Vec3 = [end[0] + axis[0] * outwards * shift, end[1] + axis[1] * outwards * shift, end[2] + axis[2] * outwards * shift];
      // Built around the origin along the end's outward direction, then moved to its place.
      const shape = circleCylinder(ADDED_JOINTS.name, [0, 0, 0], ring, long, [axis[0] * outwards, axis[1] * outwards, axis[2] * outwards]);
      const moved = (p: Vec3): Vec3 => [p[0] + start[0], p[1] + start[1], p[2] + start[2]];
      added.push({
        layer: shape.layer,
        faces: shape.faces,
        points: shape.points.map(moved),
        ...(shape.cylinder ? { cylinder: { ...shape.cylinder, origin: moved(shape.cylinder.origin) } } : {}),
      });
    }
  }
  return added;
}

const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * A pipe elbow of the plant drawing is a set of triangle strips: one stripe along the bend for each pair of
 * neighbouring lines of the tube (16 around), zigzagging between them over 33 rings of a 90° bend — twice what the eye
 * needs, a quarter of the model's triangles. Every other ring is dropped while at least `minSegments` stay along; the
 * end rings stay where they are, so the elbow still meets its pipes. Anything that is not such a set of stripes — or a
 * stripe with a jump in it — comes back as it is.
 */
export function thinStrip(mesh: DxfMesh, minSegments = 12): DxfMesh {
  const { points, faces } = mesh;
  const count = points.length;
  if (mesh.cylinder || count < 24 || !faces.length) return mesh;
  if (!faces.every((face) => face.length === 3 && face[1] === face[0] + 1 && face[2] === face[0] + 2)) return mesh;
  // Stripes: runs of faces starting one point apart; a run of n faces spans n + 2 points. They must cover the points.
  const starts = faces.map((face) => face[0]).sort((a, b) => a - b);
  const stripes: Array<{ first: number; size: number }> = [];
  let first = starts[0];
  let previous = starts[0];
  for (const start of [...starts.slice(1), Number.NaN]) {
    if (start === previous + 1) {
      previous = start;
      continue;
    }
    stripes.push({ first, size: previous - first + 3 });
    first = previous = start;
  }
  if (stripes[0].first !== 0 || stripes.some((stripe, k) => k && stripe.first !== stripes[k - 1].first + stripes[k - 1].size)) return mesh;
  if (stripes.reduce((sum, stripe) => sum + stripe.size, 0) !== count) return mesh;
  const size = stripes[0].size;
  if (size % 2 || size < 8 || stripes.some((stripe) => stripe.size !== size)) return mesh;
  // Along a stripe a point and the one two further are neighbours on one line: no step much longer than the rest.
  const steps = stripes.flatMap(({ first: at }) => Array.from({ length: size - 2 }, (_, i) => distance(points[at + i], points[at + i + 2])));
  const median = [...steps].sort((a, b) => a - b)[steps.length >> 1];
  if (steps.some((step) => step > median * 4)) return mesh;
  const segments = size / 2 - 1;
  let every = 1;
  while (segments % (every * 2) === 0 && segments / (every * 2) >= minSegments) every *= 2;
  if (every === 1) return mesh;
  const keep = Array.from({ length: segments / every + 1 }, (_, k) => k * every);
  const thin: Vec3[] = [];
  const strips: number[][] = [];
  for (const { first: at } of stripes) {
    const from = thin.length;
    for (const ring of keep) thin.push(points[at + ring * 2], points[at + ring * 2 + 1]);
    for (let i = from; i + 2 < thin.length; i += 1) strips.push([i, i + 1, i + 2]);
  }
  return { ...mesh, points: thin, faces: strips };
}

/** Walls of the drawings are planes with no thickness: seen edge-on they turned into a thin spike. */
export const WALL_THICKNESS = 0.2;

/**
 * A flat panel (every point within a quarter of the thickness of its plane) → a slab `thickness` thick around it: the
 * face and its copy behind, joined along the open border. Anything else comes back as it is.
 */
export function thickenPlanar(mesh: DxfMesh, thickness: number): DxfMesh {
  const { points } = mesh;
  const tris = triangles(mesh.faces);
  if (mesh.cylinder || !tris.length) return mesh;
  // The plane of the largest triangle.
  let normal: Vec3 = [0, 0, 0];
  let largest = 0;
  for (const [a, b, c] of tris) {
    const n = cross(minus(points[b], points[a]), minus(points[c], points[a]));
    const size = Math.hypot(n[0], n[1], n[2]);
    if (size > largest) {
      largest = size;
      normal = unit(n);
    }
  }
  if (!largest) return mesh;
  const origin = points[tris[0][0]];
  const off = (p: Vec3) => Math.abs(minus(p, origin).reduce((sum, value, axis) => sum + value * normal[axis], 0));
  if (points.some((p) => off(p) > thickness / 4)) return mesh;
  const half = thickness / 2;
  const front = points.map((p): Vec3 => [p[0] + normal[0] * half, p[1] + normal[1] * half, p[2] + normal[2] * half]);
  const back = points.map((p): Vec3 => [p[0] - normal[0] * half, p[1] - normal[1] * half, p[2] - normal[2] * half]);
  const n = points.length;
  const faces: number[][] = [...tris.map((tri) => [...tri]), ...tris.map(([a, b, c]) => [c + n, b + n, a + n])];
  // The border: edges of one triangle only.
  const uses = new Map<number, { a: number; b: number; count: number }>();
  for (const [a, b, c] of tris) {
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const key = Math.min(p, q) * n + Math.max(p, q);
      const known = uses.get(key);
      if (known) known.count += 1;
      else uses.set(key, { a: p, b: q, count: 1 });
    }
  }
  for (const { a, b, count } of uses.values()) if (count === 1) faces.push([a, b, b + n, a + n]);
  return { layer: mesh.layer, points: [...front, ...back], faces };
}

/** Meshes of one drawing → the CAD model (parts by layer, terrain as a grid). */
export function buildCadModel(source: DxfMesh[], { meta, layers: drawnRules, terrainCells, supports = true }: CadBuildOptions): CadModel {
  const scale = meta.scale;
  const isTerrain = (layer: string) => drawnRules[layer]?.kind === "terrain";
  // Lighter elbows (thinStrip) and walls with a thickness (thickenPlanar), before anything is measured against them.
  const drawn = source.map((mesh) => {
    if (isTerrain(mesh.layer)) return mesh;
    const kind = drawnRules[mesh.layer]?.kind;
    const light = thinStrip(mesh);
    return kind === "building" || kind === "walls" ? thickenPlanar(light, WALL_THICKNESS / scale) : light;
  });
  // Pedestals under hanging columns and joints of the pipe runs, each on a layer of its own.
  const pedestals = supports ? addedSupports(drawn, scale, isTerrain) : [];
  const joints = supports ? addedPipeJoints(drawn, scale, isTerrain, (layer) => drawnRules[layer]?.kind === "piping") : [];
  const meshes = [...drawn, ...pedestals, ...joints];
  const rules: CadBuildOptions["layers"] = {
    ...drawnRules,
    ...(pedestals.length ? { [ADDED_SUPPORTS.name]: { label: ADDED_SUPPORTS.label, kind: ADDED_SUPPORTS.kind } } : {}),
    ...(joints.length ? { [ADDED_JOINTS.name]: { label: ADDED_JOINTS.label, kind: ADDED_JOINTS.kind } } : {}),
  };
  const kindOf = (layer: string) => rules[layer]?.kind ?? "other";
  const names = Array.from(new Set(meshes.map((mesh) => mesh.layer))).sort(
    (a, b) => CAD_LAYER_KINDS.indexOf(kindOf(a)) - CAD_LAYER_KINDS.indexOf(kindOf(b)) || a.localeCompare(b),
  );
  const layers: CadLayer[] = names.map((name) => ({ name, label: rules[name]?.label ?? name, kind: kindOf(name) }));

  // Scene coordinates and triangles of every mesh; the box of everything for the new origin.
  const converted = meshes.map((mesh) => {
    const points = mesh.points.map((p) => toScene(p, scale));
    // A cylinder's numbers in the scene (a rotation and a scale: the axes stay unit, the sizes take the scale).
    const cylinder: CadCylinder | undefined = mesh.cylinder && {
      origin: toScene(mesh.cylinder.origin, scale),
      x: toScene(mesh.cylinder.x, 1),
      z: toScene(mesh.cylinder.z, 1),
      radius: mesh.cylinder.radius * scale,
      length: mesh.cylinder.length * scale,
      sides: mesh.cylinder.sides,
    };
    return { layer: names.indexOf(mesh.layer), points, cylinder, tris: triangles(mesh.faces).filter(([a, b, c]) => area([points[a], points[b], points[c]]) > 1e-10) };
  }).filter((mesh) => mesh.tris.length);
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const mesh of converted) {
    for (const tri of mesh.tris) {
      for (const index of tri) {
        for (let axis = 0; axis < 3; axis += 1) {
          min[axis] = Math.min(min[axis], mesh.points[index][axis]);
          max[axis] = Math.max(max[axis], mesh.points[index][axis]);
        }
      }
    }
  }
  const shift: Vec3 = [-(min[0] + max[0]) / 2, -min[1], -(min[2] + max[2]) / 2];
  for (const mesh of converted) {
    mesh.points = mesh.points.map(([x, y, z]) => [x + shift[0], y + shift[1], z + shift[2]]);
    if (!mesh.cylinder) continue;
    // Points from the rounded numbers the file keeps: exactly what the browser will make of them.
    const [ox, oy, oz] = mesh.cylinder.origin;
    mesh.cylinder = roundCylinder({ ...mesh.cylinder, origin: [ox + shift[0], oy + shift[1], oz + shift[2]] });
    mesh.points = cylinderPoints(mesh.cylinder);
  }

  const terrainTris: Triangle[] = [];
  const parts: Array<{ layer: number; points: Vec3[]; tris: Array<[number, number, number]>; cylinder?: CadCylinder }> = [];
  for (const mesh of converted) {
    if (layers[mesh.layer].kind === "terrain") {
      for (const [a, b, c] of mesh.tris) terrainTris.push([mesh.points[a], mesh.points[b], mesh.points[c]]);
      continue;
    }
    // A cylinder keeps its points in the order they are made in: the browser makes them, the file has its numbers only.
    if (mesh.cylinder) {
      parts.push({ layer: mesh.layer, points: mesh.points, tris: mesh.tris, cylinder: mesh.cylinder });
      continue;
    }
    // Only the vertices the triangles use; a part never needs more than 16-bit indices.
    let remap = new Map<number, number>();
    let part = { layer: mesh.layer, points: [] as Vec3[], tris: [] as Array<[number, number, number]> };
    for (const tri of mesh.tris) {
      const fresh = tri.filter((index) => !remap.has(index)).length;
      if (part.points.length + fresh > 65535) {
        parts.push(part);
        remap = new Map();
        part = { layer: mesh.layer, points: [], tris: [] };
      }
      part.tris.push(tri.map((index) => {
        const known = remap.get(index);
        if (known !== undefined) return known;
        remap.set(index, part.points.length);
        part.points.push(mesh.points[index]);
        return part.points.length - 1;
      }) as [number, number, number]);
    }
    if (part.tris.length) parts.push(part);
  }
  parts.sort((a, b) => a.layer - b.layer);

  const box = { min: [Infinity, Infinity, Infinity] as Vec3, max: [-Infinity, -Infinity, -Infinity] as Vec3 };
  const grow = (p: Vec3) => p.forEach((value, axis) => {
    box.min[axis] = Math.min(box.min[axis], value);
    box.max[axis] = Math.max(box.max[axis], value);
  });
  parts.forEach((part) => part.points.forEach(grow));
  terrainTris.forEach((tri) => tri.forEach(grow));
  // The ground under the whole site and a margin of 4 % of its larger side (at least 1.5 m) around it.
  const margin = Math.max(1.5, 0.04 * Math.max(box.max[0] - box.min[0], box.max[2] - box.min[2]));
  const terrain = terrainTris.length
    ? smoothTerrain(extendTerrain(resampleTerrain(terrainTris, terrainCells), { minX: box.min[0], maxX: box.max[0], minZ: box.min[2], maxZ: box.max[2] }, margin))
    : null;
  if (terrain) {
    grow([terrain.minX, box.min[1], terrain.minZ]);
    grow([terrain.minX + (terrain.cols - 1) * terrain.step, box.min[1], terrain.minZ + (terrain.rows - 1) * terrain.step]);
  }

  const positions = new Uint16Array(parts.reduce((sum, part) => sum + part.points.length * 3, 0));
  const indices = new Uint16Array(parts.reduce((sum, part) => sum + part.tris.length * 3, 0));
  const cadParts: CadPart[] = [];
  const edges: number[] = [];
  const step = cadStep(box);
  let vertexStart = 0;
  let indexStart = 0;
  for (const part of parts) {
    const partMin: Vec3 = [Infinity, Infinity, Infinity];
    const partMax: Vec3 = [-Infinity, -Infinity, -Infinity];
    part.points.forEach((p, index) => {
      for (let axis = 0; axis < 3; axis += 1) {
        positions[(vertexStart + index) * 3 + axis] = quantizeCoord(p[axis], box.min[axis], box.max[axis]);
        partMin[axis] = Math.min(partMin[axis], p[axis]);
        partMax[axis] = Math.max(partMax[axis], p[axis]);
      }
    });
    part.tris.forEach((tri, index) => indices.set(tri, indexStart + index * 3));
    const round = (value: number) => Math.round(value * 1000) / 1000 || 0; // no −0: the file keeps it as 0
    const outline = cadPartEdges(
      positions.subarray(vertexStart * 3, (vertexStart + part.points.length) * 3),
      step,
      indices.subarray(indexStart, indexStart + part.tris.length * 3),
    );
    cadParts.push({
      layer: part.layer,
      vertexStart,
      vertexCount: part.points.length,
      indexStart,
      indexCount: part.tris.length * 3,
      edgeStart: edges.length,
      edgeCount: outline.length,
      min: partMin.map(round) as Vec3,
      max: partMax.map(round) as Vec3,
      ...(part.cylinder ? { cylinder: part.cylinder } : {}),
    });
    edges.push(...outline);
    vertexStart += part.points.length;
    indexStart += part.tris.length * 3;
  }
  // The ground as the scene draws it (lib/cad-model/ground-mesh.ts), not cell by cell.
  const terrainTriangles = terrain ? groundMesh(groundLevel(terrain).level, terrain.cols, terrain.rows, GROUND_ERROR).triangles.length / 3 : 0;
  const used = layers.map((_, index) => cadParts.some((part) => part.layer === index) || (layers[index].kind === "terrain" && terrain !== null));
  const keep = layers.filter((_, index) => used[index]);
  const renumber = layers.map((layer) => keep.indexOf(layer));
  return {
    meta: { ...meta, triangles: indices.length / 3 + terrainTriangles },
    layers: keep,
    parts: cadParts.map((part) => ({ ...part, layer: renumber[part.layer] })),
    bounds: box,
    positions,
    indices,
    edges: Uint16Array.from(edges),
    terrain,
  };
}
