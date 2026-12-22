import { holdsPrompt } from './outbox.mjs';

// What `claudar.send` does for an addon: the message is typed now, or waits in the outbox.
export function createAddonSend({ rows, isBusy, herdr, outbox }) {
  return async (sessionId, text) => {
    const row = rows().find((r) => r.sessionId === sessionId);
    if (!row?.pane) return { error: 'not_live' };
    const hold = () => outbox.hold(sessionId, { text, draft: { value: text, attached: [] } });
    if (holdsPrompt(row.status) || isBusy(sessionId)) return { held: hold() };
    try {
      await herdr.prompt(row.pane, text);
    } catch (err) {
      if (err?.code !== 'terminal_draft') throw err;
      return { held: hold(), reason: 'terminal_draft' };
    }
    return { held: null };
  };
}
