#!/usr/bin/env sh
# GUI in your browser (Mac/Linux/Termux):  sh gui.sh
cd "$(dirname "$0")"
command -v node >/dev/null 2>&1 || { echo "Install Node.js 18+ first: https://nodejs.org (Termux: pkg install nodejs)"; exit 1; }
exec node src/gui.js "$@"
