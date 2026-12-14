import { MODEL_REVISION } from "@/lib/almaty-model/revision";

/**
 * What the 404 page's city needs before its 3D code: the model's address and the places of the tour. No Three.js here,
 * so the page's markup (almaty-city-scene.tsx) stays light; the scene itself is in start.ts, loaded only on the 404.
 */

export const MODEL_URL = `/models/almaty-city.bin.gz?v=${MODEL_REVISION}`;
export const deg = (value: number) => (value * Math.PI) / 180;

/**
 * Places the camera can fly to, in the order of the buttons; a button shows only when the model has the landmark.
 * `from` — the compass side the camera arrives at (degrees: 0 — south, 90 — east, 180 — north, 270 — west);
 * `sway` — it keeps to this many degrees on both sides of it and does not go round (there are slopes behind).
 */
export type Stop = { id: string; label: string; elevation: number; distance: [number, number]; from: number; sway?: number };
export const STOPS: Stop[] = [
  { id: "independence", label: "Площадь Республики", elevation: deg(25), distance: [0.66, 2.6], from: 122 },
  { id: "cathedral", label: "Вознесенский собор", elevation: deg(25), distance: [0.42, 2.6], from: 220 },
  { id: "opera", label: "Театр оперы", elevation: deg(27), distance: [0.45, 2.6], from: 200 },
  { id: "hotel-kazakhstan", label: "«Казахстан»", elevation: deg(20), distance: [0.6, 2.6], from: 315 },
  { id: "central-museum", label: "Центральный музей", elevation: deg(28), distance: [0.45, 2.6], from: 250 },
  { id: "circus", label: "Цирк", elevation: deg(26), distance: [0.42, 2.6], from: 200 },
  { id: "tv-tower", label: "Кок-Тюбе", elevation: deg(17), distance: [1, 2.6], from: 225 },
  { id: "esentai-tower", label: "Esentai", elevation: deg(22), distance: [0.8, 2.6], from: 325 },
  { id: "sunkar", label: "Трамплины", elevation: deg(22), distance: [0.7, 0.95], from: 200 },
  { id: "medeu", label: "Медеу", elevation: deg(27), distance: [0.8, 1.15], from: 215, sway: 46 },
];
