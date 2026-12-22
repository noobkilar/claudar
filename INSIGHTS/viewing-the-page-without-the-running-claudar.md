# Viewing the page in a browser without a second Claudar

A second `server/main.mjs` on another port is not isolated by itself: it drives the same herdr
sessions (prompts, compaction, notifications). Isolate it, and the real server can run:

- `HOME` set to a throwaway folder (state, drafts, transcripts);
- `HERDR_SOCKET_PATH` set to a fake herdr: a unix socket that answers each JSON line
  `{ id, method }` with `{ id, result }`, `session.snapshot` returning one `claude` agent whose
  `agent_session.value` names a transcript under `$HOME/.claude/projects/<any>/<id>.jsonl`;
- `CLAUDAR_PORT` on a free port, and no other environment than `PATH`.

A stub (`createServer()` from `server/http.mjs` with a fake `hub`) is enough for a screenshot of
the page alone, but it loads none of `main.mjs`'s wiring.

With `playwright-cli`:

- `run-code` stops on a native `confirm()`: replace `window.confirm` in an init script.
- The settings dialog is still open after a reload: check `dialog[open]` before clicking
  `#open-settings`.
