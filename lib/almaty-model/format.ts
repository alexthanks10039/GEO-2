/**
 * Almaty 3D city model — binary format and projection (shared by the build script and the site).
 *
 * The model is a round maquette: a true-scale disc around the city centre (radius `trueRadius`) and a radially
 * compressed ring outside it (factor `compression`), so the mountains with Medeu fit on the edge
 * (owner decision 2026-12-02: «центр + вставка гор»). The maquette's middle is shifted from the city centre towards
 * the mountains (`offset`), so the city fills more of it. Coordinates are metres in model space from that middle:
 * x — east, z — south.
 *
 * File: `public/models/almaty-city.bin.gz` (gzip of the layout below), built by `scripts/build-almaty-model.ts`
 * from OpenStreetMap (© OpenStreetMap contributors, ODbL) and Terrain Tiles (SRTM and others).
 *
 * Layout: "ALMY" · uint32 version · uint32 header length · header JSON (UTF-8) · zero padding to 8 bytes ·
 * sections, each aligned to 8 bytes (offsets in the header are from the start of the file).
 * Numbers are stored as differences from their neighbours, byte by byte (`coding`): gzip makes a third less of them.
 * No DOM or Node APIs here: works in the browser, in Node and in unit tests.
 */

export const MODEL_MAGIC = "ALMY";
export const MODEL_VERSION = 3;

export type CityModelMeta = {
  /** City centre — the middle of the true-scale disc, degrees. */
  center: { lat: number; lon: number };
  /** Middle of the maquette relative to the city centre, m (model space). */
  offset: { x: number; z: number };
  /** Radius of the true-scale disc, m. */
  trueRadius: number;
  /** Outer radius of the maquette around its middle, m (model space). */
  modelRadius: number;
  /** Ring compression outside `trueRadius` (0–1). */
  compression: number;
  /** Half-size of the quantisation square, m: coordinates are stored in [-extent, extent]. */
  extent: number;
  /** Height above sea level of terrain height 0, m. */
  baseElevation: number;
  /** ISO date of the data. */
  built: string;
  /** Data credits to show with the model. */
  sources: string[];
};

/** Kinds drive colours on the site. Values are stored in the file: append only. */
export const BUILDING_KIND = {
  generic: 0,
  residential: 1,
  house: 2,
  commercial: 3,
  industrial: 4,
  civic: 5,
  cultural: 6,
  landmark: 7,
  glass: 8,
} as const;
/** Roof shapes (OSM `roof:shape`); ridge roofs (gabled, hipped, round) are drawn over the footprint's rectangle. */
export const ROOF = { flat: 0, dome: 1, onion: 2, pyramidal: 3, cone: 4, gabled: 5, hipped: 6, round: 7 } as const;
/** Surfaces of cultural buildings: OSM colours and materials reduced to what the site's palette can show. */
export const TONE = { plain: 0, glass: 1, accent: 2, copper: 3, dark: 4, light: 5 } as const;
export const AREA_KIND = { park: 0, forest: 1, water: 2, plaza: 3, pitch: 4, cemetery: 5, glacier: 6, scrub: 7 } as const;
export const LINE_KIND = { major: 0, primary: 1, secondary: 2, tertiary: 3, street: 4, river: 5, stream: 6, rail: 7, aerialway: 8, tram: 9, dam: 10 } as const;

/** Real widths of the lines, m; outside the true-scale disc the map is compressed and they are drawn narrower. */
export const LINE_WIDTH: Record<number, number> = {
  [LINE_KIND.street]: 8,
  [LINE_KIND.tertiary]: 13,
  [LINE_KIND.secondary]: 18,
  [LINE_KIND.primary]: 23,
  [LINE_KIND.major]: 30,
  [LINE_KIND.stream]: 5,
  [LINE_KIND.river]: 12,
  [LINE_KIND.tram]: 4,
  [LINE_KIND.rail]: 7,
};
export const TREE_KIND = { street: 0, park: 1, slope: 2, conifer: 3 } as const;

/**
 * Landmarks. `building` is drawn from its own outline and 3D parts in OpenStreetMap (footprints) and is listed so the
 * camera can find it. The others are dedicated models on the site (shape is code, place and size are data); `church`,
 * `mosque` and `theatre` are general models for cultural buildings without 3D parts in OpenStreetMap.
 */
export type LandmarkKind =
  | "building"
  | "tv-tower"
  | "cathedral"
  | "independence"
  | "circus"
  | "stadium"
  | "medeu"
  | "sunkar"
  | "palace-republic"
  | "old-tv-tower"
  | "memorial-glory"
  | "church"
  | "mosque"
  | "theatre";

/**
 * Dedicated models are larger than life, so their shapes read at the size of a page: across and up. Big buildings grow
 * less across (they have neighbours) and more up (the city around them is drawn twice as high); the ski jumps lie
 * exactly on their hills.
 */
const LANDMARK_SCALE: Partial<Record<LandmarkKind, { across: number; up: number }>> = {
  church: { across: 1.35, up: 1.6 },
  mosque: { across: 1.3, up: 1.6 },
  theatre: { across: 1.12, up: 1.75 },
  circus: { across: 1.2, up: 1.75 },
  "palace-republic": { across: 1.15, up: 1.75 },
  independence: { across: 1.7, up: 2.3 },
  "memorial-glory": { across: 1.9, up: 1.9 },
  stadium: { across: 1.05, up: 1.6 },
  medeu: { across: 1.15, up: 1.6 },
  sunkar: { across: 1, up: 1.5 },
};
export const landmarkScale = (kind: LandmarkKind) => LANDMARK_SCALE[kind] ?? { across: 1.5, up: 1.5 };

export type Landmark = {
  /** Stable id: the site's camera stops refer to it. */
  id: string;
  kind: LandmarkKind;
  name: string;
  /** Model-space position of the footprint centre, m. */
  x: number;
  z: number;
  /**
   * Direction of the long side, radians in the x–z plane (0 = east, π/2 = south). For models with a front
   * (`church`, `mosque`, `theatre`, `memorial-glory`) — where the front looks; `length` is measured along it.
   */
  angle: number;
  /** True footprint size, m (not compressed). */
  length: number;
  width: number;
  /** Height above ground, m (0 = use the model default). */
  height: number;
  /** Ski jumps, the biggest first: [K-point, x and z of the top, of the take-off, of the end of the outrun], m from the centre. */
  tracks?: number[][];
  /** `building`: the footprint group that draws it. */
  group?: number;
};

/** Polygons or polylines: vertex runs in one coordinate array. */
export type Shapes = {
  kind: Uint8Array;
  start: Uint32Array;
  count: Uint32Array;
  /** Quantised x, z pairs. */
  coords: Uint16Array;
};

export type Footprints = Shapes & {
  /** Heights in decimetres: total, bottom (`min_height`), roof part. */
  height: Uint16Array;
  minHeight: Uint16Array;
  roofHeight: Uint16Array;
  roof: Uint8Array;
  /** `TONE` of the walls in the low four bits, of the roof in the high four. */
  tone: Uint8Array;
  /** Parts of one building share a number: they stand on one ground level. 0 — a building of its own. */
  group: Uint16Array;
};

export type CityModel = {
  meta: CityModelMeta;
  /** Terrain height grid `size × size` over [-extent, extent]², row by row from north-west; decimetres above base. */
  terrain: { size: number; heights: Int16Array };
  /** Rectangular buildings, 7 values each: x, z (quantised), length dm, width dm, angle (0–65535 → 0–π), height dm, kind. */
  boxes: Uint16Array;
  footprints: Footprints;
  areas: Shapes;
  lines: Shapes;
  /** Planted by the build script; `coords` — quantised x, z pairs. Neighbours stand side by side: every n-th tree is an even share. */
  trees: { kind: Uint8Array; coords: Uint16Array };
  landmarks: Landmark[];
};

export const BOX_STRIDE = 7;

// ---------- projection ----------

/** Metres per degree at a latitude (WGS 84, good to a few cm over the city). */
export function metresPerDegree(lat: number) {
  const phi = (lat * Math.PI) / 180;
  return {
    lat: 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi),
    lon: 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi) + 0.118 * Math.cos(5 * phi),
  };
}

type ProjectionParams = Pick<CityModelMeta, "center" | "trueRadius" | "compression"> & Partial<Pick<CityModelMeta, "offset">>;

/** True-scale local metres (x east, z south) — before the radial compression. */
export function geoToTrue(lat: number, lon: number, meta: ProjectionParams) {
  const m = metresPerDegree(meta.center.lat);
  return { x: (lon - meta.center.lon) * m.lon, z: -(lat - meta.center.lat) * m.lat };
}

export function trueToGeo(x: number, z: number, meta: ProjectionParams) {
  const m = metresPerDegree(meta.center.lat);
  return { lat: meta.center.lat - z / m.lat, lon: meta.center.lon + x / m.lon };
}

/** True metres → model metres: true scale inside `trueRadius`, compressed radially outside; from the maquette's middle. */
export function compress(x: number, z: number, meta: ProjectionParams) {
  const r = Math.hypot(x, z);
  const scale = r <= meta.trueRadius || r === 0 ? 1 : (meta.trueRadius + (r - meta.trueRadius) * meta.compression) / r;
  return { x: x * scale - (meta.offset?.x ?? 0), z: z * scale - (meta.offset?.z ?? 0) };
}

export function decompress(x: number, z: number, meta: ProjectionParams) {
  const cx = x + (meta.offset?.x ?? 0);
  const cz = z + (meta.offset?.z ?? 0);
  const r = Math.hypot(cx, cz);
  const scale = r <= meta.trueRadius || r === 0 ? 1 : (meta.trueRadius + (r - meta.trueRadius) / meta.compression) / r;
  return { x: cx * scale, z: cz * scale };
}

export function geoToModel(lat: number, lon: number, meta: ProjectionParams) {
  const t = geoToTrue(lat, lon, meta);
  return compress(t.x, t.z, meta);
}

export function modelToGeo(x: number, z: number, meta: ProjectionParams) {
  const t = decompress(x, z, meta);
  return trueToGeo(t.x, t.z, meta);
}

// ---------- quantisation ----------

export function quantize(value: number, extent: number): number {
  const q = Math.round(((value + extent) / (2 * extent)) * 65535);
  return q < 0 ? 0 : q > 65535 ? 65535 : q;
}

export function dequantize(q: number, extent: number): number {
  return (q / 65535) * 2 * extent - extent;
}

/** The points (x, z) of one polygon or polyline, m of the model. */
export function shapePoints(shapes: Shapes, index: number, extent: number): Array<[number, number]> {
  const at = shapes.start[index] * 2;
  return Array.from({ length: shapes.count[index] }, (_, v): [number, number] => [dequantize(shapes.coords[at + v * 2], extent), dequantize(shapes.coords[at + v * 2 + 1], extent)]);
}

/** The corners (x, z) of one rectangular building, `margin` metres further out, m of the model. `at` — its first value. */
export function boxCorners(boxes: Uint16Array, at: number, extent: number, margin = 0): Array<[number, number]> {
  const x = dequantize(boxes[at], extent);
  const z = dequantize(boxes[at + 1], extent);
  const angle = (boxes[at + 4] / 65535) * Math.PI;
  const l = boxes[at + 2] / 20 + margin;
  const w = boxes[at + 3] / 20 + margin;
  const ax = Math.cos(angle) * l;
  const az = Math.sin(angle) * l;
  const bx = -Math.sin(angle) * w;
  const bz = Math.cos(angle) * w;
  return [[x - ax - bx, z - az - bz], [x + ax - bx, z + az - bz], [x + ax + bx, z + az + bz], [x - ax + bx, z - az + bz]];
}

/** Bilinear terrain height (m above base) at a model-space point. */
export function terrainHeightAt(model: Pick<CityModel, "terrain" | "meta">, x: number, z: number): number {
  const { size, heights } = model.terrain;
  const extent = model.meta.extent;
  const gx = ((x + extent) / (2 * extent)) * (size - 1);
  const gz = ((z + extent) / (2 * extent)) * (size - 1);
  const x0 = Math.max(0, Math.min(size - 2, Math.floor(gx)));
  const z0 = Math.max(0, Math.min(size - 2, Math.floor(gz)));
  const fx = Math.max(0, Math.min(1, gx - x0));
  const fz = Math.max(0, Math.min(1, gz - z0));
  const at = (ix: number, iz: number) => heights[iz * size + ix];
  const top = at(x0, z0) * (1 - fx) + at(x0 + 1, z0) * fx;
  const bottom = at(x0, z0 + 1) * (1 - fx) + at(x0 + 1, z0 + 1) * fx;
  return (top * (1 - fz) + bottom * fz) / 10;
}

// ---------- binary encoding ----------

type SectionType = "u8" | "u16" | "i16";
/** `stride` — values per item: every column is coded on its own. `row` — a grid of heights this wide, guessed from three neighbours. */
type Coding = { stride: number } | { row: number };
type SectionInfo = { name: string; type: SectionType; offset: number; length: number; coding?: Coding };
type Header = { version: number; meta: CityModelMeta; landmarks: Landmark[]; terrainSize: number; sections: SectionInfo[] };
type Typed = Uint8Array | Uint16Array | Int16Array;

const typeOf = (array: Typed): SectionType => (array instanceof Uint8Array ? "u8" : array instanceof Uint16Array ? "u16" : "i16");

/** Small differences of either sign become small numbers; everything wraps around at 16 bits. */
const zigzag = (difference: number) => {
  const d = (difference << 16) >> 16;
  return ((d << 1) ^ (d >> 15)) & 0xffff;
};
const unzigzag = (value: number) => (value >>> 1) ^ -(value & 1);

/** What a value is expected to be from the ones before it in the array. */
function guess(array: Uint16Array | Int16Array, i: number, coding: Coding): number {
  if ("stride" in coding) return i < coding.stride ? 0 : array[i - coding.stride];
  const { row } = coding;
  const left = i % row ? array[i - 1] : 0;
  if (i < row) return left;
  return i % row ? left + array[i - row] - array[i - row - 1] : array[i - row];
}

/** Column by column, the low bytes of a column before its high ones. */
function bytePlaces(i: number, length: number, coding: Coding): [number, number] {
  const stride = "stride" in coding ? coding.stride : 1;
  const items = length / stride;
  const low = (i % stride) * items * 2 + Math.floor(i / stride);
  return [low, low + items];
}

function encodeNumbers(array: Uint16Array | Int16Array, coding: Coding): Uint8Array {
  const out = new Uint8Array(array.length * 2);
  for (let i = 0; i < array.length; i += 1) {
    const value = zigzag(array[i] - guess(array, i, coding));
    const [low, high] = bytePlaces(i, array.length, coding);
    out[low] = value & 255;
    out[high] = value >>> 8;
  }
  return out;
}

function decodeNumbers<T extends Uint16Array | Int16Array>(bytes: Uint8Array, out: T, coding: Coding): T {
  for (let i = 0; i < out.length; i += 1) {
    const [low, high] = bytePlaces(i, out.length, coding);
    out[i] = guess(out, i, coding) + unzigzag(bytes[low] | (bytes[high] << 8));
  }
  return out;
}

/** The runs follow one another, so their lengths are enough. */
function countsOf(shapes: Shapes): Uint16Array {
  let at = 0;
  shapes.count.forEach((count, i) => {
    if (shapes.start[i] !== at || count > 0xffff) throw new Error("Shapes must be stored one after another");
    at += count;
  });
  return Uint16Array.from(shapes.count);
}

const align8 = (value: number) => (value + 7) & ~7;

function sectionsOf(model: CityModel): Array<[string, Typed, Coding?]> {
  const one = { stride: 1 };
  const shapes = (name: string, source: Shapes): Array<[string, Typed, Coding?]> => [
    [`${name}.kind`, source.kind],
    [`${name}.count`, countsOf(source), one],
    [`${name}.coords`, source.coords, { stride: 2 }],
  ];
  return [
    ["terrain", model.terrain.heights, { row: model.terrain.size }],
    ["boxes", model.boxes, { stride: BOX_STRIDE }],
    ...shapes("footprints", model.footprints),
    ["footprints.height", model.footprints.height, one],
    ["footprints.minHeight", model.footprints.minHeight, one],
    ["footprints.roofHeight", model.footprints.roofHeight, one],
    ["footprints.roof", model.footprints.roof],
    ["footprints.tone", model.footprints.tone],
    ["footprints.group", model.footprints.group, one],
    ...shapes("areas", model.areas),
    ...shapes("lines", model.lines),
    ["trees.kind", model.trees.kind],
    ["trees.coords", model.trees.coords, { stride: 2 }],
  ];
}

export function encodeCityModel(model: CityModel): Uint8Array {
  const entries = sectionsOf(model);
  // The header holds the section offsets, and its own length moves them: repeat until the guess holds.
  let guess = 0;
  let headerBytes = new Uint8Array(0);
  let infos: SectionInfo[] = [];
  for (let pass = 0; pass < 8; pass += 1) {
    let offset = align8(12 + guess);
    infos = entries.map(([name, array, coding]) => {
      const info = { name, type: typeOf(array), offset, length: array.length, coding };
      offset = align8(offset + array.byteLength);
      return info;
    });
    const header: Header = { version: MODEL_VERSION, meta: model.meta, landmarks: model.landmarks, terrainSize: model.terrain.size, sections: infos };
    headerBytes = new TextEncoder().encode(JSON.stringify(header));
    if (headerBytes.length === guess) break;
    guess = headerBytes.length;
  }
  if (headerBytes.length !== guess) throw new Error("Header layout did not settle");
  const last = infos[infos.length - 1];
  const total = align8(last.offset + entries[entries.length - 1][1].byteLength);
  const out = new Uint8Array(total);
  out.set(new TextEncoder().encode(MODEL_MAGIC), 0);
  const view = new DataView(out.buffer);
  view.setUint32(4, MODEL_VERSION, true);
  view.setUint32(8, headerBytes.length, true);
  out.set(headerBytes, 12);
  entries.forEach(([, array, coding], index) => {
    if (array instanceof Uint8Array) out.set(array, infos[index].offset);
    else out.set(encodeNumbers(array, coding ?? { stride: 1 }), infos[index].offset);
  });
  return out;
}

export function decodeCityModel(buffer: ArrayBuffer): CityModel {
  const bytes = new Uint8Array(buffer);
  const magic = new TextDecoder().decode(bytes.subarray(0, 4));
  if (magic !== MODEL_MAGIC) throw new Error("Not an Almaty city model");
  const view = new DataView(buffer);
  const version = view.getUint32(4, true);
  if (version !== MODEL_VERSION) throw new Error(`Unsupported model version ${version}`);
  const headerLength = view.getUint32(8, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + headerLength))) as Header;
  const section = (name: string) => {
    const info = header.sections.find((item) => item.name === name);
    if (!info) throw new Error(`Missing section ${name}`);
    return info;
  };
  const u8 = (name: string) => {
    const { offset, length } = section(name);
    return new Uint8Array(buffer, offset, length);
  };
  const numbers = <T extends Uint16Array | Int16Array>(name: string, make: (length: number) => T): T => {
    const { offset, length, coding } = section(name);
    return decodeNumbers(new Uint8Array(buffer, offset, length * 2), make(length), coding ?? { stride: 1 });
  };
  const u16 = (name: string) => numbers(name, (length) => new Uint16Array(length));
  const shapes = (prefix: string): Shapes => {
    const count = Uint32Array.from(u16(`${prefix}.count`));
    const start = new Uint32Array(count.length);
    for (let i = 1; i < count.length; i += 1) start[i] = start[i - 1] + count[i - 1];
    return { kind: u8(`${prefix}.kind`), start, count, coords: u16(`${prefix}.coords`) };
  };
  return {
    meta: header.meta,
    landmarks: header.landmarks,
    terrain: { size: header.terrainSize, heights: numbers("terrain", (length) => new Int16Array(length)) },
    boxes: u16("boxes"),
    footprints: {
      ...shapes("footprints"),
      height: u16("footprints.height"),
      minHeight: u16("footprints.minHeight"),
      roofHeight: u16("footprints.roofHeight"),
      roof: u8("footprints.roof"),
      tone: u8("footprints.tone"),
      group: u16("footprints.group"),
    },
    areas: shapes("areas"),
    lines: shapes("lines"),
    trees: { kind: u8("trees.kind"), coords: u16("trees.coords") },
  };
}
