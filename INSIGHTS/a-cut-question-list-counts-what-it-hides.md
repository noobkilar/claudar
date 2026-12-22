---
date: 2026-12-16
ticket: GH-422
type: gotcha
status: active
tags: [claude-code, askuserquestion, herdr, short-pane]
---
On Claude Code 2.1.348, a question list cut by a short pane does not always mark its last row with
`↓`: it can end on `❯ 3. <real option>`. What follows says what is hidden: `+N more options`
(N counts the options left out above and below, sometimes drawn under the footer), `↓ N more`, or
`↑ N more lines` alone. The last shown row is the list's last one only if `index === shown + N`.
The shown options move with the cursor. A single multi-select question ends with `Submit`, `Next`
exists only in a set.
