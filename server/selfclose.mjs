import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { draftOf, isPromptEmpty } from './suggestion.mjs';
import { SETTLE_MS } from './relaunch.mjs';

// Closes a sub-session that reported. Closing a pane cannot be undone: anything not proven at the
// moment of closing leaves the session open.

const AT_REST = new Set(['idle', 'done']);
const UNREADABLE = 'vérification impossible';
const RESUMED = 'elle a repris';
// What the developer does in a session; a message from another session is none of these.
const DEVELOPER_ENTRIES = new Set(['prompt', 'command', 'shell', 'interrupt', 'answer']);
const execFileP = promisify(execFile);

export async function hasUncommittedChanges(cwd, { timeoutMs = 0 } = {}) {
  // C locale: the self-close reads git's « not a git repository ». The flag outranks a config hiding untracked files.
  // No optional lock: a session committing in this folder must not meet index.lock.
  const { stdout } = await execFileP('git', ['--no-optional-locks', '-C', cwd, 'status', '--porcelain', '--untracked-files=normal'], { env: { ...process.env, LC_ALL: 'C' }, timeout: timeoutMs });
  return stdout.trim() !== '';
}

export const hasBackgroundWork = (row) => !!row.waitingOn?.length;

// An empty first line does not make a draft of several lines empty.
export const hasUnsentDraft = (screen) => !isPromptEmpty(screen) || draftOf(screen) !== null;

// Rejects when git cannot tell.
export const isUncommitted = (isDirty, cwd) => isDirty(cwd).catch((error) => {
  // A worktree with a missing gitdir also says « not a git repository », with a path after it.
  if (/not a git repository \(or any/i.test(String(error?.stderr || error?.message))) return false;
  throw error;
});

// Closing a session closes its tab, with every pane in it.
export async function isAloneInTab(herdr, pane) {
  const { panes } = await herdr.snapshot();
  const tab = panes.find((p) => p.pane_id === pane)?.tab_id;
  if (!tab) throw new Error(`no tab for pane ${pane}`);
  return panes.filter((p) => p.tab_id === tab).length === 1;
}

export function createSelfCloser({ rowOf, entriesOf, isOwned, isAlone, read, isDirty, close, onSettled, hasHeldMessage = () => false, now = Date.now, store = {}, save = () => {}, restMs = SETTLE_MS, missingMs = 30_000 }) {
  // Not stored: after a restart the rest is observed again.
  const restSince = new Map();
  const missingSince = new Map();
  const closing = new Set();

  const drop = (id) => {
    delete store[id];
    restSince.delete(id);
    missingSince.delete(id);
  };
  // Told before the entry is forgotten: a crash in between settles it again instead of muting the report.
  const settle = (id, reason, { hasLeftPane = false } = {}) => {
    onSettled(id, reason ? { isClosed: false, reason, ...(hasLeftPane && { hasLeftPane }) } : { isClosed: true });
    drop(id);
    save();
  };

  const hasDeveloperStepped = (id, since) => {
    const entries = entriesOf(id);
    if (!entries) throw new Error(`no transcript for ${id}`);
    return entries.some((e) => DEVELOPER_ENTRIES.has(e.kind) && Date.parse(e.at) > Date.parse(since));
  };

  async function obstacleOf(row) {
    if (hasBackgroundWork(row)) return 'une tâche tourne encore';
    // Closing would orphan it, a refused one included.
    if (hasHeldMessage(row.sessionId)) return 'un message attend d\'être envoyé';
    if (await isUncommitted(isDirty, row.cwd)) return 'changements non commités';
    if (hasUnsentDraft(await read(row.pane))) return 'son prompt n\'est pas vide';
    // Last: the closest to the close, which takes the whole tab.
    if (!await isAlone(row.pane)) return 'son onglet contient d\'autres panneaux';
    return null;
  }

  async function check(id) {
    const entry = store[id];
    // A tick running beside this one may have settled it.
    if (!entry || closing.has(id)) return;
    if (!isOwned(id)) return settle(id, 'aucun orchestrateur ne la suit plus');
    const row = rowOf(id);
    if (!row?.pane) {
      // herdr may not be read yet: only a lasting absence counts.
      restSince.delete(id);
      if (!missingSince.has(id)) missingSince.set(id, now());
      if (now() - missingSince.get(id) >= missingMs) settle(id, 'elle n\'est plus ouverte', { hasLeftPane: true });
      return;
    }
    missingSince.delete(id);
    if (!entry.pane) { entry.pane = row.pane; save(); }
    if (row.pane !== entry.pane) return settle(id, 'elle a été rouverte ailleurs', { hasLeftPane: true });
    const isAtRest = AT_REST.has(row.status);
    if (isAtRest && !restSince.has(id)) restSince.set(id, now());
    // herdr reads a session as idle for a moment: only a rest that lasted counts.
    const hasLasted = restSince.has(id) && now() - restSince.get(id) >= restMs;
    if (hasLasted && !entry.hasRested) { entry.hasRested = true; save(); }
    if (!isAtRest) {
      restSince.delete(id);
      if (entry.hasRested && (row.status === 'working' || row.status === 'blocked')) settle(id, RESUMED);
      return;
    }
    if (!hasLasted) return;
    closing.add(id);
    try {
      const reason = await obstacleOf(row).catch(() => UNREADABLE);
      if (store[id] !== entry) return;
      if (reason) return settle(id, reason);
      // Forgotten, or stepped into, while the checks ran: the next tick settles the first.
      if (!isOwned(id)) return;
      let isStepped;
      try { isStepped = hasDeveloperStepped(id, entry.at); } catch { return settle(id, UNREADABLE); }
      if (isStepped) return settle(id, 'le développeur est intervenu');
      // The checks took time: anything that moved since is for the next tick to judge.
      const last = rowOf(id);
      if (last?.pane !== entry.pane || !AT_REST.has(last.status) || hasBackgroundWork(last) || hasHeldMessage(id)) return;
      const code = await close(id).catch(() => 'close_failed');
      settle(id, code ? 'sa fermeture a échoué' : null);
    } finally {
      closing.delete(id);
    }
  }

  return {
    // `since`: the developer's entries after it keep the session open.
    arm(sessionId, since = new Date(now()).toISOString()) {
      drop(sessionId);
      store[sessionId] = { at: since, pane: rowOf(sessionId)?.pane ?? null, hasRested: false };
      save();
    },
    isArmed: (sessionId) => Object.hasOwn(store, sessionId),
    async tick() {
      for (const id of Object.keys(store)) await check(id);
    },
  };
}
