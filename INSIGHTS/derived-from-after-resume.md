# `derived-from` is not proof of a `/clear`

Seen on Claude Code 2.1.346. A `/clear` writes `{"type":"derived-from", ... "via":"clear"}` at the head
of the new transcript, before any `user` or `assistant` entry. A `/resume` can also:

- append such an entry to the end of the resumed transcript, naming the parent of the session left;
- make the next `/clear` list those stale ids after the real parent, in the same entry.

So only an entry written before the conversation counts, and only its first `clear` id is the parent.
Unit fixtures built from a clean `/clear` do not show either case: run `/clear` and `/resume` in one
pane on a real session when touching this.
