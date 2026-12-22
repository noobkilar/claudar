---
date: 2026-12-16
ticket: GH-422
type: gotcha
status: active
tags: [claude-code, askuserquestion, herdr, answer]
---
Claude Code 2.1.348 draws an `AskUserQuestion` question with its markdown markers as written. A long
or multi-line one sits behind a `│` bar and a word longer than the pane (a path) is cut mid-word, so
the lines `parseMenu` joins with a space differ from the transcript text by whitespace only.

The transcript gets the `AskUserQuestion` call only once the question is answered or dismissed: press
Esc before reading it in a measurement.
