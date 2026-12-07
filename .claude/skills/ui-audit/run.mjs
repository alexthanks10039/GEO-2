// Runs audit.js over pages × themes × widths with Playwright (already a devDependency).
// Usage: node .claude/skills/ui-audit/run.mjs [--base http://localhost:3000] [/ /calculator ...]
// Exit code 1 when any page has findings, so it can gate a change.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const args = process.argv.slice(2);
const baseIndex = args.indexOf("--base");
const base = baseIndex >= 0 ? args.splice(baseIndex, 2)[1] : "http://localhost:3000";
const pages = args.length ? args : ["/", "/services", "/calculator", "/cases", "/knowledge", "/technologies", "/partners", "/contacts"];
const themes = ["light", "dark"];
const widths = [375, 768, 1440];

const audit = await readFile(fileURLToPath(new URL("./audit.js", import.meta.url)), "utf8");
const browser = await chromium.launch();
let failures = 0;

for (const width of widths) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  for (const path of pages) {
    await page.goto(base + path, { waitUntil: "networkidle" });
    for (const theme of themes) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      await page.waitForTimeout(150);
      const result = await page.evaluate(audit);
      const count = result.contrast.length + result.clipped.length + (result.overflowX ? 1 : 0);
      const look = result.unverified.length ? ` (${result.unverified.length} over images/canvas: check by eye)` : "";
      if (count) {
        failures += 1;
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`ok  ${width}px ${theme.padEnd(5)} ${path}${look}`);
      }
    }
  }
  await page.close();
}

await browser.close();
console.log(failures ? `\n${failures} page/theme/width combinations with findings` : "\nno findings");
process.exit(failures ? 1 : 0);
