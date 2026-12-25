import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sessionNames, sessionStarts } from '../server/sessionnames.mjs';

test('only the id and name of each session file are kept, key and broken files skipped', () => {
  const dir = mkdtempSync(join(tmpdir(), 'names-'));
  writeFileSync(join(dir, '1.json'), JSON.stringify({ sessionId: 's1', name: 'api-3f', messagingSocketPath: '/run/x.sock' }));
  writeFileSync(join(dir, '2.json'), JSON.stringify({ sessionId: 's2', name: 'web-a1' }));
  writeFileSync(join(dir, '3.json'), '{ "sessionId": ');
  writeFileSync(join(dir, '4.json'), 'null');
  writeFileSync(join(dir, '1.abc.key'), JSON.stringify({ sessionId: 'k', name: 'from-a-key' }));
  assert.deepEqual([...sessionNames(dir)].sort(), [['s1', 'api-3f'], ['s2', 'web-a1']]);
});

test('a missing folder gives no name', () => {
  assert.equal(sessionNames(join(tmpdir(), 'no-such-folder')).size, 0);
});

test('the start of each session, when its file says it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'starts-'));
  writeFileSync(join(dir, '1.json'), JSON.stringify({ sessionId: 's1', startedAt: 1766534400000 }));
  writeFileSync(join(dir, '2.json'), JSON.stringify({ sessionId: 's2', startedAt: 'soon' }));
  assert.deepEqual([...sessionStarts(dir)], [['s1', '2025-12-24T00:00:00.000Z']]);
});
