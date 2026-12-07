/**
 * The outline edges of a CAD part, worked out when the model is built (scripts/build-cad-model.ts) instead of in the
 * browser: THREE.EdgesGeometry over 40 000 triangles took ~0.2 s of the page's main thread on every visit.
 *
 * Same rule as THREE.EdgesGeometry, so the drawing does not change: vertices at the same place are one vertex; an edge
 * is drawn where the two faces on it meet at `angle` degrees or more, and where it has one face only (an open border,
 * or a neighbour wound the other way). No DOM, no Three.js: works in Node and in unit tests.
 */

export const CAD_EDGE_ANGLE = 30;

/**
 * Edge pairs (local vertex indices) of one part. `quantized` — the part's x, y, z per vertex on the 0–65535 grid of
 * the model's box, `step` — metres per grid unit on each axis (to measure angles in metres), `indices` — its triangles.
 */
export function cadPartEdges(quantized: ArrayLike<number>, step: readonly [number, number, number], indices: ArrayLike<number>, angle = CAD_EDGE_ANGLE): number[] {
  const count = quantized.length / 3;
  // One representative vertex per place: the first one there.
  const placeOf = new Map<number, number>();
  const same = new Uint32Array(count);
  for (let v = 0; v < count; v += 1) {
    const key = (quantized[v * 3] * 65536 + quantized[v * 3 + 1]) * 65536 + quantized[v * 3 + 2];
    const first = placeOf.get(key);
    if (first === undefined) placeOf.set(key, v);
    same[v] = first ?? v;
  }
  const limit = Math.cos((angle * Math.PI) / 180);
  const at = (v: number, axis: number) => quantized[v * 3 + axis] * step[axis];
  // A directed edge a→b of a face waits for its neighbour's b→a.
  const open = new Map<number, { a: number; b: number; nx: number; ny: number; nz: number }>();
  const out: number[] = [];
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const corner = [same[indices[t]], same[indices[t + 1]], same[indices[t + 2]]];
    if (corner[0] === corner[1] || corner[1] === corner[2] || corner[2] === corner[0]) continue;
    const [p, q, r] = corner;
    const ux = at(q, 0) - at(p, 0);
    const uy = at(q, 1) - at(p, 1);
    const uz = at(q, 2) - at(p, 2);
    const wx = at(r, 0) - at(p, 0);
    const wy = at(r, 1) - at(p, 1);
    const wz = at(r, 2) - at(p, 2);
    let nx = uy * wz - uz * wy;
    let ny = uz * wx - ux * wz;
    let nz = ux * wy - uy * wx;
    const length = Math.hypot(nx, ny, nz);
    if (length === 0) continue;
    nx /= length;
    ny /= length;
    nz /= length;
    for (let k = 0; k < 3; k += 1) {
      const a = corner[k];
      const b = corner[(k + 1) % 3];
      const back = open.get(b * 65536 + a);
      if (back) {
        if (nx * back.nx + ny * back.ny + nz * back.nz <= limit) out.push(a, b);
        open.delete(b * 65536 + a);
      } else if (!open.has(a * 65536 + b)) {
        open.set(a * 65536 + b, { a, b, nx, ny, nz });
      }
    }
  }
  for (const { a, b } of open.values()) out.push(a, b);
  return out;
}
