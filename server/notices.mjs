import { randomUUID } from 'node:crypto';
import { isPassing } from './childstatus.mjs';

// The notifications: what the developer wants to be told, and the changes of the sessions worth telling.
// The page shows them, inside itself and on the desktop: a browser does it on Linux, Windows and macOS alike.

const SWITCHES = ['isInPage', 'isOnDesktop', 'isBlocked', 'isFinished'];
const AT_REST = new Set(['idle', 'done']);
const TITLE_CHARS = 120;
const NAME_CHARS = 80;
const TEXT_CHARS = 300;
const ADDON_ID = /^[a-z][a-z0-9-]{1,30}$/;
const MAX_ADDONS = 100;

const idsOf = (value) => [...new Set(Array.isArray(value) ? value.filter((id) => ADDON_ID.test(id)) : [])].slice(0, MAX_ADDONS);
const clip = (value, max) => { const text = String(value ?? '').trim(); return text.length > max ? `${text.slice(0, max - 1)}…` : text; };

export const cleanNoticeSettings = (raw) => ({
  ...Object.fromEntries(SWITCHES.map((key) => [key, raw?.[key] !== false])),
  mutedAddons: idsOf(raw?.mutedAddons),
  // The addons that sent one: the only ones a switch would do something for.
  senders: idsOf(raw?.senders),
});

// The markers of markdown are noise in a notification, which shows plain text.
const plainLine = (line) => line
  .replace(/^\s*(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+)+/, '')
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/(\*\*|__|~~|`+)/g, '')
  .trim();

// What a reply says in one line: the question it ends on, else how it starts.
export function gistOf(reply) {
  const lines = String(reply ?? '').replace(/^\s*(`{3,}|~{3,})[\s\S]*?^\s*\1.*$/gm, '').split('\n').map(plainLine).filter((line) => /[\p{L}\p{N}]/u.test(line));
  return (/\?[\s»")]*$/.test(lines.at(-1) ?? '') ? lines.at(-1) : lines[0]) ?? '';
}

// The question or the permission a session waits on, or what it answered last.
export function sessionNoticeText({ status, entries = [], menu = null, hasPendingQuestion = false }) {
  if (status !== 'blocked') {
    const last = entries.findLast((e) => e.kind === 'prompt' || e.kind === 'reply');
    return last?.kind === 'reply' ? gistOf(last.text) : '';
  }
  const asked = hasPendingQuestion ? entries.findLast((e) => e.kind === 'question')?.questions ?? [] : [];
  if (asked.length) return asked.map((q) => plainLine(q.text)).filter(Boolean).join('\n');
  return menu ? [...(menu.detail ?? []), menu.question].filter(Boolean).join('\n') : '';
}

export function createNotices({ state, save, broadcast, textOf = () => '' }) {
  state.notices = cleanNoticeSettings(state.notices);

  function announce(notice) {
    const { isInPage, isOnDesktop } = state.notices;
    if (isInPage || isOnDesktop) broadcast('notify', { id: randomUUID(), isInPage, isOnDesktop, ...notice, title: clip(notice.title, TITLE_CHARS), text: clip(notice.text, TEXT_CHARS) });
  }

  return {
    settings: () => state.notices,
    configure(patch) {
      const wanted = Object.fromEntries(Object.entries(patch ?? {}).filter(([key]) => SWITCHES.includes(key) || key === 'mutedAddons'));
      state.notices = cleanNoticeSettings({ ...state.notices, ...wanted });
      save();
      return state.notices;
    },
    ofSession({ sessionId, title, status }) {
      if (!state.notices[status === 'blocked' ? 'isBlocked' : 'isFinished']) return;
      const name = clip(title, NAME_CHARS) || 'Une session';
      announce({ title: status === 'blocked' ? `${name} attend ta réponse` : `${name} a terminé`, text: textOf(sessionId, status), sessionId, status });
    },
    ofClaudar: announce,
    ofAddon(id, { title, text, sessionId = null, data = null, tag = null }) {
      if (!state.notices.senders.includes(id)) {
        state.notices = cleanNoticeSettings({ ...state.notices, senders: [...state.notices.senders, id] });
        save();
      }
      if (!state.notices.mutedAddons.includes(id)) announce({ title, text, sessionId, addon: id, data, tag });
    },
  };
}

// What a session does right after a turn (the next message of the queue, a question an orchestrator
// answers) must not be announced: a status is told once it has held this long.
const HOLD_MS = { blocked: 1_000, finished: 3_000 };
// A turn Claudar starts itself shows as working within this time.
const OWN_TURN_MS = 10_000;

export function createSessionNotices({ announce, isChild = () => false, now = Date.now }) {
  const known = new Map();

  function moved(entry, row) {
    const before = entry.status;
    entry.status = row.status;
    if (row.status === 'working') {
      entry.workingAt = now();
      entry.isOwnTurn = now() - (entry.ownTurnAt ?? -Infinity) < OWN_TURN_MS;
      entry.pending = null;
    } else if (row.status === 'blocked') entry.pending = { status: 'blocked', at: now() };
    else if (AT_REST.has(row.status)) {
      // idle and done are both a session at rest: from one to the other, nothing ended.
      if (!AT_REST.has(before)) entry.pending = before === 'working' && !entry.isOwnTurn ? { status: 'finished', at: now() } : null;
    } else entry.pending = null;
  }

  // An orchestrator answers its sub-sessions' questions and reads their results: a permission alone is the developer's.
  const isForDeveloper = (row, status) => !isChild(row.sessionId) || (status === 'blocked' && !row.hasPendingQuestion);

  return {
    observe(rows) {
      const live = new Set(rows.map((row) => row.sessionId));
      for (const id of known.keys()) if (!live.has(id)) known.delete(id);
      for (const row of rows) {
        if (!row.sessionId || isPassing(row.status)) continue;
        const entry = known.get(row.sessionId);
        if (!entry) known.set(row.sessionId, { status: row.status, pending: null, workingAt: row.status === 'working' ? now() : null });
        else if (entry.status !== row.status) moved(entry, row);
      }
      for (const row of rows) {
        const pending = known.get(row.sessionId)?.pending;
        if (!pending || now() - pending.at < HOLD_MS[pending.status]) continue;
        // Its background tasks wake it up: the turn is not the end of the work.
        if (pending.status === 'finished' && row.waitingOn?.length) continue;
        known.get(row.sessionId).pending = null;
        if (isForDeveloper(row, pending.status)) announce({ sessionId: row.sessionId, title: row.title, status: pending.status });
      }
    },
    ownTurn(sessionId) {
      const entry = known.get(sessionId);
      if (!entry) return;
      entry.ownTurnAt = now();
      if (entry.status === 'working' && now() - entry.workingAt < OWN_TURN_MS) entry.isOwnTurn = true;
    },
  };
}

export const noticeRoutes = ({ notices }) => ({
  'GET /notices': async () => ({ json: notices.settings() }),
  'POST /notices': async ({ body }) => ({ json: notices.configure(body) }),
});
