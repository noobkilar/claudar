import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createRun } from '../server/run.mjs';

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
const SETUP = ['bash', 'scripts/setup.sh', '--yes'];
const tick = () => new Promise((r) => setImmediate(r));

test('one run at a time: a second start returns the running one', async () => {
  const { spawn, calls } = fakeSpawn();
  const run = createRun({ spawn, command: SETUP, cwd: '/c', askpass: '/a', env: {} });
  const first = run.start();
  const second = run.start();
  assert.equal(calls.length, 1);
  assert.equal(first.startedAt, second.startedAt);
  assert.deepEqual([calls[0].cmd, calls[0].args, calls[0].opts.cwd, calls[0].opts.env.SUDO_ASKPASS], ['bash', ['scripts/setup.sh', '--yes'], '/c', '/a']);
  assert.equal(run.state().state, 'running');
  calls[0].child.emit('close', 0);
  assert.equal(run.state().state, 'succeeded');
  run.start();
  assert.equal(calls.length, 2);
});

test('a failure keeps the exit code and the last non-empty stderr line', async () => {
  const { spawn, calls } = fakeSpawn();
  const run = createRun({ spawn, command: SETUP, cwd: '/c', askpass: '/a', env: {} });
  run.start();
  calls[0].child.stderr.write('warn: one\nfatal: no network\n\n');
  await tick();
  calls[0].child.emit('close', 2);
  assert.deepEqual([run.state().state, run.state().exitCode, run.state().lastError], ['failed', 2, 'fatal: no network']);
});

test('the log keeps the last 400 lines and pages by line index', async () => {
  const { spawn, calls } = fakeSpawn();
  const run = createRun({ spawn, command: SETUP, cwd: '/c', askpass: '/a', env: {} });
  run.start();
  calls[0].child.stdout.write(Array.from({ length: 450 }, (_, i) => `l${i}`).join('\n') + '\n');
  await tick();
  const all = run.log(0);
  assert.equal(all.lines.length, 400);
  assert.deepEqual([all.lines[0], all.next], ['l50', 450]);
  assert.deepEqual(run.log(448), { lines: ['l448', 'l449'], next: 450 });
  assert.deepEqual(run.log(450), { lines: [], next: 450 });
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
