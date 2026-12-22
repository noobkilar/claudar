import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPickedFolders, pickFolder, PICKERS } from '../server/folderpick.mjs';

const execWith = (outcomes) => { const calls = []; const exec = async (file, args, options) => { calls.push([file, args, options]); const o = outcomes[file]; if (o instanceof Error) throw o; return { stdout: o ?? '' }; }; return { calls, exec }; };
const missing = () => Object.assign(new Error('not found'), { code: 'ENOENT' });

test('the first dialog the desktop has answers, with no shell and the start folder as data', async () => {
  const { calls, exec } = execWith({ zenity: missing(), kdialog: '/home/dev/work\n' });
  assert.deepEqual(await pickFolder({ start: '/home/dev', platform: 'linux', exec, env: { DISPLAY: ':0' } }), { path: '/home/dev/work' });
  assert.deepEqual(calls.map((c) => c[0]), ['zenity', 'kdialog']);
  assert.ok(calls[0][1].includes('--filename=/home/dev/'));
});

test('a closed dialog is a cancel, no dialog at all is unavailable', async () => {
  const closed = Object.assign(new Error('closed'), { code: 1, stderr: '' });
  assert.deepEqual(await pickFolder({ start: '/h', platform: 'linux', exec: execWith({ zenity: closed }).exec, env: { DISPLAY: ':0' } }), { isCancelled: true });
  assert.deepEqual(await pickFolder({ start: '/h', platform: 'linux', exec: execWith({ zenity: missing(), kdialog: missing() }).exec, env: { DISPLAY: ':0' } }), { isUnavailable: true });
  assert.deepEqual(await pickFolder({ start: '/h', platform: 'freebsd', exec: execWith({}).exec }), { isUnavailable: true });
});

test('macOS and Windows each have their own dialog', () => {
  assert.equal(PICKERS.darwin('/Users/a')[0][0], 'osascript');
  assert.equal(PICKERS.darwin('/Users/a')[0][1].at(-1), '/Users/a');
  assert.equal(PICKERS.win32()[0][0], 'powershell.exe');
});

test('a picked folder outside home is good once, for that folder only', () => {
  const dir = mkdtempSync(join(tmpdir(), 'picked-'));
  mkdirSync(join(dir, 'a'));
  let at = 1000;
  const picked = createPickedFolders({ now: () => at });
  assert.equal(picked.take(dir), false, 'nothing was picked');
  assert.ok(picked.remember(dir));
  assert.equal(picked.take(join(dir, 'a')), false, 'another folder');
  assert.equal(picked.take(dir), true);
  assert.equal(picked.take(dir), false, 'once');
  picked.remember(dir);
  at += 6 * 60_000;
  assert.equal(picked.take(dir), false, 'after five minutes');
});
