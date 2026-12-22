# Every read `boot()` awaits goes through `untilAnswered`

An install rebuilds the page, the open window reloads against the old server, and the server
restarts under its `boot()`. A read that throws there stops `boot()` before `connect()`, so no
`build` event can reload the window again: it stays half empty until F5. GH-12 covered `/state`
only, and the reads added after it brought the bug back (GH-122).

To reproduce: on an isolated page, `page.route` one request to abort once. `web/` modules need a
stubbed `document` to be imported by `node --test`, and `app.js` boots as it loads. Name the
browser session (`playwright-cli -s=<name>`): the default one can be closed by another session.
