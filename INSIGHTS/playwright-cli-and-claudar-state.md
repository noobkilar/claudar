# Clicking through Claudar with playwright-cli

- A `confirm()` becomes a modal state that blocks every later `run-code`, and `page.once('dialog')`
  inside the script does not answer it: stub it (`window.confirm = () => true`) before the click, or
  run `playwright-cli dialog-accept`.
- The open settings section and dock tabs are kept in `localStorage` and restored on load, so a
  rerun starts where the last one stopped: clear it and reload, and do not assume a click on a dock
  tab opens it (it toggles).
