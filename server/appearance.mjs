// The mode, language and theme colours live in the browser and in state.json: other local pages,
// served on their own port, read them from this file.
import { renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { themeCss } from '../web/theme.js';

const clean = (raw) => ({ variant: raw?.variant === 'light' ? 'light' : 'dark', language: raw?.language === 'en' ? 'en' : 'fr' });

export function writeAppearance(dir, state) {
  const file = join(dir, 'appearance.json');
  writeFileSync(`${file}.tmp`, `${JSON.stringify({ ...clean(state.appearance), css: themeCss(state.theme) })}\n`, { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
}

export const appearanceRoute = ({ state, save, share }) => ({
  'POST /appearance': async ({ body }) => {
    state.appearance = clean(body);
    save(state);
    share();
    return { status: 204 };
  },
});
