# The folder trust dialog as herdr reads it

Measured on Claude Code 2.1.353 and herdr 0.9.5, a separate herdr server (`--session gh462`), real
`claude` in two never-trusted places. Fixtures: `test/fixtures/trust-dialog.txt` (plain folder) and
`test/fixtures/trust-dialog-worktree.txt` (git worktree), both `pane read --source visible`.

- A plain folder asks "Trust this folder?", prints its path on its own line, and the options are
  "No, exit" / "Yes, I trust this folder".
- A git worktree asks "Trust this repository?" and prints, in a `│` gutter, the **main repo path**
  (what gets trusted), then `Opened from <worktree path>`. Claude Code itself breaks a long path at
  the screen width, with no hyphen and `recent-unwrapped` does not rejoin it.
- The options are not numbered and the cursor (`❯`) starts on "No, exit". No digit picks "Yes":
  `Down` then `Enter` does, confirmed with `pane send-keys` on both screens. So `yesKey` is `Down`
  and `Enter` confirms.
- The pane shows `agent_status: blocked` and an `agent: claude` before any session id exists.
- Answering writes the trust into the real `~/.claude.json` for that path: use throwaway folders.
- Only the `Opened from` line wrapped in the real capture. A wrapped main-repo path in the gutter is
  synthetic (the parser test builds it). The parser joins wrapped parts with `''` after trimming, so a
  space falling exactly on a wrap point would be lost.
