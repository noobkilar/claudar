import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const chrome = fileURLToPath(new URL('../../../web/chrome/chrome.js', import.meta.url));
const build = fileURLToPath(new URL('../build.mjs', import.meta.url));

test('the committed page is built from page.html and the current chrome', { skip: !existsSync(chrome) && 'outside the Claudar repo' }, () => {
  const r = spawnSync(process.execPath, [build, '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});
