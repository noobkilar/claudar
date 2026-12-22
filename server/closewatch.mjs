// Closing a session from Claudar goes through the session first: it checks what it left pending,
// files it in the backlog when no entry covers it yet, then says so with a marker, and only then is
// its tab closed.
export const CLOSE_MARKER = 'CLAUDAR-READY-TO-CLOSE';

export function closeCheckPrompt(messages = []) {
  const extra = messages.length ? ['The developer’s automations also ask, before you finish, in this order:', ...messages.map((m, i) => `${i + 1}. ${m}`)] : [];
  return [
    'The developer is closing this session from Claudar. Before it closes:',
    '1. Check whether anything you started is still pending: unfinished work, a follow-up to do, an answer or a merge awaited, a promise made in this conversation.',
    '2. If something is, file it in Claudar’s backlog: `claudar-backlog list` first, then `claudar-backlog add "<title>" --note "<what is left and where>" --repo <repo>` only if no task covers it. One line on what you found or added.',
    '3. If nothing is pending, say so in one line.',
    ...extra,
    `Then end your reply with ${CLOSE_MARKER} alone on its last line. The tab closes as soon as it appears: start nothing else.`,
  ].join('\n');
}

export function createCloseWatch({ hub, close, delayMs = 2_000, store = {}, save = () => {} }) {
  const armed = new Map(Object.entries(store));
  const inFlight = new Set();
  const keep = (id, since) => {
    if (since) { armed.set(id, since); store[id] = since; } else { armed.delete(id); delete store[id]; }
    save();
  };
  hub.on('entries', ({ sessionId, entries }) => {
    const since = armed.get(sessionId);
    if (!since) return;
    const isReady = (entries ?? []).some((e) => e.kind === 'reply' && String(e.at ?? '') >= since && /(CLAUDAR|COCKPIT)-READY-TO-CLOSE/.test(String(e.text ?? '')));
    if (!isReady) return;
    inFlight.add(sessionId);
    keep(sessionId, null);
    setTimeout(() => { close(sessionId).catch(() => {}).finally(() => inFlight.delete(sessionId)); }, delayMs);
  });
  return {
    arm: (sessionId, since = new Date().toISOString()) => { keep(sessionId, since); },
    disarm: (sessionId) => { keep(sessionId, null); },
    isArmed: (sessionId) => armed.has(sessionId),
    armedIds: () => [...armed.keys()],
    isClosing: (sessionId) => armed.has(sessionId) || inFlight.has(sessionId),
  };
}
