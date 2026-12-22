# A throwaway Claudar driving real Claude sessions: what the earlier insights leave out

Seen on Claude Code 2.1.352, herdr 0.9.5, with a separate `herdr --session <n> server` under a throwaway `HOME`.

- `$HOME/.claude/settings.json` must carry the herdr `SessionStart` hook
  (`bash ~/.claude/hooks/herdr-agent-state.sh session`): without it herdr never learns the session id, the
  orchestrator stays `isLive: false` and a plan step never opens. Link only `.claude/.credentials.json` to the
  real one; a trimmed `.claude.json` (onboarding, `userID`, `oauthAccount`) is enough.
- A trust dialog per new folder: a loop that reads each pane and sends `Down`, `Enter` on "Yes, I trust this folder".
- `claudar-gate` and `claudar-report` come from the `bin/` first on the herdr server's `PATH`; the sessions still
  `cd` into the real checkout if the spec path is reachable, keep the tree clean.
- `.claudar/` is in the sample repo's `.git/info/exclude`: the flow file is never committed, so editing it asks for
  the card again and `git reset --hard` leaves it alone.
- Claude's empty-prompt placeholder starts with a reverse-video cursor letter, which `isPromptEmpty` reads as
  typed text: the orchestrator's news is "not delivered" until a space is typed in its box. A dimmed
  suggestion in the box needs `Tab` then `Enter` to be sent, `Enter` alone does nothing.
- After the flow file card is approved the real orchestrator calls `start_work` again by itself: call it once
  through `/mcp?o=o1` and leave the orchestrator undelivered, or a second work opens.
- A plan session that reports with a dirty cwd (`changements non commités`) stays open and its row holds the work
  folder (also on `main`): close its pane, or `build` stays `ready`.
- `ls -d` of `~/.claude/projects/*` starts with `-`: pass `--` to `grep`.
