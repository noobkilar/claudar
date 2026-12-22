import './tmp.mjs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../src/server.mjs';

const SECRET = 'test-secret';
let server;
let base;
let file;

before(async () => {
  const root = mkdtempSync(join(tmpdir(), 'dj-look-'));
  Object.assign(process.env, { CLAUDAR_STATE_DIR: root, CLAUDAR_JOURNAL_CONFIG: join(root, 'config.json'), CLAUDAR_PROFILE: join(root, 'profile.json') });
  file = join(root, 'appearance.json');
  server = await startServer({ port: 0, timeZone: 'UTC', secret: SECRET });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

const get = (path) => fetch(`${base}${path}`, { headers: { 'x-claudar-secret': SECRET } });
const page = async () => (await get('/')).text();
const language = async () => (await (await get('/api/settings')).json()).language;

test('the board takes the mode, the colours and the language Claudar wrote', async () => {
  writeFileSync(file, JSON.stringify({ variant: 'light', language: 'en', css: ':root[data-theme="light"]{--background:#eceff4}' }));
  assert.match(await page(), /var appearance = \{"variant":"light","css":":root\[data-theme=\\"light\\"\]\{--background:#eceff4\}"\};/);
  assert.equal(await language(), 'en');
});

test('without Claudar the board is dark and keeps its configured language', async () => {
  writeFileSync(file, 'not json');
  assert.match(await page(), /var appearance = \{"variant":"dark","css":""\};/);
  assert.equal(await language(), 'fr');
});

test('a colour file cannot inject markup into the page', async () => {
  writeFileSync(file, JSON.stringify({ variant: 'dark', language: 'fr', css: '</style><script>alert(1)</script>' }));
  assert.doesNotMatch(await page(), /alert\(1\)/);
});

test('the board has no theme pill nor language setting of its own', async () => {
  const html = await page();
  assert.doesNotMatch(html, /localStorage\.getItem\("claudar-theme"\)\)?===/);
  assert.doesNotMatch(html, /set\.lang/);
});
