---
date: 2026-12-16
ticket: GH-421
type: gotcha
status: active
tags: [claude-code, askuserquestion, herdr, answer]
---
Seen on Claude Code 2.1.348, herdr 0.9.5, on a set of questions.

- Text left unsubmitted in a free-text row (type, `Up`, `Right`) is still there when the tab comes back.
- On a single-select tab nothing on the tab line shows it: the draft is only visible on its own tab.
- On a multi-select tab the box is ticked and the tab gets `✔` as soon as text is typed.
- Coming back to a tab puts the cursor on its first option.

So code that must not override a draft reads every tab (`answer()` with `keepsTerminalInput`). Screens:
`test/fixtures/pane-question-set-*.txt`.
