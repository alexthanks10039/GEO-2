#!/usr/bin/env node
// Builds a compact "context pack" for a task: the most relevant code chunks plus the
// project rules, ready to paste into (or be read by) an AI agent.
// Usage: npm run ai:context -- "move calculator config from localStorage to CMS" [--limit 10] [--out file.md]
import fs from "node:fs";
import path from "node:path";
import { ROOT, loadIndex, search } from "./lib.mjs";

export function buildContextPack(task, { limit = 10, maxChars = 24000 } = {}) {
  const index = loadIndex({ quiet: true });
  const results = search(index, task, { limit });
  const parts = [
    `# Context pack: ${task}`,
    "",
    "Rules: follow AGENTS.md (small focused changes, strict TS without `any`, no invented APIs/env/prices,",
    "run `npm run check` before handing off; DB changes need a migration + backup plan).",
    "Map of routes/API/env/tables: docs/ai/PROJECT_MAP.md.",
    "",
    "## Most relevant code",
  ];
  let used = parts.join("\n").length;
  for (const result of results) {
    const range = result.start === result.end ? `${result.start}` : `${result.start}-${result.end}`;
    const language = path.extname(result.file).slice(1) || "text";
    const body = result.text.length > 3000 ? result.text.slice(0, 3000) + "\n… (truncated)" : result.text;
    const block = `\n### ${result.file}:${range}\n\n\`\`\`${language}\n${body}\n\`\`\`\n`;
    if (used + block.length > maxChars) break;
    parts.push(block);
    used += block.length;
  }
  return parts.join("\n");
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
if (isCli || process.argv[1]?.endsWith("context.mjs")) {
  const args = process.argv.slice(2);
  const take = (name) => {
    const i = args.indexOf(name);
    if (i === -1) return undefined;
    const value = args[i + 1];
    args.splice(i, 2);
    return value;
  };
  const limit = Number(take("--limit") ?? 10);
  const out = take("--out");
  const task = args.join(" ").trim();
  if (!task) {
    console.error('Usage: npm run ai:context -- "<task description>" [--limit N] [--out path.md]');
    process.exit(2);
  }
  const pack = buildContextPack(task, { limit });
  if (out) {
    const target = path.resolve(ROOT, out);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, pack);
    console.log(`Context pack written to ${path.relative(ROOT, target)} (${pack.length} chars).`);
  } else {
    console.log(pack);
  }
}
