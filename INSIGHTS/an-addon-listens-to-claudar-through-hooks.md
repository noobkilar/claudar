# An addon reacts to Claudar's own events through the `hooks` its `activate` returns

Automations needed five things the core owned: the rows stream, "Claudar started this turn itself", the
close check (what to list, what ran after the tab closed, a cancel) and `/clear` moving a session.
They are `hooks` (`rows`, `ownTurn`, `closeCheck`, `closed`, `closeCancelled`, `cleared`), called by
`callHooks` in `server/installed.mjs` on the running addons only: an addon that is off receives nothing,
so there is no « observe while off » path any more (the first rows after a switch-on only seed state).

A rule store the core used to keep (`state.automations`, `state.closePending`) now lives in the addon's
`dataDir`; the first run copies the old values through `savedState`. The core stops writing them but
leaves the old keys in `state.json`.
