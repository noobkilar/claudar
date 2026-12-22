import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pendingQuestionOf, answersFor, createQuestionAnswerer } from '../server/orchestratoranswer.mjs';
import { StaleMenuError } from '../server/blocked.mjs';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

const port = { header: 'Port', text: 'Which port?', options: ['3020', '3030'], multiSelect: false };
const fruits = { header: 'Fruits', text: 'Which fruits?', options: ['Apple', 'Pear'], multiSelect: true };
const asked = { kind: 'question', toolUseId: 'q1', questions: [port] };
const pending = { toolUseId: 'q1', questions: [port] };

test('an open question is pending', () => {
  assert.deepEqual(pendingQuestionOf([{ kind: 'prompt', text: 'go' }, asked, { kind: 'tool_result', id: 't9' }]), pending);
});

test('a question is no longer pending once answered or cancelled', () => {
  assert.equal(pendingQuestionOf([asked, { kind: 'answer', toolUseId: 'q1' }]), null);
  assert.equal(pendingQuestionOf([asked, { kind: 'tool_result', id: 'q1', isError: true }]), null);
  assert.equal(pendingQuestionOf([{ kind: 'prompt', text: 'go' }]), null);
});

test('a second question is pending after the first is answered', () => {
  const next = { kind: 'question', toolUseId: 'q2', questions: [fruits] };
  assert.deepEqual(pendingQuestionOf([asked, { kind: 'answer', toolUseId: 'q1' }, next]), { toolUseId: 'q2', questions: [fruits] });
});

test('a choice and a free text become the answers the menu takes', () => {
  assert.deepEqual(answersFor(pending, [{ choices: [2] }]), [{ indexes: [2], multiSelect: false }]);
  assert.deepEqual(answersFor(pending, [{ text: 'autre' }]), [{ text: 'autre', textIndex: 3, multiSelect: false }]);
  assert.deepEqual(answersFor({ toolUseId: 'q2', questions: [port, fruits] }, [{ choices: [1] }, { choices: [1, 2] }]), [{ indexes: [1], multiSelect: false }, { indexes: [1, 2], multiSelect: true }]);
});

test('answers that do not fit the question are refused', () => {
  const bad = [
    undefined, [], [{ choices: [1] }, { choices: [1] }], [null],
    [{ choices: [0] }], [{ choices: [3] }], [{ choices: [1.5] }], [{ choices: ['1'] }], [{ choices: [1, 2] }], [{ choices: [] }],
    [{ choices: [1], text: 'x' }], [{}], [{ text: '  ' }], [{ text: 'a\nb' }], [{ text: 'a\u001bb' }], [{ text: 'x'.repeat(1001) }],
  ];
  for (const raw of bad) assert.throws(() => answersFor(pending, raw), { code: 'answers' }, JSON.stringify(raw));
  assert.throws(() => answersFor({ toolUseId: 'q2', questions: [fruits] }, [{ choices: [1, 1] }]), { code: 'answers' }, 'a repeated digit would untick the box');
});

function fakeHerdr(screen) {
  const sent = [];
  return { sent, read: async () => screen, snapshot: async () => ({ agents: [{ pane_id: 'w1:p1', agent: 'claude', agent_status: 'blocked' }] }), sendKeys: async (pane, keys) => sent.push(['keys', pane, keys]), sendInput: async (pane, input) => sent.push(['input', pane, input]) };
}

test('the answer is typed into the question menu on screen', async () => {
  const herdr = fakeHerdr(fixture('pane-question-single.txt'));
  await createQuestionAnswerer({ herdr, pauseMs: 0 })('w1:p1', pending, answersFor(pending, [{ choices: [2] }]));
  assert.deepEqual(herdr.sent, [['keys', 'w1:p1', ['2']]]);
});

test('nothing is typed into a permission dialog, another question or a pane with no menu', async () => {
  const other = { toolUseId: 'q3', questions: [{ ...port, text: 'Which host?' }] };
  for (const [screen, question] of [[fixture('pane-permission.txt'), pending], [fixture('pane-question-single.txt'), other], ['❯ \n', pending]]) {
    const herdr = fakeHerdr(screen);
    await assert.rejects(createQuestionAnswerer({ herdr, pauseMs: 0 })('w1:p1', question, answersFor(question, [{ choices: [2] }])), StaleMenuError);
    assert.deepEqual(herdr.sent, []);
  }
});

const colour = { header: 'Colour', text: 'Which colour?', options: ['Red', 'Blue'], multiSelect: false };

async function typedFor(screen, questions, raw) {
  const herdr = fakeHerdr(fixture(screen));
  const question = { toolUseId: 'q4', questions };
  await createQuestionAnswerer({ herdr, pauseMs: 0 })('w1:p1', question, answersFor(question, raw));
  return herdr.sent.map(([kind, , what]) => (kind === 'keys' ? what.join(' ') : `${what.text}+${what.keys.join(' ')}`));
}

test('a lone multi-select is confirmed on its Submit line', async () => {
  assert.deepEqual(await typedFor('pane-question-lone-multi.txt', [fruits], [{ choices: [1, 2] }]), ['1', '2', 'Right', 'Enter']);
});

test('a free text on a lone multi-select is confirmed on its Submit line', async () => {
  assert.deepEqual(await typedFor('pane-question-lone-multi.txt', [fruits], [{ text: 'banana' }]), ['3', 'banana+Enter', 'Enter']);
});

test('nothing is typed over boxes already ticked: a digit would untick them', async () => {
  const herdr = fakeHerdr(fixture('pane-question-lone-multi-ticked.txt'));
  const question = { toolUseId: 'q5', questions: [fruits] };
  await assert.rejects(createQuestionAnswerer({ herdr, pauseMs: 0 })('w1:p1', question, answersFor(question, [{ choices: [1] }])), StaleMenuError);
  assert.deepEqual(herdr.sent, []);
});

async function refusedUntouched(screen, questions, raw, reason) {
  const herdr = fakeHerdr(fixture(screen));
  const question = { toolUseId: 'q6', questions };
  await assert.rejects(createQuestionAnswerer({ herdr, pauseMs: 0 })('w1:p1', question, answersFor(question, raw)), (err) => err instanceof StaleMenuError && err.reason === reason);
  assert.deepEqual(herdr.sent, []);
}

test('no choice is sent over text the developer is typing', async () => {
  const send = { header: 'Envoi', text: 'Envoyer le message ?', options: ['Envoyer', 'Ne pas envoyer'], multiSelect: false };
  await refusedUntouched('pane-question-typed.txt', [send], [{ choices: [1] }], 'typed');
});

test('a set with a tab already answered in the terminal is left to the developer', async () => {
  await refusedUntouched('pane-question-multi.txt', [colour, fruits], [{ choices: [2] }, { choices: [1] }], 'changed');
});

// Reads the given screens in order, then keeps showing the last one.
function sequenceHerdr(...screens) {
  const herdr = fakeHerdr(null);
  let at = 0;
  herdr.read = async () => fixture(screens[Math.min(at++, screens.length - 1)]);
  return herdr;
}

const size = { header: 'Size', text: 'Which size?', options: ['Small', 'Large'], multiSelect: false };
const set = [colour, fruits, size];
const tabs = ['pane-question-set-tab1.txt', 'pane-question-set-tab2.txt', 'pane-question-set-tab3.txt'];
const given = [{ choices: [2] }, { choices: [1] }, { choices: [2] }];

async function run(herdr, questions, raw) {
  const question = { toolUseId: 'q7', questions };
  await createQuestionAnswerer({ herdr, pauseMs: 0 })('w1:p1', question, answersFor(question, raw));
}
const sentBy = (herdr) => herdr.sent.map(([kind, , what]) => (kind === 'keys' ? what.join(' ') : `${what.text}+${what.keys.join(' ')}`));
const refusedAs = (reason) => (err) => err instanceof StaleMenuError && err.reason === reason;
const onTabs = (...numbers) => numbers.map((n) => tabs[n - 1]);

test('a set left on its second tab is walked through every tab, then answered from the first', async () => {
  const herdr = sequenceHerdr(...onTabs(2, 2, 1, 2, 3, 2, 1, 2, 3));
  await run(herdr, set, [{ choices: [2] }, { text: 'mango' }, { choices: [2] }]);
  assert.deepEqual(sentBy(herdr), ['Left', 'Right', 'Right', 'Left', 'Left', '2', '3', 'mango+Enter', 'Enter', '2', '1']);
});

test('text drafted on a tab that is not on screen is never typed over', async () => {
  const herdr = sequenceHerdr('pane-question-set-tab2.txt', 'pane-question-set-tab2.txt', 'pane-question-set-draft-single.txt');
  await assert.rejects(run(herdr, set, given), refusedAs('typed'));
  assert.deepEqual(sentBy(herdr), ['Left']);
});

test('text drafted on a later tab is found before any answer is sent', async () => {
  const herdr = sequenceHerdr('pane-question-set-tab1.txt', 'pane-question-set-tab1.txt', 'pane-question-set-draft-multi.txt');
  await assert.rejects(run(herdr, set, given), refusedAs('typed'));
  assert.deepEqual(sentBy(herdr), ['Right']);
});

test('a tab the walk did not reach stops it', async () => {
  const herdr = sequenceHerdr('pane-question-set-tab2.txt');
  await assert.rejects(run(herdr, set, given), refusedAs('changed'));
  assert.deepEqual(sentBy(herdr), ['Left']);
});

test('text drafted while the earlier tabs are answered stops before its tab', async () => {
  const draft = fixture('pane-question-set-tab2.txt').replace('[ ] Type something else', '[ ] yy');
  const herdr = sequenceHerdr(...onTabs(1, 1, 2, 3, 2, 1), 'pane-question-set-tab2.txt');
  const read = herdr.read;
  herdr.read = async () => (herdr.sent.some((s) => s[2][0] === '2') ? draft : read());
  await assert.rejects(run(herdr, set, given), refusedAs('typed'));
  assert.deepEqual(sentBy(herdr), ['Right', 'Right', 'Left', 'Left', '2']);
});

test('text typed between the two reads is not overridden', async () => {
  const send = { header: 'Envoi', text: 'Envoyer le message ?', options: ['Envoyer', 'Ne pas envoyer'], multiSelect: false };
  const untyped = fixture('pane-question-typed.txt').replace('❯ 3. ab', '  3. Type something.');
  const herdr = fakeHerdr(null);
  let reads = 0;
  herdr.read = async () => (reads++ ? fixture('pane-question-typed.txt') : untyped);
  await assert.rejects(run(herdr, [send], [{ choices: [1] }]), refusedAs('typed'));
  assert.deepEqual(herdr.sent, []);
});
