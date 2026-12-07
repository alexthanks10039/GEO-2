import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Debug list 37: the site's fonts live in the project — no font service, the same letters on every system.
const root = process.cwd();
const fontsCss = readFileSync(path.join(root, "app", "fonts.css"), "utf8");

describe("site fonts", () => {
  it("every @font-face points to a woff2 file of public/fonts, none to a font service", () => {
    const sources = [...fontsCss.matchAll(/url\("([^"]+)"\)/g)].map((match) => match[1]);
    expect(sources.length).toBe(8);
    for (const source of sources) {
      expect(source, source).toMatch(/^\/fonts\/[a-z-]+\.woff2$/);
      const file = path.join(root, "public", source);
      expect(existsSync(file), source).toBe(true);
      expect(readFileSync(file).subarray(0, 4).toString("latin1"), source).toBe("wOF2");
    }
    const css = ["app", "components"].flatMap((dir) => readdirSync(path.join(root, dir), { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".css")).map((name) => readFileSync(path.join(root, dir, name), "utf8")));
    for (const text of [fontsCss, ...css]) expect(text).not.toMatch(/fonts\.(googleapis|gstatic)\.com|@import url/);
  });

  it("covers Latin with «₸» and Cyrillic with the Kazakh letters, for Inter and JetBrains Mono, with the licence", () => {
    for (const family of ["Inter", "JetBrains Mono"]) {
      const faces = fontsCss.split("\n").filter((line) => line.includes(`font-family:"${family}"`));
      expect(faces).toHaveLength(4);
      const ranges = faces.flatMap((line) => [...line.matchAll(/U\+([0-9A-F]+)(?:-([0-9A-F]+))?/gi)].map((match) => [parseInt(match[1], 16), parseInt(match[2] ?? match[1], 16)]));
      const covered = (text: string) => [...text].every((letter) => ranges.some(([from, to]) => (letter.codePointAt(0) ?? 0) >= from && (letter.codePointAt(0) ?? 0) <= to));
      expect(covered("₸ Малая геодезия Abc"), family).toBe(true);
      expect(covered("ӘҒҚҢӨҰҮҺІәғқңөұүһі"), family).toBe(true); // Kazakh
    }
    expect(existsSync(path.join(root, "public", "fonts", "OFL-inter.txt"))).toBe(true);
    expect(existsSync(path.join(root, "public", "fonts", "OFL-jetbrainsmono.txt"))).toBe(true);
  });

  it("the layout loads the fonts before the rest of the CSS; monospace labels name JetBrains Mono first", () => {
    const layout = readFileSync(path.join(root, "app", "layout.tsx"), "utf8");
    expect(layout.indexOf('import"./fonts.css"')).toBeGreaterThan(-1);
    expect(layout.indexOf('import"./fonts.css"')).toBeLessThan(layout.indexOf('import"./globals.css"'));
    const globals = readFileSync(path.join(root, "app", "globals.css"), "utf8");
    expect(globals.match(/\bui-monospace\b/g)?.length).toBe(globals.match(/"JetBrains Mono",ui-monospace/g)?.length);
  });
});
