import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBoards } from '../server/boards.mjs';

const fresh = (fetchImpl = async () => { throw new Error('offline'); }) => {
  const stateDir = mkdtempSync(join(tmpdir(), 'boards-'));
  return { stateDir, boards: createBoards({ stateDir, fetchImpl }) };
};
const pageAnswer = (html, headers = {}) => async () => ({ ok: true, headers: new Headers({ 'content-type': 'text/html', ...headers }), text: async () => html });

test('artifact url is a claude board with a placeholder title', async () => {
  let fetched = 0;
  const { boards, stateDir } = fresh(async () => { fetched += 1; throw new Error('no'); });
  const b = await boards.add('https://claude.ai/artifact/UW2N8vVpk5sHb4MVjHAw42');
  assert.deepEqual({ kind: b.kind, title: b.title, isFramable: b.isFramable, isTitleManual: b.isTitleManual }, { kind: 'claude', title: 'Artefact UW2N8vVp', isFramable: false, isTitleManual: false });
  assert.equal(fetched, 0);
  assert.equal((await boards.add('https://claude.ai/code/artifact/0f1e2d3c-aaaa-bbbb-cccc-000000000000')).title, 'Artefact 0f1e2d3c');
  assert.equal(JSON.parse(readFileSync(join(stateDir, 'boards.json'), 'utf8')).length, 2);
  await assert.rejects(boards.add('notaurl'), /http/);
  assert.equal((await boards.add('https://claude.ai/artifact/UW2N8vVpk5sHb4MVjHAw42')).id, b.id);
  assert.equal(boards.list().length, 2);
});

test('local board title and framing read from the page', async () => {
  const { boards } = fresh(pageAnswer('<html><head><title> Journal &amp; décisions </title></head></html>'));
  const b = await boards.add('http://127.0.0.1:3010/');
  assert.deepEqual({ kind: b.kind, title: b.title, isFramable: b.isFramable }, { kind: 'web', title: 'Journal & décisions', isFramable: true });
  const refusing = fresh(pageAnswer('<title>X</title>', { 'x-frame-options': 'DENY' })).boards;
  assert.equal((await refusing.add('https://example.test/')).isFramable, false);
  const down = fresh().boards;
  const d = await down.add('http://127.0.0.1:9/board');
  assert.equal(d.title, '127.0.0.1:9/board');
  assert.equal(d.isFramable, true);
});

test('reported generic title ignored', async () => {
  const { boards } = fresh();
  const b = await boards.add('https://claude.ai/artifact/UW2N8vVpk5sHb4MVjHAw42');
  assert.equal(boards.reportTitle('https://claude.ai/artifact/UW2N8vVpk5sHb4MVjHAw42', 'Claude Artifact'), false);
  assert.equal(boards.reportTitle('https://claude.ai/artifact/UW2N8vVpk5sHb4MVjHAw42?x=1', 'Routine du matin - Claude'), true);
  assert.equal(boards.list().find((x) => x.id === b.id).title, 'Routine du matin');
  assert.equal(boards.reportTitle('https://claude.ai/artifact/other', 'Autre'), false);
});

test('manual title kept', async () => {
  const { boards } = fresh();
  const b = await boards.add('https://claude.ai/artifact/UW2N8vVpk5sHb4MVjHAw42');
  boards.rename(b.id, 'Mon board');
  assert.equal(boards.reportTitle(b.url, 'Autre titre'), false);
  assert.deepEqual(boards.list().map((x) => [x.title, x.isTitleManual]), [['Mon board', true]]);
  boards.rename(b.id, '  ');
  assert.equal(boards.list()[0].isTitleManual, false);
  boards.remove(b.id);
  assert.deepEqual(boards.list(), []);
});

test('move reorders', async () => {
  const { boards } = fresh();
  for (const n of ['a', 'b', 'c']) await boards.add(`https://claude.ai/artifact/${n}${n}${n}`);
  const [a, , c] = boards.list();
  boards.move(c.id, 0);
  assert.deepEqual(boards.list().map((x) => x.url.slice(-3)), ['ccc', 'aaa', 'bbb']);
  boards.move(a.id, 99);
  assert.deepEqual(boards.list().map((x) => x.url.slice(-3)), ['ccc', 'bbb', 'aaa']);
});

test('a web board off localhost opens in its own window', async () => {
  const { boards } = fresh(pageAnswer('<title>Remote</title>'));
  assert.equal((await boards.add('https://board.example/')).isFramable, false);
  assert.equal((await boards.add('http://localhost:3010/')).isFramable, true);
});

test('the journal is part of Claudar, not a board', async () => {
  const { boards } = fresh(async () => ({ ok: true, headers: new Headers(), json: async () => ({ workHours: {} }) }));
  assert.equal(boards.listWithJournal, undefined);
  assert.deepEqual(boards.list(), []);
});
