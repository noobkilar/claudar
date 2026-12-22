import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sessionsNow } from '../src/now.mjs';

const NOW = Date.parse('2026-11-09T19:00:00Z');
const line = (session, at, extra = {}) => ({ at, session, event: 'UserPromptSubmit', repo: 'api', branch: 'stories/ABC-1-x', ticket: 'ABC-1', ...extra });
const digest = (title, extra = {}) => ({ found: true, title, cwd: '/w/api', lastPrompt: 'fix the list', edits: [], ...extra });

test('a session seen inside the window is listed with its name, its work and what it was last asked', () => {
  const [s] = sessionsNow({ lines: [line('a', '2026-11-09T18:40:00Z')], digests: { a: digest('liste V3') }, now: NOW, windowMs: 3600000 });
  assert.deepEqual(
    { session: s.session, title: s.title, repo: s.repo, branch: s.branch, ticket: s.ticket, cwd: s.cwd, lastPrompt: s.lastPrompt, lastAt: s.lastAt },
    { session: 'a', title: 'liste V3', repo: 'api', branch: 'stories/ABC-1-x', ticket: 'ABC-1', cwd: '/w/api', lastPrompt: 'fix the list', lastAt: '2026-11-09T18:40:00Z' },
  );
});

test('a session last seen before the window, the asking session and a headless session are left out', () => {
  const lines = [line('old', '2026-11-09T17:00:00Z'), line('me', '2026-11-09T18:59:00Z'), line('bot', '2026-11-09T18:50:00Z'), line('a', '2026-11-09T18:30:00Z')];
  const digests = { old: digest('old'), me: digest('me'), bot: digest(null), a: digest('a') };
  assert.deepEqual(sessionsNow({ lines, digests, now: NOW, windowMs: 3600000, self: 'me' }).map((s) => s.session), ['a']);
});

test('a session whose last event is Stop is waiting for its developer, otherwise it is working', () => {
  const lines = [line('a', '2026-11-09T18:40:00Z'), line('a', '2026-11-09T18:45:00Z', { event: 'Stop' }), line('b', '2026-11-09T18:50:00Z')];
  const states = Object.fromEntries(sessionsNow({ lines, digests: { a: digest('a'), b: digest('b') }, now: NOW, windowMs: 3600000 }).map((s) => [s.session, s.state]));
  assert.deepEqual(states, { a: 'waiting', b: 'working' });
});

test('the most recent session comes first, and each lists the last files it edited', () => {
  const edits = ['x.php', 'y.php', 'x.php', 'z.php'].map((file, i) => ({ at: `2026-11-09T18:0${i}:00Z`, file }));
  const lines = [line('a', '2026-11-09T18:10:00Z'), line('b', '2026-11-09T18:20:00Z')];
  const list = sessionsNow({ lines, digests: { a: digest('a', { edits }), b: digest('b') }, now: NOW, windowMs: 3600000 });
  assert.deepEqual(list.map((s) => s.session), ['b', 'a']);
  assert.deepEqual(list[1].files, ['z.php', 'x.php', 'y.php']);
});

test('the ticket is the last one the session logged, even when its latest line carries none', () => {
  const lines = [line('a', '2026-11-09T18:10:00Z'), line('a', '2026-11-09T18:20:00Z', { ticket: null })];
  assert.equal(sessionsNow({ lines, digests: { a: digest('a') }, now: NOW, windowMs: 3600000 })[0].ticket, 'ABC-1');
});
