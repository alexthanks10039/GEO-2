import { AREA_KIND, BUILDING_KIND, LINE_KIND, TONE } from "@/lib/almaty-model/format";

/**
 * Colours of the Almaty maquette in both themes of the site.
 * Light — a paper model under daylight; dark — the city at night: lit windows, glowing avenues, floodlit monuments.
 * Cultural buildings are sand with acid domes in both, so they stand out from the neutral city.
 */

export type CityTheme = "light" | "dark";

/** Surfaces of cultural buildings and dedicated models; the first six are the `TONE` values of the model file. */
export const SURFACES = ["stone", "glass", "accent", "copper", "dark", "light", "green", "ice", "steel", "rock"] as const;
export type Surface = (typeof SURFACES)[number];
export const surfaceOfTone = (tone: number): Surface => SURFACES[tone] ?? SURFACES[TONE.plain];

export type Palette = {
  /** Ground tint by height above sea level, m. */
  ramp: Array<[number, string]>;
  contour: string;
  contourBold: string;
  /** Soft shade on the ground around buildings. */
  contact: { color: string; opacity: number };
  areas: Record<number, string>;
  lines: Record<number, string>;
  /** Edge of the avenues. */
  casing: string;
  buildings: Record<number, string>;
  /** Multiplies the roofs of private houses. */
  houseRoof: [number, number, number];
  surfaces: Record<Surface, string>;
  trees: { broadleaf: string; conifer: string };
  skirt: string;
  plinth: string;
  rim: string;
  sky: { top: string; bottom: string; intensity: number };
  sun: { color: string; intensity: number };
  /** Night: how much of its own colour a monument and the ground (avenues) emit, and the light in the windows. */
  floodlight: number;
  groundGlow: number;
  windows: number;
};

export const PALETTES: Record<CityTheme, Palette> = {
  light: {
    ramp: [[600, "#e8ebdf"], [900, "#e0e5d2"], [1200, "#cfd8b9"], [1600, "#a9bd92"], [2200, "#a2b08f"], [2550, "#c6cabb"], [2850, "#f4f6f2"], [3300, "#ffffff"]],
    contour: "rgba(52,66,44,.17)",
    contourBold: "rgba(52,66,44,.34)",
    contact: { color: "#3a4430", opacity: 0.26 },
    areas: {
      [AREA_KIND.park]: "#c3dca6",
      [AREA_KIND.forest]: "#a6c68c",
      [AREA_KIND.scrub]: "#c6d4a9",
      [AREA_KIND.water]: "#94c0db",
      [AREA_KIND.plaza]: "#f3f0e4",
      [AREA_KIND.pitch]: "#aed68b",
      [AREA_KIND.cemetery]: "#c8d3b7",
      [AREA_KIND.glacier]: "#f7fbff",
    },
    lines: {
      [LINE_KIND.major]: "#ffffff",
      [LINE_KIND.primary]: "#ffffff",
      [LINE_KIND.secondary]: "#fdfdf9",
      [LINE_KIND.tertiary]: "#f9faf4",
      [LINE_KIND.street]: "#f3f5ec",
      [LINE_KIND.river]: "#86b3d1",
      [LINE_KIND.stream]: "#9cc1da",
      [LINE_KIND.rail]: "#858d7f",
      [LINE_KIND.tram]: "#a4aa9e",
    },
    casing: "rgba(70,82,58,.2)",
    buildings: {
      [BUILDING_KIND.generic]: "#f8f8f3",
      [BUILDING_KIND.residential]: "#f3f3ec",
      [BUILDING_KIND.house]: "#efece2",
      [BUILDING_KIND.commercial]: "#fbfbf8",
      [BUILDING_KIND.industrial]: "#dfe2d8",
      [BUILDING_KIND.civic]: "#f1f0e6",
      [BUILDING_KIND.cultural]: "#e8cb94",
      [BUILDING_KIND.landmark]: "#e8cb94",
      [BUILDING_KIND.glass]: "#b4d0dc",
    },
    houseRoof: [0.93, 0.83, 0.74],
    surfaces: {
      stone: "#ebcf9b",
      glass: "#86b6ca",
      accent: "#a8da1c",
      copper: "#79ab88",
      dark: "#6a705f",
      light: "#fffdf5",
      green: "#93c765",
      ice: "#d6edf8",
      steel: "#9aa398",
      rock: "#dcded3",
    },
    trees: { broadleaf: "#8dbb62", conifer: "#6f9a5c" },
    skirt: "#d8dccd",
    plinth: "#20261f",
    rim: "#b9e62e",
    sky: { top: "#ffffff", bottom: "#b4bca6", intensity: 1.72 },
    sun: { color: "#fff6e4", intensity: 2.05 },
    floodlight: 0,
    groundGlow: 0,
    windows: 0,
  },
  dark: {
    ramp: [[600, "#10160f"], [900, "#131a12"], [1200, "#19241a"], [1600, "#1d2f21"], [2200, "#2b3a30"], [2550, "#5f6d64"], [2850, "#b9c5bd"], [3300, "#e6ece8"]],
    contour: "rgba(217,255,82,.1)",
    contourBold: "rgba(217,255,82,.24)",
    contact: { color: "#000000", opacity: 0.38 },
    areas: {
      [AREA_KIND.park]: "#1b3720",
      [AREA_KIND.forest]: "#152e1d",
      [AREA_KIND.scrub]: "#1f2f1d",
      [AREA_KIND.water]: "#1d4157",
      [AREA_KIND.plaza]: "#39432f",
      [AREA_KIND.pitch]: "#24502c",
      [AREA_KIND.cemetery]: "#203021",
      [AREA_KIND.glacier]: "#d6dee0",
    },
    lines: {
      [LINE_KIND.major]: "#b7c070",
      [LINE_KIND.primary]: "#a0ab63",
      [LINE_KIND.secondary]: "#7f8b52",
      [LINE_KIND.tertiary]: "#5c6843",
      [LINE_KIND.street]: "#343f2d",
      [LINE_KIND.river]: "#2d617f",
      [LINE_KIND.stream]: "#275068",
      [LINE_KIND.rail]: "#6b7566",
      [LINE_KIND.tram]: "#525b4e",
    },
    casing: "rgba(0,0,0,.35)",
    buildings: {
      [BUILDING_KIND.generic]: "#56634f",
      [BUILDING_KIND.residential]: "#5b6855",
      [BUILDING_KIND.house]: "#4b5745",
      [BUILDING_KIND.commercial]: "#63705a",
      [BUILDING_KIND.industrial]: "#444f40",
      [BUILDING_KIND.civic]: "#5f6b57",
      [BUILDING_KIND.cultural]: "#c9b27e",
      [BUILDING_KIND.landmark]: "#c9b27e",
      [BUILDING_KIND.glass]: "#5d8aa0",
    },
    houseRoof: [0.86, 0.8, 0.74],
    surfaces: {
      stone: "#d9bf87",
      glass: "#5f97b0",
      accent: "#d9ff52",
      copper: "#6fae86",
      dark: "#59604f",
      light: "#efe9d6",
      green: "#357a41",
      ice: "#cfe8f5",
      steel: "#a3ad9f",
      rock: "#6f796a",
    },
    trees: { broadleaf: "#2f5a33", conifer: "#234a30" },
    skirt: "#5a6852",
    plinth: "#161c14",
    rim: "#d9ff52",
    sky: { top: "#cfe0ee", bottom: "#2a3524", intensity: 1.35 },
    sun: { color: "#e6efff", intensity: 1.7 },
    floodlight: 0.45,
    groundGlow: 0.42,
    windows: 1.1,
  },
};
