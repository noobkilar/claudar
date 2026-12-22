import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { digest, findTranscript } from '../src/transcripts.mjs';

const FIXTURE = new URL('./fixtures/transcript.jsonl', import.meta.url).pathname;
const SESSION = 'cccccccc-0000-0000-0000-000000000003';

test('digest of a transcript keeps the metadata of the work', async () => {
  const d = await digest(FIXTURE);
  assert.equal(d.cwd, '/home/dev/projects/api');
  assert.equal(d.first, '2026-10-22T14:00:00.000Z');
  assert.equal(d.last, '2026-10-22T14:07:00.000Z');
  assert.deepEqual(d.commits.map((c) => c.at), ['2026-10-22T14:03:00.000Z', '2026-10-22T14:06:00.000Z']);
  assert.match(d.commits[1].command, /git merge --no-ff/);
  assert.deepEqual(d.edited, ['/home/dev/projects/api/app/Mail.php']);
  assert.deepEqual(d.skills, ['superpowers:brainstorming']);
  assert.deepEqual(d.jiraKeys, ['ABC-7']);
  assert.equal(d.lastPrompt, 'now merge it and look at ABC-8 too');
});

test('a missing transcript digests to nothing, without throwing', async () => {
  const d = await digest(null);
  assert.deepEqual(d, { cwd: null, cwds: [], title: null, first: null, last: null, commits: [], edited: [], skills: [], jiraKeys: [], lastPrompt: null, prompts: [], edits: [] });
});

test('the transcript of a session is found under any project directory', () => {
  const root = mkdtempSync(join(tmpdir(), 'dj-projects-'));
  mkdirSync(join(root, '-home-dev-projects-api'));
  copyFileSync(FIXTURE, join(root, '-home-dev-projects-api', `${SESSION}.jsonl`));
  assert.equal(findTranscript(root, SESSION), join(root, '-home-dev-projects-api', `${SESSION}.jsonl`));
  assert.equal(findTranscript(root, 'dddddddd-0000-0000-0000-000000000004'), null);
  assert.equal(findTranscript(join(root, 'absent'), SESSION), null);
});

test('a long prompt is cut to 200 characters', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dj-long-'));
  const path = join(root, 'long.jsonl');
  const { writeFileSync } = await import('node:fs');
  writeFileSync(path, JSON.stringify({ type: 'user', timestamp: '2026-10-22T14:00:00.000Z', message: { role: 'user', content: 'x'.repeat(500) } }) + '\n');
  assert.equal((await digest(path)).lastPrompt.length, 200);
});

test('a session spanning several days digests only the window asked for', async () => {
  const d = await digest(FIXTURE, { from: Date.parse('2026-10-22T14:02:30Z'), to: Date.parse('2026-10-22T14:05:30Z') });
  assert.deepEqual(d.commits.map((c) => c.at), ['2026-10-22T14:03:00.000Z']);
  assert.deepEqual(d.edited, []);
  assert.deepEqual(d.skills, []);
  assert.deepEqual(d.jiraKeys, ['ABC-7']);
  assert.equal(d.first, '2026-10-22T14:03:00.000Z');
  assert.equal(d.last, '2026-10-22T14:05:00.000Z');
  assert.equal(d.cwd, '/home/dev/projects/api');
});

test("a session's subagents are part of its work", async () => {
  const { findTranscripts, digestAll } = await import('../src/transcripts.mjs');
  const { writeFileSync } = await import('node:fs');
  const root = mkdtempSync(join(tmpdir(), 'dj-sub-'));
  const project = join(root, '-home-dev-projects-api');
  mkdirSync(join(project, SESSION, 'subagents'), { recursive: true });
  copyFileSync(FIXTURE, join(project, `${SESSION}.jsonl`));
  const sub = join(project, SESSION, 'subagents', 'agent-a1.jsonl');
  writeFileSync(sub, JSON.stringify({ type: 'assistant', timestamp: '2026-10-22T14:10:00.000Z', cwd: '/home/dev/wt/api', isSidechain: true, message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'git commit -m "[BUGFIX] #ABC-9"' } }] } }) + '\n');
  const paths = findTranscripts(root, SESSION);
  assert.deepEqual(paths, [join(project, `${SESSION}.jsonl`), sub]);
  const d = await digestAll(paths);
  assert.equal(d.cwd, '/home/dev/projects/api');
  assert.deepEqual(d.commits.map((c) => c.at), ['2026-10-22T14:03:00.000Z', '2026-10-22T14:06:00.000Z', '2026-10-22T14:10:00.000Z']);
  assert.equal(d.last, '2026-10-22T14:10:00.000Z');
  assert.equal(d.lastPrompt, 'now merge it and look at ABC-8 too');
  assert.deepEqual(d.cwds, ['/home/dev/projects/api', '/home/dev/wt/api']);
});

test('the directory a commit ran in is read from its command', async () => {
  const { writeFileSync } = await import('node:fs');
  const path = join(mkdtempSync(join(tmpdir(), 'dj-cd-')), 't.jsonl');
  const call = (command) => JSON.stringify({ type: 'assistant', timestamp: '2026-10-22T14:00:00.000Z', cwd: '/home/dev', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command } }] } });
  writeFileSync(path, [call('cd /home/dev/wt/spa && git commit -m x'), call('git -C /home/dev/api merge --no-ff y')].join('\n'));
  const d = await digest(path);
  assert.deepEqual(d.commits.map((c) => c.dir), ['/home/dev/wt/spa', '/home/dev/api']);
  assert.deepEqual(d.cwds, ['/home/dev', '/home/dev/wt/spa', '/home/dev/api']);
});

test('the session is named by its own name first, then by its latest generated title', async () => {
  const { writeFileSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'dj-title-'));
  const generated = join(dir, 'a.jsonl');
  writeFileSync(generated, [{ type: 'ai-title', aiTitle: 'Premier titre' }, { type: 'ai-title', aiTitle: 'Bugs de permissions' }].map((l) => JSON.stringify(l)).join('\n'));
  assert.equal((await digest(generated, { from: 0, to: 1 })).title, 'Bugs de permissions');
  const named = join(dir, 'b.jsonl');
  writeFileSync(named, [{ type: 'ai-title', aiTitle: 'Bugs de permissions' }, { type: 'agent-name', agentName: 'prod account smoke tests' }].map((l) => JSON.stringify(l)).join('\n'));
  assert.equal((await digest(named)).title, 'prod account smoke tests');
  assert.equal((await digest(null)).title, null);
});

test('the prompts and the edits are kept with their time', async () => {
  const d = await digest(FIXTURE);
  assert.deepEqual(d.prompts, [
    { at: '2026-10-22T14:00:00.000Z', text: 'Fix the boarding email for ABC-7' },
    { at: '2026-10-22T14:05:00.000Z', text: 'now merge it and look at ABC-8 too' },
  ]);
  assert.deepEqual(d.edits, [
    { at: '2026-10-22T14:01:00.000Z', file: '/home/dev/projects/api/app/Mail.php' },
    { at: '2026-10-22T14:02:00.000Z', file: '/home/dev/projects/api/app/Mail.php' },
  ]);
});

test('only what the developer typed counts as a prompt', async () => {
  const { writeFileSync } = await import('node:fs');
  const path = join(mkdtempSync(join(tmpdir(), 'dj-meta-')), 't.jsonl');
  const user = (content, extra = {}) => JSON.stringify({ type: 'user', timestamp: '2026-10-22T14:00:00.000Z', message: { role: 'user', content }, ...extra });
  writeFileSync(path, [
    user('Base directory for this skill: /x', { isMeta: true }),
    user('<task-notification>done</task-notification>'),
    user('<command-message>relaunch</command-message>\n<command-name>/relaunch</command-name>'),
    user([{ type: 'text', text: 'regarde cette capture' }, { type: 'image', source: {} }]),
    user('fait tout sa natif'),
  ].join('\n'));
  assert.deepEqual((await digest(path)).prompts.map((p) => p.text), ['/relaunch', 'regarde cette capture', 'fait tout sa natif']);
});
