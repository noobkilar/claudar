import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createUiCarry } from '../server/uicarry.mjs';

test('old-origin windows hand their storage over: the first value of a key wins, string values only, kept across a restart', () => {
  const stateDir = mkdtempSync(join(tmpdir(), 'carry-'));
  assert.deepEqual(createUiCarry({ stateDir }).take(), {});
  const carry = createUiCarry({ stateDir });
  carry.put({ 'claudar:ui': '{"a":1}', 'claudar:menu-mode': 'orchestrator', bad: 3 });
  carry.put({ 'claudar:ui': '{"a":2}', 'claudar:spaces-closed': '[]' });
  assert.deepEqual(createUiCarry({ stateDir }).take(), { 'claudar:ui': '{"a":1}', 'claudar:menu-mode': 'orchestrator', 'claudar:spaces-closed': '[]' });
  assert.throws(() => carry.put({ big: 'x'.repeat(600_000) }), /too large/);
});
