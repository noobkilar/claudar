# Starting sub-sessions on a test Claudar

- No need to prompt the test orchestrator: `POST /mcp?o=o1` with `x-claudar-secret` set to the
  throwaway `$HOME/.local/state/claudar/mcp-secret` calls `start_session` as it would.
- `POST /spaces/create` answers 400 `bad-folder` for a folder outside the throwaway `HOME`, so the
  menu's « Nouvel espace » fails on its default folder when the test projects live next to it.
- A headless browser gets the English page and the welcome tour: skip the tour, click « FR ».
