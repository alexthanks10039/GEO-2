// Project retrieval index for AI agents: zero dependencies, offline, deterministic.
// Lexical BM25 over code-aware chunks (identifiers split by camelCase/snake_case,
// light Russian/English stemming). No embeddings: nothing leaves the machine.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const INDEX_DIR = path.join(ROOT, ".ai", "index");
export const INDEX_FILE = path.join(INDEX_DIR, "index.json");
export const MAP_FILE = path.join(ROOT, "docs", "ai", "PROJECT_MAP.md");

const INCLUDE_DIRS = ["app", "components", "lib", "studio", "scripts", "db", "docs", "tests", ".github", ".claude"];
const ROOT_FILES = ["AGENTS.md", "CLAUDE.md", "README.md", "CHANGELOG.md", "package.json", "next.config.ts", "vercel.json",
  ".env.example", "eslint.config.mjs", "vitest.config.mts", "playwright.config.ts", "lighthouserc.json", "tsconfig.json"];
const EXTENSIONS = new Set([".ts", ".tsx", ".mjs", ".js", ".sql", ".css", ".md", ".yml", ".yaml", ".json", ".prisma", ".example"]);
const SKIP = [/node_modules/, /\.next/, /package-lock\.json$/, /[\\/]public[\\/]modules[\\/]/, /\.lighthouseci/, /test-results/,
  /playwright-report/, /[\\/]\.ai[\\/]/, /docs[\\/]ai[\\/]PROJECT_MAP\.md$/, /tsconfig\.tsbuildinfo$/];

const STOP = new Set(["the", "a", "an", "and", "or", "of", "to", "in", "is", "for", "on", "with", "as", "by", "it", "be", "this", "that",
  "и", "в", "во", "на", "с", "со", "по", "к", "у", "о", "об", "из", "за", "не", "что", "как", "это", "для", "или", "а", "но", "же", "ли",
  "const", "return", "import", "from", "export", "default", "function", "async", "await", "type", "string", "number", "true", "false", "null", "undefined"]);

const RU_ENDINGS = ["иями", "ями", "ами", "ого", "его", "ому", "ему", "ыми", "ими", "ией", "ний", "ние", "ния", "ах", "ях", "ой", "ей",
  "ий", "ый", "ая", "яя", "ое", "ее", "ые", "ие", "ую", "юю", "ов", "ев", "ам", "ям", "ом", "ем", "а", "я", "о", "е", "ы", "и", "у", "ю", "ь"];

function stem(word) {
  if (/^[а-я]+$/.test(word)) {
    for (const ending of RU_ENDINGS) {
      if (word.length - ending.length >= 3 && word.endsWith(ending)) return word.slice(0, -ending.length);
    }
    return word;
  }
  if (/^[a-z]+$/.test(word) && word.length > 4) {
    if (word.endsWith("ies")) return word.slice(0, -3) + "y";
    if (word.endsWith("ing")) return word.slice(0, -3);
    if (word.endsWith("ed")) return word.slice(0, -2);
    if (word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  }
  return word;
}

/** Splits text into normalized search terms. Identifiers yield both whole and part tokens. */
export function tokenize(text) {
  const out = [];
  const raw = String(text).replace(/ё/gi, "е").match(/[\p{L}\p{N}_$]+/gu) ?? [];
  for (const token of raw) {
    const parts = token
      .replace(/([a-zа-я0-9])([A-ZА-Я])/g, "$1 $2")
      .replace(/[_$]+/g, " ")
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    const whole = token.toLowerCase().replace(/[$]/g, "");
    if (parts.length > 1 && whole.length > 2 && !STOP.has(whole)) out.push(whole);
    for (const part of parts) {
      if (part.length < 2 || STOP.has(part)) continue;
      out.push(stem(part));
    }
  }
  return out;
}

function walk(dir, files = []) {
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (SKIP.some((pattern) => pattern.test(full))) continue;
    if (entry.isDirectory()) walk(full, files);
    else if (EXTENSIONS.has(path.extname(entry.name)) || entry.name === ".env.example") files.push(full);
  }
  return files;
}

export function projectFiles() {
  const files = INCLUDE_DIRS.flatMap((dir) => walk(path.join(ROOT, dir)));
  for (const name of ROOT_FILES) {
    const full = path.join(ROOT, name);
    if (fs.existsSync(full)) files.push(full);
  }
  return [...new Set(files)].map((full) => path.relative(ROOT, full).split(path.sep).join("/")).sort();
}

const SYMBOL_PATTERNS = [
  /export\s+(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/g,
  /(?:^|[;\s])(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/g,
  /(?:export\s+)?(?:const|let|class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/g,
  /CREATE\s+(?:TABLE|INDEX|UNIQUE INDEX|OR REPLACE FUNCTION|TRIGGER)\s+(?:IF NOT EXISTS\s+)?([\w.]+)/gi,
  /^#{1,4}\s+(.+)$/gm,
];

function symbolsOf(text) {
  const found = new Set();
  for (const pattern of SYMBOL_PATTERNS) {
    for (const match of text.matchAll(pattern)) if (match[1] && match[1].length < 80) found.add(match[1].trim());
  }
  return [...found].slice(0, 25);
}

const MAX_CHUNK_CHARS = 2400;

/** Splits a file into retrievable chunks with 1-based line ranges. */
export function chunkFile(file, text) {
  const lines = text.split(/\r?\n/);
  const chunks = [];
  const push = (start, end, body) => {
    if (body.trim()) chunks.push({ file, start, end, text: body, symbols: symbolsOf(body) });
  };

  if (file.endsWith(".md")) {
    let start = 0;
    for (let i = 1; i <= lines.length; i += 1) {
      const boundary = i === lines.length || /^#{1,3}\s/.test(lines[i]) || i - start >= 80;
      if (boundary) {
        push(start + 1, i, lines.slice(start, i).join("\n"));
        start = i;
      }
    }
    return chunks;
  }

  let buffer = [];
  let bufferStart = 1;
  let size = 0;
  const flush = (endLine) => {
    if (buffer.length) push(bufferStart, endLine, buffer.join("\n"));
    buffer = [];
    size = 0;
    bufferStart = endLine + 1;
  };

  lines.forEach((line, index) => {
    const lineNo = index + 1;
    if (line.length > MAX_CHUNK_CHARS) {
      // Minified one-line code: split at statement boundaries, all pieces point to this line.
      flush(lineNo - 1);
      let rest = line;
      while (rest.length) {
        let cut = Math.min(rest.length, MAX_CHUNK_CHARS);
        if (cut < rest.length) {
          const boundary = Math.max(rest.lastIndexOf(";", cut), rest.lastIndexOf("}", cut));
          if (boundary > MAX_CHUNK_CHARS / 3) cut = boundary + 1;
        }
        push(lineNo, lineNo, rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      bufferStart = lineNo + 1;
      return;
    }
    const startsBlock = /^(export |async function|function |const |class |type |interface |CREATE |ALTER |describe\(|test\(|it\(|  [a-z-]+:$|- name:|[.#@][\w-])/.test(line);
    if (buffer.length && (size + line.length > MAX_CHUNK_CHARS || (startsBlock && buffer.length >= 25) || buffer.length >= 70)) flush(lineNo - 1);
    if (!buffer.length) bufferStart = lineNo;
    buffer.push(line);
    size += line.length + 1;
  });
  flush(lines.length);
  return chunks;
}

function fileHash(text) {
  return createHash("sha1").update(text).digest("hex").slice(0, 12);
}

/** Builds the BM25 index over all project files. */
export function buildIndex() {
  const files = projectFiles();
  const chunks = [];
  const manifest = {};
  for (const file of files) {
    const text = fs.readFileSync(path.join(ROOT, file), "utf8");
    manifest[file] = fileHash(text);
    for (const chunk of chunkFile(file, text)) chunks.push(chunk);
  }

  const docFreq = new Map();
  let totalLength = 0;
  const docs = chunks.map((chunk) => {
    // Path and symbols are weighted ×3: they are the strongest relevance signal for code.
    const terms = [
      ...tokenize(chunk.text),
      ...Array(3).fill(tokenize(chunk.file.replace(/[/.[\]-]/g, " "))).flat(),
      ...Array(3).fill(tokenize(chunk.symbols.join(" "))).flat(),
    ];
    const tf = {};
    for (const term of terms) tf[term] = (tf[term] ?? 0) + 1;
    for (const term of Object.keys(tf)) docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
    totalLength += terms.length;
    return { tf, length: terms.length };
  });

  return {
    version: 1,
    builtAt: new Date().toISOString(),
    manifest,
    avgLength: totalLength / Math.max(docs.length, 1),
    docFreq: Object.fromEntries(docFreq),
    chunks: chunks.map((chunk, index) => ({ ...chunk, tf: docs[index].tf, length: docs[index].length })),
  };
}

export function writeIndex(index) {
  fs.mkdirSync(INDEX_DIR, { recursive: true });
  fs.writeFileSync(INDEX_FILE, JSON.stringify(index));
}

/** Returns changed/added/removed files compared with the stored manifest. */
export function staleFiles(index) {
  const current = projectFiles();
  const changed = [];
  for (const file of current) {
    const text = fs.readFileSync(path.join(ROOT, file), "utf8");
    if (index.manifest[file] !== fileHash(text)) changed.push(file);
  }
  for (const file of Object.keys(index.manifest)) if (!current.includes(file)) changed.push(file);
  return changed;
}

/** Loads the index, rebuilding it automatically when any project file changed. */
export function loadIndex({ quiet = false } = {}) {
  let index = null;
  if (fs.existsSync(INDEX_FILE)) {
    try {
      index = JSON.parse(fs.readFileSync(INDEX_FILE, "utf8"));
    } catch {
      index = null;
    }
  }
  if (!index || index.version !== 1 || staleFiles(index).length) {
    if (!quiet) process.stderr.write("[ai] index missing or stale — rebuilding…\n");
    index = buildIndex();
    writeIndex(index);
  }
  return index;
}

/** BM25 search with an exact-substring bonus. */
export function search(index, query, { limit = 8, pathFilter } = {}) {
  const terms = [...new Set(tokenize(query))];
  const k1 = 1.2;
  const b = 0.75;
  const N = index.chunks.length;
  const needle = query.trim().toLowerCase();
  const results = [];
  for (const chunk of index.chunks) {
    if (pathFilter && !chunk.file.includes(pathFilter)) continue;
    let score = 0;
    for (const term of terms) {
      const f = chunk.tf[term];
      if (!f) continue;
      const df = index.docFreq[term] ?? 0;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * chunk.length) / index.avgLength)));
    }
    if (needle.length > 3 && chunk.text.toLowerCase().includes(needle)) score *= 1.5;
    if (score > 0) results.push({ ...chunk, score });
  }
  results.sort((left, right) => right.score - left.score);
  // Keep the result list diverse: at most two chunks per file.
  const perFile = new Map();
  const picked = [];
  for (const result of results) {
    const count = perFile.get(result.file) ?? 0;
    if (count >= 2) continue;
    perFile.set(result.file, count + 1);
    picked.push(result);
    if (picked.length >= limit) break;
  }
  return picked;
}

/** Lines of a chunk that contain query terms (for compact previews). */
export function highlights(chunk, query, max = 3) {
  const terms = tokenize(query);
  const lines = chunk.text.split("\n");
  const hits = [];
  lines.forEach((line, offset) => {
    if (hits.length >= max) return;
    const lineTerms = new Set(tokenize(line));
    if (terms.some((term) => lineTerms.has(term))) {
      hits.push({ line: chunk.start === chunk.end ? chunk.start : chunk.start + offset, text: line.trim().slice(0, 180) });
    }
  });
  return hits;
}
