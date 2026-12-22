import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sessionTabsLayout, shownIn } from '../web/format.js';

const layout = (over = {}) => ({ places: { scripts: { dock: 'bottom', order: 0 }, advice: { dock: 'bottom', order: 1 }, tests: { dock: 'left', order: 0 } }, active: { bottom: 'advice' }, collapsed: { left: true }, second: {}, ...over });

test('a session that had Scripts open gets it back, unfolded', () => {
  const next = sessionTabsLayout(layout(), { scripts: true, tests: true });
  assert.deepEqual(shownIn(next, 'bottom'), ['scripts']);
  assert.deepEqual(shownIn(next, 'left'), ['tests']);
});

test('a session that did not: the dock goes back to the addon it showed before', () => {
  const next = sessionTabsLayout(layout({ active: { bottom: 'scripts' } }), { scripts: false, tests: false }, { bottom: 'advice' });
  assert.deepEqual(shownIn(next, 'bottom'), ['advice']);
});

test('no addon to go back to: the dock folds', () => {
  const next = sessionTabsLayout(layout({ active: { bottom: 'scripts' } }), { scripts: false });
  assert.deepEqual(shownIn(next, 'bottom'), []);
  const tests = sessionTabsLayout(layout({ active: { left: 'tests' }, collapsed: {} }), { tests: false }, { left: 'scripts' });
  assert.deepEqual(shownIn(tests, 'left'), [], 'another remembered tab is not a way back');
});

test('an addon not in a dock is left alone, and nothing changes when nothing differs', () => {
  const l = layout({ places: { scripts: { dock: 'hidden', order: 0 } } });
  assert.equal(sessionTabsLayout(l, { scripts: true }), l);
  const same = layout();
  assert.equal(sessionTabsLayout(same, { scripts: false, tests: false }), same);
});
