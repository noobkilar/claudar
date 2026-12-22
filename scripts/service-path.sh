# shellcheck shell=bash
# Sourced by install.sh. A user service gets systemd's PATH, not the developer's shell's, so the
# units carry one written from that shell. Uses the installer's is_wsl.

# What the services, and the sessions started under them, run by name.
SERVICE_TOOLS="node claude herdr git gh glab jq tmux python3 ccusage spec-tracker claude-build rtk parecord pw-record zenity"

has_service_tool() {
  local tool
  for tool in $SERVICE_TOOLS; do
    [ -f "$1/$tool" ] && [ -x "$1/$tool" ] && return 0
  done
  return 1
}

service_path() {
  local entries=() dir kept=":" node_dir
  IFS=: read -r -a entries <<<"$PATH"
  for dir in ${entries[@]+"${entries[@]}"}; do
    case "$dir" in
      */fnm_multishells/*) continue ;; # gone when the shell that made it closes
      /mnt/[a-z]/*) [ "${is_wsl:-0}" = 1 ] && continue ;; # Windows' own programs
      /*) ;;
      *) continue ;;
    esac
    [ "$dir" = "$HOME/.local/bin" ] || has_service_tool "$dir" || continue
    case "$kept" in *":$dir:"*) ;; *) kept="$kept$dir:" ;; esac
  done
  # A Node reached only through a folder left out above is named by where it really lives.
  node_dir="$(command -v node)" && node_dir="${node_dir%/*}"
  case "$kept" in
    *":$node_dir:"*) ;;
    *) kept=":$(node -p 'require("path").dirname(process.execPath)')$kept" ;;
  esac
  for dir in "$HOME/.local/bin" /usr/local/bin /usr/bin /bin; do
    case "$kept" in *":$dir:"*) ;; *) kept="$kept$dir:" ;; esac
  done
  kept="${kept#:}"
  printf %s "${kept%:}"
}

install_unit() { # install_unit <unit file> <units folder> <PATH>
  local value="$3" tmp status=0
  # To systemd, % starts a specifier and \ and " are read inside the quotes.
  value="${value//\\/\\\\}"
  value="${value//\"/\\\"}"
  value="${value//\%/%%}"
  tmp="$(mktemp)" || return 1
  UNIT_PATH_LINE="Environment=\"PATH=$value\"" awk '/^Environment=PATH=/ { print ENVIRON["UNIT_PATH_LINE"]; next } { print }' "$1" >"$tmp" &&
    install -m 644 "$tmp" "$2/${1##*/}" || status=1
  rm -f "$tmp"
  return "$status"
}
