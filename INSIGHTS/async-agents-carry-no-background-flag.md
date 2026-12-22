# An agent in the background carries no `run_in_background`

Claude Code launches `Agent` calls asynchronously with the flag left out of the tool input, so the
call alone cannot tell a background agent from one that answers in the call. The result does: it
starts with `Async agent launched`. `server/bgtasks.mjs` reads that. The meta file of a subagent
(`finished`) says only whether it still runs, not how it was launched.
