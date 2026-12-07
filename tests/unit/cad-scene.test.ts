import { describe, expect, it } from "vitest";
import {
  BUILD_STAGES,
  MOTION_404,
  MOTION_CASE,
  assemblyPlan,
  bezierEase,
  deg,
  dragTurn,
  easeInOutCubic,
  frameDue,
  introAt,
  mixViews,
  partProgress,
  partRole,
  pinOpacity,
  placeDistance,
  turnTo,
  type View,
} from "@/components/cad-scene/motion";
import { DEFAULT_LOOK, MOTION_LIMITS, readLook, readMotion, readSettings, settingsChanges } from "@/components/cad-scene/settings";
import {
  ADDED_JOINTS,
  ADDED_SUPPORTS,
  addedPipeJoints,
  addedSupports,
  boxMesh,
  buildCadModel,
  CYLINDER_SIDES,
  circleCylinder,
  extendTerrain,
  ocsAxes,
  parseDxfMeshes,
  resampleTerrain,
  smoothTerrain,
  thickenPlanar,
  thinStrip,
} from "@/lib/cad-model/dxf";
import { CAD_HOLE, cadPositions, cadTerrainHeight, decodeCadModel, encodeCadModel, quantizeCoord } from "@/lib/cad-model/format";
import { cadPartEdges } from "@/lib/cad-model/edges";
import { groundMesh } from "@/lib/cad-model/ground-mesh";
import * as THREE from "three";

describe("cad scene: the 404 page's motion", () => {
  it("keeps the 404 page's numbers by default", () => {
    expect(MOTION_404.intro).toMatchObject({ hold: 2000, slide: 1300, ease: [0.62, 0, 0.18, 1], fade: 900 });
    expect(MOTION_404.turn).toMatchObject({ overview: 90, close: 150, resumeAfterDrag: 2500, dragDegrees: 216 });
    expect(MOTION_404.flight).toEqual({ duration: 1900, hop: 0.45 });
    expect(MOTION_404.frame.fps).toBe(30);
  });

  it("eases like CSS cubic-bezier", () => {
    const linear = bezierEase([0, 0, 1, 1]);
    expect(linear(0.3)).toBeCloseTo(0.3, 5);
    const inOut = bezierEase([0.42, 0, 0.58, 1]);
    expect(inOut(0.5)).toBeCloseTo(0.5, 5);
    expect(inOut(0.25)).toBeLessThan(0.25);
    const curtain = bezierEase(MOTION_404.intro.ease);
    expect([curtain(-1), curtain(0), curtain(1), curtain(2)]).toEqual([0, 0, 1, 1]);
    expect(curtain(0.5)).toBeGreaterThan(0.5); // slow start, fast middle, soft landing
    expect(easeInOutCubic(0.5)).toBe(0.5);
  });

  it("flies with the distance in log space and a hop between far places", () => {
    const from: View = { x: 0, y: 0, z: 0, distance: 100, elevation: 0.6 };
    const to: View = { x: 50, y: 5, z: 0, distance: 1, elevation: 0.4 };
    const start = mixViews(from, to, 0, 1, 0.45);
    expect(start).toMatchObject({ x: 0, y: 0, z: 0, elevation: 0.6 });
    expect(start.distance).toBeCloseTo(100, 9);
    expect(mixViews(from, to, 1, 1, 0.45).distance).toBeCloseTo(1, 9);
    const middle = mixViews(from, to, 0.5, 1, 0.45);
    expect(middle.distance).toBeCloseTo(10 * 1.45, 6); // geometric mean, raised by the hop
    expect(mixViews(from, to, 0.5, 0, 0.45).distance).toBeCloseTo(10, 6);
  });

  it("turns the short way, and a drag across the scene turns 216°", () => {
    expect(turnTo(deg(350), deg(10))).toBeCloseTo(deg(20), 9);
    expect(turnTo(deg(10), deg(350))).toBeCloseTo(deg(-20), 9);
    expect(dragTurn(800, 800, 216)).toBeCloseTo(deg(216), 9);
  });

  it("the intro: the curtain holds, then slides; the model assembles under it; «reduce motion» skips it", () => {
    const at = (ms: number) => introAt(ms, MOTION_404, false);
    expect(at(1000)).toEqual({ curtain: 0, build: 0, done: false });
    expect(at(2000 + 1300).curtain).toBe(1);
    expect(at(2000 + 300 + 1300).build).toBeCloseTo(0.5, 9);
    expect(at(2000 + 300 + 2600)).toMatchObject({ build: 1, done: true });
    expect(introAt(0, MOTION_404, true)).toEqual({ curtain: 1, build: 1, done: true });
  });

  it("a part moves from its start for its span of the time line", () => {
    expect(partProgress(0.1, 0.2, 0.3)).toBe(0);
    expect(partProgress(0.35, 0.2, 0.3)).toBeCloseTo(0.5, 9);
    expect(partProgress(0.6, 0.2, 0.3)).toBe(1);
  });

  it("tells a column, a beam and a brace by the box; walls, pipes and footings by the layer", () => {
    expect(partRole({ kind: "steel", min: [0, 0, 0], max: [0.3, 6, 0.3] })).toBe("column");
    expect(partRole({ kind: "steel", min: [0, 6, 0], max: [8, 6.5, 0.3] })).toBe("beam");
    expect(partRole({ kind: "steel", min: [0, 0, 0], max: [5, 4, 0.2] })).toBe("brace"); // a diagonal
    expect(partRole({ kind: "walls", min: [0, 0, 0], max: [10, 3, 0] })).toBe("wall");
    expect(partRole({ kind: "piping", min: [0, 0, 0], max: [1, 1, 1] })).toBe("pipe");
    expect(partRole({ kind: "foundation", min: [0, 0, 0], max: [1, 0.3, 1] })).toBe("foundation");
  });

  it("builds in a site's order (footings, columns, beams tier by tier, braces, walls, pipes, fittings), the time by what is seen", () => {
    const parts = [
      { kind: "steel" as const, min: [4, 6, 0], max: [12, 6.5, 0.3] }, // 0: an upper beam
      { kind: "walls" as const, min: [0, 0, 0], max: [12, 7, 0] }, // 1: a wall
      { kind: "steel" as const, min: [0, 0, 0], max: [0.3, 7, 0.3] }, // 2: a column
      { kind: "steel" as const, min: [0, 3, 0], max: [8, 3.4, 0.3] }, // 3: a lower beam
      { kind: "foundation" as const, min: [0, -0.2, 0], max: [0.6, 0.1, 0.6] }, // 4: a pedestal
      { kind: "equipment" as const, min: [2, 2, 2], max: [2.4, 2.4, 2.4] }, // 5: a valve
      { kind: "piping" as const, min: [0, 2, 2], max: [9, 2.3, 2.3] }, // 6: a pipe
      { kind: "steel" as const, min: [12, 0, 0], max: [12.3, 7, 0.3] }, // 7: another column
    ];
    const plan = assemblyPlan(parts, "layers", 0.35);
    const end = (index: number) => plan.start[index] + plan.span[index];
    const stageOf = (index: number) => BUILD_STAGES.indexOf(plan.roles[index]);
    // A part of a later stage never starts before one of an earlier stage, so it never lands before it either: every
    // part moves for the same `window` of the assembly (as in the first version — 0.9 s, no popping in).
    for (let a = 0; a < parts.length; a += 1) {
      expect(plan.span[a]).toBeCloseTo(0.35, 6);
      for (let b = 0; b < parts.length; b += 1) if (stageOf(a) < stageOf(b)) expect(plan.start[a]).toBeLessThanOrEqual(plan.start[b]);
    }
    // The time goes by the area seen: after the big wall the next part waits far longer than after a small column.
    const after = (index: number) => Math.min(...parts.map((_, other) => (plan.start[other] > plan.start[index] ? plan.start[other] : Infinity))) - plan.start[index];
    expect(after(1)).toBeGreaterThan(after(2) * 3);
    expect(plan.start[3]).toBeLessThan(plan.start[0]); // the lower tier of beams first
    expect(plan.start[2]).toBeLessThan(plan.start[7]); // columns along the longer side, one after another
    expect(plan.start[6]).toBeLessThan(plan.start[5]); // the pipe before the valve on it
    expect(plan.start[4]).toBe(0);
    expect(Math.max(...parts.map((_, index) => end(index)))).toBeCloseTo(1, 6);
    for (const mode of ["height", "centre", "scatter"] as const) {
      const other = assemblyPlan(parts, mode, 0.35);
      expect(Array.from(other.span)).toEqual(Array.from(plan.span)); // the order inside a stage changes, the stages do not
    }
    expect(Array.from(assemblyPlan(parts, "scatter", 0.35).start)).toEqual(Array.from(assemblyPlan(parts, "scatter", 0.35).start));
  });

  it("the case preset: the 404 page's timings, beams lowered from a short height", () => {
    expect(MOTION_CASE.intro).toEqual(MOTION_404.intro);
    expect(MOTION_CASE.turn).toEqual(MOTION_404.turn);
    expect(MOTION_CASE.assembly).toEqual({ ...MOTION_404.assembly, rise: 0.025 });
    expect(readMotion(MOTION_CASE)).toEqual(MOTION_CASE); // inside the panel's ranges
  });

  it("pins fade in the close-ups; frames keep to the cap; a place fills the frame", () => {
    expect(pinOpacity(1, MOTION_404.pins)).toBe(1);
    expect(pinOpacity(0.3, MOTION_404.pins)).toBe(0);
    expect(pinOpacity(1, { ...MOTION_404.pins, show: false })).toBe(0);
    expect(frameDue(1000, 980, 30)).toBe(false);
    expect(frameDue(1040, 1000, 30)).toBe(true);
    expect(placeDistance(10, Math.PI / 6, 1, [1, 1000])).toBeCloseTo(20, 9);
    expect(placeDistance(10, Math.PI / 6, 1, [1, 5])).toBe(5);
  });
});

describe("cad scene: settings from JSON or storage", () => {
  it("the 404 page's numbers are inside the ranges; nothing in — the 404 page out", () => {
    expect(readMotion(MOTION_404)).toEqual(MOTION_404);
    expect(readMotion(undefined)).toEqual(MOTION_404);
    expect(readMotion("garbage")).toEqual(MOTION_404);
    expect(readLook(null)).toEqual(DEFAULT_LOOK);
  });

  it("wrong types keep the current value, numbers stay in their ranges", () => {
    const motion = readMotion({
      intro: { hold: "2000", enabled: "yes", ease: [0.5, 0.5] },
      assembly: { order: "random", ease: [2, 5, -1, -3] },
      turn: { overview: 0 },
      frame: { fps: 1000 },
      reducedMotion: "never",
    });
    expect(motion.intro).toEqual(MOTION_404.intro);
    expect(motion.assembly.order).toBe("layers");
    expect(motion.assembly.ease).toEqual([1, 2, 0, -1]); // x in 0–1, y in −1…2
    expect(motion.turn.overview).toBe(MOTION_LIMITS.turn.overview[0]); // 0 s a turn would spin the camera
    expect(motion.frame.fps).toBe(60);
    expect(motion.reducedMotion).toBe("system");
  });

  it("a field that is not there is not changed", () => {
    const current = readMotion({ flight: { hop: 1 }, camera: { fov: 50 } });
    const next = readMotion({ flight: { duration: 3000 } }, current);
    expect(next).toEqual({ ...current, flight: { duration: 3000, hop: 1 } });
  });

  it("the look: a known theme, colours as #rrggbb, contour step in its range", () => {
    const look = readLook({
      theme: "Dark",
      contours: 99,
      shadows: false,
      layers: { STEEL: { light: "#ABCDEF", dark: "#000000" }, BAD: { light: "red", dark: "#000000" } },
    });
    expect(look).toEqual({ ...DEFAULT_LOOK, contours: 5, shadows: false, layers: { STEEL: { light: "#ABCDEF", dark: "#000000", visible: true } } });
    const tricky = readLook(JSON.parse('{"layers":{"__proto__":{"light":"#000000","dark":"#ffffff"}}}'));
    expect(Object.getPrototypeOf(tricky.layers)).toBe(Object.prototype);
  });

  it("text without motion and look is not settings", () => {
    for (const value of [[], 5, "x", {}, { other: 1 }]) expect(readSettings(value)).toBeNull();
    const next = readSettings({ look: { shadows: false } });
    expect(next?.motion).toEqual(MOTION_404);
    expect(next?.look.shadows).toBe(false);
  });
});

describe("cad scene: model format", () => {
  it("encodes and decodes a model with its terrain", () => {
    const model = {
      meta: { name: "t", title: "T", built: "2026-12-05", source: "t.dxf", sourceUnits: "м", scale: 1, triangles: 1 },
      layers: [{ name: "STEEL", label: "Сталь", kind: "steel" as const }],
      parts: [
        { layer: 0, vertexStart: 0, vertexCount: 3, indexStart: 0, indexCount: 3, edgeStart: 0, edgeCount: 6, min: [0, 0, 0] as [number, number, number], max: [10, 5, 2] as [number, number, number] },
        { layer: 0, vertexStart: 3, vertexCount: 3, indexStart: 3, indexCount: 3, edgeStart: 6, edgeCount: 2, min: [0, 0, 0] as [number, number, number], max: [10, 5, 2] as [number, number, number] },
      ],
      bounds: { min: [0, 0, 0] as [number, number, number], max: [10, 5, 2] as [number, number, number] },
      // The second part steps back and forth across the whole range: differences wrap around 16 bits.
      positions: Uint16Array.from([0, 0, 0, 65535, 0, 0, 0, 65535, 65535, 65535, 1, 32768, 0, 65535, 32767, 40000, 2, 1]),
      indices: Uint16Array.from([0, 1, 2, 0, 1, 2]),
      edges: Uint16Array.from([0, 1, 1, 2, 2, 0, 0, 2]),
      // Heights in cm, 3 × 2 points 10 m apart; the last point has no ground.
      terrain: { cols: 3, rows: 2, minX: 0, minZ: 0, step: 10, heights: Int16Array.from([0, 100, 200, 0, 100, CAD_HOLE]) },
    };
    const decoded = decodeCadModel(new Uint8Array(encodeCadModel(model)).buffer);
    expect(decoded.meta).toEqual(model.meta);
    expect(decoded.layers).toEqual(model.layers);
    expect(decoded.parts).toEqual(model.parts);
    expect(Array.from(decoded.positions)).toEqual(Array.from(model.positions));
    expect(Array.from(decoded.edges)).toEqual(Array.from(model.edges));
    expect(Array.from(cadPositions(decoded)).slice(0, 9)).toEqual([0, 0, 0, 10, 0, 0, 0, 5, 2]);
    const ground = decoded.terrain;
    if (!ground) throw new Error("The terrain was lost");
    expect(Array.from(ground.heights)).toEqual(Array.from(model.terrain.heights));
    expect(cadTerrainHeight(ground, 5, 5)).toBeCloseTo(0.5, 9); // between 0 and 1 m
    expect(cadTerrainHeight(ground, 14, 1)).toBe(1); // next to the hole: the nearest point
    expect(cadTerrainHeight(ground, 19, 9)).toBeNull(); // in the hole
    expect(cadTerrainHeight(ground, 50, 50)).toBeNull(); // outside
    expect(() => decodeCadModel(new TextEncoder().encode("PNG!....").buffer)).toThrow(/Not a CAD model/);
  });
});

describe("cad scene: DXF", () => {
  // A drawing in feet: a polyface box side on STEEL (two triangles via one quad), a 3DFACE ground on TERRAIN.
  const dxf = [
    "0", "SECTION", "2", "ENTITIES",
    "0", "POLYLINE", "8", "STEEL", "66", "1", "70", "64", "71", "4", "72", "1",
    "0", "VERTEX", "8", "STEEL", "10", "0", "20", "0", "30", "0", "70", "192",
    "0", "VERTEX", "8", "STEEL", "10", "10", "20", "0", "30", "0", "70", "192",
    "0", "VERTEX", "8", "STEEL", "10", "10", "20", "0", "30", "20", "70", "192",
    "0", "VERTEX", "8", "STEEL", "10", "0", "20", "0", "30", "20", "70", "192",
    "0", "VERTEX", "8", "STEEL", "10", "0", "20", "0", "30", "0", "70", "128", "71", "1", "72", "2", "73", "-3", "74", "4",
    "0", "SEQEND", "8", "STEEL",
    "0", "3DFACE", "8", "TERRAIN", "10", "-10", "20", "-10", "30", "0", "11", "20", "21", "-10", "31", "0", "12", "20", "22", "10", "32", "0", "13", "20", "23", "10", "33", "0",
    "0", "3DFACE", "8", "TERRAIN", "10", "-10", "20", "-10", "30", "0", "11", "20", "21", "10", "31", "0", "12", "-10", "22", "10", "32", "0", "13", "-10", "23", "10", "33", "0",
    "0", "ENDSEC", "0", "EOF",
  ].join("\r\n");

  it("reads polyface meshes and 3D faces by layer", () => {
    const meshes = parseDxfMeshes(dxf);
    expect(meshes.map((mesh) => [mesh.layer, mesh.points.length, mesh.faces.length])).toEqual([["STEEL", 4, 1], ["TERRAIN", 6, 2]]);
    expect(meshes[0].faces[0]).toEqual([0, 1, 2, 3]); // invisible edges (negative) are still corners
  });

  it("turns Z up into Y up, feet into metres, centres the model and resamples the ground", () => {
    const model = buildCadModel(parseDxfMeshes(dxf), {
      meta: { name: "t", title: "T", built: "2026-12-05", source: "t.dxf", sourceUnits: "футы", scale: 0.3048 },
      layers: { STEEL: { label: "Сталь", kind: "steel" }, TERRAIN: { label: "Рельеф", kind: "terrain" } },
      terrainCells: 100,
    });
    expect(model.layers.map((layer) => layer.kind)).toEqual(["terrain", "steel"]);
    expect(model.parts).toHaveLength(1);
    expect(model.parts[0].indexCount).toBe(6); // the quad as two triangles
    const [wall] = model.parts;
    expect(wall.max[1] - wall.min[1]).toBeCloseTo(20 * 0.3048, 2); // the drawing's z is the height
    expect(wall.max[0] - wall.min[0]).toBeCloseTo(10 * 0.3048, 2);
    expect(model.bounds.min[1]).toBeCloseTo(0, 6); // the lowest point at y = 0
    const ground = model.terrain;
    if (!ground) throw new Error("No terrain");
    // The middle at x = 0, give or take a grid step: the margin of the ground is laid out on the grid.
    expect(Math.abs((model.bounds.min[0] + model.bounds.max[0]) / 2)).toBeLessThan(ground.step);
    expect(cadTerrainHeight(ground, 0, 0)).toBeCloseTo(0, 2);
    // The ground covers the drawing (30 × 20 ft) and a margin of at least 1.5 m on every side, with no holes.
    expect((ground.cols - 1) * ground.step).toBeGreaterThanOrEqual(30 * 0.3048 + 3 - 1e-6);
    expect(Array.from(ground.heights).includes(CAD_HOLE)).toBe(false);
  });

  it("a height grid keeps the highest surface and marks where there is no ground", () => {
    const flat = (y: number): Array<[[number, number, number], [number, number, number], [number, number, number]]> => [
      [[0, y, 0], [10, y, 0], [10, y, 10]],
    ];
    const grid = resampleTerrain([...flat(1), ...flat(2)], 36);
    expect(grid.heights[grid.cols - 1]).toBe(200); // the upper of two overlapping surfaces, cm
    expect(grid.heights[(grid.rows - 1) * grid.cols]).toBe(CAD_HOLE); // the far corner of the triangle's box
  });

  it("a circle with a thickness is a closed cylinder along its extrusion direction (DXF arbitrary axis)", () => {
    // The own axes of an entity extruded along the drawing's x: its x is the drawing's y (Wz × N), its y is z.
    const axes = ocsAxes([1, 0, 0]);
    expect(axes.x.map((v) => Math.round(v))).toEqual([0, 1, 0]);
    expect(axes.y.map((v) => Math.round(v))).toEqual([0, 0, 1]);
    const lines = ["0", "SECTION", "2", "ENTITIES"];
    lines.push("0", "CIRCLE", "8", "PIPING", "39", "4", "10", "0", "20", "5", "30", "2", "40", "0.5", "210", "1", "220", "0", "230", "0");
    lines.push("0", "CIRCLE", "8", "PIPING", "10", "0", "20", "0", "30", "0", "40", "1");
    lines.push("0", "ENDSEC", "0", "EOF");
    const [pipe, ...rest] = parseDxfMeshes(lines.join("\r\n"));
    expect(rest).toHaveLength(0); // a flat circle is a drawing line, not a solid
    expect(pipe.points).toHaveLength(4 * CYLINDER_SIDES); // the side's two rings, the ends' two
    expect(pipe.faces).toHaveLength(CYLINDER_SIDES + 2);
    // The centre (0, 5, 2) in the circle's own axes: 5 along its y (the drawing's z), 2 along the normal (x).
    expect(pipe.run?.from.map((v) => Math.round(v * 1000) / 1000)).toEqual([2, 0, 5]);
    expect(pipe.run?.to.map((v) => Math.round(v * 1000) / 1000)).toEqual([6, 0, 5]);
    const xs = pipe.points.map((p) => p[0]);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([2, 6]);
    const mirrored = circleCylinder("P", [0, 0, 0], 1, -2, [0, 0, 1]);
    expect(Math.min(...mirrored.points.map((p) => p[2]))).toBe(-2);
  });

  it("the ground becomes a whole rectangle with a margin; the survey stays, the holes get heights", () => {
    const heights = new Int16Array(36).fill(500);
    heights[14] = CAD_HOLE; // a hole in the middle
    const terrain = { cols: 6, rows: 6, minX: 0, minZ: 0, step: 1, heights };
    const grown = extendTerrain(terrain, { minX: -2, maxX: 7, minZ: 0, maxZ: 5 }, 1, 40, 0);
    expect([grown.minX, grown.minZ, grown.cols, grown.rows]).toEqual([-3, -1, 12, 8]);
    expect(Array.from(grown.heights).every((value) => value === 500)).toBe(true); // flat stays flat, no holes left
    const slope = { cols: 4, rows: 1, minX: 0, minZ: 0, step: 1, heights: Int16Array.from([0, 100, 200, 300]) };
    expect(Array.from(extendTerrain(slope, { minX: 0, maxX: 3, minZ: 0, maxZ: 0 }, 0, 0, 0).heights)).toEqual([0, 100, 200, 300]);
    const level = smoothTerrain({ ...terrain, heights: new Int16Array(36).fill(700) });
    expect(Array.from(level.heights).every((value) => value === 700)).toBe(true);
  });

  it("pedestals under slender columns over the floor, not under a column on the floor or a wide panel", () => {
    const meshes = [
      boxMesh("STEEL", [0, 0, 0.5], [0.3, 0.3, 6]), // hangs 0.5 m over the floor
      boxMesh("STEEL", [5, 0, 0], [5.3, 0.3, 6]), // stands on the floor
      boxMesh("STEEL", [10, 0, 0.5], [14, 0.2, 8]), // a wide panel, not a column
    ];
    const added = addedSupports(meshes, 1, () => false);
    expect(added).toHaveLength(1);
    expect(added[0].layer).toBe(ADDED_SUPPORTS.name);
    const zs = added[0].points.map((p) => p[2]);
    expect([Math.min(...zs), Math.max(...zs)]).toEqual([0, 0.5]); // from the floor up to the column's foot
  });

  it("pipe joints: a collar where a run meets another, a blind flange on an end in the air, nothing on the ground", () => {
    const main = circleCylinder("PIPING", [0, 3, 0], 0.2, 10, [1, 0, 0]); // 3 m up, along x from 0 to 10
    const branch = circleCylinder("PIPING", [5, 0, 0], 0.1, 2.8, [0, 0, 1]); // up from the ground into the main's side
    const ground = boxMesh("GROUND", [-5, -5, -1], [15, 5, 0]);
    expect(main.run?.from).toEqual([0, 0, 3]);
    const joints = addedPipeJoints([main, branch, ground], 1, (layer) => layer === "GROUND", (layer) => layer === "PIPING");
    expect(joints).toHaveLength(3);
    expect(joints.every((joint) => joint.layer === ADDED_JOINTS.name)).toBe(true);
    const range = (joint: (typeof joints)[number], axis: number) => [Math.min(...joint.points.map((p) => p[axis])), Math.max(...joint.points.map((p) => p[axis]))];
    // The collar straddles the seam where the branch meets the main.
    const collar = joints.find((joint) => Math.abs(range(joint, 0)[0] - 4.88) < 0.01);
    expect(collar && range(collar, 2)[0]).toBeLessThan(2.8);
    expect(collar && range(collar, 2)[1]).toBeGreaterThan(2.8);
    // Blind flanges outside both ends of the main.
    expect(joints.some((joint) => range(joint, 0)[0] >= 10 - 1e-9)).toBe(true);
    expect(joints.some((joint) => range(joint, 0)[1] <= 1e-9)).toBe(true);
  });

  it("pipes keep their numbers, not their vertices; read back, every vertex is where the build put it", () => {
    const NEWLINE = String.fromCharCode(13, 10);
    const lines = [...dxf.split(NEWLINE).slice(0, -4)];
    lines.push("0", "CIRCLE", "8", "PIPING", "39", "12", "10", "1", "20", "2", "30", "3", "40", "0.4", "210", "0.6", "220", "0", "230", "0.8");
    lines.push("0", "CIRCLE", "8", "PIPING", "39", "-5", "10", "0", "20", "0", "30", "1", "40", "0.2", "210", "0", "220", "0", "230", "1");
    lines.push("0", "ENDSEC", "0", "EOF");
    const model = buildCadModel(parseDxfMeshes(lines.join(NEWLINE)), {
      meta: { name: "t", title: "T", built: "2026-12-05", source: "t.dxf", sourceUnits: "футы", scale: 0.3048 },
      layers: { STEEL: { label: "Сталь", kind: "steel" }, TERRAIN: { label: "Рельеф", kind: "terrain" }, PIPING: { label: "Трубы", kind: "piping" } },
      terrainCells: 100,
    });
    const pipes = model.parts.filter((part) => part.cylinder);
    expect(pipes.length).toBeGreaterThanOrEqual(2);
    const bytes = encodeCadModel(model);
    const read = decodeCadModel(new Uint8Array(bytes).buffer);
    expect(Array.from(read.positions)).toEqual(Array.from(model.positions));
    expect(Array.from(read.edges)).toEqual(Array.from(model.edges));
    expect(read.parts).toEqual(model.parts);
    // Without the numbers the same model takes 4 rings × CYLINDER_SIDES vertices × 6 bytes more per pipe.
    const plain = encodeCadModel({ ...model, parts: model.parts.map((part) => ({ ...part, cylinder: undefined })) });
    expect(plain.length - bytes.length).toBeGreaterThan(pipes.length * 4 * CYLINDER_SIDES * 6 - 1000);
  });
});

describe("cad scene: outline edges at build time", () => {
  // The same lines THREE.EdgesGeometry drew in the browser, so moving the work to the build changes nothing on screen.
  // Shapes sit in a 100 m model box: positions are quantised as in a real model (1.5 mm steps).
  const compare = (geometry: THREE.BufferGeometry) => {
    const position = geometry.getAttribute("position");
    const min = [-50, -50, -50];
    const quantized = new Uint16Array(position.count * 3);
    for (let v = 0; v < position.count; v += 1) {
      [position.getX(v), position.getY(v), position.getZ(v)].forEach((value, axis) => (quantized[v * 3 + axis] = quantizeCoord(value, -50, 50)));
    }
    const step: [number, number, number] = [100 / 65535, 100 / 65535, 100 / 65535];
    const at = (v: number) => [0, 1, 2].map((axis) => min[axis] + quantized[v * 3 + axis] * step[axis]);
    const index = geometry.index ? Array.from(geometry.index.array) : Array.from({ length: position.count }, (_, k) => k);
    const ours = cadPartEdges(quantized, step, index);
    const mine: number[][] = [];
    for (let k = 0; k < ours.length; k += 2) mine.push([...at(ours[k]), ...at(ours[k + 1])]);
    // Three's own result over the same quantised positions.
    const exact = new THREE.BufferGeometry();
    exact.setAttribute("position", new THREE.Float32BufferAttribute(Array.from({ length: position.count }, (_, v) => at(v)).flat(), 3));
    exact.setIndex(index);
    const lines = new THREE.EdgesGeometry(exact, 30).getAttribute("position");
    const theirs: number[][] = [];
    for (let k = 0; k < lines.count; k += 2) theirs.push([lines.getX(k), lines.getY(k), lines.getZ(k), lines.getX(k + 1), lines.getY(k + 1), lines.getZ(k + 1)]);
    // An edge may come either way round.
    const key = (p: number[]) => {
      const [a, b] = [p.slice(0, 3), p.slice(3)].map((end) => end.map((value) => value.toFixed(3)).join(","));
      return a < b ? a + "|" + b : b + "|" + a;
    };
    expect(mine.map(key).sort()).toEqual(theirs.map(key).sort());
    return ours.length / 2;
  };

  it("a box: its 12 edges, not the diagonals", () => {
    expect(compare(new THREE.BoxGeometry(2, 3, 4))).toBe(12);
  });

  it("a pipe and an elbow: the rims, not the smooth sides", () => {
    compare(new THREE.CylinderGeometry(0.2, 0.2, 5, 24));
    compare(new THREE.TorusGeometry(1, 0.2, 12, 16, Math.PI / 2));
  });
});

describe("cad scene: fewer triangles, same look", () => {
  it("the ground: flat — two triangles; a hill — small ones where it bends; no grid point more than the error off", () => {
    const flat = groundMesh(new Float32Array(9 * 9).fill(3), 9, 9, 0.01);
    expect(flat.triangles.length / 3).toBe(2);
    const cols = 40;
    const rows = 33;
    const hill = Float32Array.from({ length: cols * rows }, (_, k) => 2 * Math.exp(-(((k % cols) - 25) ** 2 + (Math.floor(k / cols) - 12) ** 2) / 30));
    const mesh = groundMesh(hill, cols, rows, 0.01);
    expect(mesh.triangles.length / 3).toBeLessThan((cols - 1) * (rows - 1) * 2);
    // Every grid point lies in a triangle of the mesh, at most 1 cm (plus the resampling) from its height.
    let worst = 0;
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < cols; column += 1) {
        for (let t = 0; t < mesh.triangles.length; t += 3) {
          const [a, b, c] = [0, 1, 2].map((j) => mesh.triangles[t + j]);
          const det = (mesh.row[b] - mesh.row[c]) * (mesh.column[a] - mesh.column[c]) + (mesh.column[c] - mesh.column[b]) * (mesh.row[a] - mesh.row[c]);
          const wa = ((mesh.row[b] - mesh.row[c]) * (column - mesh.column[c]) + (mesh.column[c] - mesh.column[b]) * (row - mesh.row[c])) / det;
          const wb = ((mesh.row[c] - mesh.row[a]) * (column - mesh.column[c]) + (mesh.column[a] - mesh.column[c]) * (row - mesh.row[c])) / det;
          const wc = 1 - wa - wb;
          if (wa < -1e-6 || wb < -1e-6 || wc < -1e-6) continue;
          worst = Math.max(worst, Math.abs(wa * mesh.height[a] + wb * mesh.height[b] + wc * mesh.height[c] - hill[row * cols + column]));
          break;
        }
      }
    }
    expect(worst).toBeLessThan(0.05);
    // Seen from above, every triangle faces up (counter-clockwise in column/row, as the scene expects).
    for (let t = 0; t < mesh.triangles.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => mesh.triangles[t + j]);
      const turn = (mesh.column[b] - mesh.column[a]) * (mesh.row[c] - mesh.row[a]) - (mesh.row[b] - mesh.row[a]) * (mesh.column[c] - mesh.column[a]);
      expect(turn).toBeLessThan(0);
    }
  });

  it("an elbow: every other ring dropped, the end rings kept", () => {
    // Four stripes around a bend of 32 segments, like the drawing's elbows (each zigzags between two lines of the tube).
    const sides = 4;
    const rings = 33;
    const points: Array<[number, number, number]> = [];
    for (let s = 0; s < sides; s += 1) {
      for (let k = 0; k < rings; k += 1) {
        const bend = (k / (rings - 1)) * (Math.PI / 2);
        for (const line of [s, s + 1]) {
          const around = (line / sides) * Math.PI * 2;
          const r = 1 + 0.1 * Math.cos(around);
          points.push([r * Math.cos(bend), 0.1 * Math.sin(around), r * Math.sin(bend)]);
        }
      }
    }
    const stripe = rings * 2;
    const faces = Array.from({ length: sides }, (_, s) => Array.from({ length: stripe - 2 }, (__, i) => [s * stripe + i, s * stripe + i + 1, s * stripe + i + 2])).flat();
    const thin = thinStrip({ layer: "PIPING", points, faces });
    expect(thin.points.length).toBe(sides * 17 * 2);
    expect(thin.faces.length).toBe(sides * (17 * 2 - 2));
    // The ends stay: the first and the last pair of every stripe.
    expect(thin.points[0]).toEqual(points[0]);
    expect(thin.points[33]).toEqual(points[65]);
    // Not a strip, or one stripe running on into the next (a jump) — as it is.
    const box = boxMesh("STEEL", [0, 0, 0], [1, 1, 1]);
    expect(thinStrip(box)).toBe(box);
    const joined = { layer: "PIPING", points, faces: Array.from({ length: points.length - 2 }, (_, i) => [i, i + 1, i + 2]) };
    expect(thinStrip(joined)).toBe(joined);
  });

  it("a wall plane becomes a slab of the given thickness; a box stays a box", () => {
    const wall = { layer: "BUILDING", points: [[0, 0, 0], [10, 0, 0], [10, 0, 3], [0, 0, 3]] as Array<[number, number, number]>, faces: [[0, 1, 2, 3]] };
    const slab = thickenPlanar(wall, 0.2);
    expect(slab.points).toHaveLength(8);
    expect(slab.faces).toHaveLength(2 + 2 + 4); // two triangles each side, four sides
    const ys = slab.points.map((p) => p[1]);
    expect([Math.min(...ys), Math.max(...ys)].map((v) => Math.abs(v))).toEqual([0.1, 0.1]);
    const box = boxMesh("WALLS", [0, 0, 0], [1, 1, 1]);
    expect(thickenPlanar(box, 0.2)).toBe(box);
  });

  it("settings from before v2: the editor's own changes carry over, defaults and changed meanings do not", () => {
    const saved = {
      motion: readMotion({ turn: { overview: 120 }, assembly: { rise: 0.3, duration: 4000 } }),
      look: readLook({ theme: "dark", layers: { STEEL: { light: "#123456", dark: "#654321", visible: false } } }),
    };
    const own = settingsChanges(saved, { motion: MOTION_404, look: DEFAULT_LOOK }, ["assembly.rise"]);
    expect(own).toEqual({
      motion: { turn: { overview: 120 }, assembly: { duration: 4000 } },
      look: { theme: "dark", layers: { STEEL: { light: "#123456", dark: "#654321", visible: false } } },
    });
    const next = readSettings(own, { motion: MOTION_404, look: DEFAULT_LOOK });
    expect(next?.motion.turn.overview).toBe(120);
    expect(next?.motion.assembly.rise).toBe(MOTION_404.assembly.rise);
  });
});

