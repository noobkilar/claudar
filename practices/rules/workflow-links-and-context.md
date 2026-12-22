## Every pull request or ticket named comes with its link and its context

**Whenever a reply names a pull request or a ticket, it gives the full URL and one line of
context**, every time, even when the same one was linked earlier in the session. A bare number
sends the reader off to search: they read replies on another device, after a compaction, or days
later.

```
[api #5092](https://example.com/org/api/pull/5092): new order list behind orders:list:v2.
Green, waiting on two approvals.
```

The context line says what it does, its ticket, and **where it stands right now**: pipeline,
approvals, open threads, what blocks it. Read that state from the forge or the tracker in the
turn you write it, never from memory, when it decides what the reader does next.

In a table of several, the link goes in the item's own cell and the context in the columns
beside it. Build the URL from the remote or the forge's CLI, never from a guess.
