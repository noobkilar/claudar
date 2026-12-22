import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planProgress } from '../src/plans.mjs';

test('plan progress comes from spec-tracker', () => {
  const bin = mkdtempSync(join(tmpdir(), 'dj-bin-'));
  const stub = join(bin, 'spec-tracker');
  writeFileSync(stub, '#!/bin/sh\necho \'{"doc":"x","tasks":{"checked":3,"total":7}}\'\n');
  chmodSync(stub, 0o755);
  assert.deepEqual(planProgress(['/repo/docs/plan.md'], { PATH: bin }), [{ doc: '/repo/docs/plan.md', checked: 3, total: 7 }]);
});

test('without spec-tracker, the checkboxes of the plan file are counted', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cj-plan-'));
  const plan = join(dir, 'plan.md');
  writeFileSync(plan, '# Plan\n- [x] one\n  - [X] two\n- [ ] three\n* [ ] four\nnot - [ ] a task\n');
  assert.deepEqual(planProgress([plan], { PATH: mkdtempSync(join(tmpdir(), 'cj-empty-')) }), [{ doc: plan, checked: 2, total: 4 }]);
});

test('without spec-tracker, a missing file or one with no checkbox gives no progress', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cj-plan-'));
  writeFileSync(join(dir, 'notes.md'), '# Notes\nno tasks here\n');
  const empty = { PATH: mkdtempSync(join(tmpdir(), 'cj-empty-')) };
  assert.deepEqual(planProgress([join(dir, 'notes.md'), join(dir, 'gone.md')], empty), []);
});
