#!/usr/bin/env bash
# Removes what install.sh produced for the person running it. Converges; safe to re-run.
# The profile, the state and every tool shared with other programs stay.
set -euo pipefail
CLAUDAR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN="$HOME/.local/bin"
claude_dir="${CLAUDE_HOME:-$HOME/.claude}"
config_dir="${XDG_CONFIG_HOME:-$HOME/.config}/claudar"
data_dir="${XDG_DATA_HOME:-$HOME/.local/share}"
removed=0
green() { printf '\033[32m  ok\033[0m  %s\n' "$1"; }
warn()  { printf '\033[33mwarn\033[0m  %s\n' "$1"; }
gone()  { removed=$((removed + 1)); green "$1"; }

if [ $# -gt 0 ]; then echo "usage: uninstall.sh" >&2; exit 2; fi

# The units and the launcher run $BIN/claudar: another checkout's install is not ours to remove.
if [ -L "$BIN/claudar" ] && [ -e "$BIN/claudar" ]; then
  target="$(readlink -f "$BIN/claudar")"
  if [ "$target" != "$(readlink -f "$CLAUDAR/bin/claudar")" ]; then
    warn "Claudar is installed from another checkout, nothing removed: bash ${target%/bin/claudar}/uninstall.sh"
    exit 1
  fi
fi

as_root() {
  if [ "$(id -u)" = 0 ]; then "$@"
  elif [ -t 0 ]; then sudo "$@"
  else SUDO_ASKPASS="$CLAUDAR/bin/claudar-askpass" sudo -A "$@"; fi
}

units="$HOME/.config/systemd/user"
units_removed=0
for unit in claudar.service claudar-runner.service; do
  [ -f "$units/$unit" ] || continue
  if command -v systemctl >/dev/null 2>&1 && ! systemctl --user disable --now "$unit" >/dev/null 2>&1; then
    warn "$unit may still be running: systemctl --user stop $unit"
  fi
  rm -f "$units/$unit"
  units_removed=1
  gone "$unit stopped and removed"
done
if [ "$units_removed" = 1 ] && command -v systemctl >/dev/null 2>&1; then
  systemctl --user daemon-reload >/dev/null 2>&1 || warn "units not reloaded: systemctl --user daemon-reload"
fi

if command -v node >/dev/null 2>&1; then
  if changes="$(node "$CLAUDAR/scripts/remove-claude-settings.mjs")"; then
    while read -r what; do [ -z "$what" ] || gone "$what"; done <<<"$changes"
  else warn "$claude_dir/settings.json not understood: remove the AskUserQuestion hook and the statusLine by hand"; fi
  while read -r what; do [ -z "$what" ] || gone "$what unlinked"; done \
    <<<"$(node "$CLAUDAR/scripts/unlink-claudar-layer.mjs" "$CLAUDAR")"
else
  warn "node missing, settings.json left as it is: install Node 24, then bash $CLAUDAR/uninstall.sh"
fi

statusline="$claude_dir/statusline.sh"
tap_line='printf %s "$input" | "$HOME/.local/bin/claudar-statusline-tap" >/dev/null 2>&1 &'
if [ -f "$statusline" ] && grep -qxF "$tap_line" "$statusline"; then
  { grep -vxF "$tap_line" "$statusline" || [ $? = 1 ]; } > "$statusline.tmp"
  cat "$statusline.tmp" > "$statusline"
  rm "$statusline.tmp"
  gone "status line tap removed"
elif [ -f "$statusline" ] && grep -qF 'claudar-statusline-tap' "$statusline"; then
  warn "$statusline calls claudar-statusline-tap in a line of your own: remove it by hand"
fi

# Read before the links go: the profile says where the person's rules are.
rules_dir=""
if [ -f "$config_dir/profile.json" ] && command -v node >/dev/null 2>&1; then
  rules_dir="$(node -e 'try { const p = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); if (p.profileRules) console.log(p.profileRules) } catch {}' "$config_dir/profile.json")"
  rules_dir="${rules_dir/#\~/$HOME}"
  case "$rules_dir" in ""|/*) ;; *) rules_dir="$CLAUDAR/profiles/$rules_dir" ;; esac
fi
for link in "$claude_dir"/rules/*.md; do
  [ -L "$link" ] || continue
  name="$(basename "$link")"
  case "$(readlink "$link")" in
    "${rules_dir:-/nonexistent}/$name"|"$CLAUDAR"/profiles/*-rules/"$name") rm "$link"; gone "rule $name unlinked" ;;
  esac
done

for link in "$BIN"/claudar*; do
  [ -L "$link" ] || continue
  case "$(readlink "$link")" in "$CLAUDAR"/bin/*) rm "$link"; gone "$(basename "$link") unlinked" ;; esac
done
for link in "$BIN"/claude-cockpit "$BIN"/cockpit-*; do
  [ -L "$link" ] || continue
  case "$(readlink "$link")" in "$BIN"/claudar|"$BIN"/claudar-*|"$CLAUDAR"/bin/*) rm "$link"; gone "$(basename "$link") unlinked" ;; esac
done

if [ -f "$CLAUDAR/web/out/index.html" ]; then
  rm "$CLAUDAR/web/out/index.html"
  rmdir "$CLAUDAR/web/out" 2>/dev/null || true
  gone "built page removed"
fi

playwright="${CLAUDAR_PLAYWRIGHT_DIR:-$data_dir/claudar/playwright}"
if [ -d "$playwright" ]; then
  rm -rf "$playwright"
  rmdir "$data_dir/claudar" 2>/dev/null || true
  gone "Claudar's Playwright CLI and its browsers removed"
fi

our_exec="Exec=$HOME/.local/bin/claudar open"
launcher="$data_dir/applications/chrome-localhost__-Default.desktop"
if [ -f "$launcher" ] && grep -qxF "$our_exec" "$launcher"; then
  rm "$launcher"
  command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$data_dir/applications" >/dev/null 2>&1 || true
  gone "desktop launcher removed"
fi
icon="$data_dir/icons/hicolor/scalable/apps/claudar.svg"
if [ -f "$icon" ]; then
  rm "$icon"
  command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -q -t "$data_dir/icons/hicolor" >/dev/null 2>&1 || true
  gone "icon removed"
fi

# The WSLg copies under /usr/share; the variable lets the tests point elsewhere.
share="${CLAUDAR_SYSTEM_SHARE:-/usr/share}"
sys_desktop="$share/applications/claudar.desktop"
sys_icon="$share/icons/hicolor/scalable/apps/claudar.svg"
if [ -f "$sys_desktop" ] && grep -qxF "$our_exec" "$sys_desktop"; then
  sys_files=("$sys_desktop")
  [ -f "$sys_icon" ] && sys_files=("$sys_icon" "$sys_desktop")
  if as_root rm -f "${sys_files[@]}"; then gone "Windows Start menu entry removed"
  else warn "Windows Start menu entry kept, sudo refused: sudo rm ${sys_files[*]}"; fi
fi

if [ "$removed" = 0 ]; then
  green "nothing to remove"
  exit 0
fi
echo
echo "Kept on purpose:"
echo "  profile and state: rm -rf $config_dir $HOME/.local/state/claudar"
echo "  .claudar/ in your global git excludes"
echo "  addons you installed: rm -rf $data_dir/claudar/addons"
echo "  Claude Code, herdr, jq, zenity, tmux, the recorder and rtk"
echo "  rtk's Claude hook: rtk init -g --uninstall"
echo "  herdr's Claude hooks: herdr integration uninstall claude"
