---
name: claudar-relaunch
description: Use when the developer asks to relaunch, restart or reload this session or Claude ("relance la session", "recharge Claude", "redémarre Claude"), or when something this session needs was installed after it started, such as a rule, a skill, a plugin, an addon or an MCP server.
---

# Relaunch this session

Claude Code reads its instructions, rules, plugins and MCP servers when it starts. Claudar closes this
session and resumes it, conversation kept, so it runs what is installed now. It installs nothing.

1. Claudar waits for your background commands and subagents to end before it closes the session. One
   that never ends, such as a dev server, holds the relaunch until it lapses: name it and let the
   developer decide whether to stop it.
2. Say in one line that the session closes and comes back on its own.
3. Run `claudar-relaunch` as the last thing of the turn, then end the turn. Claudar acts once the
   session is at rest, its prompt box empty and no message held for it; the request lapses after an hour.

The resumed session waits for the developer: nothing is sent to it.

| Exit | Meaning |
|---|---|
| 0 | asked: end the turn |
| 1 | refused, nothing closed: relay the reason. |
| 2 | Claudar is not running, nothing closed: the developer can `/exit`, then `claude --resume <session id>` |
