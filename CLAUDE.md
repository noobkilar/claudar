# Claudar

A local cockpit over Claude Code sessions: `server/` (Node 24, no dependency), `web/` (the page),
`rules/` and `skills/` (injected into the sessions Claudar starts), `practices/` (rules a
developer picks by hand). No addon ships inside it: they come from the Claudar Official catalog
(the noobkilar/claudar-addons repository, built into the marketplace). Tickets are GitHub issues,
`<KEY>` is `GH-<n>`. Code, docs and commits are in English; the interface is in French with an
English dictionary.

```bash
node --test          # everything
node web/build.mjs   # web/out/index.html, git-ignored
```

Read `INSIGHTS/` when a task starts. Rules scoped to files are in `.claude/rules/`.

## Never test against the running Claudar

The developer's Claudar on port 3020 drives their real sessions. A second server on another port is
not isolated by itself: give it a throwaway `HOME`, a fake herdr socket and a free port, as in
`INSIGHTS/viewing-the-page-without-the-running-claudar.md`. Never approve a proposal or send a
message in the developer's place.

## Guarantees that do not move

- The server listens on 127.0.0.1 only; a request needs the secret, the right Host and, for a
  write, a same-origin Origin. Exposing it elsewhere needs an architecture decision first.
- No Claude OAuth or session token is read, stored or forwarded, and the Agent SDK is never used
  with the subscription.
- Text from a transcript, a forge or a file is escaped before it becomes HTML.
- What leaves the machine or reaches a session waits for the developer's click. One exception: an
  orchestrator the developer started opens its own sessions, writes to them and answers the
  questions it is sure of; a sub-session's report reaches it and closes that session. It never
  answers a permission request. An automation never runs a shell.
- A flow work (`start_work`) opens its own gate sessions, which may run in parallel in worktrees
  Claudar creates beside the repo. Approving a repo's flow file, and approving
  or skipping a gate on its card, is the developer's click; the orchestrator may retry a held gate,
  except one cut by a restart. Claudar runs no flow command: the session does, through
  `claudar-gate`, only one from the developer's own files or an approved repo file.
- Second exception to the click: a work whose flow says `merge: "auto"`, granted by the developer's
  own files only, merges its pull request at the commit its proofs cover, through `claudar-gate
  merge`. With `ask` the merge waits for the developer's click on the card; with `never` nothing
  merges. The orchestrator never merges.

## A merged change is done once it is served

From the main checkout: `git pull --ff-only`, `node web/build.mjs`,
`systemctl --user restart claudar` (it restarts `claudar-runner` too). Run `install.sh`
when what it links, installs or writes changed.

Nothing that belongs to one person or one organisation goes in the code: it goes in the profile.
