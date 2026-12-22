# Testing launches end to end without touching the real sessions

A fake herdr shows neither a cut command line nor a startup dialog. A separate herdr server does:
`env -i HOME=$HOME PATH=$PATH TERM=xterm-256color herdr --session <name> server`, its socket under
`~/.config/herdr/sessions/<name>/`, and a throwaway Claudar pointed at it with `HERDR_SOCKET_PATH`.
Give that Claudar a `HOME` whose `.claude` links to the real one, so it reads the transcripts.

A git repo never opened asks "trust this folder" even under a trusted parent folder. The cursor starts
on "No, exit": answer with `herdr --session <name> pane send-keys <pane> Down Enter`.

`env -i` with a `PATH` that has spaces (WSL appends the Windows one) fails with "No such file or
directory": pass a clean `PATH`. The sessions it starts write their transcripts to the real
`~/.claude/projects`, so they show up in the real Claudar's "Reprendre".
