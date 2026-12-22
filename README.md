# Claudar

(Claude + radar, like its logo.)

A local page that drives the Claude Code sessions running in herdr: the sessions menu with their
state, the conversation, a text box, answers to a blocked session, resuming any session of the last
30 days, starting one from a backlog task, the journal of your day, and tabs for what each session
runs (Tests, Scripts, Tâches, Sous-agents, Sous-sessions). More comes as
addons (Stats, Advice, Connectors, Rules and Skills among them), chosen from the **Claudar Official** catalog or from one of your own. What is built and
what is next, with boxes to tick: [`docs/roadmap.md`](docs/roadmap.md).

The interface is in French or English. Settings are under « Réglages » (Settings in English).

## Requirements

- **Linux, or Windows with WSL2, with systemd.** Under WSL, set `systemd=true` under `[boot]` in
  `/etc/wsl.conf`, then run `wsl --shutdown` from Windows. On macOS there is no launch agent: run
  `claudar serve` by hand; macOS is not tested.
- **Node 24 or later** with `npm`, **git** and **curl**, installed before you start. `install.sh`
  does nothing without Node.
- **A Claude Code login.** `install.sh` installs Claude Code when it is missing, not your account.
- **`~/.local/bin` on your `PATH`**: the commands are linked there.
- **`sudo`**, for the system packages the installer adds.
- Chrome or Chromium for the app window; any browser opens `http://localhost:3020`.

## Install

```bash
git clone https://github.com/noobkilar/claudar.git   # keep it: the install links into this folder
cd claudar
bash install.sh                      # the generic profile: every integration off
claude                               # sign in once, if Claude Code is new on this machine
claudar open                         # Chrome --app window on http://localhost:3020
claudar code                         # the access code the page asks for once
```

`bash install.sh --profile ~/my.json` starts from your own profile. Re-running `install.sh`
converges. `--no-deps` installs none of the programs below.

A user service gets systemd's `PATH`, not your shell's, so `install.sh` writes one into both units:
the folders of your shell's `PATH` that hold `node`, `claude`, `herdr` and the other programs Claudar
runs, then the system ones. Re-run it after one of them moved, such as a new Node under nvm. A
drop-in of your own (`systemctl --user edit claudar`) still wins. If a service does not start, read
`journalctl --user -u claudar`.

### What `install.sh` installs

When missing, and unless `--no-deps`:

| Program | How |
|---|---|
| Claude Code | `curl https://claude.ai/install.sh \| bash` |
| herdr, which hosts the sessions | the release named by `herdr.dev/latest.json`, checksum checked, into `~/.local/bin` |
| `jq`, `zenity`, `tmux`, a microphone recorder | your package manager (apt, dnf, pacman, brew), with `sudo` |
| [rtk](https://github.com/rtk-ai/rtk), for **every** Claude Code session | its `install.sh` from GitHub, `curl \| sh`, into `~/.local/bin` |
| Playwright CLI and Chromium, for the sessions Claudar starts only | `npm`, into `~/.local/share/claudar/playwright/` (about 750 MB) |

What they cost, and the other tools worth adding: [`docs/optional-tools.md`](docs/optional-tools.md).

It then builds the page, links `claudar` and its helpers into `~/.local/bin`, copies the profile once
to `~/.config/claudar/profile.json` (never overwritten), runs `claudar.service` and
`claudar-runner.service` as user units, and adds a desktop launcher (under WSL, also a Start menu
entry, with `sudo`).

### What it changes in your Claude Code and git settings

- **herdr's Claude Code integration** (`herdr integration install claude`), a hook in
  `~/.claude/settings.json` that reports each session's state. Added whenever herdr is present,
  `--no-deps` included.
- **rtk's hook** in `~/.claude/settings.json`, which rewrites shell commands to shorten their output
  (not with `--no-deps`).
- **The status line.** With a `~/.claude/statusline.sh`, one line is added that copies the limits to
  Claudar (a warning says so when it cannot). With no script and no `statusLine` in `settings.json`,
  `statusLine` is set to `claudar-statusline`. A `statusLine` of your own is otherwise kept, and
  Claudar then shows no limits.
- The `AskUserQuestion` hook an older Claudar left in `settings.json` is removed.
- The rules of your profile's `profileRules` folder are linked into `~/.claude/rules/`.
- `.claudar/` is added to your global git excludes.

Claudar's own hooks, rules and skills are not written there: they reach only the sessions it starts.

`claudar update` (or the button at the bottom of the page) fast-forwards the clone to `origin/main`
and runs `install.sh --no-deps`. It refuses off `main`, with local changes or with commits of your
own.

`bash uninstall.sh`, from the same checkout, removes the units, the links, the launcher, the status
line changes and Claudar's Playwright. It keeps your profile, Claudar's state, installed addons and
the shared programs, and prints how to remove the herdr and rtk hooks.

## First minutes

1. On its first run the page opens a **guided tour** that lights up each part and says what it is
   for. It starts in English with an FR/EN switch; « Réglages › Aide » plays it again.
2. Sessions run in herdr: start one from the page, or run `claude` in a herdr pane.
3. « Réglages › Addons » (Settings › Addons): **Claudar Official** is built in. Install what you want
   from it (Effects shows what a session did outside itself: drafts, tickets, pull and merge
   requests).

## Also there

- **Dictation**: the composer's microphone drives Claude Code's `/voice` in a hidden session. The
  audio goes to Anthropic, and `/voice` needs a claude.ai account.
- **Secrets**: `claudar-secret ask "<label>" <file>` asks in the page and writes the value to a 0600
  file under your home; `sudo -A` can use `claudar-askpass`. The value stays out of the transcript.
- **Drafts**: with the Effects addon on, a message a session writes for someone else waits in Claudar
  until you send it.
- **Spaces**: the menu groups sessions in spaces (herdr workspaces). « + Nouvel espace » makes one
  with its own folder; drag a session to move it.
- **Messages between sessions**: sessions write to each other with Claude Code's `SendMessage`.
  Claudar gives the ones it starts a rule and a skill: such a message is never your approval.

## Tokens, credentials, network

Claudar types into the unmodified `claude` binary through herdr's socket and reads the transcripts
Claude Code writes. It spends tokens of your Claude account:

- **Without a click:** short Haiku jobs, sent through its runner, that put a raw tool call into a
  plain sentence and translate a text written in the other language than the interface's. No setting
  turns them off.
- **Without a click, by default:** autocompact, on the sessions Claudar started. Past a context size,
  or idle with a large context, it asks for a handoff note and sends `/compact`
  (« Réglages › Autocompact »).
- **When you ask:** the prompts you send, sessions you start, the check a session runs before ✕
  closes it, keep-alive pings (per session), an orchestrator and its sub-sessions, the Automatismes
  addon, the journal's calendar sync.
- Its rules and skills add to the context of the sessions it starts.

**Credentials.** It never reads or forwards a Claude OAuth or session token and never uses the Agent
SDK with the subscription. The runner runs your own `claude` with your login, through a symlink to
`~/.claude/.credentials.json` in its otherwise empty config folder. Jira is read with the token file
you name in the profile; GitHub and GitLab through `gh` and `glab`.

**Network.** It listens on 127.0.0.1 only. It goes out to check for its own updates (`git fetch`),
to fetch addon catalogs, to read your forge and Jira, and through Claude Code. The security model,
and what it does not protect against: [`SECURITY.md`](SECURITY.md).

A browser asks once for the access code, which `claudar code` prints, and remembers it in a cookie.
Delete `~/.local/state/claudar/access-code` and restart Claudar to sign every browser out.
`CLAUDAR_OPEN_PAGE=1` in the service's environment serves the page without a code.

## The profile

Everything that belongs to a workstation rather than to Claudar lives in
`~/.config/claudar/profile.json` (`CLAUDAR_PROFILE` points elsewhere). An integration
missing from it is off, and its entries do not appear in the page. Every key is listed and
editable in « Réglages › Profil »; a change applies when Claudar restarts.

| Key | What it turns on |
|---|---|
| `workspace` | the folder holding your repos; a new session picks one of them |
| `worktreeRoots` | where worktrees are looked for (default: `workspace`) |
| `worktreesDir` | where a worktree is looked up by name (default: `<workspace>/.worktrees`) |
| `startRepo` | the repo a session started from a ticket opens in |
| `ticketPrefixes` | the Jira project keys to recognise (`["ABC"]`); default any `XYZ-123` |
| `ticketStartSteps` | the steps a session started from a ticket follows (`{key}` is the ticket) |
| `jira` | `{ site, tokenFile }`: Jira tickets and links to issues |
| `ticketSources` | Where « Depuis un ticket » reads: `github`, `gitlab`, `jira`. Unset: `jira` when its site is set, else the choice is hidden |
| `gitlab` | `{ host, defaultGroup, groupOf }`: merge request links and short `repo !123` forms |
| `slots` | `{ dir, slotLabel, ticketLabel, reposEnv }`: Docker slots per ticket; `reposEnv` names the env var a slots tool reads the workspace from |
| `slack` | `{ teamId }`: links open the Slack app |
| `browser` | `{ base, storybook }`: what `claudar-open` (the Browser addon) resolves a path or a story against |
| `apis` | `{ default, list }`: the APIs and identities of the API addon (`claudar-api`); without any, only a full localhost URL is sent |
| `e2eLockDir` | the temporary folder where end-to-end tests put their locks |
| `layerUpdate` | `{ composeDir }`: the Claude layer update button |
| `handoffDir` | where the smart autocompact writes its handoff notes |
| `autoCompactWindow` | Claude Code's autocompact window for the sessions Claudar starts or resumes, in tokens (default 1000000) |
| `orchestratorModel` | the orchestrator's model (default `sonnet`) |
| `missions` | per mission (`research`, `plan`, `build`, `check`), what its sub-sessions leave out: `excludedRules` (file names in `~/.claude/rules`) and `skillsOff` (skill names; no effect on a plugin's skill, `plugin:name`) |
| `screenshot` | `{ command, regionCommand }`: the screenshot tool, `{dir}` being where it writes the PNG (default `cosmic-screenshot`, COSMIC's; without it the browser asks which screen to share) |
| `modNoticeEndings` | fixed endings of a mod's notices under the prompt, put back when Claude Code cuts the line |
| `flows` | `{ "<repo folder>": "<file>" }`: the delivery flow of a repo, a file in `~/.config/claudar/flows/` |
| `profileRules` | a folder of your own rules (`~/.config/claudar/rules`), linked into `~/.claude/rules` by `install.sh`: every session reads them |

`profiles/example.json` is the empty one; `test/fixtures/team-profile.json` shows every key filled.

**GitHub and GitLab.** The forge is read from each repo's remote and each pull or merge request link: `gh` reads GitHub, `glab` reads GitLab, each with its own login. No profile key is needed for gitlab.com or github.com. With `github` or `gitlab` in `ticketSources`, « Depuis un ticket » lists the open issues of the projects folder's repositories and starts the session in the issue's repository.

**Its own runner.** `claudar-runner.service` (127.0.0.1:3021) lives in `runner/`. It starts, stops and
restarts with `claudar.service`, like the journal and the backlog, which live inside Claudar. Claudar
sends it tool-less Haiku jobs to put tool calls into plain sentences (`server/explain.mjs`). It runs
on the workstation's own login, linked from a clean config dir: Claudar holds no Claude token,
only the runner's own bearer token in `~/.local/state/claudar/runner/runner.env`, with its
jobs and its usage ledger beside it. Extra environment for the runs it starts (for example a
variable your own hooks read) goes in that same file. Réglages › Runner shows what the runner
consumed from that ledger: totals, the 5-hour and weekly windows, breakdowns and the jobs.

**Side panel:** `chrome://extensions`, developer mode, *Load unpacked*, pick `extension/` in this clone.
Its id is fixed by the manifest key: `pojlcfhojamfdgllipkhghonjeiaaahn`, the one the server allows
to frame the page.

## Backlog

« Backlog » in the header keeps your waiting tasks, in `backlog.json` of Claudar's state folder. A task
can point at a ticket by its URL, and « Démarrer » opens the new-session form pre-filled. Sessions
use `claudar-backlog list|add|done|link`; closing a session files what it left pending there.

**From a link:** a link to `http://localhost:3020/?start=<base64url JSON {title, prompt, repo,
todo}>` opens the *Nouvelle session* form pre-filled. Nothing starts until *Démarrer*.

## Sessions Claudar starts

A session started or resumed from Claudar, the orchestrator included, is launched with
`--remote-control`, `CLAUDAR_SESSION=1` and `--plugin-dir` (an orchestrator's sub-sessions get the
last two but no `--remote-control`: the orchestrator decides for them). `--plugin-dir` is a plugin
holding Claudar's skills (named `claudar:<skill>`), a `PreToolUse` hook on `AskUserQuestion`
that does nothing, and two hooks that hand its rules to the session (at start, resume, `/clear` and
compaction) and to each subagent. Without the first one Claude Code writes a question to the
transcript only once it is answered, and Claudar cannot show its choices. The server writes it into
`~/.local/state/claudar/layer/` when it starts: restart it after a change to `rules/` or `skills/`.
Claude Code keeps 10,000 characters of a hook's output, so the rules together stay under that.

- A session you open by hand gets none of this, and Claudar never compacts it on its own. Its
  questions show as a permission card unless a hook of yours matches `AskUserQuestion`.
- « Relancer » and the `claudar-relaunch` skill close a session once it is at rest and resume it in the same space,
  conversation kept, so it loads what was installed since it started. Its prompt box must be empty.
- The status-line tap stays global: it only observes.

**Orchestrators:** sessions form one list, the sub-sessions folded under their orchestrator's card.
Every start and resume form offers *Démarrer en tant qu'orchestrateur Claudar*. A session that
opens Claude sessions in herdr panes on its own rules is shown as an orchestrator too. A launch that opens no
herdr pane (`claude --bg`, `claude -p`) is not followed, and Claudar never changes the command line
of a session it did not start. Each turn of an orchestrator carries the statuses of its sub-sessions that
changed, and a start, a resume or a compaction all of them: two hooks given with `--settings` print files
Claudar keeps current, so nothing wakes it up for this.

An orchestrator writes to its sub-sessions on its own. Their questions come up to it: you answer
them there, and it answers alone only when it is sure. Permission requests stay yours. A finished
sub-session reports to it and closes itself.

Each sub-session gets a mission: `research`, `plan`, `build`, `check`, or `full` for everything. It
narrows the built-in tools and claude.ai connectors (off unless asked for), and gives `build` and
`check` two light agents, so a sub-session and its subagents load only what the work needs. A flow's
gate sessions (below) load everything.

## Delivery flows

A flow is the list of gates a request goes through, in JSON. Ask an orchestrator for a flow on a
repo of your `workspace`: it calls `start_work`, and Claudar opens each gate session itself, one at
a time (or several lots at once, see « Lots »), up to a pull request, and merges it under the flow's `merge` policy (below). The
shipped [`flows/default.json`](flows/default.json) goes plan, your approval, build, validate (with a
review), e2e, pull request, with the tests inside build. It names no test command, so `start_work` refuses until one of your
files gives it:

```json
{ "version": 1, "gates": { "tests": { "by": "command", "run": "node --test", "in": "build" } } }
```

### Layers

| Order | File | Trusted |
|---|---|---|
| 1 | `flows/default.json`, shipped | yes |
| 2 | `~/.config/claudar/flow.json` | yes |
| 3 | `.claudar/flow.json` in the repo | once you approved it |
| 4 | the file your profile's `flows` names for the repo, in `~/.config/claudar/flows/` | yes |

A later layer replaces a gate whole, and `null` removes it. Until you approve the repo's file,
`start_work` refuses on that repo and puts a card showing the resulting gates and those removed;
ignoring the card keeps it refused. The approval holds for that exact content, and the file can only
make `merge` stricter (`auto`, then `ask`, then `never`).
`.claudar/` is in your global git excludes: committing the file takes `git add -f`.

### Setting up and reading a flow

The `claudar-flow` skill walks a session through writing a flow file: it reads what the repo already runs,
proposes only the gates that differ from the default, asks which layer holds them and writes after your yes.
Two read-only commands help:

```
claudar-gate effective [<folder>]   # the gates of the folder's repo once the layers are laid over each other, then removed and unset gates, merge, repo file
claudar-gate ledger [<repo>]        # the works Claudar recorded: gates, failures, log and questions
```

`effective` runs offline and needs no gate session; `ledger` asks Claudar and refuses a path (a folder name only).
When a repo has a flow file of your own, `start_session` tells the orchestrator so, and it suggests `start_work`.

### Merge policy

The top-level `merge` key of a flow picks what happens to the work's pull request once its proofs hold:

| Value | Effect |
|---|---|
| `ask` (default) | a card asks for your click, then Claudar merges |
| `auto` | the session merges through `claudar-gate merge` |
| `never` | nothing merges; you merge by hand |

Either way the merge happens at the commit the proofs cover: if the pull request's head moved, it is
refused. The orchestrator never merges. `auto` takes effect only from your own files, layers 2 and 4
(`~/.config/claudar/flow.json`, or the file your profile's `flows` names). In the repo's approved
file (layer 3) it can only keep or tighten the policy, so `auto` there is ignored and the flow asks.

### Gates

| Field | Value |
|---|---|
| `by` | `session` (a new session), `subagent` or `agent` (the session named by `in`), `command`, `developer`, `merge` |
| `in` | the session gate that hosts a `subagent`, `agent` or `command` gate |
| `needs` | the gates that come first |
| `run` | the command line of a `command` gate |
| `mission` | `plan` writes the spec and plan, `build` builds the tasks and takes the fixes |
| `skill` | a skill named in the mission |
| `isBlocking` | `false`: a failure is reported and nothing waits |
| `per` | `lot` runs the gate once per lot, `work` once for the work |
| `role` | the name of an entry of the flow's `roles` |

An unknown field is refused. A gate id is 1 to 64 letters, digits, `-` and `_`, starting with a letter or digit; `run`, `skill`,
`role` and `mission` are one line of 500 characters at most; a flow has 100 gates and a file 256 KiB
at most.

### Lots, roles and integrate

The `plan` session may write `lots.json` in the plan folder: 1 to 8 lots, each `{ id, repo, needs, touches }`
with a `lots/<id>.md` file. `claudar-gate plan` refuses it (`plan_lots`) when a field is wrong, a `needs`
cycles, or a lot's `repo` is not the work's repo (one repo only for now). Without `lots.json` the work is one
implicit lot.

Once the plan is proven, Claudar creates one worktree per lot with `git worktree add`, beside the repo
(`<projects>/.worktrees/<repo>-<work>-<lot>`, branch `<work branch>-<lot>`). A lot's `build` starts when its
`needs` passed `build`, its `touches` globs overlap no running lot, and fewer than the flow's `maxParallel`
sessions run. A session with a lot in its mission file works only in that lot's worktree.

With more than one lot Claudar adds an `integrate` step after every `build`: it merges each lot branch into the
work branch with `git merge --no-ff`, in lot order. On a conflict it aborts, holds the gate and shows a card
listing the files; resolve them in the work folder and click « Réessayer ».
`validate` and `e2e` failing reopens `build` once on the fix task, in the work folder.

`roles.<name>` is `{ "agent": "<agent>", "when": [{ "touches": "<glob>", "agent": "<agent>" }] }`: the mission
names the implementer for a lot (first `when` whose `touches` overlap the lot's, else `agent`) and the
reviewer. An agent with no `.claude/agents/<name>.md` falls back to `general-purpose`, said in the mission.

### Proofs and cards

No next gate session opens while any session, yours included (an orchestrator's excepted), is open
in the folder it goes to; the orchestrator is told once that the gate waits.

A gate session gets a mission file (`~/.local/state/claudar/missions/`) listing the gates it owes and
the command that proves each:

```
claudar-gate run <gate>           # runs the gate's command and records the exit code
claudar-gate pass <gate> <file>   # a verdict of 600 characters at most, the file under /tmp; or fail
claudar-gate plan <folder>        # spec.md, plan.md and qa.md, tracked by git, under docs/
claudar-gate show                 # the gates and their states
claudar-gate check <file>         # offline; the file under the current folder or /tmp
```

It exits 0 when passed, 1 when refused or failed, 2 when Claudar does not answer. A command is killed
after 30 minutes. A command or verdict proof counts at the current `HEAD`, commits touching only the
plan folder aside, and a pass needs a clean tree. A command proof is the exit code of a
command `claudar-gate` ran itself, though nothing stops a session that reads the page secret from
posting one. Claudar checks a plan proof; a verdict, the pull request's included, is what the session
says.

A `developer` gate waits on a card (approve, skip or stop). A blocking gate that failed twice holds
the whole work on a card (retry, skip or stop); the orchestrator can retry it too (`retry_gate`), and
has `work_status` and `stop_work`. Only you approve or skip, and only you reopen a gate whose launch
a restart interrupted.

Claudar runs no `run` command: the gate session does, through `claudar-gate`, which it may call
without a permission dialog, and only with a command from your files or an approved repo file. This
is no sandbox: a session with broad permissions can read the page secret, like anything running as
you ([`SECURITY.md`](SECURITY.md)).

## Addons

Each tab is an addon or a built-in. **Built in**, always there and never moved: Tests, Scripts,
Tâches, Sous-agents and Sous-sessions at the bottom. **Optional modules** still inside Claudar (Journal) is switched on or off in « Réglages › Addons ». A switched-off module has no tab, no route and no background
work.

**Claudar Official** is the catalog built into the marketplace: the
[`noobkilar/claudar-addons`](https://github.com/noobkilar/claudar-addons) repository, the only one
that bears the name. Nothing ships inside Claudar that you are made to take: you install from
there what you want, each after a look at its source and
a confirmation. Your own catalog is any git repository holding a `marketplace.json`, added by
address in the same panel.

An addon may also give the sessions Claudar starts some rules and skills, only while it is on. A
running session reads the rules again at its next compaction or clear; a skill appears in sessions
started afterwards. A session already open when an addon changes shows which of its features are
not active yet, with a *Relancer* button.

Anyone can write one, in their own repository:

```
claudar addon add <git url | folder>
claudar addon list | remove <id> | update <id> | on|off <id>
```

An addon runs with your rights: read it before you add it. The contract is in
[`docs/addons.md`](docs/addons.md), experimental for now; `test/fixtures/hello` is the starter.

## Practices, to pick from

Claudar's own rules (`rules/claudar-*.md`) and skills are not installed in `~/.claude`: only the
sessions Claudar starts or resumes get them (see « Sessions Claudar starts »). `practices/` is a catalog of generic working flows for Claude Code, usable with or without the
cockpit: 19 rules, eight skills and two hooks. Nothing there is installed for you:
[`practices/README.md`](practices/README.md) lists each one with what it does, and you copy the
ones you want. Or open Claude Code in `practices/` and ask for them by name; its `CLAUDE.md` says
how to install one without overwriting yours. `docs/ai-practices.md` explains the thinking.

## Plugins

The repo is also a Claude Code plugin marketplace (`.claude-plugin/marketplace.json`). A plugin there
installs on its own, with or without the cockpit:

```
/plugin marketplace add noobkilar/claudar
/plugin install claudar-journal@claudar
```

| Plugin | What it does |
|---|---|
| [`claudar-journal`](plugins/claudar-journal/README.md) | rebuilds a past working day from this workstation's records: one lane per Claude session, ticket statuses, what to do next, and a day board. It records its own activity and pushes nothing |

### The journal board

Inside Claudar, the calendar button of the header opens it at `/journal/`. Without the cockpit, the
plugin serves it at `http://localhost:3022/`, behind an access code of its own. What it shows:

- **The day**, hours running down the page, one column per Claude session that ran that day,
  meetings first. Each block is a stretch of work on one ticket: a click gives its prompts, files,
  commits, the ticket's status changes that day and the full conversation.
- **Holes**, stretches inside your work hours where nothing ran, to qualify in place.
- **Par ticket**, one column per ticket instead of per session.
- **Trouve-moi**, every day and session a ticket was worked on, across the whole journal.
- **Ledger**, what each session used: rules, skills, MCP tools, agents, hooks, with counts.
- **Commits**, the ticket's history drawn across branches, with cherry-picks and merge requests.

Ask Claude « qu'est-ce qu'on a fait hier ? » and `/claudar-journal` tells the same day in words,
with what to do next.

Names of people and organisations are never listed in the repo: put them in
`~/.config/claudar/leak-words`, one per line (a word, or a pattern between slashes), and
`test/leaks.test.mjs` fails when a tracked file holds one.

## Where state lives

| What | Where |
|---|---|
| secret, selected session, addons, keep-alive, automations, delivery flows and approved flow files | `~/.local/state/claudar/state.json` (0600) |
| flows index (Flows addon) | `~/.local/state/claudar/addons/flows/flows.sqlite` |
| bug reports (⚑) | `~/.local/state/claudar/reports.jsonl` |
| limits from the status line | `$XDG_RUNTIME_DIR/claudar/status/` |

`CLAUDAR_PORT`, `CLAUDAR_STATE_DIR` and `CLAUDAR_EXTENSION_ID` override the defaults.

## Develop

```bash
cd claudar && node --test          # server and page helpers
node web/build.mjs                 # web/out/index.html (git-ignored)
```

`storybook/` shows the components of `web/ui.js` with Claudar's tokens and stylesheet. It has its
own `package.json` and dependencies; Claudar itself keeps none, and nothing outside imports from it.

```bash
cd storybook && npm install && npm run storybook   # http://127.0.0.1:6006, this machine only
```

The « Storybook » addon of Claudar Official shows the stories a session touches.

The page is one script concatenated from `web/*.js` by `build.mjs`; two modules declaring the same
top-level name fail the build.

## Licence

MIT, see [LICENSE](LICENSE). The bundled fonts keep their own licences: [web/chrome/fonts](web/chrome/fonts/README.md).
