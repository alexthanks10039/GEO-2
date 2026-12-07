import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { wholeView } from "@/components/almaty-city/camera";
import { damPlan } from "@/components/almaty-city/dam";
import { GroundMask } from "@/scripts/almaty-ground-mask";
import { inSlices } from "@/components/almaty-city/slices";
import {
  ROOF,
  TONE,
  boxCorners,
  compress,
  decodeCityModel,
  decompress,
  dequantize,
  encodeCityModel,
  geoToModel,
  modelToGeo,
  quantize,
  terrainHeightAt,
  type CityModel,
} from "@/lib/almaty-model/format";

const meta = {
  center: { lat: 43.24, lon: 76.945 },
  offset: { x: 0, z: 0 },
  trueRadius: 4600,
  compression: 0.35,
  modelRadius: 8000,
  extent: 8200,
  baseElevation: 600,
  built: "2026-12-02",
  sources: ["test"],
};

describe("Almaty city model: projection", () => {
  it("keeps the centre true to scale and compresses the ring outside it", () => {
    expect(compress(1000, -2000, meta)).toEqual({ x: 1000, z: -2000 });
    const far = compress(0, 13000, meta); // ~13 km south (Medeu distance)
    expect(far.z).toBeCloseTo(4600 + (13000 - 4600) * 0.35, 6);
    const back = decompress(far.x, far.z, meta);
    expect(back.z).toBeCloseTo(13000, 6);
  });

  it("round-trips geographic coordinates", () => {
    for (const [lat, lon] of [[43.2585, 76.9535], [43.1576, 77.0587], [43.2287, 76.9763]]) {
      const p = geoToModel(lat, lon, meta);
      const g = modelToGeo(p.x, p.z, meta);
      expect(g.lat).toBeCloseTo(lat, 7);
      expect(g.lon).toBeCloseTo(lon, 7);
    }
    // North of the centre is −z (z points south), east is +x.
    const north = geoToModel(43.25, 76.945, meta);
    expect(north.z).toBeLessThan(0);
    expect(geoToModel(43.24, 76.96, meta).x).toBeGreaterThan(0);
  });

  it("measures from the middle of the maquette, shifted from the city centre", () => {
    const shifted = { ...meta, offset: { x: 1500, z: 1200 } };
    expect(compress(1500, 1200, shifted)).toEqual({ x: 0, z: 0 });
    expect(compress(0, 0, shifted)).toEqual({ x: -1500, z: -1200 });
    const medeu = geoToModel(43.1576, 77.0587, shifted);
    const back = modelToGeo(medeu.x, medeu.z, shifted);
    expect(back.lat).toBeCloseTo(43.1576, 7);
    expect(back.lon).toBeCloseTo(77.0587, 7);
  });

  it("quantises to about a quarter of a metre", () => {
    for (const value of [-8200, -1234.5, 0, 777.7, 8200]) expect(Math.abs(dequantize(quantize(value, 8200), 8200) - value)).toBeLessThan(0.13);
    expect(quantize(99999, 8200)).toBe(65535);
  });
});

describe("Almaty city model: binary format", () => {
  const model: CityModel = {
    meta,
    terrain: { size: 2, heights: Int16Array.from([0, 100, 200, 300]) },
    boxes: Uint16Array.from([100, 200, 300, 150, 32768, 180, 1]),
    footprints: {
      kind: Uint8Array.from([6]),
      start: Uint32Array.from([0]),
      count: Uint32Array.from([3]),
      coords: Uint16Array.from([1, 2, 3, 4, 5, 6]),
      height: Uint16Array.from([560]),
      minHeight: Uint16Array.from([0]),
      roofHeight: Uint16Array.from([120]),
      roof: Uint8Array.from([ROOF.onion]),
      tone: Uint8Array.from([TONE.plain | (TONE.accent << 4)]),
      group: Uint16Array.from([7]),
    },
    areas: { kind: Uint8Array.from([0]), start: Uint32Array.from([0]), count: Uint32Array.from([3]), coords: Uint16Array.from([10, 10, 20, 10, 15, 20]) },
    lines: { kind: Uint8Array.from([5]), start: Uint32Array.from([0]), count: Uint32Array.from([2]), coords: Uint16Array.from([0, 0, 65535, 65535]) },
    trees: { kind: Uint8Array.from([0, 3]), coords: Uint16Array.from([65535, 8, 0, 40000]) },
    landmarks: [{ id: "cathedral", kind: "cathedral", name: "Вознесенский собор", x: 900, z: -2050, angle: 0.1, length: 48, width: 30, height: 56 }],
  };

  it("encodes and decodes every section", () => {
    const bytes = encodeCityModel(model);
    const decoded = decodeCityModel(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    expect(decoded.meta).toEqual(model.meta);
    expect(Array.from(decoded.terrain.heights)).toEqual([0, 100, 200, 300]);
    expect(Array.from(decoded.boxes)).toEqual(Array.from(model.boxes));
    expect(Array.from(decoded.footprints.coords)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(decoded.footprints.roof[0]).toBe(ROOF.onion);
    expect(decoded.footprints.tone[0] & 15).toBe(TONE.plain);
    expect(decoded.footprints.tone[0] >> 4).toBe(TONE.accent);
    expect(decoded.footprints.group[0]).toBe(7);
    expect(Array.from(decoded.lines.coords)).toEqual([0, 0, 65535, 65535]);
    expect(Array.from(decoded.trees.coords)).toEqual([65535, 8, 0, 40000]);
    expect(Array.from(decoded.trees.kind)).toEqual([0, 3]);
    expect(Array.from(decoded.lines.count)).toEqual([2]);
    expect(decoded.landmarks[0].name).toBe("Вознесенский собор");
    expect(decoded.landmarks[0].tracks).toBeUndefined();
  });

  it("refuses other files", () => {
    expect(() => decodeCityModel(new TextEncoder().encode("PNG!....").buffer as ArrayBuffer)).toThrow(/Not an Almaty/);
  });

  it("interpolates terrain heights", () => {
    // 2×2 grid over [-8200, 8200]: corners 0, 10, 20, 30 m.
    expect(terrainHeightAt(model, -8200, -8200)).toBeCloseTo(0);
    expect(terrainHeightAt(model, 8200, 8200)).toBeCloseTo(30);
    expect(terrainHeightAt(model, 0, 0)).toBeCloseTo(15);
  });

  it("gives the corners of a rectangular building", () => {
    // 30 × 15 m in the middle of the map, the long side from west to east; then the same, turned to the south.
    const middle = quantize(0, 8200);
    const boxes = Uint16Array.from([middle, middle, 300, 150, 0, 180, 1, middle, middle, 300, 150, 32767, 180, 1]);
    const rounded = (at: number, margin?: number) => boxCorners(boxes, at, 8200, margin).map((corner) => corner.map((value) => Math.round(value)));
    expect(rounded(0)).toEqual([[-15, -7], [15, -7], [15, 8], [-15, 8]]);
    expect(rounded(0, 10)).toEqual([[-25, -17], [25, -17], [25, 18], [-25, 18]]);
    expect(Math.max(...rounded(7).map(([, z]) => z))).toBe(15);
  });
});

describe("Almaty city model: on the page", () => {
  it("holds the whole turning maquette in the frame, as large as it can be", () => {
    const silhouette = [{ r: 3, y: 0.6 }, { r: 6, y: 3.2 }, { r: 6.7, y: 2.4 }, { r: 6.83, y: -0.24 }, { r: 6.83, y: -0.33 }];
    const elevation = (34 * Math.PI) / 180;
    const [sin, cos] = [Math.sin(elevation), Math.cos(elevation)];
    for (const aspect of [0.8, 1.2, 16 / 9]) {
      const vertical = Math.tan((15 * Math.PI) / 180);
      const { y, distance } = wholeView(silhouette, elevation, { vertical, horizontal: vertical * aspect });
      const places = silhouette.flatMap((ring) =>
        Array.from({ length: 48 }, (_, k) => {
          const [x, up, z] = [Math.sin((k / 48) * Math.PI * 2) * ring.r, ring.y - y - sin * distance, Math.cos((k / 48) * Math.PI * 2) * ring.r - cos * distance];
          const depth = -sin * up - cos * z;
          return { x: x / depth / (vertical * aspect), y: (cos * up - sin * z) / depth / vertical };
        }),
      );
      const [right, top, bottom] = [Math.max(...places.map((p) => p.x)), Math.max(...places.map((p) => p.y)), Math.min(...places.map((p) => p.y))];
      expect(Math.max(right, top, -bottom)).toBeLessThanOrEqual(1);
      expect(Math.max(right, top, -bottom)).toBeGreaterThan(0.94);
      expect(top + bottom).toBeCloseTo(0, 2);
    }
  });

  it("marks polygons and thick lines on the mask of the trees", () => {
    const mask = new GroundMask(100, 50); // cells of one metre
    mask.polygon([[-20, -20], [20, -20], [20, 20], [0, 0], [-20, 20]], 200);
    expect([mask.at(-15, 0), mask.at(15, 0), mask.at(0, -10)]).toEqual([200, 200, 200]);
    expect([mask.at(0, 10), mask.at(25, 0), mask.at(-49, -49)]).toEqual([0, 0, 0]);
    mask.line([-40, -10], [40, -10], 3, 0);
    expect([mask.at(0, -10), mask.at(0, -8), mask.at(0, -14)]).toEqual([0, 0, 200]);
    mask.line([40, 40], [40, 40], 4, 9);
    expect([mask.at(40, 43), mask.at(40, 45), mask.at(400, 400)]).toEqual([9, 0, 0]);
  });

  it("builds in slices and stops when the page is left", async () => {
    const work = function* (steps: number, onStep: (step: number) => void): Generator<void, string> {
      for (let step = 1; step <= steps; step += 1) {
        onStep(step);
        yield;
      }
      return "done";
    };
    await expect(inSlices(work(5, () => undefined), new AbortController().signal)).resolves.toBe("done");
    const page = new AbortController();
    const seen: number[] = [];
    const left = work(50, (step) => {
      seen.push(step);
      if (step === 3) page.abort();
    });
    await expect(inSlices(left, page.signal)).rejects.toThrow();
    expect(seen).toEqual([1, 2, 3]);
  });
});

describe("Almaty city model: the built file", () => {
  const file = path.join(process.cwd(), "public", "models", "almaty-city.bin.gz");

  it("is in the project and holds the city with its landmarks", () => {
    expect(existsSync(file)).toBe(true);
    const raw = gunzipSync(readFileSync(file));
    const model = decodeCityModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
    expect(model.boxes.length / 7 + model.footprints.kind.length).toBeGreaterThan(5000);
    expect(model.lines.kind.length).toBeGreaterThan(500);
    // The camera stops of the 404 page (components/almaty-city-scene.tsx) refer to these ids.
    const ids = model.landmarks.map((landmark) => landmark.id);
    for (const id of ["independence", "cathedral", "opera", "hotel-kazakhstan", "central-museum", "circus", "tv-tower", "esentai-tower", "sunkar", "medeu"]) expect(ids).toContain(id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const landmark of model.landmarks) expect(Math.hypot(landmark.x, landmark.z)).toBeLessThan(model.meta.modelRadius);
    // Landmarks drawn from OpenStreetMap parts point at a footprint group that exists.
    const groups = new Set(model.footprints.group);
    for (const landmark of model.landmarks.filter((item) => item.kind === "building")) expect(groups.has(landmark.group ?? 0)).toBe(true);
    // A Sunday school or a church shop is not a church: the cathedral has no second one at its side.
    const cathedral = model.landmarks.find((landmark) => landmark.kind === "cathedral");
    const near = model.landmarks.filter((landmark) => landmark.kind === "church" && cathedral && Math.hypot(landmark.x - cathedral.x, landmark.z - cathedral.z) < 250);
    expect(near).toEqual([]);

    // The dam stands over the rink, with its foot towards it.
    const rink = model.landmarks.find((landmark) => landmark.kind === "medeu");
    const dam = damPlan(model);
    if (!rink || !dam) throw new Error("no Medeu or no dam in the model");
    const middle = (line: Array<[number, number]>) => line[Math.floor(line.length / 2)];
    const toRink = ([x, z]: [number, number]) => Math.hypot(x - rink.x, z - rink.z);
    expect(terrainHeightAt(model, ...middle(dam.crest))).toBeGreaterThan(terrainHeightAt(model, rink.x, rink.z) + 20);
    expect(toRink(middle(dam.toe))).toBeLessThan(toRink(middle(dam.crest)));
    expect(toRink(middle(dam.crest))).toBeLessThan(toRink(middle(dam.heel)));
  });
});
