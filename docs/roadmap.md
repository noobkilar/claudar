# Claudar roadmap

The project's plan, kept in the repo so anyone can pick it up from any machine. Tick a box in the
same commit as the work it describes, with the commit or pull request beside it when it helps.
Open questions are boxes too: answering one is progress.

## What Claudar is for

A local cockpit over the Claude Code sessions running on a workstation: one window that lists
every session, shows the one you pick, lets you write to it, and carries side panels (addons) you
switch on and off. The numbers it shows are there to improve the way you work with Claude: which
skills and flows cost tokens, time and corrections.

## Principles that do not move

- **No other client.** Claudar types into the unmodified `claude` binary through herdr and reads
  the transcripts Claude Code already writes. What spends tokens is listed in the README.
- **No credential.** It never reads, stores or forwards a Claude OAuth or session token, never
  calls an Anthropic endpoint, never uses the Agent SDK with a subscription.
- **Nothing listens off the machine.** The server binds 127.0.0.1 and checks a local secret, the Host
  and the Origin. Exposing it anywhere else is a design decision of its own, not a setting.
- **Nothing it opens dies with it.** herdr hosts the sessions; closing the window or restarting
  the server leaves them running.
- **Generic by default.** Every integration is off until a profile turns it on
  (`~/.config/claudar/profile.json`); nothing in the code names a team, a host or a person.
- **The transcript format is not a contract.** Parsing stays in a few small modules, so a format
  change is a one-file fix.

## Built

### Core

- [x] `/clear` keeps the same session on screen (#6)
- [x] Sessions menu: state (working, idle, blocked, done), tokens, context fill, keep-alive, last
      used; blocked first; a day total
- [x] Conversation view: messages, folded thinking and tool calls, tables, answered questions
- [x] Text box that prompts the session, interrupt, and answering a blocked session's question
- [x] Keep-alive per session
- [x] New session: from scratch (repo optional), from an old session, from a backlog entry, from an
      assigned ticket
- [x] Resume any session of the last 30 days
- [x] Closing a session selects another one
- [x] Local backlog: header window, ticket links, `claudar-backlog`, filled when a session closes (#108)
- [x] Whole interface in French or English, switchable
- [x] Settings window: addons, status bar, input and dictation, autocompact, boards, sessions menu,
      messages
- [x] Themes: five built-in and custom ones, dark and light, with separate code-block and
      message-type colours (#34)
- [x] Profile for every integration, generic when absent; `install.sh --profile`
- [x] « Réglages › Profil »: every profile key listed and editable (#35)
- [x] Chrome app window and side-panel extension
- [x] Installable web app with its own taskbar icon (#1)

### Addons

- [x] Stats live, with what grew the context most
- [x] Usage: the context window broken down like Claude Code's own report
- [x] Sub-agents: each one full screen, with every session feature
- [x] Rules: rendered, with why each load happened
- [x] Skills
- [x] Flows: the detail of each case, full size
- [x] Effects: what a session does outside itself (drafts, tickets, pull requests, worktrees), one
      card per action in real order, regroupable; drafts wait in Claudar until sent
- [x] Tests: the tests a session runs, live; and the Scripts console
- [x] Plan: a spec's checkboxes ticking as the session works
- [x] API client: identities, OpenAPI lookup, calls per session, approval before a non-local host,
      production writes refused; `claudar-api` for sessions
- [x] Navigateur: pages per session in a frame; `claudar-open` for sessions
- [x] Secrets: `claudar-secret` and `claudar-askpass`, values never in the transcript
- [x] Autocompact: a handoff note, then `/compact`, for the sessions Claudar starts
- [x] Floating addon window: a real modal, dragged and resized
- [x] Addons switched on or off, and third-party ones installed with `claudar addon`
      (`docs/addons.md`) (#33)
- [x] Effects and hello moved to Claudar Official (noobkilar/claudar-addons)
- [x] API, Navigateur, Plan, Flows, Usage, Automations, Stats, Advice, Connectors, Rules,
      Skills, Storybook and Chatmode are installed from Claudar Official
- [ ] The Journal moved there behind that contract
- [ ] Session and plan workflow: skill `claudar-plan`, plan folder, for orchestrator sessions only (#1)

### Voice

- [x] Push-to-talk dictation; the voice conversation is the Chatmode addon
- [ ] Voice history and dictionary addon

### Distribution

- [x] Standalone repository: builds and tests with nothing beside it, page chrome in `web/chrome/`
- [x] Claudar's own rules made generic (`rules/claudar-*.md`); team-specific rules only through a
      profile
- [x] Claudar's rules and skills given only to the sessions it starts, on their command line (#27)
- [x] `practices/`: a catalog of generic rules, skills and hooks to pick from, never installed
- [x] `docs/ai-practices.md` and `docs/installer-practices.md`
- [x] Leak test over everything shipped as text
- [x] Optional tools documented (`docs/optional-tools.md`); rtk and Playwright CLI installed by
      `install.sh` (#39)

## Open

### To verify on a real session

- [ ] Question card: free-text answer keeps focus on a real blocked session
- [ ] Zone capture, for real
- [ ] The system screenshot shortcut reaches the page, or not
- [ ] Dictation with a voice clip, and the meeting recorder staying quiet
- [ ] Automations: one rule of each action, end to end
- [ ] Every command kind and message kind Claude Code emits is handled (inventory)
- [ ] Orchestrator format, tested by hand

### Features

- [x] GitHub and GitLab parity (#29)
  - [x] One forge module, self-hosted hosts, both forges labelled per repository
  - [x] The journal plugin reads GitHub
  - [x] Repository hooks and CI files shown in Effects, never run
- [ ] **Session settings tab** (not designed yet). « Réglages › Sessions » covers only the left menu.
      To decide first: what belongs to one session (model, effort, keep-alive interval,
      autocompact threshold, which addons show for it, its notifications) versus the global
      settings, and where the tab lives (in the session header, or as a section of Réglages).
      Write its spec before building.
- [ ] One global options menu for every addon
- [x] Background tasks per session (`run_in_background`, monitors), in the Tâches tab
- [ ] Live relaunch of a question
- [x] Tool calls put into sentences, and sub-agent texts translated, by a small model
- [ ] The extension with its own look
- [ ] A tracker draft's preview renders the tracker's markup (lists, bold)
- [ ] A chat draft titled with the channel's name, not its id, when the session never read it
- [x] Dictation through Claude Code's `/voice`, the microphone button hidden when it cannot work

### Before sharing outside the team

- [x] No team, person or workstation named anywhere in the repository, code and tests included;
      the leak test covers every tracked file
- [x] Team profiles and rules live on the workstation (`~/.config/claudar/profile.json`, a
      `profileRules` folder), never in the repository
- [x] Theme storage key and chrome identifiers are Claudar's own (`claudar-theme`, `mountChrome`)
- [ ] Choose a neutral palette, or document the current yellow accent as Claudar's
- [ ] A licence
- [ ] macOS: a launch agent (the Effects addon's drafts rule detects a running Claudar through systemd only)

### Later

- [ ] Flows propose corrections to a skill, not only show where it hurts
- [ ] Live end-to-end runs in a browser panel
- [ ] An orchestrator session that reads the others and proposes what to send back; sessions
      starting and talking to other sessions
- [ ] The full interface on a phone
- [ ] Cloud sessions as a second kind of host

## Working on it

This repository is where Claudar lives. Work from any clone:

```bash
git switch --no-track -c <type>/<issue>-<slug> origin/main   # bugfixes/, stories/, docs/...
npm test                 # the whole suite, Node 24
node web/build.mjs       # the page, into web/out/
bash install.sh          # install or update on this machine
```

- An issue for each piece of work, a branch named after it, a pull request that says `Closes #N`.
- A change that adds a feature ticks or adds its box here in the same pull request. A feature big
  enough to need decisions gets a short design first (in `docs/` or the issue), then its box.
- Open questions are issues too; the box here links the issue.
