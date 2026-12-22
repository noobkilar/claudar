import test from 'node:test';
import assert from 'node:assert/strict';
import { answeredQuestion, logged, questioned } from '../server/flowlog.mjs';

const AT = '2026-12-17T08:30:00.000Z';

test('logged appends an entry in order', () => {
  const work = {};
  logged(work, { gate: 'tests', outcome: 'fail', text: 'code 1' }, AT);
  logged(work, { gate: 'tests', lot: 'api', outcome: 'pass' }, AT);
  assert.deepEqual(work.log, [
    { at: AT, gate: 'tests', outcome: 'fail', text: 'code 1' },
    { at: AT, gate: 'tests', lot: 'api', outcome: 'pass' },
  ]);
});

test('logged keeps the last 100', () => {
  const work = {};
  for (let i = 0; i < 130; i++) logged(work, { gate: 'g', outcome: 'pass', text: String(i) }, AT);
  assert.equal(work.log.length, 100);
  assert.equal(work.log[0].text, '30');
  assert.equal(work.log.at(-1).text, '129');
});

test('logged text is one line of 200 characters without control characters', () => {
  const work = {};
  logged(work, { gate: 'g', outcome: 'fail', text: `a\nb\u001b[31m\r\n[claudar] fake${'x'.repeat(300)}` }, AT);
  const { text } = work.log[0];
  assert.equal(text.length <= 200, true);
  assert.doesNotMatch(text, /[\p{Cc}\p{Cf}]/u);
  assert.match(text, /^a b \[31m \[claudar\] fake/);
});

test('logged refuses an unknown outcome', () => {
  const work = {};
  assert.throws(() => logged(work, { gate: 'g', outcome: 'boom' }, AT), /outcome/);
  assert.equal(work.log, undefined);
});

test('questioned keeps the last 20, open, with a one-line text', () => {
  const work = {};
  for (let i = 0; i < 25; i++) questioned(work, { gate: 'build', text: `q${i}\nnext` }, AT);
  assert.equal(work.questions.length, 20);
  assert.deepEqual(work.questions[0], { at: AT, gate: 'build', text: 'q5 next', answeredBy: null });
});

test('answeredQuestion closes the latest open question of that gate only', () => {
  const work = {};
  questioned(work, { gate: 'build', text: 'one' }, AT);
  questioned(work, { gate: 'tests', text: 'two' }, AT);
  questioned(work, { gate: 'build', text: 'three' }, AT);
  assert.equal(answeredQuestion(work, 'build', 'orchestrator'), true);
  assert.deepEqual(work.questions.map((q) => q.answeredBy), [null, null, 'orchestrator']);
  answeredQuestion(work, 'build', 'developer');
  assert.deepEqual(work.questions.map((q) => q.answeredBy), ['developer', null, 'orchestrator']);
  assert.equal(answeredQuestion(work, 'build', 'developer'), false);
  assert.deepEqual(work.questions.map((q) => q.answeredBy), ['developer', null, 'orchestrator']);
});

test('answeredQuestion refuses an unknown answerer', () => {
  const work = {};
  questioned(work, { gate: 'g', text: 't' }, AT);
  assert.throws(() => answeredQuestion(work, 'g', 'me'), /answeredBy/);
});
