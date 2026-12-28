import { createAddonSync } from './addonsync.mjs';
import { createHerdrKeeper } from './herdrkeeper.mjs';
import { createImageStore, createFileStore } from './images.mjs';
import { createOutbox } from './outbox.mjs';
import { orderRows } from './sessions.mjs';
import { entriesOf, setImageSink, toolInputOf } from './conversation.mjs';
import { isPingLine } from './pings.mjs';
import { createLineCache } from './linecache.mjs';
import { skillUsesOf } from './skills.mjs';
import { weightedTokens } from './usage.mjs';
import { readFileSync, existsSync, mkdirSync, readdirSync, statSync, appendFileSync, watch, realpathSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { Worker } from 'node:worker_threads';
import { createHerdrClient } from './herdr.mjs';
import { withPaneSessions } from './panesessions.mjs';
import { guardPrompts } from './writer.mjs';
import { createAddonPrompt, createAddonSend } from './addonsend.mjs';
import { createHub } from './hub.mjs';
import { createJournal } from './journalproxy.mjs';
import { appearanceRoute, writeAppearance } from './appearance.mjs';
import { createServer, BadRequest } from './http.mjs';
import { createLoopWatch } from './looplag.mjs';
import { renderStatusLine } from './statusline.mjs';
import { loadState, saveState, defaultStateDir } from './state.mjs';
import { createCatalog } from './addons.mjs';
import { ADDON_ID, addonsDir, callHooks, layerAddons, loadInstalled, loadOne, replaceAddon, startAddon, stopAddon } from './installed.mjs';
import { createMarketplaces } from './marketplaces.mjs';
import { marketplaceRoutes } from './marketplaceroutes.mjs';
import { createForgeState } from './forgestate.mjs';
import { isTestCommand } from './testruns.mjs';
import { createBlockedWatcher, answerRoute } from './blocked.mjs';
import { createKeepAlive } from './keepalive.mjs';
import { createTickets } from './tickets/index.mjs';
import { createJiraSource } from './tickets/jira.mjs';
import { createGithubSource } from './tickets/github.mjs';
import { createGitlabSource } from './tickets/gitlab.mjs';
import { forgeRepos } from './tickets/repos.mjs';
import { runCli } from './tickets/cli.mjs';
import { recentSessions, transcriptFacts, groupBySubject } from './recent.mjs';
import { createLauncher } from './launcher.mjs';
import { createFolderTrust } from './foldertrust.mjs';
import { defaultPlaywrightDir, writeClaudarLayer } from './claudar-layer.mjs';
import { transcriptPath, projectsRoot } from './transcripts.mjs';
import { commandsOf } from './commands.mjs';
import { createForges, forgeCommandOf } from '../web/forge.js';
import { liveRefOf } from './forgerefs.mjs';
import { createAutoCompact, projectNoteDir } from './autocompact.mjs';
import { cancelClosesOfCleared, moveSessionSettings } from './cleared.mjs';
import { createExplainer, runnerFromEnv } from './explain.mjs';
import { createTranslator } from './translate.mjs';
import { createOrchestrator } from './orchestrator.mjs';
import { missionArgs } from './missions.mjs';
import { runtimeDir } from './master.mjs';
import { createStatusFiles } from './childstatus.mjs';
import { sessionNames, sessionStarts } from './sessionnames.mjs';
import { mergeReasons } from './outdated.mjs';
import { createSelfCloser, hasUncommittedChanges, isAloneInTab } from './selfclose.mjs';
import { createQuestionAnswerer } from './orchestratoranswer.mjs';
import { createNotices, createSessionNotices, noticeRoutes, sessionNoticeText } from './notices.mjs';
import { createStatusbarSettings } from './statusbar-settings.mjs';
import { createControls } from './controls.mjs';
import { createCcusage } from './ccusage.mjs';
import { createWorktrees } from './worktrees.mjs';
import { createVoiceSession } from './voicesession.mjs';
import { statusDir } from './limits.mjs';
import { Tail, subagentsOf } from './transcripts.mjs';
import { touchedFiles, sessionChanges, changeLinesOf } from './changes.mjs';
import { createRelauncher } from './relaunch.mjs';
import { createCloseWatch } from './closewatch.mjs';
import { createTests } from './tests.mjs';
import { createSecrets } from './secrets.mjs';
import { spawn } from 'node:child_process';
import { createRun } from './run.mjs';

import { readStatus } from './limits.mjs';
import { sessionViewRoutes } from './sessionviewroutes.mjs';
import { startRoutes } from './startroutes.mjs';
import { orchestratorRoutes } from './orchestratorroutes.mjs';
import { heldRoutes } from './heldroutes.mjs';
import { createFlowWork } from './flowwork.mjs';
import { flowRoutes } from './flowroutes.mjs';
import { loadFlow } from './flowload.mjs';
import { readHead, readRemote, readTip } from './flowgit.mjs';
import { createMerger } from './flowmerge.mjs';
import { createBacklog } from './backlog.mjs';
import { backlogRoutes } from './backlogroutes.mjs';
import { boardRoutes } from './boardroutes.mjs';
import { spaceRoutes } from './spaceroutes.mjs';
import { createKeptSpaces } from './keptspaces.mjs';
import { voiceRoutes } from './voiceroutes.mjs';
import { runnerRoutes } from './runnerroutes.mjs';
import { addonSettingsRoutes } from './addonsettings.mjs';
import { updateRoutes } from './updateroutes.mjs';
import { createSelfUpdate } from './selfupdate.mjs';
import { profile, apiOf, expandHome, profilePath, forgetProfile, ticketSource, ticketSourcesOf } from './profile.mjs';
import { profileRoutes, isMainService, restartService } from './profile-edit.mjs';
import { createUiCarry } from './uicarry.mjs';
import { framingOf, isLocalPage } from './framing.mjs';
import { createBoards } from './boards.mjs';
import { folderNamed, repoNameOf } from './repodirs.mjs';
import { createAccess } from './access.mjs';
import { chatmodeStateDir } from './chatmodestate.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const PORT = Number(process.env.CLAUDAR_PORT || 3020);
export const EXTENSION_ID = process.env.CLAUDAR_EXTENSION_ID || 'pojlcfhojamfdgllipkhghonjeiaaahn';
const projectsHome = process.env.CLAUDAR_PROJECTS_HOME || profile().workspace;
const KEEPALIVE_TICK_MS = 10_000;

const pagePath = join(here, '..', 'web', 'out', 'index.html');
const pageHtml = () => (existsSync(pagePath) ? readFileSync(pagePath, 'utf8') : '<!doctype html><title>Claudar</title><p>Page not built: run <code>node web/build.mjs</code>.</p>');

function repoDirectories() {
  try {
    return readdirSync(projectsHome)
      .filter((name) => !name.startsWith('.') && statSync(join(projectsHome, name)).isDirectory() && existsSync(join(projectsHome, name, '.git')))
      .sort();
  } catch {
    return [];
  }
}

// The repo a session started from a ticket, a backlog entry or the orchestrator opens in; none means
// the workspace itself.
const ORCHESTRATOR_REPO = profile().startRepo;
function directoryForRepo(repo) {
  const named = (name) => folderNamed(projectsHome, name, profile().worktreesDir ?? undefined);
  return named(repo) ?? named(ORCHESTRATOR_REPO) ?? projectsHome;
}

const ticketRepos = () => forgeRepos({
  names: repoDirectories(),
  dirOf: (name) => join(projectsHome, name),
  forges: createForges({ gitlab: profile().gitlab, github: profile().github }),
  remoteOf: async (dir) => (await runCli('git', ['-C', dir, 'remote', 'get-url', 'origin'])).trim(),
});
const TICKET_SOURCE_FACTORIES = {
  github: () => createGithubSource({ repos: ticketRepos }),
  gitlab: () => createGitlabSource({ repos: ticketRepos }),
  jira: () => createJiraSource({ envFile: process.env.CLAUDAR_JIRA_ENV_FILE || profile().jira?.tokenFile || null, site: process.env.CLAUDAR_JIRA_SITE || profile().jira?.site || null }),
};
const tickets = createTickets({ sources: ticketSourcesOf().map((id) => TICKET_SOURCE_FACTORIES[id]()) });

const numberOr = (value, fallback) => (Number.isFinite(Number(value)) && value !== null && value !== '' ? Number(value) : fallback);

export function assemble({ stateDir = defaultStateDir() } = {}) {
  const state = loadState(stateDir);
  const images = createImageStore(join(stateDir, 'images'));
  setImageSink((buffer, type) => images.save(buffer, type).name);
  const files = createFileStore(join(stateDir, 'files'));
  const persist = (s) => saveState(stateDir, s);
  persist(state);
  const addonJobs = new Map();
  let installedAddons = [];
  let layer = { leftOut: [] };
  let layerAddonIds = [];
  const writeLayer = () => {
    const addons = layerAddons({ installed: installedAddons, isOn: (id) => catalog.isOn(id) });
    layerAddonIds = addons.map((a) => a.id);
    layer = writeClaudarLayer({ dir: join(stateDir, 'layer'), playwrightDir: defaultPlaywrightDir(), addons });
    return layer;
  };
  const catalog = createCatalog({
    state,
    save: persist,
    installed: () => installedAddons,
    exists: (id) => ADDON_ID.test(id) && existsSync(join(addonsDir(), id, 'addon.json')),
    leftOut: () => layer.leftOut,
    onChange: (id, isOn) => {
      const entry = installedAddons.find((a) => a.id === id);
      if (entry && !isOn) stopAddon(entry);
      if (entry && isOn) startAddon(entry).then(() => { writeLayer(); server?.broadcast('addons', catalog.list()); });
      writeLayer();
      for (const job of addonJobs.values()) job();
      server?.broadcast('addons', catalog.list());
    },
  });
  const statusbar = createStatusbarSettings({ stateDir });
  const voiceDir = join(projectsHome, '.claudar', 'voice');
  const dictation = createVoiceSession({ dir: voiceDir, socket: join(stateDir, 'voice', 'tmux.sock') });
  const ccusage = createCcusage();
  const isUsageRead = () => catalog.isOn('usage') || catalog.isOn('effects') || statusbar.usesUsage();
  ccusage.start(isUsageRead);
  addonJobs.set('ccusage', () => { if (isUsageRead()) ccusage.refresh().catch(() => {}); });
  const worktrees = createWorktrees({ usage: () => ccusage.state() });
  const herdr = guardPrompts(withPaneSessions(createHerdrClient(), { dir: join(homedir(), '.claude', 'sessions') }));
  // A skill's name decides that a slash command starts a turn: read from the session's own transcript.
  const skillsOf = (sessionId) => { try { return commandsOf(transcriptPath(sessionId)).filter((c) => c.kind === 'skill').map((c) => c.name); } catch { return []; } };
  const outbox = createOutbox({ state, save: () => persist(state), herdr, isBusy: (id) => autocompactRef?.isBusy(id) ?? false, skillsOf });
  let autocompactRef = null;
  let familyOf = () => [];
  const herdrKeeper = createHerdrKeeper();
  const addonSync = createAddonSync({ state, save: () => persist(state), activeIds: () => layerAddonIds });
  const keptSpaces = createKeptSpaces({ state, persist: () => persist(state), herdr, rootLabel: () => profile().rootSpace || 'root', rootDir: () => projectsHome });
  const hub = createHub({ herdr, onNewSession: (id) => addonSync.see(id), inactiveAddonsOf: (id) => addonSync.inactiveOf(id), onHerdrDown: () => herdrKeeper.ensure(), readingDir: () => join(chatmodeStateDir(), 'reading'), keepAlive: state.keepAlive, familyOf: (id) => familyOf(id) });
  const keepAlive = createKeepAlive({ herdr });
  const folderTrust = createFolderTrust({ socket: join(stateDir, 'trust', 'tmux.sock') });
  const launcher = createLauncher({ herdr, exists: existsSync, layer: writeLayer(), folderSettled: folderTrust.settled, heldPrompts: (state.heldPrompts ??= {}), save: () => persist(state) });
  launcher.resumeHeldPrompts();
  let server;
  const broadcast = (event, data) => server?.broadcast(event, data);
  const explainer = createExplainer({ runner: runnerFromEnv(), file: join(stateDir, 'explanations.json') });
  const translator = createTranslator({ runner: runnerFromEnv(), file: join(stateDir, 'translations.json') });
  const perfReports = [];
  explainer.events.on('explained', (texts) => broadcast('explained', { texts }));
  explainer.events.on('unavailable', (keys) => broadcast('explained', { failed: keys }));
  const secrets = createSecrets({ home: homedir(), broadcast });
  const uiCarry = createUiCarry({ stateDir });
  const boards = createBoards({ stateDir });
  const askpass = join(homedir(), '.local', 'bin', 'claudar-askpass');
  const selfUpdate = createSelfUpdate({ dir: join(here, '..'), stateDir });
  const watcher = createBlockedWatcher({ hub, herdr, broadcast });

  const allRows = () => {
    const r = hub.rows();
    return [...r.attended, ...r.unattended];
  };

  const recent = () => {
    const live = new Map(allRows().map((r) => [r.sessionId, r.pane]));
    const rows = recentSessions({ projectsDir: projectsRoot(), titleOf: (id) => transcriptFacts(transcriptPath(id)) }).map((r) => ({ ...r, isLive: live.has(r.sessionId), pane: live.get(r.sessionId) ?? null }));
    return groupBySubject(rows);
  };

  const lastReplyOf = (sessionId) => hub.session(sessionId)?.entries.findLast((e) => e.kind === 'reply')?.text ?? '';
  const hooks = (name, ...args) => callHooks(installedAddons, name, ...args);
  async function closeTabOf(sessionId, { isPaneOnly = false } = {}) {
    const row = allRows().find((r) => r.sessionId === sessionId && r.pane);
    if (!row) return 'not_live';
    const tab = (await herdr.snapshot()).panes.find((p) => p.pane_id === row.pane)?.tab_id;
    if (!tab) return 'no_tab';
    await (isPaneOnly ? herdr.closePane(row.pane) : herdr.closeTab(tab));
    return null;
  }
  const tests = createTests();
  const closeWatch = createCloseWatch({ hub, store: (state.closeArmed ??= {}), save: () => persist(state), close: async (id) => {
    const row = allRows().find((r) => r.sessionId === id && r.pane);
    const code = await closeTabOf(id);
    broadcast('closed', { sessionId: id });
    if (!code) await hooks('closed', row);
  } });
  const closeSubSession = async (sessionId) => {
    await hooks('closeCancelled', sessionId);
    const code = await closeTabOf(sessionId);
    if (!code) broadcast('closed', { sessionId });
    return code;
  };
  const isAlone = (pane) => isAloneInTab(herdr, pane);
  const readScreen = (pane) => herdr.read(pane, { source: 'visible', format: 'ansi' });
  const backlog = createBacklog({ dir: stateDir });
  const orchestrator = createOrchestrator({
    backlog,
    onBacklogChange: () => broadcast('backlog', backlog.list()),
    rows: allRows,
    entriesOf: (id) => hub.session(id)?.entries ?? [],
    launchesOf: hub.launchesOf,
    bornAt: hub.bornAt,
    changesOf: async (id) => {
      const session = hub.session(id);
      if (!session?.path) return { repos: [] };
      const lines = [session.path, ...subagentsOf(session.path).map((a) => a.path)].flatMap((p) => changeLinesOf(p));
      const repos = await sessionChanges(touchedFiles(lines.sort((a, b) => String(a.timestamp ?? '').localeCompare(String(b.timestamp ?? '')))));
      return { repos: repos.map((r) => ({ repo: basename(r.root), commits: r.commits, files: (r.files ?? []).map((f) => ({ path: f.path, added: f.added, removed: f.removed })) })) };
    },
    startSession: async (repo, prompt, title, { cwd = directoryForRepo(repo), args, ...mission }) => launcher.start({ cwd, prompt, label: title || repo, isRemote: false, args: args ?? missionArgs({ ...mission, dir: runtimeDir() }) }),
    closeSession: closeSubSession,
    isDirty: hasUncommittedChanges,
    isAlone,
    hasAgent: async (pane) => (await herdr.snapshot()).agents.some((a) => a.pane_id === pane && a.agent === 'claude'),
    read: readScreen,
    folderOf: (repo, base) => folderNamed(projectsHome, repo, profile().worktreesDir ?? undefined, base),
    isBusy: (id) => autocompactRef?.isBusy(id) ?? false,
    namesOf: () => sessionNames(join(homedir(), '.claude', 'sessions')),
    deliver: async (o, text) => {
      const live = orchestrator.deliveryTarget(o, allRows());
      if (!live) return false;
      await herdr.prompt(live.pane, text);
    },
    answerQuestion: createQuestionAnswerer({ herdr }),
    statusFiles: createStatusFiles(),
    loadFlow: (args) => loadFlow({ ...args, configDir: dirname(profilePath()), profile: profile() }),
    state, save: () => persist(state),
  });
  familyOf = orchestrator.familyOf;
  const flows = createFlowWork({
    orchestrator, readHead, readTip, readRemote, state, stateDir, projectsHome,
    missionOptions: { dir: runtimeDir },
    merger: createMerger(),
    forgesOf: () => createForges({ gitlab: profile().gitlab, github: profile().github }),
    load: (args) => loadFlow({ ...args, configDir: dirname(profilePath()), profile: profile() }),
    save: () => persist(state),
  });
  orchestrator.setFlow(flows);
  const selfCloser = createSelfCloser({
    rowOf: (id) => allRows().find((r) => r.sessionId === id && r.pane),
    entriesOf: (id) => hub.session(id)?.entries,
    isOwned: orchestrator.isOwned,
    isAlone,
    read: readScreen,
    hasHeldMessage: (id) => Boolean(outbox.list()[id]?.length),
    isDirty: hasUncommittedChanges,
    close: closeSubSession,
    onSettled: orchestrator.reportSettled,
    store: (state.selfClose ??= {}), save: () => persist(state),
  });
  orchestrator.onChange(() => broadcast('proposals', orchestrator.proposals().filter((p) => p.status === 'open' || Date.now() - Date.parse(p.resolvedAt ?? 0) < 3_600_000)));
  hub.on('rows', () => {
    const rows = allRows();
    orchestrator.observe(rows.map((r) => autocompactRef?.present(r) ?? r));
    // A turn shorter than the interval below must still count as working again.
    selfCloser.tick().catch(() => {});
  });
  setInterval(() => {
    selfCloser.tick().catch(() => {});
    orchestrator.tick().catch(() => {});
  }, 5_000).unref();
  const noticeTextOf = (sessionId, status) => {
    const row = allRows().find((r) => r.sessionId === sessionId);
    return sessionNoticeText({ status, entries: hub.session(sessionId)?.entries, menu: row?.pane ? watcher.menuOf(row.pane) : null, hasPendingQuestion: row?.hasPendingQuestion });
  };
  const notices = createNotices({ state, save: () => persist(state), broadcast, textOf: noticeTextOf });
  const sessionNotices = createSessionNotices({ announce: notices.ofSession, isChild: orchestrator.isChild });
  const controls = createControls({
    herdr,
    transcriptPath,
    statusInputOf: (id) => { try { return JSON.parse(readFileSync(join(statusDir(), `${id}.input.json`), 'utf8')); } catch { return null; } },
  });
  state.autocompact ??= {};
  let statusCache = { at: 0 };
  const recentStatus = () => {
    if (Date.now() - statusCache.at > 10_000) statusCache = { at: Date.now(), ...readStatus() };
    return statusCache;
  };
  const autocompact = createAutoCompact({
    herdr,
    contextOf: (id) => recentStatus().contextBySession[id] ?? null,
    isMarked: (id) => recentStatus().markedSessions.has(id),
    hasReading: (id) => id in recentStatus().cacheBySession,
    readingPaneOf: (id) => recentStatus().paneBySession[id] ?? null,
    reopen: (row) => routes['POST /resume']({ body: { sessionId: row.sessionId, replaceLive: true } }),
    settings: state.autocompact, store: (state.autocompactPhases ??= {}), save: () => persist(state), exists: existsSync, writtenAt: (path) => { try { return statSync(path).mtimeMs; } catch { return 0; } }, dirOf: (row) => projectNoteDir(row.cwd),
    onOwnTurn: (id) => { sessionNotices.ownTurn(id); hooks('ownTurn', id); },
    hasQueued: (id) => Boolean(outbox.list()[id]?.length),
    baseOf: (id) => hub.baseOf(id),
    languageOf: () => (state.appearance?.language === 'en' ? 'en' : 'fr'),
  });
  autocompactRef = autocompact;
  // Subscribed before the hub's first poll: a /clear made while Claudar was stopped is moved too.
  hub.on('cleared', ({ from, to }) => {
    hooks('cleared', { from, to });
    const hasMovedChild = orchestrator.moveSession(from, to);
    cancelClosesOfCleared({ from, to, closeWatch, selfCloser, onCancelled: (id) => hooks('closeCancelled', id) }).catch(() => {});
    if (!moveSessionSettings(state, from, to) && !hasMovedChild) return;
    persist(state);
    broadcast('outbox', outbox.list());
    broadcast('unseen', outbox.unseen());
    outbox.settle(to, hub.session(to)?.entries ?? []);
  });
  hub.on('entries', ({ sessionId, entries }) => outbox.settle(sessionId, entries));
  const relauncher = createRelauncher({
    rowOf: (id) => allRows().find((r) => r.sessionId === id) ?? null,
    read: (pane) => herdr.read(pane, { source: 'visible', format: 'ansi' }),
    isHeld: (id) => Boolean(outbox.list()[id]?.length) || autocompact.isBusy(id) || closeWatch.isClosing(id) || orchestrator.hasWorkingChild(id) || selfCloser.isArmed(id),
    reopen: async (row) => (await routes['POST /resume']({ body: { sessionId: row.sessionId, replaceLive: true, isRelaunch: true } })).json,
    onRelaunched: (relaunched) => broadcast('relaunched', relaunched),
    onFailed: ({ sessionId, row, err }) => {
      console.warn(`claudar: relaunch of ${sessionId} failed: ${err.message}`);
      notices.ofClaudar({ title: 'Relance échouée', text: row.title ?? sessionId, sessionId });
    },
    store: (state.relaunchArmed ??= {}), save: () => persist(state),
  });
  setInterval(() => relauncher.tick(), 1_000).unref();
  hub.isBusy = (id) => autocompact.isBusy(id);
  hub.compactIfCold = (row) => autocompact.compactIfCold(row);
  hub.present = (value) => {
    const all = [...value.attended, ...value.unattended].map((r) => autocompact.present(r));
    return { ...value, ...orderRows(all), spaces: keptSpaces.merge(value.spaces) };
  };
  // As the page shows them: a session Claudar is compacting keeps the status it had.
  const observeSessions = () => sessionNotices.observe(allRows().map((r) => autocompact.present(r)));
  hub.on('rows', observeSessions);
  setInterval(observeSessions, 1_000).unref();
  setInterval(() => autocompact.tick(allRows()).catch(() => {}), 15_000).unref();
  // Said once per cause: the poll runs every second.
  const pollErrors = new Set();
  hub.on('error-note', (err) => {
    const message = String(err?.message ?? err);
    if (pollErrors.has(message)) return;
    pollErrors.add(message);
    console.warn(`claudar: poll failed: ${message}`);
  });
  hub.on('rows', () => { hooks('rows', allRows()); });
  hub.on('rows', () => outbox.flush(allRows()).catch(() => {}));

  const routes = {
    ...profileRoutes({ path: profilePath(), loaded: profile() }),
    ...marketplaceRoutes({
      markets: createMarketplaces({ stateDir, addonsDir: addonsDir(), state, save: persist }),
      addonsDir: addonsDir(),
      isService: isMainService,
      restart: restartService,
      enable: (id) => { state.addonSwitches[id] = true; persist(state); },
      reload: async (id) => {
        await replaceAddon({
          id,
          get: () => installedAddons,
          set: (list) => { installedAddons = list; },
          load: () => (existsSync(join(addonsDir(), id)) ? loadOne({ id, isOn: () => state.addonSwitches[id] !== false, contextFor }) : null),
        });
        writeLayer();
        server?.broadcast('addons', catalog.list());
      },
    }),
    ...addonSettingsRoutes({
      installed: () => installedAddons,
      profileFile: profilePath(),
      savedOf: (id) => profile().addons?.[id] ?? {},
      forgetProfile,
      reload: async (id) => {
        await replaceAddon({ id, get: () => installedAddons, set: (list) => { installedAddons = list; }, load: () => loadOne({ id, isOn: () => state.addonSwitches[id] !== false, contextFor }) });
        server?.broadcast('addons', catalog.list());
      },
    }),
    // Plain sentences for tool calls the page cannot word itself: the known ones at once, the rest by event.
    // A subagent's brief or answer in the other language than the interface's; null keeps the original.
    'POST /translate': async ({ body }) => {
      const lang = body?.lang === 'en' ? 'en' : 'fr';
      if (Array.isArray(body?.texts)) return { json: { texts: await translator.translateAll(body.texts, lang) } };
      return { json: { text: await translator.translate(String(body?.text ?? ''), lang) } };
    },
    'POST /explain': async ({ body }) => {
      const items = (Array.isArray(body?.items) ? body.items : []).slice(0, 200).filter((it) => typeof it?.name === 'string');
      return { json: explainer.request(items.map((it) => ({ name: it.name, input: it.input ?? {} })), body?.lang === 'en' ? 'en' : 'fr') };
    },
    'POST /answer': answerRoute({ herdr, watcher }),
    'GET /blocked': async ({ url }) => ({ json: { menu: await watcher.currentMenuOf(url.searchParams.get('pane') ?? '') } }),
    'POST /keepalive': async ({ body }) => {
      const sessionId = String(body.sessionId ?? '');
      if (!hub.session(sessionId)) throw new BadRequest('unknown session');
      if (body.on) state.keepAlive[sessionId] = true;
      else delete state.keepAlive[sessionId];
      persist(state);
      hub.setKeepAlive(sessionId, Boolean(body.on));
      return { status: 204 };
    },
    'GET /controls': async ({ url }) => ({ json: controls.state(String(url.searchParams.get('sessionId') ?? '')) }),
    'POST /controls': async ({ body }) => {
      const row = allRows().find((r) => r.sessionId === body.sessionId);
      if (!row?.pane) return { status: 409, json: { code: 'not_live' } };
      if (body.permission) {
        if (row.status === 'blocked') return { status: 409, json: { code: 'blocked' } };
        await controls.setPermission(row, String(body.permission));
      } else {
        if (!['idle', 'done'].includes(row.status) || autocompact.isBusy(row.sessionId)) return { status: 409, json: { code: 'not_at_rest' } };
        if (body.effort) await controls.setEffort(row, String(body.effort));
        else if (body.model) await controls.setModel(row, String(body.model));
        else return { status: 400, json: { code: 'nothing' } };
      }
      return { json: controls.state(row.sessionId) };
    },
    'GET /statusbar': async () => ({ json: statusbar.state() }),
    'POST /statusbar': async ({ body }) => {
      const target = body.target === 'page' ? 'page' : 'terminal';
      return { json: body.preset ? statusbar.preset(String(body.preset), target) : statusbar.save(body.config, target) };
    },
    'POST /statusbar/reset-page': async () => ({ json: statusbar.resetPage() }),
    // A rule's text, for the Rules addon: Markdown files under ~/.claude or the projects only.
    'GET /rule': async ({ url }) => {
      let path;
      try { path = realpathSync(String(url.searchParams.get('path') ?? '')); } catch { return { status: 404, json: { code: 'not_found' } }; }
      const roots = [realpathSync(join(homedir(), '.claude')), realpathSync(projectsHome)];
      if (!path.endsWith('.md') || !roots.some((r) => path.startsWith(`${r}/`))) return { status: 403, json: { code: 'outside' } };
      return { json: { path, content: readFileSync(path, 'utf8').slice(0, 200_000) } };
    },
    // The page's bar: Claudar's own when the developer set one, the terminal's line otherwise.
    'GET /statusline': async ({ url }) => {
      const sessionId = url.searchParams.get('sessionId') ?? '';
      const own = statusbar.pageLine(sessionId);
      return { json: own != null ? { line: own, isPageCustom: true } : { line: await renderStatusLine(sessionId), isPageCustom: false } };
    },
    'POST /statusbar/preview': async ({ body }) => ({ json: statusbar.preview({ sessionId: body.sessionId, config: body.config }) }),
    'POST /statusbar/use': async ({ body }) => { const next = statusbar.use(body.isOn === true); addonJobs.get('ccusage')(); return { json: next }; },
    'GET /autocompact': async () => ({ json: autocompact.state(allRows()) }),
    'POST /autocompact': async ({ body }) => ({ json: autocompact.configure({ isOn: body.isOn, thresholdTokens: Number(body.thresholdTokens), idleMs: Number(body.idleMs), sessions: body.sessions }) }),
    'POST /autocompact/now': async ({ body }) => { await autocompact.now(String(body.sessionId ?? ''), allRows()); return { status: 204 }; },
    'GET /commands': async ({ url }) => {
      const sessionId = String(url.searchParams.get('sessionId') ?? '');
      if (!/^[0-9a-f-]{36}$/.test(sessionId)) throw new BadRequest('sessionId');
      return { json: { commands: commandsOf(transcriptPath(sessionId)) } };
    },
    // The page's own slow frames and slow key presses or clicks (web/perf.js), kept in memory.
    'POST /perf': async ({ body }) => {
      for (const f of (body?.loadFailures ?? []).slice(0, 10)) console.warn(`session load failed: ${String(f.reason).slice(0, 80)} after ${Number(f.durationMs)} ms, attempt ${Number(f.attempt) + 1}`);
      const at = Date.now();
      perfReports.push({ at, nodes: body?.nodes ?? null, fps: body?.fps ?? null, size: body?.size ?? null, scale: body?.scale ?? null, isApp: body?.isApp === true, isHidden: body?.isHidden === true, frames: (body?.frames ?? []).slice(0, 100), events: (body?.events ?? []).slice(0, 200) });
      perfReports.splice(0, Math.max(0, perfReports.length - 200));
      return { json: { ok: true } };
    },
    'GET /perf': async () => ({ json: perfReports }),
    'GET /limits': async () => ({ json: readStatus() }),
    'GET /reports': async () => {
      const path = join(stateDir, 'reports.jsonl');
      const lines = existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter(Boolean) : [];
      return { json: lines.flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }).reverse() };
    },
    'POST /reports': async ({ body }) => {
      const report = { id: Date.now().toString(36), at: new Date().toISOString(), title: String(body.title ?? '').slice(0, 300), text: String(body.text ?? '').slice(0, 5000), kind: String(body.kind ?? ''), where: String(body.where ?? '').slice(0, 300) };
      appendFileSync(join(stateDir, 'reports.jsonl'), `${JSON.stringify(report)}\n`, { mode: 0o600 });
      return { json: report };
    },
    ...sessionViewRoutes({ allRows, hub, projectsHome, tests }),
    ...startRoutes({ spaces: keptSpaces, ORCHESTRATOR_REPO, PORT, allRows, hooks, catalog, closeTabOf, closeWatch, directoryForRepo, herdr, hub, launcher, orchestrator, outbox, persist, projectsHome, recent, relauncher, repoDirectories, state, tickets }),
    ...orchestratorRoutes({ ORCHESTRATOR_REPO, PORT, allRows, directoryForRepo, herdr, hub, launcher, orchestrator, persist, projectsHome, selfCloser, state }),
    ...flowRoutes({ engine: flows }),
    ...backlogRoutes({ backlog, broadcast }),
    ...noticeRoutes({ notices }),
    ...boardRoutes({ boards, broadcast, uiCarry }),
    ...runnerRoutes({ runner: runnerFromEnv() }),
    ...heldRoutes({ allRows, herdr, hub, orchestrator }),
    ...spaceRoutes({ allRows, held: () => hub.held(), herdr, kept: keptSpaces, home: homedir(), startFolder: projectsHome, trustFolder: folderTrust.trust, changed: () => broadcast('rows', hub.present(hub.rows())) }),
    ...voiceRoutes({ dictation, openTrustTab: () => launcher.openClaude(voiceDir, 'Dictée') }),
    ...updateRoutes({ secrets, selfUpdate }),
  };

  const sessionsDir = join(homedir(), '.claude', 'sessions');
  const startedRows = () => { const starts = sessionStarts(sessionsDir); return allRows().map((r) => ({ ...r, startedAt: starts.get(r.sessionId) ?? null })); };
  const addonSend = createAddonSend({ rows: allRows, isBusy: (sessionId) => Boolean(hub.isBusy?.(sessionId)), herdr, outbox, skillsOf, compactIfCold: async (row) => Boolean(await hub.compactIfCold?.(row)) });
  const contextFor = (id) => {
    const dataDir = join(stateDir, 'addons', id);
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    return {
      rows: startedRows,
      session: (sessionId) => hub.session(sessionId) ?? null,
      transcriptLines: (sessionId) => { const path = hub.session(sessionId)?.path; return path ? new Tail(path).read() : []; },
      prompt: createAddonPrompt({ rows: allRows, send: addonSend }),
      send: addonSend,
      worktrees: (options) => worktrees.state(options),
      start: ({ cwd, repo, prompt, label }) => launcher.start({ cwd: cwd ?? directoryForRepo(repo ?? null), prompt, label }),
      notify: (notice) => notices.ofAddon(id, notice ?? {}),
      lastReply: (sessionId) => lastReplyOf(sessionId),
      isClosing: (sessionId) => closeWatch.isClosing(sessionId),
      repos: () => repoDirectories(),
      ccusage: { state: () => ccusage.state(), refresh: (options) => ccusage.refresh(options) },
      core: { profile, apiOf, expandHome, framingOf, isLocalPage, ticketSource, toolInputOf, createForges, forgeCommandOf, liveRefOf, Tail, subagentsOf, transcriptFacts, createForgeState, isTestCommand, projectsRoot, createLineCache, isPingLine, entriesOf, skillUsesOf, weightedTokens, repoNameOf },
      claudarDir: join(here, '..'),
      // Data a shipped addon saved while its code was still Claudar's own.
      savedState: (key) => (['cancelledDrafts', 'automations', 'closePending'].includes(key) ? structuredClone(state[key]) : undefined),
      draftsDir: join(stateDir, 'drafts'),
      journalDir: stateDir,
      config: profile().addons?.[id] ?? {},
      dataDir,
      createRun: ({ command, cwd, onChange = () => {} }) => createRun({ spawn, command, cwd, askpass, onChange: () => { onChange(); broadcast('updates', {}); } }),
      broadcast: (event, data) => broadcast('addon', { id, event, data }),
    };
  };
  const ready = loadInstalled({ dir: addonsDir(), isOn: (id) => state.addonSwitches[id] !== false, contextFor })
    .then((apart) => { installedAddons = apart; writeLayer(); });
  const shareAppearance = () => writeAppearance(stateDir, state);
  Object.assign(routes, appearanceRoute({ state, save: persist, share: shareAppearance }));
  const loopWatch = createLoopWatch();
  loopWatch.start();
  server = createServer({ loopWatch, hub, herdr, state, saveState: persist, shareAppearance, journal: createJournal(), pageHtml, extensionId: EXTENSION_ID, routes, images, files, outbox, skillsOf, catalog, installed: () => installedAddons, staleSessions: async () => mergeReasons(await hooks('outdatedSessions', startedRows())), access: process.env.CLAUDAR_OPEN_PAGE === '1' ? null : createAccess({ stateDir, secret: state.secret }) });

  function start() {
    hub.start();
    setInterval(() => keepAlive.tick(allRows(), hub.ttlOf).then((pinged) => pinged.forEach((id) => { sessionNotices.ownTurn(id); hooks('ownTurn', id); })).catch(() => {}), KEEPALIVE_TICK_MS);
    setInterval(() => broadcast('limits', readStatus()), 15_000);
  }

  return { state, herdr, hub, server, start, ready };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { server, start, ready } = assemble();
  await ready;
  start();
  // A new build of the page reloads every open window; the composer's text survives the reload.
  let buildTimer = null;
  try {
    watch(dirname(pagePath), () => { clearTimeout(buildTimer); buildTimer = setTimeout(() => server.announceBuild(), 400); });
  } catch {}
  server.listen(PORT, '127.0.0.1', () => console.log(`claudar on http://127.0.0.1:${PORT}`));
}
