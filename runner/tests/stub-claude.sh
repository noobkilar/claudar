#!/usr/bin/env bash
# Stands in for `claude` in tests: echoes the prompt length and the working directory back as JSON.
[ "$1" = "--version" ] && { echo "9.9.9 (stub)"; exit 0; }
prompt=$(cat)
case "$prompt" in
  FAIL*) echo '{"type":"result","is_error":true,"result":"stub failure"}'; exit 1 ;;
  GARBLED*) echo 'not json at all'; exit 1 ;;
  SLOW*) sleep 5 ;;
esac
mode=$(printf '%s\n' "$@" | grep -A1 -x -- '--permission-mode' | tail -1)
denied=$(printf '%s\n' "$@" | grep -A1 -x -- '--disallowedTools' | tail -1 | cut -d' ' -f1-2)
# The stream: a first and a last rate_limit_event around the run, then the result line.
limit_event() { printf '{"type":"rate_limit_event","rate_limit_info":{"unifiedWindows":{"five_hour":{"utilization":%s,"resetsAt":1796781600},"seven_day":{"utilization":%s,"resetsAt":1797256800}}}}\n' "$1" "$2"; }
limit_event 0.11 0.18
limit_event 0.14 0.19
printf '{"type":"result","result":"cwd=%s tools=%s mode=%s denied=%s config=%s sys=%s model=%s","num_turns":3,"duration_ms":12,"is_error":false,"total_cost_usd":0.25,"usage":{"input_tokens":5,"output_tokens":7,"cache_read_input_tokens":100,"cache_creation_input_tokens":50},"modelUsage":{"claude-opus-5-5":{}}}\n' "$PWD" "$(printf '%s ' "$@" | grep -o 'Read Grep[^-]*' | head -c 40)" "$mode" "$denied" "${CLAUDE_CONFIG_DIR:-}" "$(printf "%s\n" "$@" | grep -c -x -- "--system-prompt")" "$(printf '%s\n' "$@" | grep -A1 -x -- '--model' | tail -1)"
