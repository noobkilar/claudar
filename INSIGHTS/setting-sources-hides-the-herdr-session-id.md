# A test session with `--setting-sources project` has no session id in herdr

herdr learns a session's id from a hook it installs in the user settings. Started with
`--setting-sources project` (to keep the developer's hooks and rules out of a test session), the
agent shows up in the snapshot with no `agent_session`, so neither a test driver nor a throwaway
Claudar can find its transcript. Leave the flag out when the run needs the transcript.
