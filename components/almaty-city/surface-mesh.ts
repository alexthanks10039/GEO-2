import * as THREE from "three";
import { SURFACES, type Palette, type Surface } from "./palettes";

/**
 * One mesh made of many buildings: triangles with a paint (surface or building kind) and a height above the ground.
 * Colours are computed per theme — walls are darker near the ground by day and floodlit from below at night — so a
 * theme change repaints the same geometry.
 */

export type Vec = readonly [number, number, number];
export type Paint = number;

export const surfacePaint = (surface: Surface): Paint => SURFACES.indexOf(surface);
export const kindPaint = (kind: number): Paint => 32 + kind;

/** Walls are shaded over this height above the ground, m of the model. */
const SHADE_HEIGHT = 24;
/** Size of the façade texture (8 × 8 windows) on a wall, m of the model: windows 3.6 m apart, storeys 3.3 m × 2. */
export const FACADE = { u: 28.8, v: 52.8 };

const NO_WINDOWS: readonly [number, number] = [0, 0];

export class SurfaceMesh {
  readonly geometry = new THREE.BufferGeometry();
  private positions: number[] = [];
  private normals: number[] = [];
  private uvs: number[] = [];
  private paints: number[] = [];
  private lifts: number[] = [];
  private tints: number[] = [];
  /** The same three after `finish`, compact: they stay for repainting. */
  private look: { paints: Uint8Array; lifts: Float32Array; tints: Float32Array } | null = null;

  /** Vertices so far: the range between two calls is one building (see `bounds`). */
  get size() {
    return this.paints.length;
  }

  private vertex(p: Vec, n: Vec, uv: readonly [number, number], paint: Paint, ground: number, tint: number) {
    this.positions.push(p[0], p[1], p[2]);
    this.normals.push(n[0], n[1], n[2]);
    this.uvs.push(uv[0], uv[1]);
    this.paints.push(paint);
    this.lifts.push(Math.min(1, Math.max(0, (p[1] - ground) / SHADE_HEIGHT)));
    this.tints.push(tint);
  }

  /** A flat triangle without windows (roofs, caps). */
  triangle(a: Vec, b: Vec, c: Vec, paint: Paint, ground: number, tint = 1) {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz) || 1;
    const normal: Vec = [nx / length, ny / length, nz / length];
    for (const p of [a, b, c]) this.vertex(p, normal, NO_WINDOWS, paint, ground, tint);
  }

  /** A triangle with its own normals (domes). */
  smoothTriangle(points: readonly [Vec, Vec, Vec], normals: readonly [Vec, Vec, Vec], paint: Paint, ground: number, tint = 1) {
    points.forEach((p, index) => this.vertex(p, normals[index], NO_WINDOWS, paint, ground, tint));
  }

  /**
   * A vertical wall from `a` to `b` (x, z) between two heights, with windows when it is big enough for them.
   * Looking from above with north (−z) up, the outside is on the left of a → b: the rings with a positive area in x, z.
   */
  wall(a: readonly [number, number], b: readonly [number, number], bottom: number, top: number, paint: Paint, ground: number, tint = 1) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 0.02 || top - bottom < 0.02) return;
    const normal: Vec = [(b[1] - a[1]) / length, 0, (a[0] - b[0]) / length];
    const hasWindows = length > 4 && top - bottom > 5;
    // Whole windows and storeys only: the façade is stretched a little to fit them.
    const columns = Math.max(1, Math.round((length / FACADE.u) * 8)) / 8;
    const rows = Math.max(1, Math.round(((top - bottom) / FACADE.v) * 8)) / 8;
    const offset = Math.round(Math.abs(a[0] * 3.7 + a[1] * 1.3)) / 8;
    const uv = (u: number, y: number): readonly [number, number] => (hasWindows ? [offset + u * columns, y === top ? rows : 0] : NO_WINDOWS);
    const p0: Vec = [a[0], bottom, a[1]];
    const p1: Vec = [b[0], bottom, b[1]];
    const p2: Vec = [b[0], top, b[1]];
    const p3: Vec = [a[0], top, a[1]];
    // Wound so that the front side looks out, like the normal: the material draws both sides and flips the back one.
    const corners: Array<[Vec, number, number]> = [[p0, 0, bottom], [p2, 1, top], [p1, 1, bottom], [p0, 0, bottom], [p3, 0, top], [p2, 1, top]];
    for (const [p, u, y] of corners) this.vertex(p, normal, uv(u, y), paint, ground, tint);
  }

  /** A ready geometry (dedicated landmark models), in metres of the maquette; it is disposed. */
  add(geometry: THREE.BufferGeometry, paint: Paint, ground: (x: number, z: number) => number) {
    const source = geometry.index ? geometry.toNonIndexed() : geometry;
    if (!source.getAttribute("normal")) source.computeVertexNormals();
    const position = source.getAttribute("position");
    const normal = source.getAttribute("normal");
    for (let i = 0; i < position.count; i += 1) {
      const x = position.getX(i);
      const z = position.getZ(i);
      this.vertex([x, position.getY(i), z], [normal.getX(i), normal.getY(i), normal.getZ(i)], NO_WINDOWS, paint, ground(x, z), 1);
    }
    if (source !== geometry) source.dispose();
    geometry.dispose();
  }

  /** Bounding box of the vertices from `from` to `to`, m of the maquette. Only before `finish`. */
  bounds(from: number, to: number, box = new THREE.Box3()): THREE.Box3 {
    const point = new THREE.Vector3();
    for (let i = from; i < to; i += 1) box.expandByPoint(point.fromArray(this.positions, i * 3));
    return box;
  }

  finish(palette: Palette, night: boolean, floodlit: boolean): THREE.BufferGeometry {
    this.geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    this.geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    this.geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    this.geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(this.positions.length), 3));
    this.look = { paints: Uint8Array.from(this.paints), lifts: Float32Array.from(this.lifts), tints: Float32Array.from(this.tints) };
    for (const key of ["positions", "normals", "uvs", "paints", "lifts", "tints"] as const) this[key] = [];
    this.paint(palette, night, floodlit);
    return this.geometry;
  }

  paint(palette: Palette, night: boolean, floodlit: boolean) {
    if (!this.look) return;
    const { paints, lifts, tints } = this.look;
    const colours = new Map<Paint, THREE.Color>();
    const colourOf = (paint: Paint) => {
      let colour = colours.get(paint);
      if (!colour) {
        colour = new THREE.Color(paint >= 32 ? palette.buildings[paint - 32] : palette.surfaces[SURFACES[paint]]);
        colours.set(paint, colour);
      }
      return colour;
    };
    const attribute = this.geometry.getAttribute("color") as THREE.BufferAttribute;
    const array = attribute.array as Float32Array;
    for (let i = 0; i < paints.length; i += 1) {
      const colour = colourOf(paints[i]);
      const lift = lifts[i];
      const shade = (night && floodlit ? 1.12 - 0.3 * lift : 0.66 + 0.34 * Math.sqrt(lift)) * tints[i];
      array[i * 3] = colour.r * shade;
      array[i * 3 + 1] = colour.g * shade;
      array[i * 3 + 2] = colour.b * shade;
    }
    attribute.needsUpdate = true;
  }
}

/** Façade textures: windows a little darker than the wall, and the same windows lit at night (some of them). */
export function createFacadeTextures(): { windows: THREE.CanvasTexture; lights: THREE.CanvasTexture } {
  const cell = 32;
  const size = cell * 8;
  const draw = (background: string, window: (index: number) => string | null) => {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (context) {
      context.fillStyle = background;
      context.fillRect(0, 0, size, size);
      for (let index = 0; index < 64; index += 1) {
        const fill = window(index);
        if (!fill) continue;
        context.fillStyle = fill;
        context.fillRect((index % 8) * cell + 7, Math.floor(index / 8) * cell + 7, cell - 14, cell - 13);
      }
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    return texture;
  };
  const noise = (index: number) => Math.abs(Math.sin(index * 91.7 + 13.1) * 43758.5453) % 1;
  const warm = ["#ffe2a0", "#ffd27a", "#fff0c9", "#ffc76a"];
  return {
    windows: draw("#ffffff", () => "#cfd4ce"),
    lights: draw("#000000", (index) => (noise(index) < 0.34 ? warm[index % warm.length] : null)),
  };
}
