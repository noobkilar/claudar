import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createSecrets } from '../server/secrets.mjs';

const setup = () => {
  const home = mkdtempSync(join(tmpdir(), 'secrets-'));
  const events = [];
  return { home, events, secrets: createSecrets({ home, broadcast: (name, data) => events.push([name, data]) }) };
};

test('a file secret goes straight to its file, mode 600; the list never carries a value', async () => {
  const { home, events, secrets } = setup();
  const dest = join(home, 'gitlab-token.env');
  const asked = secrets.ask({ kind: 'file', label: 'GitLab token', dest, sessionId: 's1' });
  const [pending] = secrets.pending();
  assert.equal(pending.label, 'GitLab token');
  assert.equal(pending.dest, dest);
  assert.ok(!JSON.stringify(events).includes('glpat'));
  secrets.answer(pending.id, 'glpat-secret');
  assert.deepEqual(await asked, { status: 'written' });
  assert.equal(readFileSync(dest, 'utf8'), 'glpat-secret');
  assert.equal(statSync(dest).mode & 0o777, 0o600);
  assert.equal(secrets.pending().length, 0);
});

test('an empty answer or a cancel keeps the file that was there', async () => {
  const { home, secrets } = setup();
  const dest = join(home, 'x.env');
  writeFileSync(dest, 'old');
  const a = secrets.ask({ kind: 'file', label: 'x', dest });
  secrets.answer(secrets.pending()[0].id, '');
  assert.deepEqual(await a, { status: 'cancelled' });
  const b = secrets.ask({ kind: 'file', label: 'x', dest });
  secrets.cancel(secrets.pending()[0].id);
  assert.deepEqual(await b, { status: 'cancelled' });
  assert.equal(readFileSync(dest, 'utf8'), 'old');
});

test('a destination outside the home, relative, or a directory is refused before anything is asked', () => {
  const { home, secrets } = setup();
  assert.throws(() => secrets.ask({ kind: 'file', label: 'x', dest: '/etc/passwd' }), /outside/);
  assert.throws(() => secrets.ask({ kind: 'file', label: 'x', dest: 'rel.env' }), /absolute/);
  assert.throws(() => secrets.ask({ kind: 'file', label: 'x', dest: join(home, '..', 'evil') }), /outside/);
  mkdirSync(join(home, 'dir'));
  assert.throws(() => secrets.ask({ kind: 'file', label: 'x', dest: join(home, 'dir') }), /directory/);
  assert.throws(() => secrets.ask({ kind: 'file', label: 'x', dest: join(home, 'missing', 'f') }), /folder/);
  assert.equal(secrets.pending().length, 0);
});

test('a sudo password is handed back to the askpass, never written', async () => {
  const { home, secrets } = setup();
  const asked = secrets.ask({ kind: 'sudo', label: '[sudo] password for dev:' });
  secrets.answer(secrets.pending()[0].id, 'hunter2');
  assert.deepEqual(await asked, { status: 'ok', value: 'hunter2' });
  assert.equal(existsSync(join(home, 'hunter2')), false);
});

test('an unanswered ask times out as cancelled', async () => {
  const { home } = setup();
  const secrets = createSecrets({ home, broadcast: () => {}, timeoutMs: 20 });
  assert.deepEqual(await secrets.ask({ kind: 'sudo', label: 'p' }), { status: 'cancelled' });
});
