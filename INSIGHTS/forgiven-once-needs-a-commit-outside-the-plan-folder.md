# Reproducing "forgiven once" on a real flow session

`readHead` leaves the plan folder out of a work's head: a commit that only touches `docs/superpowers/plans/...`
does not move it, so the proofs stay current and `forgiven` never appears (that is why a hand-made commit once
"only reopened the gate").

- Commit a file outside the plan folder in the work folder after the real `build` session recorded both `build`
  and `tests` proofs (a node watcher polling `state.json`, `flows[].proofs.<gate>.seq > sessions.build.seq`).
- Expected: the session ends, `work.forgiven.build` is `true`, `failures` stays empty, a second `build` session
  opens. Repeat the commit: `failures.build` is 1. A clean third session clears it.
- `state.json` keeps works under `flows[]`, not `works[]`.
- Lot sessions on a tiny task finish in about a minute: send `stop_work` as soon as both panes read `working`.
  The proof is that both rows leave `work.sessions` and no pane opens afterwards; the sessions end by themselves.
