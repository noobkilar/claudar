# The trust dialog drops the keys typed as it appears

Measured on Claude Code 2.1.358 in a private tmux, throwaway `HOME`.

- `Down Enter` sent within about 200 ms of the dialog showing is lost: the cursor stays on "No, exit" for good.
  Unit tests with a fake screen passed. Send one key, read the screen, send it again until the screen shows it.
- `Enter` on "Yes" writes `hasTrustDialogAccepted` in `~/.claude.json` within 250 ms: the CLI can be killed at once.
- `--settings '{"disableAllHooks":true}' --setting-sources user` still shows the dialog and runs no hook of the folder.
  With no prompt sent, no transcript is written.
- In a subfolder of a git repository the dialog names the repository root, not the subfolder.
