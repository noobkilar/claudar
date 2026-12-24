# Getting a second startup dialog, and a session with no login, on a throwaway HOME

Seen with herdr 0.9.5. In a throwaway `HOME`, a `.claude.json` with `hasCompletedOnboarding: true` and a fake
`ANTHROPIC_API_KEY` in the environment of the test herdr start `claude` without any login: the folder trust dialog
shows, then, once answered, "Do you want to use this API key?". That second dialog is the case where a session stays
`blocked` with no id after the trust answer. `Up Enter` accepts the key, the session id arrives and the first prompt is
submitted; with `ANTHROPIC_BASE_URL=http://127.0.0.1:9` it then only retries a refused connection.

`herdr --session <name> server stop` stops the test herdr, but Claudar's voice `tmux` (its socket is under
`$HOME/.local/state/claudar/voice/`) outlives the test server: stop it by its pid.
