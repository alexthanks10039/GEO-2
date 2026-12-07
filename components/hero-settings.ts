/**
 * What the Hero can be set to (Puck, 2026-12-06), shared by the client Hero and the server-side Puck config. Kept out of
 * hero.tsx: that module is "use client", and a plain value imported from it on the server is a client reference, not
 * the value — `HERO_META_DEFAULT.map is not a function` took the home page down.
 */
export type HeroMetaItem = { title: string; text: string };
export type HeroVisual = "terrain" | "none";

export const HERO_META_DEFAULT: HeroMetaItem[] = [
  { title: "GNSS · RTK", text: "Координаты и высотная привязка" },
  { title: "LiDAR · 3D", text: "Объекты, рельеф и point cloud" },
  { title: "DWG · E57", text: "Данные в рабочем формате" },
];
