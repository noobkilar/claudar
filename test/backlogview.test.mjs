import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backlogSections, ticketLabel, taskStartPrefill, changedFields } from '../web/format.js';

const task = (id, over = {}) => ({ id, title: `T ${id}`, note: null, repo: null, status: 'open', ticket: null, createdAt: '2026-12-01T00:00:00Z', ...over });

test('a ticket is named by its number or key, else by its host', () => {
  assert.equal(ticketLabel('https://github.com/o/r/issues/102'), '#102');
  assert.equal(ticketLabel('https://gitlab.com/o/r/-/merge_requests/3'), '!3');
  assert.equal(ticketLabel('https://x.atlassian.net/browse/ABC-12'), 'ABC-12');
  assert.equal(ticketLabel('https://app.clickup.com/t/86abc'), 'app.clickup.com');
  assert.equal(ticketLabel('http://['), 'http://[');
});

test('open tasks by repo, newest first, the done ones apart, filtered on title, repo and ticket', () => {
  const tasks = [
    task('a', { repo: 'api', createdAt: '2026-12-01T00:00:00Z' }),
    task('b', { repo: 'api', createdAt: '2026-12-02T00:00:00Z' }),
    task('c', { status: 'done' }),
    task('d', { ticket: { url: 'https://x.test/issues/7' } }),
  ];
  const seen = (query) => { const s = backlogSections(tasks, query); return [s.open.map((g) => [g.repo, g.tasks.map((t) => t.id).join('')]), s.done.map((t) => t.id)]; };
  assert.deepEqual(seen(''), [[['api', 'ba'], [null, 'd']], ['c']]);
  assert.deepEqual(seen('#7'), [[[null, 'd']], []]);
  assert.deepEqual(seen('API'), [[['api', 'ba']], []]);
});

test('starting from a task fills the form and ends the prompt with its marker', () => {
  assert.deepEqual(taskStartPrefill(task('0a1b2c', { title: 'Tests', note: 'hub', repo: 'claudar', ticket: { url: 'https://x.test/issues/7' } })),
    { title: 'Tests', repo: 'claudar', todo: '0a1b2c', prompt: 'Tests\n\nhub\n\nTicket : https://x.test/issues/7\n\n[todo:0a1b2c]' });
  assert.equal(taskStartPrefill(task('0a1b2c')).repo, null);
});

test('saving an edit sends only what the form changed', () => {
  assert.deepEqual(changedFields({ title: 'a', note: '', ticketUrl: '' }, { title: 'a', note: 'n', ticketUrl: '' }), { note: 'n' });
});

test('a task started as an orchestrator opens the form with the box checked', () => {
  assert.equal(taskStartPrefill(task('0a1b2c'), { isOrchestrator: true }).isOrchestrator, true);
  assert.equal('isOrchestrator' in taskStartPrefill(task('0a1b2c'), { isOrchestrator: false }), false);
});

test('the task prompt labels its ticket in the interface language', () => {
  const withTicket = task('0a1b2c', { title: 'Tests', ticket: { url: 'https://x.test/issues/7' } });
  assert.match(taskStartPrefill(withTicket, { language: 'en' }).prompt, /\nTicket: https:\/\/x\.test\/issues\/7\n/);
  assert.match(taskStartPrefill(withTicket, { language: 'fr' }).prompt, /\nTicket : https:/);
});
