# A `claude -p --resume` run from a session takes its herdr pane

The child inherits `HERDR_PANE_ID`, so herdr's hook reports its id for the pane. Seen with herdr
0.9.5 and Claude Code 2.1.350: a new `claude -p` leaves the pane on its session, a `--resume` takes
it. A check that only runs `claude -p` once reproduces nothing.

`server/panesessions.mjs` corrects the snapshot, so Claudar is safe; herdr itself still shows the
child's id. When trying hooks by hand, run `env -u HERDR_PANE_ID claude -p …`.
