import { basename } from 'node:path';

// A name nobody chose: the start dialog's default, herdr's tab number, the folder the session runs in.
const DEFAULT_NAMES = new Set(['nouvelle session', 'new session', 'claude code', 'session sans titre']);

export function isDefaultName(name, cwd = '') {
  const text = String(name ?? '').trim();
  return !text || DEFAULT_NAMES.has(text.toLowerCase()) || /^\d+$/.test(text) || text === basename(cwd || '');
}
