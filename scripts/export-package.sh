#!/usr/bin/env bash
# Writes Claudar as a standalone package into an empty directory: what git tracks under
# claudar/, without the owner's personal rules. Never pushes; publishing is a separate gesture.
#   scripts/export-package.sh <empty destination>
set -euo pipefail
dest="${1:?usage: export-package.sh <empty destination>}"
claudar="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [ -e "$dest" ] && [ -n "$(ls -A "$dest" 2>/dev/null)" ]; then echo "$dest is not empty" >&2; exit 1; fi
mkdir -p "$dest"
dirty="$(git -C "$claudar" status --porcelain -- .)"
[ -z "$dirty" ] || { echo "claudar/ has uncommitted changes: commit them first" >&2; exit 1; }
git -C "$claudar" ls-files -z -- . ':!rules/' | (cd "$claudar" && xargs -0 cp --parents -t "$dest")
# The page's chrome is committed under web/chrome/, so the copy builds alone.
cat > "$dest/.gitignore" <<'IGNORE'
node_modules/
web/out/
IGNORE
echo "exported $(git -C "$claudar" ls-files -- . ':!rules/' | wc -l) files from $(git -C "$claudar" rev-parse --short HEAD) to $dest"
