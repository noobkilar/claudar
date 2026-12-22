import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftOf } from '../server/suggestion.mjs';
import { resolveDraft } from '../server/draft.mjs';

const RULE = '\u001b[38;2;136;136;136m────────────────────\u001b[0m';
const box = (...lines) => ['a reply', RULE, ...lines, RULE, '  Haiku 5.5'].join('\r\n');
const EMPTY = box('❯ \u001b[0m\u001b[2mTry "fix the build"\u001b[0m');

function terminal(...screens) {
  const sent = [];
  return { sent, read: async () => (screens.length > 1 ? screens.shift() : screens[0]), sendKeys: async (_pane, keys) => sent.push(keys) };
}
const run = (herdr, action, expected) => resolveDraft({ herdr, pane: 'w1:p1', action, expected, wait: async () => {} });

test('draftOf reads what was typed, wrapped and empty lines included', () => {
  assert.equal(draftOf(box('❯ ligne une', '', '  ligne trois')), 'ligne une\n\nligne trois');
});

test('an empty box, a dimmed hint or a menu holds no draft', () => {
  assert.equal(draftOf(EMPTY), null);
  assert.equal(draftOf(box('❯ ')), null);
  assert.equal(draftOf('  ❯ 1. Yes'), null);
});

test('send presses Enter on the text the developer saw', async () => {
  const herdr = terminal(box('❯ refais le build'));
  assert.equal(await run(herdr, 'send', 'refais le build'), 'done');
  assert.deepEqual(herdr.sent, [['Enter']]);
});

test('a box that changed since it was shown is left alone', async () => {
  const herdr = terminal(box('❯ autre chose'));
  assert.equal(await run(herdr, 'clear', 'refais le build'), 'changed');
  assert.deepEqual(herdr.sent, []);
});

test('clear presses Escape twice and checks the box, again when a menu took the first one', async () => {
  const herdr = terminal(box('❯ /'), box('❯ /'), EMPTY);
  assert.equal(await run(herdr, 'clear', '/'), 'done');
  assert.deepEqual(herdr.sent, [['Escape', 'Escape'], ['Escape', 'Escape']]);
});

test('clear gives up on a box that keeps its text', async () => {
  const herdr = terminal(box('❯ tenace'));
  assert.equal(await run(herdr, 'clear', 'tenace'), 'kept');
});
