# Driving a test Claudar over HTTP, and stopping it

- `POST /start` takes `repo` (a folder of the workspace), not `cwd`: a `cwd` is ignored and the session
  opens in the workspace root.
- A plan step that waits for its folder starts only while its orchestrator's tab is open. Closed, it stays
  `open` for good, which reads like a failed restart.
- `setsid nohup node server/main.mjs &` makes `$!` something other than the server: find its pid with
  `ss -ltnp` on the test port.
- Killing the test server leaves its voice tmux behind:
  `tmux -S <test HOME>/.local/state/claudar/voice/tmux.sock kill-server`.
