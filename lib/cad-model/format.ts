/**
 * CAD model of the 3D preview (components/cad-scene) — binary format, shared by the build script and the site.
 *
 * A model is a set of parts (one CAD object each: a beam, a pipe run, a building) grouped by CAD layer, plus an
 * optional terrain resampled to a height grid. Coordinates are metres, y up, the middle of the model at x = z = 0 and
 * its lowest point at y = 0. Positions are quantised to 16 bits over the model's box (under 3 mm for 150 m).
 *
 * File: "CADM" · uint32 version · uint32 header length · header JSON (UTF-8) · zero padding to 8 bytes · sections,
 * each aligned to 8 bytes (offsets in the header are from the start of the file), gzip- and brotli-compressed on disk.
 * Version 2: positions are stored as differences from the previous vertex of the part (zigzag, per axis), which
 * shrinks the compressed file; a cylinder part (a pipe, a collar) keeps no positions at all, only its numbers
 * (`CadPart.cylinder`, lib/cad-model/shapes.ts), and the reader makes its points; the outline edges of every part are
 * worked out at build time (lib/cad-model/edges.ts).
 * No DOM or Node APIs here: works in the browser, in Node and in unit tests.
 */

import { cylinderPoints, type CadCylinder } from "@/lib/cad-model/shapes";

export const CAD_MAGIC = "CADM";
export const CAD_VERSION = 2;

/**
 * What a layer is: drives its colour, its shading and its place in the assembly. «foundation» — pedestals and
 * footings, including the ones the build adds under columns that stand above the ground (lib/cad-model/dxf.ts).
 */
export const CAD_LAYER_KINDS = ["terrain", "foundation", "building", "walls", "steel", "equipment", "piping", "other"] as const;
export type CadLayerKind = (typeof CAD_LAYER_KINDS)[number];

export type Vec3 = [number, number, number];

export type CadLayer = { name: string; label: string; kind: CadLayerKind };

/** One CAD object: its vertices, triangles and outline edges (indices local to the part), its layer and box (metres). */
export type CadPart = {
  layer: number;
  vertexStart: number;
  vertexCount: number;
  indexStart: number;
  indexCount: number;
  /** Outline edges: `edgeCount` indices (two per edge) from `edgeStart` in `edges`. */
  edgeStart: number;
  edgeCount: number;
  min: Vec3;
  max: Vec3;
  /** A cylinder: its points are made from these numbers when the model is read, the file has none of them. */
  cylinder?: CadCylinder;
};

/** Terrain as a regular grid over x/z; heights in centimetres above y = 0, `CAD_HOLE` where there is no ground. */
export type CadTerrain = { cols: number; rows: number; minX: number; minZ: number; step: number; heights: Int16Array };
export const CAD_HOLE = -32768;

export type CadModelMeta = {
  name: string;
  title: string;
  /** ISO date of the build. */
  built: string;
  /** File name of the source drawing. */
  source: string;
  /** What the source units were taken to be (the drawings do not say). */
  sourceUnits: string;
  /** Source units → metres. */
  scale: number;
  triangles: number;
};

export type CadModel = {
  meta: CadModelMeta;
  layers: CadLayer[];
  parts: CadPart[];
  /** Box of all geometry, metres (y up). */
  bounds: { min: Vec3; max: Vec3 };
  /** x, y, z per vertex, quantised over `bounds`. */
  positions: Uint16Array;
  /** Triangles, three indices each, local to their part. */
  indices: Uint16Array;
  /** Outline edges, two indices each, local to their part. */
  edges: Uint16Array;
  terrain: CadTerrain | null;
};

// ---------- quantisation ----------

export function quantizeCoord(value: number, min: number, max: number): number {
  const span = max - min || 1;
  const q = Math.round(((value - min) / span) * 65535);
  return q < 0 ? 0 : q > 65535 ? 65535 : q;
}

/** All vertex positions in metres. */
export function cadPositions(model: Pick<CadModel, "positions" | "bounds">): Float32Array {
  const { min, max } = model.bounds;
  const out = new Float32Array(model.positions.length);
  for (let i = 0; i < out.length; i += 1) {
    const axis = i % 3;
    out[i] = min[axis] + (model.positions[i] / 65535) * (max[axis] - min[axis] || 1);
  }
  return out;
}

/** Metres per quantisation step on each axis. */
export function cadStep(bounds: CadModel["bounds"]): Vec3 {
  return [0, 1, 2].map((axis) => (bounds.max[axis] - bounds.min[axis] || 1) / 65535) as Vec3;
}

/**
 * Positions as stored: the parts that are not cylinders, each as differences from its previous vertex, per axis, in
 * zigzag 16-bit numbers (small steps either way become small numbers) — neighbouring vertices of a part are close.
 */
export function packPositions(positions: Uint16Array, parts: readonly CadPart[]): Uint16Array {
  const out = new Uint16Array(parts.reduce((sum, part) => sum + (part.cylinder ? 0 : part.vertexCount * 3), 0));
  let at = 0;
  for (const part of parts) {
    if (part.cylinder) continue;
    for (let axis = 0; axis < 3; axis += 1) {
      let previous = 0;
      for (let v = 0; v < part.vertexCount; v += 1) {
        const value = positions[(part.vertexStart + v) * 3 + axis];
        const step = ((value - previous) << 16) >> 16; // wrapped to −32768…32767
        out[at + v * 3 + axis] = ((step << 1) ^ (step >> 31)) & 0xffff;
        previous = value;
      }
    }
    at += part.vertexCount * 3;
  }
  return out;
}

/** All positions back: the stored parts undone, the cylinders made from their numbers and quantised like the build. */
export function unpackPositions(stored: Uint16Array, parts: readonly CadPart[], bounds: CadModel["bounds"]): Uint16Array {
  const out = new Uint16Array(parts.reduce((sum, part) => Math.max(sum, (part.vertexStart + part.vertexCount) * 3), 0));
  let at = 0;
  for (const part of parts) {
    if (part.cylinder) {
      cylinderPoints(part.cylinder).forEach((point, v) => {
        for (let axis = 0; axis < 3; axis += 1) out[(part.vertexStart + v) * 3 + axis] = quantizeCoord(point[axis], bounds.min[axis], bounds.max[axis]);
      });
      continue;
    }
    for (let axis = 0; axis < 3; axis += 1) {
      let previous = 0;
      for (let v = 0; v < part.vertexCount; v += 1) {
        const zigzag = stored[at + v * 3 + axis];
        previous = (previous + ((zigzag >>> 1) ^ -(zigzag & 1))) & 0xffff;
        out[(part.vertexStart + v) * 3 + axis] = previous;
      }
    }
    at += part.vertexCount * 3;
  }
  return out;
}

/** Bilinear terrain height (metres) at x/z; null outside the ground. */
export function cadTerrainHeight(terrain: CadTerrain, x: number, z: number): number | null {
  const gx = (x - terrain.minX) / terrain.step;
  const gz = (z - terrain.minZ) / terrain.step;
  if (gx < 0 || gz < 0 || gx > terrain.cols - 1 || gz > terrain.rows - 1) return null;
  const x0 = Math.min(terrain.cols - 2, Math.floor(gx));
  const z0 = Math.min(terrain.rows - 2, Math.floor(gz));
  const fx = gx - x0;
  const fz = gz - z0;
  const at = (ix: number, iz: number) => terrain.heights[iz * terrain.cols + ix];
  const corners = [at(x0, z0), at(x0 + 1, z0), at(x0, z0 + 1), at(x0 + 1, z0 + 1)];
  if (corners.some((value) => value === CAD_HOLE)) {
    const near = at(Math.round(gx), Math.round(gz));
    return near === CAD_HOLE ? null : near / 100;
  }
  const top = corners[0] * (1 - fx) + corners[1] * fx;
  const bottom = corners[2] * (1 - fx) + corners[3] * fx;
  return (top * (1 - fz) + bottom * fz) / 100;
}

// ---------- binary encoding ----------

type SectionType = "u16" | "i16";
type SectionInfo = { name: string; type: SectionType; offset: number; length: number };
type Header = {
  version: number;
  meta: CadModelMeta;
  layers: CadLayer[];
  parts: CadPart[];
  bounds: { min: Vec3; max: Vec3 };
  terrain: Omit<CadTerrain, "heights"> | null;
  sections: SectionInfo[];
};

const align8 = (value: number) => (value + 7) & ~7;

export function encodeCadModel(model: CadModel): Uint8Array {
  const entries: Array<[string, Uint16Array | Int16Array]> = [
    ["positions", packPositions(model.positions, model.parts)],
    ["indices", model.indices],
    ["edges", model.edges],
    ...(model.terrain ? ([["terrain", model.terrain.heights]] as Array<[string, Int16Array]>) : []),
  ];
  const terrain = model.terrain ? { cols: model.terrain.cols, rows: model.terrain.rows, minX: model.terrain.minX, minZ: model.terrain.minZ, step: model.terrain.step } : null;
  // The header holds the section offsets, and its own length moves them: repeat until the guess holds.
  let guess = 0;
  let headerBytes = new Uint8Array(0);
  let infos: SectionInfo[] = [];
  for (let pass = 0; pass < 8; pass += 1) {
    let offset = align8(12 + guess);
    infos = entries.map(([name, array]) => {
      const info: SectionInfo = { name, type: array instanceof Int16Array ? "i16" : "u16", offset, length: array.length };
      offset = align8(offset + array.byteLength);
      return info;
    });
    const header: Header = { version: CAD_VERSION, meta: model.meta, layers: model.layers, parts: model.parts, bounds: model.bounds, terrain, sections: infos };
    headerBytes = new TextEncoder().encode(JSON.stringify(header));
    if (headerBytes.length === guess) break;
    guess = headerBytes.length;
  }
  if (headerBytes.length !== guess) throw new Error("Header layout did not settle");
  const last = infos[infos.length - 1];
  const out = new Uint8Array(align8(last.offset + entries[entries.length - 1][1].byteLength));
  out.set(new TextEncoder().encode(CAD_MAGIC), 0);
  const view = new DataView(out.buffer);
  view.setUint32(4, CAD_VERSION, true);
  view.setUint32(8, headerBytes.length, true);
  out.set(headerBytes, 12);
  entries.forEach(([, array], index) => out.set(new Uint8Array(array.buffer, array.byteOffset, array.byteLength), infos[index].offset));
  return out;
}

export function decodeCadModel(buffer: ArrayBuffer): CadModel {
  const bytes = new Uint8Array(buffer);
  if (new TextDecoder().decode(bytes.subarray(0, 4)) !== CAD_MAGIC) throw new Error("Not a CAD model");
  const view = new DataView(buffer);
  const version = view.getUint32(4, true);
  if (version !== CAD_VERSION) throw new Error(`Unsupported CAD model version ${version}`);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + view.getUint32(8, true)))) as Header;
  const section = (name: string) => header.sections.find((item) => item.name === name);
  const u16 = (name: string) => {
    const info = section(name);
    if (!info) throw new Error(`Missing section ${name}`);
    return new Uint16Array(buffer, info.offset, info.length);
  };
  const terrainInfo = section("terrain");
  return {
    meta: header.meta,
    layers: header.layers,
    parts: header.parts,
    bounds: header.bounds,
    positions: unpackPositions(u16("positions"), header.parts, header.bounds),
    indices: u16("indices"),
    edges: u16("edges"),
    terrain: header.terrain && terrainInfo ? { ...header.terrain, heights: new Int16Array(buffer, terrainInfo.offset, terrainInfo.length) } : null,
  };
}
