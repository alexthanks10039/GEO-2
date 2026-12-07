import { describe, expect, it } from "vitest";
import { evaluateExpression, evaluateFormulas, validateFormulaDefinitions } from "@/lib/formula-engine";

const ev = (expression: string, variables: Record<string, number> = {}) => evaluateExpression(expression, variables);

describe("formula engine: arithmetic", () => {
  it("respects precedence and parentheses", () => {
    expect(ev("2 + 3 * 4")).toBe(14);
    expect(ev("(2 + 3) * 4")).toBe(20);
    expect(ev("10 / 4")).toBe(2.5);
    expect(ev("10 - 4 - 3")).toBe(3);
  });

  it("treats ^ as right-associative power", () => {
    expect(ev("2 ^ 3 ^ 2")).toBe(512);
    expect(ev("2 ^ 10")).toBe(1024);
  });

  // Regression: unary minus used to work only after "^" (e.g. "-x" threw).
  it("supports unary minus in every position", () => {
    expect(ev("-5")).toBe(-5);
    expect(ev("-x", { x: 3 })).toBe(-3);
    expect(ev("2 * -3")).toBe(-6);
    expect(ev("2 - -3")).toBe(5);
    expect(ev("max(-1, -7)")).toBe(-1);
    expect(ev("(-a) + 1", { a: 4 })).toBe(-3);
    expect(ev("-2 ^ 2")).toBe(-4);
    expect(ev("2 ^ -1")).toBe(0.5);
    expect(ev("+4")).toBe(4);
  });

  it("parses decimals and exponents", () => {
    expect(ev("1.5 * 2")).toBe(3);
    expect(ev(".5 + .25")).toBe(0.75);
    expect(ev("1e3 + 1")).toBe(1001);
  });
});

describe("formula engine: functions", () => {
  it("implements the whitelisted functions", () => {
    expect(ev("min(3, 1, 2)")).toBe(1);
    expect(ev("max(3, 1, 2)")).toBe(3);
    expect(ev("abs(-2)")).toBe(2);
    expect(ev("ceil(1.2)")).toBe(2);
    expect(ev("floor(1.8)")).toBe(1);
    expect(ev("round(2.5)")).toBe(3);
    expect(ev("pow(3, 2)")).toBe(9);
    expect(ev("clamp(15, 0, 10)")).toBe(10);
    expect(ev("clamp(-5, 0, 10)")).toBe(0);
    expect(ev("roundTo(123456, 5000)")).toBe(125000);
  });

  it("rejects unknown functions and wrong arity", () => {
    expect(() => ev("eval(1)")).toThrow(/Неизвестная функция/);
    expect(() => ev("pow(2)")).toThrow(/pow/);
    expect(() => ev("roundTo(1, 0)")).toThrow(/Шаг округления/);
  });
});

describe("formula engine: safety", () => {
  it("rejects characters outside the grammar (no code execution)", () => {
    expect(() => ev("process.exit(1)")).toThrow();
    expect(() => ev("a; b")).toThrow(/Недопустимый символ/);
    expect(() => ev("`x`")).toThrow(/Недопустимый символ/);
  });

  it("rejects division by zero and unknown variables", () => {
    expect(() => ev("1 / 0")).toThrow(/Деление на ноль/);
    expect(() => ev("missing + 1")).toThrow(/не найдена/);
  });

  it("does not resolve prototype properties as variables", () => {
    expect(() => ev("constructor")).toThrow(/не найдена/);
    expect(() => ev("toString")).toThrow(/не найдена/);
  });

  it("limits formula length", () => {
    expect(() => ev("1+".repeat(400) + "1")).toThrow(/слишком длинная/);
  });
});

describe("formula engine: definitions", () => {
  it("evaluates dependent formulas regardless of order", () => {
    const result = evaluateFormulas(
      [
        { key: "total", expression: "subtotal * 2" },
        { key: "subtotal", expression: "base + 1" },
      ],
      { base: 4 },
    );
    expect(result.values).toEqual({ total: 10, subtotal: 5 });
  });

  it("detects cycles", () => {
    expect(() => evaluateFormulas([
      { key: "a", expression: "b + 1" },
      { key: "b", expression: "a + 1" },
    ], {})).toThrow(/цикл/);
  });

  it("reports duplicate and invalid keys through validation", () => {
    const errors = validateFormulaDefinitions([
      { key: "price", expression: "1" },
      { key: "price", expression: "2" },
      { key: "1bad", expression: "3" },
    ], {});
    expect(errors.join(" ")).toMatch(/Дублирующийся ключ|Некорректный ключ/);
    expect(errors.some((error) => error.includes("1bad"))).toBe(true);
  });

  it("skips disabled formulas", () => {
    const result = evaluateFormulas([
      { key: "a", expression: "1", enabled: true },
      { key: "b", expression: "unknownVar", enabled: false },
    ], {});
    expect(result.values).toEqual({ a: 1 });
  });
});
