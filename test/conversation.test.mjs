import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entriesOf } from '../server/conversation.mjs';

const at = '2026-12-08T10:00:00.000Z';
const user = (content, extra = {}) => ({ type: 'user', timestamp: at, message: { role: 'user', content }, ...extra });
const assistant = (content) => ({ type: 'assistant', timestamp: at, message: { content } });

test('a typed prompt', () => {
  assert.deepEqual(entriesOf(user('hello')), [{ at, kind: 'prompt', text: 'hello' }]);
});

test('a slash command', () => {
  assert.deepEqual(entriesOf(user('<command-name>/cab</command-name><command-args></command-args>')), [{ at, kind: 'command', text: '/cab' }]);
});

test('a reply and visible thinking', () => {
  assert.deepEqual(entriesOf(assistant([{ type: 'thinking', thinking: 'hmm' }, { type: 'thinking', thinking: '' }, { type: 'text', text: 'done' }])), [
    { at, kind: 'thinking', text: 'hmm' },
    { at, kind: 'reply', text: 'done' },
  ]);
});

test('a tool call', () => {
  assert.deepEqual(entriesOf(assistant([{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }])), [{ at, kind: 'tool', id: 't1', name: 'Bash', summary: 'ls', input: { command: 'ls' } }]);
});

test('tool_result with is_error gives isError true', () => {
  assert.deepEqual(entriesOf(user([{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: 'boom' }])), [{ at, kind: 'tool_result', id: 't1', isError: true, text: 'boom', size: 4 }]);
});

test('a question with its options and multiSelect', () => {
  const line = assistant([{ type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: { questions: [{ header: 'Port', question: 'Which port?', multiSelect: false, options: [{ label: '3020' }, { label: '3030' }] }] } }]);
  assert.deepEqual(entriesOf(line), [{ at, kind: 'question', toolUseId: 'q1', questions: [{ header: 'Port', text: 'Which port?', options: ['3020', '3030'], multiSelect: false }] }]);
});

test('a question keeps its option descriptions when one is not empty', () => {
  const line = assistant([{ type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: { questions: [{ header: 'Port', question: 'Which port?', options: [{ label: '3020', description: 'default' }, { label: '3030' }] }] } }]);
  assert.deepEqual(entriesOf(line)[0].questions[0].descriptions, ['default', '']);
});

test('the answer to a question', () => {
  const line = user([{ type: 'tool_result', tool_use_id: 'q1', content: 'ok' }], {
    toolUseResult: { questions: [{ question: 'Which port?', header: 'Port' }], answers: { 'Which port?': '3020' }, annotations: { 'Which port?': { notes: 'fine' } } },
  });
  assert.deepEqual(entriesOf(line), [
    { at, kind: 'tool_result', id: 'q1', isError: false, text: 'ok', size: 2 },
    { at, kind: 'answer', answers: [{ header: 'Port', choice: '3020', notes: 'fine' }], toolUseId: 'q1' },
  ]);
});

test('interrupt line gives an interrupt entry', () => {
  assert.deepEqual(entriesOf(user([{ type: 'text', text: '[Request interrupted by user]' }])), [{ at, kind: 'interrupt' }]);
  assert.deepEqual(entriesOf(user('[Request interrupted by user for tool use]')), [{ at, kind: 'interrupt' }]);
});

test('typed mid-turn gives a prompt', () => {
  const line = { type: 'attachment', timestamp: at, attachment: { type: 'queued_command', origin: { kind: 'human' }, prompt: 'also this' } };
  assert.deepEqual(entriesOf(line), [{ at, kind: 'prompt', text: 'also this' }]);
});

test('turn duration', () => {
  assert.deepEqual(entriesOf({ type: 'system', subtype: 'turn_duration', durationMs: 1234, timestamp: at }), [{ at, kind: 'turn', ms: 1234 }]);
});

test('sidechain and meta lines give nothing', () => {
  assert.deepEqual(entriesOf(user('x', { isSidechain: true })), []);
  assert.deepEqual(entriesOf(user('x', { isMeta: true })), []);
});

test('a prompt pasted whole is a prompt marked isPasted', () => {
  assert.deepEqual(entriesOf(user('\n\n<pasted_content id="25fd">\nFais le point\n</pasted_content>')), [{ at, kind: 'prompt', text: 'Fais le point', isPasted: true }]);
});

import { setImageSink } from '../server/conversation.mjs';

test('an image pasted in the terminal is handed to the image sink and named on the prompt', () => {
  const seen = [];
  setImageSink((buffer, type) => { seen.push([buffer.toString(), type]); return 'abcdef0123456789.png'; });
  const line = { type: 'user', timestamp: '2026-12-09T10:00:00Z', message: { role: 'user', content: [
    { type: 'text', text: 'regarde [Image #1]' },
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: Buffer.from('png!').toString('base64') } },
  ] } };
  const [entry] = entriesOf(line);
  setImageSink(null);
  assert.equal(entry.kind, 'prompt');
  assert.equal(entry.text, 'regarde [Image #1]');
  assert.deepEqual(entry.images, ['abcdef0123456789.png']);
  assert.deepEqual(seen, [['png!', 'image/png']]);
});

test('a message typed mid-turn keeps its images', () => {
  setImageSink(() => 'abcdef0123456789.png');
  const [entry] = entriesOf({ type: 'attachment', timestamp: '2026-12-09T10:00:00Z', attachment: { type: 'queued_command', origin: { kind: 'human' }, prompt: [{ type: 'text', text: '[Image #1] vois' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'cG5n' } }] } });
  setImageSink(null);
  assert.equal(entry.text, '[Image #1] vois');
  assert.deepEqual(entry.images, ['abcdef0123456789.png']);
});

test('an answer carries the id of the question it answers', () => {
  const entries = entriesOf({ type: 'user', timestamp: '2026-12-09T10:00:00Z', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_q' }] }, toolUseResult: { questions: [{ question: 'Où ?', header: 'Addons' }], answers: { 'Où ?': 'Bords' } } });
  assert.equal(entries.find((e) => e.kind === 'answer').toolUseId, 'toolu_q');
});

test('a pasted message typed mid-turn is unwrapped like any pasted prompt', () => {
  const [entry] = entriesOf({ type: 'attachment', timestamp: '2026-12-09T10:00:00Z', attachment: { type: 'queued_command', origin: { kind: 'human' }, prompt: '<pasted_content id="398b">\nles rules par repo\n</pasted_content id="398b">' } });
  assert.equal(entry.text, 'les rules par repo');
  assert.equal(entry.isPasted, true);
});

test('a compaction is its own entry, and its summary is not shown as something Dev typed', () => {
  assert.deepEqual(entriesOf({ type: 'system', subtype: 'compact_boundary', timestamp: 't', compactMetadata: { trigger: 'auto', preTokens: 258878 } }), [{ at: 't', kind: 'compact', trigger: 'auto', preTokens: 258878 }]);
  const [summary] = entriesOf({ type: 'user', isCompactSummary: true, timestamp: 't', message: { content: 'This session is being continued… Summary: did things' } });
  assert.equal(summary.kind, 'compact_summary');
  assert.match(summary.text, /did things/);
});

test('a ! command typed in the prompt shows as a shell command, then its output', () => {
  assert.deepEqual(entriesOf(user('<bash-input>systemctl --user restart xdg-desktop-portal</bash-input>')), [{ at, kind: 'shell', text: 'systemctl --user restart xdg-desktop-portal' }]);
  assert.deepEqual(entriesOf(user('<bash-stdout>done\n</bash-stdout><bash-stderr>warn</bash-stderr>')), [{ at, kind: 'shell_output', stdout: 'done', stderr: 'warn' }]);
  assert.deepEqual(entriesOf(user('<bash-stdout></bash-stdout><bash-stderr></bash-stderr>')), [{ at, kind: 'shell_output', stdout: '', stderr: '' }]);
});

test('a local slash command (/context) shows as a command, then its output with its colours', () => {
  const sys = (content) => ({ type: 'system', subtype: 'local_command', timestamp: at, content, isMeta: false });
  assert.deepEqual(entriesOf(sys('<command-name>/context</command-name>\n<command-message>context</command-message>\n<command-args>all</command-args>')), [{ at, kind: 'command', text: '/context all' }]);
  assert.deepEqual(entriesOf(sys('<local-command-stdout> \u001b[1mContext usage\u001b[22m\n42k</local-command-stdout>')), [{ at, kind: 'command_output', text: '\u001b[1mContext usage\u001b[22m\n42k', isError: false }]);
  assert.deepEqual(entriesOf(sys('<local-command-stderr>nope</local-command-stderr>')), [{ at, kind: 'command_output', text: 'nope', isError: true }]);
  assert.deepEqual(entriesOf(sys('<local-command-stdout></local-command-stdout>')), []);
});

test('a tool keeps its arguments, every long string cut', async () => {
  const { toolInputOf } = await import('../server/conversation.mjs');
  const big = 'x'.repeat(20_000);
  const out = toolInputOf({ file_path: '/a', content: big, nested: { edits: [{ old_string: big }] } });
  assert.equal(out.file_path, '/a');
  assert.ok(out.content.length < 12_100 && out.content.endsWith('8000 caractères de plus)'));
  assert.ok(out.nested.edits[0].old_string.length < 12_100);
  assert.deepEqual(toolInputOf(null), {});
});

test('a tool result keeps its text: a string, or the text blocks joined with an image marked', () => {
  const text = (content) => entriesOf(user([{ type: 'tool_result', tool_use_id: 't', content }]))[0];
  assert.equal(text('a\nb').text, 'a\nb');
  assert.equal(text([{ type: 'text', text: 'un' }, { type: 'image', source: {} }, { type: 'text', text: 'deux' }]).text, 'un\n[image]\ndeux');
  assert.equal(text(undefined).text, '');
});

test('a long tool result is cut and says how long it was', () => {
  const r = entriesOf(user([{ type: 'tool_result', tool_use_id: 't', content: 'x'.repeat(30000) }]))[0];
  assert.equal(r.size, 30000);
  assert.ok(r.text.length < 20100);
  assert.ok(r.text.startsWith('xxx'));
});
