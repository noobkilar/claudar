# To try an addon on an isolated instance, drop it in `~/.local/share/claudar/addons/<id>`

`addonsDir()` (`server/installed.mjs`) is `$CLAUDAR_ADDONS_DIR` or `~/.local/share/claudar/addons`, not the
state folder. An addon copied under `~/.local/state/claudar/addons/` (where `dataDir` puts its data) is
never listed: no error, `/x/<id>/...` answers 404 and the card is absent.

An addon page module is only run when a panel opens, so a function lost in a port (here `loadFlows`)
shows up as « X is not defined » in the panel, never in `node --check` or the catalog tests: open the
panel on the throwaway instance before the pull request.
