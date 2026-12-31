@echo off
setlocal
cd /d "%~dp0"
title NekoLink
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
  echo Please install Node.js 24 LTS and run this launcher again.
  pause
  exit /b 1
)
if not exist "node_modules\yaml\package.json" (
  call npm ci --ignore-scripts --no-audit --no-fund
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
if not exist ".data\admin.json" (
  node admin.mjs
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
node server.mjs --open
if errorlevel 1 pause
