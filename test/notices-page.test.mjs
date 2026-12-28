import { test } from 'node:test';
import assert from 'node:assert/strict';

const sent = [];
class FakeNotification {
  static permission = 'granted';
  constructor(title, options) { Object.assign(this, { title, options, isClosed: false }); sent.push(this); }
  close() { this.isClosed = true; }
}
const node = (tag) => ({ tag, setAttribute() {}, addEventListener() {}, append() {} });
let hasFocus = false;
globalThis.Node = Object;
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
globalThis.window = { Notification: FakeNotification, focus: () => { hasFocus = true; } };
globalThis.Notification = FakeNotification;
globalThis.document = { hidden: false, createElement: node, hasFocus: () => hasFocus, querySelector: () => null };

const { notifyDesktop } = await import('../web/notices.js');
const reset = () => { sent.length = 0; hasFocus = false; };

test('a session announced twice alerts twice: the second does not silently replace the first', () => {
  reset();
  notifyDesktop({ id: 'n1', title: 'Tour terminé', key: 'session-a' });
  notifyDesktop({ id: 'n2', title: 'Tour terminé', key: 'session-a' });
  assert.notEqual(sent[0].options.tag, sent[1].options.tag);
  assert.deepEqual(sent.map((n) => n.isClosed), [true, false]);
});

test('two sessions keep each their own notification', () => {
  reset();
  notifyDesktop({ id: 'n3', title: 'Tour terminé', key: 'session-b' });
  notifyDesktop({ id: 'n4', title: 'Tour terminé', key: 'session-c' });
  assert.deepEqual(sent.map((n) => n.isClosed), [false, false]);
});

test('two open pages ask for the same notice under one tag, so the system shows one', () => {
  reset();
  notifyDesktop({ id: 'n5', title: 'Tour terminé' });
  notifyDesktop({ id: 'n5', title: 'Tour terminé' });
  assert.equal(sent[0].options.tag, sent[1].options.tag);
});

test('nothing on the desktop while the page is looked at, unless it is a trial', () => {
  reset();
  hasFocus = true;
  notifyDesktop({ id: 'n6', title: 'x' });
  assert.equal(sent.length, 0);
  notifyDesktop({ id: 'n7', title: 'x', isForced: true });
  assert.equal(sent.length, 1);
});

test('a click brings the page forward and opens what is announced', () => {
  reset();
  let isOpened = false;
  notifyDesktop({ id: 'n8', title: 'x', onOpen: () => { isOpened = true; } });
  sent[0].onclick();
  assert.ok(isOpened && hasFocus && sent[0].isClosed);
});
