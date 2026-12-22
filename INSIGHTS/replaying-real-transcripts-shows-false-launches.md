# A detector over transcripts is checked by replaying the real ones

Fixtures of expected launches all passed while the launch tracker (`server/spawned.mjs`) also
matched commands that only wrote the words: a heredoc creating a file, a ticket title. An isolated
rig cannot show this, its transcripts are the fixtures again. Run the tracker read-only over
`~/.claude/projects/*/*.jsonl`, print the matching commands, and read them.
