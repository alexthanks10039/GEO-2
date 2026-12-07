/**
 * Builds the CAD models of the 3D preview (/studio/cad-preview, components/cad-scene) from AutoCAD drawings:
 *
 *   npm run model:cad                — every model of lib/cad-model/catalog.ts
 *   npm run model:cad -- plant-site  — one model
 *
 * Sources are not kept in the repository (the right to publish them is not confirmed): put the files named in the
 * catalog into .cache/cad-model/sources/. A DWG is saved as DXF by the AutoCAD console (accoreconsole.exe, Windows;
 * set ACCORECONSOLE to its path if AutoCAD is not in the default folder); a DXF or a ZIP with one DXF is read as is.
 * Output: content/cad/<name>.bin.gz — private, served to signed-in editors by /api/admin/cad-model/<name>, and kept
 * out of git (.gitignore) until the owner confirms the rights.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { gzipSync, inflateRawSync } from "node:zlib";
import { CAD_MODELS, type CadModelRule } from "../lib/cad-model/catalog";
import { buildCadModel, parseDxfMeshes } from "../lib/cad-model/dxf";
import { encodeCadModel } from "../lib/cad-model/format";

const ROOT = process.cwd();
const SOURCES = path.join(ROOT, ".cache", "cad-model", "sources");
const WORK = path.join(ROOT, ".cache", "cad-model", "work");
const OUT = path.join(ROOT, "content", "cad");

/** The newest AutoCAD console on this computer. */
function findConsole(): string | null {
  if (process.env.ACCORECONSOLE && existsSync(process.env.ACCORECONSOLE)) return process.env.ACCORECONSOLE;
  const autodesk = path.join(process.env.ProgramFiles ?? "C:\\Program Files", "Autodesk");
  if (!existsSync(autodesk)) return null;
  const found = readdirSync(autodesk)
    .filter((name) => /^AutoCAD \d{4}/.test(name))
    .sort()
    .reverse()
    .map((name) => path.join(autodesk, name, "accoreconsole.exe"))
    .find((file) => existsSync(file));
  return found ?? null;
}

/**
 * DWG → DXF with the AutoCAD console, cached in .cache/cad-model/work. The drawing is copied into an empty temporary
 * folder first: AutoCAD loads acad*.lsp found next to a drawing, and a downloaded file may lie next to anything. The
 * folder is in the system temp with a latin path: AutoCAD reads a script in the ANSI code page and would spoil a path
 * such as «F:\Малая геодезия».
 */
function dwgToDxf(dwg: string, name: string): string {
  const cached = path.join(WORK, `${name}.dxf`);
  if (existsSync(cached) && statSync(cached).mtimeMs > statSync(dwg).mtimeMs) return cached;
  const accore = findConsole();
  if (!accore) throw new Error(`${path.basename(dwg)}: AutoCAD console not found — save the drawing as DXF and put it into ${SOURCES}`);
  const folder = mkdtempSync(path.join(os.tmpdir(), "cad-model-"));
  try {
    const copy = path.join(folder, "model.dwg");
    const dxf = path.join(folder, "model.dxf");
    const script = path.join(folder, "export.scr");
    copyFileSync(dwg, copy);
    writeFileSync(script, `(setvar "FILEDIA" 0)\n(command "_.DXFOUT" "${dxf.split(path.sep).join("/")}" "_V" "2010" "16")\n_.QUIT\n_Y\n`);
    console.log(`  AutoCAD console: ${path.basename(dwg)} → DXF`);
    // No pipes: helper processes of AutoCAD may outlive the console and would keep them open.
    const result = spawnSync(accore, ["/i", copy, "/s", script], { cwd: folder, stdio: "ignore", timeout: 240_000, windowsHide: true });
    if (!existsSync(dxf)) throw new Error(`AutoCAD console did not write the DXF (exit ${result.status ?? "timeout"})`);
    mkdirSync(WORK, { recursive: true });
    copyFileSync(dxf, cached);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  return cached;
}

/** The one DXF inside a ZIP (stored or deflated entries; no other ZIP features are needed here). */
function dxfFromZip(file: string): Buffer {
  const zip = readFileSync(file);
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error(`${path.basename(file)}: not a ZIP file`);
  let at = zip.readUInt32LE(end + 16);
  const entries = zip.readUInt16LE(end + 10);
  for (let k = 0; k < entries; k += 1) {
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const extraLength = zip.readUInt16LE(at + 30);
    const commentLength = zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    at += 46 + nameLength + extraLength + commentLength;
    if (!/\.dxf$/i.test(name)) continue;
    const data = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const packed = zip.subarray(data, data + size);
    if (method === 0) return packed;
    if (method === 8) return inflateRawSync(packed);
    throw new Error(`${name}: unsupported ZIP compression ${method}`);
  }
  throw new Error(`${path.basename(file)}: no DXF inside`);
}

/** DXF text: ANSI drawings name their code page in the header. */
function decodeDxf(bytes: Buffer): string {
  const head = bytes.subarray(0, 20000).toString("latin1");
  const page = /\$DWGCODEPAGE\s*\r?\n\s*3\s*\r?\n\s*ANSI_(\d+)/.exec(head)?.[1];
  return new TextDecoder(page ? `windows-${page}` : "utf-8").decode(bytes);
}

function build(rule: CadModelRule) {
  const source = path.join(SOURCES, rule.source);
  if (!existsSync(source)) throw new Error(`${rule.name}: put ${rule.source} into ${SOURCES}`);
  console.log(`${rule.name}: ${rule.source}`);
  const bytes = /\.zip$/i.test(source) ? dxfFromZip(source) : readFileSync(/\.dwg$/i.test(source) ? dwgToDxf(source, rule.name) : source);
  const meshes = parseDxfMeshes(decodeDxf(bytes));
  console.log(`  meshes ${meshes.length}`);
  const model = buildCadModel(meshes, {
    meta: { name: rule.name, title: rule.title, built: new Date().toISOString().slice(0, 10), source: rule.source, sourceUnits: rule.sourceUnits, scale: rule.scale },
    layers: rule.layers,
    // About 0.25 m between grid points on a 50 m site: break lines of the ground no longer read as stairs.
    terrainCells: 40000,
  });
  const encoded = encodeCadModel(model);
  const packed = gzipSync(encoded, { level: 9 });
  mkdirSync(OUT, { recursive: true });
  // Gzip only: the page unpacks the model itself, and browsers can do that for gzip, not for brotli.
  writeFileSync(path.join(OUT, `${rule.name}.bin.gz`), packed);
  rmSync(path.join(OUT, `${rule.name}.bin.br`), { force: true });
  const size = model.bounds.max.map((value, axis) => (value - model.bounds.min[axis]).toFixed(1)).join(" × ");
  console.log(`  layers ${model.layers.map((layer) => `${layer.label} (${layer.kind})`).join(", ")}`);
  console.log(`  parts ${model.parts.length}, triangles ${model.meta.triangles}, terrain ${model.terrain ? `${model.terrain.cols}×${model.terrain.rows} step ${model.terrain.step} m` : "none"}`);
  console.log(`  size ${size} m → content/cad/${rule.name}.bin.gz: ${(encoded.length / 1024).toFixed(0)} KB raw, ${(packed.length / 1024).toFixed(0)} KB gzip; edges ${model.edges.length / 2}`);
}

const wanted = process.argv.slice(2).filter((arg) => !arg.startsWith("-"));
const rules = wanted.length ? CAD_MODELS.filter((rule) => wanted.includes(rule.name)) : CAD_MODELS;
if (!rules.length) {
  console.error(`Unknown model: ${wanted.join(", ")}. Known: ${CAD_MODELS.map((rule) => rule.name).join(", ")}`);
  process.exit(1);
}
for (const rule of rules) build(rule);
