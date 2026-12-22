import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { draftSync, mergeDraft, sentDraftKey } from '../web/draftsync.js';
import { expandAttachments } from '../web/format.js';

test('a tab writes its draft back only while nobody else changed it', () => {
  let stored;
  const sync = draftSync(() => stored);
  sync.know(undefined);
  assert.equal(sync.isCurrent(), true, 'nothing stored, nothing known');
  stored = 100; sync.adopt();
  assert.equal(sync.isCurrent(), true);
  stored = 200;
  assert.equal(sync.isCurrent(), false, 'another tab wrote a newer draft');
  sync.adopt();
  assert.equal(sync.isCurrent(), true, 'typing here takes the draft over');
});

test('a draft another tab removed is not brought back by an idle tab', () => {
  let stored = 100;
  const sync = draftSync(() => stored);
  sync.adopt();
  stored = undefined;
  assert.equal(sync.isCurrent(), false);
});

test('a draft holding a new image is not the message sent with an earlier one', () => {
  const sent = sentDraftKey('[📎 image.png] ', [{ token: '[📎 image.png]', path: '/i/a.png', id: 'first' }]);
  assert.notEqual(sentDraftKey('[📎 image.png] ', [{ token: '[📎 image.png]', path: '/i/b.png', id: 'second' }]), sent);
  assert.notEqual(sentDraftKey('[📎 image.png] ', [{ token: '[📎 image.png]', path: '/i/a.png', id: 'pasted again' }]), sent);
  assert.equal(sentDraftKey('[📎 image.png]', [{ token: '[📎 image.png]', path: '/i/a.png', id: 'first' }]), sent);
  assert.equal(sentDraftKey(' go on '), 'go on');
  assert.equal(sentDraftKey('  ', []), '');
});

test('the composer draft, with its attachments, is the only draft kept across a reload', () => {
  const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /claudar:draft/);
});

test('a restored draft keeps its image when the box already holds one with the same name', () => {
  const mine = { token: '[📎 image.png]', path: '/a.png' };
  const held = { token: '[📎 image.png]', path: '/b.png' };
  const merged = mergeDraft({ value: 'voir [📎 image.png]', attached: [mine] }, { value: 'et [📎 image.png]', attached: [held] });
  assert.equal(merged.value, 'voir [📎 image.png]\net [📎 image.png 2]');
  assert.deepEqual(merged.attached.map((a) => a.token), ['[📎 image.png]', '[📎 image.png 2]']);
  assert.equal(expandAttachments(merged.value, merged.attached), 'voir /a.png\net /b.png');
});

test('a restored draft goes as it is into an empty box', () => {
  const held = { token: '[📎 image.png]', path: '/b.png' };
  assert.deepEqual(mergeDraft({ value: '  ', attached: [] }, { value: 'x [📎 image.png]', attached: [held] }), { value: 'x [📎 image.png]', attached: [held] });
});
