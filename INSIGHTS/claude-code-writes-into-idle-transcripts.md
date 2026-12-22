# Claude Code writes into transcripts of sessions that take no turn

An idle transcript still grows. Installing or updating a plugin appends a timestamped
`system/informational` line ("Plugins: <name> installed and active.") to every open session at
once (24 sessions within 3 s on 2026-12-18). About once an hour, lines with no `timestamp` are
added too: `artifact-autoreact-ledger`, `artifact-comment-monitor`, `cost-state`, `last-prompt`.

So neither the file's mtime nor "the last line with a timestamp" says when a session last worked.
`hub.mjs` takes `lastActivityAt` from conversation lines only (GH-516). Before blaming a keep-alive,
check `state.json` `.keepAlive` and grep the transcripts for the ping text: on 2026-12-18 both were
empty while every card showed the same time.
