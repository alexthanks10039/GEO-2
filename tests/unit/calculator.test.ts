import { describe, expect, it } from "vitest";
import { calculateEstimate, getFormulaDiagnostics } from "@/lib/calculator";
import { defaultCalculatorStudioConfig, normalizeCalculatorConfig } from "@/studio/config/calculator";

describe("calculator: default configuration", () => {
  it("has no formula diagnostics", () => {
    expect(getFormulaDiagnostics()).toEqual([]);
  });

  it("computes the minimal topographic survey", () => {
    // areaFactor = clamp(1000/10000, 1, 3.5) = 1; no conditions; DWG ×1; normal urgency ×1
    // price = roundTo(120000 × 1 × 1 × 1 × 1 × seasonFactor 1 + siteVisitFee 0, 5000) = 120000
    // baseDays = max(2, round(2 + 1×1 + 0)) = 3; days = max(2, 3 − 0) = 3
    const estimate = calculateEstimate({
      type: "Топографическая съёмка",
      area: 1000,
      complexity: [],
      output: "DWG",
      urgency: "Обычный срок",
    });
    expect(estimate.price).toBe(120000);
    expect(estimate.days).toBe(3);
  });

  it("applies area cap, conditions, format and urgency", () => {
    // areaFactor = clamp(50000/10000, 1, 3.5) = 3.5; complexity = 1 + 2×0.12 = 1.24
    // raw = 260000 × 3.5 × 1.24 × 1.08 (LAS/LAZ) × 1.18 (Срочно) = 1 438 032.96 → roundTo 5000 = 1 440 000
    // baseDays = max(2, round(2 + 3.5 + 2×0.5)) = round(6.5) = 7; Срочно: max(2, 7 − 1) = 6
    const estimate = calculateEstimate({
      type: "Лазерное сканирование",
      area: 50000,
      complexity: ["Лес", "ЛЭП"],
      output: "LAS/LAZ",
      urgency: "Срочно",
    });
    expect(estimate.price).toBe(1440000);
    expect(estimate.days).toBe(6);
  });

  it("very urgent work never drops below 1 day", () => {
    const estimate = calculateEstimate({ type: "Топографическая съёмка", area: 100, complexity: [], output: "PDF", urgency: "Очень срочно" });
    expect(estimate.days).toBeGreaterThanOrEqual(1);
    // ×1.35 urgency: 120000 × 1.35 = 162000 → roundTo 5000 = 160000
    expect(estimate.price).toBe(160000);
  });

  it("clamps area into the configured range", () => {
    const tiny = calculateEstimate({ type: "Топографическая съёмка", area: -50, complexity: [], output: "DWG" });
    const minimal = calculateEstimate({ type: "Топографическая съёмка", area: 100, complexity: [], output: "DWG" });
    expect(tiny.price).toBe(minimal.price);
    const huge = calculateEstimate({ type: "Топографическая съёмка", area: 9_999_999, complexity: [], output: "DWG" });
    const max = calculateEstimate({ type: "Топографическая съёмка", area: 500_000, complexity: [], output: "DWG" });
    expect(huge.price).toBe(max.price);
  });

  it("falls back to the first type for an unknown work type", () => {
    const unknown = calculateEstimate({ type: "Неизвестно", area: 1000, complexity: [], output: "DWG" });
    expect(unknown.price).toBe(120000);
  });

  it("price grows monotonically with area within the scaling range", () => {
    let previous = 0;
    for (const area of [10000, 15000, 20000, 30000, 35000]) {
      const { price } = calculateEstimate({ type: "Аэрофотосъёмка", area, complexity: [], output: "GeoTIFF" });
      expect(price).toBeGreaterThanOrEqual(previous);
      previous = price;
    }
  });
});

describe("calculator: Studio-edited configuration", () => {
  it("uses custom formulas and coefficients", () => {
    const config = normalizeCalculatorConfig({
      ...defaultCalculatorStudioConfig,
      pricing: {
        ...defaultCalculatorStudioConfig.pricing,
        coefficients: [
          { key: "siteVisitFee", label: "Выезд", value: 20000 },
          { key: "seasonFactor", label: "Сезон", value: 1 },
        ],
      },
    });
    const estimate = calculateEstimate({ type: "Топографическая съёмка", area: 1000, complexity: [], output: "DWG" }, config);
    expect(estimate.price).toBe(140000);
  });

  it("falls back to the legacy calculation when formulas are broken", () => {
    const config = normalizeCalculatorConfig({
      ...defaultCalculatorStudioConfig,
      formulas: {
        ...defaultCalculatorStudioConfig.formulas,
        definitions: defaultCalculatorStudioConfig.formulas.definitions.map((definition) =>
          definition.key === "rawPrice" ? { ...definition, expression: "undefinedVariable * 2" } : definition,
        ),
      },
    });
    expect(getFormulaDiagnostics(config).length).toBeGreaterThan(0);
    const estimate = calculateEstimate({ type: "Топографическая съёмка", area: 1000, complexity: [], output: "DWG" }, config);
    expect(estimate.price).toBe(120000);
    expect(estimate.days).toBe(3);
  });

  it("normalizes garbage input back to defaults", () => {
    expect(normalizeCalculatorConfig(null)).toEqual(defaultCalculatorStudioConfig);
    const config = normalizeCalculatorConfig({ types: "nope", pricing: { minArea: -5, roundingStep: 0 } });
    expect(config.types).toEqual(defaultCalculatorStudioConfig.types);
    expect(config.pricing.minArea).toBeGreaterThanOrEqual(1);
    expect(config.pricing.roundingStep).toBeGreaterThanOrEqual(1);
  });
});

// Debug list 31: «Срочно / Очень срочно» shorten the term by urgentDaysReduction / veryUrgentDaysReduction, never below
// 2 / 1 days; the formula path and the fallback path (used when a formula is broken) agree. The server recomputes leads
// with the same calculateEstimate (app/api/leads/route.ts).
describe("calculator: urgency shortens the term", () => {
  const base = defaultCalculatorStudioConfig;
  // A switched-off days formula sends the estimate down the fallback path (not normalised: that would pick another one).
  const fallback = {
    ...base,
    formulas: { ...base.formulas, definitions: base.formulas.definitions.map((item) => (item.key === "days" ? { ...item, enabled: false } : item)) },
  };
  const input = (urgency: string, area = 30000, complexity: string[] = []) => ({ type: base.types[0].name, area, complexity, output: base.outputs[0], urgency });

  it("formula and fallback give the same days for every urgency, area and condition count", () => {
    expect(getFormulaDiagnostics(fallback).length).toBeGreaterThan(0);
    for (const urgency of base.urgencies) {
      for (const area of [100, 10000, 30000, 200000]) {
        for (const complexity of [[], base.conditions.slice(0, 3)]) {
          const viaFormula = calculateEstimate(input(urgency, area, complexity)).days;
          const viaFallback = calculateEstimate(input(urgency, area, complexity), fallback).days;
          expect(viaFallback, `${urgency} ${area} ${complexity.length}`).toBe(viaFormula);
        }
      }
    }
  });

  it("subtracts the configured days and stops at the floor: 2 for «Срочно», 1 for «Очень срочно»", () => {
    const [normal, urgent, veryUrgent] = base.urgencies;
    const days = (urgency: string, config = base) => calculateEstimate(input(urgency, 200000, base.conditions.slice(0, 3)), config).days;
    expect(days(urgent)).toBe(Math.max(2, days(normal) - base.pricing.urgentDaysReduction));
    expect(days(veryUrgent)).toBe(Math.max(1, days(normal) - base.pricing.veryUrgentDaysReduction));
    const big = normalizeCalculatorConfig({ ...base, pricing: { ...base.pricing, urgentDaysReduction: 50, veryUrgentDaysReduction: 50 } });
    expect([days(urgent, big), days(veryUrgent, big)]).toEqual([2, 1]);
  });

  it("works by the urgency's place in the list, so renaming it in Studio keeps the reduction", () => {
    const renamed = normalizeCalculatorConfig({
      ...base,
      urgencies: ["Стандарт", "Быстро", "Экспресс"],
      pricing: { ...base.pricing, urgencyFactor: { Стандарт: 1, Быстро: 1.2, Экспресс: 1.35 } },
    });
    const renamedFallback = { ...renamed, formulas: fallback.formulas };
    const normalDays = calculateEstimate(input("Стандарт", 200000), renamed).days;
    for (const config of [renamed, renamedFallback]) {
      expect(calculateEstimate(input("Быстро", 200000), config).days).toBe(Math.max(2, normalDays - base.pricing.urgentDaysReduction));
      expect(calculateEstimate(input("Экспресс", 200000), config).days).toBe(Math.max(1, normalDays - base.pricing.veryUrgentDaysReduction));
    }
  });
});
