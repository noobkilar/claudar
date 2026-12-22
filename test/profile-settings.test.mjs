import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
const { changedValues, profileDraftOf } = await import('../web/profile-settings.js');

const fields = [
  { key: 'workspace', type: 'path', value: null },
  { key: 'ticketPrefixes', type: 'list', value: ['ABC'] },
  { key: 'modNoticeEndings', type: 'lines', value: null },
  { key: 'apis', type: 'json', value: null },
  { key: 'jira', type: 'object', value: { site: 'https://a.example', extra: 1 }, fields: [{ key: 'site', type: 'url', value: 'https://a.example' }, { key: 'tokenFile', type: 'path', value: null }] },
  { key: 'chatmode', type: 'object', value: null, fields: [{ key: 'socket', type: 'text', value: null }] },
];
const changedAfter = (edit) => { const draft = profileDraftOf(fields); edit(draft); return changedValues(fields, draft); };

test('an untouched draft changes nothing', () => {
  assert.deepEqual(changedAfter(() => {}), {});
});

test('only the edited sub-field is sent', () => {
  assert.deepEqual(changedAfter((d) => { d.jira.values.site = 'https://b.example'; }), { jira: { site: 'https://b.example' } });
});

test('an integration switched off is removed, switched on empty stays on', () => {
  assert.deepEqual(changedAfter((d) => { d.jira.isOn = false; }), { jira: null });
  assert.deepEqual(changedAfter((d) => { d.chatmode.isOn = true; }), { chatmode: {} });
});

test('lists split on commas, lines on newlines, an emptied field is removed', () => {
  assert.deepEqual(changedAfter((d) => { d.ticketPrefixes = 'ABC, QAT,'; }), { ticketPrefixes: ['ABC', 'QAT'] });
  assert.deepEqual(changedAfter((d) => { d.modNoticeEndings = 'one\n\n two, three '; }), { modNoticeEndings: ['one', 'two, three'] });
  assert.deepEqual(changedAfter((d) => { d.ticketPrefixes = ''; }), { ticketPrefixes: [] });
});

test('apis is parsed as JSON and a bad one names its field', () => {
  assert.deepEqual(changedAfter((d) => { d.apis = '{"list":{}}'; }), { apis: { list: {} } });
  assert.throws(() => changedAfter((d) => { d.apis = '{ nope'; }), (e) => e.key === 'apis');
});

test('a map is edited as JSON', () => {
  const gitlab = [{ key: 'gitlab', type: 'object', value: null, fields: [{ key: 'groupOf', type: 'map', value: null }] }];
  const draft = profileDraftOf(gitlab);
  draft.gitlab = { isOn: true, values: { groupOf: '{"api":"acme"}' } };
  assert.deepEqual(changedValues(gitlab, draft), { gitlab: { groupOf: { api: 'acme' } } });
});

test('a bad JSON sub-field is named with its integration', () => {
  const gitlab = [{ key: 'gitlab', type: 'object', value: null, fields: [{ key: 'groupOf', type: 'map', value: null }] }];
  const draft = profileDraftOf(gitlab);
  draft.gitlab = { isOn: true, values: { groupOf: '{ nope' } };
  assert.throws(() => changedValues(gitlab, draft), (e) => e.key === 'gitlab.groupOf');
});

test('one forge host is sent as text, several as a list', () => {
  const forge = [{ key: 'github', type: 'object', value: {}, fields: [{ key: 'host', type: 'hosts', value: null }] }];
  const sent = (text) => { const draft = profileDraftOf(forge); draft.github.values.host = text; return changedValues(forge, draft).github.host; };
  assert.equal(sent('ghe.example.com'), 'ghe.example.com');
  assert.deepEqual(sent('a.example.com, b.example.com'), ['a.example.com', 'b.example.com']);
});

test('a number is sent as a number, anything else as typed so the server refuses it', () => {
  const numbers = [{ key: 'autoCompactWindow', type: 'number', value: 500000 }];
  const after = (text) => changedValues(numbers, { autoCompactWindow: text }).autoCompactWindow;
  assert.deepEqual(changedValues(numbers, profileDraftOf(numbers)), {});
  assert.equal(after(' 400000 '), 400000);
  assert.equal(after('400k'), '400k');
  assert.equal(after(''), '');
});
