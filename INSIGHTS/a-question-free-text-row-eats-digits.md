---
date: 2026-12-16
ticket: GH-422
type: gotcha
status: active
tags: [claude-code, askuserquestion, herdr, answer]
---
On Claude Code 2.1.348, with the cursor on a question's free-text row:

- a digit is typed into the field, it picks nothing: send Up first;
- the text typed there replaces the row's label (`3. ab`), so the label does not identify the row;
- Right does not switch tabs;
- herdr reports the pane `idle`.

To run a separate herdr under `env -i` on WSL, quote `PATH="$PATH"`: it holds spaces.
