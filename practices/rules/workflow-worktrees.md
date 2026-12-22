## Worktrees and Docker slots have one folder each

`<projects>` is the folder that holds the repos' main checkouts.

- A worktree is created at `<projects>/.worktrees/<repo>-<ticket>`, never inside a repo or beside
  it: `git worktree add --no-track -b <branch> <projects>/.worktrees/<repo>-<ticket> origin/<base>`.
  This applies to any skill or tool that proposes another place.
- A running Docker stack takes a numbered slot, `<projects>/.slots/<n>/`, freed when it stops.

A repo's own rules win.
