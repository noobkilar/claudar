import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMenu, keysFor, answer, StaleMenuError, createBlockedWatcher, currentTabOf } from '../server/blocked.mjs';
import { questionTexts } from '../web/format.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

test('parses the permission menu\'s question and choices', () => {
  const { kind, question, choices, allowsText, tabs, detail } = parseMenu(fixture('pane-permission.txt'));
  assert.deepEqual({ kind, question, choices, allowsText, tabs }, { kind: 'permission', question: 'Do you want to proceed?', choices: [{ index: 1, label: 'Yes' }, { index: 2, label: 'No' }], allowsText: false, tabs: [] });
  assert.ok(detail.includes('touch /tmp/claudar-probe'));
});

test('parses a question menu and sees the free-text option', () => {
  const menu = parseMenu(fixture('pane-question-single.txt'));
  assert.equal(menu.kind, 'question');
  assert.equal(menu.question, 'Which port?');
  assert.deepEqual(menu.choices, [{ index: 1, label: '3020' }, { index: 2, label: '3030' }]);
  assert.equal(menu.allowsText, true);
  assert.equal(menu.textIndex, 3);
});

test('parses the tabs of a multi-question menu', () => {
  const menu = parseMenu(fixture('pane-question.txt'));
  assert.equal(menu.question, 'Which colour?');
  assert.deepEqual(menu.tabs, ['Colour', 'Fruits', 'Submit']);
  const multi = parseMenu(fixture('pane-question-multi.txt'));
  assert.deepEqual(multi.choices.map((c) => c.label), ['Apple', 'Pear']);
});

test('a pane with no menu parses to null', () => {
  assert.equal(parseMenu('❯ \n─────\n  Opus 5.5 · medium'), null);
});

test('keysFor gives the measured keys for choice 2', () => {
  assert.deepEqual(keysFor({ index: 2 }), [{ keys: ['2'] }]);
});

test('keysFor a free text picks the last option, types, then Enter', () => {
  assert.deepEqual(keysFor({ textIndex: 3, text: "l'été" }), [{ keys: ['3'] }, { text: "l'été", keys: ['Enter'] }]);
});

test('keysFor a whole question set: single by digit, multi by toggles then Right, then submit', () => {
  const steps = keysFor({ answers: [{ indexes: [2], multiSelect: false }, { indexes: [1, 3], multiSelect: true }] });
  assert.deepEqual(steps, [{ keys: ['2'] }, { keys: ['1'] }, { keys: ['3'] }, { keys: ['Right'] }, { keys: ['1'] }]);
});

function fakeHerdr(screen, agents = [{ pane_id: 'w1:p1', agent: 'claude', agent_status: 'blocked' }]) {
  const sent = [];
  return { sent, screen, read: async function () { return this.screen; }, snapshot: async () => ({ agents }), sendKeys: async (pane, keys) => sent.push(['keys', pane, keys]), sendInput: async (pane, input) => sent.push(['input', pane, input]) };
}
const shownOf = (name) => ({ fingerprint: parseMenu(fixture(name)).fingerprint });

test('answer refuses when the pane shows another menu', async () => {
  const herdr = fakeHerdr(fixture('pane-question-single.txt'));
  await assert.rejects(answer({ herdr, pane: 'w1:p1', shown: shownOf('pane-permission.txt'), index: 1, pauseMs: 0 }), StaleMenuError);
  assert.deepEqual(herdr.sent, []);
});

test('answer sends keys when the menu is unchanged', async () => {
  const herdr = fakeHerdr(fixture('pane-permission.txt'));
  await answer({ herdr, pane: 'w1:p1', shown: shownOf('pane-permission.txt'), index: 2, pauseMs: 0 });
  assert.deepEqual(herdr.sent, [['keys', 'w1:p1', ['2']]]);
});

test('answer types free text through pane input', async () => {
  const herdr = fakeHerdr(fixture('pane-question-single.txt'));
  await answer({ herdr, pane: 'w1:p1', shown: shownOf('pane-question-single.txt'), text: 'x', pauseMs: 0 });
  assert.deepEqual(herdr.sent, [['keys', 'w1:p1', ['3']], ['input', 'w1:p1', { text: 'x', keys: ['Enter'] }]]);
});

test('/answer answers 409 stale_menu', async () => {
  const { EventEmitter } = await import('node:events');
  const { createServer } = await import('../server/http.mjs');
  const { answerRoute } = await import('../server/blocked.mjs');
  const hub = new EventEmitter();
  hub.rows = () => ({ attended: [], unattended: [], total: {}, herdrUp: true });
  const herdr = fakeHerdr(fixture('pane-question-single.txt'));
  const secret = 'b'.repeat(64);
  const server = createServer({ hub, herdr, state: { secret }, saveState: () => {}, pageHtml: () => '', extensionId: 'x', routes: { 'POST /answer': answerRoute({ herdr, pauseMs: 0 }) } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const res = await fetch(`http://127.0.0.1:${port}/answer`, { method: 'POST', headers: { 'x-claudar-secret': secret, origin: `http://127.0.0.1:${port}` }, body: JSON.stringify({ pane: 'w1:p1', shown: { fingerprint: 'other' }, index: 1 }) });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).code, 'stale_menu');
  server.close();
});

const permissionFor = (command) => fixture('pane-permission.txt').replaceAll('touch /tmp/claudar-probe', command);

test('two permission menus with the same question but other commands differ', () => {
  const a = parseMenu(permissionFor('touch /tmp/a'));
  const b = parseMenu(permissionFor('rm -rf /tmp/b'));
  assert.equal(a.question, b.question);
  assert.notEqual(a.fingerprint, b.fingerprint);
  assert.ok(b.detail.some((l) => l.includes('rm -rf /tmp/b')));
});

test('the fingerprint ignores the auto-block countdown', () => {
  const later = fixture('pane-permission.txt').replace('in 0:21', 'in 0:09');
  assert.equal(parseMenu(later).fingerprint, parseMenu(fixture('pane-permission.txt')).fingerprint);
});

test('answer refuses a permission for another command behind the same question', async () => {
  const herdr = fakeHerdr(permissionFor('rm -rf /tmp/b'));
  const shown = { fingerprint: parseMenu(permissionFor('touch /tmp/a')).fingerprint };
  await assert.rejects(answer({ herdr, pane: 'w1:p1', shown, index: 1, pauseMs: 0 }), StaleMenuError);
  assert.deepEqual(herdr.sent, []);
});

test('answer resumes a question set started in the terminal: back to the first tab, then every answer', async () => {
  const herdr = fakeHerdr(fixture('pane-question-multi.txt'));
  const menu = parseMenu(fixture('pane-question-multi.txt'));
  assert.deepEqual(menu.tabsDone, [true, false, false]);
  await answer({ herdr, pane: 'w1:p1', shown: shownOf('pane-question-multi.txt'), questions: ['Which colour?', 'Which fruits?'], answers: [{ indexes: [2] }, { indexes: [1, 3], multiSelect: true }], pauseMs: 0 });
  assert.deepEqual(herdr.sent.map((s) => s[2]), [['Left'], ['2'], ['1'], ['3'], ['Right'], ['1']]);
});

test('answer refuses a started set whose answered tab is multi-select: its boxes cannot be read back', async () => {
  const herdr = fakeHerdr(fixture('pane-question-submit.txt'));
  const shown = shownOf('pane-question-submit.txt');
  await assert.rejects(answer({ herdr, pane: 'w1:p1', shown, answers: [{ indexes: [1] }, { indexes: [1], multiSelect: true }], pauseMs: 0 }), StaleMenuError);
  assert.deepEqual(herdr.sent, []);
});

test('answer refuses a pane that is no longer a blocked Claude', async () => {
  for (const agents of [[], [{ pane_id: 'w1:p1', agent: 'claude', agent_status: 'idle' }], [{ pane_id: 'w1:p1', agent: 'codex', agent_status: 'blocked' }]]) {
    const herdr = fakeHerdr(fixture('pane-permission.txt'), agents);
    await assert.rejects(answer({ herdr, pane: 'w1:p1', shown: shownOf('pane-permission.txt'), index: 1, pauseMs: 0 }), StaleMenuError);
    assert.deepEqual(herdr.sent, []);
  }
});

test('the watcher re-reads a pane that stays blocked and broadcasts a new menu', async () => {
  const { EventEmitter } = await import('node:events');
  const hub = new EventEmitter();
  hub.sessionByPane = () => ({ sessionId: 's1' });
  const herdr = fakeHerdr(permissionFor('touch /tmp/a'));
  const sent = [];
  const watcher = createBlockedWatcher({ hub, herdr, broadcast: (event, data) => sent.push(data.menu?.fingerprint ?? null) });
  const rows = { attended: [{ pane: 'w1:p1', status: 'blocked' }], unattended: [] };
  hub.emit('polled', rows);
  await new Promise((r) => setTimeout(r, 5));
  hub.emit('polled', rows);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(sent.length, 1);
  herdr.screen = permissionFor('rm -rf /tmp/b');
  hub.emit('polled', rows);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(sent.length, 2);
  assert.equal(watcher.menuOf('w1:p1').fingerprint, parseMenu(permissionFor('rm -rf /tmp/b')).fingerprint);
});


test('a dialog under a full-width rule keeps only its own lines as detail', () => {
  const menu = parseMenu(`✻ Worked for 9m 11s · done 11:51 PM · 1 shell still running

※ recap: Le but est de servir les trois produits à l'entreprise par team-tools. La version 2026.12.08.03 est en prod, et ses 33 dépôts sont clonés. Prochaine étape : refais \`/mcp\` pour le
  connecteur team-tools, que je teste une vraie question sur l'ATS.
▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔
  Background work is running
  The following will stop when you exit:

  shell · Run the team-tools test suite

  ❯ 1. Exit and stop tasks
    2. Move to background and exit
    3. Stay

  Enter to confirm · Esc to cancel
`);
  assert.deepEqual(menu.choices.map((c) => c.label), ['Exit and stop tasks', 'Move to background and exit', 'Stay']);
  assert.deepEqual(menu.detail, ['Background work is running', 'The following will stop when you exit:']);
});

test('answer refuses a menu left above an empty prompt box: the keys would reach the input', async () => {
  const screen = `${fixture('pane-question.txt')}\n\n● Done.\n\n${'─'.repeat(40)}\n❯ \n${'─'.repeat(40)}\n  Opus 5.5 · medium │ ctx 42%\n`;
  const herdr = fakeHerdr(screen);
  await assert.rejects(answer({ herdr, pane: 'w1:p1', shown: { fingerprint: parseMenu(screen)?.fingerprint ?? 'x' }, index: 1, pauseMs: 0 }), StaleMenuError);
  assert.deepEqual(herdr.sent, []);
});

test('a menu read before Claude Code drew it is read again when the page asks for it', async () => {
  const { EventEmitter } = await import('node:events');
  const hub = new EventEmitter();
  hub.sessionByPane = () => ({ sessionId: 's1' });
  const herdr = fakeHerdr('● Thinking…\n');
  const watcher = createBlockedWatcher({ hub, herdr, broadcast: () => {} });
  hub.emit('polled', { attended: [{ pane: 'w1:p1', status: 'blocked' }], unattended: [] });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(watcher.menuOf('w1:p1'), null);
  herdr.screen = fixture('pane-question-single.txt');
  assert.equal((await watcher.currentMenuOf('w1:p1'))?.kind, 'question');
  assert.equal(await watcher.currentMenuOf('w9:p9'), null);
});

test('a question taller than a short pane: Claude Code scrolls it and writes « esc to cancel » in lower case', async () => {
  const { isDialogAtBottom } = await import('../server/blocked.mjs');
  const screen = fixture('pane-question-scrolled.txt');
  const menu = parseMenu(screen);
  assert.equal(menu?.kind, 'question');
  assert.deepEqual(menu.choices.map((c) => [c.index, c.label]), [[1, 'Lignes modifiées (Recommandé)']]);
  assert.match(menu.question, /^Dans le sélecteur de tests api/);
  assert.equal(isDialogAtBottom(screen), true);
});

test('a question Claude Code draws behind a quote bar is read whole, without the bar', () => {
  const menu = parseMenu(fixture('pane-question-multi-quoted.txt'));
  assert.equal(menu.question, 'Qui participe à la MEP support TASK du jeudi 2026-12-10 à 13 h (ABC-9526 et ABC-9546, page 523436131) ?');
  assert.deepEqual(menu.detail, []);
  assert.deepEqual(menu.tabs, ['Support TASK', 'MEP release', 'MEP infra', 'Donneur', 'Submit']);
  assert.deepEqual(menu.choices.map((c) => c.label), ['Dev', 'Ada Byron']);
  const wide = parseMenu(fixture('pane-question-multi-wide.txt'));
  assert.equal(wide.question, menu.question);
});

test('herdr calls a multi-select question idle: answer still sends, the screen being the proof', async () => {
  const herdr = fakeHerdr(fixture('pane-question-multi-wide.txt'), [{ pane_id: 'w1:p1', agent: 'claude', agent_status: 'idle' }]);
  await answer({ herdr, pane: 'w1:p1', shown: shownOf('pane-question-multi-wide.txt'), questions: [parseMenu(fixture('pane-question-multi-wide.txt')).question], answers: [{ indexes: [1, 2], multiSelect: true }, { indexes: [1], multiSelect: true }, { indexes: [2], multiSelect: true }, { indexes: [1], multiSelect: false }], pauseMs: 0 });
  assert.deepEqual(herdr.sent.map((s) => s[2].join('')), ['1', '2', 'Right', '1', 'Right', '2', 'Right', '1', '1']);
});

test('herdr calls an unseen multi-select question done: answered, while a permission menu that is done is refused', async () => {
  const done = [{ pane_id: 'w1:p1', agent: 'claude', agent_status: 'done' }];
  const question = fakeHerdr(fixture('pane-question-single.txt'), done);
  await answer({ herdr: question, pane: 'w1:p1', shown: shownOf('pane-question-single.txt'), index: 2, pauseMs: 0 });
  assert.deepEqual(question.sent, [['keys', 'w1:p1', ['2']]]);
  const permission = fakeHerdr(fixture('pane-permission.txt'), done);
  await assert.rejects(answer({ herdr: permission, pane: 'w1:p1', shown: shownOf('pane-permission.txt'), index: 1, pauseMs: 0 }), StaleMenuError);
  assert.deepEqual(permission.sent, []);
});

test('a box ticked in the terminal is never typed over, even under a scroll arrow', async () => {
  const ticked = fixture('pane-question-lone-multi-ticked.txt');
  for (const screen of [ticked, ticked.replace('    1. [✔]', '  ↓ 1. [✔]')]) {
    const herdr = fakeHerdr(screen);
    const shown = { fingerprint: parseMenu(screen).fingerprint };
    await assert.rejects(answer({ herdr, pane: 'w1:p1', shown, answers: [{ indexes: [1], multiSelect: true }], questions: ['Which fruits?'], pauseMs: 0 }), StaleMenuError);
    assert.deepEqual(herdr.sent, []);
  }
});

for (const [name, typed] of [['pane-question-typed.txt', '❯ 3. ab'], ['pane-question-multi-typed.txt', '❯ 3. [✔] z']]) {
  const untyped = () => fixture(name).replace(typed, typed.replace(/(ab|z)$/, 'Type something else'));

  test(`typed text is not a choice (${name})`, () => {
    const menu = parseMenu(fixture(name));
    assert.deepEqual(menu.choices, [{ index: 1, label: 'Envoyer' }, { index: 2, label: 'Ne pas envoyer' }]);
    assert.deepEqual([menu.allowsText, menu.textIndex, menu.hasTypedText, menu.isOnFreeText], [true, 3, true, true]);
    const empty = parseMenu(untyped().replace('❯ 3.', '  3.'));
    assert.deepEqual([empty.textIndex, empty.hasTypedText, empty.isOnFreeText], [3, false, false]);
  });

  test(`typing does not change the fingerprint (${name})`, () => {
    assert.equal(parseMenu(fixture(name)).fingerprint, parseMenu(untyped()).fingerprint);
  });
}

test('the submit tab and a scrolled list have no free-text row', () => {
  for (const name of ['pane-question-submit.txt', 'pane-question-scrolled.txt', 'pane-question.txt']) {
    const { allowsText, hasTypedText, isOnFreeText } = parseMenu(fixture(name));
    assert.deepEqual({ name, allowsText, hasTypedText, isOnFreeText }, { name, allowsText: false, hasTypedText: false, isOnFreeText: false });
  }
});

test('a list cut after its third option keeps that option as a choice', () => {
  const menu = parseMenu(fixture('pane-question-typed.txt').replace('❯ 3. ab', '↓ 3. Plus tard'));
  assert.deepEqual([menu.choices.length, menu.allowsText], [3, false]);
});

test('a permission menu with a third option has no free-text row', () => {
  const menu = parseMenu(fixture('pane-permission.txt').replace(/^(\s*)2\. No.*$/m, '$&\n$13. Maybe'));
  assert.deepEqual([menu.kind, menu.choices.length, menu.allowsText], ['permission', 3, false]);
});

const cutQuestion = (...rows) => ['  Ask · Envoi', '', '  Envoyer le message ?', ...rows, '  ↑/↓ to navigate · enter to select · esc to cancel', ''].join('\n');
const shapeOf = (screen) => {
  const { choices, textIndex = null, hasTypedText } = parseMenu(screen);
  return { choices: choices.map((c) => c.index), textIndex, hasTypedText };
};

test('a list cut above « more lines » never gives a real option to the free-text row', () => {
  const screen = fixture('pane-question-scrolled.txt').replace(' ↑ 2 more lines', '    2. Deux\n    3. Trois\n ↑ 2 more lines');
  assert.deepEqual(shapeOf(screen), { choices: [1, 2, 3], textIndex: null, hasTypedText: false });
});

test('the cursor on the last shown option of a cut list leaves it a choice', () => {
  const screen = cutQuestion('    1. Envoyer', '    2. Attendre', '  ❯ 3. Relire', '  +2 more options');
  assert.deepEqual(shapeOf(screen), { choices: [1, 2, 3], textIndex: null, hasTypedText: false });
});

test('a multi-select list with options hidden below has no free-text row', () => {
  const screen = cutQuestion('    ↑ 2 more', '  ❯ 3. [ ] Relire', '    ↓ 1 more', '       Submit');
  assert.deepEqual(shapeOf(screen), { choices: [3], textIndex: null, hasTypedText: false });
});

test('the option count of a cut list names its free-text row', () => {
  for (const [rows, choices, textIndex] of [
    [['  ↑ 3. Relire', '    4. Annuler', '  ❯ 5. ab', '  +2 more options'], [3, 4], 5],
    [['  ❯ 3. [✔] z', '       Next', '  +2 more options · Option 3 selected'], [], 3],
    [['  ❯ 5. ab', ' ↑ 1 more line · +4 more options'], [], 5],
  ]) {
    assert.deepEqual(shapeOf(cutQuestion(...rows)), { choices, textIndex, hasTypedText: true });
  }
});

test('a permission menu keeps the fingerprint it had before the free-text row was positional', () => {
  assert.equal(parseMenu(fixture('pane-permission.txt')).fingerprint, 'ebf64a248359e3a56e07e609cb402862');
});

const typedFixture = () => fixture('pane-question-typed.txt');
const untypedFixture = () => typedFixture().replace('❯ 3. ab', '❯ 3. Type something.');
const refusedFor = (reason) => (err) => err instanceof StaleMenuError && err.reason === reason;

test('a digit is never typed into the free-text field', async () => {
  const herdr = fakeHerdr(untypedFixture());
  await answer({ herdr, pane: 'w1:p1', shown: { fingerprint: parseMenu(herdr.screen).fingerprint }, index: 1, pauseMs: 0 });
  assert.deepEqual(herdr.sent.map((s) => s[2]), [['Up'], ['1']]);
});

test('a free-text answer over typed text is refused', async () => {
  const shown = shownOf('pane-question-typed.txt');
  for (const body of [{ text: 'x' }, { questions: ['Envoyer le message ?'], answers: [{ text: 'x', textIndex: 3 }] }]) {
    const herdr = fakeHerdr(typedFixture());
    await assert.rejects(answer({ herdr, pane: 'w1:p1', shown, ...body, pauseMs: 0 }), refusedFor('typed'));
    assert.deepEqual(herdr.sent, []);
  }
});

test('the page sends its own choice over typed text and over an answered tab', async () => {
  for (const [name, answers, questions] of [
    ['pane-question-typed.txt', [{ indexes: [1], multiSelect: false }], ['Envoyer le message ?']],
    ['pane-question-multi.txt', [{ indexes: [2], multiSelect: false }, { indexes: [1], multiSelect: true }], ['Which colour?', 'Which fruits?']],
  ]) {
    const herdr = fakeHerdr(fixture(name));
    await answer({ herdr, pane: 'w1:p1', shown: shownOf(name), answers, questions, pauseMs: 0 });
    assert.ok(herdr.sent.length > 0, name);
  }
});

test('over text typed on a multi-select, neither a free text nor a box is sent', async () => {
  const shown = shownOf('pane-question-multi-typed.txt');
  for (const [given, reason] of [[{ text: 'x', textIndex: 3 }, 'typed'], [{ indexes: [1] }, 'changed']]) {
    const herdr = fakeHerdr(fixture('pane-question-multi-typed.txt'));
    const questions = [parseMenu(herdr.screen).question];
    await assert.rejects(answer({ herdr, pane: 'w1:p1', shown, questions, answers: [{ ...given, multiSelect: true }], pauseMs: 0 }), refusedFor(reason));
    assert.deepEqual(herdr.sent, []);
  }
});

test('nothing is sent to a Submit tab with nothing answered, where 2 is Cancel', async () => {
  const herdr = fakeHerdr(fixture('pane-question-submit-empty.txt'));
  await assert.rejects(answer({ herdr, pane: 'w1:p1', shown: shownOf('pane-question-submit-empty.txt'), answers: [{ indexes: [2] }, { indexes: [1], multiSelect: true }], questions: ['Which colour?', 'Which fruits?'], pauseMs: 0 }), StaleMenuError);
  assert.deepEqual(herdr.sent, []);
});

test('the page names the questions by the field a conversation entry holds', () => {
  const page = readFileSync(new URL('../web/blocked.js', import.meta.url), 'utf8');
  assert.deepEqual(questionTexts([{ text: 'Which port?' }]), ['Which port?']);
  assert.equal(page.match(/questions: questionTexts\(qs\)/g)?.length, 3);
});

test('a choice is still sent over typed text, after leaving the row', async () => {
  const herdr = fakeHerdr(typedFixture());
  await answer({ herdr, pane: 'w1:p1', shown: shownOf('pane-question-typed.txt'), questions: ['Envoyer le message ?'], answers: [{ indexes: [2] }], pauseMs: 0 });
  assert.deepEqual(herdr.sent.map((s) => s[2]), [['Up'], ['2']]);
});

test('a set browsed with the arrows is walked back', async () => {
  const herdr = fakeHerdr(fixture('pane-question-multi.txt').replace('Colour ✔', 'Colour  '));
  const menu = parseMenu(herdr.screen);
  assert.equal(menu.answered, 0);
  await answer({ herdr, pane: 'w1:p1', shown: { fingerprint: menu.fingerprint }, questions: ['Which colour?', 'Which fruits?'], answers: [{ indexes: [2] }, { indexes: [1], multiSelect: true }], pauseMs: 0 });
  assert.deepEqual(herdr.sent.map((s) => s[2]), [['Left'], ['2'], ['1'], ['Right'], ['1']]);
});

test('a question the card does not have is refused', async () => {
  const herdr = fakeHerdr(fixture('pane-question-single.txt'));
  await assert.rejects(answer({ herdr, pane: 'w1:p1', shown: shownOf('pane-question-single.txt'), questions: ['Which host?'], answers: [{ indexes: [1] }], pauseMs: 0 }), refusedFor('changed'));
  assert.deepEqual(herdr.sent, []);
});

test('a refusal says gone when there is no Claude or no dialog left', async () => {
  const shown = shownOf('pane-permission.txt');
  for (const herdr of [fakeHerdr(fixture('pane-permission.txt'), []), fakeHerdr('❯ \n─────\n  Opus 5.5 · medium')]) {
    await assert.rejects(answer({ herdr, pane: 'w1:p1', shown, index: 1, pauseMs: 0 }), refusedFor('gone'));
  }
});

test('/answer returns the menu read after the refusal', async (t) => {
  const { EventEmitter } = await import('node:events');
  const { answerRoute } = await import('../server/blocked.mjs');
  const warn = t.mock.method(console, 'warn', () => {});
  const hub = new EventEmitter();
  hub.sessionByPane = () => ({ sessionId: 's1' });
  const herdr = fakeHerdr(permissionFor('rm -rf /tmp/b'));
  const route = answerRoute({ herdr, watcher: createBlockedWatcher({ hub, herdr, broadcast: () => {} }), pauseMs: 0 });
  const shown = { fingerprint: parseMenu(permissionFor('touch /tmp/a')).fingerprint };
  const { status, json } = await route({ body: { pane: 'w1:p1', shown, index: 1 } });
  assert.equal(status, 409);
  assert.deepEqual([json.code, json.reason, json.menu.fingerprint], ['stale_menu', 'changed', parseMenu(herdr.screen).fingerprint]);
  assert.deepEqual(warn.mock.calls.map((c) => c.arguments), [['claudar: answer refused on w1:p1: changed']]);
});

test('concurrent refreshes share one read and its result', async () => {
  const { EventEmitter } = await import('node:events');
  const herdr = fakeHerdr(fixture('pane-permission.txt'));
  let reads = 0;
  herdr.read = async () => { reads += 1; return herdr.screen; };
  const watcher = createBlockedWatcher({ hub: Object.assign(new EventEmitter(), { sessionByPane: () => null }), herdr, broadcast: () => {} });
  const [a, b] = await Promise.all([watcher.refresh('w1:p1'), watcher.refresh('w1:p1')]);
  assert.equal(reads, 1);
  assert.equal(b?.fingerprint, a.fingerprint);
});

const wrappedPathQuestion = 'Should the runner check /home/dev/projects/averyveryverylongdirectorynamewithoutanyspace/anotherlongdirectorynamehere/finalfilenamethatgoesonandon.test.mjs before it starts?';
const wrappedMarkdownQuestion = 'Run `npm test` on **main** for user_profile_store.js and __init__.py with _care_?\nThen check /home/dev/projects/averyveryverylongdirectorynamewithoutanyspace/anotherlongdirectorynamehere/andyetanotheronegoingonandon/finalfilenamethatgoesonandon.test.mjs now, see [the docs](https://example.com/docs) ~~old~~ *new* 2 * 3 <tag> # end?';

for (const [name, question] of [['pane-question-wrapped-path.txt', wrappedPathQuestion], ['pane-question-wrapped-markdown.txt', wrappedMarkdownQuestion]]) {
  test(`a question wrapped inside a word is still the card's question (${name})`, async () => {
    const herdr = fakeHerdr(fixture(name));
    await answer({ herdr, pane: 'w1:p1', shown: shownOf(name), questions: [question], answers: [{ indexes: [2] }], pauseMs: 0 });
    assert.deepEqual(herdr.sent.map((s) => s[2]), [['2']]);
  });
}

test('the current tab is the exact question, else the only one ending with the shown line', () => {
  const tabOf = (question, questions) => currentTabOf({ question }, questions);
  assert.equal(tabOf('Which one?', ['Ports. Which one?', 'Which one?']), 1);
  assert.equal(tabOf('Which one?', ['Hosts.\nWhich port?', 'Ports.\nWhich one?']), 1);
  assert.equal(tabOf('Which one?', ['Hosts. Which one?', 'Ports. Which one?']), -1);
  assert.equal(tabOf('Which one?', ['Which one?', 'Which one?']), -1);
});

const underPromptBox = () => `${fixture('pane-permission.txt')}\n\n● Done.\n\n${'─'.repeat(40)}\n❯ \n${'─'.repeat(40)}\n  Opus 5.5 · medium │ ctx 42%\n`;

async function watched(herdr) {
  const { EventEmitter } = await import('node:events');
  const sent = [];
  const hub = Object.assign(new EventEmitter(), { sessionByPane: () => null });
  const watcher = createBlockedWatcher({ hub, herdr, broadcast: (event, data) => sent.push(data.menu?.fingerprint ?? null) });
  return { watcher, sent };
}

test('the watcher reads no menu from a dialog left above the prompt box', async () => {
  const { watcher } = await watched(fakeHerdr(underPromptBox()));
  assert.equal(await watcher.refresh('w1:p1'), null);
});

for (const [name, screen, agents] of [
  ['a dialog left above the prompt box', underPromptBox, undefined],
  ['the last frame of a Claude that exited', () => fixture('pane-permission.txt'), []],
]) {
  test(`/answer carries no menu once it is gone: ${name}`, async (t) => {
    const { answerRoute } = await import('../server/blocked.mjs');
    t.mock.method(console, 'warn', () => {});
    const herdr = fakeHerdr(fixture('pane-permission.txt'), agents);
    const { watcher, sent } = await watched(herdr);
    await watcher.refresh('w1:p1');
    herdr.screen = screen();
    const route = answerRoute({ herdr, watcher, pauseMs: 0 });
    const { json } = await route({ body: { pane: 'w1:p1', shown: shownOf('pane-permission.txt'), index: 1 } });
    assert.deepEqual([json.reason, json.menu, watcher.menuOf('w1:p1'), sent.at(-1)], ['gone', null, null, null]);
  });
}

test('a refusal does not get a read started before it', async (t) => {
  const { answerRoute } = await import('../server/blocked.mjs');
  t.mock.method(console, 'warn', () => {});
  const herdr = fakeHerdr(permissionFor('rm -rf /tmp/b'));
  let release;
  const early = new Promise((r) => { release = r; });
  let reads = 0;
  herdr.read = async () => (++reads === 1 ? early : herdr.screen);
  const { watcher } = await watched(herdr);
  const first = watcher.refresh('w1:p1');
  const route = answerRoute({ herdr, watcher, pauseMs: 0 });
  const refusal = route({ body: { pane: 'w1:p1', shown: { fingerprint: 'old' }, index: 1 } });
  await new Promise((r) => setTimeout(r, 5));
  release(permissionFor('touch /tmp/a'));
  await first;
  assert.equal((await refusal).json.menu.fingerprint, parseMenu(herdr.screen).fingerprint);
});

async function polled(herdr) {
  const { EventEmitter } = await import('node:events');
  const sent = [];
  const hub = Object.assign(new EventEmitter(), { sessionByPane: () => null });
  const watcher = createBlockedWatcher({ hub, herdr, broadcast: (event, data) => sent.push(data.menu?.fingerprint ?? null) });
  const poll = async () => {
    hub.emit('polled', { attended: [{ pane: 'w1:p1', status: 'blocked' }], unattended: [] });
    await new Promise((r) => setTimeout(r, 5));
  };
  return { watcher, sent, poll };
}

for (const [name, frame] of [['nothing parses', () => '● Thinking…\n'], ['the dialog does not end the screen', underPromptBox]]) {
  test(`one unreadable frame keeps the menu, two drop it (${name})`, async () => {
    const herdr = fakeHerdr(fixture('pane-permission.txt'));
    const { watcher, sent, poll } = await polled(herdr);
    const { fingerprint } = parseMenu(herdr.screen);
    await poll();
    for (let i = 0; i < 2; i++) {
      herdr.screen = frame();
      await poll();
      assert.deepEqual([sent, watcher.menuOf('w1:p1')?.fingerprint], [[fingerprint], fingerprint]);
      herdr.screen = fixture('pane-permission.txt');
      await poll();
    }
    herdr.screen = frame();
    await poll();
    await poll();
    assert.deepEqual([sent, watcher.menuOf('w1:p1')], [[fingerprint, null], null]);
  });
}

test('polls sharing one slow read count a single unreadable frame', async () => {
  const herdr = fakeHerdr(fixture('pane-permission.txt'));
  const { watcher, sent, poll } = await polled(herdr);
  await poll();
  let release;
  herdr.read = () => new Promise((r) => { release = r; });
  await poll();
  await poll();
  release('● Thinking…\n');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(sent.length, 1);
  assert.equal(watcher.menuOf('w1:p1')?.kind, 'permission');
});

test('a re-read after a refusal drops the menu on its first unreadable frame', async () => {
  const herdr = fakeHerdr(fixture('pane-permission.txt'));
  const { watcher, poll } = await polled(herdr);
  await poll();
  herdr.screen = '● Thinking…\n';
  assert.equal(await watcher.reread('w1:p1'), null);
  assert.equal(watcher.menuOf('w1:p1'), null);
});
