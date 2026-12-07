import * as THREE from "three";
import type { LandmarkKind } from "@/lib/almaty-model/format";
import type { Surface } from "./palettes";
import { beam, box, cylinder, dome, flat, frustum, fromTriangles, gable, lathe, onion, ovalSlab, ovalSweep, quad, type Point } from "./shapes";

/**
 * Dedicated models of Almaty landmarks for the city maquette (no React).
 * Simplified but recognisable shapes in real metres; place, size and turn come from OpenStreetMap
 * (lib/almaty-model/format.ts → Landmark). Local frame: +x — along the footprint (for buildings with a front — where
 * it looks), +z — across it, y — up from the ground at the landmark's centre. `ctx.ground(x, z)` gives the local
 * terrain height for what lies on a slope (ski jumps, the stands of Medeu).
 */

export type Piece = { geometry: THREE.BufferGeometry; surface: Surface };
export type LandmarkContext = {
  length: number;
  width: number;
  height: number;
  /** Local terrain height at a local point, m (0 at the centre). */
  ground: (x: number, z: number) => number;
  /** True when the local −x end points to the west (the cathedral's bell tower stands there). */
  westAtNegativeX: boolean;
  /** Ski jumps: see `Landmark.tracks`. */
  tracks: number[][];
};
/** A cross on a dome (thin, but the domes end with it). */
const cross = (x: number, y: number, z: number, size: number): Piece[] => [
  { geometry: box(size * 0.16, size, size * 0.16, x, y, z), surface: "accent" },
  { geometry: box(size * 0.16, size * 0.16, size * 0.62, x, y + size * 0.56, z), surface: "accent" },
];

/** A floodlight mast of a stadium. */
const mast = (x: number, z: number, height: number): Piece[] => [
  { geometry: cylinder(0.7, 1.2, height, 6, x, -4, z), surface: "steel" },
  { geometry: box(9, 5, 1.4, x, height - 5, z, Math.atan2(x, z)), surface: "light" },
];

const clampSize = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value || min));

/** The lowest and the highest ground under a flat field: the slope must not come through it, nor a gap show under it. */
function groundUnder(ctx: LandmarkContext, length: number, width: number): [number, number] {
  const levels = Array.from({ length: 169 }, (_, i) => ctx.ground(((i % 13) / 12 - 0.5) * length, (Math.floor(i / 13) / 12 - 0.5) * width));
  return [Math.min(...levels), Math.max(...levels)];
}

/** The outline of an opening with a pointed arch, looking to +x. */
function archway(width: number, height: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const half = width / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-half, 0);
  shape.lineTo(half, 0);
  shape.lineTo(half, height * 0.62);
  shape.quadraticCurveTo(half, height * 0.86, 0, height);
  shape.quadraticCurveTo(-half, height * 0.86, -half, height * 0.62);
  return new THREE.ShapeGeometry(shape, 6).rotateY(Math.PI / 2).translate(x, y, z);
}

// ---------- towers ----------

function tvTower(ctx: LandmarkContext): Piece[] {
  // Heights of the decks and radii as mapped in OpenStreetMap; the thin parts are a little thicker to stay visible.
  const h = clampSize(ctx.height, 300, 380) / 371.5;
  const pieces: Piece[] = [
    // The service building at the foot and the flared base with its six buttresses.
    { geometry: cylinder(30, 33, 9, 24, 0, -4, 0), surface: "light" },
    { geometry: cylinder(27, 27, 1.2, 24, 0, 5, 0), surface: "dark" },
    { geometry: lathe([[17, 0], [12, 12 * h], [9, 28 * h], [7.4, 46 * h]], 16, 0, 5, 0), surface: "steel" },
    { geometry: cylinder(6.3, 7.2, 130 * h, 16, 0, 46 * h, 0), surface: "light" },
    // The big deck: a glazed ring between two discs.
    { geometry: lathe([[6.5, 0], [13.5, 4 * h], [15.4, 6 * h], [15.4, 7.5 * h], [13, 7.5 * h]], 28, 0, 168 * h, 0), surface: "light" },
    { geometry: cylinder(14, 14, 4.5 * h, 28, 0, 175 * h, 0), surface: "glass" },
    { geometry: cylinder(13, 15.2, 2.6 * h, 28, 0, 179.4 * h, 0), surface: "light" },
    { geometry: cylinder(5.2, 6, 60 * h, 14, 0, 181 * h, 0), surface: "light" },
    // The upper deck.
    { geometry: lathe([[5.4, 0], [11, 4 * h], [12, 5 * h], [12, 6 * h]], 24, 0, 236 * h, 0), surface: "accent" },
    { geometry: cylinder(11.2, 11.2, 6 * h, 24, 0, 242 * h, 0), surface: "glass" },
    { geometry: cylinder(9.5, 12, 5 * h, 24, 0, 248 * h, 0), surface: "accent" },
  ];
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    pieces.push({ geometry: beam(new THREE.Vector3(Math.cos(a) * 26, 0, Math.sin(a) * 26), new THREE.Vector3(Math.cos(a) * 7, 62 * h, Math.sin(a) * 7), 1.7, 5), surface: "steel" });
  }
  for (const level of [125, 160, 214, 231]) pieces.push({ geometry: cylinder(7.8, 7.8, 1.6, 16, 0, level * h, 0), surface: "steel" });
  // The antenna in its obstruction bands.
  for (let band = 0; band < 8; band += 1) {
    const from = 253 + band * 14.8;
    const r = band < 3 ? 2.7 : 1.9 - (band - 3) * 0.2;
    pieces.push({ geometry: cylinder(r * 0.94, r, 14.8 * h, 8, 0, from * h, 0), surface: band % 2 ? "light" : "accent" });
  }
  pieces.push({ geometry: new THREE.SphereGeometry(2.4, 10, 8).translate(0, 371.5 * h, 0), surface: "accent" });
  return pieces;
}

function oldTvTower(ctx: LandmarkContext): Piece[] {
  // A square lattice tower tapering up to an antenna mast; banded like its obstruction marking.
  const h = clampSize(ctx.height, 150, 200);
  const base = clampSize(Math.min(ctx.length, ctx.width) / 2, 7, 12);
  const lattice = h * 0.84;
  const half = (y: number) => base + (1.6 - base) * Math.pow(y / lattice, 0.75);
  const corner = (k: number, y: number) => {
    const [sx, sz] = [[1, 1], [-1, 1], [-1, -1], [1, -1]][k % 4];
    return new THREE.Vector3(sx * half(y), y, sz * half(y));
  };
  const pieces: Piece[] = [];
  const levels = 8;
  for (let i = 0; i < levels; i += 1) {
    const y0 = (i / levels) * lattice;
    const y1 = ((i + 1) / levels) * lattice;
    for (let k = 0; k < 4; k += 1) {
      pieces.push({ geometry: beam(corner(k, y0), corner(k, y1), 0.9, 4), surface: i % 2 ? "accent" : "steel" });
      pieces.push({ geometry: beam(corner(k, y1), corner(k + 1, y1), 0.45, 4), surface: "steel" });
      pieces.push({ geometry: beam(corner(k, y0), corner(k + 1, y1), 0.35, 4), surface: "steel" });
      pieces.push({ geometry: beam(corner(k + 1, y0), corner(k, y1), 0.35, 4), surface: "steel" });
    }
  }
  for (const level of [0.5, 0.8]) {
    const side = half(lattice * level) * 2 + 3;
    pieces.push({ geometry: box(side, 1.2, side, 0, lattice * level, 0), surface: "light" });
  }
  pieces.push({ geometry: cylinder(0.35, 0.9, h - lattice, 6, 0, lattice, 0), surface: "accent" });
  pieces.push({ geometry: new THREE.SphereGeometry(1.4, 8, 6).translate(0, h, 0), surface: "accent" });
  return pieces;
}

// ---------- churches and mosques ----------

/** A drum with windows' shadow, an onion dome and a cross. */
function cupola(x: number, y: number, z: number, radius: number, drum: number): Piece[] {
  return [
    { geometry: cylinder(radius, radius, drum, 8, x, y, z), surface: "stone" },
    { geometry: cylinder(radius * 1.14, radius * 1.14, drum * 0.1, 8, x, y + drum * 0.92, z), surface: "light" },
    { geometry: onion(radius * 1.06, radius * 2.1, x, y + drum * 1.02, z), surface: "accent" },
    ...cross(x, y + drum + radius * 1.95, z, radius * 0.95),
  ];
}

/** Bell tower: square tiers narrowing up, an octagon, a dome and a spire. */
function bellTower(x: number, side: number, height: number): Piece[] {
  const tier = (share: number, from: number, to: number, surface: Surface = "stone"): Piece => ({ geometry: box(side * share, height * (to - from), side * share, x, height * from, 0), surface });
  return [
    tier(1, -0.04, 0.4),
    tier(1.1, 0.38, 0.4, "light"),
    { geometry: frustum([side * 1.1, side * 1.1], [side * 0.8, side * 0.8], height * 0.035, x, height * 0.4, 0), surface: "copper" },
    tier(0.78, 0.42, 0.6),
    tier(0.88, 0.58, 0.6, "light"),
    { geometry: frustum([side * 0.88, side * 0.88], [side * 0.62, side * 0.62], height * 0.03, x, height * 0.6, 0), surface: "copper" },
    { geometry: cylinder(side * 0.33, side * 0.33, height * 0.12, 8, x, height * 0.62, 0), surface: "stone" },
    { geometry: cylinder(side * 0.04, side * 0.37, height * 0.15, 8, x, height * 0.735, 0), surface: "accent" },
    { geometry: onion(side * 0.15, height * 0.07, x, height * 0.86, 0), surface: "accent" },
    ...cross(x, height * 0.92, 0, height * 0.08),
  ];
}

function cathedral(ctx: LandmarkContext): Piece[] {
  // The Ascension (Zenkov) cathedral: five onion domes over a cross-shaped church, the bell tower over the west door.
  const l = clampSize(ctx.length, 44, 58);
  const w = clampSize(ctx.width, 26, 34);
  const h = clampSize(ctx.height, 50, 58);
  const west = ctx.westAtNegativeX ? -1 : 1;
  const east = -west;
  const cx = east * l * 0.1;
  const walls = 13;
  const pieces: Piece[] = [
    { geometry: box(l * 1.04, 1.6, w * 1.06, 0, -0.8, 0), surface: "light" },
    // The nave and the arms of the cross under copper roofs.
    { geometry: box(l * 0.66, walls, w * 0.62, cx, 0, 0), surface: "stone" },
    { geometry: gable(l * 0.68, w * 0.68, 5, cx, walls, 0, "x"), surface: "copper" },
    { geometry: box(l * 0.26, walls, w, cx, 0, 0), surface: "stone" },
    { geometry: gable(l * 0.29, w * 1.03, 4.6, cx, walls, 0, "z"), surface: "copper" },
    // The altar's apse to the east.
    { geometry: cylinder(w * 0.26, w * 0.26, walls * 0.82, 14, cx + east * l * 0.33, 0, 0), surface: "stone" },
    { geometry: dome(w * 0.27, 4, cx + east * l * 0.33, walls * 0.82, 0, 14), surface: "copper" },
    ...cupola(cx, walls + 2.6, 0, 5.4, 10),
  ];
  for (const dx of [-1, 1]) {
    for (const dz of [-1, 1]) pieces.push(...cupola(cx + dx * l * 0.2, walls + 0.6, dz * w * 0.25, 2.5, 6));
  }
  // Porches of the arms and the west door.
  for (const dz of [-1, 1]) {
    pieces.push({ geometry: box(l * 0.13, 6.5, 4.6, cx, 0, dz * (w / 2 + 2)), surface: "light" });
    pieces.push({ geometry: gable(l * 0.15, 5.4, 2.4, cx, 6.5, dz * (w / 2 + 2), "z"), surface: "copper" });
  }
  const tx = west * (l / 2 - 5.2);
  pieces.push({ geometry: box(l * 0.16, walls * 0.8, w * 0.46, west * l * 0.27, 0, 0), surface: "stone" });
  pieces.push({ geometry: gable(l * 0.18, w * 0.5, 3.4, west * l * 0.27, walls * 0.8, 0, "x"), surface: "copper" });
  pieces.push(...bellTower(tx, 10.4, h));
  pieces.push({ geometry: box(4.4, 7, 7.4, west * (l / 2 + 1.8), 0, 0), surface: "light" });
  pieces.push({ geometry: gable(5, 8.4, 2.8, west * (l / 2 + 1.8), 7, 0, "x"), surface: "copper" });
  return pieces;
}

function church(ctx: LandmarkContext): Piece[] {
  // An Orthodox church with its door at +x (west): nave, arms, one or five domes and, if there is room, a bell tower.
  const l = clampSize(ctx.length, 16, 56);
  const w = clampSize(ctx.width, 10, 36);
  const walls = clampSize(w * 0.42, 6, 12);
  const hasTower = l > 24;
  const cx = hasTower ? -l * 0.12 : 0;
  const nave = hasTower ? l * 0.62 : l * 0.82;
  const r = Math.min(w, nave) * 0.17;
  const pieces: Piece[] = [
    { geometry: box(nave, walls, w * 0.66, cx, -1, 0), surface: "stone" },
    { geometry: frustum([nave * 1.04, w * 0.72], [nave * 0.5, w * 0.1], walls * 0.36, cx, walls - 1, 0), surface: "copper" },
    { geometry: box(nave * 0.42, walls, w * 0.96, cx, -1, 0), surface: "stone" },
    { geometry: gable(nave * 0.46, w, walls * 0.34, cx, walls - 1, 0, "z"), surface: "copper" },
    { geometry: cylinder(w * 0.24, w * 0.24, walls * 0.8, 12, cx - nave / 2, -1, 0), surface: "stone" },
    { geometry: dome(w * 0.25, walls * 0.3, cx - nave / 2, walls * 0.8 - 1, 0, 12), surface: "copper" },
    ...cupola(cx, walls + walls * 0.12, 0, r, r * 1.7),
  ];
  if (nave > 22) {
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) pieces.push(...cupola(cx + dx * nave * 0.28, walls - 0.6, dz * w * 0.22, r * 0.46, r * 1.2));
  }
  if (hasTower) pieces.push({ geometry: box(l * 0.24, walls * 0.72, w * 0.4, l * 0.26, -1, 0), surface: "stone" }, ...bellTower(l / 2 - w * 0.15, Math.max(5, w * 0.3), walls * 3.1));
  return pieces;
}

function minaret(x: number, z: number, height: number, radius: number): Piece[] {
  return [
    { geometry: cylinder(radius * 0.86, radius * 1.15, height * 0.72, 12, x, -1, z), surface: "light" },
    { geometry: cylinder(radius * 1.65, radius, height * 0.04, 12, x, height * 0.69, z), surface: "stone" },
    { geometry: cylinder(radius * 1.65, radius * 1.65, height * 0.015, 12, x, height * 0.73, z), surface: "stone" },
    { geometry: cylinder(radius * 0.72, radius * 0.76, height * 0.13, 12, x, height * 0.74, z), surface: "light" },
    { geometry: cylinder(0.1, radius * 1.05, height * 0.14, 12, x, height * 0.86, z), surface: "accent" },
  ];
}

function mosque(ctx: LandmarkContext): Piece[] {
  // A domed hall with a tall portal at +x and minarets at the front corners.
  const l = clampSize(ctx.length, 14, 60);
  const w = clampSize(ctx.width, 12, 60);
  const walls = clampSize(Math.sqrt(l * w) * 0.32, 6, 13);
  const r = Math.min(l, w) * 0.3;
  const hall = -l * 0.06;
  const pieces: Piece[] = [
    { geometry: box(l * 0.88, walls, w * 0.94, hall, -1, 0), surface: "stone" },
    { geometry: box(l * 0.9, 0.9, w * 0.96, hall, walls - 1, 0), surface: "light" },
    { geometry: cylinder(r * 1.02, r * 1.12, walls * 0.3, 8, hall, walls - 0.2, 0), surface: "stone" },
    { geometry: dome(r, r * 1.02, hall, walls * 1.28, 0), surface: "accent" },
    { geometry: cylinder(0.08, 0.4, r * 0.5, 6, hall, walls * 1.28 + r, 0), surface: "accent" },
    // The portal.
    { geometry: box(l * 0.12, walls * 1.36, w * 0.36, l / 2 - l * 0.06 + 0.4, -1, 0), surface: "light" },
    { geometry: archway(w * 0.22, walls * 0.95, l / 2 + 0.65, -0.4, 0), surface: "dark" },
  ];
  for (const dz of [-1, 1]) {
    for (const dx of [-1, 1]) {
      if (Math.min(l, w) > 20) pieces.push({ geometry: dome(r * 0.3, r * 0.34, hall + dx * l * 0.32, walls - 0.1, dz * w * 0.34, 14), surface: "accent" });
    }
    pieces.push(...minaret(l / 2 - l * 0.05, dz * (w / 2 - 0.6), walls * 3.1, Math.max(1.1, walls * 0.13)));
  }
  return pieces;
}

// ---------- monuments ----------

function independence(ctx: LandmarkContext): Piece[] {
  const h = clampSize(ctx.height, 24, 32);
  const pieces: Piece[] = [
    { geometry: cylinder(11, 12, 1.2, 28, 0, -0.4, 0), surface: "light" },
    { geometry: cylinder(8.4, 8.9, 1.2, 28, 0, 0.8, 0), surface: "stone" },
    { geometry: cylinder(6, 6.4, 1.3, 28, 0, 2, 0), surface: "light" },
  ];
  const stele = new THREE.CylinderGeometry(1.05, 2.1, h - 4, 4);
  stele.rotateY(Math.PI / 4);
  stele.translate(0, 3.2 + (h - 4) / 2, 0);
  pieces.push({ geometry: flat(stele), surface: "light" });
  // The Golden Warrior on the winged snow leopard.
  const top = h - 0.8;
  pieces.push({ geometry: box(4.2, 1.3, 1.4, 0.2, top, 0), surface: "accent" });
  pieces.push({ geometry: box(1.2, 1.4, 1.1, 2.4, top + 0.6, 0), surface: "accent" });
  pieces.push({ geometry: cylinder(0.3, 0.85, 3.2, 6, -0.2, top + 1.2, 0), surface: "accent" });
  for (const side of [-1, 1]) {
    pieces.push({ geometry: fromTriangles([[0.4, top + 1, side * 0.5], [-2.2, top + 3.4, side * 2.6], [-1.6, top + 1, side * 0.6]]), surface: "accent" });
  }
  // The semicircle of bronze reliefs behind the stele.
  for (let i = 0; i <= 10; i += 1) {
    const t = Math.PI * 0.1 + (i / 10) * Math.PI * 0.8;
    pieces.push({ geometry: box(6.8, 5, 1.3, Math.cos(t) * 25, -0.6, Math.sin(t) * 25, -t + Math.PI / 2), surface: i % 2 ? "copper" : "stone" });
    pieces.push({ geometry: box(7.2, 0.7, 1.8, Math.cos(t) * 25, 4.4, Math.sin(t) * 25, -t + Math.PI / 2), surface: "light" });
  }
  return pieces;
}

function memorialGlory(ctx: LandmarkContext): Piece[] {
  // The high relief of the Panfilov heroes: figures bursting out of a dark mass, the eternal flame in front (+x).
  const w = clampSize(ctx.width, 12, 18);
  const h = clampSize(ctx.height, 9, 13);
  const pieces: Piece[] = [
    { geometry: box(9, 1, w * 1.7, 0, -0.6, 0), surface: "light" },
    { geometry: box(18, 0.7, w * 0.8, 12, -0.5, 0), surface: "light" },
  ];
  for (let i = -6; i <= 6; i += 1) {
    const a = (i / 6) * 1.02;
    const tall = h * (1 - Math.abs(i) * 0.075) * (i % 2 ? 0.86 : 1);
    const foot = new THREE.Vector3(-1.2 + Math.cos(a) * 0.8, 0, Math.sin(a) * w * 0.22);
    const tip = new THREE.Vector3(1.4 + Math.cos(a) * 1.4, tall, Math.sin(a) * w * 0.66);
    pieces.push({ geometry: beam(foot, tip, i % 2 ? 1 : 1.35, 5), surface: "dark" });
    // Heads and raised arms.
    pieces.push({ geometry: new THREE.IcosahedronGeometry(0.9, 0).translate(tip.x, tip.y + 0.5, tip.z), surface: "dark" });
  }
  pieces.push({ geometry: box(3.4, h * 0.62, w * 0.82, -1.4, 0, 0), surface: "dark" });
  for (const side of [-1, 1]) {
    pieces.push({ geometry: box(2.6, h * 0.42, w * 0.34, 0.4, 0, side * w * 0.82, side * 0.35), surface: "dark" });
  }
  pieces.push({ geometry: cylinder(2.6, 3, 0.8, 5, 15, 0.1, 0), surface: "steel" });
  pieces.push({ geometry: cylinder(0.05, 0.8, 2.6, 6, 15, 0.9, 0), surface: "accent" });
  return pieces;
}

// ---------- halls ----------

function circus(ctx: LandmarkContext): Piece[] {
  // A round hall under a pleated tent roof, like a yurt.
  const r = clampSize(Math.min(ctx.length, ctx.width) / 2, 28, 40);
  const eaves = 12;
  const peak = clampSize(ctx.height, 24, 32);
  const folds = 24;
  const roof: Point[] = [];
  const edge = (i: number): Point => {
    const a = (i / (folds * 2)) * Math.PI * 2;
    const isRidge = i % 2 === 0;
    const reach = r * (isRidge ? 1.08 : 1);
    return [Math.cos(a) * reach, eaves + (isRidge ? 2.6 : -0.6), Math.sin(a) * reach];
  };
  const inner = (i: number): Point => {
    const a = (i / (folds * 2)) * Math.PI * 2;
    return [Math.cos(a) * r * 0.15, peak - 3.4 + (i % 2 === 0 ? 0.5 : 0), Math.sin(a) * r * 0.15];
  };
  for (let i = 0; i < folds * 2; i += 1) roof.push(...quad(edge(i), inner(i), inner(i + 1), edge(i + 1)));
  const pieces: Piece[] = [
    { geometry: cylinder(r * 1.2, r * 1.26, 2.4, 48, 0, -1.8, 0), surface: "light" },
    { geometry: cylinder(r * 0.92, r * 0.92, eaves, 48, 0, 0, 0), surface: "glass" },
    { geometry: fromTriangles(roof), surface: "light" },
    { geometry: cylinder(r * 0.16, r * 0.19, 3, 20, 0, peak - 3.6, 0), surface: "accent" },
    { geometry: cylinder(0.2, r * 0.17, 4, 20, 0, peak - 0.6, 0), surface: "accent" },
  ];
  for (let i = 0; i < folds; i += 1) {
    const a = (i / folds) * Math.PI * 2;
    pieces.push({ geometry: box(1.5, eaves + 1.6, 1, Math.cos(a) * r, 0, Math.sin(a) * r, -a), surface: "stone" });
  }
  return pieces;
}

function palaceRepublic(ctx: LandmarkContext): Piece[] {
  // A glass hall behind a colonnade, under a heavy roof that flares over it.
  const l = clampSize(ctx.length, 70, 124);
  const w = clampSize(ctx.width, 56, 92);
  const hall = 17;
  const pieces: Piece[] = [
    { geometry: box(l * 1.06, 5, w * 1.08, 0, -3.6, 0), surface: "light" },
    { geometry: box(l * 1.02, 1, w * 1.03, 0, 1.4, 0), surface: "stone" },
    { geometry: box(l * 0.84, hall, w * 0.82, 0, 2.4, 0), surface: "glass" },
    { geometry: frustum([l * 0.9, w * 0.88], [l * 1.03, w * 1.03], 3.4, 0, hall + 2.4, 0), surface: "stone" },
    { geometry: box(l * 1.04, 3.6, w * 1.04, 0, hall + 5.8, 0), surface: "stone" },
    { geometry: box(l * 0.96, 0.8, w * 0.95, 0, hall + 9.4, 0), surface: "dark" },
    // The hall and the stage rise over the roof.
    { geometry: frustum([l * 0.56, w * 0.6], [l * 0.5, w * 0.52], 5.6, 0, hall + 9.4, 0), surface: "copper" },
    { geometry: box(l * 0.2, 4, w * 0.4, -l * 0.13, hall + 15, 0), surface: "stone" },
  ];
  const columns = (along: number, across: number, count: number, place: (t: number, side: number) => [number, number]) => {
    for (let i = 0; i <= count; i += 1) {
      for (const side of [-1, 1]) {
        const [x, z] = place(-1 + (2 * i) / count, side);
        pieces.push({ geometry: frustum([along * 0.8, across * 0.8], [along * 1.5, across * 1.5], hall, x, 2.4, z), surface: "light" });
      }
    }
  };
  columns(1.6, 1.6, Math.round(l / 8.5), (t, side) => [t * l * 0.46, side * w * 0.47]);
  columns(1.6, 1.6, Math.round(w / 8.5), (t, side) => [side * l * 0.47, t * w * 0.46]);
  return pieces;
}

function theatre(ctx: LandmarkContext): Piece[] {
  // Foyer with tall pylons at +x, the auditorium behind it and the stage tower at the back.
  const l = clampSize(ctx.length, 34, 130);
  const w = clampSize(ctx.width, 30, 100);
  const h = ctx.height > 8 ? clampSize(ctx.height, 12, 26) : clampSize(Math.sqrt(l * w) * 0.22, 13, 20);
  const front = l / 2;
  const foyer = clampSize(l * 0.2, 8, 20);
  const pieces: Piece[] = [
    { geometry: box(l * 0.99, 3, w * 0.99, 0, -2.4, 0), surface: "light" },
    { geometry: box(l - foyer, h * 0.82, w * 0.92, -foyer / 2, 0.6, 0), surface: "stone" },
    { geometry: box(l - foyer + 1.2, 1, w * 0.92 + 1.2, -foyer / 2, h * 0.82 + 0.4, 0), surface: "light" },
    { geometry: box(foyer, h * 0.86, w * 0.78, front - foyer / 2 - 2.4, 0.6, 0), surface: "glass" },
    { geometry: box(foyer + 4.4, h * 0.15, w * 0.88, front - foyer / 2 - 1, h * 0.86, 0), surface: "stone" },
    { geometry: box(foyer + 5, 0.8, w * 0.9, front - foyer / 2 - 1, h * 1.01, 0), surface: "light" },
    // The stage tower and the roof over the auditorium.
    { geometry: box(l * 0.22, h * 1.5, w * 0.48, -l * 0.24, 0, 0), surface: "stone" },
    { geometry: box(l * 0.235, 1, w * 0.5, -l * 0.24, h * 1.5, 0), surface: "copper" },
    { geometry: frustum([l * 0.34, w * 0.66], [l * 0.26, w * 0.5], h * 0.24, l * 0.06, h * 0.86, 0), surface: "copper" },
  ];
  const pylons = Math.max(5, Math.round(w / 8.5));
  for (let i = 0; i <= pylons; i += 1) {
    const z = -w * 0.42 + (i / pylons) * w * 0.84;
    pieces.push({ geometry: box(2, h * 0.88, 1.5, front - 0.9, 0.4, z), surface: "light" });
  }
  for (let step = 0; step < 3; step += 1) pieces.push({ geometry: box(2.4, 1.2 - step * 0.4, w * 0.84, front + 1.6 + step * 2, -0.6, 0), surface: "light" });
  return pieces;
}

// ---------- façades of the buildings drawn from OpenStreetMap ----------

/** A colonnade in front of a wall. The wall is at x = 0 and looks to +x, z runs along it. */
function colonnade(width: number, height: number, count: number): Piece[] {
  const depth = 5.4;
  const shaft = height * 0.72;
  const floor = 1.3;
  const top = floor + shaft + 1.7;
  const pieces: Piece[] = [
    { geometry: box(depth + 2, floor + 2, width + 4, depth / 2 + 0.6, -2, 0), surface: "light" },
    // Architrave and frieze, a wide cornice, a low attic.
    { geometry: box(depth + 0.4, height * 0.12, width + 0.6, depth / 2, top, 0), surface: "stone" },
    { geometry: box(depth + 2.4, 1, width + 2.8, depth / 2 + 0.2, top + height * 0.12, 0), surface: "light" },
    { geometry: box(depth - 0.6, Math.max(1.2, height - top - height * 0.12), width - 1, depth / 2 - 0.3, top + height * 0.12 + 1, 0), surface: "stone" },
  ];
  for (let step = 0; step < 3; step += 1) pieces.push({ geometry: box(1.7, floor * (0.75 - step * 0.25) + 2, width + 2, depth + 2.4 + step * 1.6, -2, 0), surface: "light" });
  for (let i = 0; i < count; i += 1) {
    const z = ((i + 0.5) / count - 0.5) * width;
    const x = depth - 0.9;
    pieces.push(
      { geometry: box(2.3, 0.8, 2.3, x, floor, z), surface: "light" },
      { geometry: cylinder(0.8, 0.98, shaft, 12, x, floor + 0.8, z), surface: "light" },
      { geometry: frustum([1.7, 1.7], [2.5, 2.5], 0.95, x, floor + shaft + 0.8, z), surface: "light" },
    );
  }
  return pieces;
}

/** A portal as high as the building: a light plate with tall arches. The frame is the same as of the colonnade. */
function portal(width: number, height: number, count: number): Piece[] {
  const depth = 2.6;
  const bay = width / count;
  const pieces: Piece[] = [
    { geometry: box(depth, height + 2, width, depth / 2, -2, 0), surface: "light" },
    { geometry: box(depth + 1.8, 1.1, width + 2, depth / 2 + 0.2, height, 0), surface: "stone" },
    { geometry: box(depth, 1.4, width - 1.6, depth / 2, height + 1.1, 0), surface: "light" },
  ];
  for (let step = 0; step < 3; step += 1) pieces.push({ geometry: box(1.7, 1.1 - step * 0.35 + 2, width + 1, depth + 0.8 + step * 1.6, -2, 0), surface: "light" });
  for (let i = 0; i < count; i += 1) {
    const z = ((i + 0.5) / count - 0.5) * width;
    pieces.push({ geometry: archway(bay * 0.66, height * 0.86, depth + 0.12, 0.9, z), surface: "dark" });
    // Slender columns between the arches.
    if (i > 0) pieces.push({ geometry: cylinder(0.55, 0.65, height * 0.8, 8, depth + 0.5, 0.9, z - bay / 2), surface: "stone" });
  }
  return pieces;
}

/**
 * OpenStreetMap has the walls of these buildings, but not their best-known façades. The middle of the façade in metres
 * from the landmark's middle (x — east, z — south) and where it looks, degrees: 90 — south, −90 — north.
 */
const FACADES: Record<string, { x: number; z: number; look: number; build: () => Piece[] }> = {
  opera: { x: -6.7, z: -58, look: -94.7, build: () => colonnade(30, 19, 6) },
  kbtu: { x: 5.7, z: 59, look: 84.3, build: () => colonnade(56, 24, 12) },
  academy: { x: 7.6, z: 74.2, look: 84.8, build: () => portal(28.5, 15.4, 3) },
};

/** The façade of a building drawn from its outline: metres from the middle of the landmark, not enlarged. */
export function facadePieces(id: string): Piece[] {
  const facade = FACADES[id];
  if (!facade) return [];
  const pieces = facade.build();
  for (const piece of pieces) piece.geometry.rotateY((-facade.look * Math.PI) / 180).translate(facade.x, 0, facade.z);
  return pieces;
}

// ---------- sport ----------

function stadium(ctx: LandmarkContext): Piece[] {
  const l = clampSize(ctx.length, 180, 250);
  const w = clampSize(ctx.width, 140, 200);
  // The field with its running track; the stands follow it and grow to the long sides.
  const track = { length: l * 0.66, width: w * 0.46 };
  const gap = (w - track.width) / 2;
  const h = clampSize(ctx.height, 16, 24);
  // The field is level and the city is not: it stands on the highest ground under it.
  const lift = groundUnder(ctx, track.length, track.width)[1] + 1;
  const foot = groundUnder(ctx, l, w)[0] - lift - 3;
  const pieces: Piece[] = [
    { geometry: ovalSlab(track.length, track.width, 3, -5, 5.4), surface: "stone" },
    { geometry: ovalSlab(track.length * 0.92, track.width * 0.8, 0, 0.4, 0.35), surface: "green" },
    { geometry: ovalSweep(track.length, track.width, [[gap, foot], [gap, h], [gap - 3, h], [4, 2], [4, -4]]), surface: "light" },
  ];
  for (let row = 1; row < 5; row += 1) {
    const at = 4 + ((gap - 7) * row) / 5;
    const y = 2 + ((h - 2) * row) / 5;
    pieces.push({ geometry: ovalSweep(track.length, track.width, [[at + 1.6, y + 0.9], [at, y + 0.9], [at, y - 0.6]]), surface: row % 2 ? "steel" : "stone" });
  }
  // The roof over the west stand.
  pieces.push({ geometry: box(track.length * 0.8, 1.4, gap * 0.62, 0, h + 7, -(w / 2 - gap * 0.3)), surface: "copper" });
  for (let i = -4; i <= 4; i += 1) pieces.push({ geometry: box(1, 8, 1, (i / 4) * track.length * 0.38, h - 0.6, -(w / 2 - 3)), surface: "steel" });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) pieces.push(...mast(sx * l * 0.44, sz * w * 0.42, 48));
  for (const piece of pieces) piece.geometry.translate(0, lift, 0);
  return pieces;
}

function medeu(ctx: LandmarkContext): Piece[] {
  // The rink by its ice (OpenStreetMap): the stands wrap it like a horseshoe, the main building closes the north-west end.
  const l = clampSize(ctx.length, 150, 200);
  const w = clampSize(ctx.width, 60, 90);
  const west = ctx.westAtNegativeX ? -1 : 1;
  const isOpen = (x: number) => x * west > l * 0.36;
  const pieces: Piece[] = [
    { geometry: ovalSlab(l, w, 33, -14, 14.4), surface: "light" },
    { geometry: ovalSlab(l, w, 1.5, 0.4, 0.5), surface: "ice" },
    { geometry: ovalSlab(l, w, -13, 0.9, 0.25), surface: "light" },
    { geometry: ovalSlab(l, w, -15, 0.9, 0.4), surface: "ice" },
    // The rim of the track.
    { geometry: ovalSweep(l, w, [[1.4, 0.4], [1.4, 2], [2.6, 2], [2.6, 0.4]]), surface: "accent" },
  ];
  // Stepped stands with an arcade behind them.
  const rows = 6;
  for (let row = 0; row < rows; row += 1) {
    const at = 7 + row * 3.6;
    const y = 2.4 + row * 2.3;
    pieces.push({ geometry: ovalSweep(l, w, [[at, 0.4], [at, y], [at + 3.6, y], [at + 3.6, 0.4]], (x) => !isOpen(x)), surface: row % 2 ? "stone" : "light" });
  }
  const back = 7 + rows * 3.6;
  const top = 2.4 + rows * 2.3;
  pieces.push({ geometry: ovalSweep(l, w, [[back, 0], [back, top + 3], [back + 4.5, top + 3], [back + 4.5, -10]], (x) => !isOpen(x)), surface: "stone" });
  pieces.push({ geometry: ovalSweep(l, w, [[back - 1, top + 3], [back - 1, top + 4.2], [back + 6, top + 4.2], [back + 6, top + 3]], (x) => !isOpen(x)), surface: "copper" });
  // The main building across the end, with tall piers.
  const bx = west * (l / 2 + 22);
  pieces.push({ geometry: box(20, 17, w * 1.16, bx, -1, 0), surface: "glass" });
  pieces.push({ geometry: box(24, 3, w * 1.26, bx, 16, 0), surface: "stone" });
  pieces.push({ geometry: box(12, 8, w * 0.44, bx, 19, 0), surface: "stone" });
  for (let i = -6; i <= 6; i += 1) {
    for (const side of [-1, 1]) pieces.push({ geometry: box(1.8, 17, 2, bx + side * 10.6, -1, (i / 6) * w * 0.57), surface: "light" });
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) pieces.push(...mast(sx * l * 0.36, sz * (w / 2 + 40), 52));
  // A little above the terrace, whose surface is only as even as the terrain grid.
  for (const piece of pieces) piece.geometry.translate(0, 2, 0);
  return pieces;
}

function skiJumps(ctx: LandmarkContext): Piece[] {
  // Five hills side by side, K-125 to K-20, each from its tower down to the outrun. The profile is the real one
  // (take-off, steep landing slope, a curve into the flat), set on the terrain and walled down to it.
  const pieces: Piece[] = [];
  for (const [k, x0, z0, x1, z1, x2, z2] of ctx.tracks) {
    const rise = 0.46 * k;
    const curve = (t: number) => rise * Math.pow(1 - t, 1.45);
    const endY = ctx.ground(x2, z2) + 0.6;
    // The take-off is high enough for the whole inrun to clear the slope under it.
    const clear = Math.max(...Array.from({ length: 13 }, (_, i) => ctx.ground(x0 + ((x1 - x0) * i) / 12, z0 + ((z1 - z0) * i) / 12) + 2.4 - curve(i / 12)));
    const edgeY = Math.max(endY + 0.5 * k, ctx.ground(x1, z1) + 0.03 * k, clear);
    const drop = edgeY - endY;
    const inrun = Math.hypot(x1 - x0, z1 - z0);
    const dx = (x1 - x0) / inrun;
    const dz = (z1 - z0) / inrun;
    const wide = 2.2 + k * 0.028;

    // Inrun: steep at the top, levelling out to the take-off; a deck on piers.
    const deck = (t: number) => ({ x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t, y: edgeY + curve(t) });
    const triangles: Point[] = [];
    const rails: Point[] = [];
    const steps = 12;
    for (let i = 0; i < steps; i += 1) {
      const a = deck(i / steps);
      const b = deck((i + 1) / steps);
      const side = (p: { x: number; y: number; z: number }, offset: number, lift: number): Point => [p.x - dz * offset, p.y + lift, p.z + dx * offset];
      triangles.push(...quad(side(a, -wide, 0), side(a, wide, 0), side(b, wide, 0), side(b, -wide, 0)));
      for (const s of [-1, 1]) {
        rails.push(...quad(side(a, s * wide, -1.6), side(a, s * wide, 1.3), side(b, s * wide, 1.3), side(b, s * wide, -1.6)));
      }
      triangles.push(...quad(side(a, wide, -1.6), side(a, -wide, -1.6), side(b, -wide, -1.6), side(b, wide, -1.6)));
    }
    pieces.push({ geometry: fromTriangles(triangles), surface: "light" }, { geometry: fromTriangles(rails), surface: "accent" });
    const piers = Math.max(1, Math.round(inrun / 22));
    for (let i = 1; i <= piers; i += 1) {
      const p = deck(i / (piers + 1));
      const foot = ctx.ground(p.x, p.z) - 2;
      if (p.y - foot < 3) continue;
      for (const s of [-1, 1]) pieces.push({ geometry: beam(new THREE.Vector3(p.x - dz * wide * 1.5 * s, foot, p.z + dx * wide * 1.5 * s), new THREE.Vector3(p.x - dz * wide * 0.7 * s, p.y - 1.4, p.z + dx * wide * 0.7 * s), 0.5 + k * 0.004, 4), surface: "steel" });
    }
    // The start tower.
    const top = deck(0);
    const base = ctx.ground(x0, z0) - 3;
    const side = 4 + k * 0.045;
    pieces.push({ geometry: box(side, top.y - base + 3, side, x0 - dx * side * 0.55, base, z0 - dz * side * 0.55, -Math.atan2(dz, dx)), surface: "stone" });
    if (k >= 60) {
      pieces.push({ geometry: box(side * 1.5, 4.4, side * 1.7, x0 - dx * side * 0.5, top.y + 1.6, z0 - dz * side * 0.5, -Math.atan2(dz, dx)), surface: "glass" });
      pieces.push({ geometry: box(side * 1.7, 1, side * 1.9, x0 - dx * side * 0.5, top.y + 6, z0 - dz * side * 0.5, -Math.atan2(dz, dx)), surface: "accent" });
    }

    // Landing hill: convex under the take-off, steepest in the middle, flat at the end.
    const run = Math.hypot(x2 - x1, z2 - z1);
    const ux = (x2 - x1) / run;
    const uz = (z2 - z1) / run;
    const hill: Point[] = [];
    const walls: Point[] = [];
    const slope = 22;
    const row = (i: number) => {
      const t = i / slope;
      const x = x1 + (x2 - x1) * t;
      const z = z1 + (z2 - z1) * t;
      const s = t < 0.12 ? 0.5 * (t / 0.12) ** 2 * 0.09 : 0.045 + 0.955 * (1 - Math.pow(1 - (t - 0.12) / 0.88, 1.9));
      const half = (3 + k * 0.03) * (1 + t * 1.7);
      const floor = Math.max(ctx.ground(x - uz * half, z + ux * half), ctx.ground(x + uz * half, z - ux * half), ctx.ground(x, z)) + 0.5;
      const y = Math.max(edgeY - 2.2 - k * 0.012 - (drop - 2.2 - k * 0.012) * s, floor);
      const at = (offset: number, height: number): Point => [x - uz * offset, height, z + ux * offset];
      return { left: at(-half, y), right: at(half, y), leftFoot: at(-half * 1.18, ctx.ground(x + uz * half, z - ux * half) - 2), rightFoot: at(half * 1.18, ctx.ground(x - uz * half, z + ux * half) - 2) };
    };
    for (let i = 0; i < slope; i += 1) {
      const a = row(i);
      const b = row(i + 1);
      hill.push(...quad(a.left, a.right, b.right, b.left));
      walls.push(...quad(a.leftFoot, a.left, b.left, b.leftFoot), ...quad(a.right, a.rightFoot, b.rightFoot, b.right));
    }
    const first = row(0);
    walls.push(...quad(first.leftFoot, first.rightFoot, first.right, first.left));
    pieces.push({ geometry: fromTriangles(hill), surface: "ice" }, { geometry: fromTriangles(walls), surface: "green" });
    // The table under the edge of the take-off.
    const tableFoot = ctx.ground(x1, z1) - 2;
    pieces.push({ geometry: box(5 + k * 0.03, Math.max(2, edgeY - 0.6 - tableFoot), wide * 2.6, x1 - dx * 2.6, tableFoot, z1 - dz * 2.6, -Math.atan2(dz, dx)), surface: "stone" });
    // The K-point line across the hill.
    if (k >= 60) {
      const mark = row(Math.round(slope * 0.46));
      const lift = (p: Point, along: number): Point => [p[0] + ux * along, p[1] + 0.5, p[2] + uz * along];
      pieces.push({ geometry: fromTriangles(quad(lift(mark.left, 0), lift(mark.right, 0), lift(mark.right, 2.6), lift(mark.left, 2.6))), surface: "accent" });
    }
  }
  return pieces;
}

const BUILDERS: Record<Exclude<LandmarkKind, "building">, (ctx: LandmarkContext) => Piece[]> = {
  "tv-tower": tvTower,
  "old-tv-tower": oldTvTower,
  cathedral,
  church,
  mosque,
  independence,
  "memorial-glory": memorialGlory,
  circus,
  "palace-republic": palaceRepublic,
  theatre,
  stadium,
  medeu,
  sunkar: skiJumps,
};

/** Pieces of a dedicated model; buildings drawn from OpenStreetMap parts have none (see footprints.ts). */
export const landmarkPieces = (kind: LandmarkKind, ctx: LandmarkContext): Piece[] => (kind === "building" ? [] : BUILDERS[kind](ctx));
