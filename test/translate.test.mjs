import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTranslator, translatePrompt } from '../server/translate.mjs';
globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
const { isForeignText } = await import('../web/i18n.js');

const fakeRunner = (answer) => {
  const jobs = [];
  const fetchImpl = async (url, opts = {}) => {
    if (opts.method === 'POST') { jobs.push(JSON.parse(opts.body)); return { ok: true, json: async () => ({ id: `j${jobs.length}` }) }; }
    return { ok: true, json: async () => ({ status: 'done', result: { text: answer } }) };
  };
  return { jobs, fetchImpl };
};

test('a subagent prompt in English reads as foreign in a French interface, and French or code does not', () => {
  assert.equal(isForeignText('Read-only investigation in the repos. Do not edit anything. Find and list, with file:line, what the scheduler does for each company.', 'fr'), true);
  assert.equal(isForeignText('Je vérifie tout de suite ce qui, en PROD, réagit au fait que la compagnie porte une paie.', 'fr'), false);
  assert.equal(isForeignText('```\nnode --test the test for this\n```', 'fr'), false);
  assert.equal(isForeignText('Je vérifie ce qui se passe dans la compagnie et pour les employés.', 'en'), true);
});

test('the prompt keeps code, paths and markdown untouched', () => {
  const p = translatePrompt('Find `app/Console/Kernel.php`', 'fr');
  assert.match(p, /français/);
  assert.match(p, /Find `app\/Console\/Kernel\.php`/);
});

test('a text is translated once by Haiku, then served from disk', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'tr-')), 'translations.json');
  const { jobs, fetchImpl } = fakeRunner('Cherche le planificateur.');
  const tr = createTranslator({ runner: { base: 'http://r', token: 't' }, file, fetchImpl, pollMs: 1 });
  assert.equal(await tr.translate('Find the scheduler.', 'fr'), 'Cherche le planificateur.');
  assert.equal(await tr.translate('Find the scheduler.', 'fr'), 'Cherche le planificateur.');
  assert.equal(jobs.length, 1);
  assert.deepEqual([jobs[0].mode, jobs[0].model, jobs[0].purpose], ['text', 'haiku', 'translate']);
  const again = createTranslator({ runner: { base: 'http://r', token: 't' }, file, fetchImpl, pollMs: 1 });
  assert.equal(await again.translate('Find the scheduler.', 'fr'), 'Cherche le planificateur.');
  assert.equal(jobs.length, 1);
});

test('without a runner nothing is translated, and the original stays', async () => {
  const tr = createTranslator({ runner: null, file: join(mkdtempSync(join(tmpdir(), 'tr-')), 't.json') });
  assert.equal(await tr.translate('Find it.', 'fr'), null);
});

test('several texts are translated in one job, the known ones served from the cache', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'tr-')), 't.json');
  const { jobs, fetchImpl } = fakeRunner('["Pousse la branche", "Lance les tests"]');
  const tr = createTranslator({ runner: { base: 'http://r', token: 't' }, file, fetchImpl, pollMs: 1 });
  assert.deepEqual(await tr.translateAll(['Push the branch', 'Run the tests', 'Push the branch'], 'fr'), ['Pousse la branche', 'Lance les tests', 'Pousse la branche']);
  assert.equal(jobs.length, 1);
  assert.deepEqual(await tr.translateAll(['Run the tests'], 'fr'), ['Lance les tests']);
  assert.equal(jobs.length, 1);
});

test('an answer of the wrong length translates nothing', async () => {
  const { fetchImpl } = fakeRunner('["un seul"]');
  const tr = createTranslator({ runner: { base: 'http://r', token: 't' }, file: join(mkdtempSync(join(tmpdir(), 'tr-')), 't.json'), fetchImpl, pollMs: 1 });
  assert.deepEqual(await tr.translateAll(['a b', 'c d'], 'fr'), [null, null]);
});
