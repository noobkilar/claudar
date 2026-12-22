# A lone multi-select question has a Submit line, not a Submit tab

Seen on Claude Code 2.1.348, herdr 0.9.5.

- One multi-select question: no tab line. A digit ticks a box, `Right` moves the cursor to the
  `Submit` line under the options, `Enter` confirms. Without that `Enter` nothing is answered.
- In a set, `Right` from an option goes to the next tab.
- Free text on a multi-select (digit, text, `Enter`) leaves the cursor on `Submit` or `Next`, where
  `Right` does nothing: a second `Enter` is needed.
- A set the developer moved along with the arrows, nothing ticked, shows a later tab with no `✔`.
- herdr reads the menu as `idle` or `blocked`, so only the screen says the answer went through.

To measure a menu: a separate herdr (`testing-orchestrators-on-a-separate-herdr.md`) running
`claude --model haiku --tools AskUserQuestion --setting-sources project --strict-mcp-config`.
