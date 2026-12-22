# Launch settings that do less than their name says

Seen on Claude Code 2.1.350, on real panes (GH-456).

- `skillOverrides: 'off'` turns off user, account and built-in skills, and does nothing to a plugin
  skill (`plugin:name` or `name`): no warning.
- `WebFetch` in `--tools` loads no tool: the `web-fetch` agent is what fetches.
- `claudar-report <file>` is allowed by its rule; chained after a variable assignment, Claude Code asks.
