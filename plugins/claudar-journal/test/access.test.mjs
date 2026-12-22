import './tmp.mjs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAccess } from '../src/access.mjs';
import { startServer } from '../src/server.mjs';

let server;
let base;
let dir;
let access;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'dj-access-'));
  Object.assign(process.env, { CLAUDAR_STATE_DIR: dir, CLAUDAR_JOURNAL_DIR: dir, CLAUDAR_JOURNAL_ACTIVITY_DIR: join(dir, 'activity') });
  access = createAccess(dir);
  server = await startServer({ port: 0, timeZone: 'UTC', secret: access.secret, access });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

const signIn = (code) => fetch(`${base}/`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base }, body: new URLSearchParams({ code }) });

test('the secret and the code are private files, kept from one start to the next', () => {
  for (const name of ['secret', 'access-code']) assert.equal(statSync(join(dir, name)).mode & 0o777, 0o600);
  const again = createAccess(dir);
  assert.deepEqual([again.secret, again.code], [access.secret, access.code]);
});

test('a browser without the cookie gets the code form, and no data', async () => {
  const page = await fetch(`${base}/`);
  assert.equal(page.status, 401);
  assert.match(await page.text(), /<input name="code"/);
  assert.equal((await fetch(`${base}/api/days`)).status, 403);
});

test('a wrong code gives no cookie', async () => {
  const res = await signIn('AAAA-AAAA-AAAA');
  assert.equal(res.status, 401);
  assert.equal(res.headers.get('set-cookie'), null);
});

test('the right code, typed loosely, gives the cookie that opens the board and its data', async () => {
  const res = await signIn(access.code.replace(/-/g, ' ').toLowerCase());
  assert.equal(res.status, 303);
  const cookie = res.headers.get('set-cookie');
  assert.match(cookie, /^claudar_journal_access=[0-9a-f]{64}; .*HttpOnly; SameSite=Lax$/);
  const headers = { cookie: `claudar_access=other; ${cookie.split(';')[0]}` };
  assert.equal((await fetch(`${base}/`, { headers })).status, 200);
  assert.equal((await fetch(`${base}/api/days`, { headers })).status, 200);
});

test('the cookie does not open a write sent from another page', async () => {
  const cookie = (await signIn(access.code)).headers.get('set-cookie').split(';')[0];
  const res = await fetch(`${base}/api/report`, { method: 'POST', headers: { cookie, 'content-type': 'application/json', origin: 'http://127.0.0.1:1' }, body: '{}' });
  assert.equal(res.status, 403);
});

test('a ping proves the journal knows the secret, without the caller sending it', async () => {
  const { proof } = await (await fetch(`${base}/api/ping?nonce=abc`)).json();
  assert.equal(proof, access.proofOf('abc'));
  assert.notEqual(proof, createAccess(mkdtempSync(join(tmpdir(), 'dj-other-'))).proofOf('abc'));
});
