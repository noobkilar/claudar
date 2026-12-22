# Optional tools

Tools that make Claude Code sessions better and that are not part of Claudar. `install.sh` adds the
first two; the others are yours to add. A cost marked "not measured" has no figure in the tool's
documentation and none taken here.

## Installed by `install.sh`

Skip both with `bash install.sh --no-deps`.

### [Playwright CLI](https://github.com/microsoft/playwright-cli)

- **Gives:** a browser the session drives: open a page, click, check, take a screenshot.
- **Who gets it:** the sessions Claudar starts, and no other. Their plugin carries `playwright-cli` on
  the `PATH` and the skill `claudar:playwright-cli`; a `playwright-cli` of your own is left alone.
- **Added by:** `install.sh`, in `~/.local/share/claudar/playwright/` (`CLAUDAR_PLAYWRIGHT_DIR` moves
  it): a pinned `@playwright/cli`, through `sfw` when you have it, its skill, a config that opens
  Chromium rather than Google Chrome, and that Chromium. A project's `.playwright/cli.config.json`
  still wins.
- **Earlier installs:** the global command, skill and config they added are removed when they are
  still theirs. Their Chromium stays in the shared cache, with the command to remove it.
- **If the browser does not start:** `install.sh` prints the `install-browser chromium --with-deps`
  command, which adds the system libraries and needs root.
- **Disk:** about 720 MB of browsers and 20 MB for the command, measured on Linux.
- **Context:** not measured. It adds skills, and no MCP tool schema.
- **Permissions:** its commands go through Claude Code's usual permission check.

### [rtk](https://github.com/rtk-ai/rtk)

- **Gives:** shorter output from shell commands, so a session spends less context on them.
- **Disk:** 16 MB, measured on Linux.
- **Added by:** rtk's `install.sh` into `~/.local/bin`, then
  `rtk init -g --hook-only --auto-patch`, which adds a hook to `~/.claude/settings.json`.
- **Changes what you see:** a `Bash` command is rewritten (`git status` becomes `rtk git status`)
  and its output filtered. Read, Grep and Glob are untouched.
- **vitest is left alone:** rtk cannot read vitest 5's report and would show no result, so `install.sh`
  writes `exclude_commands = ["vitest"]` in rtk's config, only if you have none.
- **Your allow rules:** a rule written for the original command (`Bash(npx playwright test:*)`) does not
  match the rewritten one (`rtk playwright test`), so Claude Code may ask where it did not.
- **Permissions:** the hook approves a rewritten command that your rules already allow, and leaves
  any other to Claude Code's usual check.
- **Telemetry:** off unless you run `rtk telemetry enable`.
- **Licence:** Apache-2.0, with a BUSL-1.1 engine. `RTK_EDITION=oss` installs the Apache-2.0 build.
- **Context:** none added with `--hook-only`.
- **Remove:** `rtk init -g --uninstall`, then delete `~/.local/bin/rtk`.

## Worth adding

| Tool | Gives | Add it | Costs |
|---|---|---|---|
| [`gh`](https://github.com/cli/cli) | GitHub pull request state and issues in Claudar, and in sessions | your package manager, then `gh auth login` | a GitHub login; disk not measured |
| [`glab`](https://gitlab.com/gitlab-org/cli) | the same for GitLab | see the project page, then `glab auth login` | a GitLab login; disk not measured |
| [superpowers](https://github.com/obra/superpowers) | a working method: design, plan, tests, debugging | `/plugin install superpowers@claude-plugins-official` | context not measured; its skills start on their own; `SUPERPOWERS_DISABLE_TELEMETRY` turns its ping off |

**Dictation** needs nothing to add: the composer's microphone drives Claude Code's `/voice` in a
hidden session (`tmux`, installed by `install.sh`). The audio goes to Anthropic, and `/voice` needs a
claude.ai account.

## Depending on the project

| Tool | Gives | Add it | Costs |
|---|---|---|---|
| [Socket Firewall](https://socket.dev) | blocks malicious packages at install time | see Socket's documentation | not measured |
| [context7](https://github.com/upstash/context7) | current library documentation | `npx ctx7 setup --claude` (Node 22.13 or later) | an account and API key; context not measured; queries leave the machine |
| [graphify](https://github.com/Graphify-Labs/graphify) | a code graph to query before searching a large repo | `uv tool install graphifyy`, then `graphify install` | Python 3.11 or later; code is parsed locally, documents and images go through a model |

## Occasional

| Tool | Gives | Add it | Costs |
|---|---|---|---|
| [frontend-design](https://github.com/anthropics/claude-plugins-official/tree/main/plugins/frontend-design) | deliberate UI choices | `/plugin install frontend-design@claude-plugins-official` | context not measured |
| [skill-creator](https://github.com/anthropics/claude-plugins-official/tree/main/plugins/skill-creator) | writing and testing skills | `/plugin install skill-creator@claude-plugins-official` | context not measured |
| [mattpocock-skills](https://github.com/mattpocock/skills) | plan review, domain modelling, codebase design | `claude plugin install mattpocock-skills@claude-plugins-official` | context not measured |

A plugin or a tool runs code with your rights: read what it is before adding it.
