#!/usr/bin/env bash
# Installs Claudar for the person running it. Converges; safe to re-run.
#   install.sh [--profile example|<path to a profile.json>] [--no-deps]
# The profile is copied once to ~/.config/claudar/profile.json and never overwritten.
# Claudar's own rules and skills are not installed: the sessions it launches get them on their command
# line. practices/ is a catalog you pick from by hand.
# Linux, WSL (shown on Windows by WSLg) and macOS. What Claudar drives and is missing (Claude Code,
# herdr, zenity, a microphone recorder on WSL) is installed unless --no-deps, with rtk and Playwright CLI.
set -euo pipefail
CLAUDAR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN="$HOME/.local/bin"
green() { printf '\033[32m  ok\033[0m  %s\n' "$1"; }
warn()  { printf '\033[33mwarn\033[0m  %s\n' "$1"; }

profile_from="example"
with_deps=1
while [ $# -gt 0 ]; do
  case "$1" in
    --profile) profile_from="${2:?--profile needs a name or a path}"; shift 2 ;;
    --no-deps) with_deps=0; shift ;;
    *) echo "usage: install.sh [--profile example|<path>] [--no-deps]" >&2; exit 2 ;;
  esac
done
is_wsl=0
{ [ -n "${WSL_DISTRO_NAME:-}" ] || grep -qi microsoft /proc/version 2>/dev/null; } && is_wsl=1

if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)' 2>/dev/null; then
  warn "nothing installed: Node 24 or later is needed (node:sqlite). Install it, then re-run install.sh"
  exit 0
fi

# sudo from a terminal asks there; from an agent's shell, through Claudar (zenity when it is down).
as_root() {
  if [ "$(id -u)" = 0 ]; then "$@"
  elif [ -t 0 ]; then sudo "$@"
  else SUDO_ASKPASS="$CLAUDAR/bin/claudar-askpass" sudo -A "$@"; fi
}
pkg_install() {
  if [[ "$OSTYPE" == darwin* ]]; then command -v brew >/dev/null && brew install "$@"
  elif command -v apt-get >/dev/null; then as_root apt-get update -qq && as_root apt-get install -y -qq "$@"
  elif command -v dnf >/dev/null; then as_root dnf install -y -q "$@"
  elif command -v pacman >/dev/null; then as_root pacman -S --needed --noconfirm "$@"
  else return 1; fi
}
need() { # need <command> <what it is for> <install function>
  if command -v "$1" >/dev/null 2>&1; then green "$1 — present"
  elif [ "$with_deps" = 0 ]; then warn "$1 missing ($2), not installed: --no-deps"
  elif "$3"; then green "$1 installed ($2)"
  else warn "$1 missing ($2) and could not be installed: install it, then re-run"; fi
}
claude_new=0
install_claude() { curl -fsSL https://claude.ai/install.sh | bash >/dev/null && PATH="$BIN:$PATH" command -v claude >/dev/null && claude_new=1; }
# herdr's own manifest, checksum checked, the way herdr update reads it.
install_herdr() {
  command -v curl >/dev/null || pkg_install curl || return 1
  command -v jq >/dev/null || pkg_install jq || return 1
  local os arch tmp url sum
  case "$(uname -s)" in Linux) os=linux ;; Darwin) os=macos ;; *) return 1 ;; esac
  case "$(uname -m)" in x86_64|amd64) arch=x86_64 ;; aarch64|arm64) arch=aarch64 ;; *) return 1 ;; esac
  tmp="$(mktemp -d)"
  curl -fsSL --retry 3 -o "$tmp/latest.json" https://herdr.dev/latest.json || { rm -rf "$tmp"; return 1; }
  url="$(jq -r --arg t "$os-$arch" '.assets[$t] // empty' "$tmp/latest.json")"
  sum="$(jq -r --arg t "$os-$arch" '.sha256[$t] // empty' "$tmp/latest.json")"
  [ -n "$url" ] && [ ${#sum} -eq 64 ] && curl -fsSL --retry 3 -o "$tmp/herdr" "$url" \
    && [ "$( (sha256sum "$tmp/herdr" 2>/dev/null || shasum -a 256 "$tmp/herdr") | awk '{print $1}')" = "$sum" ] \
    && mkdir -p "$BIN" && install -m 755 "$tmp/herdr" "$BIN/herdr"
  local rc=$?; rm -rf "$tmp"; return $rc
}
install_zenity() { pkg_install zenity; }
install_jq() { pkg_install jq; }
install_tmux() { pkg_install tmux; }
install_parecord() { pkg_install pulseaudio-utils; }
install_pwrecord() {
  if command -v apt-get >/dev/null; then pkg_install pipewire-bin
  elif command -v dnf >/dev/null; then pkg_install pipewire-utils
  else pkg_install pipewire; fi
}

need claude "Claude Code, the sessions Claudar drives" install_claude
need herdr "the terminal the sessions run in" install_herdr
need jq "the status line data Claudar reads" install_jq
need zenity "sudo and secret prompts when Claudar is down" install_zenity
need tmux "the hidden Claude Code session behind dictation" install_tmux
if [ "$is_wsl" = 1 ]; then
  need parecord "the microphone under WSLg, which serves PulseAudio" install_parecord
elif [[ "$OSTYPE" == linux* ]] && ! command -v parecord >/dev/null 2>&1; then
  need pw-record "the microphone, through PipeWire" install_pwrecord
fi
# herdr's hooks tell Claudar what each Claude session is doing.
if command -v herdr >/dev/null 2>&1; then
  if herdr integration status 2>/dev/null | grep -q '^claude: current'; then green "herdr Claude Code integration — current"
  elif herdr integration install claude >/dev/null 2>&1; then green "herdr Claude Code integration installed"
  else warn "herdr Claude Code integration not installed: herdr integration install claude"; fi
fi
[ "$claude_new" = 1 ] && warn "Claude Code was just installed: run claude once in a terminal to sign in"

. "$CLAUDAR/scripts/optional-tools.sh"
setup_optional_tools

# Claudar was named claude-cockpit until 2026-12-10. Its units stop, its state and profile move once,
# and the old paths stay as links for the sessions and scripts that still name them.
old_units="$HOME/.config/systemd/user"
for unit in claude-cockpit.service claude-cockpit-runner.service; do
  [ -f "$old_units/$unit" ] || continue
  systemctl --user disable --now "$unit" >/dev/null 2>&1 || true
  rm -f "$old_units/$unit" && green "old unit $unit stopped and removed"
done
for pair in "$HOME/.local/state/claude-cockpit:$HOME/.local/state/claudar" \
            "${XDG_CONFIG_HOME:-$HOME/.config}/claude-cockpit:${XDG_CONFIG_HOME:-$HOME/.config}/claudar"; do
  old="${pair%%:*}"; new="${pair##*:}"
  if [ -d "$old" ] && [ ! -L "$old" ] && [ ! -e "$new" ]; then
    mv "$old" "$new" && ln -s "$new" "$old" && green "moved $old to $new, the old path is a link"
  fi
done
rm -f "${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/scalable/apps/claude-cockpit.svg"

# The workstation's profile: where the repos are, the ticket keys, the integrations it has.
profile_dir="${XDG_CONFIG_HOME:-$HOME/.config}/claudar"
case "$profile_from" in
  */*|*.json) template="$profile_from" ;;
  *) template="$CLAUDAR/profiles/$profile_from.json" ;;
esac
if [ -f "$profile_dir/profile.json" ]; then
  green "profile — $profile_dir/profile.json kept as it is"
elif [ -f "$template" ]; then
  mkdir -p "$profile_dir" && install -m 600 "$template" "$profile_dir/profile.json" && green "profile created from $(basename "$template"): edit $profile_dir/profile.json"
  # The page offers its welcome for an example profile nobody has filled in yet, not for one handed in.
  if [ "$profile_from" = example ]; then : > "$profile_dir/welcome-pending"; fi
else
  warn "no profile template $template — Claudar runs with every integration off"
fi

node "$CLAUDAR/web/build.mjs" >/dev/null && green "page built (web/out/index.html)" \
  || warn "page not built: see the error above"

mkdir -p "$BIN"
# claudar-api and claudar-open moved to their addons: drop the links this script made before.
for moved in claudar-api claudar-open; do
  if [ "$(readlink "$BIN/$moved" 2>/dev/null)" = "$CLAUDAR/bin/$moved" ]; then rm -f "$BIN/$moved"; fi
done
for tool in claudar claudar-statusline-tap claudar-statusline claudar-secret claudar-askpass claudar-backlog claudar-report claudar-gate claudar-relaunch; do
  [ -e "$CLAUDAR/bin/$tool" ] || continue
  if [ "$(readlink -f "$BIN/$tool" 2>/dev/null)" = "$CLAUDAR/bin/$tool" ]; then
    green "$tool — up to date"
  else
    ln -sfn "$CLAUDAR/bin/$tool" "$BIN/$tool" && green "$tool linked"
  fi
done
# The old command names point at the new ones while sessions, hooks and the status line still call them.
for pair in claude-cockpit:claudar cockpit-statusline-tap:claudar-statusline-tap cockpit-statusline:claudar-statusline \
            cockpit-secret:claudar-secret cockpit-askpass:claudar-askpass; do
  old="$BIN/${pair%%:*}"; new="$BIN/${pair##*:}"
  if [ -L "$old" ] && [ "$(readlink "$old")" != "$new" ]; then ln -sfn "$new" "$old" && green "$(basename "$old") now points to $(basename "$new")"; fi
done
# A command no longer shipped leaves a dangling link behind: remove ours, nothing else.
for link in "$BIN"/claudar* "$BIN"/claude-cockpit "$BIN"/cockpit-*; do
  [ -L "$link" ] && [ ! -e "$link" ] || continue
  case "$(readlink "$link")" in "$CLAUDAR"/bin/*|"$BIN"/claudar-*) rm "$link" && green "$(basename "$link") removed, no longer shipped" ;; esac
done

# Claudar's rules and skills reach the sessions it launches through their command line: the links an
# earlier install made in ~/.claude go.
node "$CLAUDAR/scripts/unlink-claudar-layer.mjs" "$CLAUDAR" | while read -r what; do green "$what unlinked: only the sessions Claudar starts get it now"; done

# The rules of the person's own profile: linked, so editing them updates every session.
rules="${CLAUDE_HOME:-$HOME/.claude}/rules"
mkdir -p "$rules"
profile_rules="$(node -e 'try { const p = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); if (p.profileRules) console.log(p.profileRules) } catch {}' "$profile_dir/profile.json")"
# profileRules is a folder of the person's own rules (a path, ~ allowed), or the name of one under profiles/.
profile_rules="${profile_rules/#\~/$HOME}"
case "$profile_rules" in
  "") rules_dir="" ;;
  /*) rules_dir="$profile_rules" ;;
  *) rules_dir="$CLAUDAR/profiles/$profile_rules" ;;
esac
extra_rules=()
[ -n "$rules_dir" ] && [ -d "$rules_dir" ] && compgen -G "$rules_dir/*.md" >/dev/null && extra_rules=("$rules_dir"/*.md)
for rule in ${extra_rules[@]+"${extra_rules[@]}"}; do
  name="$(basename "$rule")"
  if [ "$(readlink -f "$rules/$name" 2>/dev/null)" = "$(readlink -f "$rule")" ]; then green "rule $name — up to date"
  elif [ -e "$rules/$name" ] && [ ! -L "$rules/$name" ]; then warn "rule $name — $rules/$name exists and is not ours, left alone"
  else ln -sfn "$rule" "$rules/$name" && green "rule $name linked"; fi
done
# A rule no longer there leaves a dangling link behind: remove ours, nothing else.
for link in "$rules"/*.md; do
  [ -L "$link" ] && [ ! -e "$link" ] || continue
  case "$(readlink "$link")" in "$CLAUDAR"/profiles/*-rules/*|"${rules_dir:-/nonexistent}"/*|*/cockpit/rules/personal-cockpit-*) rm "$link" && green "rule $(basename "$link") removed, no longer shipped" ;; esac
done

# Autocompact writes its handoff notes into each session's project, under .claudar/: ignored
# by git for every repo at once through the global excludes file, so no repo needs a commit for it.
excludes="$(git config --global --get core.excludesFile 2>/dev/null || true)"
excludes="${excludes/#\~/$HOME}"
[ -n "$excludes" ] || excludes="${XDG_CONFIG_HOME:-$HOME/.config}/git/ignore"
mkdir -p "$(dirname "$excludes")"
if grep -qxF '.claudar/' "$excludes" 2>/dev/null; then green ".claudar/ — already ignored by git"
else printf '.claudar/\n' >> "$excludes" && green ".claudar/ added to $excludes"; fi

# Skill links left dangling by the rename from cockpit.
skills="${CLAUDE_HOME:-$HOME/.claude}/skills"
for link in "$skills"/cockpit-*; do
  [ -L "$link" ] && [ ! -e "$link" ] && rm "$link" && green "skill $(basename "$link") removed, renamed claudar-${link##*/cockpit-}"
done

# The status line already receives the rate limits and the cache state from Claude Code; the tap
# copies them to a file Claudar reads, so the limits cost no request.
statusline="${CLAUDE_HOME:-$HOME/.claude}/statusline.sh"
tap_line='printf %s "$input" | "$HOME/.local/bin/claudar-statusline-tap" >/dev/null 2>&1 &'
if [ ! -f "$statusline" ]; then
  adopted=0
  node "$CLAUDAR/scripts/adopt-statusline.mjs" || adopted=$?
  case $adopted in
    0) green "status line set to claudar-statusline" ;;
    2) green "status line — already claudar-statusline" ;;
    *) green "status line — your own settings kept" ;;
  esac
elif grep -qF 'claudar-statusline-tap' "$statusline"; then
  green "status line tap — already there"
elif grep -qF 'cockpit-statusline-tap' "$statusline"; then
  sed -i.bak 's|cockpit-statusline-tap|claudar-statusline-tap|' "$statusline" && rm -f "$statusline.bak" && green "status line tap renamed claudar-statusline-tap"
elif grep -qE '^input=\$\(cat\)$' "$statusline"; then
  awk -v line="$tap_line" '{ print } /^input=\$\(cat\)$/ && !done { print line; done = 1 }' "$statusline" > "$statusline.tmp" \
    && cat "$statusline.tmp" > "$statusline" && rm "$statusline.tmp" && green "status line tap added"
else
  warn "status line does not read stdin into \$input — add by hand: $tap_line"
fi

# The question hook now ships in the plugin of the sessions Claudar starts: an older install left one
# in the developer's settings.
case "$(node "$CLAUDAR/scripts/drop-question-hook.mjs")" in
  removed) green "question hook removed from settings.json" ;;
  absent) ;;
  *) warn "settings.json not understood: remove the AskUserQuestion hook marked claudar by hand if it is there" ;;
esac

if [ "$is_wsl" = 1 ] && [ ! -d /run/systemd/system ]; then
  warn "WSL without systemd: add [boot] systemd=true to /etc/wsl.conf, run wsl --shutdown from Windows, then re-run this install"
elif [[ "$OSTYPE" == darwin* ]]; then
  warn "macOS: no launchd agent yet, run claudar serve and claudar runner by hand"
elif command -v systemctl >/dev/null 2>&1; then
  units="$HOME/.config/systemd/user"
  mkdir -p "$units"
  . "$CLAUDAR/scripts/service-path.sh"
  services_path="$(service_path)"
  for unit in claudar.service claudar-runner.service; do install_unit "$CLAUDAR/systemd/$unit" "$units" "$services_path"; done
  green "services' PATH: $services_path"
  # Claudar's own runner: its address and a token of its own (not a Claude token), made once.
  runner_env="$HOME/.local/state/claudar/runner/runner.env"
  if [ ! -s "$runner_env" ]; then
    mkdir -p "$(dirname "$runner_env")"
    (umask 077 && printf 'CLAUDE_RUNNER_HOST=127.0.0.1\nCLAUDE_RUNNER_PORT=3021\nCLAUDE_RUNNER_TOKEN=%s\n' "$(node -e 'process.stdout.write(require("crypto").randomBytes(24).toString("hex"))')" > "$runner_env")
  fi
  systemctl --user daemon-reload
  # The runner is part of Claudar: claudar.service pulls it in and stops or restarts it, so it has no login start of its own.
  systemctl --user disable claudar-runner.service >/dev/null 2>&1
  systemctl --user enable claudar.service >/dev/null 2>&1
  systemctl --user restart claudar.service && green "claudar.service running on 127.0.0.1:${CLAUDAR_PORT:-3020}, a browser asks once for the code: claudar code" \
    || warn "service did not start — journalctl --user -u claudar"
  systemctl --user is-active --quiet claudar-runner.service && green "claudar-runner.service running on 127.0.0.1:3021 with it" \
    || warn "runner did not start — journalctl --user -u claudar-runner"
else
  warn "no systemctl — run claudar serve by hand"
fi

# A launcher in the desktop menu: Claudar opens as its own app window, not a browser tab.
# Chrome gives that window the app_id chrome-<host>_<path, / as _>-<profile>. COSMIC's dock matches
# an app_id to the launcher's FILE name, not to StartupWMClass, so the file carries that name. The
# icon is named by its path: a user icon dir has no index.theme, and COSMIC skips a theme dir without one.
apps="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
if [[ "$OSTYPE" != darwin* ]] && mkdir -p "$apps" "${XDG_DATA_HOME:-$HOME/.local/share}/icons" 2>/dev/null; then
  icons="${XDG_DATA_HOME:-$HOME/.local/share}/icons"
  icon="$icons/hicolor/scalable/apps/claudar.svg"
  mkdir -p "$(dirname "$icon")"
  install -m 644 "$CLAUDAR/icon.svg" "$icon"
  rm -f "$icons/claudar.svg"
  command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -q -t "$icons/hicolor" >/dev/null 2>&1 || true
  # The page moved from 127.0.0.1 to localhost on 2026-12-10, and the app_id with it.
  rm -f "$apps/claudar.desktop" "$apps/chrome-127.0.0.1__-Default.desktop"
  cat > "$apps/chrome-localhost__-Default.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Claudar
Comment=Le radar de tes sessions Claude Code
Exec=$HOME/.local/bin/claudar open
Icon=$icon
Terminal=false
Categories=Development;
StartupWMClass=chrome-localhost__-Default
DESKTOP
  command -v update-desktop-database >/dev/null && update-desktop-database "$apps" >/dev/null 2>&1
  green "desktop launcher: Claudar"
fi
# WSLg builds the Windows Start menu entries from the system launchers only, and reads Icon= as a
# theme name: one more copy there, the icon in the system hicolor theme.
if [ "$is_wsl" = 1 ]; then
  sys_desktop="/usr/share/applications/claudar.desktop"
  sed -e "s|^Icon=.*|Icon=claudar|" "$apps/chrome-localhost__-Default.desktop" > "${TMPDIR:-/tmp}/claudar.desktop"
  if cmp -s "${TMPDIR:-/tmp}/claudar.desktop" "$sys_desktop" && cmp -s "$CLAUDAR/icon.svg" /usr/share/icons/hicolor/scalable/apps/claudar.svg; then
    green "Windows Start menu entry (WSLg) — up to date"
  elif as_root install -D -m 644 "$CLAUDAR/icon.svg" /usr/share/icons/hicolor/scalable/apps/claudar.svg \
    && as_root install -m 644 "${TMPDIR:-/tmp}/claudar.desktop" "$sys_desktop"; then
    green "Windows Start menu entry (WSLg): Claudar, under the distro's folder"
  else
    warn "no Windows Start menu entry: sudo refused; claudar open still works"
  fi
  rm -f "${TMPDIR:-/tmp}/claudar.desktop"
fi

case ":$PATH:" in
  *":$BIN:"*) ;;
  *) warn "$BIN is not on your PATH: add it, or run $BIN/claudar" ;;
esac
green "open it: claudar open (the page asks once for the code: claudar code); side panel: load $CLAUDAR/extension unpacked in chrome://extensions"
