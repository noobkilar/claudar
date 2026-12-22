import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const load = (name) => JSON.parse(readFileSync(`${root}test/fixtures/${name}`, 'utf8'));

const inventory = load('rule-inventory.json');
const coverage = load('rule-coverage.json');
const byId = new Map(coverage.map((entry) => [entry.id, entry]));
const isRule = (target) => /^(practices\/)?rules\/[^/]+\.md$/.test(target);

test('every inventory instruction has exactly one coverage entry', () => {
  assert.deepEqual(inventory.filter(({ id }) => !byId.has(id)).map(({ id }) => id), []);
  assert.equal(byId.size, coverage.length, 'duplicate ids in the coverage table');
  assert.equal(coverage.length, inventory.length, 'entries for unknown ids');
});

test('every coverage target exists and carries its quote', () => {
  for (const { id, target, quote } of coverage) {
    assert.ok(existsSync(`${root}${target}`), `${id}: missing target ${target}`);
    assert.ok(quote && readFileSync(`${root}${target}`, 'utf8').includes(quote), `${id}: quote not found in ${target}`);
  }
});

test('a prohibition stays in a rule, never in a skill', () => {
  const moved = inventory.filter(({ id, kind }) => kind === 'prohibition' && byId.has(id) && !isRule(byId.get(id).target));
  assert.deepEqual(moved.map(({ id }) => id), []);
});
