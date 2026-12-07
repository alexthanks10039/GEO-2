import type { Vec3 } from "@/lib/cad-model/format";

/**
 * Shapes a CAD model keeps as a few numbers instead of vertices: a closed cylinder — a straight pipe from a circle
 * with a thickness, a collar or a blind flange the build adds (lib/cad-model/dxf.ts). The build and the browser make
 * its points with this one function from the same rounded numbers, so they agree to the last bit; 20 sides × 4 rings
 * of a pipe are 80 vertices (480 bytes), its numbers a dozen. No DOM, no Three.js.
 */

/** Scene metres: the centre of the near end, two unit axes across (x) and along (z) the cylinder, its size. */
export type CadCylinder = { origin: Vec3; x: Vec3; z: Vec3; radius: number; length: number; sides: number };

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: Vec3): Vec3 => {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
};
// `|| 0`: no −0 (the file keeps it as 0, and the build must make the points from what the file keeps).
const round = (value: number, step: number) => Math.round(value / step) * step || 0;

/** To 0.1 mm and to a millionth of the axes: the numbers the file keeps, so the build makes the points from them too. */
export function roundCylinder(shape: CadCylinder): CadCylinder {
  const at = (v: Vec3, step: number) => v.map((value) => round(value, step)) as Vec3;
  return { origin: at(shape.origin, 1e-4), x: at(unit(shape.x), 1e-6), z: at(unit(shape.z), 1e-6), radius: round(shape.radius, 1e-5), length: round(shape.length, 1e-5), sides: shape.sides };
}

/**
 * The points: rings at the near and the far end for the side, then their copies for the two end caps (the caps have
 * their own points, so a smooth-shaded pipe gets no dark ring at its rim). The order of `cylinderFaces`.
 */
export function cylinderPoints({ origin, x, z, radius, length, sides }: CadCylinder): Vec3[] {
  const y = unit(cross(z, x));
  const ring = (level: number) =>
    Array.from({ length: sides }, (_, k): Vec3 => {
      const angle = (k / sides) * Math.PI * 2;
      const u = radius * Math.cos(angle);
      const v = radius * Math.sin(angle);
      return [origin[0] + u * x[0] + v * y[0] + level * z[0], origin[1] + u * x[1] + v * y[1] + level * z[1], origin[2] + u * x[2] + v * y[2] + level * z[2]];
    });
  return [...ring(0), ...ring(length), ...ring(0), ...ring(length)];
}

/** The side as quads and both ends as polygons, facing out for a positive length. */
export function cylinderFaces(sides: number, length: number): number[][] {
  const faces: number[][] = [];
  for (let k = 0; k < sides; k += 1) {
    const next = (k + 1) % sides;
    faces.push([k, next, sides + next, sides + k]);
  }
  faces.push(Array.from({ length: sides }, (_, k) => 3 * sides - 1 - k), Array.from({ length: sides }, (_, k) => 3 * sides + k));
  // A negative length mirrors the cylinder, so the faces turn back.
  return length > 0 ? faces : faces.map((face) => [...face].reverse());
}
