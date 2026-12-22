# A forge stub for real sessions must remember the pull request it opened

A fake `gh` whose `pr create` prints a URL while `pr list` still answers `[]` is taken for a real
failure: the sessions check, investigate, add fix tasks and write their own insight. Make `pr create`
leave a marker that `pr list` and `pr view` read. `pr merge` is called too (the developer's rules let
a session merge its own): log it, and cut the figures there when comparing runs.

Point the test herdr's `GH_CONFIG_DIR` at an empty folder, so a session calling the real `gh` by its
path has no account.
