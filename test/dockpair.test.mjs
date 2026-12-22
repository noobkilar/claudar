import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeLayout, toggleAddonTab, shownIn } from '../web/format.js';

const base = () => normalizeLayout({ places: { a: { dock: 'right', order: 0 }, b: { dock: 'right', order: 1 }, c: { dock: 'right', order: 2 }, t: { dock: 'top', order: 0 }, u: { dock: 'top', order: 1 } }, active: { right: 'a', top: 't' } }, ['a', 'b', 'c', 't', 'u']);

test('a dock shows one addon: another tab replaces it', () => {
  let l = toggleAddonTab(base(), 'right', 'b');
  assert.deepEqual(shownIn(l, 'right'), ['b']);
  l = toggleAddonTab(l, 'right', 'c');
  assert.deepEqual(shownIn(l, 'right'), ['c']);
});

test('clicking the shown addon folds the dock; another tab opens it again', () => {
  let l = toggleAddonTab(base(), 'right', 'a');
  assert.equal(l.collapsed.right, true);
  assert.deepEqual(shownIn(l, 'right'), []);
  l = toggleAddonTab(l, 'right', 'c');
  assert.deepEqual(shownIn(l, 'right'), ['c']);
});

test('a pair saved by an earlier version opens as its top addon alone', () => {
  const saved = { ...base(), second: { right: 'b' } };
  assert.deepEqual(shownIn(normalizeLayout(saved, ['a', 'b', 'c', 't', 'u']), 'right'), ['a']);
  assert.deepEqual(shownIn(saved, 'right'), ['a']);
});

test('a shell command sent with ! settles on the shell entry the transcript records', async () => {
  const { settlePending } = await import('../web/format.js');
  const left = settlePending([{ text: '! aws sso login --sso-session acme', at: 1 }], [{ kind: 'shell', text: 'aws sso login --sso-session acme' }]);
  assert.deepEqual(left, []);
});

test('a `! command` in a reply is boxed with Copier; a bare bang is not', async () => {
  const { markdown } = await import('../web/format.js');
  assert.match(markdown('Lance `! aws sso login`'), /cmd-run"><code>! aws sso login<\/code><button type="button" class="code-copy">/);
  assert.doesNotMatch(markdown('ou `!…` seul'), /cmd-run/);
});
