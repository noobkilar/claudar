# An autocompact test on a separate herdr needs the status files and the transcripts

Seen driving "Compacter maintenant" on a real session (a throwaway Claudar, a separate herdr). The
note request goes out, the session writes it, and the phase then stays on `note` for 15 minutes. Two
causes, both in the harness:

- The session's status line writes under the `XDG_RUNTIME_DIR` of the process that started it, which
  is herdr's. A Claudar with another runtime dir reads no status, so the session shows as outside
  Claudar. Link one into the other (`ln -s <herdr dir>/claudar <claudar dir>/claudar`) before the first
  start, or give both the same throwaway folder.
- A throwaway `HOME` with no `.claude` gives Claudar no transcript, so no `lastActivityAt`: it never
  sees the note turn, and waits for the 15 minute timeout. Link `.claude` to the real one.

Answer the trust dialog with `Down Enter` first. To check a language, write to the pane with
`herdr --session <name> pane send-text <pane> "..."` then `send-keys <pane> Enter`.
