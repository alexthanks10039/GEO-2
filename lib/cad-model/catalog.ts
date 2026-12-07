import type { CadLayerKind } from "@/lib/cad-model/format";

/**
 * The CAD models of the 3D preview (/studio/cad-preview): where each comes from and how its layers read.
 * Shared by the build script (scripts/build-cad-model.ts), the model API and the preview page.
 *
 * The drawings do not state their units: they are inferred from the sizes (a 35-unit column with a 1.6-unit section
 * is a foot-based steel frame; a 47 × 49 site with 0.1–0.9 pipes is in metres). Confirm with the owner of the files.
 */

export type CadModelRule = {
  name: string;
  title: string;
  /** File name in .cache/cad-model/sources/ (DWG, DXF or a ZIP with one DXF). */
  source: string;
  /** Source units → metres. */
  scale: number;
  sourceUnits: string;
  /** CAD layer → label and kind; layers not listed are «other». */
  layers: Record<string, { label: string; kind: CadLayerKind }>;
};

export const CAD_MODELS: readonly CadModelRule[] = [
  {
    name: "plant-site",
    title: "Промплощадка с рельефом",
    source: "cad-model-with-terrain.dwg",
    scale: 1,
    sourceUnits: "метры (в файле не указаны, выведены из размеров)",
    layers: {
      TERRAIN_DECIMATE: { label: "Рельеф", kind: "terrain" },
      BUILDING: { label: "Здания", kind: "building" },
      STEEL: { label: "Металлоконструкции", kind: "steel" },
      DEFAULT: { label: "Оборудование", kind: "equipment" },
      PIPING: { label: "Трубопроводы", kind: "piping" },
    },
  },
  {
    name: "building-frame",
    title: "Стальной каркас здания",
    source: "building-structure.zip",
    scale: 0.3048,
    sourceUnits: "футы (в файле не указаны, выведены из размеров)",
    layers: {
      STEEL: { label: "Металлоконструкции", kind: "steel" },
      WALLS: { label: "Стены", kind: "walls" },
      // Circles with a thickness: cable conduits along the frame.
      CONDUIT: { label: "Кабельные трубы", kind: "piping" },
    },
  },
];

export const cadModelRule = (name: string) => CAD_MODELS.find((model) => model.name === name);
