# Moving a built-in panel to the catalog: what cost search time

Found moving Stats, Conseils, Connecteurs, Rules and Skills out of the core.

- **The core blocks the id until it is freed.** `BUILTIN` in `server/addons.mjs` makes the install
  refuse the id (« the id is taken by Claudar »): test a catalog addon against the core worktree that
  already dropped it. Tests that used the moved id as the "taken id" switch to a panel that stays.
- **A page helper lives under `web/`.** `webFile` serves only `manifest.web` and `web/*`, so shared
  logic goes in `<addon>/web/lib.js`; that is also the only part node can import (no `el`/`document`).
- **The isolated server needs a fake herdr that returns one claude agent** for the copied transcript,
  otherwise `/session` answers 404 `unknown_session` and no panel has data.
- **The dock `ICON_PATHS` overrides the manifest icon by id**, and the manifest `description` is not
  translated by the addon dictionary.
- **The dictionary generator misses single words and `${}` templates.** Build texts from whole
  strings (one per plural form) or split them into text nodes; an inline conditional made the scanner
  produce a junk key, so `usageAdvice`'s "Le plus gros ajout" sentence was never translated in the core.
- **`.reader-doc`, `.md`, `pre`, `code`, `.row .title` are CONTENT in `web/i18n.js`**: never
  translated. A UI message must sit outside them.
- **Stale `EN_SCANNED` entries fail the i18n test** as much as missing ones: delete them by script.
- **Resizing an isolated page reloads it**, and the throwaway HOME then shows the welcome dialog over
  an open reader; the dock is folded at narrow width, so the panels are not reachable narrow.
