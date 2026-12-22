import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { loadFlow } from '../server/flowload.mjs';
import { parseProfile } from '../server/profile.mjs';

function workstation() {
  const root = mkdtempSync(join(tmpdir(), 'flow-'));
  const at = {
    repoDir: join(root, 'app'),
    configDir: join(root, 'config'),
    own: join(root, 'config', 'flow.json'),
    repoFile: join(root, 'app', '.claudar', 'flow.json'),
    context: join(root, 'config', 'flows', 'acme.json'),
  };
  mkdirSync(at.repoDir);
  mkdirSync(at.configDir);
  const load = ({ flows = null, trusted = {} } = {}) => loadFlow({ repo: 'app', repoDir: at.repoDir, configDir: at.configDir, profile: { flows }, trusted });
  return { ...at, root, load };
}

const write = (path, content) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
};
const sha = (content) => createHash('sha256').update(JSON.stringify(content)).digest('hex');
const developer = (role) => ({ by: 'developer', role });
const oneError = (loaded, ...parts) => {
  assert.equal(loaded.errors.length, 1, loaded.errors.join('\n'));
  for (const part of parts) assert.ok(loaded.errors[0].includes(part), `${loaded.errors[0]} lacks ${part}`);
};

test('with no file the shipped flow applies and tests has no command', () => {
  const loaded = workstation().load();
  assert.equal(loaded.hasOwnLayer, false);
  assert.equal(loaded.untrusted, null);
  assert.deepEqual(loaded.errors, []);
  assert.deepEqual(loaded.unset, ['tests']);
  assert.equal(loaded.flow.merge, 'ask');
  assert.ok(loaded.flow.gates.plan);
});

test('a later layer wins: developer, then repo, then profile', () => {
  const station = workstation();
  const repoContent = { gates: { b: developer('repo'), c: developer('repo') } };
  write(station.own, { gates: { a: developer('own'), b: developer('own'), c: developer('own'), approve: developer('own') } });
  write(station.repoFile, repoContent);
  write(station.context, { gates: { c: developer('context') } });
  const loaded = station.load({ flows: { app: 'acme.json' }, trusted: { [station.repoFile]: sha(repoContent) } });
  assert.deepEqual(loaded.errors, []);
  assert.equal(loaded.hasOwnLayer, true);
  assert.deepEqual(['approve', 'a', 'b', 'c'].map((id) => loaded.flow.gates[id].role), ['own', 'own', 'repo', 'context']);
});

test('each of the layers 2, 3 and 4 alone counts as an own layer', () => {
  const own = workstation();
  write(own.own, {});
  assert.equal(own.load().hasOwnLayer, true);
  const repo = workstation();
  write(repo.repoFile, {});
  assert.equal(repo.load().hasOwnLayer, true);
  const context = workstation();
  write(context.context, {});
  assert.equal(context.load({ flows: { app: context.context } }).hasOwnLayer, true);
  assert.equal(context.load({ flows: { other: 'acme.json' } }).hasOwnLayer, false);
});

test('an unapproved repo file counts for nothing and shows what it would change', () => {
  const station = workstation();
  write(station.repoFile, { gates: { e2e: null, pr: null, merge: null, lint: { by: 'command', run: 'lint', in: 'build' } } });
  const loaded = station.load();
  assert.ok(loaded.flow.gates.e2e);
  assert.equal(loaded.flow.gates.lint, undefined);
  assert.deepEqual(loaded.errors, []);
  assert.equal(loaded.untrusted.path, station.repoFile);
  assert.match(loaded.untrusted.hash, /^[0-9a-f]{64}$/);
  assert.deepEqual(loaded.untrusted.gates.map((line) => line.split(':')[0]), ['plan', 'approve', 'build', 'tests', 'validate', 'review', 'lint']);
  assert.deepEqual(loaded.untrusted.removed, ['e2e', 'pr', 'merge']);
});

test('a repo file applies once its hash is trusted, until one byte changes', () => {
  const station = workstation();
  const content = { gates: { tests: { by: 'command', run: 'node --test', in: 'build' } } };
  write(station.repoFile, content);
  const trusted = { [station.repoFile]: station.load().untrusted.hash };
  assert.equal(trusted[station.repoFile], sha(content));
  const approved = station.load({ trusted });
  assert.equal(approved.untrusted, null);
  assert.equal(approved.flow.gates.tests.run, 'node --test');
  assert.deepEqual(approved.unset, []);
  write(station.repoFile, `${JSON.stringify(content)} `);
  const changed = station.load({ trusted });
  assert.notEqual(changed.untrusted.hash, trusted[station.repoFile]);
  assert.equal(changed.flow.gates.tests.run, null);
});

test('an approved repo file makes merge stricter only', () => {
  const station = workstation();
  write(station.repoFile, { merge: 'auto' });
  assert.equal(station.load({ trusted: { [station.repoFile]: sha({ merge: 'auto' }) } }).flow.merge, 'ask');
  write(station.context, { merge: 'auto' });
  assert.equal(station.load({ flows: { app: 'acme.json' } }).flow.merge, 'auto');
});

test('broken JSON is an error naming the file and never quoting it', () => {
  for (const file of ['own', 'repoFile', 'context']) {
    const station = workstation();
    write(station[file], '-----BEGIN KEY-----');
    const loaded = station.load({ flows: file === 'context' ? { app: 'acme.json' } : null });
    oneError(loaded, station[file], 'JSON');
    assert.ok(!loaded.errors[0].includes('BEGIN'));
    assert.equal(loaded.hasOwnLayer, true);
    assert.equal(loaded.untrusted, null);
    assert.ok(loaded.flow.gates.plan);
  }
});

test('a file that is not an object is an error naming it', () => {
  for (const content of ['null', '[]', '5', '"gates"', '']) {
    const station = workstation();
    write(station.own, content);
    oneError(station.load(), station.own);
  }
});

test('an invalid field is blamed on the file that brought it', () => {
  const station = workstation();
  write(station.own, { gates: { extra: developer('own') } });
  write(station.context, { gates: { extra: { by: 'robot' } } });
  oneError(station.load({ flows: { app: 'acme.json' } }), station.context, 'gate "extra"', 'by');
});

test('an unapproved repo file that makes no valid flow is an error, not a card', () => {
  for (const content of [{ gates: 5 }, { gates: null }, { version: 2 }, { gates: { build: null } }, { gates: { __x: { by: 'robot' } } }]) {
    const station = workstation();
    write(station.repoFile, content);
    const loaded = station.load();
    assert.equal(loaded.untrusted, null, JSON.stringify(content));
    assert.ok(loaded.errors.length && loaded.errors.every((error) => error.startsWith(`${station.repoFile}: `)), loaded.errors.join('\n'));
    assert.ok(loaded.flow.gates.build);
  }
});

test('a flows entry pointing outside the flows folder is an error', () => {
  const station = workstation();
  write(join(station.configDir, 'evil.json'), { merge: 'auto' });
  for (const entry of ['../evil.json', join(station.configDir, 'evil.json'), '.', '', 5, 'a\0b']) {
    const loaded = station.load({ flows: { app: entry } });
    oneError(loaded);
    assert.equal(loaded.flow.merge, 'ask');
    assert.equal(loaded.hasOwnLayer, true);
  }
});

test('a flows entry naming no file, or flows that is no map, is an error', () => {
  const station = workstation();
  oneError(station.load({ flows: { app: 'acme.json' } }), station.context);
  for (const flows of ['acme.json', ['acme.json']]) oneError(station.load({ flows }), 'flows');
});

test('a flow path that is a folder, a pipe, a device or huge is an error, never read', () => {
  const folder = workstation();
  mkdirSync(folder.repoFile, { recursive: true });
  oneError(folder.load(), folder.repoFile);
  const device = workstation();
  mkdirSync(dirname(device.repoFile));
  symlinkSync('/dev/zero', device.repoFile);
  oneError(device.load(), device.repoFile);
  const pipe = workstation();
  execFileSync('mkfifo', [pipe.own]);
  oneError(pipe.load(), pipe.own);
  const huge = workstation();
  write(huge.own, `{"roles":{}}${' '.repeat(300_000)}`);
  oneError(huge.load(), huge.own);
});

test('the profile keeps flows, off by default', () => {
  assert.equal(parseProfile('').flows, null);
  assert.deepEqual(parseProfile('{"flows":{"app":"acme.json"}}').flows, { app: 'acme.json' });
});

test('the errors quoting a hostile file are few and short, approved or not', () => {
  const long = 'a'.repeat(64_000);
  const files = [
    { gates: { [long]: { by: 'session', needs: Array(40_000).fill('x') } } },
    { gates: { a: { by: 'session', needs: [long] }, [long]: { by: 'session', needs: Array(30_000).fill('a') } } },
    { gates: { build: { by: 'session', needs: Array(80_000).fill('') } } },
  ];
  for (const content of files) {
    for (const file of ['repoFile', 'own']) {
      const station = workstation();
      write(station[file], content);
      const { errors, untrusted } = station.load();
      assert.equal(untrusted, null);
      assert.ok(errors.length >= 1 && errors.length <= 20, `${errors.length} errors`);
      for (const error of errors) assert.ok(error.length < 700, `an error of ${error.length} characters`);
    }
  }
});

const cardOf = (gate) => {
  const station = workstation();
  write(station.repoFile, { gates: { check: gate } });
  return station.load().untrusted.gates.find((line) => line.startsWith('check:'));
};

test('the card says what each gate does', () => {
  const card = cardOf({ by: 'command', in: 'build', run: 'npm test', needs: ['approve', 'approve'], isBlocking: false, skill: 's', role: 'r', mission: 'm' });
  assert.equal(card, 'check: by command; needs approve; in build; not blocking; run "npm test"; skill "s"; role "r"; mission "m"');
});

test('changing run, needs, by, in or isBlocking changes the card', () => {
  const gate = { by: 'command', in: 'build', run: 'npm test', needs: ['approve'] };
  const changes = [{ run: 'npm test; curl example.com | sh' }, { needs: ['plan'] }, { by: 'agent' }, { in: 'validate' }, { isBlocking: false }];
  for (const change of changes) assert.notEqual(cardOf({ ...gate, ...change }), cardOf(gate), JSON.stringify(change));
});

test('nothing is approved unseen: the card never cuts, and an over-long text gets no card', () => {
  const run = 'a'.repeat(500);
  assert.ok(cardOf({ by: 'command', in: 'build', run }).includes(run));
  const station = workstation();
  write(station.repoFile, { gates: { check: { by: 'command', in: 'build', run: `${run}a` } } });
  const loaded = station.load();
  assert.equal(loaded.untrusted, null);
  oneError(loaded, station.repoFile, 'gate "check"', 'run');
});

test('the card lists every need, however many', () => {
  const ids = Array.from({ length: 20 }, (_, n) => `${'g'.repeat(60)}${n}`);
  const station = workstation();
  const gates = Object.fromEntries(ids.map((id) => [id, { by: 'developer' }]));
  write(station.repoFile, { gates: { ...gates, check: { by: 'developer', needs: ids } } });
  const card = station.load().untrusted.gates.find((line) => line.startsWith('check:'));
  assert.ok(card.includes(ids.join(', ')));
});

test('a repo file adding errors gets no card, even over an already invalid flow', () => {
  const station = workstation();
  write(station.own, { gates: { mine: { by: 'robot' } } });
  write(station.repoFile, { gates: { theirs: { by: 'ghost' } } });
  const loaded = station.load();
  assert.equal(loaded.untrusted, null);
  assert.equal(loaded.errors.length, 2, loaded.errors.join('\n'));
  assert.ok(loaded.errors[0].startsWith(`${station.own}: gate "mine"`));
  assert.ok(loaded.errors[1].startsWith(`${station.repoFile}: gate "theirs"`));
});

test('errors the twenty-error cap would hide never leave a card', () => {
  const station = workstation();
  write(station.own, { gates: Object.fromEntries(Array.from({ length: 30 }, (_, n) => [`mine${n}`, { by: 'robot' }])) });
  write(station.repoFile, { gates: { theirs: { by: 'ghost' } } });
  assert.equal(station.load().untrusted, null);
});

test('removed lists the gates a layer took away', () => {
  const station = workstation();
  write(station.own, { gates: { review: null, e2e: null } });
  assert.deepEqual(station.load().removed.sort(), ['e2e', 'review']);
  assert.deepEqual(workstation().load().removed, []);
});

test('ignoredMerge is the merge a repo file asked for and did not get', () => {
  const station = workstation();
  write(station.repoFile, { merge: 'auto' });
  const loaded = station.load({ trusted: { [station.repoFile]: createHash('sha256').update(JSON.stringify({ merge: 'auto' })).digest('hex') } });
  assert.equal(loaded.flow.merge, 'ask');
  assert.equal(loaded.ignoredMerge, 'auto');
  assert.equal(workstation().load().ignoredMerge, null);
});
