# A held message leaves only when the sessions' rows change

`outbox.flush` runs on the hub's `rows` event and on the page's draft buttons. Text cleared by hand in a
terminal changes no row, so a message held for `terminal_draft` stays until some session changes state.
In a test with a fake herdr, set the status to `working`, then `idle`, after emptying its prompt.
