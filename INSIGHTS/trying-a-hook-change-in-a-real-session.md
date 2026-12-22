# Trying a hook change in a real session: leave your own settings out

The developer's `~/.claude/settings.json` can already hold the hook under test, so a session that
loads it proves nothing. Start `claude --setting-sources project --plugin-dir <written layer>` in an
empty folder, and the same without `--plugin-dir` as the control. Seen on Claude Code 2.1.347 with a
pending `AskUserQuestion`: one `tool_use` in the transcript with the plugin, none without.

To drive it from `tmux` on WSL, put the command in a wrapper script: the Windows entries of `PATH`
hold spaces, and an inline `env PATH=$PATH claude` pane dies with status 2.
