# A test session's `claudar-*` commands reach the real Claudar unless its herdr carries the port

A session started by an isolated Claudar inherits the environment of its herdr server, not of that
Claudar. Start the separate herdr with `CLAUDAR_PORT=<test port>`,
`XDG_STATE_HOME=<throwaway>/.local/state` and the worktree's `bin/` first on `PATH` (quoted: under
WSL it holds spaces), or `claudar-backlog`, `claudar-api` and `claudar-open` talk to port 3020.
