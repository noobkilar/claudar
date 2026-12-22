// The page moved from 127.0.0.1:3020 to localhost:3020, and browser storage is per origin: the first
// window still on the old origin hands its storage to the server (the first value of a key wins), the
// new origin takes it back once.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MAX_BYTES = 512 * 1024;

export function createUiCarry({ stateDir }) {
  const file = join(stateDir, 'ui-carry.json');
  const take = () => { try { return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}; } catch { return {}; } };
  function put(items) {
    const kept = Object.fromEntries(Object.entries(items ?? {}).filter(([k, v]) => typeof k === 'string' && typeof v === 'string'));
    const text = JSON.stringify(kept);
    if (text.length > MAX_BYTES) throw Object.assign(new Error('storage too large to carry'), { status: 413, code: 'too_large' });
    const merged = { ...kept, ...take() };
    writeFileSync(file, JSON.stringify(merged), { mode: 0o600 });
  }
  return { put, take };
}
