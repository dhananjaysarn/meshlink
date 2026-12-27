@echo off
REM One command on Windows: double-click or run start.bat
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 18+ first: https://nodejs.org & pause & exit /b 1)
node src\cli.js %*
