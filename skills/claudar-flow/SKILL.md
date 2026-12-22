---
name: claudar-flow
description: Use when the developer asks to set up, change or improve a delivery flow (the gates a work goes through before it merges). Never for any other request.
---

# Delivery flows

This skill writes nothing before the developer's yes and never edits a rule or an `INSIGHTS/` entry unasked. Propose, wait, then write.

A flow is the gates of a work, merged from layers, each later layer replacing a gate whole: the shipped default, `~/.config/claudar/flow.json`, the repo's `.claudar/flow.json`, the profile's `flows`.

## Set up

1. Run `claudar-gate effective` in the repo: one line per gate (`id  by  run  blocking  needs`), then `removed:`, `no command:`, `merge:` and `repo file: none|not approved|approved`.
2. Read what the repo already runs: `package.json` scripts, `Makefile`, the CI files, `CONTRIBUTING.md`, `CLAUDE.md`, `.claude/rules`.
3. Propose only the gates that differ from that default. Each is a whole gate with its `run`, never a fragment of one. Gates in `no command:` need a `run`. A gate's fields are those of `flows/default.json` (`by`, `run`, `in`, `needs`, `isBlocking`): copy its shape, never guess a name, since `effective` prints `blocking` for `isBlocking`.
4. Ask which layer holds them:
   - `.claudar/flow.json` travels with the repo: it needs `git add -f` (the folder may be ignored) and the developer's approval card in Claudar. It can never set `merge`: an ignored request shows in `effective`.
   - `~/.config/claudar/flow.json` and the profile's `flows` are the developer's own. Only they may set `merge: "auto"`, so ask before proposing it.
5. After a yes, write the file. Then `claudar-gate check <file>` (it prints `ok` or the errors), then `claudar-gate effective` again and show the result.

## Change

The same loop. Start from `effective`, propose the edit as the gate or gates concerned, whole, in the layer that already holds them. A `null` in a later layer removes a gate a lower layer defines. Check, then `effective`, then show the difference.

## After a work

Run `claudar-gate ledger <repo>` (the repo's folder name, not a path). It prints each work with its gates, their state and failure counts, its log and its questions. Look for a gate that failed repeatedly, a question asked twice, a step done by hand.

Propose one item at a time among:
- a rule, when the same correction recurs;
- an `INSIGHTS/` entry, when a detour cost time;
- a gate, when a failure only a person caught could be a command;
- a flow change, when a gate never fails or always blocks for nothing.

Say what the ledger shows for it. Wait for the answer before the next item, and write nothing unasked.
