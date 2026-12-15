import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Loading speed (2026-12-15): the public site must not ship the Puck editor or load Three.js up front.
// Before: every Puck page carried the editor (~150 KB gzip) and Three.js (~140 KB), and the home page's 3D terrain
// was built while the first screen loaded (60 long tasks on a mid phone).
const source = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
const imports = (file: string) => [...source(file).matchAll(/^import\s+(type\s+)?[^;]*?from\s+"([^"]+)";/gms)].map((m) => ({ typeOnly: Boolean(m[1]), from: m[2] }));

describe("public bundle", () => {
  it("renders Puck pages on the server, without the editor package", () => {
    for (const file of ["app/page.tsx", "components/puck-site-page.tsx"]) {
      const runtime = imports(file).filter((item) => !item.typeOnly).map((item) => item.from);
      expect(runtime, file).toContain("@puckeditor/core/rsc");
      expect(runtime, file).not.toContain("@puckeditor/core");
    }
  });

  it("loads the editor's fields only in the editor", () => {
    for (const file of ["components/studio/puck/config.tsx", "components/studio/puck/free-elements.tsx"]) {
      expect(imports(file).map((item) => item.from), file).not.toContain("@/components/studio/puck/fields");
    }
    expect(source("components/studio/puck/fields-lazy.tsx")).toMatch(/dynamic\(/);
  });

  it("loads the 3D terrain separately, after the page", () => {
    for (const file of ["components/hero.tsx", "components/geospatial-index.tsx"]) {
      const runtime = imports(file).filter((item) => !item.typeOnly).map((item) => item.from);
      expect(runtime, file).not.toContain("@/components/geo-scan-scene");
      expect(runtime, file).toContain("@/components/geo-scan-scene-lazy");
    }
  });

  // The 404 boundary is part of every page: whatever its scene imports statically goes to every visitor.
  it("keeps Three.js out of the 404 page's markup component", () => {
    const runtime = imports("components/almaty-city-scene.tsx").filter((item) => !item.typeOnly).map((item) => item.from);
    expect(runtime).not.toContain("three");
    expect(runtime.filter((from) => from.startsWith("@/components/almaty-city/") && from !== "@/components/almaty-city/stops")).toEqual([]);
    expect(source("components/almaty-city-scene.tsx")).toContain('import("@/components/almaty-city/start")');
    expect(imports("components/almaty-city/stops.ts").map((item) => item.from)).not.toContain("three");
  });

  it("loads Studio styles only in Studio", () => {
    const rootCss = [...source("app/layout.tsx").matchAll(/import\s*"([^"]+\.css)"/g)].map((m) => m[1]);
    for (const studioOnly of ["studio.css", "studio-workspace.css", "content-studio.css", "studio-auth.css", "puck-editor.css"]) {
      expect(rootCss.some((file) => file.endsWith("/" + studioOnly)), studioOnly).toBe(false);
    }
    // Block styles stay public; the editor's are in Studio's layout.
    expect(rootCss.some((file) => file.endsWith("/puck/puck.css"))).toBe(true);
    expect(source("app/studio/layout.tsx")).toContain("puck-editor.css");
    // The inspector opens on the public site (Edit Mode): it brings its own styles.
    expect(source("components/studio/dev-mode.tsx")).toContain('import "@/components/studio/studio.css"');
  });
});
