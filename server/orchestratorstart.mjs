import { masterArgs, writeMasterFiles } from './master.mjs';
import { spaceIdFor } from './launcher.mjs';

// Opens a session as a Claudar orchestrator: a new one, or with `sessionId` one taken back.
export function createOrchestratorStarter({ PORT, herdr, launcher, orchestrator, persist, projectsHome, state }) {
  return async ({ label, repo = null, cwd, prompt, sessionId = null }) => {
    // A session already followed as a detected orchestrator keeps its sub-sessions.
    const detected = sessionId ? orchestrator.promote(sessionId) : null;
    const o = detected ?? orchestrator.register({ label: String(label ?? '').trim().slice(0, 60), pane: null });
    const files = writeMasterFiles({ port: PORT, mcpSecret: state.mcpSecret, orchestratorId: o.id });
    orchestrator.markStarting(o.id);
    try {
      orchestrator.syncStatuses(o);
      const args = masterArgs({ ...files, label: o.label });
      const started = sessionId
        ? await launcher.resume({ sessionId, cwd, label: o.label, args })
        : await launcher.start({ cwd, prompt, label: o.label, args, workspaceId: await spaceIdFor({ herdr, repo, projectsHome }) });
      o.sessionId = sessionId;
      o.pane = started.pane;
      persist(state);
      return { ...o, isWaiting: started.isWaiting === true };
    } catch (err) {
      if (detected) {
        orchestrator.endStarting(o.id);
        orchestrator.demote(o.id);
      } else orchestrator.forget(o.id);
      throw err;
    }
  };
}
