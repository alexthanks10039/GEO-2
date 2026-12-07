import * as THREE from "three";
import { BOX_STRIDE, BUILDING_KIND, boxCorners, dequantize, landmarkScale, terrainHeightAt, type CityModel, type LandmarkKind } from "@/lib/almaty-model/format";
import { createCableways } from "./cableways";
import type { Silhouette } from "./camera";
import { buildDam, damPlan } from "./dam";
import { BUILDING_EXAGGERATION, buildFootprints } from "./footprints";
import { TERRAIN_EXAGGERATION, createGround } from "./ground";
import { facadePieces, landmarkPieces } from "./landmarks";
import { PALETTES, type CityTheme } from "./palettes";
import { inSlices } from "./slices";
import { FACADE, SurfaceMesh, createFacadeTextures, surfacePaint } from "./surface-mesh";
import { createTrees } from "./trees";

/**
 * Three.js maquette of Almaty from the binary city model (lib/almaty-model/format.ts). No React.
 *
 * Readability over literal scale (docs/3d/almaty-model.md): horizontal positions are true inside the true-scale disc,
 * heights are exaggerated — terrain ×1.25, buildings ×2 — and cultural buildings and dedicated models are a little
 * larger than life. Everything is built in metres and scaled to kilometres; the lights stand with the model, so the
 * shadows are drawn once.
 */

export type { CityTheme };
export type CityQuality = "high" | "compact";

const QUALITY: Record<CityQuality, { texture: number; everyTree: number; shadow: number }> = {
  high: { texture: 4096, everyTree: 1, shadow: 4096 },
  compact: { texture: 2048, everyTree: 3, shadow: 2048 },
};
/** Vertices of the terrain a side. The same everywhere: a coarser mesh cuts through the stands and the dam of Medeu. */
const TERRAIN_GRID = 400;

const BASE_DEPTH = 240;
const PLINTH = 90;
/** The acid ring around the plinth: its radius as a share of the maquette's, and its own, m. */
const RIM = 1.017;
const RIM_WIDTH = 15;
/** The strata of the cut: share of the depth and tone, from the surface down. */
const STRATA: Array<[number, number]> = [[0.1, 0.8], [0.24, 1.02], [0.34, 0.9], [0.56, 1.05], [0.68, 0.94], [1, 1.01]];
/** Sun from the west-north-west, about 38° high: the north faces and the west faces are lit, the relief is readable. */
const SUN_DIRECTION = new THREE.Vector3(-0.66, 0.62, -0.43).normalize();
const SUN_DISTANCE = 13;

/** A landmark in scene units (km): a sphere around it for framing it with the camera, and its highest point for the pin. */
export type LandmarkFocus = { id: string; kind: LandmarkKind; name: string; centre: THREE.Vector3; radius: number; summit: THREE.Vector3 };

export type CityScene = {
  /** The model and its lights; not rotated — the camera turns around it. */
  group: THREE.Group;
  /** Radius of the maquette in scene units (km). */
  radius: number;
  /** Its outline from any side, scene units: for fitting the whole of it into the canvas. */
  silhouette: Silhouette;
  landmarks: LandmarkFocus[];
  /** Height of the ground at a point, scene units in and out. */
  groundAt: (x: number, z: number) => number;
  /** Moves what moves by itself (the cabins of the cable cars). */
  animate: (seconds: number) => void;
  /**
   * Sharp shadows around a place (scene units), or everywhere at once (`null`). The renderer draws the shadows only on
   * request: ask for them after this call.
   */
  focusShadows: (place: { x: number; y: number; z: number; reach: number } | null) => void;
  theme: () => CityTheme;
  /** Repaints everything, a fraction of a second later at once; only one repaint at a time. */
  setTheme: (theme: CityTheme) => Promise<void>;
  dispose: () => void;
};

/** A square grid bent into a disc without a seam or a pole (Shirley — Chiu concentric map). */
function concentric(u: number, v: number): [number, number] {
  if (u === 0 && v === 0) return [0, 0];
  if (Math.abs(u) > Math.abs(v)) {
    const angle = (Math.PI / 4) * (v / u);
    return [u * Math.cos(angle), u * Math.sin(angle)];
  }
  const angle = Math.PI / 2 - (Math.PI / 4) * (u / v);
  return [v * Math.cos(angle), v * Math.sin(angle)];
}

/** The highest ground on every circle around the middle, and the foot of the plinth. */
function silhouetteOf(radius: number, ground: (x: number, z: number) => number): Silhouette {
  const rings = 20;
  const sides = 120;
  const outline = Array.from({ length: rings }, (_, i) => {
    const r = (radius * (i + 1)) / rings;
    let top = 0;
    for (let k = 0; k < sides; k += 1) top = Math.max(top, ground(Math.cos((k / sides) * Math.PI * 2) * r, Math.sin((k / sides) * Math.PI * 2) * r));
    return { r: r / 1000, y: top / 1000 };
  });
  const rim = (radius * RIM + RIM_WIDTH) / 1000;
  return [...outline, { r: rim, y: -BASE_DEPTH / 1000 }, { r: rim, y: -(BASE_DEPTH + PLINTH) / 1000 }];
}

function* terrainGeometries(n: number, radius: number, extent: number, ground: (x: number, z: number) => number): Generator<void, { surface: THREE.BufferGeometry; section: THREE.BufferGeometry }> {
  const positions = new Float32Array(n * n * 3);
  const uvs = new Float32Array(n * n * 2);
  for (let j = 0; j < n; j += 1) {
    yield;
    for (let i = 0; i < n; i += 1) {
      const [u, v] = concentric((i / (n - 1)) * 2 - 1, (j / (n - 1)) * 2 - 1);
      const x = u * radius;
      const z = v * radius;
      const at = j * n + i;
      positions[at * 3] = x;
      positions[at * 3 + 1] = ground(x, z);
      positions[at * 3 + 2] = z;
      uvs[at * 2] = (x + extent) / (2 * extent);
      uvs[at * 2 + 1] = 1 - (z + extent) / (2 * extent);
    }
  }
  const index = new Uint32Array((n - 1) * (n - 1) * 6);
  let o = 0;
  for (let j = 0; j + 1 < n; j += 1) {
    for (let i = 0; i + 1 < n; i += 1) {
      const a = j * n + i;
      index.set([a, a + n, a + 1, a + 1, a + n, a + n + 1], o);
      o += 6;
    }
  }
  const surface = new THREE.BufferGeometry();
  surface.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  surface.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  surface.setIndex(new THREE.BufferAttribute(index, 1));
  yield;
  surface.computeVertexNormals();
  yield;

  // The cut: a wall from the edge of the terrain down, in layers like a geological section.
  const edge: number[] = [];
  for (let i = 0; i < n - 1; i += 1) edge.push(i);
  for (let j = 0; j < n - 1; j += 1) edge.push(j * n + n - 1);
  for (let i = n - 1; i > 0; i -= 1) edge.push((n - 1) * n + i);
  for (let j = n - 1; j > 0; j -= 1) edge.push(j * n);
  const wall: number[] = [];
  const normals: number[] = [];
  const tones: number[] = [];
  const at = (vertex: number, share: number) => {
    const x = positions[vertex * 3];
    const y = positions[vertex * 3 + 1];
    const z = positions[vertex * 3 + 2];
    // The layers are folded a little, each in its own way.
    const fold = share > 0 && share < 1 ? 0.025 * Math.sin(Math.atan2(z, x) * 5 + share * 9) : 0;
    return [x, y + (-BASE_DEPTH - y) * (share + fold), z];
  };
  edge.forEach((a, i) => {
    const b = edge[(i + 1) % edge.length];
    let from = 0;
    for (const [to, tone] of STRATA) {
      const corners = [at(a, to), at(b, from), at(b, to), at(a, to), at(a, from), at(b, from)];
      for (const [x, y, z] of corners) {
        wall.push(x, y, z);
        normals.push(x / radius, 0, z / radius);
        tones.push(tone, tone, tone);
      }
      from = to;
    }
  });
  const section = new THREE.BufferGeometry();
  section.setAttribute("position", new THREE.Float32BufferAttribute(wall, 3));
  section.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  section.setAttribute("color", new THREE.Float32BufferAttribute(tones, 3));
  return { surface, section };
}

/** A unit box on the ground with its walls darker at the foot. `uv` — place on a wall (0–1), −1 on roofs: no windows. */
function blockGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  geometry.translate(0, 0.5, 0);
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const uv = geometry.getAttribute("uv");
  const colours = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i += 1) {
    colours.fill(position.getY(i) > 0.5 ? 1 : 0.7, i * 3, i * 3 + 3);
    if (Math.abs(normal.getY(i)) > 0.5) uv.setXY(i, -1, -1);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  return geometry;
}

/** Walls of a private house up to the eaves, share of its height. */
const EAVES = 0.56;

/** A unit private house: walls, and a gabled roof with its ridge along x. `paint` gives the roof its own tint. */
function houseGeometry(): { geometry: THREE.BufferGeometry; paint: (roof: readonly [number, number, number]) => void } {
  const positions: number[] = [];
  const uvs: number[] = [];
  const isRoof: boolean[] = [];
  const face = (points: Array<[number, number, number]>, part: "wall" | "gable" | "roof") => {
    for (let i = 1; i + 1 < points.length; i += 1) {
      for (const k of [0, i, i + 1]) {
        positions.push(...points[k]);
        isRoof.push(part === "roof");
        uvs.push(...(part === "wall" ? [k === 1 || k === 2 ? 1 : 0, k > 1 ? 1 : 0] : [-1, -1]));
      }
    }
  };
  for (const s of [-1, 1]) {
    face([[-0.5 * s, 0, 0.5 * s], [0.5 * s, 0, 0.5 * s], [0.5 * s, EAVES, 0.5 * s], [-0.5 * s, EAVES, 0.5 * s]], "wall");
    face([[0.5 * s, 0, 0.5 * s], [0.5 * s, 0, -0.5 * s], [0.5 * s, EAVES, -0.5 * s], [0.5 * s, EAVES, 0.5 * s]], "wall");
    face([[0.5 * s, EAVES, 0.5 * s], [0.5 * s, EAVES, -0.5 * s], [0.5 * s, 1, 0]], "gable");
    face([[-0.54 * s, EAVES - 0.04, 0.57 * s], [0.54 * s, EAVES - 0.04, 0.57 * s], [0.54 * s, 1, 0], [-0.54 * s, 1, 0]], "roof");
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  const colours = new THREE.BufferAttribute(new Float32Array(positions.length), 3);
  geometry.setAttribute("color", colours);
  return {
    geometry,
    paint: (roof) => {
      for (let i = 0; i < isRoof.length; i += 1) {
        const shade = positions[i * 3 + 1] > 0.1 ? 0.98 : 0.74;
        if (isRoof[i]) colours.setXYZ(i, roof[0], roof[1], roof[2]);
        else colours.setXYZ(i, shade, shade, shade);
      }
      colours.needsUpdate = true;
    },
  };
}

/**
 * Windows on instanced boxes: the texture repeats in whole windows and storeys on every wall, whatever the size of the
 * box. `share` — the walls' part of its height; walls lower than `from` metres have no windows.
 */
function addWindowsToBoxes(material: THREE.MeshLambertMaterial, share: number, from: number) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "#include <uv_vertex>",
      `#include <uv_vertex>
      #ifdef USE_INSTANCING
      {
        vec2 wall = vec2(length(instanceMatrix[abs(normal.x) > 0.5 ? 2 : 0].xyz), length(instanceMatrix[1].xyz) * ${share.toFixed(2)});
        vec2 shift = floor(fract(instanceMatrix[3].xz * vec2(0.137, 0.211)) * 8.0) / 8.0;
        vec2 facade = vec2(0.0);
        if (uv.x > -0.5 && wall.x > 5.0 && wall.y > ${from.toFixed(1)}) {
          facade = uv * max(vec2(1.0), floor(wall * vec2(${(8 / FACADE.u).toFixed(5)}, ${(8 / FACADE.v).toFixed(5)}) + 0.5)) / 8.0 + shift;
        }
        vMapUv = facade;
        vEmissiveMapUv = facade;
      }
      #endif`,
    );
  };
  material.customProgramCacheKey = () => `almaty-box-windows-${share}-${from}`;
}

/** Builds the maquette in short slices; `signal` stops the work when the page is left. */
export const createCityScene = (model: CityModel, theme: CityTheme, quality: CityQuality, signal: AbortSignal): Promise<CityScene> =>
  inSlices(buildCity(model, theme, quality, signal), signal);

function* buildCity(model: CityModel, initialTheme: CityTheme, quality: CityQuality, signal: AbortSignal): Generator<void, CityScene> {
  const { meta } = model;
  const settings = QUALITY[quality];
  const radius = meta.modelRadius;
  const group = new THREE.Group();
  const metres = new THREE.Group();
  metres.scale.setScalar(0.001);
  group.add(metres);
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };
  const addSolid = (mesh: THREE.Mesh) => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    metres.add(mesh);
  };
  const ground = (x: number, z: number) => terrainHeightAt(model, x, z) * TERRAIN_EXAGGERATION;
  let theme = initialTheme;

  // ---------- light ----------
  const sky = new THREE.HemisphereLight();
  const sun = track(new THREE.DirectionalLight());
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(settings.shadow);
  group.add(sky, sun, sun.target);
  const focusShadows: CityScene["focusShadows"] = (place) => {
    const { x, y, z, reach } = place ?? { x: 0, y: 0, z: 0, reach: radius / 1000 + 0.4 };
    sun.target.position.set(x, y, z);
    sun.position.copy(SUN_DIRECTION).multiplyScalar(SUN_DISTANCE).add(sun.target.position);
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.5, far: SUN_DISTANCE * 2 });
    sun.shadow.camera.updateProjectionMatrix();
    const texel = (2 * reach) / settings.shadow;
    sun.shadow.normalBias = texel * 1.4;
    sun.shadow.bias = (-texel * 0.6) / (SUN_DISTANCE * 2);
  };
  focusShadows(null);

  // ---------- ground ----------
  const groundTexture = yield* createGround(model, settings.texture);
  track(groundTexture.texture);
  yield* groundTexture.paint(PALETTES[theme]);
  yield;
  const { surface, section } = yield* terrainGeometries(TERRAIN_GRID, radius, meta.extent, ground);
  track(surface);
  track(section);
  // At night the avenues shine: the ground gives back a part of its own colour.
  const groundMaterial = track(new THREE.MeshLambertMaterial({ map: groundTexture.texture, emissive: 0xffffff, emissiveMap: groundTexture.texture }));
  addSolid(new THREE.Mesh(surface, groundMaterial));
  const sectionMaterial = track(new THREE.MeshLambertMaterial({ vertexColors: true }));
  addSolid(new THREE.Mesh(section, sectionMaterial));
  const plinthMaterial = track(new THREE.MeshLambertMaterial());
  const plinth = track(new THREE.CylinderGeometry(radius * 1.016, radius * 1.016, PLINTH, 200));
  plinth.translate(0, -BASE_DEPTH - PLINTH / 2, 0);
  metres.add(new THREE.Mesh(plinth, plinthMaterial));
  const rimMaterial = track(new THREE.MeshBasicMaterial());
  const rim = track(new THREE.TorusGeometry(radius * RIM, RIM_WIDTH, 8, 240));
  rim.rotateX(Math.PI / 2);
  rim.translate(0, -BASE_DEPTH - 8, 0);
  metres.add(new THREE.Mesh(rim, rimMaterial));
  yield;

  // ---------- ordinary buildings as boxes: blocks with windows, private houses with gabled roofs ----------
  const textures = createFacadeTextures();
  track(textures.windows);
  track(textures.lights);
  const lit = { vertexColors: true, map: textures.windows, emissive: 0xffffff, emissiveMap: textures.lights } as const;
  const blockMaterial = track(new THREE.MeshLambertMaterial(lit));
  addWindowsToBoxes(blockMaterial, 1, 9);
  const houseMaterial = track(new THREE.MeshLambertMaterial(lit));
  addWindowsToBoxes(houseMaterial, EAVES, 3.4);
  const house = houseGeometry();
  track(house.geometry);
  const isHouse = (o: number) => model.boxes[o + 6] === BUILDING_KIND.house && model.boxes[o + 5] < 110;
  const offsets: [number[], number[]] = [[], []];
  for (let o = 0; o < model.boxes.length; o += BOX_STRIDE) offsets[isHouse(o) ? 1 : 0].push(o);
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const vertical = new THREE.Vector3(0, 1, 0);
  const boxMeshes = ([[track(blockGeometry()), blockMaterial], [house.geometry, houseMaterial]] as const).map(([geometry, material], type) => {
    const list = offsets[type];
    const mesh = track(new THREE.InstancedMesh(geometry, material, Math.max(1, list.length)));
    mesh.count = list.length;
    list.forEach((o, index) => {
      const foot = Math.min(...boxCorners(model.boxes, o, meta.extent).map((corner) => ground(...corner))) - 0.6;
      position.set(dequantize(model.boxes[o], meta.extent), foot, dequantize(model.boxes[o + 1], meta.extent));
      rotation.setFromAxisAngle(vertical, (-model.boxes[o + 4] / 65535) * Math.PI);
      scale.set(model.boxes[o + 2] / 10, (model.boxes[o + 5] / 10) * BUILDING_EXAGGERATION + 0.6, model.boxes[o + 3] / 10);
      mesh.setMatrixAt(index, matrix.compose(position, rotation, scale));
    });
    addSolid(mesh);
    return { mesh, list };
  });
  const paintBoxes = () => {
    const colour = new THREE.Color();
    const bases = Object.entries(PALETTES[theme].buildings).map(([kind, value]): [number, THREE.Color] => [Number(kind), new THREE.Color(value)]);
    const colours = new Map(bases);
    const fallback = colours.get(BUILDING_KIND.generic) ?? new THREE.Color("#ffffff");
    for (const { mesh, list } of boxMeshes) {
      list.forEach((o, index) => {
        // Neighbours differ a little.
        const tone = 0.94 + 0.1 * (Math.abs(Math.sin(model.boxes[o] * 12.9898 + model.boxes[o + 1] * 78.233) * 43758.5453) % 1);
        mesh.setColorAt(index, colour.copy(colours.get(model.boxes[o + 6]) ?? fallback).multiplyScalar(tone));
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  };
  yield;

  // ---------- buildings by their outlines and the dedicated models ----------
  const ordinary = new SurfaceMesh();
  const cultural = new SurfaceMesh();
  const groups = yield* buildFootprints(model, ground, ordinary, cultural);
  const dam = damPlan(model);
  const damBounds = dam ? buildDam(dam, ground, ordinary, cultural) : null;
  const landmarks: LandmarkFocus[] = [];
  for (const landmark of model.landmarks) {
    yield;
    const bounds = new THREE.Box3();
    if (landmark.kind === "building") {
      const own = landmark.group ? groups.get(landmark.group) : undefined;
      if (own) {
        bounds.copy(own.box);
        // Colonnades are enlarged together with their walls, around the middle of the building.
        matrix.compose(position.set(own.x, own.ground, own.z), rotation.identity(), scale.set(own.across, own.up, own.across));
        for (const piece of facadePieces(landmark.id)) {
          piece.geometry.translate(landmark.x - own.x, 0, landmark.z - own.z).applyMatrix4(matrix);
          cultural.add(piece.geometry, surfacePaint(piece.surface), () => own.ground);
        }
      }
    } else {
      const { across, up } = landmarkScale(landmark.kind);
      const c = Math.cos(landmark.angle);
      const s = Math.sin(landmark.angle);
      const originY = ground(landmark.x, landmark.z);
      matrix.compose(position.set(landmark.x, originY, landmark.z), rotation.setFromAxisAngle(vertical, -landmark.angle), scale.set(across, up, across));
      const pieces = landmarkPieces(landmark.kind, {
        length: landmark.length,
        width: landmark.width,
        height: landmark.height,
        westAtNegativeX: c >= 0,
        ground: (lx, lz) => (ground(landmark.x + across * (lx * c - lz * s), landmark.z + across * (lx * s + lz * c)) - originY) / up,
        tracks: landmark.tracks ?? [],
      });
      const first = cultural.size;
      // Ski jumps follow their slope; the others stand on one level.
      const levelAt = landmark.kind === "sunkar" ? ground : () => originY;
      for (const piece of pieces) cultural.add(piece.geometry.applyMatrix4(matrix), surfacePaint(piece.surface), levelAt);
      cultural.bounds(first, cultural.size, bounds);
    }
    if (bounds.isEmpty()) continue;
    const summit = bounds.getCenter(new THREE.Vector3()).setY(bounds.max.y).multiplyScalar(0.001);
    // Medeu is the rink and the dam over it.
    if (landmark.kind === "medeu" && damBounds) bounds.union(damBounds);
    const size = bounds.getSize(new THREE.Vector3());
    landmarks.push({
      id: landmark.id,
      kind: landmark.kind,
      name: landmark.name,
      centre: bounds.getCenter(new THREE.Vector3()).multiplyScalar(0.001),
      radius: (size.length() / 2) * 0.001,
      summit,
    });
  }
  const cableways = track(createCableways(model, ground, cultural));
  // The cabins move, and the shadows are drawn once: they cast none.
  metres.add(cableways.cabins);
  yield;
  const isNight = () => theme === "dark";
  track(ordinary.finish(PALETTES[theme], isNight(), false));
  yield;
  track(cultural.finish(PALETTES[theme], isNight(), true));
  // Hand-made shapes are not all closed: draw both sides.
  const ordinaryMaterial = track(new THREE.MeshLambertMaterial({ ...lit, side: THREE.DoubleSide }));
  const culturalMaterial = track(new THREE.MeshLambertMaterial({ ...lit, side: THREE.DoubleSide }));
  // Floodlights: at night a monument shines with its own colour.
  const glow = { value: 0 };
  culturalMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uGlow = glow;
    shader.fragmentShader = `uniform float uGlow;\n${shader.fragmentShader}`.replace(
      "#include <emissivemap_fragment>",
      "#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * uGlow;",
    );
  };
  culturalMaterial.customProgramCacheKey = () => "almaty-floodlit";
  addSolid(new THREE.Mesh(ordinary.geometry, ordinaryMaterial));
  addSolid(new THREE.Mesh(cultural.geometry, culturalMaterial));
  yield;

  const trees = track(yield* createTrees(model, ground, settings.everyTree));
  trees.meshes.forEach(addSolid);
  yield;

  const applyPalette = () => {
    const palette = PALETTES[theme];
    sky.color.set(palette.sky.top);
    sky.groundColor.set(palette.sky.bottom);
    sky.intensity = palette.sky.intensity;
    sun.color.set(palette.sun.color);
    sun.intensity = palette.sun.intensity;
    sectionMaterial.color.set(palette.skirt);
    plinthMaterial.color.set(palette.plinth);
    rimMaterial.color.set(palette.rim);
    groundMaterial.emissiveIntensity = palette.groundGlow;
    for (const material of [blockMaterial, houseMaterial, ordinaryMaterial, culturalMaterial]) material.emissiveIntensity = palette.windows;
    glow.value = palette.floodlight;
    house.paint(palette.houseRoof);
    paintBoxes();
    trees.paint(palette);
    cableways.paint(palette);
  };
  applyPalette();

  return {
    group,
    radius: radius / 1000,
    silhouette: silhouetteOf(radius, ground),
    landmarks,
    groundAt: (x, z) => ground(x * 1000, z * 1000) / 1000,
    animate: cableways.move,
    focusShadows,
    theme: () => theme,
    setTheme: async (next) => {
      if (next === theme) return;
      // The ground takes the longest and is shown only when it is ready; the rest follows in one go.
      await inSlices(groundTexture.paint(PALETTES[next]), signal);
      theme = next;
      ordinary.paint(PALETTES[theme], isNight(), false);
      cultural.paint(PALETTES[theme], isNight(), true);
      applyPalette();
    },
    dispose: () => disposables.forEach((item) => item.dispose()),
  };
}
