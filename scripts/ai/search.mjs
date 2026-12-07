#!/usr/bin/env node
// Usage: npm run ai:search -- "lead id collision" [--limit 8] [--path lib/] [--json]
import { highlights, loadIndex, search } from "./lib.mjs";

const args = process.argv.slice(2);
const flag = (name) => {
  const index = args.indexOf(name);
  if (index === -1) return undefined;
  const value = args[index + 1];
  args.splice(index, 2);
  return value;
};
const json = args.includes("--json");
if (json) args.splice(args.indexOf("--json"), 1);
const limit = Number(flag("--limit") ?? 8);
const pathFilter = flag("--path");
const query = args.join(" ").trim();

if (!query) {
  console.error('Usage: npm run ai:search -- "<query>" [--limit N] [--path dir/] [--json]');
  process.exit(2);
}

const index = loadIndex();
const results = search(index, query, { limit, pathFilter });

if (json) {
  console.log(JSON.stringify(results.map(({ file, start, end, score, symbols, text }) => ({ file, start, end, score: Number(score.toFixed(3)), symbols, text })), null, 2));
} else if (!results.length) {
  console.log("No matches.");
} else {
  for (const result of results) {
    const range = result.start === result.end ? `${result.start}` : `${result.start}-${result.end}`;
    console.log(`\n${result.file}:${range}  (score ${result.score.toFixed(2)})${result.symbols.length ? "  [" + result.symbols.slice(0, 5).join(", ") + "]" : ""}`);
    for (const hit of highlights(result, query)) console.log(`  ${String(hit.line).padStart(5)} │ ${hit.text}`);
  }
}
