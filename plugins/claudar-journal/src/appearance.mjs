// Claudar's mode, colours and language, as the cockpit wrote them. Without the cockpit: dark.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const stateDir = () => process.env.CLAUDAR_STATE_DIR || join(homedir(), '.local', 'state', 'claudar');

export function readAppearance() {
  let raw = {};
  try {
    raw = JSON.parse(readFileSync(join(stateDir(), 'appearance.json'), 'utf8')) ?? {};
  } catch {}
  return {
    variant: raw.variant === 'light' ? 'light' : 'dark',
    language: ['fr', 'en'].includes(raw.language) ? raw.language : null,
    css: typeof raw.css === 'string' && !raw.css.includes('<') ? raw.css : '',
  };
}
