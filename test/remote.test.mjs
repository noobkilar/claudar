import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keysToDisconnect, setRemote } from '../server/remote.mjs';

const PANEL = `  Remote Control

  This session is available in the Claude mobile app and at https://claude.ai/code/session_x.

    Disconnect this session
    Show QR code   Scan with your phone to open this session
  ❯ Continue

  ↑/↓ to navigate · Enter to select · Esc to close`;

test('keysToDisconnect walks from the cursor up to "Disconnect this session"', () => {
  assert.deepEqual(keysToDisconnect(PANEL), ['Up', 'Up', 'Enter']);
  assert.deepEqual(keysToDisconnect(PANEL.replace('    Disconnect this session', '  ❯ Disconnect this session').replace('  ❯ Continue', '    Continue')), ['Enter']);
  assert.equal(keysToDisconnect('❯ nothing here'), null);
});

test('setRemote on types /remote-control; off picks Disconnect in the panel, or closes it and fails', async () => {
  const calls = [];
  const herdr = (screen) => ({ prompt: async (p, t) => calls.push(['prompt', t]), sendKeys: async (p, k) => calls.push(['keys', k]), read: async () => screen });
  await setRemote(herdr(''), 'p', true, { pollMs: 1, tries: 1 });
  await setRemote(herdr(PANEL), 'p', false, { pollMs: 1, tries: 1 });
  assert.deepEqual(calls, [['prompt', '/remote-control'], ['prompt', '/remote-control'], ['keys', ['Up', 'Up', 'Enter']]]);
  calls.length = 0;
  await assert.rejects(setRemote(herdr('something else'), 'p', false, { pollMs: 1, tries: 2 }), /panel/);
  assert.deepEqual(calls.at(-1), ['keys', ['Escape']]);
});

test('keysToDisconnect refuses a cursor above the option, and ignores an older menu higher on screen', () => {
  const below = PANEL.replace('    Disconnect this session', '  ❯ Show nothing').replace('    Show QR code', '    Disconnect this session').replace('  ❯ Continue', '    Continue');
  assert.equal(keysToDisconnect(below), null);
  assert.deepEqual(keysToDisconnect(`  ❯ 1. Yes\n${PANEL}`), ['Up', 'Up', 'Enter']);
});
