# shellcheck shell=bash
# Sourced by install.sh: rtk for every Claude Code session on the machine, Playwright CLI for the
# sessions Claudar starts. Uses the installer's need, green, warn, BIN, CLAUDAR and with_deps.

RTK_INSTALLER=https://raw.githubusercontent.com/rtk-ai/rtk/refs/heads/master/install.sh
PLAYWRIGHT_CLI_VERSION=0.1.26
# Playwright CLI otherwise looks for Google Chrome, which install-browser chromium does not provide.
CHROMIUM_CONFIG='{"browser":{"browserName":"chromium","launchOptions":{"channel":"chromium"}}}'

install_rtk() { curl -fsSL "$RTK_INSTALLER" </dev/null | RTK_INSTALL_DIR="$BIN" sh >/dev/null 2>&1; }

# rtk cannot read vitest's report and then shows no result at all.
keep_vitest_whole() {
  local config
  config="$(rtk config </dev/null 2>/dev/null | sed -n 's/^Config: //p')"
  { [ -n "$config" ] && [ ! -e "$config" ]; } || return 0
  mkdir -p "${config%/*}" && printf '[hooks]\nexclude_commands = ["vitest"]\n' >"$config" &&
    green "rtk leaves vitest output whole ($config)"
}

setup_rtk_hook() {
  local claude_dir="${CLAUDE_HOME:-$HOME/.claude}"
  if ! rtk gain </dev/null >/dev/null 2>&1; then
    warn "the rtk on PATH is not rtk-ai's (rtk gain fails): hook not added"
  elif grep -qE 'rtk hook claude|rtk-outside-auto' "$claude_dir/settings.json" 2>/dev/null; then
    green "rtk hook present"
  # Closed stdin keeps rtk from asking for telemetry consent or anything else.
  elif CLAUDE_CONFIG_DIR="$claude_dir" rtk init -g --hook-only --auto-patch --no-trust-filters </dev/null >/dev/null 2>&1; then
    green "rtk hook added to settings.json (rtk init -g --uninstall removes it)"
  else
    warn "rtk hook not added: rtk init -g --hook-only --auto-patch"
  fi
}

playwright_dir() { printf %s "${CLAUDAR_PLAYWRIGHT_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/claudar/playwright}"; }

claudar_playwright() { CLAUDAR_PLAYWRIGHT_DIR="$(playwright_dir)" "$CLAUDAR/scripts/playwright-cli" "$@"; }

has_playwright_cli() {
  local dir
  dir="$(playwright_dir)"
  [ -x "$dir/npm/bin/playwright-cli" ] &&
    grep -qE "\"version\": *\"$PLAYWRIGHT_CLI_VERSION\"" "$dir/npm/lib/node_modules/@playwright/cli/package.json" 2>/dev/null
}

install_playwright_cli() {
  local firewall=()
  command -v sfw >/dev/null 2>&1 && firewall=(sfw)
  ${firewall[@]+"${firewall[@]}"} npm install -g --prefix "$(playwright_dir)/npm" "@playwright/cli@$PLAYWRIGHT_CLI_VERSION" </dev/null >/dev/null 2>&1
}

# In a folder of its own: the CLI writes a .playwright-cli folder where it runs.
in_scratch() {
  local scratch status=0
  scratch="$(mktemp -d)" || return 1
  (cd "$scratch" && "$@") </dev/null >/dev/null 2>&1 || status=1
  rm -rf "$scratch"
  return "$status"
}

# HOME, because the CLI writes its global skills there whatever CLAUDE_CONFIG_DIR says.
# The folder is read first: it comes from HOME too.
write_playwright_skill() {
  local dir
  dir="$(playwright_dir)"
  HOME="$dir/skills-home" CLAUDAR_PLAYWRIGHT_DIR="$dir" "$CLAUDAR/scripts/playwright-cli" install --skills --global
}

chromium_starts() {
  claudar_playwright -s=claudar-check open about:blank && { claudar_playwright -s=claudar-check close || true; }
}

# The revisions an old CLI downloaded stay: the cache is shared, and another tool may pin the same.
name_old_browsers() {
  local cache="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}" browser
  [ -f "$1" ] || return 0
  node -e 'for (const b of JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).browsers) if (b.name.startsWith("chromium")) console.log(`${b.name.replace(/-/g, "_")}-${b.revision}`)' "$1" 2>/dev/null |
    while read -r browser; do
      [ -d "$cache/$browser" ] || continue
      warn "Chromium of the old Playwright CLI kept ($(du -sh "$cache/$browser" | cut -f1)), another tool may use it: rm -rf $cache/$browser"
    done
}

# What earlier installs put there for every session on the machine, when it is provably theirs.
retire_global_playwright() {
  local skill="${CLAUDE_HOME:-$HOME/.claude}/skills/playwright-cli"
  local prefix="${BIN%/bin}" config="$HOME/.playwright/cli.config.json"
  local package="$prefix/lib/node_modules/@playwright/cli"

  if [ -d "$skill" ] && [ ! -L "$skill" ]; then
    if diff -rq "$skill" "$(playwright_dir)/skills-home/.claude/skills/playwright-cli" >/dev/null 2>&1; then
      rm -rf "$skill" && green "global playwright-cli skill removed"
    else
      warn "$skill kept, it differs from the one Claudar installs: remove it by hand if it is not yours"
    fi
  fi

  if [ -f "$config" ] && printf '%s\n' "$CHROMIUM_CONFIG" | cmp -s - "$config"; then
    rm "$config" && green "global Playwright config removed"
    rmdir "${config%/*}" 2>/dev/null || true
  fi

  grep -qE '"name": *"@playwright/cli"' "$package/package.json" 2>/dev/null || return 0
  if grep -qsE '"@playwright/cli" *:' "$prefix"/lib/node_modules/*/package.json "$prefix"/lib/node_modules/@*/*/package.json; then
    return 0
  fi
  name_old_browsers "$package/node_modules/playwright-core/browsers.json"
  if npm uninstall -g --prefix "$prefix" @playwright/cli </dev/null >/dev/null 2>&1; then
    green "Playwright CLI removed from $prefix"
  else
    warn "old Playwright CLI not removed: npm uninstall -g --prefix $prefix @playwright/cli"
  fi
}

setup_playwright() {
  local dir
  dir="$(playwright_dir)"
  if ! has_playwright_cli && ! { install_playwright_cli && has_playwright_cli; }; then
    warn "Playwright CLI for Claudar by hand, then run install.sh again: npm install -g --prefix $dir/npm @playwright/cli@$PLAYWRIGHT_CLI_VERSION"
    return 0
  fi
  green "Playwright CLI $PLAYWRIGHT_CLI_VERSION for the sessions Claudar starts ($dir)"
  printf '%s\n' "$CHROMIUM_CONFIG" >"$dir/cli.config.json"

  rm -rf "$dir/skills-home"
  mkdir -p "$dir/skills-home"
  if ! in_scratch write_playwright_skill; then
    warn "playwright-cli skill not written: run install.sh again"
    return 0
  fi

  # Always asked and then started: only Playwright knows the revision it needs, and it exits 0 without the system libraries.
  if in_scratch claudar_playwright install-browser chromium && in_scratch chromium_starts; then
    green "Playwright Chromium ready"
    retire_global_playwright
  else
    warn "Chromium for Playwright is not ready: CLAUDAR_PLAYWRIGHT_DIR=$dir $CLAUDAR/scripts/playwright-cli install-browser chromium --with-deps"
  fi
}

setup_optional_tools() {
  [ "$with_deps" = 1 ] || return 0
  local PATH="$BIN:$PATH"
  need rtk "shorter command output in Claude sessions" install_rtk
  if command -v rtk >/dev/null 2>&1; then
    setup_rtk_hook
    keep_vitest_whole
  else warn "rtk by hand: curl -fsSL $RTK_INSTALLER | sh"; fi
  setup_playwright
}
