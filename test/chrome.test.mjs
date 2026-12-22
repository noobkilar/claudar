import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const chrome = join(root, 'web', 'chrome');
const FILES = ['tokens.css', 'header.css', 'chrome.css', 'chrome.js', 'fonts.css', 'fonts.mjs'];

test('the page chrome is Claudar\'s own, tracked by git', () => {
  const tracked = execFileSync('git', ['ls-files', '--', 'web/chrome'], { cwd: root, encoding: 'utf8' }).split('\n');
  for (const name of FILES) assert.ok(tracked.includes(`web/chrome/${name}`), `web/chrome/${name} is not tracked`);
  assert.ok(readdirSync(join(chrome, 'fonts')).some(f => f.endsWith('.ttf')), 'web/chrome/fonts/*.ttf missing');
});

test('the page builds from web/chrome alone', () => {
  execFileSync('node', [join(root, 'web', 'build.mjs')], { stdio: 'pipe' });
  assert.match(readFileSync(join(root, 'web', 'out', 'index.html'), 'utf8'), /data:font\/ttf;base64,/);
});

test('nothing in Claudar depends on another repo for its page', () => {
  const files = execFileSync('git', ['ls-files', '--', '.', ':!test/'], { cwd: root, encoding: 'utf8' }).split('\n').filter(f => /\.(m?js|sh|json|html|css)$/.test(f));
  const hits = files.filter(f => existsSync(join(root, f)) && /boards-shared|BOARDS_SHARED/.test(readFileSync(join(root, f), 'utf8')));
  assert.deepEqual(hits, []);
});

test('the orchestrator icon darkens the accent in the light scheme only', () => {
  const page = readFileSync(join(root, 'web', 'page.html'), 'utf8');
  assert.match(page, /\.row-kind\.is-orchestration \{ color: light-dark\(color-mix\([^)]*var\(--tertiary\)[^)]*var\(--on-surface\)\), var\(--tertiary\)\); \}/);
});
