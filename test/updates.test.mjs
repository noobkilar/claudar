import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { behindCountOf, readUpdateStatus, createUpdater, createRun } from '../server/updates.mjs';

test('due only when the latest build is ahead of the installed one', () => {
  assert.equal(behindCountOf({ seq: 133 }, { seq: 139 }), 6);
  assert.equal(behindCountOf({ seq: 139 }, { seq: 139 }), 0);
  assert.equal(behindCountOf({ seq: 140 }, { seq: 139 }), 0);
  assert.equal(behindCountOf(null, { seq: 139 }), 0);
  assert.equal(behindCountOf({ seq: 133 }, null), 0);
});

test('the status reads the install record and caches the engine for ten minutes', async () => {
  let runs = 0;
  let now = 0;
  const status = readUpdateStatus({
    readInstalled: () => ({ global: '1.32.101', seq: 133 }),
    runEngine: async () => { runs++; return { build: '1.32.107', seq: 139 }; },
    now: () => now,
  });
  assert.deepEqual(await status.read(), { installed: { build: '1.32.101', seq: 133 }, latest: { build: '1.32.107', seq: 139 }, behindCount: 6 });
  now = 9 * 60_000;
  await status.read();
  assert.equal(runs, 1);
  now = 11 * 60_000;
  await status.read();
  assert.equal(runs, 2);
  await status.read({ force: true });
  assert.equal(runs, 3);
});

const fakeSpawn = () => {
  const calls = [];
  const spawn = (cmd, args, opts) => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    calls.push({ cmd, args, opts, child });
    return child;
  };
  return { spawn, calls };
};
const tick = () => new Promise((r) => setImmediate(r));

test('one run at a time: a second start returns the running one', async () => {
  const { spawn, calls } = fakeSpawn();
  const updater = createUpdater({ spawn, composeDir: '/c', askpass: '/a', env: {} });
  const first = updater.start();
  const second = updater.start();
  assert.equal(calls.length, 1);
  assert.equal(first.startedAt, second.startedAt);
  assert.deepEqual([calls[0].cmd, calls[0].args, calls[0].opts.cwd, calls[0].opts.env.SUDO_ASKPASS], ['bash', ['scripts/setup.sh', '--yes'], '/c', '/a']);
  assert.equal(updater.state().state, 'running');
  calls[0].child.emit('close', 0);
  assert.equal(updater.state().state, 'succeeded');
  updater.start();
  assert.equal(calls.length, 2);
});

test('a failure keeps the exit code and the last non-empty stderr line', async () => {
  const { spawn, calls } = fakeSpawn();
  const updater = createUpdater({ spawn, composeDir: '/c', askpass: '/a', env: {} });
  updater.start();
  calls[0].child.stderr.write('warn: one\nfatal: no network\n\n');
  await tick();
  calls[0].child.emit('close', 2);
  assert.deepEqual([updater.state().state, updater.state().exitCode, updater.state().lastError], ['failed', 2, 'fatal: no network']);
});

test('the log keeps the last 400 lines and pages by line index', async () => {
  const { spawn, calls } = fakeSpawn();
  const updater = createUpdater({ spawn, composeDir: '/c', askpass: '/a', env: {} });
  updater.start();
  calls[0].child.stdout.write(Array.from({ length: 450 }, (_, i) => `l${i}`).join('\n') + '\n');
  await tick();
  const all = updater.log(0);
  assert.equal(all.lines.length, 400);
  assert.deepEqual([all.lines[0], all.next], ['l50', 450]);
  assert.deepEqual(updater.log(448), { lines: ['l448', 'l449'], next: 450 });
  assert.deepEqual(updater.log(450), { lines: [], next: 450 });
});

test('a relaunch notice says the session is stale, and on which build it runs', async () => {
  const { relaunchNoticeOf } = await import('../web/format.js');
  assert.deepEqual(relaunchNoticeOf([{ mod: 'layer-build', text: 'Cette session tourne sur le build 1.32.101, le poste est au 1.32.107 : tape /relaunch.' }]), { isStale: true, sessionBuild: '1.32.101' });
  assert.deepEqual(relaunchNoticeOf([{ mod: 'layer-build', text: "api : la couche Claude a changé depuis l'ouverture (1.3.0 → 1.6.0) : tape /relaunch." }]), { isStale: true, sessionBuild: '1.3.0' });
  assert.deepEqual(relaunchNoticeOf([{ mod: 'layer-build', text: 'Couche Claude en retard : bash acme/scripts/setup.sh' }]), { isStale: false, sessionBuild: null });
  assert.deepEqual(relaunchNoticeOf([]), { isStale: false, sessionBuild: null });
});

test('a run takes any command, without a shell, and tells when it starts and ends', () => {
  const { spawn, calls } = fakeSpawn();
  let changes = 0;
  const run = createRun({ spawn, command: ['git', 'pull', '--ff-only', 'a b; rm x'], cwd: '/repo', askpass: '/a', env: { X: '1' }, onChange: () => changes++ });
  run.start();
  assert.deepEqual([calls[0].cmd, calls[0].args, calls[0].opts.cwd, calls[0].opts.shell], ['git', ['pull', '--ff-only', 'a b; rm x'], '/repo', undefined]);
  assert.deepEqual(calls[0].opts.env, { X: '1', SUDO_ASKPASS: '/a' });
  calls[0].child.emit('close', 1);
  assert.deepEqual([run.state().state, run.state().exitCode, changes >= 2], ['failed', 1, true]);
});
