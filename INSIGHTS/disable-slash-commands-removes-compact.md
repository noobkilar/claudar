# `--disable-slash-commands` also removes `/compact`

Seen on Claude Code 2.1.346. A session started with it answers `/compact` with "Unknown command",
so Claudar's autocompact, which types it, would silently fail. To slim a launched session, restrict
`--tools`: leaving `Skill` out already drops the skill list, and the built-in commands stay.

Headless measures (`claude -p`) do not show the loss: type `/compact` into a real pane.
