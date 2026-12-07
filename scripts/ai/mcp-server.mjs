#!/usr/bin/env node
// Minimal MCP (Model Context Protocol) server, zero dependencies.
// Exposes the project retrieval index to Claude Code and other MCP clients.
// Transports: stdio (default); `--http` serves Streamable HTTP on /mcp for Docker (compose.mcp.yaml);
// `--auto` (what .mcp.json runs) is stdio that forwards each call to the Docker server when it is up
// and answers locally when it is not.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import readline from "node:readline";
import { MAP_FILE, ROOT, highlights, loadIndex, search } from "./lib.mjs";
import { buildContextPack } from "./context.mjs";

const SERVER_INFO = { name: "malaya-project", version: "1.1.0" };
const PUCK_GUIDE_FILE = path.join(ROOT, "docs", "PUCK.md");

/** Whole markdown file, or only the `## ` sections whose heading contains `section` (case-insensitive). */
function markdownSections(file, section) {
  const doc = fs.readFileSync(file, "utf8");
  if (!section) return doc;
  const wanted = doc.split(/\n(?=## )/).filter((part) => part.split("\n")[0].toLowerCase().includes(String(section).toLowerCase()));
  return wanted.join("\n") || `No section matching "${section}".`;
}

const TOOLS = [
  {
    name: "search_code",
    description: "BM25 search over the Малая геодезия repository (code, SQL, CSS, docs, tests). Returns file:line ranges with matching lines. Query may be Russian or English, identifiers are split by camelCase.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "What to look for, e.g. 'telegram callback pagination' or 'расчёт срока'" },
        limit: { type: "number", description: "Max results (default 8)" },
        path: { type: "string", description: "Optional path substring filter, e.g. 'lib/' or 'app/api'" },
      },
      required: ["query"],
    },
  },
  {
    name: "project_map",
    description: "Returns the generated project map (routes, API endpoints with auth, env vars, DB tables, module exports, hotspots, tests). Optional section filter by heading text.",
    inputSchema: {
      type: "object",
      properties: { section: { type: "string", description: "Heading substring, e.g. 'API', 'Database', 'Environment'" } },
    },
  },
  {
    name: "puck_guide",
    description: "Returns docs/PUCK.md — the reference for the Puck visual editor and all site editing (editor how-to, architecture, data format, block catalog, save/publish flow, Edit Mode, admin API, security, how to add a block, tests, known issues, full Puck 0.23 technical guide). Read it before changing anything in components/studio/puck, Edit Mode or CMS page editing. Optional section filter by heading text.",
    inputSchema: {
      type: "object",
      properties: { section: { type: "string", description: "Heading substring, e.g. 'Блоки', 'Архитектура', 'Известные', 'Техническое', 'Edit Mode'" } },
    },
  },
  {
    name: "context_pack",
    description: "Builds a task-specific context pack: the most relevant code chunks plus project rules. Use before starting a change.",
    inputSchema: {
      type: "object",
      properties: { task: { type: "string" }, limit: { type: "number" } },
      required: ["task"],
    },
  },
  {
    name: "read_lines",
    description: "Reads a line range from a repository file (paths are relative to the repo root; files outside the repo are refused).",
    inputSchema: {
      type: "object",
      properties: { file: { type: "string" }, start: { type: "number" }, end: { type: "number" } },
      required: ["file"],
    },
  },
];

function text(value) {
  return { content: [{ type: "text", text: value }] };
}

/** Env files, git internals and local Studio data are never served through MCP. */
function isPrivatePath(relative) {
  return relative.split(/[\\/]/).some((part) => {
    const name = part.toLowerCase();
    return (name.startsWith(".env") && name !== ".env.example") || name === ".git" || name === ".studio-local";
  });
}

function callTool(name, args = {}) {
  if (name === "search_code") {
    const results = search(loadIndex({ quiet: true }), String(args.query ?? ""), { limit: Number(args.limit ?? 8), pathFilter: args.path });
    if (!results.length) return text("No matches.");
    return text(results.map((result) => {
      const range = result.start === result.end ? `${result.start}` : `${result.start}-${result.end}`;
      const lines = highlights(result, String(args.query)).map((hit) => `  ${hit.line}: ${hit.text}`).join("\n");
      return `${result.file}:${range} (score ${result.score.toFixed(2)})${result.symbols.length ? " [" + result.symbols.slice(0, 6).join(", ") + "]" : ""}\n${lines}`;
    }).join("\n\n"));
  }
  if (name === "project_map") {
    if (!fs.existsSync(MAP_FILE)) return text("PROJECT_MAP.md not generated yet. Run `npm run ai:index`.");
    return text(markdownSections(MAP_FILE, args.section));
  }
  if (name === "puck_guide") {
    if (!fs.existsSync(PUCK_GUIDE_FILE)) return text("docs/PUCK.md is missing.");
    return text(markdownSections(PUCK_GUIDE_FILE, args.section));
  }
  if (name === "context_pack") {
    return text(buildContextPack(String(args.task ?? ""), { limit: Number(args.limit ?? 10) }));
  }
  if (name === "read_lines") {
    const target = path.resolve(ROOT, String(args.file ?? ""));
    if (!target.startsWith(ROOT + path.sep) || !fs.existsSync(target)) throw new Error("File not found inside the repository");
    if (isPrivatePath(path.relative(ROOT, fs.realpathSync(target)))) throw new Error("Reading secrets and local data is not allowed");
    const lines = fs.readFileSync(target, "utf8").split(/\r?\n/);
    const start = Math.max(1, Number(args.start ?? 1));
    const end = Math.min(lines.length, Number(args.end ?? start + 199));
    return text(lines.slice(start - 1, end).map((line, i) => `${String(start + i).padStart(5)}  ${line}`).join("\n"));
  }
  throw new Error(`Unknown tool: ${name}`);
}

/** Handles one JSON-RPC message; returns the response object, or null for notifications. */
function handle(message) {
  const { id, method, params } = message ?? {};
  const isNotification = id === undefined || id === null;
  const ok = (result) => (isNotification ? null : { jsonrpc: "2.0", id, result });
  const fail = (code, reason) => (isNotification ? null : { jsonrpc: "2.0", id, error: { code, message: reason } });
  try {
    if (method === "initialize") {
      return ok({ protocolVersion: params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: SERVER_INFO });
    }
    if (method === "tools/list") return ok({ tools: TOOLS });
    if (method === "tools/call") {
      try {
        return ok(callTool(params?.name, params?.arguments));
      } catch (error) {
        return ok({ content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], isError: true });
      }
    }
    if (method === "ping") return ok({});
    return fail(-32601, "Method not found: " + method);
  } catch (error) {
    return fail(-32603, error instanceof Error ? error.message : "Internal error");
  }
}

const PARSE_ERROR = { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } };
const MAX_BODY = 1_000_000;
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

function serveStdio() {
  const send = (response) => response && process.stdout.write(JSON.stringify(response) + "\n");
  readline.createInterface({ input: process.stdin }).on("line", (line) => {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      send(PARSE_ERROR);
      return;
    }
    send(handle(message));
  });
}

const DOCKER_URL = process.env.MCP_DOCKER_URL || "http://127.0.0.1:8765/mcp";

/** Asks the Docker server; null when it is down, unhealthy or does not answer in time. */
async function askDocker(message) {
  try {
    const response = await fetch(DOCKER_URL, { method: "POST", body: JSON.stringify(message), signal: AbortSignal.timeout(20_000) });
    if (response.status === 202) return { none: true };
    if (!response.ok) return null;
    return { value: await response.json() };
  } catch {
    return null;
  }
}

function serveAuto() {
  const send = (response) => response && process.stdout.write(JSON.stringify(response) + "\n");
  let queue = Promise.resolve();
  readline.createInterface({ input: process.stdin }).on("line", (line) => {
    if (!line.trim()) return;
    queue = queue.then(async () => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        return send(PARSE_ERROR);
      }
      const remote = message?.method === "ping" ? null : await askDocker(message);
      if (remote) return remote.none ? undefined : send(remote.value);
      send(handle(message));
    });
  });
}

function serveHttp(port, host) {
  const reply = (res, status, payload) => {
    res.writeHead(status, payload ? { "Content-Type": "application/json" } : {});
    res.end(payload ? JSON.stringify(payload) : undefined);
  };
  const server = http.createServer((req, res) => {
    // Local use only: a foreign Host or Origin means another site is trying to reach us (DNS rebinding).
    const origin = req.headers.origin;
    if (!LOCAL_HOST.test(req.headers.host ?? "") || (origin && !LOCAL_HOST.test(origin.replace(/^https?:\/\//i, "")))) return reply(res, 403);
    if (req.url === "/health") return reply(res, 200, { ok: true, ...SERVER_INFO });
    if (req.url !== "/mcp") return reply(res, 404);
    if (req.method !== "POST") return reply(res, 405);
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) req.destroy();
      else chunks.push(chunk);
    });
    req.on("end", () => {
      let message;
      try {
        message = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        return reply(res, 400, PARSE_ERROR);
      }
      const responses = (Array.isArray(message) ? message : [message]).map(handle).filter(Boolean);
      if (!responses.length) return reply(res, 202);
      reply(res, 200, Array.isArray(message) ? responses : responses[0]);
    });
  });
  server.listen(port, host, () => process.stderr.write("[mcp] " + SERVER_INFO.name + " on http://" + host + ":" + port + "/mcp\n"));
  process.on("SIGTERM", () => process.exit(0));
}

if (process.argv.includes("--auto")) serveAuto();
else if (process.argv.includes("--http")) serveHttp(Number(process.env.MCP_PORT) || 8765, process.env.MCP_HOST || "127.0.0.1");
else serveStdio();
