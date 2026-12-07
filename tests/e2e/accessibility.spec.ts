import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const PAGES = ["/", "/services", "/calculator", "/cases", "/cases/topoplan", "/knowledge", "/studio/login"];

for (const path of PAGES) {
  for (const theme of ["light", "dark"] as const) {
    test(`a11y: ${path} (${theme})`, async ({ page }) => {
      await page.addInitScript((value) => window.localStorage.setItem("malaya-geodesia-theme", value), theme);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(path);
      await page.waitForLoadState("networkidle").catch(() => undefined);
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        // The Three.js canvas is decorative and is checked manually.
        .exclude("canvas")
        .analyze();
      const blocking = results.violations.filter((violation) => violation.impact === "critical" || violation.impact === "serious");
      const summary = blocking.map((violation) => `${violation.id} (${violation.impact}): ${violation.nodes.length} nodes — ${violation.nodes.slice(0, 3).map((node) => node.target.join(" ")).join(" | ")}`);
      expect(summary, `serious/critical axe violations on ${path} [${theme}]`).toEqual([]);
    });
  }
}
