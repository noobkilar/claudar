import { EventEmitter } from 'node:events';
import { randomBytes } from 'node:crypto';

// While Claude works or waits on a question, a message stays here, editable, until the turn ends.
// the developer's choice, kept on purpose: never type into a turn in progress, even though Claude Code would
// read it. The message waits here, editable and visible, and leaves when the session rests.
export const holdsPrompt = (status) => status === 'working' || status === 'blocked';

// A built-in command runs at once, even mid-turn: Claude Code draws its panel over the prompt and the
// turn goes on behind it. Skills, plugin commands and these built-ins start a turn, or change or leave
// the session, so they wait like any message.
const TURN_COMMANDS = new Set(['compact', 'clear', 'init', 'review', 'security-review', 'pr-comments', 'statusline', 'exit', 'quit', 'resume', 'rewind', 'branch', 'login', 'logout', 'remote-control', 'plan', 'add-dir', 'terminal-setup', 'keybindings', 'install-github-app']);
export function opensPanel(text, skillNames = []) {
  const name = /^\s*\/([\w:-]+)(?:[ \t][^\n]*)?$/.exec(String(text ?? ''))?.[1];
  return Boolean(name) && !name.includes(':') && !TURN_COMMANDS.has(name) && !skillNames.includes(name);
}

// Held messages leave as one prompt, fewer turns and less spent; a slash or shell command keeps a
// prompt of its own, since Claude Code reads only the start of one. A refused message stops there.
const isCommand = (text) => /^\s*[/!]/.test(text);
export function batchesOf(items) {
  const batches = [];
  for (const item of items) {
    if (item.error) break;
    const last = batches.at(-1);
    if (last && !isCommand(item.text) && !isCommand(last[0].text)) last.push(item);
    else batches.push([item]);
  }
  return batches;
}

// Messages held for a session, kept in the saved state so a reload or a restart loses none of them.
export function createOutbox({ state, save, herdr, isBusy = () => false, skillsOf = () => [] }) {
  const events = new EventEmitter();
  const sending = new Set();
  let latestRows = [];
  state.outbox = state.outbox && typeof state.outbox === 'object' ? state.outbox : {};

  const changed = () => {
    for (const [id, items] of Object.entries(state.outbox)) if (!items.length) delete state.outbox[id];
    save();
    events.emit('outbox', state.outbox);
  };

  return {
    events,
    list: () => state.outbox,
    hold(sessionId, { text, draft }) {
      const item = { id: randomBytes(6).toString('hex'), text, draft, at: Date.now() };
      state.outbox[sessionId] = [...(state.outbox[sessionId] ?? []), item];
      changed();
      return item;
    },
    take(sessionId, id) {
      const item = (state.outbox[sessionId] ?? []).find((x) => x.id === id) ?? null;
      if (!item) return null;
      state.outbox[sessionId] = state.outbox[sessionId].filter((x) => x !== item);
      changed();
      return item;
    },
    // A refused message keeps its error and waits for a hand: retrying it each poll would only repeat the refusal.
    async flush(rows) {
      latestRows = rows;
      for (const sessionId of Object.keys(state.outbox)) {
        const row = rows.find((r) => r.sessionId === sessionId);
        if (!row?.pane || holdsPrompt(row.status) || isBusy(sessionId) || sending.has(row.pane)) continue;
        // By pane: a /clear changes the session id while a batch is in flight.
        sending.add(row.pane);
        try {
          for (const batch of batchesOf(state.outbox[sessionId] ?? [])) {
            if (batch.some((item) => !(state.outbox[sessionId] ?? []).includes(item))) break;
            try {
              await herdr.prompt(row.pane, batch.map((item) => item.text).join('\n\n'));
              for (const [id, items] of Object.entries(state.outbox)) state.outbox[id] = items.filter((x) => !batch.includes(x));
              for (const item of batch) events.emit('sent', { sessionId, item, isPanel: opensPanel(item.text, skillsOf(sessionId)) });
            } catch (err) {
              // The session blocked again within the status lag: the messages wait for the next rest.
              if (err?.code !== 'agent_blocked' && err?.code !== 'terminal_draft') batch[0].error = String(err?.message ?? err);
              break;
            } finally {
              changed();
            }
          }
        } finally {
          sending.delete(row.pane);
        }
        // The flush for the pane's new id was turned away meanwhile, and may not be asked again.
        if (latestRows.some((r) => r.pane === row.pane && r.sessionId !== sessionId)) await this.flush(latestRows);
      }
    },
  };
}
