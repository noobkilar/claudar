# A plugin's `bin/` comes after the PATH, and `playwright-cli` ignores `CLAUDE_CONFIG_DIR`

Seen on Claude Code 2.1.347 and @playwright/cli 0.1.26, all with green stubbed tests.

- A `--plugin-dir` plugin's `bin/` is appended to the Bash tool's `PATH`: a command of the same name
  already installed wins. A `SessionStart` hook writing `export PATH=...` to `CLAUDE_ENV_FILE` puts it first.
- `playwright-cli install --skills --global` writes to `$HOME/.claude/skills`, whatever
  `CLAUDE_CONFIG_DIR` says. Run with a `HOME` of your own, or it overwrites the developer's skill.
- In `HOME=x DIR="$(f)" cmd`, `f` already sees the new `HOME`: read the folder before the assignments.
- `ps | grep chromium` finds any session's browser: follow the pid `playwright-cli open` prints.
