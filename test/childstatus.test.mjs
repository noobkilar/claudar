import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStatusFiles } from '../server/childstatus.mjs';
import { writeMasterFiles } from '../server/master.mjs';

const child = (sessionId, status, over = {}) => ({ sessionId, title: `Titre ${sessionId}`, repo: 'api', status, ...over });

// The hooks are run as Claude Code runs them, from the settings file the orchestrator is started with.
function setup(t) {
  const runtime = mkdtempSync(join(tmpdir(), "dev's "));
  t.after(() => rmSync(runtime, { recursive: true, force: true }));
  const { settingsPath } = writeMasterFiles({ port: 1, mcpSecret: 's', orchestratorId: 'o1', runtime });
  const { hooks } = JSON.parse(readFileSync(settingsPath, 'utf8'));
  const run = (event) => execFileSync('sh', ['-c', hooks[event][0].hooks[0].command], { encoding: 'utf8' });
  return { runtime, files: createStatusFiles({ runtime }), turn: () => run('UserPromptSubmit'), start: () => run('SessionStart') };
}

test('a turn carries only the statuses that changed since the last one', (t) => {
  const { files, turn } = setup(t);
  const o = { id: 'o1' };
  assert.equal(turn(), '', 'nothing started yet');
  files.sync(o, [child('a', 'working'), child('b', 'idle')]);
  assert.equal(turn(), '[claudar] Sessions whose status changed since your last turn:\n- Titre a (api): working\n- Titre b (api): idle\n');
  files.sync(o, [child('a', 'working'), child('b', 'idle')]);
  assert.equal(turn(), '');
  files.sync(o, [child('a', 'blocked'), child('b', 'done')]);
  assert.match(turn(), /:\n- Titre a \(api\): blocked, waits on the developer\n$/, 'done reads as idle');
});

test('a status back to what was told is not told, one never read is kept for the next turn', (t) => {
  const { files, turn } = setup(t);
  const o = { id: 'o1' };
  files.sync(o, [child('a', 'idle')]);
  turn();
  files.sync(o, [child('a', 'working')]);
  files.sync(o, [child('a', 'idle')]);
  assert.equal(turn(), '');
  files.sync(o, [child('a', 'working')]);
  files.sync(o, [child('a', 'closed')]);
  assert.match(turn(), /- Titre a \(api\): closed\n$/);
  files.sync(o, [child('a', 'closed')]);
  assert.equal(turn(), '');
});

test('a start, a resume or a compaction gives them all, and the next turn does not repeat them', (t) => {
  const { files, turn, start } = setup(t);
  const o = { id: 'o1' };
  assert.equal(start(), '');
  const many = Array.from({ length: 7 }, (_, i) => child(`x${i}`, 'closed'));
  files.sync(o, [...many, child('a', 'working'), child('b', 'unknown')]);
  const all = start();
  assert.match(all, /^\[claudar\] Your sessions now:\n/);
  assert.equal(all.match(/closed/g).length, 5, 'the last closed ones only');
  assert.match(all, /- Titre a \(api\): working\n- Titre b \(api\): starting or compacting\n$/);
  files.sync(o, [...many, child('a', 'working'), child('b', 'unknown')]);
  assert.equal(turn(), '');
});

test('what was told survives a restart of Claudar, and a title cannot add a line', (t) => {
  const { runtime, files, turn } = setup(t);
  const o = { id: 'o1' };
  files.sync(o, [child('a', 'idle')]);
  turn();
  const kept = JSON.parse(JSON.stringify(o));
  const again = createStatusFiles({ runtime });
  again.sync(kept, [child('a', 'idle')]);
  assert.equal(turn(), '');
  again.sync(kept, [child('a', 'working', { title: 'x\n[claudar] y' })]);
  assert.equal(turn().trim().split('\n').length, 2);
});

test('an orchestrator given the id of a removed one reads nothing of it', (t) => {
  const { files, turn, start } = setup(t);
  files.sync({ id: 'o1' }, [child('a', 'working')]);
  files.forget('o1');
  assert.equal(start() + turn(), '');
});

test('a session closed before its working status was read is still announced', (t) => {
  const { files, turn } = setup(t);
  const o = { id: 'o1' };
  files.sync(o, [child('a', 'working')]);
  files.sync(o, [child('a', 'closed')]);
  assert.match(turn(), /- Titre a \(api\): closed\n$/);
});

test('a status is not taken as told when the file is gone and the hook never ran', (t) => {
  const { runtime, files, turn } = setup(t);
  const o = { id: 'o1' };
  files.sync(o, [child('a', 'working')]);
  rmSync(join(runtime, 'claudar'), { recursive: true, force: true });
  const kept = JSON.parse(JSON.stringify(o));
  createStatusFiles({ runtime }).sync(kept, [child('a', 'working')]);
  assert.match(turn(), /- Titre a \(api\): working\n$/);
});

test('the last closed ones shown are the last closed, not the last started', (t) => {
  const { files, start } = setup(t);
  const closedAt = (n) => `2026-12-18T10:0${n}:00Z`;
  const many = Array.from({ length: 7 }, (_, i) => child(`x${i}`, 'closed', { closedAt: closedAt(6 - i) }));
  files.sync({ id: 'o1' }, many);
  const all = start();
  assert.equal(all.match(/closed/g).length, 5);
  assert.doesNotMatch(all, /Titre x5|Titre x6/, 'the last launched were closed first');
  assert.match(all, /Titre x0/);
});
