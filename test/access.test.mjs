import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAccess } from '../server/access.mjs';

const SECRET = 'a'.repeat(64);
const dir = () => mkdtempSync(join(tmpdir(), 'claudar-access-'));
const cookieOf = (setCookie) => setCookie.split(';')[0];

test('the code is made once, readable by the owner only', () => {
  const stateDir = dir();
  createAccess({ stateDir, secret: SECRET });
  const code = readFileSync(join(stateDir, 'access-code'), 'utf8').trim();
  assert.match(code, /^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  assert.equal(statSync(join(stateDir, 'access-code')).mode & 0o777, 0o600);
  createAccess({ stateDir, secret: SECRET });
  assert.equal(readFileSync(join(stateDir, 'access-code'), 'utf8').trim(), code);
});

test('the code is taken however it was typed, and only it', () => {
  const stateDir = dir();
  const access = createAccess({ stateDir, secret: SECRET });
  const code = readFileSync(join(stateDir, 'access-code'), 'utf8').trim();
  assert.equal(access.isCode(` ${code.toLowerCase().replaceAll('-', ' ')} `), true);
  for (const wrong of ['', code.slice(0, -1), `${code}A`, null]) assert.equal(access.isCode(wrong), false, String(wrong));
});

test('input of another byte length is refused, not thrown on', () => {
  const access = createAccess({ stateDir: dir(), secret: SECRET });
  assert.equal(access.isCode('é'.repeat(12)), false);
  assert.equal(access.hasCookie(`claudar_access=${'é'.repeat(64)}`), false);
});

test('a browser is known by its cookie, which dies with the code', () => {
  const access = createAccess({ stateDir: dir(), secret: SECRET });
  const set = access.setCookie();
  assert.match(set, /; Path=\/; Max-Age=\d+; HttpOnly; SameSite=Lax$/);
  assert.equal(access.hasCookie(`other=1; ${cookieOf(set)}`), true);
  assert.equal(access.hasCookie(undefined), false);
  assert.equal(access.hasCookie('claudar_access=nope'), false);
  assert.equal(createAccess({ stateDir: dir(), secret: SECRET }).hasCookie(cookieOf(set)), false);
});
