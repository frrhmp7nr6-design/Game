@echo off
rem Double-click to play/test "AI Ate My Mom" on this PC in an iPad-sized frame.
rem Starts a small local web server (in a minimized window) and opens the viewer.
rem Close the minimized "Game server" window when you're done.
cd /d "%~dp0"

where python >nul 2>nul
if errorlevel 1 (
  echo Python was not found, so opening the live version from GitHub instead.
  start "" "https://frrhmp7nr6-design.github.io/Game/"
  timeout /t 4 >nul
  exit /b
)

rem Only start the server if nothing is already serving port 8080
powershell -NoProfile -Command "try { (Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 http://localhost:8080/index.html) | Out-Null; exit 0 } catch { exit 1 }"
if errorlevel 1 (
  start "Game server" /min python -m http.server 8080
  timeout /t 2 >nul
)

start "" "http://localhost:8080/viewer.html"
