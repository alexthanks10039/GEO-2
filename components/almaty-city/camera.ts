/**
 * Camera maths of the Almaty maquette (no Three.js): a view is a target on the model, the distance to it and the
 * height of the camera over the horizon; the azimuth is kept apart, because it turns all the time.
 */

export type View = { x: number; y: number; z: number; distance: number; elevation: number };

/** The maquette as a body of revolution: at `r` from its axis the highest (or lowest) point of any side is `y`. */
export type Silhouette = Array<{ r: number; y: number }>;

/** Share of the canvas the maquette may take: the rest is air around it. */
const FILL = 0.97;

/**
 * The closest view that holds the whole turning maquette, with the same air above and below it.
 * `tan` — tangents of half the field of view, vertical and horizontal.
 */
export function wholeView(silhouette: Silhouette, elevation: number, tan: { vertical: number; horizontal: number }): View {
  const sin = Math.sin(elevation);
  const cos = Math.cos(elevation);
  const sides = 48;
  const points = silhouette.flatMap(({ r, y }) =>
    Array.from({ length: sides }, (_, k) => {
      const a = (k / sides) * Math.PI * 2;
      return { x: Math.sin(a) * r, y, z: Math.cos(a) * r };
    }),
  );
  let low = -10;
  let high = 10;
  let distance = 0;
  for (let step = 0; step < 24; step += 1) {
    const target = (low + high) / 2;
    distance = 0;
    for (const { x, y, z } of points) {
      const nearer = sin * (y - target) + cos * z;
      const up = cos * (y - target) - sin * z;
      distance = Math.max(distance, nearer + Math.max(Math.abs(x) / tan.horizontal, Math.abs(up) / tan.vertical) / FILL);
    }
    let top = -Infinity;
    let bottom = Infinity;
    for (const { y, z } of points) {
      const share = (cos * (y - target) - sin * z) / (distance - sin * (y - target) - cos * z);
      top = Math.max(top, share);
      bottom = Math.min(bottom, share);
    }
    // The model is high in the frame: look higher.
    if (top + bottom > 0) low = target;
    else high = target;
  }
  return { x: 0, y: (low + high) / 2, z: 0, distance, elevation };
}
