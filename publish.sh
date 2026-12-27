#!/usr/bin/env sh
# Push this project to GitHub and GitLab with YOUR login. Usage:
#   sh publish.sh GITHUB_USER GITLAB_USER
# GitHub: install gh (https://cli.github.com) and run `gh auth login` once. GitLab: use an SSH key or token when git asks.
set -e
GH="$1"; GL="$2"
[ -n "$GH" ] || { echo "usage: sh publish.sh GITHUB_USER [GITLAB_USER]"; exit 1; }
cd "$(dirname "$0")"
[ -d .git ] || { git init -b main && git add . && git commit -m "MeshLink v1"; }
if command -v gh >/dev/null 2>&1; then gh repo create "$GH/meshlink" --public --source=. --remote=github --push || git push -u github main
else git remote add github "https://github.com/$GH/meshlink.git" 2>/dev/null || true; git push -u github main; fi
if [ -n "$GL" ]; then
  git remote add gitlab "https://gitlab.com/$GL/meshlink.git" 2>/dev/null || true
  git push -u gitlab main
fi
echo "Done. Backup = the second remote. Never commit ~/.meshlink/identity.json."
