#!/usr/bin/env node
// Usage:
//   npm run ai:index            → rebuild .ai/index/index.json and docs/ai/PROJECT_MAP.md
//   npm run ai:index -- --check → exit 1 if docs/ai/PROJECT_MAP.md is out of date (CI)
import fs from "node:fs";
import path from "node:path";
import { MAP_FILE, buildIndex, writeIndex } from "./lib.mjs";
import { generateProjectMap } from "./project-map.mjs";

const check = process.argv.includes("--check");
const map = generateProjectMap() + "\n";

if (check) {
  const current = fs.existsSync(MAP_FILE) ? fs.readFileSync(MAP_FILE, "utf8").replace(/\r\n/g, "\n") : "";
  if (current !== map) {
    console.error("docs/ai/PROJECT_MAP.md is stale. Run `npm run ai:index` and commit the result.");
    process.exit(1);
  }
  console.log("PROJECT_MAP.md is up to date.");
  process.exit(0);
}

fs.mkdirSync(path.dirname(MAP_FILE), { recursive: true });
fs.writeFileSync(MAP_FILE, map);
const started = Date.now();
const index = buildIndex();
writeIndex(index);
console.log(`Indexed ${Object.keys(index.manifest).length} files → ${index.chunks.length} chunks in ${Date.now() - started} ms.`);
console.log("Wrote docs/ai/PROJECT_MAP.md and .ai/index/index.json");
