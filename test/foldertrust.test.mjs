import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFolderTrust } from '../server/foldertrust.mjs';

const RULE = '─'.repeat(120);
const READY = [RULE, '❯ ', RULE, '  ⏵⏵ auto mode on'].join('\n');
const dialogFor = (path, isYes = false) => [RULE, ' Trust this folder?', '', ` ${path}`, '', isYes ? '   No, exit' : ' ❯ No, exit', isYes ? ' ❯ Yes, I trust this folder' : '   Yes, I trust this folder', '', ' enter to confirm · esc to cancel'].join('\n');

function rig({ screens, home = '/home/x' }) {
  const world = { typed: [], started: [], isAlive: false, time: 0 };
  let read = 0;
  const exec = async (cmd, args) => {
    const [verb, ...rest] = args.slice(4);
    if (verb === 'new-session') { world.isAlive = true; world.started.push(rest); read = 0; return { stdout: '' }; }
    if (verb === 'kill-server') { world.isAlive = false; return { stdout: '' }; }
    if (!world.isAlive) throw new Error('no server running');
    if (verb === 'send-keys') { world.typed.push(rest.slice(2)); return { stdout: '' }; }
    const screen = screens[Math.min(read++, screens.length - 1)];
    if (screen === null) throw new Error('no server running');
    return { stdout: screen };
  };
  const socket = join(mkdtempSync(join(tmpdir(), 'trust-')), 'run', 'tmux.sock');
  return { world, folder: createFolderTrust({ socket, exec, home, now: () => world.time, sleep: async (ms) => { world.time += ms; } }) };
}

test('the question about the chosen folder is answered, a dropped key sent again, and nothing is left running', async () => {
  const { world, folder } = rig({ screens: ['', dialogFor('/srv/app'), dialogFor('/srv/app'), dialogFor('/srv/app', true), READY] });
  assert.equal(await folder.trust('/srv/app'), true);
  assert.deepEqual(world.typed, [['Down'], ['Down'], ['Enter']]);
  assert.equal(world.isAlive, false);
  assert.ok(world.started[0].includes('{"disableAllHooks":true}'));
});

test('a folder already trusted gets no key', async () => {
  const { world, folder } = rig({ screens: ['', READY] });
  assert.equal(await folder.trust('/srv/app'), true);
  assert.deepEqual(world.typed, []);
});

test('a question about another folder, an unknown screen, a dead Claude and the home folder are left alone', async () => {
  for (const [screens, dir] of [[[dialogFor('/srv')], '/srv/app'], [[dialogFor('/srv', true)], '/srv/app'], [['Select login method'], '/srv/app'], [[null], '/srv/app'], [[dialogFor('/home/x')], '/home/x']]) {
    const { world, folder } = rig({ screens });
    assert.equal(await folder.trust(dir), false);
    assert.deepEqual(world.typed, []);
    assert.equal(world.isAlive, false);
  }
});

test('a session in the folder waits for the answer, one elsewhere does not', async () => {
  const { folder } = rig({ screens: [dialogFor('/srv/app'), dialogFor('/srv/app', true), READY] });
  const order = [];
  const trusting = folder.trust('/srv/app').then(() => order.push('trusted'));
  await folder.settled('/srv/other');
  order.push('other');
  await folder.settled('/srv/app');
  await trusting;
  assert.deepEqual(order, ['other', 'trusted']);
});
