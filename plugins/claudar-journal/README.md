# claudar-journal

Rebuilds a past working day from what this workstation already records, so « what did we do
yesterday? » gets an answer without digging. A Claude Code plugin, installed from the Claudar repo;
it does not need the Claudar cockpit to run.

```
/plugin marketplace add noobkilar/claudar
/plugin install claudar-journal@claudar
```

From a local checkout, `/plugin marketplace add ~/path/to/claudar` instead.

Then ask Claude « qu'est-ce qu'on a fait hier ? ». The `/claudar-journal` skill builds the day, adds
the Jira status of each block through your Atlassian connector, tells the day and proposes what
to do next: resume a plan, fix a status that lags behind the code, attach ticketless time, qualify
a hole. Nothing is applied without your yes. The board shows the same day as lanes, one per
parallel session.

## What it records

The plugin's activity hook (`bin/record.mjs`, on `UserPromptSubmit`, `Stop`, and `PostToolUse` for
`Bash` and Jira writes) appends one line per event to
`~/.local/state/claudar/journal/activity/<day>.jsonl`: when, which session, repo, branch, the ticket
read from the branch name, and a ticket key typed in the prompt, named in a commit message
(`#ABC-12`) or touched by a Jira write. **Never the prompt, the answer, the command or a comment's
text**: nothing past a ticket key is read from them. The journal starts on the day the plugin is
installed. `CLAUDAR_JOURNAL_RECORD=off` stops the recording.

`claudar-journal import [days]` (30 by default) fills the earlier days from the transcripts still on
disk, with the same lines the hook writes. It never doubles what is already recorded.

### Next to an activity hook of your own

If a hook of yours already appends these lines to another folder, one `<YYYY-MM-DD>.jsonl` per day,
point the journal at that folder and stop the plugin's hook, or every event is recorded twice.

For the sessions, in `~/.claude/settings.json`:

```json
{ "env": { "CLAUDAR_JOURNAL_RECORD": "off", "CLAUDAR_JOURNAL_ACTIVITY_DIR": "/home/you/.claude/activity" } }
```

For Claudar, which serves the board and lists recent sessions from the same folder, run
`systemctl --user edit claudar`, add this, then `systemctl --user restart claudar`:

```ini
[Service]
Environment=CLAUDAR_JOURNAL_ACTIVITY_DIR=%h/.claude/activity
```

The path in `settings.json` is absolute: `~` is not expanded. A board already running without
Claudar keeps the old folder until it is restarted. `CLAUDAR_JOURNAL_RECORD=off` does not stop
`claudar-journal import`, which writes into the same folder.

## What it reads

| Source | What is kept |
|---|---|
| the activity lines above | when, which session, repo, branch, ticket |
| `~/.claude/projects/*/<session>.jsonl`, and its `subagents/` | per session and per day, subagents included: cwd, commits and merges run, files edited, skills invoked, Jira keys touched, and the first 200 characters of each prompt you typed (injected skill text and harness messages are left out) |
| git, in the repos the day's sessions worked in | your own commits and merges of the day (`git config --global user.email`) |
| the plans and specs the day edited | checked and total tasks: `spec-tracker json` when it is on your PATH, the file's own `- [ ]` / `- [x]` boxes otherwise |
| Jira, through your connector in the session | each ticket's title, assignee and status history |

A pause over 15 minutes is not counted as work.

## What it writes

Everything under `~/.local/state/claudar/journal/`, and nothing anywhere else. **It pushes nothing.**

| File | |
|---|---|
| `activity/<day>.jsonl` | the activity lines |
| `<day>.json` | the day model, rebuilt on every read |
| `statuses.json` | the Jira statuses the skill fetched |
| `titles.json` | ticket titles the board read from Jira |
| `answers.jsonl` | your answers: holes qualified, blocks attached. Append-only |
| `reports.jsonl` | what the board's ⚑ reporter filed; `claudar-journal reports` prints it, and `/claudar-journal` reads it before telling a day |

## Jira

The board reads Jira with your own token, from the Claudar profile
(`~/.config/claudar/profile.json`, `CLAUDAR_PROFILE` to point elsewhere), the same keys the cockpit
uses:

```json
{ "jira": { "site": "https://your-site.atlassian.net", "tokenFile": "~/.config/claudar/jira.env" }, "ticketPrefixes": ["ABC"] }
```

`tokenFile` holds `ATLASSIAN_EMAIL` and `ATLASSIAN_TOKEN` (`claudar-secret ask` writes it without the
token reaching a transcript); `ATLASSIAN_EMAIL` and `ATLASSIAN_TOKEN` in the environment win over
it. The first of `ticketPrefixes` is the project a bare number belongs to: `1234` means `ABC-1234`.
Without a `jira.site`, the board shows no Jira link and the search stays on the journal. The skill's
Jira statuses go through Claude's own Atlassian connector and need none of this.

## GitHub and GitLab

GitHub goes through your `gh` login, GitLab through your `glab` login. github.com and gitlab.com are
known; an Enterprise or self-hosted address comes from the same Claudar profile, or from `GH_HOST` /
`GITLAB_HOST`, which win over it:

```json
{ "github": { "host": "github.example.com" }, "gitlab": { "host": "git.example.com" } }
```

Without `glab`, or when it fails, merge requests are read with `GITLAB_TOKEN`, sent to one host:
`GITLAB_HOST`, else the profile's `gitlab.host`, else gitlab.com. A missing CLI shows nothing, with
no error.

A `GH-<n>` ticket is a GitHub issue and a `GL-<n>` one a GitLab issue: the board reads its title and
state (cached five minutes) from the `origin` of the repository its blocks ran in. When that
directory is gone, the session's other repositories are used only if they name a single project.

## The other sessions, now

`claudar-journal now [minutes] [--self <session>]` lists the sessions seen in the last 60 minutes (or the
minutes given), newest first: name, `working` or `waiting`, repo, branch, ticket, working directory,
last prompt and last edited files. Nothing registers: it reads the same activity log as the day. Ask
`/claudar-journal` « qu'est-ce que font les autres sessions » and it runs this for you.

## The board

Inside Claudar, the calendar button of the header opens it: the cockpit serves it at `/journal/`, and the
plugin only records. Its settings are the « Journal » section of Claudar's Réglages and the gear inside the journal,
both on the same file, calendars to read included; the addon switches off in Claudar, and « Synchroniser l'agenda » has a headless Claude session read the connected Google Calendar for
the day shown. Without the cockpit, the plugin serves it itself:

```bash
node bin/claudar-journal.mjs open    # starts it if needed, prints http://localhost:3022/
node bin/claudar-journal.mjs code    # the access code the page asks for once
```

It starts on its own: the plugin's `SessionStart` hook runs `claudar-journal autostart` in the
background when a session starts or resumes. It prints nothing, adds nothing to the session's
context, and does nothing when the board already runs. `CLAUDAR_JOURNAL_AUTOSTART=off` turns it off.
Its header links back to the Claudar cockpit (3020) while it answers.

The day runs down the page: one column per session, meetings first, headless sessions grouped in
the last column, the names pinned on top. `−` and `+` set the hour height. Today opens on its latest
activity, another day on the start of its work hours.

Above the day: two multiple-choice filters, `Sessions` and `Tickets` (`Sans ticket` is one of the
tickets), one toggle per add-on column (each source, `agenda`, the headless sessions), remembered in
the browser, and the holes button, which opens every hole of the day in one dialog to answer them in
place. Filtering and toggles only hide columns: holes are always computed from every session and
meeting of the day.

`Trouve-moi` (and `claudar-journal find <ticket>`) is a side panel listing every moment a ticket was
worked on across the whole journal: the days, the sessions by name, the hours. Its search suggests
every ticket of the last three months as you type, by key or by words of the title, and reads the
ticket from Jira too (title, status, assignee) when the profile allows it.

A block's `Commits` tab draws its ticket's history in each repository the day's commits are in,
across every branch: the ticket's commits, what its merges brought in, the cherry-picks (named by
`-x`, or the same whole message on another commit) with the branches holding them, and each
commit's pull or merge request (see [GitHub and GitLab](#github-and-gitlab)).

A block's dialog offers `Conversation complète`: for a block with a ticket, every moment that ticket
was worked on, any session and any day, in order; for one without, the session's day. Your
messages, Claude's replies, its multiple-choice questions and your answers, how long each turn took.
Tool calls are folded; side chains are left out.

`Par session` (the default) gives each session its column; `Par ticket` gives each ticket one.
`Ledger` replaces the columns with one block per session: everything it used that day (scoped rules
and instruction files, skills, MCP calls by server and tool, agents, commands, plain tools, settings
hooks), each with its count and its first and last time. A row type the parser does not know shows
as `lignes non reconnues : N`, never as silence.

It binds `127.0.0.1` only and answers to `localhost` and `127.0.0.1`; any other `Host` is refused.
Nothing is read or written without the access code, given once in the browser and kept in a cookie,
so the other accounts of the machine get nothing. A board started before an update that added this
keeps answering everyone until it is stopped.
`page/out.html` is `page/page.html` with Claudar's page chrome (`web/chrome/`) inlined, and it is
committed because an installed plugin is copied without the rest of the repo:

```bash
node build.mjs           # after changing page/page.html or web/chrome
node build.mjs --check   # fails when out.html is behind
```

## Settings

The board follows Claudar: its light or dark mode, its colour theme and its language, read from
`~/.local/state/claudar/appearance.json`. Without the cockpit it is dark, in the `language` of its
config file (`fr` or `en`).

The gear in the board's header opens its settings: work hours,
lunch, the live calendar's iCal address (never shown back, only whether one is set) and autostart.
They are written into `~/.config/claudar/journal/config.json` (mode 600), every key optional:

```json
{ "workHours": { "start": "07:00", "end": "15:00" }, "lunch": { "start": "12:00", "end": "13:00" } }
```

Defaults: 9:00 to 17:00, lunch 12:00 to 13:00; `"lunch": null` turns lunch off. Holes are only
looked for inside work hours, minus lunch.

| Variable | Default |
|---|---|
| `CLAUDAR_JOURNAL_PORT` | `3022` |
| `CLAUDAR_JOURNAL_AUTOSTART` | on; `off` leaves the board stopped until `claudar-journal open` |
| `CLAUDAR_JOURNAL_RECORD` | on; `off` stops the activity hook |
| `CLAUDAR_JOURNAL_DIR` | `~/.local/state/claudar/journal` |
| `CLAUDAR_JOURNAL_ACTIVITY_DIR` | `~/.local/state/claudar/journal/activity` |
| `CLAUDE_PROJECTS_DIR` | `~/.claude/projects` |
| `CLAUDAR_JOURNAL_EMAIL` | `git config --global user.email` |
| `CLAUDAR_JOURNAL_SOURCES_DIR` | `~/.config/claudar/journal/sources.d` |
| `CLAUDAR_JOURNAL_CONFIG` | `~/.config/claudar/journal/config.json` |
| `CLAUDAR_PROFILE` | `~/.config/claudar/profile.json` |

## The calendar

`/claudar-journal` fetches the day's Google Calendar through Claude's connector and stores it with
`claudar-journal calendar <day> <json|@file|->` (the connector's `list_events` response, or events
trimmed to `{at, end, title, detail?, declined?}`), under `~/.local/state/claudar/journal/calendar/`.
The board shows it as the `agenda` lane.

When a meeting recorder of yours (a source, below) recorded a meeting the calendar planned, the two
are one block: the recorder's hours, the calendar's title, the recorder's title as the note. A
declined invitation appears only when a recording shows you attended it.

### Live, from your private iCal address

Set `"calendarIcs"` in the config (or `CLAUDAR_JOURNAL_CALENDAR_ICS`) to your calendar's secret iCal
address, and the board reads the calendar on every build instead: a meeting cancelled or declined
leaves the journal at the next read. Recurring meetings are expanded with their exceptions. The feed
is downloaded at most every five minutes into `~/.local/state/claudar/journal/calendar.ics` (mode
600; a failed download keeps the last copy), and read by `bin/ics-events.py`, which needs
`icalendar` and `recurring-ical-events` for `python3`. The address is a secret: it stays in your
config, never in a repo.

## Your own sources

Anything else you want on the day is a script of yours, not part of the plugin. Every executable in
`~/.config/claudar/journal/sources.d/` is run with the day as its only argument and prints one JSON
event per line:

```json
{"at":"2026-11-06T20:41:00Z","end":"2026-11-06T22:03:00Z","title":"Sprint review","detail":"the team","ticket":null}
```

Each source gets its own lane, named after the file. Its events count as attended time, so a
meeting fills the hole it covers. A source that fails or takes over 10 s is reported in the summary
line and skipped.

## Next to another day-journal

This plugin owns its name, its port, its folders and its variables: `claudar-journal`, 3022,
`~/.local/state/claudar/journal/`, `~/.config/claudar/journal/`, `CLAUDAR_JOURNAL_*`. It can be
installed beside a `day-journal` plugin from another marketplace without either reading or writing
the other's files. Both skills answer the same questions, though: keep one enabled
(`/plugin disable …`) unless you mean to compare them.

## Tests

```bash
node --test
```
