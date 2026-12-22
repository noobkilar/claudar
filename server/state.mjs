import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, chmodSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { initialSwitches, OPTIONAL } from './addons.mjs';

export const defaultStateDir = () => process.env.CLAUDAR_STATE_DIR || join(homedir(), '.local', 'state', 'claudar');

function writePrivate(path, text) {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, text, { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, path);
}

export function loadState(dir = defaultStateDir()) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const secretPath = join(dir, 'secret');
  const isExisting = existsSync(secretPath);
  if (!existsSync(secretPath)) writePrivate(secretPath, randomBytes(32).toString('hex'));
  const secret = readFileSync(secretPath, 'utf8').trim();
  // The master session's MCP client gets its own token, good for POST /mcp and nothing else.
  const mcpSecretPath = join(dir, 'mcp-secret');
  if (!existsSync(mcpSecretPath)) writePrivate(mcpSecretPath, randomBytes(32).toString('hex'));
  const mcpSecret = readFileSync(mcpSecretPath, 'utf8').trim();
  let saved = {};
  const statePath = join(dir, 'state.json');
  try {
    saved = JSON.parse(readFileSync(statePath, 'utf8'));
  } catch (err) {
    // Kept aside: the defaults about to be saved would otherwise erase every automation and setting.
    if (err.code !== 'ENOENT') {
      renameSync(statePath, `${statePath}.bad`);
      console.warn(`claudar: state.json does not parse, moved to ${statePath}.bad: ${err.message}`);
    }
  }
  // Every key a module saved comes back (cancelled drafts, orchestrators, auto-compact settings);
  // the known ones are checked, and the secrets only ever come from their own files.
  const { secret: _plantedSecret, mcpSecret: _plantedMcpSecret, ...kept } = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  const switches = saved.addonSwitches;
  const addonSwitches = switches && typeof switches === 'object' && !Array.isArray(switches)
    ? { ...Object.fromEntries(Object.entries(OPTIONAL).map(([id, a]) => [id, a.isOnWhenNew === true])), ...Object.fromEntries(Object.entries(switches).map(([id, v]) => [id, v === true])) }
    : initialSwitches({ isExisting });
  return { ...kept, addonSwitches, secret, mcpSecret, selected: saved.selected ?? null, addons: Array.isArray(saved.addons) ? saved.addons : ['stats'], keepAlive: saved.keepAlive && typeof saved.keepAlive === 'object' ? saved.keepAlive : {}, voice: saved.voice ?? {}, automations: Array.isArray(saved.automations) ? saved.automations : [], display: saved.display && typeof saved.display === 'object' && !Array.isArray(saved.display) ? saved.display : {}, layout: saved.layout && typeof saved.layout === 'object' ? saved.layout : null, outbox: saved.outbox && typeof saved.outbox === 'object' && !Array.isArray(saved.outbox) ? saved.outbox : {} };
}

export function saveState(dir, { secret, mcpSecret, ...rest }) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writePrivate(join(dir, 'state.json'), JSON.stringify(rest, null, 2));
}
