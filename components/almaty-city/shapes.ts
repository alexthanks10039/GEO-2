import * as THREE from "three";

/**
 * Simple solids for the maquette's dedicated models, in metres. The bottom stands at `y`; bodies with few sides get
 * flat normals, round ones smooth. Every function returns a new geometry (SurfaceMesh.add disposes it).
 */

export type Point = [number, number, number];

/** Face normals instead of smooth ones: for bodies with few sides. */
export function flat(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const source = geometry.index ? geometry.toNonIndexed() : geometry;
  if (source !== geometry) geometry.dispose();
  source.computeVertexNormals();
  return source;
}

export function fromTriangles(triangles: Point[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(triangles.flat(), 3));
  geometry.computeVertexNormals();
  return geometry;
}

export const quad = (a: Point, b: Point, c: Point, d: Point): Point[] => [a, b, c, a, c, d];

export function box(sx: number, sy: number, sz: number, x: number, y: number, z: number, rotationY = 0): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(sx, sy, sz);
  geometry.translate(0, sy / 2, 0);
  if (rotationY) geometry.rotateY(rotationY);
  geometry.translate(x, y, z);
  return geometry;
}

export function cylinder(rTop: number, rBottom: number, height: number, segments: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(rTop, rBottom, height, segments);
  geometry.translate(x, y + height / 2, z);
  return segments <= 8 ? flat(geometry) : geometry;
}

/** A beam (thin prism) between two points. */
export function beam(from: THREE.Vector3, to: THREE.Vector3, radius: number, segments = 6): THREE.BufferGeometry {
  const length = from.distanceTo(to);
  const geometry = new THREE.CylinderGeometry(radius, radius, length, segments);
  geometry.translate(0, length / 2, 0);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
  geometry.translate(from.x, from.y, from.z);
  return flat(geometry);
}

export function lathe(profile: Array<[number, number]>, segments: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const geometry = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(Math.max(0.001, r), h)), segments);
  geometry.translate(x, y, z);
  return segments <= 8 ? flat(geometry) : geometry;
}

/** Onion dome: bulges past its drum, then a sharp tip. */
export function onion(radius: number, height: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const profile = Array.from({ length: 15 }, (_, i): [number, number] => {
    const t = i / 14;
    const bulge = Math.sin(Math.min(1, t * 1.35) * Math.PI) * 0.32 + 1;
    return [radius * bulge * Math.pow(1 - t, 0.85), t * height];
  });
  return lathe(profile, 18, x, y, z);
}

export function dome(radius: number, height: number, x: number, y: number, z: number, segments = 28): THREE.BufferGeometry {
  const profile = Array.from({ length: 11 }, (_, i): [number, number] => {
    const a = (i / 10) * (Math.PI / 2);
    return [radius * Math.cos(a), height * Math.sin(a)];
  });
  return lathe(profile, segments, x, y, z);
}

/** A rectangular body whose top differs from its bottom: hipped roofs, flared cornices, tapering towers. */
export function frustum(bottom: [number, number], top: [number, number], height: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const ring = ([l, w]: [number, number], h: number): Point[] => [[x - l / 2, h, z - w / 2], [x - l / 2, h, z + w / 2], [x + l / 2, h, z + w / 2], [x + l / 2, h, z - w / 2]];
  const low = ring(bottom, y);
  const high = ring(top, y + height);
  const triangles: Point[] = [...quad(high[0], high[1], high[2], high[3]), ...quad(low[3], low[2], low[1], low[0])];
  for (let i = 0; i < 4; i += 1) {
    const n = (i + 1) % 4;
    triangles.push(...quad(low[i], low[n], high[n], high[i]));
  }
  return fromTriangles(triangles);
}

/** A gabled roof: the ridge along x (`along`) or along z. */
export function gable(length: number, width: number, height: number, x: number, y: number, z: number, along: "x" | "z" = "x"): THREE.BufferGeometry {
  const l = length / 2;
  const w = width / 2;
  const [a, b, c, d]: Point[] = [[x - l, y, z - w], [x + l, y, z - w], [x + l, y, z + w], [x - l, y, z + w]];
  if (along === "x") {
    const p: Point = [x - l, y + height, z];
    const q: Point = [x + l, y + height, z];
    return fromTriangles([...quad(b, a, p, q), ...quad(d, c, q, p), a, d, p, c, b, q]);
  }
  const p: Point = [x, y + height, z - w];
  const q: Point = [x, y + height, z + w];
  return fromTriangles([...quad(a, d, q, p), ...quad(c, b, p, q), b, a, p, d, c, q]);
}

/** The outline of a running track or an ice oval: two straights and two half-circles, `offset` outside it. */
function oval(length: number, width: number, offset: number, segments = 40): Array<[number, number]> {
  const r = width / 2 + offset;
  const straight = (length - width) / 2;
  return Array.from({ length: segments }, (_, i): [number, number] => {
    const a = (i / segments) * Math.PI * 2;
    return [Math.cos(a) * r + (Math.cos(a) >= 0 ? straight : -straight), Math.sin(a) * r];
  });
}

/**
 * Sweeps a cross-section (offset from the oval, height) around an oval: stands, rims, banks. `keep` leaves openings;
 * their ends are closed with the section (it must be convex).
 */
export function ovalSweep(length: number, width: number, section: Array<[number, number]>, keep: (x: number, z: number) => boolean = () => true): THREE.BufferGeometry {
  const rings = section.map(([offset, height]) => oval(length, width, offset).map(([x, z]): Point => [x, height, z]));
  const triangles: Point[] = [];
  const count = rings[0].length;
  const kept = rings[0].map((a, i) => {
    const b = rings[0][(i + 1) % count];
    return keep((a[0] + b[0]) / 2, (a[2] + b[2]) / 2);
  });
  const close = (i: number) => {
    for (let k = 1; k + 1 < rings.length; k += 1) triangles.push(rings[0][i], rings[k][i], rings[k + 1][i]);
  };
  for (let i = 0; i < count; i += 1) {
    if (!kept[i]) continue;
    const n = (i + 1) % count;
    for (let k = 0; k + 1 < rings.length; k += 1) triangles.push(...quad(rings[k][i], rings[k + 1][i], rings[k + 1][n], rings[k][n]));
    if (!kept[(i + count - 1) % count]) close(i);
    if (!kept[n]) close(n);
  }
  return fromTriangles(triangles);
}

/** A flat oval slab with its side. */
export function ovalSlab(length: number, width: number, offset: number, y: number, thickness: number): THREE.BufferGeometry {
  const ring = oval(length, width, offset);
  const triangles: Point[] = [];
  ring.forEach(([x, z], i) => {
    const [nx, nz] = ring[(i + 1) % ring.length];
    triangles.push([0, y + thickness, 0], [nx, y + thickness, nz], [x, y + thickness, z]);
    triangles.push(...quad([x, y, z], [x, y + thickness, z], [nx, y + thickness, nz], [nx, y, nz]));
  });
  return fromTriangles(triangles);
}
