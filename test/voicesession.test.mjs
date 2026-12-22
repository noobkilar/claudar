import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createVoiceSession } from '../server/voicesession.mjs';

const RULE = '─'.repeat(120);
const PLACEHOLDER = '\u001b[2mTry\u001b[0m \u001b[2m"how"\u001b[0m';
const FOOTER = '  ⏵⏵ auto mode on (shift+tab to cycle)';
const TRUST = ' Quick safety check: Is this a project you trust?\n ❯ No, exit\n   Yes, I trust this folder';

function rig({ hasBin = () => true, settingsLanguage = () => '', voice = true, clears = true, platform = 'linux' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'voice-'));
  const world = { screen: null, text: '', spaces: 0, starts: [], kills: 0, escapes: 0, time: 1_000_000, tick: null };
  const exec = async (cmd, args, options) => {
    const [verb, ...rest] = args.slice(4);
    if (verb === 'new-session') { world.starts.push({ args: rest, options }); world.alive = true; return { stdout: '' }; }
    if (verb === 'kill-server') { if (world.alive) world.kills += 1; world.alive = false; return { stdout: '' }; }
    if (!world.alive) throw new Error('no server running');
    if (verb === 'capture-pane') {
      if (world.screen !== null) return { stdout: world.screen };
      const box = `❯ ${world.text || PLACEHOLDER}`;
      return { stdout: [RULE, box, RULE, world.spaces && voice ? `${FOOTER} listening…` : FOOTER].join('\n') };
    }
    if (rest.includes('Space')) world.spaces += 1;
    if (rest.includes('Escape')) { world.escapes += 1; if (clears) world.text = ''; }
    return { stdout: '' };
  };
  const session = createVoiceSession({
    dir, socket: join(dir, 'run', 'tmux.sock'), exec, has: hasBin, platform, settingsLanguage,
    now: () => world.time,
    sleep: async (ms) => { world.time += ms; },
    every: (fn) => { world.tick = fn; return () => { world.tick = null; }; },
  });
  const run = async (ms, step = 30) => {
    for (let t = 0; t < ms && world.tick; t += step) { world.time += step; await world.tick(); }
  };
  return { session, world, run, dir };
}

test('dictation is unavailable without an audio recorder, except on macOS', async () => {
  const none = rig({ hasBin: (b) => !['parecord', 'pw-record', 'arecord', 'rec'].includes(b) });
  assert.deepEqual(await none.session.status(''), { status: 'unavailable', reason: 'no_recorder' });
  assert.equal(none.world.starts.length, 0);
  const mac = rig({ hasBin: (b) => b === 'tmux' || b === 'claude', platform: 'darwin' });
  assert.notEqual((await mac.session.status('')).reason, 'no_recorder');
  const pipewire = rig({ hasBin: (b) => !['parecord', 'arecord', 'rec'].includes(b) });
  assert.notEqual((await pipewire.session.status('')).reason, 'no_recorder');
});

test('dictation is unavailable without tmux or claude', async () => {
  const noTmux = rig({ hasBin: (b) => b !== 'tmux' });
  assert.deepEqual(await noTmux.session.status(''), { status: 'unavailable', reason: 'no_tmux' });
  const noClaude = rig({ hasBin: (b) => b !== 'claude' });
  assert.deepEqual(await noClaude.session.status(''), { status: 'unavailable', reason: 'no_claude' });
  assert.equal(noTmux.world.starts.length + noClaude.world.starts.length, 0);
});

test('asking the status starts one hidden claude with voice in hold mode, never submitting', async () => {
  const { session, world, dir } = rig();
  assert.deepEqual(await session.status('french'), { status: 'ready', reason: null });
  await session.status('french');
  assert.equal(world.starts.length, 1);
  const { args, options } = world.starts[0];
  assert.equal(options.cwd, dir);
  assert.ok(existsSync(join(dir, 'run')));
  const settings = JSON.parse(args[args.indexOf('--settings') + 1]);
  assert.deepEqual(settings, { language: 'french', voice: { enabled: true, mode: 'hold', autoSubmit: false }, voiceEnabled: true });
  assert.equal(args[args.indexOf('--setting-sources') + 1], 'project');
});

test('the language falls back to the Claude settings, then to the interface, and a change restarts', async () => {
  const fromSettings = rig({ settingsLanguage: () => 'spanish' });
  await fromSettings.session.status('', 'french');
  assert.match(fromSettings.world.starts[0].args.join(' '), /"language":"spanish"/);
  const fromPage = rig();
  await fromPage.session.status('', 'french');
  assert.match(fromPage.world.starts[0].args.join(' '), /"language":"french"/);
  await fromPage.session.status('english', 'french');
  assert.equal(fromPage.world.starts.length, 2);
  assert.equal(fromPage.world.kills, 1);
});

test('a folder that is not trusted says so, then the session is restarted until it is', async () => {
  const { session, world } = rig();
  world.screen = TRUST;
  assert.deepEqual(await session.status(''), { status: 'unavailable', reason: 'folder_not_trusted' });
  assert.equal((await session.start('')).isRecording, false);
  assert.equal(world.spaces, 0);
  world.time += 11_000;
  await session.status('');
  world.screen = null;
  assert.deepEqual(await session.status(''), { status: 'ready', reason: null });
  assert.equal(world.starts.length, 2);
});

test('a screen that never becomes a prompt ends as unknown', async () => {
  const { session, world } = rig();
  world.screen = 'something else';
  assert.deepEqual(await session.status(''), { status: 'starting', reason: null });
  world.time += 31_000;
  assert.deepEqual(await session.status(''), { status: 'unavailable', reason: 'unknown_screen' });
});

test('recording holds Space, reads the box as it fills, and stop returns the settled text and empties it', async () => {
  const { session, world, run } = rig();
  assert.deepEqual(await session.start('french'), { isRecording: true, status: 'ready', reason: null });
  assert.deepEqual(await session.peek(), { text: '', isRecording: true });
  await run(90);
  assert.ok(world.spaces >= 3);
  world.text = 'Dans le fond';
  assert.deepEqual(await session.peek(), { text: 'Dans le fond', isRecording: true });
  assert.deepEqual(await session.stop(), { text: 'Dans le fond' });
  assert.equal(world.escapes, 1);
  assert.equal(world.tick, null);
  assert.deepEqual(await session.peek(), { text: '', isRecording: false });
});

test('a recording nobody reads stops by itself and empties the box', async () => {
  const { session, world, run } = rig();
  await session.start('');
  world.text = 'bonjour';
  await run(17_000, 500);
  assert.equal(world.tick, null);
  assert.equal(world.text, '');
});

test('a session that never listens is reported as not supporting voice', async () => {
  const { session, run } = rig({ voice: false });
  await session.start('');
  await run(5_000, 500);
  assert.deepEqual(await session.status(''), { status: 'unavailable', reason: 'voice_unsupported' });
});

test('a box that will not empty is dropped with its session', async () => {
  const { session, world } = rig({ clears: false });
  await session.start('');
  world.text = 'reste';
  assert.deepEqual(await session.stop(), { text: 'reste' });
  assert.equal(world.alive, false);
});

test('an idle session is killed after 15 minutes, and close kills it', async () => {
  const idle = rig();
  await idle.session.status('');
  idle.world.time += 16 * 60_000;
  await idle.session.sweep();
  assert.equal(idle.world.alive, false);
  const closed = rig();
  await closed.session.status('');
  await closed.session.close();
  assert.equal(closed.world.alive, false);
});

test('a button released before the recording began still ends it', async () => {
  const { session, world } = rig();
  const [started, stopped] = await Promise.all([session.start(''), session.stop()]);
  assert.equal(started.isRecording, true);
  assert.deepEqual(stopped, { text: '' });
  assert.equal(world.tick, null);
});

test('recording is announced only once what is said is captured', async () => {
  const { session, world } = rig();
  await session.status('');
  const askedAt = world.time;
  assert.equal((await session.start('')).isRecording, true);
  assert.ok(world.time - askedAt >= 2000);
});

test('a click after the folder was trusted waits for the new session instead of asking again', async () => {
  const { session, world } = rig();
  world.screen = TRUST;
  await session.status('');
  world.time += 11_000;
  assert.deepEqual(await session.status(''), { status: 'starting', reason: null });
  world.screen = 'loading';
  assert.deepEqual(await session.status(''), { status: 'starting', reason: null });
  world.screen = null;
  assert.equal((await session.start('')).isRecording, true);
});

test('calls made while a session starts share one hidden claude per language', async () => {
  const { session, world } = rig();
  await Promise.all([session.status('french'), session.status('english'), session.status('english')]);
  assert.equal(world.starts.length, 2);
});

test('a second tab cannot take over a recording', async () => {
  const { session } = rig();
  const [first, second] = await Promise.all([session.start(''), session.start('')]);
  assert.equal(first.isRecording, true);
  assert.deepEqual(second, { isRecording: false, status: 'unavailable', reason: 'busy' });
  assert.equal((await session.start('')).reason, 'busy');
});

test('a session that did not listen is tried again a minute later', async () => {
  const { session, world, run } = rig({ voice: false });
  await session.start('');
  await run(5_000, 500);
  world.time += 61_000;
  assert.deepEqual(await session.status(''), { status: 'ready', reason: null });
});
