import * as THREE from "three";
import type { CityTheme } from "./palettes";

/**
 * Pins over the places the camera can fly to: a thin line from the roof to a ball. Shown over the whole city, where a
 * building is a few pixels; they fade out on the way to a landmark.
 */

/** A place and the highest point of its landmark, scene units. */
export type PinPlace = { id: string; summit: THREE.Vector3 };

const COLOURS: Record<CityTheme, { fill: string; edge: string; line: string }> = {
  light: { fill: "#c9f53a", edge: "#1a2117", line: "#1a2117" },
  dark: { fill: "#d9ff52", edge: "#0b0f0a", line: "#d9ff52" },
};

/** Height of the ball above the landmark and its size, scene units (km). */
const LIFT = 0.42;
const BALL = 0.19;

export type Pins = {
  group: THREE.Group;
  setTheme: (theme: CityTheme) => void;
  /** Visibility (0–1) and the pin under the pointer or the focused button. */
  update: (opacity: number, active: string | null) => void;
  /** The ball of a pin in scene units, for the label and for picking. */
  ballOf: (id: string) => THREE.Vector3 | null;
  ids: string[];
  dispose: () => void;
};

export function createPins(places: PinPlace[], theme: CityTheme): Pins {
  const group = new THREE.Group();
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const ballMaterial = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false });
  const lineMaterial = new THREE.LineBasicMaterial({ transparent: true, depthWrite: false });
  const lineGeometry = new THREE.BufferGeometry();
  lineGeometry.setAttribute("position", new THREE.Float32BufferAttribute(places.flatMap(({ summit: { x, y, z } }) => [x, y, z, x, y + LIFT, z]), 3));
  const lines = new THREE.LineSegments(lineGeometry, lineMaterial);
  group.add(lines);
  const balls = places.map(({ id, summit }) => {
    const sprite = new THREE.Sprite(ballMaterial);
    sprite.position.copy(summit).setY(summit.y + LIFT);
    sprite.renderOrder = 2;
    group.add(sprite);
    return { id, sprite };
  });

  const setTheme = (next: CityTheme) => {
    const { fill, edge, line } = COLOURS[next];
    const context = canvas.getContext("2d");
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
    texture.needsUpdate = true;
    lineMaterial.color.set(line);
  };
  setTheme(theme);

  return {
    group,
    setTheme,
    update: (opacity, active) => {
      group.visible = opacity > 0.02;
      ballMaterial.opacity = opacity;
      lineMaterial.opacity = opacity * 0.75;
      for (const { id, sprite } of balls) sprite.scale.setScalar(BALL * (id === active ? 1.6 : 1));
    },
    ballOf: (id) => balls.find((ball) => ball.id === id)?.sprite.position ?? null,
    ids: places.map((place) => place.id),
    dispose: () => {
      texture.dispose();
      ballMaterial.dispose();
      lineMaterial.dispose();
      lineGeometry.dispose();
    },
  };
}
