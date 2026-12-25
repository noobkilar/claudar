import { test } from 'node:test';
import assert from 'node:assert/strict';
import { footerOf, isNoticeCovered } from '../web/sessionline.js';

const on = () => true;
const addon = (key, line) => ({ key, sessionLine: () => line });

test('no addon for the footer: Claudar keeps its own line', () => {
  assert.deepEqual(footerOf([{ key: 'a' }], on), { hasLine: false, chips: [], actions: [], below: [], holdsRelaunch: false });
  assert.equal(footerOf(undefined, on).hasLine, false);
  assert.equal(footerOf([addon('a', { chips: [{ text: 'x' }] })], () => false).hasLine, false);
});

test('an addon with nothing to say still speaks for the layer', () => {
  assert.deepEqual(footerOf([addon('a', null)], on), { hasLine: true, chips: [], actions: [], below: [], holdsRelaunch: false });
});

test('chips, actions and what goes below are gathered in the order of the addons', () => {
  const footer = footerOf([
    addon('a', { chips: [{ text: 'one', tone: 'danger', title: 't' }, { text: '' }], actions: ['button', null], below: 'log' }),
    addon('b', { chips: [{ text: 'two', tone: 'purple' }], holdsRelaunch: true }),
  ], on);
  assert.deepEqual(footer.chips, [{ text: 'one', title: 't', tone: 'danger' }, { text: 'two', title: '', tone: 'warn' }]);
  assert.deepEqual([footer.actions, footer.below, footer.holdsRelaunch], [['button'], ['log'], true]);
});

test('a line of the wrong shape is ignored', () => {
  assert.deepEqual(footerOf([addon('a', { chips: 'x', actions: {} })], on), { hasLine: true, chips: [], actions: [], below: [], holdsRelaunch: false });
});

test('a notice is covered only by an addon that is on and says true', () => {
  const addons = [{ key: 'a', coversNotice: (text) => text.includes('behind') }, { key: 'b' }];
  assert.equal(isNoticeCovered(addons, on, 'layer behind'), true);
  assert.equal(isNoticeCovered(addons, on, 'other'), false);
  assert.equal(isNoticeCovered(addons, () => false, 'layer behind'), false);
  assert.equal(isNoticeCovered(undefined, on, 'x'), false);
});
