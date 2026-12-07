import * as THREE from "three";
import { BUILDING_KIND, ROOF, TONE, shapePoints, type CityModel } from "@/lib/almaty-model/format";
import { surfaceOfTone } from "./palettes";
import { FACADE, kindPaint, surfacePaint, type Paint, type SurfaceMesh, type Vec } from "./surface-mesh";

/**
 * Buildings drawn from their outlines: walls, roofs (Simple 3D Buildings shapes) and, for cultural buildings, the
 * details that make them readable at this size — domes with finials, the crown of the hotel «Казахстан».
 * Parts of one building (`group`) stand on one ground level and are enlarged together around its middle.
 */

/** Heights of ordinary buildings are doubled, so the city has relief at the size of a page. */
export const BUILDING_EXAGGERATION = 2;
const CULTURAL_UP = 1.75;

type Ring = Array<[number, number]>;
type RidgeFrame = { cx: number; cz: number; ax: number; az: number; halfLength: number; halfWidth: number };

/**
 * The rectangle a ridge roof sits on: aligned with the footprint's longest edge, the ridge along its long side.
 * `null` when the footprint is not close to a rectangle — such a roof would hang over the walls.
 */
function ridgeFrame(ring: Ring, area: number): RidgeFrame | null {
  let ux = 1;
  let uz = 0;
  let longest = 0;
  ring.forEach((a, index) => {
    const b = ring[(index + 1) % ring.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length > longest) {
      longest = length;
      ux = (b[0] - a[0]) / length;
      uz = (b[1] - a[1]) / length;
    }
  });
  if (!longest) return null;
  let u0 = Infinity;
  let u1 = -Infinity;
  let w0 = Infinity;
  let w1 = -Infinity;
  for (const [x, z] of ring) {
    const u = x * ux + z * uz;
    const w = z * ux - x * uz;
    u0 = Math.min(u0, u);
    u1 = Math.max(u1, u);
    w0 = Math.min(w0, w);
    w1 = Math.max(w1, w);
  }
  if (area < 0.8 * (u1 - u0) * (w1 - w0)) return null;
  const u = (u0 + u1) / 2;
  const w = (w0 + w1) / 2;
  const along = (u1 - u0) / 2;
  const across = (w1 - w0) / 2;
  const centre = { cx: u * ux - w * uz, cz: u * uz + w * ux };
  return along >= across
    ? { ...centre, ax: ux, az: uz, halfLength: along, halfWidth: across }
    : { ...centre, ax: -uz, az: ux, halfLength: across, halfWidth: along };
}

type Draw = { mesh: SurfaceMesh; ground: number; tint: number };

/** A gabled, hipped or round roof between the wall top and the ridge. */
function ridgeRoof({ mesh, ground, tint }: Draw, frame: RidgeFrame, roof: number, wallTop: number, ridge: number, paint: Paint, wall: Paint) {
  const { cx, cz, ax, az, halfLength: l, halfWidth: w } = frame;
  const at = (along: number, across: number, y: number): Vec => [cx + ax * along - az * across, y, cz + az * along + ax * across];
  const triangle = (a: Vec, b: Vec, c: Vec, colour = paint) => mesh.triangle(a, b, c, colour, ground, tint);
  if (roof === ROOF.round) {
    // A barrel vault: an arc across the building, closed at both ends.
    const steps = 10;
    const arc = (k: number) => {
      const t = Math.PI * (k / steps);
      return { across: -w * Math.cos(t), y: wallTop + (ridge - wallTop) * Math.sin(t) };
    };
    for (let k = 0; k < steps; k += 1) {
      const a = arc(k);
      const b = arc(k + 1);
      triangle(at(-l, a.across, a.y), at(l, a.across, a.y), at(l, b.across, b.y));
      triangle(at(-l, a.across, a.y), at(l, b.across, b.y), at(-l, b.across, b.y));
      for (const end of [-l, l]) triangle(at(end, 0, wallTop), at(end, a.across, a.y), at(end, b.across, b.y), wall);
    }
    return;
  }
  // Gabled: the ridge runs wall to wall; hipped: it stops half a width before the ends (a point on a square).
  const r = roof === ROOF.hipped ? Math.max(0, l - w) : l;
  for (const side of [-w, w]) {
    triangle(at(-l, side, wallTop), at(l, side, wallTop), at(r, 0, ridge));
    if (r > 0) triangle(at(-l, side, wallTop), at(r, 0, ridge), at(-r, 0, ridge));
  }
  for (const end of [-1, 1]) triangle(at(end * l, -w, wallTop), at(end * l, w, wallTop), at(end * r, 0, ridge), roof === ROOF.hipped ? paint : wall);
}

/** A body of revolution with smooth normals: domes, onions, finials. `profile` — radius and height from the axis foot. */
function revolve({ mesh, ground, tint }: Draw, profile: Array<[number, number]>, segments: number, x: number, y: number, z: number, paint: Paint) {
  const normals = profile.map((_, k) => {
    const [r0, h0] = profile[Math.max(0, k - 1)];
    const [r1, h1] = profile[Math.min(profile.length - 1, k + 1)];
    const length = Math.hypot(h1 - h0, r1 - r0) || 1;
    return [(h1 - h0) / length, (r0 - r1) / length] as const;
  });
  const point = (k: number, s: number): Vec => {
    const a = (s / segments) * Math.PI * 2;
    return [x + Math.cos(a) * profile[k][0], y + profile[k][1], z + Math.sin(a) * profile[k][0]];
  };
  const normal = (k: number, s: number): Vec => {
    const a = (s / segments) * Math.PI * 2;
    return [Math.cos(a) * normals[k][0], normals[k][1], Math.sin(a) * normals[k][0]];
  };
  // Wound counter-clockwise from outside: the stored normals point out on the front side.
  for (let k = 0; k + 1 < profile.length; k += 1) {
    for (let s = 0; s < segments; s += 1) {
      mesh.smoothTriangle([point(k, s), point(k + 1, s), point(k + 1, s + 1)], [normal(k, s), normal(k + 1, s), normal(k + 1, s + 1)], paint, ground, tint);
      mesh.smoothTriangle([point(k, s), point(k + 1, s + 1), point(k, s + 1)], [normal(k, s), normal(k + 1, s + 1), normal(k, s + 1)], paint, ground, tint);
    }
  }
}

/** The outer outline of any polygon (Andrew's monotone chain). */
function convexHull(points: Ring): Ring {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Ring) => {
    const chain: Ring = [];
    for (const p of list) {
      while (chain.length > 1) {
        const a = chain[chain.length - 2];
        const b = chain[chain.length - 1];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        chain.pop();
      }
      chain.push(p);
    }
    return chain.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** The hotel's signature: golden petals leaning out around the top of the tower, evenly spaced, with gaps between them. */
function crown({ mesh, ground, tint }: Draw, outline: Ring, cx: number, cz: number, bottom: number, top: number, paint: Paint) {
  // OpenStreetMap has the crown as a thin folded band: its outer outline carries the petals.
  const ring = convexHull(outline);
  const sides = ring.map((a, index) => ({ a, b: ring[(index + 1) % ring.length] })).map(({ a, b }) => ({ a, b, length: Math.hypot(b[0] - a[0], b[1] - a[1]) }));
  const around = sides.reduce((sum, side) => sum + side.length, 0);
  const count = Math.max(12, Math.round(around / 3.9));
  const half = (around / count) * 0.35;
  const lean = (top - bottom) * 0.17;
  const pointAt = (distance: number): [number, number] => {
    let left = ((distance % around) + around) % around;
    for (const { a, b, length } of sides) {
      if (left <= length) return [a[0] + ((b[0] - a[0]) * left) / (length || 1), a[1] + ((b[1] - a[1]) * left) / (length || 1)];
      left -= length;
    }
    return ring[0];
  };
  for (let k = 0; k < count; k += 1) {
    const at = (k / count) * around;
    const [x, z] = pointAt(at);
    // The direction over a wide stretch of the outline: no jumps at its corners.
    const before = pointAt(at - 6);
    const after = pointAt(at + 6);
    const run = Math.hypot(after[0] - before[0], after[1] - before[1]) || 1;
    const dx = (after[0] - before[0]) / run;
    const dz = (after[1] - before[1]) / run;
    const side = (x - cx) * dz - (z - cz) * dx > 0 ? 1 : -1;
    const ox = dz * side;
    const oz = -dx * side;
    // A petal: narrow at the foot, wide in the middle, pointed at the top.
    const section = (share: number, width: number): [Vec, Vec, Vec, Vec] => {
      const y = bottom + (top - bottom) * share;
      const out = 0.8 + lean * share * share;
      const corner = (along: number, depth: number): Vec => [x + dx * along + ox * (out + depth), y, z + dz * along + oz * (out + depth)];
      return [corner(-width, 0.55), corner(width, 0.55), corner(width, -0.55), corner(-width, -0.55)];
    };
    const levels = [section(0, half * 0.8), section(0.6, half), section(0.86, half * 0.82), section(1.06, 0.12)];
    for (let level = 0; level + 1 < levels.length; level += 1) {
      const low = levels[level];
      const high = levels[level + 1];
      for (let face = 0; face < 4; face += 1) {
        const n = (face + 1) % 4;
        mesh.triangle(low[face], low[n], high[n], paint, ground, tint);
        mesh.triangle(low[face], high[n], high[face], paint, ground, tint);
      }
    }
  }
}

/** A bar along a wall: from `from` to `to` metres of its length, `out` metres deep, between two heights. */
function bar({ mesh, ground, tint }: Draw, a: readonly [number, number], b: readonly [number, number], from: number, to: number, out: number, bottom: number, top: number, paint: Paint) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const dx = (b[0] - a[0]) / length;
  const dz = (b[1] - a[1]) / length;
  const at = (along: number, depth: number, y: number): Vec => [a[0] + dx * along + dz * depth, y, a[1] + dz * along - dx * depth];
  const quad = (p: Vec, q: Vec, r: Vec, s: Vec) => {
    mesh.triangle(p, r, q, paint, ground, tint);
    mesh.triangle(p, s, r, paint, ground, tint);
  };
  quad(at(from, out, bottom), at(to, out, bottom), at(to, out, top), at(from, out, top));
  quad(at(from, out, top), at(to, out, top), at(to, 0, top), at(from, 0, top));
  quad(at(from, 0, bottom), at(to, 0, bottom), at(to, out, bottom), at(from, out, bottom));
  quad(at(from, 0, bottom), at(from, out, bottom), at(from, out, top), at(from, 0, top));
  quad(at(to, out, bottom), at(to, 0, bottom), at(to, 0, top), at(to, out, top));
}

/**
 * Relief of a monumental façade: a base course, pilasters between the windows and a cornice. Real buildings of the
 * 1930s–1980s in Almaty have all three; OpenStreetMap has only their walls.
 */
function dressWall(draw: Draw, a: readonly [number, number], b: readonly [number, number], bottom: number, top: number, paint: Paint, trim: Paint) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const tall = top - bottom;
  if (length < 6 || tall < 10) return;
  bar(draw, a, b, -0.9, length + 0.9, 0.95, top - 1.5, top + 0.35, trim);
  if (tall > 16) bar(draw, a, b, -0.5, length + 0.5, 0.55, bottom, draw.ground + 3.4, paint);
  if (length < 15) return;
  // The windows are whole cells of the façade texture: pilasters stand between every second pair.
  const cells = Math.max(1, Math.round((length / FACADE.u) * 8));
  const cell = length / cells;
  for (let k = cells % 2 ? 1 : 2; k < cells; k += 2) bar(draw, a, b, k * cell - 0.55, k * cell + 0.55, 0.6, bottom, top - 1.5, paint);
}

type Group = { x0: number; x1: number; z0: number; z1: number; ground: number; across: number; up: number };

/** A drawn building of several parts: its middle and ground, how much it is enlarged, and the box around it. */
export type DrawnGroup = { x: number; z: number; ground: number; across: number; up: number; box: THREE.Box3 };

/**
 * Writes every footprint of the model into one of two meshes: ordinary buildings and cultural ones (floodlit at night).
 * Returns the buildings of several parts by their group number, for the camera and the colonnades. In steps (slices.ts).
 */
export function* buildFootprints(model: CityModel, groundAt: (x: number, z: number) => number, ordinary: SurfaceMesh, cultural: SurfaceMesh): Generator<void, Map<number, DrawnGroup>> {
  const { footprints: fp, meta } = model;
  const isCultural = (f: number) => fp.kind[f] === BUILDING_KIND.cultural || fp.kind[f] === BUILDING_KIND.landmark;
  const ringOf = (f: number): Ring => shapePoints(fp, f, meta.extent);

  const groups = new Map<number, Group>();
  for (let f = 0; f < fp.kind.length; f += 1) {
    if (!fp.group[f]) continue;
    const group = groups.get(fp.group[f]) ?? { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity, ground: Infinity, across: 1, up: BUILDING_EXAGGERATION };
    for (const [x, z] of ringOf(f)) {
      group.x0 = Math.min(group.x0, x);
      group.x1 = Math.max(group.x1, x);
      group.z0 = Math.min(group.z0, z);
      group.z1 = Math.max(group.z1, z);
      group.ground = Math.min(group.ground, groundAt(x, z));
    }
    if (isCultural(f)) {
      // Cultural buildings are a little larger than life: small ones up to a third, big ones by some ten metres a side.
      const half = Math.hypot(group.x1 - group.x0, group.z1 - group.z0) / 2;
      group.across = 1 + 0.34 * Math.min(1, 28 / Math.max(1, half));
      group.up = CULTURAL_UP;
    }
    groups.set(fp.group[f], group);
  }

  const drawn = new Map<number, DrawnGroup>();
  for (const [id, { x0, x1, z0, z1, ground, across, up }] of groups) drawn.set(id, { x: (x0 + x1) / 2, z: (z0 + z1) / 2, ground, across, up, box: new THREE.Box3() });
  for (let f = 0; f < fp.kind.length; f += 1) {
    if (fp.count[f] < 3) continue;
    yield;
    const isDetailed = isCultural(f);
    const mesh = isDetailed ? cultural : ordinary;
    const group = drawn.get(fp.group[f]);
    let ring = ringOf(f);
    let ground = group?.ground ?? Infinity;
    const up = group?.up ?? BUILDING_EXAGGERATION;
    if (group && group.across > 1) ring = ring.map(([x, z]): [number, number] => [group.x + (x - group.x) * group.across, group.z + (z - group.z) * group.across]);
    if (!group) for (const [x, z] of ring) ground = Math.min(ground, groundAt(x, z));
    const first = mesh.size;

    // The winding tells where the outside is.
    const contour = ring.map(([x, z]) => new THREE.Vector2(x, z));
    const signed = THREE.ShapeUtils.area(contour);
    if (signed < 0) {
      ring.reverse();
      contour.reverse();
    }
    const area = Math.abs(signed);
    const n = ring.length;
    const cx = ring.reduce((sum, p) => sum + p[0], 0) / n;
    const cz = ring.reduce((sum, p) => sum + p[1], 0) / n;

    const height = fp.height[f] / 10;
    const minHeight = fp.minHeight[f] / 10;
    let roof = fp.roof[f];
    const isRidged = roof === ROOF.gabled || roof === ROOF.hipped || roof === ROOF.round;
    const frame = isRidged ? ridgeFrame(ring, area) : null;
    // A gable or a vault needs a rectangle to sit on; over an irregular outline the building is flat, at full height.
    if (isRidged && !frame && roof !== ROOF.hipped) roof = ROOF.flat;
    const roofHeight = roof === ROOF.flat ? 0 : fp.roofHeight[f] / 10;
    const bottom = minHeight > 0.5 ? ground + minHeight * up : ground - 1.2;
    const wallTop = ground + (height - roofHeight) * up;
    const roofTop = wallTop + roofHeight * up;

    const wallTone = fp.tone[f] & 15;
    const roofTone = fp.tone[f] >> 4;
    const wallPaint = isDetailed ? surfacePaint(surfaceOfTone(wallTone)) : kindPaint(wallTone === TONE.glass ? BUILDING_KIND.glass : fp.kind[f]);
    const roofPaint = isDetailed ? surfacePaint(surfaceOfTone(roofTone)) : kindPaint(fp.kind[f]);
    // Neighbouring buildings differ a little; one building does not.
    const seed = group ? group.x * 3.1 + group.z : cx * 3.1 + cz;
    const tint = isDetailed ? 1 : 0.95 + 0.08 * (Math.abs(Math.sin(seed) * 43758.5453) % 1);
    const draw: Draw = { mesh, ground, tint };
    const isDressed = isDetailed && (wallTone === TONE.plain || wallTone === TONE.light) && height < 45 && area > 260;

    if (isDetailed && wallTone === TONE.accent && minHeight > 60) {
      crown(draw, ring, cx, cz, bottom, wallTop, wallPaint);
    } else {
      // A courtyard is joined to the outer ring by a cut: the two walls of the cut are inside the building, skip them.
      const point = ([x, z]: [number, number]) => `${x.toFixed(2)},${z.toFixed(2)}`;
      const names = fp.count[f] > 7 ? ring.map(point) : [];
      const edges = new Set(new Set(names).size < names.length ? names.map((name, v) => `${name},${names[(v + 1) % n]}`) : []);
      const upperFloor = minHeight > 0.5;
      for (let v = 0; v < n; v += 1) {
        const a = ring[v];
        const b = ring[(v + 1) % n];
        if (edges.size && edges.has(`${names[(v + 1) % n]},${names[v]}`)) continue;
        mesh.wall(a, b, bottom, wallTop, wallPaint, upperFloor ? ground - 8 : ground, tint);
        if (isDressed) dressWall(draw, a, b, bottom, wallTop, wallPaint, surfacePaint(wallTone === TONE.light ? "stone" : "light"));
      }
    }
    const contourTriangles = THREE.ShapeUtils.triangulateShape(contour, []);
    for (const [a, b, c] of contourTriangles) {
      const corner = (index: number, y: number): Vec => [ring[index][0], y, ring[index][1]];
      mesh.triangle(corner(a, wallTop), corner(c, wallTop), corner(b, wallTop), roof === ROOF.dome || roof === ROOF.onion ? wallPaint : roofPaint, ground - 24, tint);
      if (minHeight > 0.5) mesh.triangle(corner(a, bottom), corner(b, bottom), corner(c, bottom), wallPaint, ground, tint * 0.8);
    }
    if (roofHeight > 0.3) {
      if (frame) ridgeRoof({ ...draw, ground: ground - 24 }, frame, roof, wallTop, roofTop, roofPaint, wallPaint);
      else if (roof === ROOF.dome || roof === ROOF.onion) {
        const r = Math.sqrt(area / Math.PI) * 1.02;
        const steps = 9;
        const profile = Array.from({ length: steps + 1 }, (_, k): [number, number] => {
          const t = k / steps;
          if (roof === ROOF.onion) return [r * (1 + Math.sin(Math.min(1, t * 1.35) * Math.PI) * 0.3) * Math.pow(1 - t, 0.85), t * (roofTop - wallTop)];
          return [r * Math.cos((t * Math.PI) / 2), Math.sin((t * Math.PI) / 2) * (roofTop - wallTop)];
        });
        const dome: Draw = { ...draw, ground: ground - 24 };
        revolve(dome, profile, r > 8 ? 32 : 16, cx, wallTop, cz, roofPaint);
        if (isDetailed && r > 1.4) {
          // A finial over the dome: a thin spire with a ball.
          const tall = Math.min(9, 1.6 + r * 0.42);
          revolve(dome, [[0.22, -0.4], [0.16, tall * 0.45], [0.62, tall * 0.55], [0.62, tall * 0.68], [0.12, tall * 0.78], [0.02, tall]], 6, cx, roofTop, cz, surfacePaint("accent"));
        }
      } else {
        // Pyramids, cones, and a hipped roof over an irregular outline: a tent over the middle.
        for (let v = 0; v < n; v += 1) {
          const a = ring[v];
          const b = ring[(v + 1) % n];
          mesh.triangle([a[0], wallTop, a[1]], [cx, roofTop, cz], [b[0], wallTop, b[1]], roofPaint, ground - 24, tint);
        }
      }
    }

    if (group) mesh.bounds(first, mesh.size, group.box);
  }
  return drawn;
}
