import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHerdrKeeper, isMainServer } from '../server/herdrkeeper.mjs';

const HOME = '/home/dev';
const MAIN_SOCKET = '/home/dev/.config/herdr/herdr.sock';
const MAIN = { socketPath: MAIN_SOCKET, mainSocket: MAIN_SOCKET, runningServer: () => null, warn: () => {} };

const recorder = () => { const calls = []; return { calls, run: (cmd, args, opts) => { calls.push([cmd, args, opts]); return { on() {}, unref() {} }; } }; };

test('a down herdr is started once per cooldown, as its own systemd unit when there is a user manager', () => {
  const { calls, run } = recorder();
  let at = 1_000_000;
  const keeper = createHerdrKeeper({ run, now: () => at, isSystemd: () => true, ...MAIN });
  assert.equal(keeper.ensure(), true);
  assert.equal(keeper.ensure(), false);
  at += 31_000;
  assert.equal(keeper.ensure(), true);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].slice(0, 2), ['systemd-run', ['--user', '--collect', '--quiet', '--unit=claudar-herdr', '--setenv=PATH', 'herdr', 'server']]);
});

test('without systemd, herdr server is started detached, and a failing start does not throw', () => {
  const { calls, run } = recorder();
  createHerdrKeeper({ run, isSystemd: () => false, ...MAIN }).ensure();
  assert.deepEqual(calls[0], ['herdr', ['server'], { detached: true, stdio: 'ignore' }]);
  assert.equal(createHerdrKeeper({ run: () => { throw new Error('ENOENT'); }, isSystemd: () => false, ...MAIN }).ensure(), false);
});

test('the hub reports herdr down so Claudar can start it', async () => {
  const { createHub } = await import('../server/hub.mjs');
  let downs = 0;
  const herdr = { snapshot: async () => { throw Object.assign(new Error('x'), { code: 'unavailable' }); } };
  const hub = createHub({ herdr, root: '/nonexistent', onHerdrDown: () => { downs += 1; } });
  await hub.poll();
  assert.equal(downs, 1);
});

test('a herdr on another socket is never started: it would restore the main sessions a second time', () => {
  const { calls, run } = recorder();
  assert.equal(createHerdrKeeper({ run, ...MAIN, socketPath: '/home/dev/.config/herdr/sessions/try/herdr.sock' }).ensure(), false);
  assert.deepEqual(calls, []);
});

test('no second herdr is started while the main one is alive but out of reach', () => {
  const { calls, run } = recorder();
  const warnings = [];
  assert.equal(createHerdrKeeper({ run, ...MAIN, runningServer: () => 42, warn: (text) => warnings.push(text) }).ensure(), false);
  assert.deepEqual(calls, []);
  assert.match(warnings[0], /42/);
});

test('the main server is told from a named one, a test one and a herdr client', () => {
  const is = (argv, env = {}) => isMainServer({ argv, env: { HOME, ...env } }, { home: HOME, mainSocket: MAIN_SOCKET });
  assert.equal(is(['/home/dev/.local/bin/herdr', 'server']), true);
  assert.equal(is(['herdr', 'server'], { HERDR_SOCKET_PATH: MAIN_SOCKET }), true);
  assert.equal(is(['herdr', 'server'], { HERDR_SOCKET_PATH: '/tmp/x.sock' }), false);
  assert.equal(is(['herdr', 'server'], { HERDR_SESSION: 'try' }), false);
  assert.equal(is(['herdr', '--session', 'try', 'server']), false);
  assert.equal(is(['herdr', 'server'], { HOME: '/tmp/h' }), false);
  assert.equal(is(['herdr', 'server', 'stop']), false);
  assert.equal(is(['herdr']), false);
});
