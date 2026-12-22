import { isPromptEmpty } from './suggestion.mjs';

// Reopens a session through the launcher, so it reads its instructions, rules, plugins and MCP
// servers again: Claude Code loads them only when it starts. Asked from the session itself or from
// the page, done once its turn has ended.
const AT_REST = new Set(['idle', 'done']);
// herdr can read a working session as idle for a moment.
export const SETTLE_MS = 2_000;
export const EXPIRY_MS = 3_600_000;

export function createRelauncher({ rowOf, read, reopen, isHeld = () => false, onRelaunched = () => {}, onFailed = () => {}, now = Date.now, store = {}, save = () => {} }) {
  const restingSince = new Map();
  let isTicking = false;

  function disarm(sessionId) {
    restingSince.delete(sessionId);
    delete store[sessionId];
    save();
  }

  const isReady = (row) => Boolean(row?.pane) && AT_REST.has(row.status) && !row.waitingOn?.length && !isHeld(row.sessionId);

  function rearm(sessionId, askedAt) {
    store[sessionId] ??= askedAt;
    save();
  }

  async function step(sessionId) {
    if (now() - store[sessionId] > EXPIRY_MS) return disarm(sessionId);
    const row = rowOf(sessionId);
    if (!isReady(row)) { restingSince.delete(sessionId); return; }
    if (!restingSince.has(sessionId)) restingSince.set(sessionId, now());
    if (now() - restingSince.get(sessionId) < SETTLE_MS) return;
    if (!isPromptEmpty(await read(row.pane))) return;
    if (!isReady(rowOf(sessionId))) return;
    const askedAt = store[sessionId];
    disarm(sessionId);
    try {
      const { pane, code } = await reopen(row);
      if (pane) return onRelaunched({ sessionId, pane });
      throw Object.assign(new Error(code ?? 'no pane'), { code });
    } catch (err) {
      // Back at work before it could be closed: the request stands.
      if (err.code === 'busy') return rearm(sessionId, askedAt);
      onFailed({ sessionId, row, err });
    }
  }

  return {
    arm(sessionId) { store[sessionId] = now(); save(); },
    async tick() {
      if (isTicking) return;
      isTicking = true;
      try {
        for (const sessionId of Object.keys(store)) await step(sessionId).catch(() => {});
      } finally {
        isTicking = false;
      }
    },
  };
}
