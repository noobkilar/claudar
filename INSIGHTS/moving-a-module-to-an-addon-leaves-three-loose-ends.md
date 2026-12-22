# Moving a core module into an addon leaves three loose ends no test names

Found moving `claudar-api` and `claudar-open` out of the core.

- **The skill is renamed.** `readManifest` refuses a skill that is not named `<addon id>` or
  `<addon id>-…` (« skill claudar-api is not named api or api-… »), and the layer loads it as
  `claudar:<name>`. The rule text and `SKILL.md` `name:` change together (`claudar:api`,
  `claudar:browser`).
- **The rule coverage fixtures name the moved files.** `test/fixtures/rule-coverage.json` and
  `rule-inventory.json` hold one entry per instruction, keyed by the rule or skill path; the
  « every coverage target exists » test fails until the moved entries are deleted from both. The
  coverage file is one entry per line (filter by line to keep the format), the inventory is
  `JSON.stringify(…, null, 1)`.
- **`install.sh` links CLIs into `~/.local/bin`.** A CLI that now ships through a manifest `bin`
  is on the PATH of Claudar's sessions only; the old link outside them dangles. `install.sh`
  removes a link that points at the old `$CLAUDAR/bin/<tool>` (a dangling link still answers
  `readlink`), and a session outside Claudar no longer has the tool.

And a page event is not an SSE name any more: an addon's `claudar.broadcast(event, data)` reaches
the page as the single `addon` event, picked up by `claudar.on(event, …)`. The names left in the
`api.js` SSE list and in `app.js` handlers are dead code to delete with the module.
