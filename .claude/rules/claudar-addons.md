---
paths:
  - "test/fixtures/hello/**"
  - "server/addons.mjs"
  - "web/addons.js"
---

# Addons

A new panel is an addon, written against the contract in `docs/addons.md`, not new code in the
core: the official ones live in the Claudar Official repository (the noobkilar/claudar-addons repository), none
ships inside Claudar. An addon reaches Claudar only through `claudar.*` and its own server routes. A
change to the contract updates that document and the starter `test/fixtures/hello/`.

A list that can grow past 50 items is drawn with `claudar.ui.pager` (`uiPager` in the page's own
modules), which keeps only the items around the visible part in the page: one drawn without it is a
review finding. What is counted (a badge, a total) is counted on the whole list, never on the DOM.
