# Orchestrator test fixtures assume the orchestrator's tab is open

`tick()` closes the sub-sessions of an orchestrator whose pane has no row and holds no Claude in herdr (`closeAbandoned`). Fixtures register orchestrators on panes (`w2:m1`) that no row carries, so a test that ticks sees them all as abandoned: they vanish, their sessions get closed, and a never-resolving `hasAgent` hangs the whole file (`Promise resolution is still pending`).

`setup()` in `test/orchestrator.test.mjs` defaults `hasAgent` to true. A bare `createOrchestrator({...})` that ticks needs `hasAgent: async () => true` too. A test about marks that expire passes its own `hasAgent` and gives the other orchestrators a row.
