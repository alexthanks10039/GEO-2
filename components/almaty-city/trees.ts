import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { TREE_KIND, dequantize, type CityModel } from "@/lib/almaty-model/format";
import type { Palette } from "./palettes";

/** Trees of the maquette as two sets of instances; their places come with the model (scripts/almaty-planting.ts). */

/** The smallest tree and the spread of sizes. The slopes are seen from afar: fewer trees there, but bigger. */
const SIZE: Record<number, [number, number]> = {
  [TREE_KIND.street]: [0.6, 0.25],
  [TREE_KIND.park]: [0.72, 0.4],
  [TREE_KIND.slope]: [1.15, 0.6],
  [TREE_KIND.conifer]: [1.15, 0.6],
};

/** Repeatable noise, 0–1: the same trees on every visit. */
const noise = (index: number, salt: number) => {
  const value = Math.imul((index + 1) ^ (salt * 0x9e3779b1), 0x85ebca6b);
  return ((Math.imul(value ^ (value >>> 13), 0xc2b2ae35) ^ (value >>> 16)) >>> 0) / 4294967296;
};

/** A low-poly tree one unit high: a trunk and a crown (broadleaf) or a tall cone (conifer), darker underneath. */
function treeGeometry(conifer: boolean): THREE.BufferGeometry {
  const crown = conifer ? new THREE.ConeGeometry(0.27, 0.92, 6, 1, true).toNonIndexed() : new THREE.IcosahedronGeometry(0.4, 0);
  crown.translate(0, conifer ? 0.54 : 0.6, 0);
  const trunk = new THREE.CylinderGeometry(0.035, 0.05, 0.3, 3, 1, true).toNonIndexed();
  trunk.translate(0, 0.14, 0);
  const paint = (geometry: THREE.BufferGeometry, colourAt: (y: number) => [number, number, number]) => {
    const position = geometry.getAttribute("position");
    const colours = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i += 1) colours.set(colourAt(position.getY(i)), i * 3);
    geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
    geometry.deleteAttribute("uv");
    return geometry;
  };
  const parts = [
    paint(crown, (y) => {
      const shade = 0.62 + 0.42 * Math.min(1, Math.max(0, conifer ? y : (y - 0.2) / 0.8));
      return [shade, shade, shade];
    }),
    // Green times this is bark.
    paint(trunk, () => [0.95, 0.5, 0.6]),
  ];
  const merged = mergeGeometries(parts, false);
  parts.forEach((part) => part.dispose());
  return merged;
}

export type Trees = { meshes: THREE.InstancedMesh[]; paint: (palette: Palette) => void; dispose: () => void };

/** Every `every`-th tree of the model; in steps (slices.ts). */
export function* createTrees({ trees, meta }: CityModel, groundAt: (x: number, z: number) => number, every: number): Generator<void, Trees> {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const sets: Array<{ mesh: THREE.InstancedMesh; geometry: THREE.BufferGeometry; conifer: boolean; tones: number[] }> = [];
  for (const conifer of [false, true]) {
    const list: number[] = [];
    for (let i = 0; i < trees.kind.length; i += every) if ((trees.kind[i] === TREE_KIND.conifer) === conifer) list.push(i);
    const geometry = treeGeometry(conifer);
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, list.length));
    mesh.count = list.length;
    list.forEach((tree, index) => {
      const [smallest, spread] = SIZE[trees.kind[tree]];
      const height = (conifer ? 27 : 20) * (smallest + noise(tree, 1) * spread);
      const width = height * (conifer ? 0.9 : 0.86 + noise(tree, 2) * 0.24);
      const x = dequantize(trees.coords[tree * 2], meta.extent);
      const z = dequantize(trees.coords[tree * 2 + 1], meta.extent);
      position.set(x, groundAt(x, z) - 0.6, z);
      rotation.setFromAxisAngle(up, noise(tree, 3) * Math.PI * 2);
      mesh.setMatrixAt(index, matrix.compose(position, rotation, scale.set(width, height, width)));
    });
    sets.push({ mesh, geometry, conifer, tones: list.map((tree) => 0.84 + noise(tree, 4) * 0.3) });
    yield;
  }
  const paint = (palette: Palette) => {
    const colour = new THREE.Color();
    for (const { mesh, conifer, tones } of sets) {
      const base = new THREE.Color(conifer ? palette.trees.conifer : palette.trees.broadleaf);
      tones.forEach((tone, index) => mesh.setColorAt(index, colour.copy(base).multiplyScalar(tone)));
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  };
  return {
    meshes: sets.map(({ mesh }) => mesh),
    paint,
    dispose: () => {
      material.dispose();
      for (const { mesh, geometry } of sets) {
        geometry.dispose();
        mesh.dispose();
      }
    },
  };
}
