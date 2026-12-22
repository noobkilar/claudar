# A pending `AskUserQuestion` is in the transcript only if a hook matches it

Seen on Claude Code 2.1.346. While the question is on screen, its `tool_use` is absent from the
transcript (0/3: Haiku, Sonnet, Opus). With any `PreToolUse` hook matching `AskUserQuestion`, even
`true`, it is written at once (4/4).

A spike that observes the transcript through a hook changes what it measures: check the transcript
without one too.
