# Security

Claudar is a local tool for one developer on their own workstation. It types into Claude Code
sessions, answers their permission prompts and runs its own update, so whoever reaches its page
acts as you.

## What protects the page

- The server binds `127.0.0.1` only (port 3020). Exposing it elsewhere is not supported.
- A request whose `Host` is not `127.0.0.1:<port>` or `localhost:<port>` is refused (DNS rebinding).
- The page is served only to a browser that gave the access code once (`claudar code`), kept in an
  `HttpOnly`, `SameSite=Lax` cookie.
- The API asks for the secret of `~/.local/state/claudar/secret` (mode 0600), which the served page
  carries.
- A request that writes also needs a same-origin `Origin`.
- Only the page itself and the side panel extension may frame it (`frame-ancestors`).
- The runner (`127.0.0.1:3021`) asks for its own bearer token.
- The journal's server asks for a secret of its own. Behind Claudar it listens on a random port and
  takes only the secret Claudar draws at each start for its `/journal/` proxy. Standalone (port 3022,
  without Claudar) it asks a browser for its own access code once (`claudar-journal.mjs code`), with
  the secret and the code in `~/.local/state/claudar/journal/` (mode 0600).

Exceptions, by design: addon page modules and the web app's manifest and icons are served without
the secret; `/events`, `/image` and `/local` take it in the query string; the side panel extension
may rename a board with its `Origin` alone; `/mcp`, which the orchestrator calls, checks a secret
and no `Origin`; `/journal/` is gated by the access cookie, not the secret; the standalone journal answers
`/api/ping` without one, with a proof that it holds its secret.

## What it does not protect against

- **Anything running as your user.** It can read the secret and the access code, and drive your
  sessions. That includes the sessions themselves, which run as you.
- **Other servers on `localhost`.** Browser cookies are not separated by port: a server on another
  port of `localhost` that your browser visits receives the access cookies, the journal's included.
- **`CLAUDAR_OPEN_PAGE=1`** hands the secret to anyone who can reach the port.
- **Addons.** An addon runs with your rights, server side and in the page, with no sandbox. Read it
  before you install it (`docs/addons.md`).
- **Content.** Text from transcripts, forges and files is escaped before it becomes HTML, but the
  page sets no `script-src` policy to back that up.

## Secrets

Claudar never reads or forwards a Claude OAuth or session token. Its runner uses your login through
a symlink to `~/.claude/.credentials.json`. A value typed for `claudar-secret` goes to its file
(mode 0600) and a sudo password back to `sudo`; neither reaches a transcript. The page can read
any file under your home (and Claude Code's temp folder), except paths that look like credentials.

## Reporting a vulnerability

Use « Report a vulnerability » on the repository's Security tab when it is offered. Otherwise open
an issue saying only that you have one, without details, to get a private channel.
