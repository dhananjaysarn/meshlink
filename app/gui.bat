@echo off
REM GUI in your browser (Windows): double-click gui.bat
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 18+ first: https://nodejs.org & pause & exit /b 1)
node src\gui.js %*
