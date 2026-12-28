# Writing a Claudar addon

**Experimental.** Contract version 1 will grow while the last optional modules of Claudar move onto it.

**Trust.** An addon runs with your rights: its server module reads your files and can type into your
sessions, its page module runs in Claudar's page. There is no sandbox. Read what you install.

## Folder

```
<id>/
  addon.json
  web.js        page module, ES module, required
  server.mjs    server module, optional
  web/          files the page module imports or loads
  rules/        rules for the sessions, optional
  skills/       skills for the sessions, optional
```

[`test/fixtures/hello/`](../test/fixtures/hello) is a complete example, the one to copy for your own addon.

```json
{
  "id": "hello",
  "apiVersion": 1,
  "name": "Hello",
  "version": "1.1.0",
  "description": "Counts the prompts of the selected session.",
  "scope": "session",
  "icon": "M4 12h16",
  "web": "web.js",
  "server": "server.mjs",
  "needs": [],
  "rules": ["rules/use-it.md"],
  "skills": ["skills/hello-count"]
}
```

`i18n` (optional) names a JSON file under `web/` that maps the addon's French texts to English (`{}` in a key matches anything, translated in turn); the page merges it into its dictionary when the addon loads, so an addon written in French reads in English too. `settings` (optional) are the values the person can change from the addon's card, saved under `addons.<id>` of the profile and read as `claudar.config`:

```json
"settings": [{ "key": "url", "label": "Storybook address", "type": "url", "default": "http://localhost:6006", "help": "Where it runs." }]
```

`type` is `text`, `url`, `number`, `boolean` or `choice` (with `options`); `key` is camelCase; `default` is what your code uses when the key is absent, and must be of the type. Saving runs `activate` again with the new `config`; `stop` is called first.

`needs` is shown on the card. `id` matches `^[a-z][a-z0-9-]{1,30}$`, is the folder's name and is not one of Claudar's own addons.
`scope` is `session` or `global`. `icon` is an SVG path on a 24 grid. A bad manifest, an unknown
`apiVersion` or a module that throws leaves the addon off, with the reason on its card.

## What an addon gives a session

Both optional, and both only for the sessions Claudar starts, while the addon is on. Nothing is
written under `~/.claude`.

- `rules`: files of the addon, handed to the session and its subagents like a `CLAUDE.md`.
- `skills`: folders of the addon holding a `SKILL.md`, loaded as `claudar:<folder>`. A folder is named
  `<id>` or `<id>-<something>`, and not `claudar…` or `playwright-cli`.
- `bin`: executable files of the addon, each a command (named by its file) on the PATH of the sessions
  Claudar starts, ahead of what is already there, while the addon is on. A name is lowercase letters,
  digits and dashes; one of Claudar's own commands or `playwright-cli` is refused, and when two
  addons give the same name the first keeps it. The install preview shows each file in full.
- A path with `..`, a symlink leaving the addon or one inside a skill folder leaves the addon off.

When it applies:

- A new session gets both. A running one reads the rules again at its next compaction or clear; a
  skill switched on appears in sessions started afterwards.
- Claude Code keeps 10,000 characters of a hook's context, shared by the rules of all addons. An
  addon whose rules do not fit gives neither its rules nor its skills, and its card says so.
- The install preview, in the page and in the terminal, shows both in full before asking.

## Page module

```js
export default function register(claudar) {
  return {
    render() { return claudar.el('div', {}, 'Hello'); },
    headControl() {},       // optional: a control beside the title
    menuItems() {},         // optional: [{ label, glyph, onclick }]
    topControl() {},        // optional: a node for the page header, beside the settings button; called once
    linkFor(url) { return null; }, // optional: another address for a link of the conversation, see below
    sessionLine() { return null; },         // optional: what to say in the session footer, see below
    coversNotice(text) { return false; },   // optional: a terminal notice you already say, see below
    live: true,             // optional: redrawn in place, scroll kept, when entries or the limits arrive
  };
}
```

| `claudar.` | |
|---|---|
| `el(tag, attrs, ...children)` | a DOM node; `onclick` and other `on*` attributes are listeners |
| `api.get(path)`, `api.post(path, body)` | your own server routes; resolves to `{ ok, status, data }` |
| `session()` | `{ id, cwd, status, title }` of the selected session, or `null` |
| `rerender()` | redraws the addons |
| `view()` | the session view the page has loaded, read only, or `null` (see below) |
| `limits()`, `controls()` | the usage limits Claudar reads (or `null`), and the selected session's model, effort and connectors (`null` until loaded, then the `controls` event fires) |
| `rule(path)` | reads a rule or `CLAUDE.md` the session loaded: `{ ok, data: { content } }` |
| `prompt(text)` | sends `text` to the selected session like the composer does; call it from a click only |
| `openSettings(section)` | opens Settings on that section |
| `on(event, fn)` | `view` (`{ viewId }`), `rows`, `session`, `entries` (`{ sessionId, entries }`), `controls` (`{ sessionId }`), `notice` (one of your notifications was clicked, see below), and what your server broadcasts |
| `toast(text)`, `openReader(title, node)` | a short message, a full-size window |
| `markdown(source)`, `formatTokens(n)`, `relativeTime(iso)`, `locale()` | formatting; `markdown` returns an escaped HTML string, for `innerHTML`; translate your own strings |
| `skeleton(...)`, `reader(options)`, `slackMrkdwn(text)`, `slackAppLink(target)` | Claudar's own loading placeholder, preview window and Slack rendering |
| `jsonTree(value, { key, depthOpen })` | a collapsible tree of a JSON value; `key` keeps its open branches through redraws |
| `setBadge(n)`, `isOn()` | a count on your tab; whether you are switched on |
| `autoTab.sync(isRunning)`, `autoTab.reopen()`, `autoTab.has()` | an « Auto » tab: `sync(true)` brings your tab forward over the layout without saving it, `sync(false)` gives it back, `reopen()` brings it back even if closed by hand, `has()` says whether it is forward |
| `show(sessionId?)` | selects that session when Claudar follows it, then brings your tab forward; nothing while you are off |
| `recall(key, fallback)`, `remember(key, value)` | per-browser UI state |
| `profile()`, `forge`, `explain(name, input, apply)` | the public profile, the forge helpers, a plain-words sentence for a tool call |
| `ui.button(label, { tone, size, href, ...attrs })` | Claudar's own button: `tone` `plain`, `primary` or `danger`, `size` `md` or `sm`; a link with `href`. Test `claudar.ui` to run on an older Claudar |
| `ui.iconButton(content, { label, tone, size, shape, ...attrs })`, `ui.closeButton(onClose)` | a button showing a glyph or an icon; `label` names it and is its tooltip |
| `ui.segmented({ label, value, options: [{ key, text, title }], onPick, isTabs })`, `ui.tab(content, { isActive })` | a choice among values (or between panels with `isTabs`), and one tab of a bar |
| `ui.switch({ label, isOn, onToggle })` | an on/off switch; `label` names it for assistive tech; `onToggle(button)` may be async |
| `ui.chip(content, { tone })` | a small label: `tone` `neutral`, `ok`, `warn`, `danger`, `info` or `accent` |
| `ui.pager(items, { key, size, render })` | the nodes of a long list: only about `size` items (50) around what is on screen, see below |
| `ui.card(children, { tone, tag })`, `ui.empty(content, { action })` | a card (`tone: 'alert'` when it waits on someone), and a "nothing here" line |
| `ui.windowHead(title, { onClose, icon, meta, actions })` | the title bar of a window of your own |

`linkFor(url)` is asked on a click or a middle click on an http(s) link of the conversation, while the
addon is on. Return the http(s) address to open in a new tab instead, or `null` for a link that is not
yours: name exactly what you take. The first addon that answers wins, and Shift+click always opens the
original. The link itself is not rewritten, so copying it gives the original address. It must answer at
once (a promise is ignored). An older Claudar never calls it.

`sessionLine()` puts a line in the footer of the selected session, about how current it is. Return `null`
for nothing, or:

```js
{
  chips: [{ text, tone, title }],  // tone as in ui.chip
  actions: [node],                 // your buttons, on the right
  below: node,                     // under the line, for a log
  holdsRelaunch: false,            // true hides « Relancer », while relaunching would be too early
}
```

While an addon that has it is on, Claudar no longer shows its own line about the layer; the version of
Claude Code, « Relancer » and the sessions left behind stay its own. It is drawn again on `rerender()`
and must answer at once. `coversNotice(text)` is asked for each notice a mod prints at the bottom of
the terminal: `true` hides it from the page, because your line already says it. An older Claudar calls neither.

`view()` is the object `GET /session` returned for the selected session, or the subagent's own while
one is the main view: `sessionId`, `entries`, `usage` (`contextTokens`, `byDay`, `biggest`, `ttl`,
`contextReport`, ...), `limitShare`, `rules` (every load of a rule file), `skills`, `subagents`. It
changes in place as entries arrive: read it inside `render`, never keep it. Do not write to it.

`viewId()` is the selected session, or `<session>:<agent>` while a subagent is the main view (then
announced by the `view` event); `uiLocale()` is the locale for dates. A section your
`render` returns with `data-addon="<id>"` is used as is, not wrapped.

`render` runs often: keep what you fetched, and do not call `rerender()` from inside it.

### Lists that grow

A list that grows with the session or with a file is drawn through `claudar.ui.pager`, so that the
page stays small however long the session is:

```js
const list = claudar.el('ul', {}, ...claudar.ui.pager(items, {
  key: `hello:${session.id}`,
  render: (item) => claudar.el('li', {}, item),
}));
```

- Order the items with the ones to see first at the front.
- Up to `size` items, the nodes are those of `render`, nothing more. Past it, only the items around
  the visible part are in the page: the others are height (`.ui-window` spacers) and are drawn when
  they are scrolled to. `render` is then called again later, so it must not depend on being called
  once, and it returns one element.
- An item that leaves the page keeps its node when it holds an open `<details>` or a field.
- `key` names the list: its window and measured heights are kept through your redraws, and forgotten
  when the view changes. An item with an `id` (or `uuid`) keeps its place when others are added.
- `ui.pager.reveal(key, items, isWanted)` draws a given item at the next redraw, wherever it is:
  then scroll to it.
- `more`, from the earlier button, is ignored.
- Counts and badges are computed on the whole list, never on what is drawn.

On an older Claudar, test `claudar.ui?.pager` and draw the first 50.

## Server module

```js
export function activate(claudar) {
  return {
    routes: { 'GET /count': async ({ url, body }) => ({ json: { count: 0 } }) },
    stop() {},
  };
}
```

Routes are served under `/x/<id>/` behind the same secret, Host and Origin checks as Claudar's own.
A route answers `{ status, json }`, `{ text, type }` or nothing (204).

| `claudar.` | |
|---|---|
| `rows()`, `session(id)` | the sessions Claudar follows; a row has its `cwd` and `startedAt` (ISO, `null` when not known) |
| `transcriptLines(id)` | the session's transcript, parsed |
| `prompt(pane, text)` | `send` to the session of that pane; throws `not_live` when there is none |
| `config` | your section of the profile: `addons.<id>` |
| `dataDir` | your own folder under Claudar's state folder |
| `broadcast(event, data)` | reaches your page module's `on(event, fn)` |
| `send(id, text)` | types into the session: `{ held: null }` once typed, `{ held }` while it works, compacts or holds earlier messages, `{ held, reason: 'terminal_draft' }` while text waits in its terminal, `{ held, reason: 'cold_cache' }` while it compacts first, or `{ error: 'not_live' }` |
| `worktrees({ force })` | the worktrees and slots Claudar follows |
| `createRun({ command, cwd, onChange })` | one command, an array and no shell, run once at a time from a click: `{ start(), state(), log(after) }`. A `sudo` in it asks for its password in the page. Test `claudar.createRun` to run on an older Claudar |
| `ccusage` | `{ state(), refresh({ force }) }`: the figures Claudar reads of ccusage, and a recomputation of them |
| `draftsDir`, `journalDir` | the drafts folder, Claudar's journal folder |
| `savedState(key)` | data an addon saved while its code was still Claudar's own; `undefined` for any other |
| `core` | Claudar's own helpers; unstable, meant for the addons of Claudar Official |
| `start({ repo, cwd, prompt, label })` | starts a Claude session: in `cwd`, else in the repo's folder, else in the root space; resolves to `{ pane, ... }` |
| `notify({ title, text, sessionId, data, tag })` | a notification, see below |
| `lastReply(id)`, `isClosing(id)` | the text of the session's last reply; whether its close check is running |
| `repos()` | the names of the repositories in the projects folder |
| `claudarDir` | the folder Claudar runs from, to load its modules by path in a worker |

### Notifications

`notify` shows a card in the page and, when the developer looks elsewhere, a desktop notification (the
browser's own, so the same on Linux, Windows and macOS). It needs a Claudar page open somewhere.

```js
claudar.notify({ title: 'Build failed', text: 'main, 2 jobs', data: { buildId: 42 }, tag: 'main' });
```

- A click on either brings your tab forward, on the session `sessionId` when you give one. Your page module
  then receives the `notice` event with `{ sessionId, data }`, to open what the notification is about:
  `claudar.on('notice', ({ data }) => openBuild(data.buildId))`.
- `tag` (optional): a new notification replaces the one on screen with the same tag.
- `title` and `text` are plain text, cut at 120 and 300 characters, and translated by your `i18n` file.
- Call it for news, not for a state: once per event, and nothing for what was already there when
  `activate` ran.
- The developer switches off the desktop, the page or your addon alone in « Réglages › Notifications »
  (Settings › Notifications). An older Claudar shows `title` and `text` for four seconds, with no click.

### Hooks

`activate` may also return `hooks`: functions Claudar calls on its own lifecycle events while the
addon is on (a hook that throws is logged and skipped).

| `hooks.` | called |
|---|---|
| `rows(rows)` | every time the sessions list changes |
| `ownTurn(sessionId)` | Claudar itself starts a turn (keep warm, autocompact): not one to act on |
| `closeCheck(row)` | before the close check is sent: returns the messages to list in it (strings) |
| `closed(row)` | the tab closed after a close check |
| `closeCancelled(sessionId)` | the close check was cancelled or the tab closed without one |
| `outdatedSessions(rows)` | asked which sessions opened before something they load has changed: `{ [sessionId]: 'what changed' }`, or nothing when you cannot tell. An answer, even empty, replaces what Claudar reads in the terminal |
| `cleared({ from, to })` | `/clear` moved a session from the ids in `from` to `to` |

`activate` runs when the addon is switched on and `stop` when it is switched off, any number of
times without a restart: `stop` must end every timer and watcher.

Only the manifest's `web` file and the files under `web/` are served without the secret: put no
secret in them.

## Marketplace

« Réglages › Addons » (Settings › Addons in English) lists the addons of every catalog and installs, updates and removes them.

**Claudar Official** is the catalog built into Claudar: the [`noobkilar/claudar-addons`](https://github.com/noobkilar/claudar-addons)
repository, the only one Claudar names that way (a catalog whose manifest claims the name is listed
under its address). It cannot be removed. No addon ships inside Claudar: each is installed from
there, one click and a confirmation each. A developer who had an addon on before it moved sees a notice on its card.

Any other catalog is a git repository with a `marketplace.json` at its root:

```json
{
  "name": "My addons",
  "addons": [
    { "id": "hello", "name": "Hello", "description": "Counts the prompts.", "path": "hello" },
    { "id": "weather", "name": "Weather", "source": "https://github.com/x/weather" }
  ]
}
```

Each entry has `path` (a folder of the catalog repository) or `source` (another git repository).
Other catalogs are added by address in the same section. From the page only `https` and
`ssh` addresses are accepted, and an addon holding a symlink is refused. Installing shows the
source, the commit and the manifest, then asks.

## Install and remove

```
claudar addon list
claudar addon add <git url | folder>
claudar addon remove <id>
claudar addon update <id>
claudar addon on|off <id>
```

Addons are installed under `~/.local/share/claudar/addons/` (`CLAUDAR_ADDONS_DIR`). `add` and
`update` show the manifest and the source and ask, in a terminal. That question keeps a session from
installing one by accident; it is not a security boundary. Installing, updating and removing restart
Claudar.
