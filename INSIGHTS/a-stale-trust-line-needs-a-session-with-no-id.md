# A stale « Faire confiance » line cannot be raced: hold the session id back

Seen on Claude Code 2.1.353, herdr 0.9.5. After the dialog is answered in the terminal, the session id arrives within
seconds and the page drops the held line; a click on it needs a faster hand than `playwright-cli` has, and a
`research` session that only replies closes itself before the click. To get the 409 and its toast on purpose, rename
the throwaway `$HOME/.claude/hooks/herdr-agent-state.sh` for that one session: it never reports an id, the child
stays `isHeld` after the answer, the page keeps the question, and the click reads a pane that is no longer the dialog.
Put the file back afterwards.

- The held question for a worktree names the main repo, not the worktree (what the dialog trusts).
- A throwaway `HOME` keeps the trust in its own `.claude.json`: `grep -c qa462 ~/.claude.json` stayed 0.
- `bypassPermissions` as default mode in the throwaway `settings.json`, to get a non-trust startup dialog, was refused
  by the auto-mode classifier: that case has no real run.
