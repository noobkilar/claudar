---
name: claudar-backlog
description: Use when work is left for later (a follow-up, a bug noticed on the side, a next step that outlives the session), when the developer mentions the backlog or a todo, or when the prompt carries `[todo:<id>]`.
---

# Claudar's backlog

The developer reads it in Claudar's header.

```bash
claudar-backlog list [--repo <repo>] [--all]
claudar-backlog add "<title>" [--note <text>] [--repo <repo>] [--ticket <url>]
claudar-backlog done <id>
claudar-backlog link <id> <url>
```

- `list` first: add only when no task covers it already.
- A prompt carrying `[todo:<id>]` comes from a task: run `claudar-backlog done <id>` once the work
  has landed, not before.
- Exit 0 done, 1 refused input, 2 Claudar not running and nothing was saved: say so.
