import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../web/page.html') + read('../web/chrome/chrome.css') + read('../web/chrome/header.css') + read('../web/ui.css');

const OVERLAYS = ['.command-menu', '.pop', '.pv-pick-menu', '.fx-cats'];

test('only a floating overlay caps its height and scrolls', () => {
  const offenders = [...css.matchAll(/([^{}\n]+)\{([^{}]*)\}/g)]
    .filter(([, , body]) => /max-height:\s*(?!none)/.test(body) && /overflow(-y)?:\s*(auto|scroll)\b/.test(body))
    .map(([, selector]) => selector.trim())
    .filter((selector) => !OVERLAYS.includes(selector));
  assert.deepEqual(offenders, []);
});

test('the settings window never scrolls as a whole', () => {
  assert.match(css, /\.settings-dialog\[open\] \{[^}]*grid-template-rows: minmax\(0, 1fr\);[^}]*overflow: hidden;/);
});

test('the context card keeps its column to the width of its panel', () => {
  assert.match(css, /\.ctx \{[^}]*grid-template-columns: minmax\(0, 1fr\);/);
});
