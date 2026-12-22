# A fake herdr must draw an empty prompt, or nothing gets typed

`guardPrompts` (`server/writer.mjs`) reads the pane before every prompt. A fake herdr that answers
`agent.read` with an empty text makes `claudar.prompt` and `claudar.send` fail with
409 `terminal_draft`, which looks like a bug in the route under test. Answer `agent.read` with
`{ read: { text } }` where `text` is three lines: a rule of `─`, `❯ `, a rule of `─`.
