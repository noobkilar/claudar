import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseContextReport, parseTokens } from '../server/contextreport.mjs';

const report = readFileSync(new URL('./fixtures/context-report.md', import.meta.url), 'utf8');

test('parseTokens reads k, M and the ~ estimate', () => {
  assert.equal(parseTokens('4.6k'), 4600);
  assert.equal(parseTokens('~480'), 480);
  assert.equal(parseTokens('1.2M'), 1_200_000);
  assert.equal(parseTokens('158'), 158);
  assert.equal(parseTokens(''), null);
});

test('the headline: model, used, window, percent', () => {
  const r = parseContextReport(report);
  assert.equal(r.model, 'claude-opus-5-5');
  assert.equal(r.used, 119_400);
  assert.equal(r.window, 400_000);
  assert.equal(r.percent, 30);
});

test('categories keep their order, and deferred ones are flagged', () => {
  const r = parseContextReport(report);
  assert.equal(r.categories.length, 12);
  assert.deepEqual(r.categories[0], { name: 'System prompt', tokens: 4600, percent: 1.1, isDeferred: false });
  assert.equal(r.categories.find((c) => c.name === 'MCP tools (deferred)').isDeferred, true);
  assert.equal(r.categories.find((c) => c.name === 'Free space').tokens, 247_600);
});

test('each detail table comes back with its rows, « and N more » as a rest', () => {
  const r = parseContextReport(report);
  assert.equal(r.tables['Memory Files'].rows[0].Tokens, '11.3k');
  assert.deepEqual(r.tables['Memory Files'].rest, { count: 33, tokens: 17_400 });
  assert.equal(r.tables['Other MCP tools, by server'].rows[0].Server, 'claude_ai_Compliance');
  assert.deepEqual(r.tables.Skills.rest, { count: 171, tokens: 6600 });
});

test('anything else is not a report', () => {
  assert.equal(parseContextReport('## Something else'), null);
  assert.equal(parseContextReport(null), null);
});
