import { describe, expect, it } from "vitest";
import { applyOnLeave, applyWhileTyping, shownColor } from "@/lib/studio-color";

// A stand-in for CSS.supports: names and rgb()/hsl() functions with closed brackets, gradients for background.
const supports = (property: string, value: string) =>
  /^(red|white|black|transparent|currentcolor)$/i.test(value) || /^(rgb|rgba|hsl|hsla)\([^()]*\)$/.test(value) || (property === "background" && /^linear-gradient\(.*\)$/.test(value));

describe("studio colour fields (debug list 24)", () => {
  it("typing #22c55e letter by letter applies nothing on the way — no black, no blue", () => {
    const steps = ["#", "#2", "#22", "#22c", "#22c5", "#22c55", "#22c55e"];
    expect(steps.map((value) => applyWhileTyping("background", value, supports))).toEqual([false, false, false, false, false, false, true]);
    for (const value of ["#0", "#00", "#000", "#0000", "#00000"]) expect(applyWhileTyping("background", value, supports), value).toBe(false);
  });

  it("names and closed functions apply at once; a short hex waits for the field to be left", () => {
    expect(applyWhileTyping("color", "red", supports)).toBe(true);
    expect(applyWhileTyping("color", "rgb(1, 2, 3", supports)).toBe(false);
    expect(applyWhileTyping("background", "linear-gradient(red, white)", supports)).toBe(true);
    expect(applyOnLeave("color", "#fff", supports)).toBe(true);
    expect(applyOnLeave("color", "#ff", supports)).toBe(false);
    expect(applyWhileTyping("color", "", supports)).toBe(true); // clearing goes back to the element's own colour
  });

  it("other style fields keep applying as they are typed", () => {
    expect(applyWhileTyping("padding", "1", supports)).toBe(true);
    expect(applyOnLeave("padding", "1px", supports)).toBe(false);
  });

  it("a transparent background reads «transparent», not a black one digit away from solid", () => {
    expect(shownColor("rgba(0, 0, 0, 0)")).toBe("transparent");
    expect(shownColor("rgb(0, 0, 0)")).toBe("rgb(0, 0, 0)");
    expect(shownColor(undefined)).toBeUndefined();
  });
});
