---
date: 2026-12-14
ticket: GH-38
type: gotcha
status: active
tags: [tmux, voice, prompt-box, terminal]
---
Reading Claude Code's prompt box through tmux (seen with Claude Code 2.1.347, tmux 3.6):

- The dim placeholder is emitted word by word (`ESC[2mTry ESC[0m ...`), so a plain `capture-pane -p`
  shows it as typed text. Capture with `-e` and decide with `isPromptEmpty`.
- `send-keys Escape Escape` empties the box.
- `/voice` captures speech only about 2 s after Space starts repeating, although its level bar shows
  within 300 ms (measured on a virtual PulseAudio source): announce the recording after that.
