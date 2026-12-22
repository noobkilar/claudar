# createHerdrClient takes an options object

`createHerdrClient('/path/herdr.sock')` does not fail: the string is destructured, `socketPath` is
undefined, and the client talks to the default socket, the developer's real herdr. Pass
`createHerdrClient({ socketPath })`, and list the workspaces before writing anything to check which
server answered.
