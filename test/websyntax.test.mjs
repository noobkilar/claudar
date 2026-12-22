import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

// One syntax error in any module breaks the whole page, which is one script: check each before it ships.
test('every web module parses', () => {
  const dir = new URL('../web/', import.meta.url).pathname;
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.js'))) {
    assert.doesNotThrow(() => execFileSync(process.execPath, ['--check', `${dir}${f}`], { stdio: 'pipe' }), `${f} does not parse`);
  }
});
