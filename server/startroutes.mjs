import { BadRequest } from './http.mjs';
import { spaceIdOf } from './spaceroutes.mjs';
import { ticketStartPrompt } from './tickets/prompt.mjs';
import { transcriptFacts } from './recent.mjs';
import { spaceIdFor } from './launcher.mjs';
import { transcriptPath } from './transcripts.mjs';
import { masterArgs, runtimeDir, writeMasterFiles } from './master.mjs';
import { createOrchestratorStarter } from './orchestratorstart.mjs';
import { missionArgs } from './missions.mjs';
import { holdsPrompt } from './outbox.mjs';
import { closeCheckPrompt } from './closewatch.mjs';
import { isPromptEmpty } from './suggestion.mjs';
import { folderOfSpace } from '../web/format.js';

// Starting, resuming and closing sessions, and what they are started from.
export function startRoutes({ spaces, ORCHESTRATOR_REPO, PORT, allRows, hooks, catalog, closeTabOf, closeWatch, directoryForRepo, herdr, hub, launcher, orchestrator, outbox, persist, projectsHome, recent, relauncher, repoDirectories, state, tickets }) {
  const startOrchestrator = createOrchestratorStarter({ PORT, herdr, launcher, orchestrator, persist, projectsHome, state });
  const asOrchestrator = async (options) => {
    const { pane, isWaiting } = await startOrchestrator(options);
    return isWaiting ? { pane, isWaiting } : { pane };
  };
  const busy = () => Object.assign(new Error('the session is back at work'), { status: 409, code: 'busy' });
  // Read again just before closing: opening the new tab left the session time to move.
  const closeOrThrow = async (sessionId, { isRelaunch = false } = {}) => {
    const row = allRows().find((r) => r.sessionId === sessionId);
    if (row && !['idle', 'done'].includes(row.status)) throw busy();
    if (row && isRelaunch && (row.waitingOn?.length || !isPromptEmpty(await herdr.read(row.pane, { source: 'visible', format: 'ansi' })))) throw busy();
    const code = await closeTabOf(sessionId, { isPaneOnly: true });
    if (code) throw Object.assign(new Error(`the tab of this session could not be closed (${code})`), { status: 409, code });
  };
  // Where the replaced session was: same space, and the terminal's focus only if it had it.
  const placeOf = async (row) => ({ workspaceId: row.workspace?.id ?? null, focus: (await herdr.snapshot()).focusedPaneId === row.pane });
  // The sub-sessions closed with their orchestrator come back with it, each with what it was launched with.
  async function resumeChildren(o) {
    for (const c of (o.children ?? []).filter((x) => x.sessionId && !allRows().some((r) => r.sessionId === x.sessionId))) {
      const facts = transcriptFacts(transcriptPath(c.sessionId));
      if (!facts.cwd) continue;
      const args = c.args ?? missionArgs({ ...orchestrator.missionOf(c.sessionId), dir: runtimeDir() });
      try {
        c.pane = (await launcher.resume({ sessionId: c.sessionId, cwd: facts.cwd, label: facts.title, args, isRemote: false })).pane;
        persist(state);
      } catch (error) {
        console.warn(`claudar: sub-session ${c.sessionId} not resumed: ${error.message}`);
      }
    }
  }

  return {
    'GET /recent': async () => ({ json: recent() }),
    'GET /repos': async () => ({ json: { repos: repoDirectories(), home: projectsHome } }),
    'POST /resume': async ({ body }) => {
      const sessionId = String(body.sessionId ?? '');
      if (!/^[0-9a-f-]{36}$/.test(sessionId)) throw new BadRequest('sessionId');
      const liveRow = allRows().find((r) => r.sessionId === sessionId);
      // An open session is closed, at rest only, to come back through the launcher: as an orchestrator with its
      // prompt and tools, or as a plain one that carries Claudar's mark, window and layer.
      const isReplaced = Boolean(liveRow) && body.replaceLive === true;
      if (liveRow && !isReplaced) {
        await herdr.focus(liveRow.pane).catch(() => {});
        return { json: { pane: liveRow.pane, isLive: true } };
      }
      if (isReplaced) {
        if (!['idle', 'done'].includes(liveRow.status)) return { status: 409, json: { code: 'busy' } };
      }
      const facts = { ...transcriptFacts(transcriptPath(sessionId)) };
      if (isReplaced) { facts.cwd ??= liveRow.cwd; facts.title ??= liveRow.title; }
      if (!facts.cwd) return { status: 400, json: { code: 'no_transcript', message: 'Aucun transcript trouvé pour cette session.' } };
      const o = orchestrator.adopt(sessionId);
      if (o) orchestrator.markStarting(o.id);
      const replacing = isReplaced ? { ...await placeOf(liveRow), beforeStart: () => closeOrThrow(sessionId, { isRelaunch: body.isRelaunch === true }) } : {};
      if (!o && isReplaced && body.isOrchestrator === true) await closeOrThrow(sessionId);
      if (!o && body.isOrchestrator === true) return { json: await asOrchestrator({ label: facts.title, cwd: facts.cwd, sessionId }) };
      if (!o) {
        const args = orchestrator.isLaunched(sessionId) ? orchestrator.argsOf(sessionId) ?? missionArgs({ ...orchestrator.missionOf(sessionId), dir: runtimeDir() }) : undefined;
        return { json: await launcher.resume({ sessionId, cwd: facts.cwd, label: facts.title, args, isRemote: !orchestrator.isChild(sessionId), ...replacing }) };
      }
      try {
        orchestrator.syncStatuses(o);
        // Without its arguments it would come back with neither its prompt nor its tools.
        const files = writeMasterFiles({ port: PORT, mcpSecret: state.mcpSecret, orchestratorId: o.id });
        const { pane } = await launcher.resume({ sessionId, cwd: facts.cwd, label: o.label, args: masterArgs({ ...files, label: o.label }), ...replacing });
        o.pane = pane;
        persist(state);
        await resumeChildren(o);
        return { json: { pane } };
      } catch (err) {
        orchestrator.endStarting(o.id);
        throw err;
      }
    },
    'POST /session/relaunch': async ({ body }) => {
      const sessionId = String(body.sessionId ?? '');
      if (!allRows().some((r) => r.sessionId === sessionId && r.pane)) return { status: 409, json: { code: 'not_live', message: 'this session is not open in Claudar' } };
      relauncher.arm(sessionId);
      return { status: 202, json: { isArmed: true } };
    },
    'POST /session/close': async ({ body }) => {
      await hooks('closeCancelled', String(body.sessionId ?? ''));
      const code = await closeTabOf(String(body.sessionId ?? ''));
      return code ? { status: 409, json: { code } } : { status: 204 };
    },
    // Close through the session: it files what it left pending in the backlog, then the tab closes.
    'POST /session/close-after-check': async ({ body }) => {
      const sessionId = String(body.sessionId ?? '');
      const row = allRows().find((r) => r.sessionId === sessionId && r.pane);
      if (!row) return { status: 409, json: { code: 'not_live' } };
      if (body.cancel) { closeWatch.disarm(sessionId); await hooks('closeCancelled', sessionId); return { json: { isArmed: false } }; }
      const text = closeCheckPrompt((await hooks('closeCheck', row)).flat());
      closeWatch.arm(sessionId);
      if (holdsPrompt(row.status) || hub.isBusy?.(sessionId)) return { status: 202, json: { isArmed: true, held: outbox.hold(sessionId, { text, draft: { value: text, attached: [] } }) } };
      await herdr.prompt(row.pane, text);
      return { json: { isArmed: true, held: null } };
    },
    'POST /start': async ({ body }) => {
      const repo = typeof body.repo === 'string' && body.repo ? body.repo : null;
      // From a menu space: its workspace (made again when herdr closed it) and the folder the menu shows for it.
      const target = typeof body.space === 'string' && body.space ? await spaces.startTarget(spaceIdOf(body.space)) : null;
      if (body.space && !target) return { status: 404, json: { code: 'unknown_space' } };
      const spaceDir = target && (target.dir ?? folderOfSpace(allRows(), target.workspaceId));
      const cwd = repo ? directoryForRepo(repo) : spaceDir || projectsHome;
      const workspaceId = target ? target.workspaceId : await spaceIdFor({ herdr, repo, projectsHome });
      return { json: await launcher.start({ cwd, prompt: body.prompt, label: body.title || 'Nouvelle session', workspaceId }) };
    },
    // From a ticket: in its repository, else the profile's start repo; the page only names it.
    'POST /start/ticket': async ({ body }) => {
      const ticket = await tickets.find(String(body.id ?? ''));
      if (!ticket) return { status: 404, json: { code: 'unknown_ticket' } };
      const repo = ticket.repo ?? ORCHESTRATOR_REPO;
      const cwd = directoryForRepo(repo);
      const prompt = ticketStartPrompt(ticket);
      const label = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : ticket.label;
      if (body.isOrchestrator === true) return { json: await asOrchestrator({ label, repo, cwd, prompt }) };
      const target = typeof body.space === 'string' && body.space ? await spaces.startTarget(spaceIdOf(body.space)) : null;
      if (body.space && !target) return { status: 404, json: { code: 'unknown_space' } };
      return { json: await launcher.start({ cwd, label, workspaceId: target ? target.workspaceId : await spaceIdFor({ herdr, repo, projectsHome }), prompt }) };
    },
    'GET /tickets': async ({ url } = {}) => ({ json: await tickets.list({ isAll: url?.searchParams.get('all') === '1' }) }),
  };
}
