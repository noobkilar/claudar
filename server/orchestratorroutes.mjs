import { TOOLS as ORCHESTRATOR_TOOLS } from './orchestrator.mjs';
import { handleMcp } from './mcp.mjs';
import { createOrchestratorStarter } from './orchestratorstart.mjs';

// The orchestrators and their proposals.
export function orchestratorRoutes({ ORCHESTRATOR_REPO, PORT, allRows, directoryForRepo, herdr, hub, launcher, orchestrator, persist, projectsHome, selfCloser, state }) {
  const startOrchestrator = createOrchestratorStarter({ PORT, herdr, launcher, orchestrator, persist, projectsHome, state });
  return {
    'POST /mcp': async ({ body, url }) => {
      // An orchestrator started before there could be several has an MCP URL without its id.
      const oid = String(url.searchParams.get('o') || 'o1');
      const reply = await handleMcp(body, { tools: ORCHESTRATOR_TOOLS, call: (name, args) => orchestrator.call(name, args, oid) });
      return reply ? { json: reply } : { status: 202 };
    },
    'POST /session/report': async ({ body }) => {
      const sessionId = String(body.sessionId ?? '');
      let since;
      try {
        ({ since } = orchestrator.report(sessionId, body.report));
      } catch (error) {
        if (!error.code) throw error;
        return { status: 400, json: { code: error.code, message: error.message } };
      }
      selfCloser.arm(sessionId, since);
      return { json: { isAccepted: true } };
    },
    'GET /orchestrator': async () => {
      const rows = allRows();
      return { json: {
        orchestrators: orchestrator.list().map((o) => ({ ...o, isLive: rows.some((r) => r.pane === o.pane), isStarting: orchestrator.isStarting(o.id), history: (o.history ?? []).map((h) => ({ ...h, ...hub.shareOf(h.sessionId) })) })),
        proposals: orchestrator.proposals(),
      } };
    },
    'POST /orchestrator/start': async ({ body }) => {
      // No repo field: the menu button. An empty one: « Aucun », the workspace root.
      const repo = typeof body.repo === 'string' ? body.repo || null : ORCHESTRATOR_REPO;
      const cwd = repo ? directoryForRepo(repo) : projectsHome;
      return { json: await startOrchestrator({ label: body.label, repo, cwd, prompt: body.prompt }) };
    },
    'POST /orchestrator/focus': async ({ body }) => {
      const pane = String(body.pane ?? '');
      if (!orchestrator.list().some((o) => o.children.some((c) => c.pane === pane))) return { status: 400, json: { code: 'not_child' } };
      // herdr 0.9.5: agent.focus reaches a pane held on a dialog, and rejects one with no agent in it.
      try {
        await herdr.focus(pane);
      } catch {
        return { status: 404, json: { code: 'gone' } };
      }
      return { status: 204 };
    },
    'POST /orchestrator/forget': async ({ body }) => { orchestrator.forget(String(body.id ?? '')); return { status: 204 }; },
    'POST /proposals/resolve': async ({ body }) => ({ json: await orchestrator.resolve(String(body.id ?? ''), { action: String(body.action ?? ''), text: typeof body.text === 'string' ? body.text : undefined }) }),
  };
}
