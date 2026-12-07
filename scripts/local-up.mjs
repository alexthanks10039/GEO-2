#!/usr/bin/env node
// One-click local stack: PostgreSQL in Docker + migrations + seed + `next dev`,
// each on the first free port. Usage: `npm run local` (or start-local.cmd).
// Data persists in the Docker volume "malaya-geodesia-pgdata".
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import pg from "pg";

const root = path.resolve(import.meta.dirname, "..");
process.chdir(root);

const CONTAINER = "malaya-geodesia-db";
const VOLUME = "malaya-geodesia-pgdata";
const IMAGE = "postgres:17-alpine";
const DB_USER = "malaya";
const DB_PASS = "malaya-local";
const DB_NAME = "malaya";

const log = (msg) => console.log(`\x1b[36m[local]\x1b[0m ${msg}`);
const fail = (msg) => {
  console.error(`\x1b[31m[local] ${msg}\x1b[0m`);
  process.exit(1);
};

function portFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port, "0.0.0.0");
  });
}

async function findFreePort(start) {
  for (let port = start; port < start + 200; port++) {
    if (await portFree(port)) return port;
  }
  fail(`Не найден свободный порт начиная с ${start}`);
}

function docker(args, opts = {}) {
  return spawnSync("docker", args, { encoding: "utf8", ...opts });
}

async function ensureDocker() {
  if (spawnSync("docker", ["--version"]).status !== 0) {
    fail("Docker не установлен. Установите Docker Desktop: https://www.docker.com/products/docker-desktop/");
  }
  if (docker(["info"]).status === 0) return;

  const candidates = [
    path.join(process.env.LOCALAPPDATA ?? "", "Programs", "DockerDesktop", "Docker Desktop.exe"),
    path.join(process.env.ProgramFiles ?? "C:\\Program Files", "Docker", "Docker", "Docker Desktop.exe"),
  ];
  const exe = candidates.find((p) => fs.existsSync(p));
  if (!exe) fail("Docker не запущен. Запустите Docker Desktop и повторите.");

  log("Запускаю Docker Desktop (до 3 минут)...");
  spawn(exe, [], { detached: true, stdio: "ignore" }).unref();
  for (let i = 0; i < 90; i++) {
    await sleep(2000);
    if (docker(["info"]).status === 0) return;
  }
  fail("Docker Desktop не запустился за 3 минуты.");
}

async function startDatabase(port) {
  docker(["rm", "-f", CONTAINER]);
  log(`PostgreSQL → 127.0.0.1:${port} (контейнер ${CONTAINER})`);
  const run = docker(
    [
      "run", "-d", "--name", CONTAINER,
      "-e", `POSTGRES_USER=${DB_USER}`,
      "-e", `POSTGRES_PASSWORD=${DB_PASS}`,
      "-e", `POSTGRES_DB=${DB_NAME}`,
      "-v", `${VOLUME}:/var/lib/postgresql/data`,
      "-p", `127.0.0.1:${port}:5432`,
      IMAGE,
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  if (run.status !== 0) fail("Не удалось запустить контейнер PostgreSQL.");

  const url = `postgresql://${DB_USER}:${DB_PASS}@127.0.0.1:${port}/${DB_NAME}`;
  for (let i = 0; i < 60; i++) {
    const client = new pg.Client({ connectionString: url });
    try {
      await client.connect();
      await client.query("SELECT 1");
      await client.end();
      return url;
    } catch {
      await client.end().catch(() => {});
      await sleep(1000);
    }
  }
  fail("PostgreSQL не ответил за 60 секунд. Логи: docker logs " + CONTAINER);
}

function runNode(args, env) {
  const res = spawnSync(process.execPath, args, { stdio: "inherit", env });
  if (res.status !== 0) fail(`Команда упала: node ${args.join(" ")}`);
}

function openBrowser(url) {
  const cmd = process.platform === "win32" ? "cmd" : process.platform === "darwin" ? "open" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  spawn(cmd, args, { detached: true, stdio: "ignore" }).unref();
}

async function waitForHttp(url, child) {
  for (let i = 0; i < 300 && child.exitCode === null; i++) {
    try {
      const res = await fetch(url, { redirect: "manual" });
      if (res.status < 500) return true;
    } catch {}
    await sleep(1000);
  }
  return false;
}

// ---------------------------------------------------------------------------

if (fs.existsSync(".env.local")) process.loadEnvFile(".env.local");

await ensureDocker();
const dbPort = await findFreePort(Number(process.env.LOCAL_DB_PORT) || 55432);
const databaseUrl = await startDatabase(dbPort);

const env = {
  ...process.env,
  DATABASE_URL: databaseUrl,
  DATABASE_SSL: "false",
  // Studio needs a session secret; local fallback only if .env.local has none.
  ADMIN_SESSION_SECRET: process.env.ADMIN_SESSION_SECRET || "local-dev-session-secret-0123456789abcdef",
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || "admin",
  // Owner's choice (2026-12-06): the one-click local run opens Studio without a password.
  // Development only (lib/admin-auth.ts ignores it in production); STUDIO_AUTH_DISABLED=false in .env.local turns it off.
  STUDIO_AUTH_DISABLED: process.env.STUDIO_AUTH_DISABLED ?? "true",
};

log("Применяю миграции...");
runNode(["scripts/db-migrate.mjs"], env);
log("Заполняю демо-контент (существующие записи не трогаются)...");
runNode(["node_modules/tsx/dist/cli.mjs", "scripts/seed.ts"], env);

const appPort = await findFreePort(Number(process.env.PORT) || 3000);
const appUrl = `http://localhost:${appPort}`;
log(`Запускаю Next.js → ${appUrl}`);
const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(appPort)], {
  stdio: "inherit",
  env: { ...env, PORT: String(appPort) },
});

let stopping = false;
function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  log("Останавливаю сервер и базу...");
  if (next.exitCode === null) next.kill();
  docker(["stop", CONTAINER]);
  process.exit(code);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
process.on("SIGHUP", () => shutdown(0));
next.on("exit", (code) => shutdown(code ?? 0));

if (await waitForHttp(appUrl, next)) {
  console.log(`\n\x1b[32m  Сайт:   ${appUrl}\n  Studio: ${appUrl}/studio${env.STUDIO_AUTH_DISABLED === "true" ? " (без пароля, DEV MODE)" : ""}\n  БД:     ${databaseUrl}\x1b[0m\n  Ctrl+C или закрытие окна — остановка.\n`);
  if (!process.env.NO_BROWSER) openBrowser(appUrl);
}
