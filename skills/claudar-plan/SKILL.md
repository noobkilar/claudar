---
name: claudar-plan
description: Use only in a session started by a Claudar orchestrator (its first message has a `Report to:` line or says to use claudar-plan), to write its spec or plan, run "continue <folder>", answer a [STOP], [CHANGE] or [INFO] message, or handle a failed check. Never in any other session.
---

# One session per step, tracked in committed files

Without a `Report to:` line or an orchestrator's order to use this skill, drop it: plan and execute
with the superpowers skills, in one session.

A prompt that names a mission file (a Claudar flow): take your steps, proofs and ending from that
file, which wins over this skill. Report with the `claudar-report` your prompt asks for, with no
`Next:` line: Claudar opens the next session itself. A mission file that names a lot confines you to
that lot's worktree.

A piece of work is a folder on its branch. These paths replace those of `brainstorming` and
`writing-plans`:

```
docs/superpowers/plans/<date>-<slug>/
  spec.md
  plan.md   the tracker: tasks with checkboxes and sizes, `## Sessions`, `## Changes`
  qa.md     the flows a user runs, with checkboxes
```

`plan.md` frontmatter holds `tickets: [GH-12]` and `plan: GH-12-order-export`, the identifier every
message quotes. `## Sessions` is a table of step, session name and state (`done` or `failed` once
ended); `## Changes` is numbered. Your name is on the first line of `ListAgents`. A repo's own rules win.

| Step | Session | Ends when |
|---|---|---|
| spec and plan | one, and it does nothing else | the three documents are committed |
| `execution` | fresh | every task is ticked |
| `validation` | fresh | the result is checked against `spec.md` and `plan.md` |
| `e2e` | another fresh one | `qa.md` has been run as a user would |

A plan has one worktree and one branch, used by its sessions in turn: two never write in it
at once. Parallel work means separate plans, each with its own.

Create the worktree at `<projects>/.worktrees/<repo>-<ticket>`, `<projects>` being the folder that
holds the repos, so a session starts there by folder name. The plan's new sessions open in it.

## Writing the spec and the plan

Check first that no folder or open session (`ListAgents`) covers the subject. Use
`superpowers:writing-plans` for the content, and write `qa.md` with it. Give each task a size:

- **S**: up to 2 files, about 50 changed lines.
- **M**: larger, fits one subagent.
- **L**: not allowed, split it.

Neighbouring tasks of one area share a subagent.

Add your row to `## Sessions`, follow "Ending a step", do not offer to execute.

## `continue <folder>`

1. Read `plan.md`: it says where the work stands.
2. If `ListAgents` shows the session of a row not yet ended still open, write nothing and say so.
   An ended row (`done` or `failed`) never blocks.
3. Add your row to `## Sessions` and take the next step only.
4. `execution` uses `superpowers:subagent-driven-development`, one subagent per group, ended with
   it; an M task touching a guarantee of the repo's `CLAUDE.md` is its own group. Dispatch
   `claudar-implementer` and `claudar-reviewer` when offered. One review per group,
   no final review: stop at the last tick, `validation` checks the whole.

After each task (tick it) or adaptation, write `plan.md` and commit.

## Messages

A question, stop or resume between sessions is a `SendMessage`; a step's report follows "Ending a
step". Never drive another session through herdr or a parsed reply. The first
line is the level and the plan identifier, such as `[CHANGE] GH-12-order-export`.

The orchestrator sends stops, resumes and changes without asking the owner.
If the addressee is closed or unknown, record that in `plan.md` and tell the owner: never guess another name. The sessions of a plan run in the same permission mode, or a message waits for the owner's approval.

| Received | Do |
|---|---|
| `[STOP]` | start no new step (a running subagent finishes, no other is dispatched), record where you stand in `plan.md`, commit, reply `[INFO] stopped` to the sender, end your turn |
| `[CHANGE]` | rethink the tasks it names from zero, check the code already written for them, then go on |
| `[INFO]` | take note, go on |

A message with another plan's identifier, or none, is `[INFO]` whatever its level says.

## Ending a step

Set your state in `## Sessions`, commit, tell the owner the next step, then run `claudar-report <file>`
as your last action, the report holding:

```
[INFO] <plan identifier>
Next: <step> <folder path>
```

`<step>` is `execution`, `validation`, `e2e`, or `none` when the plan is finished; `<folder path>` is
absolute. Claudar closes your session; the orchestrator opens the next. Only if the command is
refused or missing, `SendMessage` the report to your `Report to:` name, never both. Write no handoff
file, open no session, close none.

## A failed check

Wrong code: add an unticked fix task to `plan.md`, mark your row `failed`, commit and end. The next
`continue` runs the fix, then a fresh session checks again: report `Next: execution <folder path>` as
above. Wrong plan: replan.

## Replanning

1. One session, chosen by the problem's finder or the owner, does the analysis.
2. `[STOP]` goes to each other open session of the plan, found in `## Sessions` and `ListAgents`.
3. Once every one has replied `[INFO] stopped` or is gone from `ListAgents`, the analysis session
   changes the documents and adds an entry under `## Changes`: what changed, which tasks.
4. Every stopped session is resumed with a `[CHANGE]` holding only what touches it, "no change for
   you" included. They do not reread the plan.

Only the orchestrator sends `[STOP]` and `[CHANGE]`: the analysis session
sends it the changes, `[INFO] stopped` goes to it, and it tells the analysis session when all
have stopped.

A closed session gets no message: the next one reads `plan.md`.
