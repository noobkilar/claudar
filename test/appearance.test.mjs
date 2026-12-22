import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appearanceRoute, writeAppearance } from '../server/appearance.mjs';

const read = (dir) => JSON.parse(readFileSync(join(dir, 'appearance.json'), 'utf8'));
const dir = () => mkdtempSync(join(tmpdir(), 'appearance-'));

test('the mode, the language and the theme colours are written for other local pages', () => {
  const d = dir();
  writeAppearance(d, { appearance: { variant: 'light', language: 'en' }, theme: { selected: 'nord' } });
  const written = read(d);
  assert.equal(written.variant, 'light');
  assert.equal(written.language, 'en');
  assert.match(written.css, /:root\[data-theme="light"\]\{[^}]*--background:#eceff4/);
});

test('the page reports its mode and language, anything else is refused', async () => {
  const state = {};
  let shares = 0;
  const route = appearanceRoute({ state, save: () => {}, share: () => shares++ })['POST /appearance'];
  await route({ body: { variant: 'light', language: 'en' } });
  assert.deepEqual(state.appearance, { variant: 'light', language: 'en' });
  await route({ body: { variant: '<script>', language: 'de' } });
  assert.deepEqual(state.appearance, { variant: 'dark', language: 'fr' });
  assert.equal(shares, 2);
});
