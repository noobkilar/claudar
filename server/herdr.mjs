import { createConnection } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const mainSocketPath = () => join(homedir(), '.config', 'herdr', 'herdr.sock');
export const defaultSocketPath = () => process.env.HERDR_SOCKET_PATH || mainSocketPath();

export class HerdrError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
}

const REQUEST_TIMEOUT_MS = 10_000;

// herdr answers one request per connection and then closes it: each request opens its own.
export function createHerdrClient({ socketPath = defaultSocketPath() } = {}) {
  let nextId = 1;
  const open = new Set();

  function request(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = `c${nextId++}`;
      const socket = createConnection(socketPath);
      open.add(socket);
      let buffer = '';
      let isSettled = false;
      const settle = (fn, value) => {
        if (isSettled) return;
        isSettled = true;
        clearTimeout(timer);
        open.delete(socket);
        socket.destroy();
        fn(value);
      };
      const timer = setTimeout(() => settle(reject, new HerdrError('timeout', `${method} timed out`)), REQUEST_TIMEOUT_MS);
      socket.setEncoding('utf8');
      socket.on('data', (chunk) => {
        buffer += chunk;
        let i;
        while ((i = buffer.indexOf('\n')) >= 0) {
          const raw = buffer.slice(0, i);
          buffer = buffer.slice(i + 1);
          let reply;
          try {
            reply = JSON.parse(raw);
          } catch {
            continue;
          }
          if (reply.id !== id) continue;
          if (reply.error) settle(reject, new HerdrError(reply.error.code, reply.error.message));
          else settle(resolve, reply.result);
        }
      });
      socket.on('error', (err) => settle(reject, new HerdrError('unavailable', err?.message || 'herdr socket error')));
      socket.on('close', () => settle(reject, new HerdrError('unavailable', 'herdr socket closed')));
      socket.write(`${JSON.stringify({ id, method, params })}\n`);
    });
  }

  return {
    request,
    snapshot: async () => {
      const result = await request('session.snapshot');
      const snap = result?.snapshot ?? result ?? {};
      return { agents: snap.agents ?? [], panes: snap.panes ?? [], tabs: snap.tabs ?? [], workspaces: snap.workspaces ?? [], focusedPaneId: snap.focused_pane_id ?? null };
    },
    processInfo: async (paneId) => (await request('pane.process_info', { pane_id: paneId })).process_info,
    prompt: (target, text) => request('agent.prompt', { target, text }),
    sendKeys: (target, keys) => request('agent.send_keys', { target, keys }),
    read: async (target, { source = 'visible', lines, format } = {}) => {
      const result = await request('agent.read', { target, source, ...(lines && { lines }), ...(format && { format }) });
      return result?.read?.text ?? '';
    },
    focus: (target) => request('agent.focus', { target }),
    closeTab: (tabId) => request('tab.close', { tab_id: tabId }),
    // herdr 0.9.5: a tab goes with its last pane, and stays while it holds another.
    closePane: (paneId) => request('pane.close', { pane_id: paneId }),
    createWorkspace: async ({ cwd, label, focus = false }) => {
      const result = await request('workspace.create', { cwd, label, focus });
      return result?.workspace ?? null;
    },
    renameWorkspace: (workspaceId, label) => request('workspace.rename', { workspace_id: workspaceId, label }),
    closeWorkspace: (workspaceId) => request('workspace.close', { workspace_id: workspaceId }),
    // The pane (and the Claude process in it) keeps running; it gets a new id in a new tab of the target space.
    movePaneToWorkspace: (paneId, workspaceId) => request('pane.move', { pane_id: paneId, destination: { type: 'new_tab', workspace_id: workspaceId }, focus: false }),
    createTab: async ({ cwd, label, focus = true, workspaceId }) => {
      const result = await request('tab.create', { cwd, label, focus, ...(workspaceId && { workspace_id: workspaceId }) });
      return { ...(result?.tab ?? {}), root_pane: result?.root_pane ?? result?.tab?.root_pane ?? null, tab: result?.tab ?? null };
    },
    sendInput: (paneId, { text, keys }) => request('pane.send_input', { pane_id: paneId, ...(text !== undefined && { text }), ...(keys && { keys }) }),
    close() {
      for (const socket of open) socket.destroy();
      open.clear();
    },
  };
}
