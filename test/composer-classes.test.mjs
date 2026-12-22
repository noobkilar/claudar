import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the composer does not borrow the notification card class', () => {
  const composer = readFileSync(new URL('../web/composer.js', import.meta.url), 'utf8');
  assert.doesNotMatch(composer, /class: 'note[ ']/);
});
