---
name: claudar-journal
description: 'Rebuilds a past working day from this workstation''s own records (Claude sessions, transcripts, git, plan checkboxes), adds the Jira status of each block, and proposes what to do next. Use when the user asks "qu''est-ce qu''on a fait hier", "sur quoi j''ai travaillé", "on était rendu où", "recap", "journal de journée", "qu''est-ce que j''ai fait mardi", "combien de temps sur ABC-1234 cette semaine", "qu''est-ce que font les autres sessions", "sur quoi travaille l''autre session", "est-ce qu''une session touche déjà à X", "quand est-ce qu''on a travaillé sur ABC-1234", "dans quelle session", or wants to see the day board. Also use it on your own, unasked: before starting work on a ticket or in a repo (is another session on it right now?), and when picking a ticket back up (when and in which sessions was it worked on before?).'
---

# Day journal

The CLI does the reading; you add Jira, tell the day, and propose. **Nothing is applied without the
developer's yes.**

```bash
J="node ${CLAUDE_PLUGIN_ROOT}/bin/claudar-journal.mjs"
```

## What the other sessions are doing, now

When the question is about the present (« qu'est-ce que font les autres sessions », « est-ce qu'une
autre session touche déjà à X »), skip the day model and run:

```bash
$J now --self ${CLAUDE_SESSION_ID}        # the last 60 minutes; `$J now 180 --self ...` for longer
```

Every session is already in the journal: the plugin's activity hook (`bin/record.mjs`) logs each
prompt, each stop, and each commit or Jira write that names a ticket, so nothing has to register. Each entry carries `title`, `state` (`working`, or `waiting` when the
session stopped and waits for its developer), `lastAt`, `repo`, `branch`, `ticket`, `cwd`,
`lastPrompt` (what it was last asked) and `files` (the last files it edited). Headless sessions are
left out. If `${CLAUDE_SESSION_ID}` came through empty, your own session is in the list too: it is
the one whose `lastPrompt` is the question you were just asked; leave it out of the answer. Answer with one line per session, by name; when the question is about a file, a branch or
a ticket, say which session holds it and from which `cwd`, because two sessions writing one working
tree is the accident `git-safety` forbids.

## When and where a ticket was worked on

```bash
$J find ABC-1234
```

Every logged day, newest last: `days[].sessions[]` with the session's `title`, whether it was
`automated`, its `minutes` and its `moments` (`start`, `end`, `activeMinutes`; moments a few minutes
apart are joined). A block the developer attached to the ticket from the board counts. Answer with
the days, the sessions by name and the hours. Before picking a ticket back up, run it yourself: the
last session that worked on it is where its context is.

## 1. Build the day

`$J build <day>`, where `<day>` is `YYYY-MM-DD`, `yesterday`, `today` or `last` (the latest day
before today with activity: the default for « hier » on a Monday). It prints the day model as JSON
and saves it under `~/.local/state/claudar/journal/`. Exit code 2 means no activity was recorded that day:
say so (the plugin's activity hook records from the day it was installed; offer `$J import [days]`,
which fills earlier days from the transcripts), and stop. `$J show <day>` prints the same day as text.

A range (« cette semaine ») is one build per day and one narrative across them.

### What the model holds, and how to read it

| Field | Read it as |
|---|---|
| `lanes[]` | one per Claude session. `title` is its name, `tickets` what it worked on (longest first), `repos` where. Each block carries `prompts` (what the developer asked), `files` and `commits` |
| `lanes[].automated` | a session run with no interface (a tool's or a hook's `claude -p`). It is not the developer's work: leave it out of the narrative unless asked, and never count it as presence |
| `tickets{}` | per ticket: Jira title, assignee, current status, time and sessions, status changes of the day, prompts, files, commits. Tell the day by ticket from here, not block by block |
| `sources[]` | meetings: the `agenda` lane (what was planned) and the developer's own sources (`~/.config/claudar/journal/sources.d/`, such as a meeting recorder). A recorded meeting that matches the calendar is one block titled by the calendar, with `note` (what the recorder called it) and `planned` (the calendar hours); the calendar event is then not repeated. Name the meetings in the narrative |
| `workHours`, `lunch`, `outsideMinutes` | the developer's day, from their config. Holes are already limited to it; say how much time with Claude fell outside |
| `holes[]` | attended nothing (no session, no meeting) for 30 minutes or more inside work hours |
| `sourceErrors[]` | a source that failed: say which, once |

### The calendar

When the developer set `calendarIcs` in their config, the board reads the calendar live and `sources`
already has its `agenda` lane: fetch nothing. Otherwise the board cannot reach the Google Calendar
connector, so you fetch the day for it. When `sources`
has no `agenda` lane and the connector is available, call `list_events` with `startTime`
`<day>T00:00:00`, `endTime` the next day's `T00:00:00`, `orderBy: startTime`, then store it and
build again:

```bash
$J calendar <day> - <<'EOF'
[{"at":"<start.dateTime>","end":"<end.dateTime>","title":"<summary>","detail":"<attendees, without you>","declined":<true when your responseStatus is declined>}]
EOF
$J build <day>
```

One object per timed event; leave out all-day and cancelled ones. Keep the offsets as given: the
command converts to UTC. A declined invitation stays in the list: it is shown only when a recording
proves it was attended. Fetch each day once: the copy in `~/.local/state/claudar/journal/calendar/` is what
the board shows from then on.

## 2. Add the Jira statuses

A `GH-<n>` key is a GitHub issue and a `GL-<n>` key a GitLab one, not Jira's: never ask Jira for
them. The build already read their title and state through `gh` or `glab`; one left without a title
could not be read, and you say so.

For every distinct `ticket` of the day's blocks, call the Atlassian connector's `getJiraIssue`
with `expand: "changelog"` and `fields: ["status", "summary", "assignee"]`. The response repeats the author's avatars on
every history; pass only what the CLI reads: the title, the assignee's name, the current status, and each
history's date and status items:

```bash
$J status ABC-1234 - <<'EOF'
{"fields":{"summary":"Fuite de cache entre compagnies","assignee":{"displayName":"Dev One"},"status":{"name":"Done"}},"changelog":{"histories":[
 {"created":"2026-10-21T09:56:20.532-0400","items":[{"field":"status","fromString":"To Do","toString":"In Progress"}]},
 {"created":"2026-10-21T11:07:31.388-0400","items":[{"field":"status","fromString":"In Progress","toString":"Done"}]}]}}
EOF
```

The full response is accepted too, unchanged.

When `changelog.total` exceeds the histories returned, fetch the rest before writing. A ticket
the connector cannot read is skipped; its blocks keep `status: null`, and you say so. Then build
again: the statuses land on each block, as the status in force at the block's end.

## 2b. What the developer reported from the board

`$J reports` prints what the board's ⚑ reporter filed, newest first: `kind`, `title`,
`description`, `ticket` when one was created, and `at`. These are the developer's own remarks on the
journal itself (a wrong block, a missing session, a display defect), written while looking at a day.
Read them before telling the day: a report on that day's board can explain why a block is wrong, and
the narrative must not repeat what the developer already flagged as false.

## 3. Plans

The model's `plans` already carries each touched plan's `checked / total`. Nothing to fetch.

## 4. Tell the day, then propose

In the developer's language, short: the hours with Claude (and how much outside work hours), the
sessions that ran in parallel by name, the meetings, what shipped (merges, tickets that reached
a done or release status of their workflow), what did not, and for each ticket worked on, what was done on it in one
line drawn from its prompts and commits. Then the proposals, each with the evidence that justifies
it:

| Proposal | When | Evidence to quote |
|---|---|---|
| **Reprendre** | a plan with unchecked tasks whose session ended mid-task | the plan path, `checked / total`, the session's last prompt opening |
| **Corriger Jira** | a merge commit of the day for a ticket whose status does not say the work landed; or a branch with commits while its ticket has not left its first status (names as the project's workflow spells them) | the merge sha and subject, the current status |
| **Rattacher** | a block with `ticket: null` | the most likely ticket: the adjacent block of the same session, or a key in the session's Jira calls |
| **Qualifier** | a hole with `answer: null` | its hours, and its `suggestion` when there is one; a calendar event the developer did not record that overlaps it, when you listed the calendar |
| **Signalement** | a report with no `ticket`, or one about the day being told | its title and date; offer to open the Jira ticket, or to fix it when it is about claudar-journal itself |

Never propose what the evidence does not show. A proposal with no evidence is a guess; leave it out.

## 5. Apply what the developer accepts

- **A Jira status**: transition by name through `listJiraIssueTransitions` (through `executeRead` on the Atlassian MCP connector), never by a
  remembered id, with a comment saying what moved it.
- **An attachment**: `$J answer <day> block:<block id> ticket ABC-1234`.
- **A hole**: `$J answer <day> hole:<hole id> label "dîner"`, or `... ignore` to stop asking.
- **Resuming**: name the plan and the first unchecked task, and offer to open a session there.

Answers given in conversation are the same as clicks on the board: both go to
`~/.local/state/claudar/journal/answers.jsonl`.

## The board

With Claudar installed, the board is the calendar button of its header: point the developer there and
start nothing. Without it, the board starts with the sessions (the plugin's `SessionStart` hook, unless
`CLAUDAR_JOURNAL_AUTOSTART=off`). `$J open` starts it if it is not running and prints its URL
(`http://localhost:3022/`, `CLAUDAR_JOURNAL_PORT` to change it). Offer the link after the narrative.
The page asks once for an access code: give the developer the `code` command to run in their own
terminal, and never run it yourself, so the code stays out of the transcript.
Its Jira links and the default project of a bare ticket number come from the Claudar profile
(`~/.config/claudar/profile.json`: `jira.site`, `jira.tokenFile`, `ticketPrefixes`); without them the
board shows no Jira link.
