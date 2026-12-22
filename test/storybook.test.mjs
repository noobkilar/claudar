import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = (...path) => readFileSync(join(root, ...path), 'utf8');

test('every component of web/ui.js has a story', () => {
  const components = [...read('web/ui.js').matchAll(/^export (?:function|const) (ui\w+)/gm)].map((m) => m[1]);
  const stories = readdirSync(join(root, 'storybook/stories')).filter((f) => f.endsWith('.stories.js')).map((f) => read('storybook/stories', f));
  const imported = new Set(stories.flatMap((s) => [...s.matchAll(/^import \{([^}]*)\} from '\.\.\/\.\.\/web\/ui\.js';/gm)].flatMap((m) => m[1].split(',').map((x) => x.trim()))));
  assert.ok(components.length > 5);
  assert.deepEqual(components.filter((c) => !imported.has(c)), []);
});

test('Storybook stays on this machine and Claudar depends on nothing of it', () => {
  const { scripts, dependencies } = JSON.parse(read('storybook/package.json'));
  assert.match(scripts.storybook, /-p 6006 /);
  assert.match(scripts.storybook, /-h 127\.0\.0\.1/);
  assert.equal(dependencies, undefined);
  for (const dir of ['server', 'web']) {
    for (const f of readdirSync(join(root, dir), { recursive: true }).filter((f) => /\.m?js$/.test(f))) {
      assert.doesNotMatch(read(dir, f), /from '[./]*\/storybook\//, `${dir}/${f}`);
    }
  }
});
