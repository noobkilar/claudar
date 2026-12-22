import { sessionFiles } from './sessionnames.mjs';

// herdr keeps the last id a pane reported, and a `claude -p` run from the session's shell inherits the pane.
export function withPaneSessions(herdr, { dir }) {
  const foregroundSession = async (pane, byPid) => {
    try {
      const info = await herdr.processInfo(pane);
      const pids = [info.foreground_process_group_id, ...info.foreground_processes.map((p) => p.pid)];
      return pids.map((pid) => byPid.get(pid)).find(Boolean) ?? null;
    } catch {
      return null;
    }
  };
  const snapshot = async () => {
    const taken = await herdr.snapshot();
    const byPid = new Map(sessionFiles(dir).filter((f) => f.entrypoint === 'cli').map((f) => [f.pid, f.sessionId]));
    const known = new Set(byPid.values());
    const agents = await Promise.all(taken.agents.map(async (agent) => {
      const reported = agent.agent === 'claude' ? agent.agent_session?.value : null;
      if (!reported || known.has(reported)) return agent;
      const sessionId = await foregroundSession(agent.pane_id, byPid);
      return sessionId ? { ...agent, agent_session: { ...agent.agent_session, value: sessionId } } : agent;
    }));
    return { ...taken, agents };
  };
  return Object.assign(Object.create(herdr), { snapshot });
}
