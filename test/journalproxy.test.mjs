import './tmp.mjs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJournal } from '../server/journalproxy.mjs';

let journal;
let front;
let base;

before(async () => {
  const root = mkdtempSync(join(tmpdir(), 'jproxy-'));
  Object.assign(process.env, { CLAUDAR_STATE_DIR: root, CLAUDAR_JOURNAL_DIR: join(root, 'journal'), CLAUDAR_JOURNAL_ACTIVITY_DIR: join(root, 'activity'), CLAUDAR_JOURNAL_CONFIG: join(root, 'config.json'), CLAUDAR_PROFILE: join(root, 'profile.json') });
  journal = createJournal();
  front = createServer((req, res) => journal.handle(req, res));
  await new Promise((r) => front.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${front.address().port}`;
});

after(async () => {
  front.close();
  await journal.close();
});

test('the journal answers under /journal/', async () => {
  assert.deepEqual(await (await fetch(`${base}/journal/api/days`)).json(), { days: [] });
});

test('/journal is redirected to /journal/, so the page\'s relative calls resolve', async () => {
  const res = await fetch(`${base}/journal`, { redirect: 'manual' });
  assert.equal(res.status, 308);
  assert.equal(res.headers.get('location'), '/journal/');
});

test('a change goes through with its body', async () => {
  const res = await fetch(`${base}/journal/api/settings`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ workHours: { start: '08:00', end: '16:00' } }) });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).workHours.start, '08:00');
});

test('only the page\'s own scripts may run', async () => {
  const res = await fetch(`${base}/journal/`);
  const html = await res.text();
  const csp = res.headers.get('content-security-policy');
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(scripts.length > 1);
  for (const script of scripts) assert.ok(csp.includes(`'sha256-${createHash('sha256').update(script).digest('base64')}'`));
  assert.doesNotMatch(csp, /script-src[^;]*unsafe/);
  assert.match(csp, /frame-ancestors 'self'/);
  assert.doesNotMatch(html, /id="journalnav"|fetch\("\/api|api\("\/api/);
});

test('a sync request is answered by the cockpit, not by the journal', async () => {
  const synced = [];
  const own = createJournal({ sync: async (day) => { synced.push(day); return { events: 2 }; } });
  const server = createServer((req, res) => own.handle(req, res));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const res = await fetch(`http://127.0.0.1:${server.address().port}/journal/sync`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ day: '2026-11-09' }) });
  assert.deepEqual(await res.json(), { events: 2 });
  assert.deepEqual(synced, ['2026-11-09']);
  server.close();
  await own.close();
});
