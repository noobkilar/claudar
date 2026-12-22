#!/usr/bin/env bash
# Brings this checkout to origin/main and converges the install. `claudar update` and the page's
# button both run it; install.sh rebuilds the page and restarts the service.
set -euo pipefail
cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
branch="$(git symbolic-ref --short -q HEAD || true)"
[ "$branch" = main ] || { echo "update: this checkout is on '${branch:-a detached HEAD}', not main" >&2; exit 3; }
[ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "update: local changes, commit or stash them first" >&2; exit 4; }
git fetch --quiet origin main
git merge --ff-only origin/main || { echo "update: this checkout has commits origin/main lacks" >&2; exit 5; }
bash install.sh --no-deps
