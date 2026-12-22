# Rules in a session scratchpad are never loaded, and "do not run commands" suppresses skills

Seen on Claude Code 2.1.346, when comparing two rule sets with `claude -p`.

- `CLAUDE.md` and `.claude/rules` found under a session scratchpad (`claude/s/<digits>/scratchpad`)
  are skipped with no visible message (only in `--debug-file`), while `.claude/skills` still load. A
  comparison run there measures no rules at all. Build the project folders elsewhere, and probe that
  a sentence of a rule can be quoted back.
- A request ending with "answer in text only, do not run commands" made Sonnet skip the `Skill` tool
  in most scenarios. Leave that sentence out: limit the tools with `--tools` instead.
