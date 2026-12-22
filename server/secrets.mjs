import { existsSync, statSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve, sep, basename } from 'node:path';
import { randomBytes } from 'node:crypto';

// A secret typed in Claudar, never in a session: a token goes straight to its file (mode 600),
// a sudo password straight back to the askpass that sudo runs. The session only learns the outcome.
const DEFAULT_TIMEOUT_MS = 4 * 60_000; // under node:http's 5 min request timeout

export function createSecrets({ home, broadcast, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const asks = new Map();
  const publicAsk = (a) => ({ id: a.id, kind: a.kind, label: a.label, dest: a.dest ?? null, sessionId: a.sessionId ?? null, at: a.at });
  const pending = () => [...asks.values()].map(publicAsk);
  const changed = () => broadcast('secrets', pending());

  function checkDest(dest) {
    if (!isAbsolute(String(dest ?? ''))) throw new Error('the destination must be an absolute path');
    const full = resolve(dest);
    if (!full.startsWith(`${resolve(home)}${sep}`)) throw new Error('the destination is outside the home');
    if (existsSync(full) && statSync(full).isDirectory()) throw new Error('the destination is a directory');
    if (!existsSync(dirname(full))) throw new Error('the destination folder does not exist');
    return full;
  }

  function settle(id, outcome) {
    const a = asks.get(id);
    if (!a) return false;
    asks.delete(id);
    clearTimeout(a.timer);
    a.resolve(outcome);
    changed();
    return true;
  }

  return {
    pending,
    ask({ kind, label, dest = null, sessionId = null }) {
      const isSudo = kind === 'sudo';
      const full = isSudo ? null : checkDest(dest);
      const id = randomBytes(8).toString('hex');
      return new Promise((resolvePromise) => {
        const a = { id, kind: isSudo ? 'sudo' : 'file', label: String(label ?? '').slice(0, 200) || (isSudo ? 'Mot de passe sudo' : basename(full)), dest: full, sessionId, at: new Date().toISOString(), resolve: resolvePromise };
        a.timer = setTimeout(() => settle(id, { status: 'cancelled' }), timeoutMs);
        asks.set(id, a);
        changed();
      });
    },
    answer(id, value) {
      const a = asks.get(id);
      if (!a) return false;
      const text = String(value ?? '');
      if (!text) return settle(id, { status: 'cancelled' });
      if (a.kind === 'sudo') return settle(id, { status: 'ok', value: text });
      // Written beside the target then renamed, so the file is never seen half-written or wider than 600.
      const tmp = join(dirname(a.dest), `.${basename(a.dest)}.${id}.tmp`);
      try {
        writeFileSync(tmp, text, { mode: 0o600 });
        renameSync(tmp, a.dest);
      } catch (err) {
        try { unlinkSync(tmp); } catch {}
        return settle(id, { status: 'failed', why: err.message });
      }
      return settle(id, { status: 'written' });
    },
    cancel(id) { return settle(id, { status: 'cancelled' }); },
  };
}
