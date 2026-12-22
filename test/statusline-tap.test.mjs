import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readStatus } from '../server/limits.mjs';

const TAP = join(dirname(fileURLToPath(import.meta.url)), '../bin/claudar-statusline-tap');
const SID = '29e6dcaa-e9ea-4353-b546-723de79b93ef';

test('the tap keeps what Claudar needs to know the tokens in context and the session\'s compaction window', (t) => {
  const runtime = mkdtempSync(join(tmpdir(), 'tap-'));
  t.after(() => rmSync(runtime, { recursive: true, force: true }));
  const input = { session_id: SID, model: { display_name: 'Opus' }, context_window: { used_percentage: 60, context_window_size: 1_000_000, total_input_tokens: 240_652, current_usage: { input_tokens: 2, output_tokens: 2, cache_creation_input_tokens: 722, cache_read_input_tokens: 239_928 } } };
  execFileSync('bash', [TAP], { input: JSON.stringify(input), env: { ...process.env, XDG_RUNTIME_DIR: runtime, CLAUDAR_STATUSLINE_REPLAY: '' } });
  const context = readStatus(join(runtime, 'claudar/status')).contextBySession[SID];
  assert.equal(context.used, 240_652);
  assert.equal(context.compactWindow, 400_000);
});

test('the tap marks a session that carries Claudar\'s environment marker, and only that one', (t) => {
  const runtime = mkdtempSync(join(tmpdir(), 'tap-'));
  t.after(() => rmSync(runtime, { recursive: true, force: true }));
  const run = (marker) => {
    execFileSync('bash', [TAP], { input: JSON.stringify({ session_id: SID }), env: { ...process.env, XDG_RUNTIME_DIR: runtime, CLAUDAR_STATUSLINE_REPLAY: '', CLAUDAR_SESSION: marker } });
    return readStatus(join(runtime, 'claudar/status')).markedSessions.has(SID);
  };
  assert.equal(run('1'), true);
  assert.equal(run(''), false, 'the same session resumed by hand is outside');
});

test('the tap says which herdr pane the reading was made in', (t) => {
  const runtime = mkdtempSync(join(tmpdir(), 'tap-'));
  t.after(() => rmSync(runtime, { recursive: true, force: true }));
  const paneOf = (pane) => {
    const { HERDR_PANE_ID, ...env } = process.env;
    execFileSync('bash', [TAP], { input: JSON.stringify({ session_id: SID }), env: { ...env, XDG_RUNTIME_DIR: runtime, CLAUDAR_STATUSLINE_REPLAY: '', ...(pane && { HERDR_PANE_ID: pane }) } });
    return readStatus(join(runtime, 'claudar/status')).paneBySession[SID];
  };
  assert.equal(paneOf('w3:p4'), 'w3:p4');
  assert.equal(paneOf(null), null);
});
