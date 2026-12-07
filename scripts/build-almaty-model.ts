/**
 * Builds the Almaty 3D city model: `public/models/almaty-city.bin.gz` (format: lib/almaty-model/format.ts).
 *
 *   npm run model:almaty            — use cached downloads in .cache/almaty-model/ (download what is missing)
 *   npm run model:almaty -- --refresh — download everything again
 *
 * Sources: OpenStreetMap via the Overpass API (© OpenStreetMap contributors, ODbL) and Terrain Tiles
 * (terrarium PNG, SRTM and others) — the same elevation source the site's 3D scenes use.
 * The output is a database derived from OSM: it is published under ODbL with the attribution shown on the page.
 *
 * Layout (owner decision 2026-12-02): true scale within TRUE_RADIUS of the centre (old town, Republic square,
 * Esentai, Sunkar, Kok-Tobe), the ring outside compressed by COMPRESSION so the mountains with Medeu fit on the edge.
 * The maquette's middle is shifted to the mountains (OFFSET), so the city fills more of it. Buildings come from the
 * true-scale disc and a strip around it (there they shrink with the map); further out — terrain, main roads, rivers,
 * parks and the landmarks.
 *
 * Cultural buildings (owner request: more detailed than the rest) keep every 3D part OpenStreetMap has, down to a
 * metre, with a surface tone from its colours; those known only by an outline get a general model — church, mosque or
 * theatre — and the best-known places have dedicated ones (components/almaty-city/landmarks.ts).
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";
import sharp from "sharp";
import {
  AREA_KIND,
  BOX_STRIDE,
  BUILDING_KIND,
  LINE_KIND,
  ROOF,
  TONE,
  compress,
  decompress,
  encodeCityModel,
  geoToTrue,
  landmarkScale,
  metresPerDegree,
  quantize,
  trueToGeo,
  type CityModel,
  type CityModelMeta,
  type Landmark,
  type LandmarkKind,
} from "../lib/almaty-model/format";
import { plantTrees } from "./almaty-planting";

// ---------- configuration ----------

const CENTER = { lat: 43.24, lon: 76.945 };
const TRUE_RADIUS = 4600;
const COMPRESSION = 0.35;
/** The maquette's middle, m from the city centre: shifted to the mountains, so the city fills more of the disc. */
const OFFSET = { x: 1500, z: 1500 };
const MODEL_RADIUS = 6700;
const EXTENT = 6800;
const TERRAIN_SIZE = 448;
/** Reach of the downloads, true metres. The cached tiles are cut by these two: after a change run with --refresh. */
const GEO_RADIUS = TRUE_RADIUS + 3400 / COMPRESSION;
const BUILDING_REACH = TRUE_RADIUS + 350;
const DEM_ZOOM = 12;
const REFRESH = process.argv.includes("--refresh");
const CACHE = path.join(process.cwd(), ".cache", "almaty-model");
const OUT = path.join(process.cwd(), "public", "models", "almaty-city.bin.gz");
const REVISION = path.join(process.cwd(), "lib", "almaty-model", "revision.ts");
const META_BASE = { center: CENTER, offset: OFFSET, trueRadius: TRUE_RADIUS, compression: COMPRESSION };
const M = metresPerDegree(CENTER.lat);

// ---------- OSM types ----------

type LatLon = { lat: number; lon: number };
type Tags = Record<string, string>;
type OsmMember = { type: "node" | "way" | "relation"; ref: number; role: string; geometry?: LatLon[] };
type OsmElement = {
  type: "node" | "way" | "relation";
  id: number;
  tags?: Tags;
  lat?: number;
  lon?: number;
  geometry?: LatLon[];
  members?: OsmMember[];
};
type Point = [number, number];

// ---------- downloads ----------

const ENDPOINTS = [
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];
// A neutral client name: the project and its owner are not named in requests to outside services.
const USER_AGENT = "osm-city-model-builder/1.0 (one-off build script)";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function overpass(name: string, query: string): Promise<OsmElement[]> {
  const file = path.join(CACHE, `osm-${name}.json`);
  if (!REFRESH && existsSync(file)) return (JSON.parse(await readFile(file, "utf8")) as { elements: OsmElement[] }).elements;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const endpoint = ENDPOINTS[attempt % ENDPOINTS.length];
    try {
      console.log(`  overpass ${name}: ${endpoint} (attempt ${attempt + 1})`);
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": USER_AGENT },
        body: "data=" + encodeURIComponent(query),
      });
      const text = await response.text();
      if (response.ok && text.trimStart().startsWith("{")) {
        const parsed = JSON.parse(text) as { elements?: OsmElement[]; remark?: string };
        if (parsed.remark && /runtime error|timed out|out of memory/i.test(parsed.remark)) throw new Error(parsed.remark);
        if (!parsed.elements) throw new Error("no elements in the answer");
        await writeFile(file, text);
        return parsed.elements;
      }
      throw new Error(`HTTP ${response.status}: ${text.slice(0, 120).replace(/\s+/g, " ")}`);
    } catch (error) {
      const wait = Math.min(120_000, 8_000 * 2 ** attempt);
      console.warn(`  ${name} failed (${error instanceof Error ? error.message : String(error)}), retry in ${wait / 1000}s`);
      await sleep(wait);
    }
  }
  throw new Error(`Overpass query ${name} failed`);
}

/**
 * The public Overpass servers time out on one big query for the whole city: split the box into tiles, cache each
 * tile, merge and drop duplicates (ways crossing tile borders come in several tiles).
 */
async function overpassTiled(name: string, box: number[], tiles: number, build: (bbox: string) => string): Promise<OsmElement[]> {
  const [south, west, north, east] = box;
  const byId = new Map<string, OsmElement>();
  for (let row = 0; row < tiles; row += 1) {
    for (let column = 0; column < tiles; column += 1) {
      const s = south + ((north - south) * row) / tiles;
      const n = south + ((north - south) * (row + 1)) / tiles;
      const w = west + ((east - west) * column) / tiles;
      const e = west + ((east - west) * (column + 1)) / tiles;
      const bbox = [s, w, n, e].map((v) => v.toFixed(5)).join(",");
      const cached = !REFRESH && existsSync(path.join(CACHE, `osm-${name}-${row}-${column}.json`));
      const elements = await overpass(`${name}-${row}-${column}`, build(bbox));
      if (!cached) await sleep(1500); // be gentle with the shared public servers
      for (const element of elements) byId.set(`${element.type}/${element.id}`, element);
    }
  }
  return [...byId.values()];
}

async function download(url: string, file: string): Promise<Buffer> {
  if (!REFRESH && existsSync(file)) return readFile(file);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const buffer = Buffer.from(await response.arrayBuffer());
      await writeFile(file, buffer);
      return buffer;
    } catch (error) {
      console.warn(`  ${url} failed (${error instanceof Error ? error.message : String(error)}), retry`);
      await sleep(3000 * (attempt + 1));
    }
  }
  throw new Error(`Download failed: ${url}`);
}

// ---------- elevation (Terrain Tiles, terrarium encoding) ----------

type Dem = (lat: number, lon: number) => number;

const tileX = (lon: number, zoom: number) => ((lon + 180) / 360) * 2 ** zoom;
const tileY = (lat: number, zoom: number) => {
  const phi = (lat * Math.PI) / 180;
  return ((1 - Math.asinh(Math.tan(phi)) / Math.PI) / 2) * 2 ** zoom;
};

async function loadDem(south: number, west: number, north: number, east: number): Promise<Dem> {
  const x0 = Math.floor(tileX(west, DEM_ZOOM));
  const x1 = Math.floor(tileX(east, DEM_ZOOM));
  const y0 = Math.floor(tileY(north, DEM_ZOOM));
  const y1 = Math.floor(tileY(south, DEM_ZOOM));
  const columns = x1 - x0 + 1;
  const rows = y1 - y0 + 1;
  const width = columns * 256;
  const height = rows * 256;
  const elevation = new Float32Array(width * height);
  console.log(`  elevation tiles: ${columns} × ${rows} at zoom ${DEM_ZOOM}`);
  for (let ty = y0; ty <= y1; ty += 1) {
    for (let tx = x0; tx <= x1; tx += 1) {
      const url = `https://elevation-tiles-prod.s3.amazonaws.com/terrarium/${DEM_ZOOM}/${tx}/${ty}.png`;
      const png = await download(url, path.join(CACHE, `dem-${DEM_ZOOM}-${tx}-${ty}.png`));
      const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      for (let py = 0; py < info.height; py += 1) {
        for (let px = 0; px < info.width; px += 1) {
          const i = (py * info.width + px) * info.channels;
          const value = data[i] * 256 + data[i + 1] + data[i + 2] / 256 - 32768;
          elevation[((ty - y0) * 256 + py) * width + (tx - x0) * 256 + px] = value;
        }
      }
    }
  }
  return (lat, lon) => {
    const gx = Math.max(0, Math.min(width - 1.001, (tileX(lon, DEM_ZOOM) - x0) * 256 - 0.5));
    const gy = Math.max(0, Math.min(height - 1.001, (tileY(lat, DEM_ZOOM) - y0) * 256 - 0.5));
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    const fx = gx - ix;
    const fy = gy - iy;
    const at = (x: number, y: number) => elevation[y * width + x];
    const top = at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx;
    const bottom = at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx;
    return top * (1 - fy) + bottom * fy;
  };
}

// ---------- geometry helpers (true metres) ----------

const same = (a: LatLon, b: LatLon) => a.lat === b.lat && a.lon === b.lon;
const toTrue = (p: LatLon): Point => {
  const t = geoToTrue(p.lat, p.lon, META_BASE);
  return [t.x, t.z];
};

function joinWays(ways: LatLon[][]): LatLon[][] {
  const pool = ways.filter((way) => way.length >= 2).map((way) => way.slice());
  const result: LatLon[][] = [];
  while (pool.length) {
    let ring = pool.shift() as LatLon[];
    for (let guard = 0; guard < 5000 && !same(ring[0], ring[ring.length - 1]); guard += 1) {
      const end = ring[ring.length - 1];
      const index = pool.findIndex((way) => same(way[0], end) || same(way[way.length - 1], end));
      if (index < 0) break;
      const [way] = pool.splice(index, 1);
      ring = ring.concat((same(way[0], end) ? way : way.slice().reverse()).slice(1));
    }
    if (ring.length >= 4 && same(ring[0], ring[ring.length - 1])) result.push(ring);
  }
  return result;
}

/** Outer rings of a closed way or a multipolygon relation. */
function outerRings(element: OsmElement): Point[][] {
  let rings: LatLon[][] = [];
  if (element.type === "way" && element.geometry && element.geometry.length >= 4 && same(element.geometry[0], element.geometry[element.geometry.length - 1])) {
    rings = [element.geometry];
  } else if (element.type === "relation" && element.members) {
    const outers = element.members.filter((member) => member.type === "way" && member.geometry && member.role !== "inner").map((member) => member.geometry as LatLon[]);
    rings = joinWays(outers);
  }
  return rings.map((ring) => ring.slice(0, -1).map(toTrue));
}

type Polygon = { ring: Point[]; holes: Point[][] };

/** Outer rings with their courtyards. */
function polygonsOf(element: OsmElement): Polygon[] {
  const polygons = outerRings(element).map((ring): Polygon => ({ ring, holes: [] }));
  if (element.type === "relation" && element.members) {
    const inner = element.members.filter((member) => member.type === "way" && member.geometry && member.role === "inner").map((member) => member.geometry as LatLon[]);
    for (const hole of joinWays(inner).map((ring) => ring.slice(0, -1).map(toTrue))) {
      polygons.find((polygon) => pointInPolygon(centroid(hole), polygon.ring))?.holes.push(hole);
    }
  }
  return polygons;
}

/** One ring for an outline with courtyards: every hole is joined by a cut of zero width (the format has no inner rings). */
function cutHoles(ring: Point[], holes: Point[][]): Point[] {
  let result = signedArea(ring) > 0 ? ring.slice() : ring.slice().reverse();
  for (const hole of holes) {
    const inner = signedArea(hole) < 0 ? hole : hole.slice().reverse();
    let best = Infinity;
    let at = 0;
    let from = 0;
    result.forEach((p, i) =>
      inner.forEach((q, j) => {
        const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (d < best) {
          best = d;
          at = i;
          from = j;
        }
      }),
    );
    result = [...result.slice(0, at + 1), ...inner.slice(from), ...inner.slice(0, from + 1), ...result.slice(at)];
  }
  return result;
}

function signedArea(ring: Point[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const [x1, z1] = ring[i];
    const [x2, z2] = ring[(i + 1) % ring.length];
    sum += x1 * z2 - x2 * z1;
  }
  return sum / 2;
}

function centroid(ring: Point[]): Point {
  const area = signedArea(ring);
  if (Math.abs(area) < 1e-6) {
    const sx = ring.reduce((sum, p) => sum + p[0], 0);
    const sz = ring.reduce((sum, p) => sum + p[1], 0);
    return [sx / ring.length, sz / ring.length];
  }
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const [x1, z1] = ring[i];
    const [x2, z2] = ring[(i + 1) % ring.length];
    const cross = x1 * z2 - x2 * z1;
    cx += (x1 + x2) * cross;
    cz += (z1 + z2) * cross;
  }
  return [cx / (6 * area), cz / (6 * area)];
}

function pointInPolygon([x, z]: Point, ring: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function simplifyLine(points: Point[], tolerance: number): Point[] {
  if (points.length <= 2) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop() as [number, number];
    const [ax, az] = points[first];
    const [bx, bz] = points[last];
    const dx = bx - ax;
    const dz = bz - az;
    const length = Math.hypot(dx, dz) || 1;
    let worst = -1;
    let worstIndex = -1;
    for (let i = first + 1; i < last; i += 1) {
      const distance = Math.abs((points[i][0] - ax) * dz - (points[i][1] - az) * dx) / length;
      if (distance > worst) {
        worst = distance;
        worstIndex = i;
      }
    }
    if (worst > tolerance && worstIndex > 0) {
      keep[worstIndex] = 1;
      stack.push([first, worstIndex], [worstIndex, last]);
    }
  }
  return points.filter((_, index) => keep[index]);
}

function simplifyRing(ring: Point[], tolerance: number): Point[] {
  if (ring.length <= 4) return ring;
  // Split at the farthest point from the first one, simplify both halves.
  let far = 1;
  let best = 0;
  for (let i = 1; i < ring.length; i += 1) {
    const d = Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]);
    if (d > best) {
      best = d;
      far = i;
    }
  }
  const a = simplifyLine(ring.slice(0, far + 1), tolerance);
  const b = simplifyLine([...ring.slice(far), ring[0]], tolerance);
  const result = [...a.slice(0, -1), ...b.slice(0, -1)];
  return result.length >= 3 ? result : ring;
}

function convexHull(points: Point[]): Point[] {
  const sorted = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Point[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Point[] = [];
  for (const p of sorted.slice().reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

type Rect = { cx: number; cz: number; length: number; width: number; angle: number };

/** Minimum-area rectangle around a ring (rotating calipers over the hull edges). Length ≥ width. */
function minRect(ring: Point[]): Rect {
  const hull = convexHull(ring);
  let best: Rect | null = null;
  let bestArea = Infinity;
  for (let i = 0; i < hull.length; i += 1) {
    const [x1, z1] = hull[i];
    const [x2, z2] = hull[(i + 1) % hull.length];
    const angle = Math.atan2(z2 - z1, x2 - x1);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const [x, z] of hull) {
      const u = x * c + z * s;
      const v = -x * s + z * c;
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (area < bestArea) {
      bestArea = area;
      const u = (minU + maxU) / 2;
      const v = (minV + maxV) / 2;
      best = { cx: u * c - v * s, cz: u * s + v * c, length: maxU - minU, width: maxV - minV, angle };
    }
  }
  if (!best) {
    const [cx, cz] = centroid(ring);
    return { cx, cz, length: 1, width: 1, angle: 0 };
  }
  if (best.width > best.length) best = { ...best, length: best.width, width: best.length, angle: best.angle + Math.PI / 2 };
  let angle = best.angle % Math.PI;
  if (angle < 0) angle += Math.PI;
  return { ...best, angle };
}

// ---------- tags ----------

function parseLength(value: string | undefined): number | null {
  if (!value) return null;
  const match = /^\s*(-?\d+(?:[.,]\d+)?)\s*(m|м|ft|')?\s*$/i.exec(value);
  if (!match) return null;
  const number = Number(match[1].replace(",", "."));
  if (!Number.isFinite(number)) return null;
  return match[2] && /ft|'/i.test(match[2]) ? number * 0.3048 : number;
}

const levelsOf = (value: string | undefined) => {
  const n = value ? Number(value.replace(",", ".")) : NaN;
  return Number.isFinite(n) && n >= 0 && n < 120 ? n : null;
};

function defaultHeight(type: string, area: number): number {
  if (/^(garage|garages|shed|carport|roof|kiosk|toilets|hut|service|container|transformer_tower|gatehouse)$/.test(type)) return 3;
  if (/^(house|detached|semidetached_house|bungalow|cabin|farm|terrace)$/.test(type)) return 7;
  if (/^(apartments|residential|dormitory)$/.test(type)) return area > 500 ? 15 : 9;
  if (/^(industrial|warehouse|manufacture|hangar)$/.test(type)) return 9;
  if (/^(commercial|retail|office|supermarket|hotel|mall)$/.test(type)) return 12;
  if (/^(school|university|college|kindergarten|hospital|public|government|civic|train_station|transportation)$/.test(type)) return 12;
  if (/^(church|cathedral|chapel)$/.test(type)) return 18;
  if (/^(mosque|temple)$/.test(type)) return 14;
  if (type === "construction") return 6;
  if (area < 120) return 4;
  if (area < 400) return 7;
  if (area < 1500) return 10;
  return 14;
}

function roofOf(shape = ""): number {
  const value = shape.toLowerCase();
  if (value === "dome") return ROOF.dome;
  if (value === "onion") return ROOF.onion;
  if (value === "pyramidal") return ROOF.pyramidal;
  if (value === "cone" || value === "conical") return ROOF.cone;
  if (/^(gabled|gambrel|saltbox)$/.test(value)) return ROOF.gabled;
  if (/^(hipped|half-hipped|side_hipped|mansard|quadruple_saltbox)$/.test(value)) return ROOF.hipped;
  if (value === "round" || value === "barrel") return ROOF.round;
  return ROOF.flat;
}

/** The tone of a surface from its OSM colour and material: what the site's palette can tell apart. */
function toneOf(colour: string | undefined, material: string | undefined): number {
  if (/glass|mirror/i.test(material ?? "")) return TONE.glass;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(colour ?? "")?.[1];
  if (!hex) return TONE.plain;
  const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex;
  const [r, g, b] = [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  const saturation = max === min ? 0 : (max - min) / (1 - Math.abs(2 * lightness - 1));
  if (saturation > 0.22) {
    const sector = max === r ? ((g - b) / (max - min) + 6) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4;
    const hue = sector * 60;
    // Sand, beige and ochre are the ordinary stone here; green, blue, red and orange — painted or copper roofs.
    if (hue < 25 || hue > 65) return TONE.copper;
    return lightness > 0.85 ? TONE.light : TONE.plain;
  }
  if (lightness < 0.36) return TONE.dark;
  return lightness > 0.8 ? TONE.light : TONE.plain;
}

function heightsOf(tags: Tags, area: number, minSide: number) {
  const type = tags["building:part"] && tags["building:part"] !== "yes" ? tags["building:part"] : tags.building ?? "yes";
  const levels = levelsOf(tags["building:levels"]);
  const roofLevels = levelsOf(tags["roof:levels"]) ?? 0;
  let height = parseLength(tags.height) ?? (levels !== null ? levels * 3.1 + roofLevels * 2.5 + (levels > 0 ? 1 : 0) : null) ?? defaultHeight(type, area);
  const minLevel = levelsOf(tags["building:min_level"]);
  const minHeight = parseLength(tags.min_height) ?? (minLevel !== null ? minLevel * 3.1 : 0);
  const roof = roofOf(tags["roof:shape"]);
  const defaultRoof =
    roof === ROOF.dome || roof === ROOF.onion ? minSide * 0.5 : roof === ROOF.gabled || roof === ROOF.hipped || roof === ROOF.round ? Math.min(7, Math.max(1.2, minSide * 0.32)) : minSide * 0.4;
  let roofHeight = roof === ROOF.flat ? 0 : parseLength(tags["roof:height"]) ?? (roofLevels ? roofLevels * 2.5 : defaultRoof);
  height = Math.max(height, minHeight + 1);
  roofHeight = Math.min(roofHeight, Math.max(0, height - minHeight - 0.5));
  return { height, minHeight, roof, roofHeight, type };
}

// Names of cultural buildings in Russian, Kazakh and English (many are tagged in Kazakh only: мұражай, кітапхана…).
const CULTURAL_NAME =
  /музей|мұражай|museum|театр|theatre|theater|филармони|philharmoni|консерватори|conservatory|библиотек|кітапхана|library|собор|церк|шіркеу|church|cathedral|мечет|мешіт|mosque|синагог|synagogue|обсерватори|observatory|мавзолей|кесене|академия наук|ғылым академия|академия искусств|дворец|кинотеатр|дом офицеров|радиотелецентр|британский технический/i;

function kindOf(tags: Tags, type: string, area: number, height: number): number {
  if (tags.historic || tags.heritage || /^(theatre|arts_centre|place_of_worship|library|cinema|planetarium)$/.test(tags.amenity ?? "")) return BUILDING_KIND.cultural;
  if (/^(cathedral|church|chapel|mosque|temple|synagogue|shrine|museum)$/.test(type) || /^(museum|gallery)$/.test(tags.tourism ?? "")) return BUILDING_KIND.cultural;
  if (CULTURAL_NAME.test(nameOf(tags))) return BUILDING_KIND.cultural;
  if (/^(office|commercial|hotel)$/.test(type) && height >= 60) return BUILDING_KIND.glass;
  if (/^(house|detached|semidetached_house|bungalow|cabin|terrace)$/.test(type) || (type === "yes" && area < 200 && height <= 8)) return BUILDING_KIND.house;
  if (/^(apartments|residential|dormitory)$/.test(type)) return BUILDING_KIND.residential;
  if (/^(industrial|warehouse|manufacture|garage|garages|shed|service|hangar)$/.test(type)) return BUILDING_KIND.industrial;
  if (/^(school|university|college|kindergarten|hospital|public|government|civic|train_station|transportation)$/.test(type)) return BUILDING_KIND.civic;
  if (/^(commercial|retail|office|supermarket|hotel|mall)$/.test(type)) return BUILDING_KIND.commercial;
  return BUILDING_KIND.generic;
}

// ---------- landmarks ----------

type LandmarkRule = {
  /** Stable id: the site's camera stops refer to it. */
  id: string;
  /** `building` — drawn from its outline and 3D parts in OpenStreetMap; the others — dedicated models on the site. */
  kind: LandmarkKind;
  label: string;
  match: (tags: Tags) => boolean;
  near?: { lat: number; lon: number; radius: number };
  /** Height of a dedicated model when OpenStreetMap gives none, m. */
  height?: number;
  /** Footprint for point features, m. */
  size?: [number, number];
  /** Parts from this height up are the building's crown (accent colour), m. */
  crownFrom?: number;
  /** Where the front looks (models with a front), radians: 0 = east, π/2 = south. */
  front?: number;
  /** How far the model's platform reaches past the mapped outline, as a share of it. */
  platform?: number;
};

const nameOf = (tags: Tags) => `${tags.name ?? ""}|${tags["name:ru"] ?? ""}|${tags["name:en"] ?? ""}|${tags["name:kk"] ?? ""}`;
const buildingNamed = (pattern: RegExp) => (tags: Tags) => Boolean(tags.building) && pattern.test(nameOf(tags));
const isBroadcastTower = (tags: Tags) => tags.man_made === "tower" && /communication/.test(tags["tower:type"] ?? "");

const LANDMARK_RULES: LandmarkRule[] = [
  // Dedicated models.
  { id: "tv-tower", kind: "tv-tower", label: "Алматинская телебашня", height: 371.5, size: [40, 40], match: isBroadcastTower, near: { lat: 43.2287, lon: 76.9763, radius: 900 } },
  // The 1950s lattice TV tower a few blocks west of Republic square (192 m); without a model it would be a low box.
  { id: "old-tv-tower", kind: "old-tv-tower", label: "Старая телебашня", height: 192, size: [20, 20], match: isBroadcastTower, near: { lat: 43.2387, lon: 76.9402, radius: 250 } },
  { id: "cathedral", kind: "cathedral", label: "Вознесенский собор", height: 56, size: [48, 30], match: (t) => /вознесенск/i.test(nameOf(t)) && (Boolean(t.building) || t.amenity === "place_of_worship") },
  { id: "memorial-glory", kind: "memorial-glory", label: "Мемориал Славы", height: 11, size: [6, 13], front: Math.PI, match: buildingNamed(/мемориал славы/i) },
  { id: "independence", kind: "independence", label: "Монумент Независимости", height: 28, size: [60, 60], match: (t) => /монумент независимости|тәуелсіздік монумент|independence monument/i.test(nameOf(t)) },
  // The circus has no name in OpenStreetMap: two round parts on Abay avenue.
  { id: "circus", kind: "circus", label: "Цирк", height: 28, platform: 1.26, match: (t) => Boolean(t["building:part"]), near: { lat: 43.23918, lon: 76.9173, radius: 60 } },
  { id: "palace-republic", kind: "palace-republic", label: "Дворец Республики", height: 30, match: buildingNamed(/дворец республики|palace of the republic/i) },
  { id: "stadium", kind: "stadium", label: "Центральный стадион", height: 26, match: (t) => t.leisure === "stadium" && /центральн|central/i.test(nameOf(t)) },
  { id: "sunkar", kind: "sunkar", label: "Трамплины «Сункар»", height: 120, match: (t) => t.sport === "ski_jumping" },
  // The ice itself: its oval gives the direction of the whole stadium.
  { id: "medeu", kind: "medeu", label: "Медеу", height: 20, match: (t) => t.leisure === "ice_rink", near: { lat: 43.1576, lon: 77.0587, radius: 600 } },
  // Drawn from their 3D parts.
  { id: "hotel-kazakhstan", kind: "building", label: "Гостиница «Казахстан»", crownFrom: 90, match: buildingNamed(/(^|\|)гостиница\s+[«"]?казахстан|kazakhstan hotel|hotel kazakhstan/i), near: { lat: 43.2445, lon: 76.9565, radius: 700 } },
  { id: "esentai-tower", kind: "building", label: "Esentai Tower", match: buildingNamed(/esentai tower/i) },
  { id: "esentai-mall", kind: "building", label: "Esentai Mall", match: buildingNamed(/esentai mall/i) },
  { id: "almaty-towers", kind: "building", label: "Almaty Towers", match: buildingNamed(/almaty towers|алматы тауэрс/i) },
  { id: "opera", kind: "building", label: "Театр оперы и балета имени Абая", match: buildingNamed(/оперы и балета|opera and ballet/i) },
  { id: "akimat", kind: "building", label: "Акимат", match: buildingNamed(/акимат города/i), near: { lat: 43.2378, lon: 76.9455, radius: 600 } },
  { id: "residence", kind: "building", label: "Резиденция Президента", match: buildingNamed(/резиденция президента/i) },
  { id: "central-museum", kind: "building", label: "Центральный государственный музей", match: buildingNamed(/центральный государственный музей/i) },
  { id: "palace-pupils", kind: "building", label: "Дворец школьников", match: buildingNamed(/дворец школьников/i) },
  { id: "kasteev-museum", kind: "building", label: "Музей искусств имени Кастеева", match: buildingNamed(/музей искусств имени а\.? ?кастеева/i) },
  { id: "academy", kind: "building", label: "Академия наук", match: buildingNamed(/национальная академия наук/i) },
  { id: "national-library", kind: "building", label: "Национальная библиотека", match: buildingNamed(/национальная библиотека/i) },
  { id: "kbtu", kind: "building", label: "Старый Дом правительства (КБТУ)", match: buildingNamed(/британский технический/i) },
  { id: "arasan", kind: "building", label: "Арасан", match: buildingNamed(/арасан|arasan/i) },
  { id: "house-of-officers", kind: "building", label: "Дом офицеров", match: buildingNamed(/дом офицеров/i) },
  { id: "central-mosque", kind: "building", label: "Центральная мечеть", match: buildingNamed(/центральная мечеть/i) },
  { id: "green-bazaar", kind: "building", label: "Зелёный базар", match: buildingNamed(/зел[её]ный базар|green bazaar/i) },
  { id: "almaty-theatre", kind: "building", label: "Театр «Алматы»", match: buildingNamed(/(^|\|)театр алматы/i) },
  { id: "hotel-almaty", kind: "building", label: "Гостиница «Алматы»", match: (t) => t.tourism === "hotel" && Boolean(t.building) && /(^|\|)алматы(\||$)/i.test(nameOf(t)) },
];

/** A general model for a cultural building that OpenStreetMap knows by its outline only. */
function generalModel(tags: Tags, area: number): "church" | "mosque" | "theatre" | null {
  const name = nameOf(tags);
  // Parish houses, Sunday schools and shops are tagged as churches too: low, or named for what they are.
  const isParish = /лавка|школа|мектеп/i.test(name) || (parseLength(tags.height) ?? 99) < 6;
  if (/^(church|cathedral|chapel)$/.test(tags.building ?? "") || (tags.religion === "christian" && /orthodox/.test(tags.denomination ?? ""))) return area >= 120 && !isParish ? "church" : null;
  if (tags.building === "mosque" || (tags.amenity === "place_of_worship" && tags.religion === "muslim")) return area >= 150 ? "mosque" : null;
  if ((tags.amenity === "theatre" || /театр|филармони/i.test(name)) && !/амфитеатр|кинотеатр/i.test(name)) return area >= 1500 ? "theatre" : null;
  return null;
}

const distanceTo = (element: OsmElement, near: { lat: number; lon: number }) => {
  const p = element.lat !== undefined && element.lon !== undefined ? { lat: element.lat, lon: element.lon } : element.geometry?.[0] ?? element.members?.find((m) => m.geometry)?.geometry?.[0];
  if (!p) return Infinity;
  const a = geoToTrue(p.lat, p.lon, META_BASE);
  const b = geoToTrue(near.lat, near.lon, META_BASE);
  return Math.hypot(a.x - b.x, a.z - b.z);
};

const round1 = (value: number) => Math.round(value * 10) / 10;
const round4 = (value: number) => Math.round(value * 1e4) / 1e4;

/** The side of a rectangle that looks closest to a direction; the length is measured along it. */
function facing(rect: Rect, direction: number) {
  let best = { angle: rect.angle, length: rect.length, width: rect.width };
  let score = -Infinity;
  for (let k = 0; k < 4; k += 1) {
    const angle = rect.angle + (k * Math.PI) / 2;
    const value = Math.cos(angle - direction);
    if (value > score) {
      score = value;
      best = k % 2 ? { angle, length: rect.width, width: rect.length } : { angle, length: rect.length, width: rect.width };
    }
  }
  return best;
}

/** A point that is certainly inside a ring (the centroid of an L-shaped part may be outside it). */
function interiorPoint(ring: Point[]): Point {
  const c = centroid(ring);
  if (pointInPolygon(c, ring)) return c;
  const crossings: number[] = [];
  ring.forEach(([x1, z1], index) => {
    const [x2, z2] = ring[(index + 1) % ring.length];
    if (z1 > c[1] !== z2 > c[1]) crossings.push(x1 + ((x2 - x1) * (c[1] - z1)) / (z2 - z1));
  });
  crossings.sort((a, b) => a - b);
  let best: Point = c;
  let widest = 0;
  for (let i = 0; i + 1 < crossings.length; i += 2) {
    if (crossings[i + 1] - crossings[i] > widest) {
      widest = crossings[i + 1] - crossings[i];
      best = [(crossings[i] + crossings[i + 1]) / 2, c[1]];
    }
  }
  return best;
}

// ---------- order: neighbours side by side, so their differences are small and the file too ----------

/** The place of a point on the Hilbert curve over the map. */
function hilbert(x: number, z: number): number {
  let px = quantize(x, EXTENT);
  let pz = quantize(z, EXTENT);
  let at = 0;
  for (let side = 32768; side > 0; side /= 2) {
    const rx = px & side ? 1 : 0;
    const rz = pz & side ? 1 : 0;
    at += side * side * ((3 * rx) ^ rz);
    if (!rz) {
      if (rx) [px, pz] = [65535 - px, 65535 - pz];
      [px, pz] = [pz, px];
    }
  }
  return at;
}

const sorted = <T>(items: T[], at: (item: T) => [number, number]): T[] =>
  items.map((item) => ({ item, key: hilbert(...at(item)) })).sort((a, b) => a.key - b.key).map(({ item }) => item);

/** Shapes of one kind follow the curve; ones that are looked for by their order keep it. */
function sortShapes(source: { kind: number[]; start: number[]; count: number[]; coords: number[] }, keep: number[]) {
  const all = source.kind.map((kind, i) => ({ kind, points: source.coords.slice(source.start[i] * 2, (source.start[i] + source.count[i]) * 2) }));
  const at = (q: number) => (q / 65535) * 2 * EXTENT - EXTENT;
  const ordered = [...new Set(source.kind)].sort((a, b) => a - b).flatMap((kind) => {
    const own = all.filter((shape) => shape.kind === kind);
    return keep.includes(kind) ? own : sorted(own, ({ points }) => [at(points[0]), at(points[1])]);
  });
  let start = 0;
  source.kind = ordered.map(({ kind }) => kind);
  source.count = ordered.map(({ points }) => points.length / 2);
  source.start = source.count.map((count) => (start += count) - count);
  source.coords = ordered.flatMap(({ points }) => points);
}

// ---------- main ----------

async function main() {
  await mkdir(CACHE, { recursive: true });
  await mkdir(path.dirname(OUT), { recursive: true });

  const bbox = (radius: number) => {
    const dLat = radius / M.lat;
    const dLon = radius / M.lon;
    return [CENTER.lat - dLat, CENTER.lon - dLon, CENTER.lat + dLat, CENTER.lon + dLon];
  };
  const buildingBox = bbox(BUILDING_REACH);
  const groundBox = bbox(GEO_RADIUS + 500);
  const B = buildingBox.map((v) => v.toFixed(5)).join(",");

  console.log("1. OpenStreetMap");
  const buildingElements = await overpassTiled(
    "buildings",
    buildingBox,
    4,
    (b) => `[out:json][timeout:180];(way["building"](${b});relation["building"]["type"="multipolygon"](${b});way["building:part"](${b});relation["building:part"]["type"="multipolygon"](${b}););out geom;`,
  );
  // Landmarks: a name search times out on the public servers. Named buildings are already in the building tiles and
  // stadiums / ski jumps come with the ground tiles; ask only for what they lack, by tag (cheap), plus Medeu.
  const medeuBox = [43.1576 - 0.015, 77.0587 - 0.02, 43.1576 + 0.015, 77.0587 + 0.02].map((v) => v.toFixed(5)).join(",");
  const landmarkElements = [
    ...(await overpass(
      "landmarks-tags",
      `[out:json][timeout:120];(nwr["man_made"~"^(tower|obelisk)$"](${B});nwr["historic"~"^(monument|memorial)$"](${B});nwr["sport"="ski_jumping"](${B});nwr["leisure"="stadium"](${B}););out geom;`,
    )),
    ...(await overpass(
      "landmarks-medeu",
      `[out:json][timeout:120];(nwr["name"~"Медеу|Medeu|Медео"](${medeuBox});nwr["leisure"~"^(stadium|ice_rink|sports_centre)$"](${medeuBox});nwr["man_made"="dam"](${medeuBox}););out geom;`,
    )),
  ];
  const groundElements = await overpassTiled(
    "ground",
    groundBox,
    3,
    (g) => `[out:json][timeout:180];(way["leisure"~"^(park|garden|recreation_ground|nature_reserve)$"](${g});relation["leisure"~"^(park|garden|nature_reserve)$"](${g});way["landuse"~"^(forest|grass|recreation_ground|cemetery|meadow|orchard|village_green)$"](${g});relation["landuse"~"^(forest|grass|cemetery|meadow|orchard)$"](${g});way["natural"~"^(wood|water|scrub|grassland|glacier)$"](${g});relation["natural"~"^(wood|water|scrub|glacier)$"](${g});way["waterway"="riverbank"](${g});way["place"="square"](${B});way["highway"="pedestrian"]["area"="yes"](${B});way["leisure"~"^(stadium|pitch|track)$"](${B}););out geom;`,
  );
  const lineElements = await overpassTiled(
    "lines",
    groundBox,
    3,
    (g) => `[out:json][timeout:180];(way["highway"~"^(motorway|trunk|primary|secondary|tertiary)(_link)?$"](${g});way["waterway"~"^(river|stream|canal)$"](${g});way["railway"~"^(rail|light_rail|tram)$"](${g});way["aerialway"~"^(cable_car|gondola|chair_lift|mixed_lift)$"](${g}););out geom;`,
  );
  const streetElements = await overpassTiled(
    "streets",
    buildingBox,
    3,
    (b) => `[out:json][timeout:180];way["highway"~"^(residential|unclassified|living_street|pedestrian)$"](${b});out geom;`,
  );
  lineElements.push(...streetElements, ...landmarkElements.filter((element) => element.tags?.waterway === "dam" || element.tags?.man_made === "dam"));
  console.log(`  buildings ${buildingElements.length}, landmarks ${landmarkElements.length}, ground ${groundElements.length}, lines ${lineElements.length}`);

  console.log("2. Elevation");
  const [south, west, north, east] = bbox(GEO_RADIUS + 1500);
  const dem = await loadDem(south, west, north, east);
  const elevationAtTrue = ([x, z]: Point) => {
    const g = trueToGeo(x, z, META_BASE);
    return dem(g.lat, g.lon);
  };

  console.log("3. Landmarks");
  const allElements = new Map<string, OsmElement>();
  for (const element of [...buildingElements, ...landmarkElements, ...groundElements]) allElements.set(`${element.type}/${element.id}`, element);
  const buildingOutlines: Point[][] = [];
  for (const element of buildingElements) {
    if (element.tags?.building && element.tags.building !== "no") buildingOutlines.push(...outerRings(element));
  }
  const landmarks: Landmark[] = [];
  /** OSM buildings whose centre is inside are not drawn: a dedicated model stands there. */
  const exclusion: Point[][] = [];
  /** Landmarks drawn from OSM, by element: the group number is known when the buildings are written. */
  const osmLandmarks = new Map<string, LandmarkRule>();
  for (const rule of LANDMARK_RULES) {
    let candidates = [...allElements.values()].filter((element) => element.tags && rule.match(element.tags));
    const { near } = rule;
    if (near) candidates = candidates.filter((element) => distanceTo(element, near) <= near.radius);
    // Prefer an area (way/relation) — the biggest one; a point is used only if nothing else matched.
    const measured = candidates
      .map((element) => {
        const ring = outerRings(element).sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)))[0] ?? null;
        return { element, ring, area: ring ? Math.abs(signedArea(ring)) : 0 };
      })
      .sort((a, b) => b.area - a.area);
    if (!measured.length) {
      console.warn(`  ! not found: ${rule.label}`);
      continue;
    }
    const { element } = measured[0];
    if (rule.kind === "building") {
      osmLandmarks.set(`${element.type}/${element.id}`, rule);
      continue;
    }
    let ring: Point[] | null = measured[0].ring;
    if (!ring && element.lat !== undefined && element.lon !== undefined) {
      // A point (POI): use the building outline around it, if any.
      const point = toTrue({ lat: element.lat, lon: element.lon });
      ring = buildingOutlines.find((outline) => pointInPolygon(point, outline)) ?? null;
      if (!ring && rule.size) {
        const [length, width] = rule.size;
        const [x, z] = point;
        ring = [[x - length / 2, z - width / 2], [x + length / 2, z - width / 2], [x + length / 2, z + width / 2], [x - length / 2, z + width / 2]];
      }
    }
    if (!ring) {
      console.warn(`  ! no shape: ${rule.label}`);
      continue;
    }
    const rect = minRect(ring);
    const tagged = parseLength(element.tags?.height);
    const landmark: Landmark = {
      id: rule.id,
      kind: rule.kind,
      name: rule.label,
      x: 0,
      z: 0,
      angle: round4(rect.angle),
      length: round1(Math.max(rect.length, rule.size?.[0] ?? 0)),
      width: round1(Math.max(rect.width, rule.size?.[1] ?? 0)),
      height: tagged && tagged > 5 ? tagged : rule.height ?? 0,
    };
    let centre: Point = [rect.cx, rect.cz];
    if (rule.front !== undefined) {
      const front = facing(rect, rule.front);
      Object.assign(landmark, { angle: round4(front.angle), length: round1(front.length), width: round1(front.width) });
    }
    if (rule.kind === "sunkar") {
      // Every inrun is mapped as a building named by its K-point; the hills run down to a common outrun.
      const hills = buildingElements.flatMap((building) => {
        const k = Number(/^K-(\d+)$/.exec(building.tags?.name ?? "")?.[1]);
        const outline = k ? outerRings(building)[0] : undefined;
        if (!outline) return [];
        const r = minRect(outline);
        if (Math.hypot(r.cx - rect.cx, r.cz - rect.cz) > 500) return [];
        const end = (sign: number): Point => [r.cx + (sign * Math.cos(r.angle) * r.length) / 2, r.cz + (sign * Math.sin(r.angle) * r.length) / 2];
        const [top, takeoff] = elevationAtTrue(end(1)) > elevationAtTrue(end(-1)) ? [end(1), end(-1)] : [end(-1), end(1)];
        const inrun = Math.hypot(takeoff[0] - top[0], takeoff[1] - top[1]);
        const run = 25 + 1.9 * k;
        const finish: Point = [takeoff[0] + ((takeoff[0] - top[0]) / inrun) * run, takeoff[1] + ((takeoff[1] - top[1]) / inrun) * run];
        exclusion.push(outline);
        return [{ k, points: [top, takeoff, finish] }];
      });
      const xs = hills.flatMap((hill) => hill.points.map((p) => p[0]));
      const zs = hills.flatMap((hill) => hill.points.map((p) => p[1]));
      centre = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
      Object.assign(landmark, {
        angle: 0,
        length: round1(Math.max(...xs) - Math.min(...xs)),
        width: round1(Math.max(...zs) - Math.min(...zs)),
        tracks: hills.sort((a, b) => b.k - a.k).map((hill) => [hill.k, ...hill.points.flatMap((p) => [round1(p[0] - centre[0]), round1(p[1] - centre[1])])]),
      });
    } else if (rule.kind !== "stadium" && rule.kind !== "medeu") {
      // What the model covers: it is larger than the mapped outline, with a little margin around it.
      const reach = landmarkScale(rule.kind).across * (rule.platform ?? 1);
      const [cx, cz] = centroid(ring);
      exclusion.push(ring.map(([x, z]): Point => {
        const k = reach + 4 / (Math.hypot(x - cx, z - cz) || 1);
        return [cx + (x - cx) * k, cz + (z - cz) * k];
      }));
    } else exclusion.push(ring);
    const at = compress(centre[0], centre[1], META_BASE);
    landmark.x = round1(at.x);
    landmark.z = round1(at.z);
    landmarks.push(landmark);
    console.log(`  ${rule.id}: ${Math.round(landmark.length)}×${Math.round(landmark.width)} m, ${Math.round(Math.hypot(at.x, at.z))} m from the middle${landmark.tracks ? `, hills K-${landmark.tracks.map((track) => track[0]).join(", K-")}` : ""}`);
  }

  console.log("4. Terrain");
  const terrainElevation = new Float32Array(TERRAIN_SIZE * TERRAIN_SIZE);
  const gridAt = (index: number) => -EXTENT + (index / (TERRAIN_SIZE - 1)) * 2 * EXTENT;
  let baseElevation = Infinity;
  for (let iz = 0; iz < TERRAIN_SIZE; iz += 1) {
    for (let ix = 0; ix < TERRAIN_SIZE; ix += 1) {
      const x = gridAt(ix);
      const z = gridAt(iz);
      const t = decompress(x, z, META_BASE);
      const elevation = elevationAtTrue([t.x, t.z]);
      terrainElevation[iz * TERRAIN_SIZE + ix] = elevation;
      if (Math.hypot(x, z) <= MODEL_RADIUS) baseElevation = Math.min(baseElevation, elevation);
    }
  }
  // Medeu stands on a built terrace, and in the compressed ring its valley is narrower than the rink: level the ground.
  const rink = landmarks.find((landmark) => landmark.kind === "medeu");
  if (rink) {
    const scale = landmarkScale("medeu").across;
    const radius = (rink.width / 2 + 34) * scale;
    const half = ((rink.length - rink.width) / 2) * scale;
    const c = Math.cos(rink.angle);
    const s = Math.sin(rink.angle);
    const fromRink = (index: number) => {
      const x = gridAt(index % TERRAIN_SIZE) - rink.x;
      const z = gridAt(Math.floor(index / TERRAIN_SIZE)) - rink.z;
      const along = x * c + z * s;
      return Math.hypot(Math.max(0, Math.abs(along) - half), z * c - x * s);
    };
    let sum = 0;
    let count = 0;
    terrainElevation.forEach((elevation, index) => {
      if (fromRink(index) > radius) return;
      sum += elevation;
      count += 1;
    });
    const level = sum / Math.max(1, count);
    terrainElevation.forEach((elevation, index) => {
      const t = Math.min(1, Math.max(0, (fromRink(index) - radius) / (radius * 0.9)));
      if (t < 1) terrainElevation[index] = level + (elevation - level) * t * t * (3 - 2 * t);
    });
    console.log(`  terrace at Medeu: ${Math.round(level)} m, ${count} grid points`);
  }
  baseElevation = Math.floor(baseElevation - 2);
  const terrainHeights = new Int16Array(TERRAIN_SIZE * TERRAIN_SIZE);
  terrainElevation.forEach((elevation, index) => {
    terrainHeights[index] = Math.max(-32768, Math.min(32767, Math.round((elevation - baseElevation) * 10)));
  });

  console.log("5. Buildings");
  type Raw = Polygon & { key: string; tags: Tags; area: number; c: Point; isPart: boolean };
  const raws: Raw[] = [];
  for (const element of buildingElements) {
    const tags = element.tags ?? {};
    const isPart = Boolean(tags["building:part"]) && tags["building:part"] !== "no";
    if (!isPart && (!tags.building || tags.building === "no")) continue;
    if (tags.location === "underground" || (Number(tags.layer) < 0 && !isPart) || tags.building === "construction") continue;
    for (const { ring, holes } of polygonsOf(element)) {
      const area = Math.abs(signedArea(ring));
      if (area < (isPart ? 1.2 : 20)) continue;
      const c = interiorPoint(ring);
      if (exclusion.some((zone) => pointInPolygon(c, zone))) continue;
      raws.push({ key: `${element.type}/${element.id}`, tags, ring, holes, area, c, isPart });
    }
  }

  // Simple 3D Buildings: parts belong to the smallest outline around them and are drawn instead of it.
  const cell = 150;
  const cellKey = (x: number, z: number) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  const outlineIndex = new Map<string, Raw[]>();
  for (const outline of raws) {
    if (outline.isPart) continue;
    const xs = outline.ring.map((p) => p[0]);
    const zs = outline.ring.map((p) => p[1]);
    for (let gx = Math.floor(Math.min(...xs) / cell); gx <= Math.floor(Math.max(...xs) / cell); gx += 1) {
      for (let gz = Math.floor(Math.min(...zs) / cell); gz <= Math.floor(Math.max(...zs) / cell); gz += 1) {
        const list = outlineIndex.get(`${gx},${gz}`) ?? [];
        list.push(outline);
        outlineIndex.set(`${gx},${gz}`, list);
      }
    }
  }
  const partsOf = new Map<Raw, Raw[]>();
  const orphans: Raw[] = [];
  for (const part of raws) {
    if (!part.isPart) continue;
    let parent: Raw | null = null;
    for (const outline of outlineIndex.get(cellKey(part.c[0], part.c[1])) ?? []) {
      if ((!parent || outline.area < parent.area) && outline.area > part.area * 0.6 && pointInPolygon(part.c, outline.ring)) parent = outline;
    }
    if (parent) partsOf.set(parent, [...(partsOf.get(parent) ?? []), part]);
    else orphans.push(part);
  }

  // Streets near a building tell where its front is.
  const streetWeight: Record<string, number> = { motorway: 1, trunk: 0.8, primary: 0.55, secondary: 0.6, tertiary: 0.75, pedestrian: 0.7 };
  const streets = lineElements
    .filter((element) => element.tags?.highway && element.geometry)
    .map((element) => ({ weight: streetWeight[(element.tags?.highway ?? "").replace(/_link$/, "")] ?? 1, points: (element.geometry ?? []).map(toTrue) }));
  const streetFront = (rect: Rect): number => {
    let best = Infinity;
    let direction = rect.angle;
    for (const { weight, points } of streets) {
      for (let i = 0; i + 1 < points.length; i += 1) {
        const [ax, az] = points[i];
        const [bx, bz] = points[i + 1];
        const dx = bx - ax;
        const dz = bz - az;
        const t = Math.min(1, Math.max(0, ((rect.cx - ax) * dx + (rect.cz - az) * dz) / (dx * dx + dz * dz || 1)));
        const px = ax + dx * t - rect.cx;
        const pz = az + dz * t - rect.cz;
        const distance = Math.hypot(px, pz);
        if (distance > 260 || distance * weight >= best) continue;
        best = distance * weight;
        direction = Math.atan2(pz, px);
      }
    }
    return direction;
  };
  // The entrance of a mosque is opposite the direction of Mecca: from Almaty it looks to the east-north-east.
  const FRONT_OF_MOSQUE = (-23 * Math.PI) / 180;

  const boxes: number[] = [];
  const fp = {
    kind: [] as number[],
    start: [] as number[],
    count: [] as number[],
    coords: [] as number[],
    height: [] as number[],
    minHeight: [] as number[],
    roofHeight: [] as number[],
    roof: [] as number[],
    tone: [] as number[],
    group: [] as number[],
  };
  /** Past the true-scale disc buildings shrink with the map under them. */
  const shrinkAt = ([x, z]: Point) => {
    const r = Math.hypot(x, z);
    return r <= TRUE_RADIUS ? 1 : Math.sqrt((COMPRESSION * (TRUE_RADIUS + (r - TRUE_RADIUS) * COMPRESSION)) / r);
  };
  /** Thinned towards the edge of the downloaded square, so the city does not end with a straight line. */
  const isKept = ([x, z]: Point) => {
    if (Math.hypot(x, z) <= TRUE_RADIUS) return true;
    const noise = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
    return noise * 350 < BUILDING_REACH - Math.max(Math.abs(x), Math.abs(z));
  };
  type Solid = { height: number; minHeight: number; roof: number; roofHeight: number };
  const writeFootprint = (raw: Raw, solid: Solid, look: { kind: number; group: number; tone: number; tolerance: number }, anchor: Point) => {
    const limit = (ring: Point[], most: number) => {
      let result = simplifyRing(ring, look.tolerance);
      for (let tolerance = look.tolerance * 2; result.length > most; tolerance *= 2) result = simplifyRing(ring, tolerance);
      return result;
    };
    const holes = raw.holes.filter((hole) => Math.abs(signedArea(hole)) > (look.group ? 20 : 80)).map((hole) => limit(hole, 32));
    const outer = limit(raw.ring, 72);
    const ring = holes.length ? cutHoles(outer, holes) : outer;
    const scale = shrinkAt(anchor);
    const origin = compress(anchor[0], anchor[1], META_BASE);
    const lift = (1 + scale) / 2;
    fp.kind.push(look.kind);
    fp.start.push(fp.coords.length / 2);
    fp.count.push(ring.length);
    for (const [x, z] of ring) fp.coords.push(quantize(origin.x + (x - anchor[0]) * scale, EXTENT), quantize(origin.z + (z - anchor[1]) * scale, EXTENT));
    const decimetres = (value: number) => Math.min(65535, Math.max(0, Math.round(value * lift * 10)));
    fp.height.push(decimetres(solid.height));
    fp.minHeight.push(decimetres(solid.minHeight));
    // A roof shape would close the courtyard.
    fp.roofHeight.push(holes.length ? 0 : decimetres(solid.roofHeight));
    fp.roof.push(holes.length ? ROOF.flat : solid.roof);
    fp.tone.push(look.tone);
    fp.group.push(look.group);
  };
  const hasHeight = (tags: Tags) => parseLength(tags.height) !== null || levelsOf(tags["building:levels"]) !== null;
  /** Share of an outline covered by the parts that stand on the ground. */
  const coverage = (outline: Raw, standing: Raw[]) => {
    const xs = outline.ring.map((p) => p[0]);
    const zs = outline.ring.map((p) => p[1]);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    let inside = 0;
    let covered = 0;
    for (let i = 0; i < 256; i += 1) {
      const p: Point = [x0 + ((x1 - x0) * ((i % 16) + 0.5)) / 16, z0 + ((z1 - z0) * (Math.floor(i / 16) + 0.5)) / 16];
      if (!pointInPolygon(p, outline.ring)) continue;
      inside += 1;
      if (standing.some((part) => pointInPolygon(p, part.ring))) covered += 1;
    }
    return inside ? covered / inside : 1;
  };

  let groups = 0;
  let detailed = 0;
  let detailedPieces = 0;
  const general = { church: 0, mosque: 0, theatre: 0 };
  for (const raw of raws) {
    if (raw.isPart || !isKept(raw.c)) continue;
    const at = compress(raw.c[0], raw.c[1], META_BASE);
    if (Math.hypot(at.x, at.z) + Math.sqrt(raw.area) / 2 > MODEL_RADIUS - 30) continue;
    const rect = minRect(raw.ring);
    const own = heightsOf(raw.tags, raw.area, rect.width);
    const rule = osmLandmarks.get(raw.key);
    const parts = (partsOf.get(raw) ?? []).map((part) => {
      const solid = heightsOf(part.tags, part.area, minRect(part.ring).width);
      // A part without a height of its own is as high as the building; its dome rises above that.
      if (!hasHeight(part.tags)) {
        const domed = solid.roof === ROOF.dome || solid.roof === ROOF.onion;
        solid.height = Math.max(solid.minHeight + 1, own.height + (domed ? Math.min(6, solid.roofHeight) : 0));
      }
      return { part, solid };
    });
    const top = Math.max(own.height, ...parts.map(({ solid }) => solid.height));
    const kind = rule ? BUILDING_KIND.landmark : kindOf(raw.tags, own.type, raw.area, top);
    const isCultural = kind === BUILDING_KIND.landmark || kind === BUILDING_KIND.cultural;

    const model = kind === BUILDING_KIND.cultural && parts.length < 4 ? generalModel(raw.tags, raw.area) : null;
    if (model) {
      const front = facing(rect, model === "church" ? Math.PI : model === "mosque" ? FRONT_OF_MOSQUE : streetFront(rect));
      const centre = compress(rect.cx, rect.cz, META_BASE);
      landmarks.push({
        id: `${model}-${raw.key.split("/")[1]}`,
        kind: model,
        name: raw.tags["name:ru"] ?? raw.tags.name ?? "",
        x: round1(centre.x),
        z: round1(centre.z),
        angle: round4(front.angle),
        length: round1(front.length),
        width: round1(front.width),
        height: parseLength(raw.tags.height) ?? 0,
      });
      general[model] += 1;
      continue;
    }

    if (!isCultural && !parts.length) {
      const simplified = simplifyRing(raw.ring, 0.7);
      const rectangular = raw.area / Math.max(1, rect.length * rect.width) >= 0.82;
      const courtyard = raw.holes.some((hole) => Math.abs(signedArea(hole)) > 80);
      // Most buildings: a rectangle describes them.
      if (own.roof === ROOF.flat && own.minHeight < 0.5 && rectangular && simplified.length <= 8 && !courtyard) {
        const scale = shrinkAt(raw.c);
        const centre = compress(rect.cx, rect.cz, META_BASE);
        boxes.push(
          quantize(centre.x, EXTENT),
          quantize(centre.z, EXTENT),
          Math.min(65535, Math.round(rect.length * scale * 10)),
          Math.min(65535, Math.round(rect.width * scale * 10)),
          Math.round((rect.angle / Math.PI) * 65535) % 65536,
          Math.min(65535, Math.round(own.height * ((1 + scale) / 2) * 10)),
          kind,
        );
      } else writeFootprint(raw, own, { kind, group: 0, tone: 0, tolerance: 0.7 }, raw.c);
      continue;
    }

    groups += 1;
    const group = groups;
    const toneFor = (tags: Tags, solid: Solid) => {
      const wall = toneOf(tags["building:colour"], tags["building:material"] ?? tags["building:facade:material"]);
      const roof = toneOf(tags["roof:colour"], tags["roof:material"]);
      if (!isCultural) return (wall === TONE.glass ? TONE.glass : TONE.plain) | ((roof === TONE.glass ? TONE.glass : TONE.plain) << 4);
      const crown = rule?.crownFrom !== undefined && solid.minHeight >= rule.crownFrom;
      const domed = solid.roof === ROOF.dome || solid.roof === ROOF.onion || solid.roof === ROOF.cone;
      // Painted walls are still walls; the copper, blue and gold of the roofs is what tells these buildings apart.
      return (crown ? TONE.accent : wall === TONE.copper ? TONE.plain : wall) | ((crown || domed ? TONE.accent : roof) << 4);
    };
    const write = (piece: Raw, solid: Solid) => {
      const tolerance = isCultural ? Math.min(0.7, Math.max(0.12, Math.sqrt(piece.area) * 0.03)) : 0.7;
      writeFootprint(piece, solid, { kind, group, tone: toneFor(piece.tags, solid), tolerance }, raw.c);
    };

    if (!parts.length) write(raw, own);
    else {
      const drawn = parts.filter(({ part }) => part.area >= (isCultural ? 1.2 : 12)).sort((a, b) => a.solid.minHeight - b.solid.minHeight);
      // Bands of one wall are mapped as tall copies of it: each ends where the next one starts.
      drawn.forEach((lower, index) => {
        const upper = drawn.slice(index + 1).find(({ part, solid }) => {
          const sameShape = Math.abs(part.area - lower.part.area) < lower.part.area * 0.02 && Math.hypot(part.c[0] - lower.part.c[0], part.c[1] - lower.part.c[1]) < 0.6;
          return sameShape && solid.minHeight > lower.solid.minHeight;
        });
        if (upper && upper.solid.minHeight < lower.solid.height) Object.assign(lower.solid, { height: upper.solid.minHeight, roof: ROOF.flat, roofHeight: 0 });
      });
      // Only some volumes are mapped: the outline fills the rest as a low base.
      const standing = drawn.filter(({ solid }) => solid.minHeight < 3.5);
      if (coverage(raw, standing.map(({ part }) => part)) < 0.55) {
        const lowest = Math.min(own.height, ...standing.map(({ solid }) => solid.height - solid.roofHeight));
        const height = hasHeight(raw.tags) && own.height < top ? own.height : Math.max(3.5, lowest * (hasHeight(raw.tags) ? 0.6 : 1) - 0.4);
        write(raw, { height, minHeight: 0, roof: ROOF.flat, roofHeight: 0 });
      }
      for (const { part, solid } of drawn) write(part, solid);
      if (isCultural) detailedPieces += drawn.length;
    }
    if (isCultural) detailed += 1;
    if (rule) {
      osmLandmarks.delete(raw.key);
      const centre = compress(rect.cx, rect.cz, META_BASE);
      landmarks.push({
        id: rule.id,
        kind: "building",
        name: rule.label,
        x: round1(centre.x),
        z: round1(centre.z),
        angle: round4(rect.angle),
        length: round1(rect.length),
        width: round1(rect.width),
        height: round1(top),
        group,
      });
      console.log(`  ${rule.id}: ${parts.length} parts, ${Math.round(top)} m high`);
    }
  }
  for (const part of orphans) {
    const at = compress(part.c[0], part.c[1], META_BASE);
    if (part.area < 12 || !isKept(part.c) || Math.hypot(at.x, at.z) + Math.sqrt(part.area) / 2 > MODEL_RADIUS - 30) continue;
    const solid = heightsOf(part.tags, part.area, minRect(part.ring).width);
    writeFootprint(part, solid, { kind: kindOf(part.tags, solid.type, part.area, solid.height), group: 0, tone: 0, tolerance: 0.7 }, part.c);
  }
  for (const rule of osmLandmarks.values()) console.warn(`  ! not drawn: ${rule.label}`);
  console.log(`  boxes ${boxes.length / BOX_STRIDE}, footprints ${fp.kind.length}, buildings with parts ${groups}`);
  console.log(`  cultural buildings ${detailed} with ${detailedPieces} parts; general models: churches ${general.church}, mosques ${general.mosque}, theatres ${general.theatre}`);

  console.log("6. Ground");
  const shapeArrays = () => ({ kind: [] as number[], start: [] as number[], count: [] as number[], coords: [] as number[] });
  const areas = shapeArrays();
  const pushShape = (target: ReturnType<typeof shapeArrays>, kind: number, points: Point[]) => {
    target.kind.push(kind);
    target.start.push(target.coords.length / 2);
    target.count.push(points.length);
    for (const [x, z] of points) target.coords.push(quantize(x, EXTENT), quantize(z, EXTENT));
  };
  const toModel = (ring: Point[]) => ring.map(([x, z]): Point => {
    const p = compress(x, z, META_BASE);
    return [p.x, p.z];
  });
  const insideModel = (points: Point[]) => points.some(([x, z]) => Math.hypot(x, z) <= MODEL_RADIUS + 100);
  for (const element of groundElements) {
    const t = element.tags ?? {};
    const kind =
      t.natural === "water" || t.waterway === "riverbank" ? AREA_KIND.water
      : t.natural === "glacier" ? AREA_KIND.glacier
      : t.landuse === "forest" || t.natural === "wood" ? AREA_KIND.forest
      : t.natural === "scrub" || t.natural === "grassland" ? AREA_KIND.scrub
      : t.landuse === "cemetery" ? AREA_KIND.cemetery
      : t.place === "square" || t.highway === "pedestrian" ? AREA_KIND.plaza
      : /^(stadium|pitch|track)$/.test(t.leisure ?? "") ? AREA_KIND.pitch
      : AREA_KIND.park;
    for (const ring of outerRings(element)) {
      const model = toModel(ring);
      if (!insideModel(model)) continue;
      const [cx, cz] = centroid(ring);
      const simplified = simplifyRing(model, Math.hypot(cx, cz) > TRUE_RADIUS ? 6 : 2);
      if (simplified.length < 3 || Math.abs(signedArea(simplified)) < 250) continue;
      pushShape(areas, kind, simplified);
    }
  }
  const lines = shapeArrays();
  for (const element of lineElements) {
    if (element.type !== "way" || !element.geometry || element.geometry.length < 2) continue;
    const t = element.tags ?? {};
    if (t.abandoned === "yes" || t.disused === "yes") continue;
    const highway = (t.highway ?? "").replace(/_link$/, "");
    const kind =
      highway === "motorway" || highway === "trunk" ? LINE_KIND.major
      : highway === "primary" ? LINE_KIND.primary
      : highway === "secondary" ? LINE_KIND.secondary
      : highway === "tertiary" ? LINE_KIND.tertiary
      : highway ? LINE_KIND.street
      : t.waterway === "dam" || t.man_made === "dam" ? LINE_KIND.dam
      : t.waterway === "river" || t.waterway === "canal" ? LINE_KIND.river
      : t.waterway === "stream" ? LINE_KIND.stream
      : t.railway === "tram" ? LINE_KIND.tram
      : t.railway ? LINE_KIND.rail
      : LINE_KIND.aerialway;
    const model = toModel(element.geometry.map(toTrue));
    if (!insideModel(model)) continue;
    // The points of a cable car are its pylons: keep them all.
    const simplified = kind === LINE_KIND.aerialway || kind === LINE_KIND.dam ? model : simplifyLine(model, kind === LINE_KIND.street ? 1.5 : 3);
    if (simplified.length >= 2) pushShape(lines, kind, simplified);
  }
  console.log(`  areas ${areas.kind.length}, lines ${lines.kind.length}`);

  // Beyond the rim nothing is seen: one level along a row costs nothing in the file.
  const spacing = (2 * EXTENT) / (TERRAIN_SIZE - 1);
  for (let iz = 0; iz < TERRAIN_SIZE; iz += 1) {
    const z = iz * spacing - EXTENT;
    const half = Math.sqrt(Math.max(0, (MODEL_RADIUS + 3 * spacing) ** 2 - z * z));
    const from = Math.max(0, Math.floor((EXTENT - half) / spacing));
    const to = Math.min(TERRAIN_SIZE - 1, Math.ceil((EXTENT + half) / spacing));
    terrainHeights.fill(terrainHeights[iz * TERRAIN_SIZE + from], iz * TERRAIN_SIZE, iz * TERRAIN_SIZE + from);
    terrainHeights.fill(terrainHeights[iz * TERRAIN_SIZE + to], iz * TERRAIN_SIZE + to, (iz + 1) * TERRAIN_SIZE);
  }
  sortShapes(areas, []);
  sortShapes(lines, [LINE_KIND.aerialway, LINE_KIND.dam]);
  const boxItems = Array.from({ length: boxes.length / BOX_STRIDE }, (_, i) => boxes.slice(i * BOX_STRIDE, (i + 1) * BOX_STRIDE));
  // Turned to the nearest sixth of a degree.
  for (const box of boxItems) box[4] = Math.min(65472, Math.round(box[4] / 64) * 64);
  const boxList = sorted(boxItems, ([x, z]) => [(x / 65535) * 2 * EXTENT - EXTENT, (z / 65535) * 2 * EXTENT - EXTENT]).flat();

  const meta: CityModelMeta = {
    ...META_BASE,
    modelRadius: MODEL_RADIUS,
    extent: EXTENT,
    baseElevation,
    built: new Date().toISOString().slice(0, 10),
    sources: ["© участники OpenStreetMap (ODbL)", "Рельеф: Terrain Tiles (SRTM и др.)"],
  };
  const shapes = (source: ReturnType<typeof shapeArrays>) => ({
    kind: Uint8Array.from(source.kind),
    start: Uint32Array.from(source.start),
    count: Uint32Array.from(source.count),
    coords: Uint16Array.from(source.coords),
  });
  const bare: CityModel = {
    meta,
    terrain: { size: TERRAIN_SIZE, heights: terrainHeights },
    boxes: Uint16Array.from(boxList),
    footprints: {
      ...shapes(fp),
      height: Uint16Array.from(fp.height),
      minHeight: Uint16Array.from(fp.minHeight),
      roofHeight: Uint16Array.from(fp.roofHeight),
      roof: Uint8Array.from(fp.roof),
      tone: Uint8Array.from(fp.tone),
      group: Uint16Array.from(fp.group),
    },
    areas: shapes(areas),
    lines: shapes(lines),
    trees: { kind: new Uint8Array(0), coords: new Uint16Array(0) },
    landmarks,
  };
  const model: CityModel = { ...bare, trees: plantTrees(bare, sorted) };
  console.log(`  trees ${model.trees.kind.length}`);
  const encoded = encodeCityModel(model);
  const gz = gzipSync(encoded, { level: 9 });
  await writeFile(OUT, gz);
  // Browsers keep the file for a year (next.config.ts): a new one needs a new address.
  const revision = createHash("sha256").update(encoded).digest("hex").slice(0, 10);
  await writeFile(REVISION, `/** Written by scripts/build-almaty-model.ts: a part of the address of the model file. */\nexport const MODEL_REVISION = "${revision}";\n`);
  console.log(`7. Written ${path.relative(process.cwd(), OUT)}: ${(encoded.length / 1024).toFixed(0)} KB raw, ${(gz.length / 1024).toFixed(0)} KB gzip`);
  console.log(`   base elevation ${baseElevation} m, ${landmarks.length} landmarks`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
