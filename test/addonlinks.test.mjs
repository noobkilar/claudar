import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkTargetOf, setupAddonLinks } from '../web/addonlinks.js';

const MR = 'https://gitlab.com/g/a/-/merge_requests/7';
const BOARD = 'http://127.0.0.1:3003/#/mr/7';
const addon = (key, linkFor) => ({ key, linkFor });
const always = () => true;

test('the first addon that answers gives the address', () => {
  const addons = [addon('silent'), addon('none', () => null), addon('board', () => BOARD), addon('late', () => 'https://late.example')];
  assert.equal(linkTargetOf(MR, addons, always), BOARD);
});

test('an addon switched off is not asked', () => {
  const addons = [addon('board', () => assert.fail('asked'))];
  assert.equal(linkTargetOf(MR, addons, () => false), null);
});

test('only an http address is opened', () => {
  for (const answer of ['javascript:alert(1)', 'file:///etc/passwd', '/relative', 42, {}, '', undefined]) {
    assert.equal(linkTargetOf(MR, [addon('a', () => answer)], always), null, String(answer));
  }
});

test('a link that is not a web address is not offered', () => {
  for (const url of ['#', 'mailto:a@example.com', '', null]) {
    assert.equal(linkTargetOf(url, [addon('a', () => assert.fail('asked'))], always), null);
  }
});

function page(linkFor) {
  const listeners = {};
  const opened = [];
  setupAddonLinks({ addEventListener: (type, fn) => { listeners[type] = fn; } }, { addons: () => [addon('board', linkFor)], isOn: always, open: (url) => opened.push(url) });
  const fire = (type, { href = MR, ...event } = {}) => {
    let isPrevented = false;
    listeners[type]({ button: 0, shiftKey: false, defaultPrevented: false, target: { closest: () => (href === null ? null : { getAttribute: () => href }) }, preventDefault: () => { isPrevented = true; }, ...event });
    return isPrevented;
  };
  return { fire, opened };
}

test('a click and a middle click open the addon address instead of the link', () => {
  const { fire, opened } = page(() => BOARD);
  assert.deepEqual([fire('click'), fire('auxclick', { button: 1 })], [true, true]);
  assert.deepEqual(opened, [BOARD, BOARD]);
});

test('shift, the right button, a handled click and an unclaimed link stay with the browser', () => {
  const { fire, opened } = page(() => BOARD);
  assert.deepEqual([fire('click', { shiftKey: true }), fire('auxclick', { button: 2 }), fire('click', { defaultPrevented: true }), fire('click', { href: null })], [false, false, false, false]);
  const unclaimed = page(() => null);
  assert.equal(unclaimed.fire('click'), false);
  assert.deepEqual([...opened, ...unclaimed.opened], []);
});
