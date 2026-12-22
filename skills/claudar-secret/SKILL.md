---
name: claudar-secret
description: Collect a secret (token, API key, password) or a sudo password through Claudar (localhost:3020) instead of the terminal or a zenity window. Use when a task needs sudo (apt, systemctl, a file under /etc or /usr), or when a token has to land in a file without crossing the session. Falls back to zenity on its own when Claudar is not running.
---

# A secret typed in Claudar, never in the session

Claudar opens a dialog over every page; the user types the value there. A token goes straight to
its file, mode 600; a sudo password straight to sudo's pipe. The session only learns the outcome.

```bash
claudar-secret ask "GitLab token (api scope)" ~/.config/gitlab/token.env
SUDO_ASKPASS=~/.local/bin/claudar-askpass sudo -A apt-get install -y jq
```

| `claudar-secret` exit | Means |
|---|---|
| 0 | written |
| 1 | cancelled or timed out (4 min): the file is unchanged, keep the default |
| 2 | refused (a path outside `$HOME`, a missing folder) or no claudar and no zenity: hand the command to the user |

## Rules

- **Say it first**, in one line: "Claudar will ask you for <what>", in the user's language. The dialog names the session
  that asked, but not why.
- **Never read the value back.** Verify by effect (an authenticated `glab api user`, `sudo -n true`),
  never by printing the file or capturing the askpass output.
- **Only for what was asked**, and a destructive command stays confirmed: the dialog answers *how*
  to authenticate, never *whether* to act.
- The askpass is for `sudo -A` only. Never call it yourself or pipe it anywhere else.

## Commands

```bash
SUDO_ASKPASS=~/.local/bin/claudar-askpass sudo -A <command>
claudar-secret ask "<what it is>" ~/.config/<service>/token.env
```

Both open Claudar's own dialog, and fall back to a desktop prompt (zenity) when Claudar is not
running, so nothing needs checking first. Say it in one line before running it ("Claudar will ask
for the sudo password"). The file is written with mode 0600; verify by effect (the command that needed it now works).
