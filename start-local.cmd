@echo off
rem One-click local run: PostgreSQL (Docker) + migrations + seed + Next.js on a free port.
rem ASCII only on purpose: cmd.exe misparses UTF-8 batch files.
cd /d "%~dp0"
title Malaya Geodesia - local

where node >nul 2>nul
if errorlevel 1 (
  echo [!] Node.js not found. Install Node 24 LTS: https://nodejs.org
  pause
  exit /b 1
)

if not exist "node_modules\.package-lock.json" goto install
for /f %%r in ('node -e "const f=require('fs');console.log(f.statSync('package-lock.json').mtimeMs>f.statSync('node_modules/.package-lock.json').mtimeMs?1:0)"') do if "%%r"=="1" goto install
goto run

:install
echo [i] Installing dependencies (npm ci)...
call npm ci
if errorlevel 1 (
  echo [!] npm ci failed
  pause
  exit /b 1
)

:run
node scripts\local-up.mjs
echo.
echo [i] Stopped. Press any key to close.
pause >nul
