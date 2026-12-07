/**
 * The ground of a CAD model with only the triangles its shape needs. The height grid of a site (lib/cad-model/format.ts,
 * 216 × 224 points 24 cm apart on the plant site) drawn cell by cell is 96 000 triangles — two thirds of the model — on
 * ground that is nearly flat. A right-triangulated irregular network (RTIN, the scheme of Mapbox's «Martini»): the grid
 * is split into right triangles halving down to the cells, and a triangle is split only where its middle point is more
 * than `maxError` metres off the straight line between its corners. Flat ground keeps a few large triangles, slopes
 * and break lines keep the small ones; no point of the grid is more than `maxError` from the surface drawn.
 *
 * Pure, no Three.js: unit-tested in tests/unit/cad-scene.test.ts, used by components/cad-scene/scene.ts (to draw) and
 * lib/cad-model/dxf.ts (to count the triangles the model shows).
 */

import { CAD_HOLE, type CadTerrain } from "@/lib/cad-model/format";

/** The ground drawn no more than this far off its grid, metres: below what the eye or the 0.5 m contours show. */
export const GROUND_ERROR = 0.01;

/**
 * Heights in metres, evened out twice by a 3 × 3 binomial filter: the file keeps them to the centimetre, and on nearly
 * flat ground those 1 cm terraces showed as stair-stepped lines of light and shade. Holes take the lowest height.
 */
export function groundLevel({ cols, rows, heights }: CadTerrain): { level: Float32Array; low: number; high: number } {
  let low = Infinity;
  let high = -Infinity;
  heights.forEach((value) => {
    if (value === CAD_HOLE) return;
    low = Math.min(low, value / 100);
    high = Math.max(high, value / 100);
  });
  if (low > high) low = high = 0;
  let level = Float32Array.from(heights, (value) => (value === CAD_HOLE ? low : value / 100));
  for (let pass = 0; pass < 2; pass += 1) {
    const next = Float32Array.from(level);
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
            if (ii < 0 || jj < 0 || ii >= cols || jj >= rows || heights[jj * cols + ii] === CAD_HOLE) continue;
            const w = (di ? 1 : 2) * (dj ? 1 : 2);
            sum += level[jj * cols + ii] * w;
            weight += w;
          }
        }
        next[k] = sum / weight;
      }
    }
    level = next;
  }
  return { level, low, high };
}

export type GroundMesh = {
  /** Grid coordinates of each vertex (column, row; fractional), and its height. */
  column: Float32Array;
  row: Float32Array;
  height: Float32Array;
  /** Three vertices each, counter-clockwise seen from above. */
  triangles: Uint32Array;
};

/** Bilinear height of the grid at fractional column/row. */
function sample(level: ArrayLike<number>, cols: number, rows: number, column: number, row: number): number {
  const x0 = Math.min(cols - 2, Math.max(0, Math.floor(column)));
  const z0 = Math.min(rows - 2, Math.max(0, Math.floor(row)));
  const fx = Math.min(1, Math.max(0, column - x0));
  const fz = Math.min(1, Math.max(0, row - z0));
  const at = (x: number, z: number) => level[z * cols + x];
  const top = at(x0, z0) * (1 - fx) + at(x0 + 1, z0) * fx;
  const bottom = at(x0, z0 + 1) * (1 - fx) + at(x0 + 1, z0 + 1) * fx;
  return top * (1 - fz) + bottom * fz;
}

/** `level` — heights in metres, `cols × rows`, row by row. */
export function groundMesh(level: ArrayLike<number>, cols: number, rows: number, maxError: number): GroundMesh {
  // RTIN works on a square of 2^k + 1 points: the grid is resampled onto the smallest one at least as fine.
  const tile = 2 ** Math.ceil(Math.log2(Math.max(cols, rows, 3) - 1));
  const size = tile + 1;
  const stepColumn = (cols - 1) / tile;
  const stepRow = (rows - 1) / tile;
  const grid = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) grid[y * size + x] = sample(level, cols, rows, x * stepColumn, y * stepRow);
  }

  // The error of every triangle at its hypotenuse's middle, children before parents: a parent is as far off as the
  // worst of its children, so a split never hides a larger error below.
  const triangleCount = tile * tile * 2 - 2;
  const parentCount = triangleCount - tile * tile;
  const errors = new Float32Array(size * size);
  for (let i = triangleCount - 1; i >= 0; i -= 1) {
    // Triangle `i`: its hypotenuse a–b, walked down from the two halves of the square by the bits of its id.
    let id = i + 2;
    let ax = 0;
    let ay = 0;
    let bx = 0;
    let by = 0;
    let cx = 0;
    let cy = 0;
    if (id & 1) {
      bx = by = cx = tile;
    } else {
      ax = ay = cy = tile;
    }
    while ((id >>= 1) > 1) {
      const mx = (ax + bx) >> 1;
      const my = (ay + by) >> 1;
      if (id & 1) {
        bx = ax;
        by = ay;
        ax = cx;
        ay = cy;
      } else {
        ax = bx;
        ay = by;
        bx = cx;
        by = cy;
      }
      cx = mx;
      cy = my;
    }
    const mx = (ax + bx) >> 1;
    const my = (ay + by) >> 1;
    const middle = my * size + mx;
    let error = Math.abs((grid[ay * size + ax] + grid[by * size + bx]) / 2 - grid[middle]);
    if (i < parentCount) {
      const rx = mx + my - ay;
      const ry = my + ax - mx;
      error = Math.max(error, errors[((ay + ry) >> 1) * size + ((ax + rx) >> 1)], errors[((by + ry) >> 1) * size + ((bx + rx) >> 1)]);
    }
    errors[middle] = Math.max(errors[middle], error);
  }

  // The mesh: split while the error is over the limit; each grid point once.
  const index = new Int32Array(size * size).fill(-1);
  const column: number[] = [];
  const row: number[] = [];
  const height: number[] = [];
  const triangles: number[] = [];
  const vertex = (x: number, y: number) => {
    const k = y * size + x;
    if (index[k] < 0) {
      index[k] = height.length;
      column.push(x * stepColumn);
      row.push(y * stepRow);
      height.push(grid[k]);
    }
    return index[k];
  };
  const split = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => {
    const mx = (ax + bx) >> 1;
    const my = (ay + by) >> 1;
    if (Math.abs(ax - cx) + Math.abs(ay - cy) > 1 && errors[my * size + mx] > maxError) {
      split(cx, cy, ax, ay, mx, my);
      split(bx, by, cx, cy, mx, my);
    } else {
      triangles.push(vertex(ax, ay), vertex(bx, by), vertex(cx, cy));
    }
  };
  split(0, 0, tile, tile, tile, 0);
  split(tile, tile, 0, 0, 0, tile);
  return { column: Float32Array.from(column), row: Float32Array.from(row), height: Float32Array.from(height), triangles: Uint32Array.from(triangles) };
}
