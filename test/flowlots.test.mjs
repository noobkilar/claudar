import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateLots, touchesOverlap, instanceKey, parseInstanceKey, readyLots, withIntegrate } from '../server/flowlots.mjs';
import { validateFlow } from '../server/flow.mjs';

const lot = (id, extra = {}) => ({ id, repo: 'claudar', needs: [], touches: [`${id}/**`], ...extra });
const check = (value, options = {}) => validateLots(value, { repo: 'claudar', isFile: () => true, ...options });
const refusal = (value, pattern, options) => {
  const { errors } = check(value, options);
  assert.ok(errors.length >= 1, 'expected a refusal');
  assert.match(errors[0], pattern);
};

test('a valid lots.json comes back as is, without errors', () => {
  const value = [lot('api'), lot('page', { needs: ['api'] })];
  assert.deepEqual(check(value), { lots: value, errors: [] });
});

test('a value that is not a list of 1 to 8 lots is refused', () => {
  refusal({}, /lots/);
  refusal([], /1 to 8/);
  refusal(Array.from({ length: 9 }, (_, index) => lot(`l${index}`)), /1 to 8/);
});

test('an id outside the pattern, "fix" or a duplicate is refused, naming the lot and the field', () => {
  refusal([lot('Bad id')], /lot "Bad id".*id/);
  refusal([lot('fix')], /lot "fix".*id/);
  refusal([lot('a'), lot('a')], /lot "a".*id.*twice/);
  refusal([{ ...lot('a'), id: 7 }], /id/);
});

test('another repo is refused, naming the lot and repo', () => {
  refusal([lot('a', { repo: 'other' })], /lot "a".*repo.*another repo is not supported yet/);
  refusal([lot('a', { repo: 3 })], /lot "a".*repo/);
});

test('needs naming an unknown lot, itself, or a cycle is refused', () => {
  refusal([lot('a', { needs: ['ghost'] })], /lot "a".*needs.*ghost/);
  refusal([lot('a', { needs: ['a'] })], /lot "a".*needs/);
  refusal([lot('a', { needs: ['b'] }), lot('b', { needs: ['a'] })], /lot "a".*needs.*cycle/);
  refusal([lot('a', { needs: 'b' })], /lot "a".*needs/);
});

test('touches that are empty, long, absolute, with .. or too many are refused', () => {
  refusal([lot('a', { touches: [] })], /lot "a".*touches.*1 to 20/);
  refusal([lot('a', { touches: Array.from({ length: 21 }, (_, index) => `d${index}/**`) })], /lot "a".*touches.*1 to 20/);
  refusal([lot('a', { touches: ['x'.repeat(201)] })], /lot "a".*touches.*200/);
  refusal([lot('a', { touches: ['/etc/**'] })], /lot "a".*touches.*absolute/);
  refusal([lot('a', { touches: ['server/../web/**'] })], /lot "a".*touches.*\.\./);
  refusal([lot('a', { touches: [3] })], /lot "a".*touches/);
});

test('an unknown field is refused', () => {
  refusal([lot('a', { color: 'red' })], /lot "a".*color/);
});

test('a lot with no lot file is refused', () => {
  refusal([lot('a'), lot('b')], /lot "b".*lots\/b\.md/, { isFile: (id) => id === 'a' });
});

test('touchesOverlap is conservative on literal prefixes', () => {
  assert.equal(touchesOverlap(['server/**'], ['server/flowwork.mjs']), true);
  assert.equal(touchesOverlap(['server/**'], ['web/**']), false);
  assert.equal(touchesOverlap(['**/*.mjs'], ['web/**']), true);
  assert.equal(touchesOverlap(['server/*.mjs'], ['server/sub/**']), true);
  assert.equal(touchesOverlap(['server/**'], ['server-extra/**']), false);
  assert.equal(touchesOverlap(['web/a.js', 'server/**'], ['test/**', 'server/flow*.mjs']), true);
  assert.equal(touchesOverlap([], ['server/**']), false);
});

test('an instance key round trips', () => {
  assert.equal(instanceKey('build', 'api'), 'build@api');
  assert.deepEqual(parseInstanceKey('build@api'), { gate: 'build', lot: 'api' });
  assert.deepEqual(parseInstanceKey('validate'), { gate: 'validate', lot: null });
});

test('readyLots honours needs, overlap with a running lot and maxParallel', () => {
  const lots = [lot('api', { touches: ['server/**'] }), lot('page', { touches: ['web/**'] }), lot('docs', { touches: ['docs/**'], needs: ['api'] }), lot('srv', { touches: ['server/x.mjs'] })];
  const ready = (extra) => readyLots({ lots, passed: new Set(), running: [], maxParallel: 3, ...extra });
  assert.deepEqual(ready({}), ['api', 'page']);
  assert.deepEqual(ready({ maxParallel: 1 }), ['api']);
  assert.deepEqual(ready({ running: ['api'] }), ['page']);
  assert.deepEqual(ready({ running: ['page'], maxParallel: 1 }), []);
  assert.deepEqual(ready({ passed: new Set(['api']) }), ['page', 'docs', 'srv']);
  assert.deepEqual(ready({ passed: new Set(['api', 'page']), maxParallel: 5 }), ['docs', 'srv']);
});

test('withIntegrate adds the built-in gate and makes the gates that need build wait for it', () => {
  const base = JSON.parse(readFileSync(new URL('../flows/default.json', import.meta.url), 'utf8'));
  const flow = withIntegrate(base);
  assert.deepEqual(flow.gates.integrate, { by: 'integrate', per: 'work', needs: ['build'] });
  assert.deepEqual(flow.gates.validate.needs, ['build', 'tests', 'integrate']);
  assert.deepEqual(flow.gates.e2e, base.gates.e2e);
  assert.equal(base.gates.integrate, undefined);
  assert.equal(base.gates.validate.needs.length, 2);
});

test('a flow file with by "integrate" is still refused', () => {
  const errors = validateFlow({ version: 1, gates: { build: { by: 'session' }, integrate: { by: 'integrate' } } });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /integrate.*by/);
});

test('a lot needing more than 8 lots is refused', () => {
  const lots = [...Array.from({ length: 8 }, (_, index) => lot(`l${index}`)), lot('x')].slice(1);
  const needs = Array.from({ length: 9 }, (_, index) => `n${index}`);
  refusal([...lots.slice(0, 7), lot('wide', { needs })], /needs.*8/);
});

test('needs errors stay bounded', () => {
  const needs = Array.from({ length: 8 }, (_, index) => `n${index}`);
  const lots = Array.from({ length: 8 }, (_, index) => lot(`l${index}`, { needs }));
  assert.ok(check(lots).errors.length <= 20);
  const many = Array.from({ length: 8 }, (_, index) => lot(`m${index}`, { needs: ['a', 'b', 'c'].concat(needs) }));
  assert.ok(check(many).errors.length <= 20);
});

test('a leading ./ does not hide an overlap', () => {
  assert.equal(touchesOverlap(['./server/**'], ['server/x.mjs']), true);
});

test('readyLots defaults an undefined maxParallel to 1', () => {
  const lots = [lot('a'), lot('b')];
  assert.deepEqual(readyLots({ lots, passed: new Set(), running: [], maxParallel: undefined }), ['a']);
  assert.deepEqual(readyLots({ lots, passed: new Set(), running: [], maxParallel: 'x' }), ['a']);
});
