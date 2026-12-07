import * as THREE from "three";
import type { Silhouette } from "@/components/almaty-city/camera";
import { cadPositions, cadTerrainHeight, type CadLayerKind, type CadModel } from "@/lib/cad-model/format";
import { GROUND_ERROR, groundLevel, groundMesh } from "@/lib/cad-model/ground-mesh";
import { assemblyPlan, bezierEase, partProgress, partRole, type AssemblyOrder, type AssemblyPlan, type Bezier, type PartRole } from "@/components/cad-scene/motion";
import type { SceneHit, ScenePlace, ScenePort, SceneTheme } from "@/components/cad-scene/animator";

/**
 * Three.js scene of a CAD model (lib/cad-model/format.ts) for the scene animator (animator.ts).
 *
 * One mesh per CAD layer, with its edges drawn over it. Every part comes into place in the vertex shader the way it
 * would on a site (motion.ts → assemblyPlan): columns, walls and footings grow up from their feet, beams come down
 * into their joints, braces grow out of their lower joint, straight pipes run out along their axis, fittings grow
 * out of their middle. No part ever passes through the ground or a neighbour: it moves inside its own shape, or comes
 * down from above onto what is already built. Its progress (0–1, eased on the CPU with any CSS curve) sits in a small
 * float texture, one texel per part, so the whole assembly costs one draw call per layer, and the shadows and the
 * edges move with it (their materials get the same shader code). Terrain is a height grid on a plinth with the 404
 * page's colours: height tint, contour lines, a cut down to the base and an acid rim. Metres, y up. Everything is
 * disposed by `dispose`.
 */

export type LayerLook = { light: string; dark: string; visible: boolean };

/** The look of each layer kind in the site's two themes. */
export const DEFAULT_LOOKS: Record<CadLayerKind, { light: string; dark: string }> = {
  terrain: { light: "#d4dcc4", dark: "#26332a" },
  foundation: { light: "#b9b4a8", dark: "#77736a" },
  building: { light: "#ece6d6", dark: "#cbbf9f" },
  walls: { light: "#e2ddcf", dark: "#7f8879" },
  steel: { light: "#6b7883", dark: "#aab6c0" },
  equipment: { light: "#d09a2c", dark: "#f2b04a" },
  piping: { light: "#2c7be5", dark: "#d9ff52" },
  other: { light: "#9aa39a", dark: "#7d877d" },
};

const PALETTES: Record<SceneTheme, {
  sky: { top: string; bottom: string; intensity: number };
  sun: { color: string; intensity: number };
  /** A cool light from the side opposite the sun: the faces in shade keep their shape instead of going flat. */
  fill: { color: string; intensity: number };
  contour: string;
  skirt: string;
  /** The top of the plinth around the model, and its sides. */
  ground: string;
  plinth: string;
  rim: string;
  highlight: string;
  pin: { fill: string; edge: string; line: string };
}> = {
  light: {
    sky: { top: "#ffffff", bottom: "#a9b29b", intensity: 1.3 },
    sun: { color: "#fff6e4", intensity: 2.3 },
    fill: { color: "#dbe5ff", intensity: 0.55 },
    contour: "#4d5c43",
    skirt: "#d8dccd",
    ground: "#e4e8dc",
    plinth: "#20261f",
    rim: "#b9e62e",
    highlight: "#c9f53a",
    pin: { fill: "#c9f53a", edge: "#1a2117", line: "#1a2117" },
  },
  dark: {
    sky: { top: "#cfe0ee", bottom: "#2a3524", intensity: 1.05 },
    sun: { color: "#e6efff", intensity: 1.9 },
    fill: { color: "#a9bde6", intensity: 0.45 },
    contour: "#d9ff52",
    skirt: "#5a6852",
    ground: "#1d251d",
    plinth: "#161c14",
    rim: "#d9ff52",
    highlight: "#d9ff52",
    pin: { fill: "#d9ff52", edge: "#0b0f0a", line: "#d9ff52" },
  },
};

/** Sun from the west-north-west, as over the 404 page's city: north and west faces lit. */
const SUN_DIRECTION = new THREE.Vector3(-0.66, 0.62, -0.43).normalize();
/** The fill light: low, from the east-south-east, against the sun. */
const FILL_DIRECTION = new THREE.Vector3(0.7, 0.35, 0.62).normalize();
const SHADOW_SIZE = 2048;
/** Layers whose parts are drawn with flat faces (CAD solids); pipes and ground are smooth. */
const SMOOTH: readonly CadLayerKind[] = ["piping", "terrain"];
/** Layers drawn behind what lies flush on them (polygon offset): steel on a wall plane must win, not flicker. */
const BEHIND: readonly CadLayerKind[] = ["walls", "building", "foundation"];
/** Edge lines: the layer's colour this much darker. */
const EDGE_SHADE = 0.55;

/** What the hover label calls a part. */
const ROLE_NAMES: Record<PartRole, string> = {
  foundation: "опора",
  column: "колонна",
  beam: "балка",
  brace: "связь",
  wall: "стена",
  pipe: "труба",
  equipment: "элемент",
  other: "элемент",
};

/** How a part moves in the shader (the `w` of `aMove`): see assemblyShader. */
const GROW_ALONG = 0;
const LOWER_IN = 1;
const GROW_OUT = 2;

export type CadSceneOptions = {
  theme: SceneTheme;
  looks: Record<string, LayerLook>;
  shadows: boolean;
  /** Contour line step, m; 0 — none. */
  contours: number;
  /** Layers float apart: 0 — in place, 1 — a fifth of the model's radius between neighbours. */
  explode: number;
  order: AssemblyOrder;
};

export type CadScene = ScenePort & {
  model: CadModel;
  setLook: (layer: string, look: LayerLook) => void;
  setShadows: (on: boolean) => void;
  setContours: (step: number) => void;
  setExplode: (amount: number) => void;
  /** The sun light: the animator's renderer must know whether it casts shadows. */
  castsShadows: () => boolean;
};

type Uniform<T> = { value: T };

/**
 * Declarations and the per-part motion, shared by the colour, shadow and edge materials of a layer.
 *
 * Per vertex: `aPart` — the part's index (its progress is a texel of `uPartTex`), `aBase` — the part's anchor,
 * `aMove` — xyz: an axis, w: how it moves. `GROW_ALONG`: stretched along the axis from the anchor (a column up from its
 * foot, a pipe along its run), so it never leaves its own shape. `LOWER_IN`: comes down from `uRise` × aMove.y above
 * onto its joints, slowing to rest (the part curve has no overshoot), after growing to full size in the first 30 %
 * of its time, up in the air. `GROW_OUT`: grows out of the anchor (a brace from its lower joint, a fitting from its
 * middle). Before its turn a part is a point (not drawn). `withColour` adds the highlight and a soft darkening at the
 * foot of upright parts (contact shade: a column or a wall reads as standing on the ground, not pasted on it).
 */
function assemblyShader(shader: THREE.WebGLProgramParametersWithUniforms, uniforms: Record<string, Uniform<unknown>>, withColour: boolean) {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace(
      "#include <common>",
      `#include <common>
      attribute float aPart;
      attribute vec3 aBase;
      attribute vec4 aMove;
      uniform sampler2D uPartTex;
      uniform int uPartWidth;
      uniform float uRise;
      ${withColour ? "flat varying float vPart;\nvarying float vCadFoot;" : ""}`,
    )
    .replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      {
        int cadIndex = int(aPart + 0.5);
        float cadP = texelFetch(uPartTex, ivec2(cadIndex % uPartWidth, cadIndex / uPartWidth), 0).r;
        vec3 cadD = transformed - aBase;
        if (aMove.w < ${GROW_ALONG}.5) {
          transformed = aBase + cadD + aMove.xyz * (dot(cadD, aMove.xyz) * (cadP - 1.0));
        } else if (aMove.w < ${LOWER_IN}.5) {
          transformed = aBase + cadD * smoothstep(0.0, 0.3, cadP) + vec3(0.0, (1.0 - cadP) * uRise * aMove.y, 0.0);
        } else {
          transformed = aBase + cadD * cadP;
        }
        transformed = cadP <= 0.0 ? aBase : transformed;
        ${withColour ? "vPart = aPart;\nvCadFoot = aMove.w < 0.5 && aMove.y > 0.9 ? position.y - aBase.y : 1e4;" : ""}
      }`,
    );
  if (!withColour) return;
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>
      uniform float uHighlight;
      uniform vec3 uHighlightColor;
      flat varying float vPart;
      varying float vCadFoot;`,
    )
    .replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      diffuseColor.rgb *= mix(0.72, 1.0, smoothstep(0.0, 1.2, vCadFoot));
      float cadLit = 1.0 - step(0.5, abs(vPart - uHighlight));
      diffuseColor.rgb = mix(diffuseColor.rgb, uHighlightColor, cadLit * 0.6);`,
    )
    .replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
      totalEmissiveRadiance += uHighlightColor * cadLit * 0.18;`,
    );
}

type Triple = [number, number, number];

/**
 * The axis of a long part (a straight pipe, a post) and the end it runs out from, or null for a compact one (an elbow,
 * a valve). Principal axis of its vertices; a steep part runs up from its lower end, a lying one out from the end
 * nearer the middle of the model.
 */
function runOf(points: Float32Array): { anchor: Triple; axis: Triple } | null {
  const count = points.length / 3;
  if (count < 4) return null;
  const mean: Triple = [0, 0, 0];
  for (let k = 0; k < count; k += 1) for (let a = 0; a < 3; a += 1) mean[a] += points[k * 3 + a] / count;
  const c = [0, 0, 0, 0, 0, 0]; // xx yy zz xy xz yz
  for (let k = 0; k < count; k += 1) {
    const x = points[k * 3] - mean[0];
    const y = points[k * 3 + 1] - mean[1];
    const z = points[k * 3 + 2] - mean[2];
    c[0] += x * x;
    c[1] += y * y;
    c[2] += z * z;
    c[3] += x * y;
    c[4] += x * z;
    c[5] += y * z;
  }
  let axis: Triple = [0.8, 0.5, 0.3];
  for (let k = 0; k < 32; k += 1) {
    const next: Triple = [c[0] * axis[0] + c[3] * axis[1] + c[4] * axis[2], c[3] * axis[0] + c[1] * axis[1] + c[5] * axis[2], c[4] * axis[0] + c[5] * axis[1] + c[2] * axis[2]];
    const length = Math.hypot(...next);
    if (length < 1e-12) return null;
    axis = [next[0] / length, next[1] / length, next[2] / length];
  }
  const along = c[0] * axis[0] ** 2 + c[1] * axis[1] ** 2 + c[2] * axis[2] ** 2 + 2 * (c[3] * axis[0] * axis[1] + c[4] * axis[0] * axis[2] + c[5] * axis[1] * axis[2]);
  const across = (c[0] + c[1] + c[2] - along) / 2;
  // At least four times as long as it is thick.
  if (along < 16 * Math.max(across, 1e-12)) return null;
  const steep = Math.abs(axis[1]) > 0.7;
  if ((steep && axis[1] < 0) || (!steep && axis[0] * mean[0] + axis[2] * mean[2] < 0)) axis = [-axis[0], -axis[1], -axis[2]];
  let from = Infinity;
  for (let k = 0; k < count; k += 1) {
    from = Math.min(from, (points[k * 3] - mean[0]) * axis[0] + (points[k * 3 + 1] - mean[1]) * axis[1] + (points[k * 3 + 2] - mean[2]) * axis[2]);
  }
  return { anchor: [mean[0] + axis[0] * from, mean[1] + axis[1] * from, mean[2] + axis[2] * from], axis };
}

/** The anchor of a part and its `aMove` (axis xyz, kind of motion w) for assemblyShader, from its role. */
function partMotion(role: PartRole, points: Float32Array, min: readonly number[], max: readonly number[]): { anchor: Triple; axis: [number, number, number, number] } {
  const middle: Triple = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  switch (role) {
    case "foundation":
    case "column":
    case "wall":
      // Up from its foot.
      return { anchor: [middle[0], min[1], middle[2]], axis: [0, 1, 0, GROW_ALONG] };
    case "beam":
      // Down into its joints, the whole drop.
      return { anchor: middle, axis: [0, 1, 0, LOWER_IN] };
    case "brace": {
      // Out of its lowest point — the lower joint of a diagonal.
      let low = 0;
      for (let k = 1; k < points.length / 3; k += 1) if (points[k * 3 + 1] < points[low * 3 + 1]) low = k;
      return { anchor: [points[low * 3], points[low * 3 + 1], points[low * 3 + 2]], axis: [0, 0, 0, GROW_OUT] };
    }
    default: {
      // Pipes, posts and the rest: a long part runs out along itself, a compact one grows out of its middle.
      const run = runOf(points);
      return run ? { anchor: run.anchor, axis: [...run.axis, GROW_ALONG] } : { anchor: middle, axis: [0, 0, 0, GROW_OUT] };
    }
  }
}

/**
 * Vertex normals of a flat-shaded layer turned towards the sun. Flat shading lights each face by its own derivative
 * normal; the vertex normal is used only to push the shadow lookup off the surface (normal bias). The CAD walls are
 * single sheets drawn from both sides: on the side whose stored normal looks away from the sun the push went into the
 * wall, and the lit face shadowed itself in a fine grain (shadow acne). Turned towards the sun, the push always leaves
 * the surface.
 */
function facingTheSun(geometry: THREE.BufferGeometry) {
  const normal = geometry.getAttribute("normal");
  for (let k = 0; k < normal.count; k += 1) {
    if (normal.getX(k) * SUN_DIRECTION.x + normal.getY(k) * SUN_DIRECTION.y + normal.getZ(k) * SUN_DIRECTION.z < 0) {
      normal.setXYZ(k, -normal.getX(k), -normal.getY(k), -normal.getZ(k));
    }
  }
  normal.needsUpdate = true;
}

export function createCadScene(model: CadModel, options: CadSceneOptions): CadScene {
  const { layers, parts } = model;
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };
  const group = new THREE.Group();
  let theme = options.theme;
  const looks: Record<string, LayerLook> = { ...options.looks };
  const lookOf = (name: string, kind: CadLayerKind): LayerLook => looks[name] ?? { ...DEFAULT_LOOKS[kind], visible: true };

  const size = new THREE.Vector3(...model.bounds.max).sub(new THREE.Vector3(...model.bounds.min));
  const radius = Math.max(1, Math.hypot(size.x, size.z) / 2);
  const positions = cadPositions(model);
  const terrain = model.terrain;
  const groundAt = (x: number, z: number) => (terrain ? cadTerrainHeight(terrain, x, z) ?? 0 : 0);
  let shadowChanged = true;

  // ---------- light ----------
  const sky = new THREE.HemisphereLight();
  const sun = track(new THREE.DirectionalLight());
  sun.castShadow = options.shadows;
  sun.shadow.mapSize.setScalar(SHADOW_SIZE);
  const fill = track(new THREE.DirectionalLight());
  fill.position.copy(FILL_DIRECTION).multiplyScalar(radius * 3);
  group.add(sky, sun, sun.target, fill);
  const focusShadows: ScenePort["focusShadows"] = (place) => {
    const { x, y, z, reach } = place ?? { x: 0, y: size.y / 2, z: 0, reach: radius * 1.15 };
    const distance = radius * 3;
    sun.target.position.set(x, y, z);
    sun.position.copy(SUN_DIRECTION).multiplyScalar(distance).add(sun.target.position);
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: distance * 0.2, far: distance * 2 });
    sun.shadow.camera.updateProjectionMatrix();
    const texel = (2 * reach) / SHADOW_SIZE;
    sun.shadow.normalBias = texel * 1.5;
    sun.shadow.bias = -0.0004;
    shadowChanged = true;
  };
  focusShadows(null);

  // ---------- parts: one mesh per layer, growing in the shader ----------
  const partWidth = Math.min(parts.length || 1, 1024);
  const partData = new Float32Array(partWidth * Math.ceil(Math.max(parts.length, 1) / partWidth)).fill(1);
  const partTexture = track(new THREE.DataTexture(partData, partWidth, partData.length / partWidth, THREE.RedFormat, THREE.FloatType));
  partTexture.magFilter = THREE.NearestFilter;
  partTexture.minFilter = THREE.NearestFilter;
  partTexture.needsUpdate = true;
  const shared = {
    uPartTex: { value: partTexture },
    uPartWidth: { value: partWidth },
    uRise: { value: 0 },
    uHighlight: { value: -1 },
    uHighlightColor: { value: new THREE.Color(PALETTES[theme].highlight) },
  };
  const infos = parts.map((part) => ({ kind: layers[part.layer].kind, min: part.min, max: part.max }));
  const roles = infos.map(partRole);
  let planKey = "";
  let plan: AssemblyPlan = assemblyPlan(infos, options.order, 0.35);
  let order = options.order;
  let buildState: { build: number; window: number; ease: Bezier } = { build: 1, window: 0.35, ease: [0.2, 0.8, 0.2, 1] };

  const meshes: Array<{ mesh: THREE.Mesh; material: THREE.MeshLambertMaterial; edges: THREE.LineBasicMaterial; layer: number; lift: number }> = [];
  layers.forEach((layer, layerIndex) => {
    if (layer.kind === "terrain") return;
    const own = parts.map((part, index) => ({ part, index })).filter(({ part }) => part.layer === layerIndex);
    if (!own.length) return;
    const vertexCount = own.reduce((sum, { part }) => sum + part.vertexCount, 0);
    const indexCount = own.reduce((sum, { part }) => sum + part.indexCount, 0);
    const position = new Float32Array(vertexCount * 3);
    const partId = new Float32Array(vertexCount);
    const base = new Float32Array(vertexCount * 3);
    const move = new Float32Array(vertexCount * 4);
    const index = new Uint32Array(indexCount);
    // The outline edges come with the model (worked out at build time, lib/cad-model/edges.ts): an index over the
    // same vertices, so the lines share the parts' attributes and move with them at no extra cost.
    const edgeIndex = new Uint32Array(own.reduce((sum, { part }) => sum + part.edgeCount, 0));
    let v = 0;
    let i = 0;
    let e = 0;
    for (const { part, index: partIndex } of own) {
      const own3 = positions.subarray(part.vertexStart * 3, (part.vertexStart + part.vertexCount) * 3);
      position.set(own3, v * 3);
      const { anchor, axis } = partMotion(roles[partIndex], own3, part.min, part.max);
      for (let k = 0; k < part.vertexCount; k += 1) {
        partId[v + k] = partIndex;
        base.set(anchor, (v + k) * 3);
        move.set(axis, (v + k) * 4);
      }
      const local = model.indices.subarray(part.indexStart, part.indexStart + part.indexCount);
      for (let k = 0; k < part.indexCount; k += 1) index[i + k] = local[k] + v;
      const outline = model.edges.subarray(part.edgeStart, part.edgeStart + part.edgeCount);
      for (let k = 0; k < part.edgeCount; k += 1) edgeIndex[e + k] = outline[k] + v;
      v += part.vertexCount;
      i += part.indexCount;
      e += part.edgeCount;
    }
    const geometry = track(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    geometry.setAttribute("aPart", new THREE.BufferAttribute(partId, 1));
    geometry.setAttribute("aBase", new THREE.BufferAttribute(base, 3));
    geometry.setAttribute("aMove", new THREE.BufferAttribute(move, 4));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.computeVertexNormals();
    const flat = !SMOOTH.includes(layer.kind);
    if (flat) facingTheSun(geometry);
    geometry.computeBoundingSphere();
    const look = lookOf(layer.name, layer.kind);
    // Faces a little behind their edges, walls further behind than the steel flush on them: no flicker anywhere.
    const offset = BEHIND.includes(layer.kind) ? 2 : 1;
    const material = track(new THREE.MeshLambertMaterial({
      color: look[theme],
      flatShading: flat,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: offset,
      polygonOffsetUnits: offset,
    }));
    material.onBeforeCompile = (shader) => assemblyShader(shader, shared, true);
    material.customProgramCacheKey = () => "cad-assembly";
    const depth = track(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));
    depth.onBeforeCompile = (shader) => assemblyShader(shader, shared, false);
    depth.customProgramCacheKey = () => "cad-assembly-depth";
    const mesh = new THREE.Mesh(geometry, material);
    mesh.customDepthMaterial = depth;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.visible = look.visible;
    const edgeGeometry = track(new THREE.BufferGeometry());
    for (const name of ["position", "aPart", "aBase", "aMove"]) edgeGeometry.setAttribute(name, geometry.getAttribute(name));
    edgeGeometry.setIndex(new THREE.BufferAttribute(edgeIndex, 1));
    const edges = track(new THREE.LineBasicMaterial());
    edges.onBeforeCompile = (shader) => assemblyShader(shader, shared, false);
    edges.customProgramCacheKey = () => "cad-assembly-edges";
    const lines = new THREE.LineSegments(edgeGeometry, edges);
    // A child of its layer: it floats with the layer (explode) and hides with it.
    lines.raycast = () => undefined;
    // Beams come down from above their final place: the bounding spheres of the finished model do not hold them.
    lines.frustumCulled = false;
    mesh.frustumCulled = false;
    mesh.add(lines);
    group.add(mesh);
    meshes.push({ mesh, material, edges, layer: layerIndex, lift: 0 });
  });

  // ---------- terrain on a plinth, or a plinth alone ----------
  const terrainLayer = layers.findIndex((layer) => layer.kind === "terrain");
  const terrainUniforms = { uContourStep: { value: options.contours }, uContourColor: { value: new THREE.Color(PALETTES[theme].contour) } };
  let terrainMaterial: THREE.MeshLambertMaterial | null = null;
  let terrainMesh: THREE.Mesh | null = null;
  const plinthDepth = Math.max(0.6, radius * 0.035);
  const plinthMaterial = track(new THREE.MeshLambertMaterial());
  const groundMaterial = track(new THREE.MeshLambertMaterial());
  const skirtMaterial = track(new THREE.MeshLambertMaterial());
  const rimMaterial = track(new THREE.LineBasicMaterial());
  let footprint = { minX: model.bounds.min[0], maxX: model.bounds.max[0], minZ: model.bounds.min[2], maxZ: model.bounds.max[2] };
  if (terrain) {
    const { cols, rows, minX, minZ, step } = terrain;
    const { level, low, high } = groundLevel(terrain);
    // Only the triangles the shape needs (lib/cad-model/ground-mesh.ts): no point of the grid more than 1 cm off.
    const ground = groundMesh(level, cols, rows, GROUND_ERROR);
    const count = ground.height.length;
    const vertex = new Float32Array(count * 3);
    const shade = new Float32Array(count * 3);
    for (let k = 0; k < count; k += 1) {
      const h = ground.height[k];
      vertex[k * 3] = minX + ground.column[k] * step;
      vertex[k * 3 + 1] = h;
      vertex[k * 3 + 2] = minZ + ground.row[k] * step;
      // Higher ground is lighter: the height tint of the 404 page's maquette, around the layer's colour.
      const t = (h - low) / Math.max(high - low, 1e-6);
      shade.fill(0.84 + 0.3 * t, k * 3, k * 3 + 3);
    }
    const triangles = ground.triangles;
    // Edges by a numeric key (smaller vertex × count + larger): the ones used once are the outline of the ground.
    const edges = new Map<number, number>();
    const edge = (a: number, b: number) => {
      const key = a < b ? a * count + b : b * count + a;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    };
    for (let t = 0; t < triangles.length; t += 3) {
      edge(triangles[t], triangles[t + 1]);
      edge(triangles[t + 1], triangles[t + 2]);
      edge(triangles[t + 2], triangles[t]);
    }
    const geometry = track(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.BufferAttribute(vertex, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(shade, 3));
    geometry.setIndex(new THREE.BufferAttribute(triangles, 1));
    geometry.computeVertexNormals();
    const look = lookOf(layers[terrainLayer]?.name ?? "terrain", "terrain");
    terrainMaterial = track(new THREE.MeshLambertMaterial({ color: look[theme], vertexColors: true }));
    terrainMaterial.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, terrainUniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying float vHeight;\nvarying float vSlope;")
        // The slope of the ground (rise over run) from its smooth normal.
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvHeight = position.y;\nvSlope = length(normal.xz) / max(abs(normal.y), 1e-3);");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vHeight;\nvarying float vSlope;\nuniform float uContourStep;\nuniform vec3 uContourColor;")
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          if (uContourStep > 0.0) {
            float level = vHeight / uContourStep;
            float width = max(fwidth(level), 1e-4);
            float line = 1.0 - smoothstep(0.0, width * 1.4, abs(fract(level - 0.5) - 0.5));
            // No contour on flat ground (under 1–3 %): heights are kept to the centimetre, and a flat patch lying right
            // on a contour level drew it as a thick band stepped along the grid cells.
            line *= smoothstep(0.012, 0.03, vSlope);
            diffuseColor.rgb = mix(diffuseColor.rgb, uContourColor, line * 0.45);
          }`,
        );
    };
    terrainMaterial.customProgramCacheKey = () => "cad-terrain";
    terrainMesh = new THREE.Mesh(geometry, terrainMaterial);
    terrainMesh.receiveShadow = true;
    terrainMesh.visible = look.visible;
    group.add(terrainMesh);

    // The cut: from every outer edge of the ground down to the plinth.
    const wall: number[] = [];
    for (const [key, uses] of edges) {
      if (uses !== 1) continue;
      const a = Math.floor(key / count);
      const b = key % count;
      const pa = [vertex[a * 3], vertex[a * 3 + 1], vertex[a * 3 + 2]];
      const pb = [vertex[b * 3], vertex[b * 3 + 1], vertex[b * 3 + 2]];
      const bottom = -plinthDepth * 0.4;
      wall.push(...pa, pa[0], bottom, pa[2], ...pb, ...pb, pa[0], bottom, pa[2], pb[0], bottom, pb[2]);
    }
    const skirt = track(new THREE.BufferGeometry());
    skirt.setAttribute("position", new THREE.Float32BufferAttribute(wall, 3));
    skirt.computeVertexNormals();
    skirtMaterial.side = THREE.DoubleSide;
    group.add(new THREE.Mesh(skirt, skirtMaterial));
    footprint = { minX, maxX: minX + (cols - 1) * step, minZ, maxZ: minZ + (rows - 1) * step };
  } else {
    const margin = radius * 0.06;
    footprint = { minX: footprint.minX - margin, maxX: footprint.maxX + margin, minZ: footprint.minZ - margin, maxZ: footprint.maxZ + margin };
  }
  const plinthTop = terrain ? -plinthDepth * 0.4 : -0.02;
  const plinth = track(new THREE.BoxGeometry(footprint.maxX - footprint.minX, plinthDepth, footprint.maxZ - footprint.minZ));
  plinth.translate((footprint.minX + footprint.maxX) / 2, plinthTop - plinthDepth / 2, (footprint.minZ + footprint.maxZ) / 2);
  // Box faces: ±x, +y (the top: ground colour, takes the shadows), −y, ±z.
  const plinthMesh = new THREE.Mesh(plinth, [plinthMaterial, plinthMaterial, groundMaterial, plinthMaterial, plinthMaterial, plinthMaterial]);
  plinthMesh.receiveShadow = true;
  group.add(plinthMesh);
  const rimGeometry = track(new THREE.BufferGeometry().setFromPoints(
    [[footprint.minX, footprint.minZ], [footprint.maxX, footprint.minZ], [footprint.maxX, footprint.maxZ], [footprint.minX, footprint.maxZ], [footprint.minX, footprint.minZ]].map(
      ([x, z]) => new THREE.Vector3(x, plinthTop - plinthDepth * 0.15, z),
    ),
  ));
  group.add(new THREE.Line(rimGeometry, rimMaterial));

  // ---------- places: one per layer; their pins ----------
  const lifted = (layer: number) => meshes.find((item) => item.layer === layer)?.lift ?? 0;
  const placeOf = (id: string, label: string, min: readonly number[], max: readonly number[], lift: number): ScenePlace => {
    const centre = { x: (min[0] + max[0]) / 2, y: (min[1] + max[1]) / 2 + lift, z: (min[2] + max[2]) / 2 };
    const far = Math.hypot(centre.x, centre.z) > radius * 0.15;
    return {
      id,
      label,
      centre,
      radius: Math.max(0.5, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2),
      summit: { x: centre.x, y: max[1] + lift, z: centre.z },
      // Seen from outside the model, as the 404 page's stops are seen from their open side.
      from: far ? (Math.atan2(centre.x, centre.z) * 180) / Math.PI : 200,
    };
  };
  const layerBox = (layer: number) => {
    const own = parts.filter((part) => part.layer === layer);
    return {
      min: [0, 1, 2].map((axis) => Math.min(...own.map((part) => part.min[axis]))),
      max: [0, 1, 2].map((axis) => Math.max(...own.map((part) => part.max[axis]))),
    };
  };
  const places: ScenePlace[] = [];
  const refreshPlaces = () => {
    places.length = 0;
    for (const { layer } of meshes) {
      if (!lookOf(layers[layer].name, layers[layer].kind).visible) continue;
      const box = layerBox(layer);
      places.push(placeOf(`layer-${layer}`, layers[layer].label, box.min, box.max, lifted(layer)));
    }
  };
  refreshPlaces();

  const pinGroup = new THREE.Group();
  group.add(pinGroup);
  const pinCanvas = document.createElement("canvas");
  pinCanvas.width = 64;
  pinCanvas.height = 64;
  const pinTexture = track(new THREE.CanvasTexture(pinCanvas));
  pinTexture.colorSpace = THREE.SRGBColorSpace;
  const ballMaterial = track(new THREE.SpriteMaterial({ map: pinTexture, transparent: true, depthWrite: false }));
  const lineMaterial = track(new THREE.LineBasicMaterial({ transparent: true, depthWrite: false }));
  const lineGeometry = track(new THREE.BufferGeometry());
  pinGroup.add(new THREE.LineSegments(lineGeometry, lineMaterial));
  let balls: Array<{ id: string; sprite: THREE.Sprite }> = [];
  let pinStyle = { size: 0.028, lift: 0.063 };
  const drawPins = () => {
    for (const { sprite } of balls) pinGroup.remove(sprite);
    const lift = pinStyle.lift * radius;
    // Layers that cover the whole model share the middle of it: their pins step aside so that each stays a target.
    const apart = radius * 0.07;
    const spots = places.map(({ summit }) => ({ ...summit }));
    spots.forEach((spot, index) => {
      while (spots.slice(0, index).some((other) => Math.hypot(other.x - spot.x, other.z - spot.z) < apart)) spot.x += apart;
    });
    balls = places.map(({ id }, index) => {
      const sprite = new THREE.Sprite(ballMaterial);
      sprite.position.set(spots[index].x, spots[index].y + lift, spots[index].z);
      sprite.renderOrder = 2;
      pinGroup.add(sprite);
      return { id, sprite };
    });
    lineGeometry.setAttribute("position", new THREE.Float32BufferAttribute(spots.flatMap(({ x, y, z }) => [x, y, z, x, y + lift, z]), 3));
  };
  const paintPins = () => {
    const { fill, edge, line } = PALETTES[theme].pin;
    const context = pinCanvas.getContext("2d");
    if (context) {
      context.clearRect(0, 0, 64, 64);
      context.beginPath();
      context.arc(32, 32, 25, 0, Math.PI * 2);
      context.fillStyle = fill;
      context.fill();
      context.lineWidth = 8;
      context.strokeStyle = edge;
      context.stroke();
    }
    pinTexture.needsUpdate = true;
    lineMaterial.color.set(line);
  };
  drawPins();

  // ---------- theme ----------
  const applyTheme = () => {
    const palette = PALETTES[theme];
    sky.color.set(palette.sky.top);
    sky.groundColor.set(palette.sky.bottom);
    sky.intensity = palette.sky.intensity;
    sun.color.set(palette.sun.color);
    sun.intensity = palette.sun.intensity;
    fill.color.set(palette.fill.color);
    fill.intensity = palette.fill.intensity;
    plinthMaterial.color.set(palette.plinth);
    groundMaterial.color.set(palette.ground);
    skirtMaterial.color.set(palette.skirt);
    rimMaterial.color.set(palette.rim);
    shared.uHighlightColor.value.set(palette.highlight);
    terrainUniforms.uContourColor.value.set(palette.contour);
    for (const { material, edges, layer } of meshes) {
      material.color.set(lookOf(layers[layer].name, layers[layer].kind)[theme]);
      edges.color.copy(material.color).multiplyScalar(EDGE_SHADE);
    }
    if (terrainMaterial && terrainLayer >= 0) terrainMaterial.color.set(lookOf(layers[terrainLayer].name, "terrain")[theme]);
    paintPins();
  };
  applyTheme();

  // ---------- the port ----------
  const silhouette = (): Silhouette => {
    // The model turning around its axis, as rings: the highest and the lowest point at each distance from the axis.
    const bins = 24;
    const top = new Array<number>(bins).fill(-Infinity);
    const bottom = new Array<number>(bins).fill(Infinity);
    const reach = Math.hypot(Math.max(Math.abs(footprint.minX), Math.abs(footprint.maxX)), Math.max(Math.abs(footprint.minZ), Math.abs(footprint.maxZ)));
    const add = (x: number, y: number, z: number) => {
      const bin = Math.min(bins - 1, Math.floor((Math.hypot(x, z) / reach) * bins));
      top[bin] = Math.max(top[bin], y);
      bottom[bin] = Math.min(bottom[bin], y);
    };
    for (const part of parts) {
      const lift = lifted(part.layer);
      for (const x of [part.min[0], part.max[0]]) for (const z of [part.min[2], part.max[2]]) add(x, part.max[1] + lift, z);
    }
    for (const x of [footprint.minX, footprint.maxX]) for (const z of [footprint.minZ, footprint.maxZ]) {
      add(x, size.y, z);
      add(x, plinthTop - plinthDepth, z);
    }
    const out: Silhouette = [];
    for (let bin = bins - 1; bin >= 0; bin -= 1) {
      if (Number.isFinite(top[bin])) out.push({ r: ((bin + 1) / bins) * reach, y: top[bin] }, { r: ((bin + 1) / bins) * reach, y: bottom[bin] });
    }
    return out;
  };

  const writeBuild = () => {
    // The plan depends on the order and the share of a stage each part takes; worked out again only when they change.
    const key = `${order}|${buildState.window}`;
    if (key !== planKey) {
      plan = assemblyPlan(infos, order, buildState.window);
      planKey = key;
    }
    const ease = bezierEase(buildState.ease);
    for (let i = 0; i < parts.length; i += 1) partData[i] = ease(partProgress(buildState.build, plan.start[i], plan.span[i]));
    partTexture.needsUpdate = true;
    shadowChanged = true;
  };

  // «Металлоконструкции · балка 12»: what the part is and its number among the parts of its layer.
  const numberInLayer = parts.map((part, index) => parts.slice(0, index).filter((other) => other.layer === part.layer).length + 1);
  const partLabel = (index: number) => `${layers[parts[index].layer].label} · ${ROLE_NAMES[roles[index]]} ${numberInLayer[index]}`;

  // The part under the pointer, box first: the ray is tested against the triangles only of the parts whose box it
  // crosses. Three's raycast went through every triangle of every layer (36 000) on each move of the pointer.
  const entryOf = new Map(meshes.map((entry) => [entry.layer, entry]));
  const partBox = new THREE.Box3();
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const crossing = new THREE.Vector3();
  const pick = (raycaster: THREE.Raycaster): SceneHit | null => {
    const { ray } = raycaster;
    let nearest = Infinity;
    let found = -1;
    parts.forEach((part, index) => {
      const entry = entryOf.get(part.layer);
      if (!entry?.mesh.visible) return;
      const lift = entry.lift;
      partBox.min.set(part.min[0], part.min[1] + lift, part.min[2]);
      partBox.max.set(part.max[0], part.max[1] + lift, part.max[2]);
      // The boxes are kept to the millimetre.
      partBox.expandByScalar(0.01);
      if (!ray.intersectBox(partBox, crossing) || ray.origin.distanceTo(crossing) >= nearest) return;
      for (let k = part.indexStart; k < part.indexStart + part.indexCount; k += 3) {
        for (let j = 0; j < 3; j += 1) {
          const at = (part.vertexStart + model.indices[k + j]) * 3;
          corners[j].set(positions[at], positions[at + 1] + lift, positions[at + 2]);
        }
        if (!ray.intersectTriangle(corners[0], corners[1], corners[2], false, crossing)) continue;
        const distance = ray.origin.distanceTo(crossing);
        if (distance < nearest) {
          nearest = distance;
          found = index;
        }
      }
    });
    const part = parts[found];
    if (!part) return null;
    const label = partLabel(found);
    return { id: `part-${found}`, label, place: placeOf(`part-${found}`, label, part.min, part.max, lifted(part.layer)) };
  };

  const scene: CadScene = {
    model,
    group,
    radius,
    get silhouette() {
      return silhouette();
    },
    places,
    groundAt,
    setBuild: (build, window, ease, rise) => {
      buildState = { build, window, ease };
      shared.uRise.value = rise * radius;
      writeBuild();
    },
    setOrder: (mode) => {
      order = mode;
      writeBuild();
    },
    pick,
    highlight: (id) => {
      const match = id ? /^part-(\d+)$/.exec(id) : null;
      shared.uHighlight.value = match ? Number(match[1]) : -1;
    },
    pins: {
      group: pinGroup,
      update: (opacity, active) => {
        pinGroup.visible = opacity > 0.02;
        ballMaterial.opacity = opacity;
        lineMaterial.opacity = opacity * 0.75;
        const ball = pinStyle.size * radius;
        for (const { id, sprite } of balls) sprite.scale.setScalar(ball * (id === active ? 1.6 : 1));
      },
      ballOf: (id) => balls.find((ball) => ball.id === id)?.sprite.position ?? null,
      get ids() {
        return balls.map((ball) => ball.id);
      },
      setStyle: (sizeShare, liftShare) => {
        pinStyle = { size: sizeShare, lift: liftShare };
        drawPins();
      },
    },
    focusShadows,
    takeShadowChange: () => {
      const changed = shadowChanged;
      shadowChanged = false;
      return changed && sun.castShadow;
    },
    setTheme: (next) => {
      theme = next;
      applyTheme();
    },
    setLook: (name, look) => {
      looks[name] = look;
      const layer = layers.findIndex((item) => item.name === name);
      const entry = meshes.find((item) => item.layer === layer);
      if (entry) entry.mesh.visible = look.visible;
      if (layer === terrainLayer && terrainMesh) terrainMesh.visible = look.visible;
      refreshPlaces();
      drawPins();
      applyTheme();
      shadowChanged = true;
    },
    setShadows: (on) => {
      sun.castShadow = on;
      shadowChanged = true;
    },
    castsShadows: () => sun.castShadow,
    setContours: (step) => {
      terrainUniforms.uContourStep.value = step;
    },
    setExplode: (amount) => {
      // Ground stays; every other layer floats up a little more than the one under it.
      meshes.forEach((item, rank) => {
        item.lift = amount * radius * 0.2 * (rank + 1);
        item.mesh.position.y = item.lift;
      });
      refreshPlaces();
      drawPins();
      shadowChanged = true;
    },
    dispose: () => {
      for (const { sprite } of balls) pinGroup.remove(sprite);
      disposables.forEach((item) => item.dispose());
    },
  };
  scene.setExplode(options.explode);
  return scene;
}
