# A tab herdr restores runs a bare `claude --resume <id>`, outside Claudar

« hors Claudar : pas d'autocompact » on a session Claudar started means herdr restored its tab (after a
machine restart: several `claude` processes share one start second, parent `bash`). The command comes
back without `CLAUDAR_SESSION=1`, `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, `--plugin-dir` (rules, skills) and
`--remote-control`. Check with `tr '\0' '\n' < /proc/<pid>/environ` and `ps -o args`, and the status file
under `$XDG_RUNTIME_DIR/claudar/status/<id>.json` (`is_claudar: false`).

The fix is to reopen the session through `launcher.resume`: the « Hors Claudar » button on its row does
it (`POST /resume` with `replaceLive`). Nothing can add the mark to a running process.
