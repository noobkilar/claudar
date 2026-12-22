# A test that leaves an injected setting `undefined` reads the developer's real profile

A default such as `conf = profile().missions` is taken when a test passes `conf: undefined`, and
`profile()` reads `~/.config/claudar/profile.json`: the test then depends on the machine. Pass `null`
for "no setting", or set `CLAUDAR_PROFILE` before the module is loaded.
