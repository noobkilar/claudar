import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bashLinesOf } from '../server/bashlines.mjs';
import { scriptRunsOf } from '../server/scriptruns.mjs';
import { testRunsOf } from '../server/testruns.mjs';
import { Tail } from '../server/transcripts.mjs';

const use = (id, command) => JSON.stringify({ timestamp: `t-${id}`, message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }, { type: 'text', text: 'noise' }] } }) + '\n';
const result = (id, text) => JSON.stringify({ timestamp: `r-${id}`, message: { content: [{ type: 'tool_result', tool_use_id: id, content: text }] } }) + '\n';
const other = (id) => JSON.stringify({ message: { content: [{ type: 'tool_use', id, name: 'Read', input: {} }, { type: 'tool_result', tool_use_id: id, content: 'x' }] } }) + '\n';

test('bash lines give the same script runs as a full read', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'bashlines-')), 's.jsonl');
  writeFileSync(path, use('a', 'ls') + other('r1') + result('a', 'out a') + use('b', 'pwd'));
  assert.deepEqual(scriptRunsOf(bashLinesOf(path)), scriptRunsOf(new Tail(path).read()));
  assert.equal(bashLinesOf(path).length, 3);
});

test('bash lines read only what was appended since the last call', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'bashlines-')), 's.jsonl');
  writeFileSync(path, use('a', 'ls'));
  assert.equal(scriptRunsOf(bashLinesOf(path))[0].state, 'running');
  appendFileSync(path, result('a', 'done') + use('b', 'pwd'));
  const runs = scriptRunsOf(bashLinesOf(path));
  assert.deepEqual(runs.map((r) => [r.id, r.state]), [['b', 'running'], ['a', 'ended']]);
});

test('bash lines start over when the file was rewritten shorter', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'bashlines-')), 's.jsonl');
  writeFileSync(path, use('a', 'ls') + use('b', 'pwd') + use('c', 'date'));
  assert.equal(bashLinesOf(path).length, 3);
  writeFileSync(path, use('z', 'id'));
  assert.deepEqual(scriptRunsOf(bashLinesOf(path)).map((r) => r.id), ['z']);
});

test('a tool_use repeated after its result (an api-request-blob line) does not reopen the run', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'bashlines-')), 's.jsonl');
  const blob = (id, command) => JSON.stringify({ type: 'api-request-blob', hash: 'h', message: { role: 'assistant', content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } }) + '\n';
  writeFileSync(path, use('t', 'node --test x.test.mjs') + result('t', '# pass 3\n# fail 0') + blob('t', 'node --test x.test.mjs')
    + use('s', 'ls') + result('s', 'out') + blob('s', 'ls'));
  assert.equal(testRunsOf(bashLinesOf(path))[0].state, 'passed');
  assert.deepEqual(scriptRunsOf(bashLinesOf(path)).map((r) => [r.id, r.state]), [['s', 'ended']]);
});
