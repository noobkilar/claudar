# Driving the merge gate on a real server without real sessions

Seed `state.json` before starting `server/main.mjs` (throwaway `HOME`, fake herdr): one orchestrator
`{ id, pane, sessionId, startedAt }` whose pane and a hosting `e2e` session both appear in the fake
`session.snapshot` (each with a transcript under `$HOME/.claude/projects/`), and one work whose proofs
before `merge` are added with `addProof` at `readHead(folder, planFolder).head`. A stub `gh` that
remembers the pull request does the rest; `claudar-gate merge` runs from the repo with
`CLAUDE_CODE_SESSION_ID` set to the hosting session.

- `work.isDone` is set only once `work.sessions` is empty: with a hosting row kept, assert `isEndTold`.
- Piping the runner into `head` kills it on SIGPIPE before it writes its results: redirect to a file.
