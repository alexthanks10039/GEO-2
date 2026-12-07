import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { LINE_KIND, shapePoints, type CityModel } from "@/lib/almaty-model/format";
import type { Palette } from "./palettes";
import { beam, box } from "./shapes";
import { surfacePaint, type SurfaceMesh } from "./surface-mesh";

/**
 * The cable cars: Kok-Tobe, Medeu — Shymbulak and the chairlift of the ski jumps. Pylons and ropes go into the shared
 * mesh of the monuments; the cabins are instances, so they can move.
 */

type Ground = (x: number, z: number) => number;

const CABIN_EVERY = 150;
const CABIN_SPEED = 9; // m/s
/** Between the up and the down rope, m. */
const ROPE_GAP = 6;
/** A line is cut this far from the edge of the maquette, m. */
const EDGE = 60;

/** A rope loop: up on one side, down on the other; cabins travel along it. */
type Loop = { points: THREE.Vector3[]; length: number; at: number[]; cabinScale: number };

function buildCableway(supports: Array<[number, number]>, ground: Ground, mesh: SurfaceMesh): Loop {
  const total = supports.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - supports[i - 1][0], p[1] - supports[i - 1][1]) : 0), 0);
  // The compressed ring squeezes the pylons together, and a chairlift is lower than a cable car.
  const isChairlift = total < 400;
  const pylon = isChairlift ? 15 : 36;
  const gap = isChairlift ? ROPE_GAP * 0.7 : ROPE_GAP;
  const spans = Math.max(1, Math.min(supports.length - 1, Math.round(total / (isChairlift ? 70 : 200))));
  const kept = Array.from({ length: spans + 1 }, (_, k) => supports[Math.round((k / spans) * (supports.length - 1))]);
  const steel = surfacePaint("steel");
  const up: THREE.Vector3[] = [];
  const down: THREE.Vector3[] = [];
  kept.forEach(([x, z], i) => {
    const before = kept[Math.max(0, i - 1)];
    const after = kept[Math.min(kept.length - 1, i + 1)];
    const length = Math.hypot(after[0] - before[0], after[1] - before[1]) || 1;
    const dx = (after[0] - before[0]) / length;
    const dz = (after[1] - before[1]) / length;
    const isStation = i === 0 || i === kept.length - 1;
    const height = isStation ? pylon * 0.36 : pylon;
    const foot = ground(x, z);
    const turn = -Math.atan2(dz, dx);
    const add = (geometry: THREE.BufferGeometry, paint: number) => mesh.add(geometry, paint, () => foot);
    if (isStation) {
      const size = isChairlift ? 0.45 : 1;
      add(box(30 * size, height + 2, 17 * size, x, foot - 4, z, turn), surfacePaint("glass"));
      add(box(35 * size, 2.4 * size, 21 * size, x, foot + height + 2, z, turn), surfacePaint("accent"));
    } else {
      for (const side of [-1, 1]) {
        add(beam(new THREE.Vector3(x - dz * side * gap * 0.9, foot - 3, z + dx * side * gap * 0.9), new THREE.Vector3(x - dz * side * 0.7, foot + height, z + dx * side * 0.7), isChairlift ? 0.5 : 1, 5), steel);
      }
      add(box(1.6, 1.6, gap * 2.5, x, foot + height - 0.4, z, turn), steel);
    }
    up.push(new THREE.Vector3(x - dz * gap, foot + height, z + dx * gap));
    down.push(new THREE.Vector3(x + dz * gap, foot + height, z - dx * gap));
  });

  /** A rope between two supports: a little sag, never into the ground. */
  const hang = (from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3[] => {
    const span = from.distanceTo(to);
    const steps = Math.max(2, Math.round(span / 45));
    return Array.from({ length: steps }, (_, k) => {
      const t = k / steps;
      const point = from.clone().lerp(to, t);
      if (k) point.y = Math.max(point.y - span * 0.028 * 4 * t * (1 - t), ground(point.x, point.z) + (isChairlift ? 7 : 16));
      return point;
    });
  };
  const rope = (line: THREE.Vector3[]) => [...line.slice(0, -1).flatMap((point, i) => hang(point, line[i + 1])), line[line.length - 1].clone()];
  const ropes = [rope(up), rope(down.reverse())];
  for (const line of ropes) {
    for (let i = 0; i + 1 < line.length; i += 1) mesh.add(beam(line[i], line[i + 1], isChairlift ? 0.35 : 0.6, 3), surfacePaint("dark"), () => line[i].y - 40);
  }
  const points = [...ropes[0], ...ropes[1], ropes[0][0]];
  const at = [0];
  for (let i = 1; i < points.length; i += 1) at.push(at[i - 1] + points[i].distanceTo(points[i - 1]));
  return { points, at, length: at[at.length - 1], cabinScale: isChairlift ? 0.42 : 0.85 };
}

export type Cableways = {
  cabins: THREE.InstancedMesh;
  /** Cabins at a moment, s: they go round their ropes. */
  move: (seconds: number) => void;
  paint: (palette: Palette) => void;
  dispose: () => void;
};

export function createCableways(model: CityModel, ground: Ground, mesh: SurfaceMesh): Cableways {
  const loops: Loop[] = [];
  for (let line = 0; line < model.lines.kind.length; line += 1) {
    if (model.lines.kind[line] !== LINE_KIND.aerialway) continue;
    const supports = shapePoints(model.lines, line, model.meta.extent).filter(([x, z]) => Math.hypot(x, z) < model.meta.modelRadius - EDGE);
    if (supports.length > 1) loops.push(buildCableway(supports, ground, mesh));
  }

  const cabins = loops.flatMap((loop) => {
    const count = Math.max(2, Math.round(loop.length / (CABIN_EVERY * (loop.cabinScale < 0.5 ? 0.35 : 1))));
    return Array.from({ length: count }, (_, k) => ({ loop, offset: (k / count) * loop.length }));
  });
  // A cabin on its hanger, larger than life, the rope at y = 0.
  const parts = [box(9, 7.4, 7, 0, -11.6, 0), box(9.6, 0.9, 7.6, 0, -4.6, 0), box(0.7, 4.4, 0.7, 0, -4, 0)];
  const geometry = mergeGeometries(parts, false);
  parts.forEach((part) => part.dispose());
  const material = new THREE.MeshLambertMaterial();
  const instances = new THREE.InstancedMesh(geometry, material, Math.max(1, cabins.length));
  instances.count = cabins.length;
  instances.frustumCulled = false;

  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const vertical = new THREE.Vector3(0, 1, 0);
  const move = (seconds: number) => {
    cabins.forEach(({ loop, offset }, index) => {
      const s = (offset + seconds * CABIN_SPEED) % loop.length;
      let low = 0;
      let high = loop.at.length - 1;
      while (high - low > 1) {
        const middle = (low + high) >> 1;
        if (loop.at[middle] <= s) low = middle;
        else high = middle;
      }
      const a = loop.points[low];
      const b = loop.points[high];
      position.lerpVectors(a, b, (s - loop.at[low]) / Math.max(0.001, loop.at[high] - loop.at[low]));
      rotation.setFromAxisAngle(vertical, -Math.atan2(b.z - a.z, b.x - a.x));
      instances.setMatrixAt(index, matrix.compose(position, rotation, scale.setScalar(loop.cabinScale)));
    });
    instances.instanceMatrix.needsUpdate = true;
  };
  move(0);

  return {
    cabins: instances,
    move,
    paint: (palette) => {
      material.color.set(palette.surfaces.accent);
      material.emissive.set(palette.surfaces.accent);
      material.emissiveIntensity = palette.floodlight;
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
      instances.dispose();
    },
  };
}
