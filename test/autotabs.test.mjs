import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { S, api } from '../web/api.js';
import { shownIn, addonsIn, normalizeLayout } from '../web/format.js';
import { syncAutoTab, hasAutoTab, resetAutoTabs, chooseTab, foldDock, applySessionTabs, shownLayout } from '../web/dock.js';
import { recallUi } from '../web/uistate.js';

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
api.layout = () => {};

const places = Object.fromEntries(['tests', 'scripts', 'tasks', 'advice'].map((k, order) => [k, { dock: 'bottom', order }]));
const shown = () => shownIn(shownLayout(), 'bottom');
let real;

beforeEach(() => {
  store.clear();
  resetAutoTabs();
  S.layout = real = { places, active: { bottom: 'advice' }, collapsed: {}, second: {} };
  S.selected = 's1';
});

test('an auto tab covers the opened one without touching the layout, and gives it back', () => {
  syncAutoTab('tests', true);
  assert.deepEqual(shown(), ['tests']);
  assert.equal(S.layout, real);
  syncAutoTab('tests', false);
  assert.deepEqual(shown(), ['advice']);
});

test('an auto tab over a folded dock folds it back', () => {
  S.layout = { ...real, collapsed: { bottom: true } };
  syncAutoTab('tasks', true);
  assert.deepEqual(shown(), ['tasks']);
  syncAutoTab('tasks', false);
  assert.deepEqual(shown(), []);
});

for (const order of [['tests', 'scripts'], ['scripts', 'tests']]) {
  test(`chained auto tabs ending ${order.join(' then ')} leave none open`, () => {
    syncAutoTab('tests', true);
    syncAutoTab('scripts', true);
    syncAutoTab(order[0], false);
    assert.deepEqual(shown(), [order[1]]);
    syncAutoTab(order[1], false);
    assert.deepEqual(shown(), ['advice']);
  });
}

test('a tab already really opened is not taken as an auto one', () => {
  syncAutoTab('advice', true);
  assert.equal(hasAutoTab('advice'), false);
});

test('a session switch remembers the covered tab, not the auto one', () => {
  S.layout = { ...real, active: { bottom: 'scripts' } };
  syncAutoTab('tests', true);
  applySessionTabs('s1', 's2');
  assert.deepEqual(recallUi('tabs.bySession').s1, { tests: false, scripts: true, tasks: false });
});

test('a click on the auto tab closes it for the whole run', () => {
  syncAutoTab('tests', true);
  chooseTab('bottom', 'tests');
  assert.deepEqual(shown(), ['advice']);
  assert.equal(S.layout, real);
  syncAutoTab('tests', true);
  assert.deepEqual(shown(), ['advice']);
});

test('a click on another tab or a fold wins over the auto tab', () => {
  syncAutoTab('tests', true);
  chooseTab('bottom', 'scripts');
  assert.deepEqual(shown(), ['scripts']);
  syncAutoTab('tests', false);
  assert.deepEqual(shown(), ['scripts']);
  syncAutoTab('tasks', true);
  foldDock('bottom');
  assert.deepEqual(shown(), []);
});

test('a click in another dock does not save the auto tab', () => {
  S.layout = { ...real, places: { ...places, stats: { dock: 'right', order: 0 } }, active: { bottom: 'advice', right: 'stats' } };
  syncAutoTab('tests', true);
  chooseTab('right', 'stats');
  assert.equal(S.layout.active.bottom, 'advice');
});

test('the sub-sessions tab is pinned at the bottom whatever was saved', () => {
  for (const dock of [undefined, 'hidden', 'float', 'right']) {
    assert.equal(normalizeLayout(dock ? { places: { orchestration: { dock } } } : null, ['orchestration']).places.orchestration.dock, 'bottom');
  }
});
