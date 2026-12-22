---
name: insights
description: Use before reading or writing an INSIGHTS/ entry, when a detour or task ends, or deciding where knowledge belongs. Format, reconciliation, promotion.
---

# The insights loop

The rule is `workflow-learning-loop`. This is the format and the procedure.

## Read first, at task start

Read the index first if the repo generates one, else list `INSIGHTS/`, then the entries
matching what you are about to touch (category and tags). **Reuse, do not re-derive.**

## Format

One file per entry, so two people never collide on merge. Entries are committed, so a fetch
spreads them to the team. A generated index, if any, is git-ignored.

```
INSIGHTS/<category>/YYYY-MM-DD-<TICKET>-<slug>.md
```

Categories: `patterns/`, `gotchas/`, `mistakes/`, `domain/`, `open-questions/`.

```
---
date: 2027-01-12
ticket: ABC-1234
type: gotcha
status: active
tags: [billing, timezone]
---
The atomic learning: what cost search time, and what to do instead. Not the happy path.
```

- `type` matches the folder: `pattern`, `gotcha`, `mistake`, `domain`, `open-question`.
- `status`: `active`, `promoted`, `stale`.
- **A gotcha is what the system does that its name, type or docs do not say.** A mistake is what
  someone did wrong; a gotcha is what the system does wrong by you.

## Capture, with read-before-write reconciliation

**The test is what it will cost the next person**, not what it cost you. A transcript is the one
place that is not memory, and a private memory does not reach the team.

Scan for overlapping tags, open the candidates, then classify:

| Case | Action |
|---|---|
| **New**: nothing close | create it, no question asked |
| **Duplicate or refinement** | it modifies an existing entry: ask first |
| **Contradiction** | stop and ask; never keep both, mark the loser `status: stale` |
| **Supersede** | ask first, then mark the old one stale |

## The quiet repos are the argument for

A repo nobody opens is where a note is worth the most: nothing is fresh, nobody has it in mind,
and what is non-obvious in it is non-obvious *because* nobody goes there.

## Promotion ladder

fresh observation → `INSIGHTS/` · stable convention → a rule · repeatable procedure → a skill ·
specialist task in an isolated context → a subagent. **Propose, never silently create** a rule,
skill or subagent that reaches the whole team. Mark the promoted entry `status: promoted`.
