import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the header button is always there: the journal is part of Claudar', () => {
  const page = readFileSync(new URL('../web/page.html', import.meta.url), 'utf8');
  assert.match(page, /<button[^>]*id="journal-btn"/);
  assert.doesNotMatch(page, /<button[^>]*id="journal-btn"[^>]*hidden/);
  const menu = readFileSync(new URL('../web/boardsmenu.js', import.meta.url), 'utf8');
  assert.match(menu, /url: '\/journal\/'/);
});

test('a hidden icon button is not displayed', () => {
  const css = readFileSync(new URL('../web/ui.css', import.meta.url), 'utf8');
  assert.match(css, /\.ui-icon\[hidden\] \{ display: none; \}/);
});

test('the journal fills the reader, with no padding nor frame around it', () => {
  const page = readFileSync(new URL('../web/page.html', import.meta.url), 'utf8');
  assert.match(page, /\.reader-body:has\(> \.board-reader\.is-bleed\) \{ padding: 0; \}/);
  assert.match(page, /\.board-reader\.is-bleed \.board-frame \{ border: 0; border-radius: 0; \}/);
});

test('the journal lives in a Plugins section, not among the addons', () => {
  const read = (file) => readFileSync(new URL(`../web/${file}`, import.meta.url), 'utf8');
  assert.match(read('settings.js'), /key: 'plugins'[\s\S]{0,160}pluginsPanel/);
  assert.doesNotMatch(read('settings.js'), /key: 'journal'/);
  assert.doesNotMatch(read('dock.js'), /journalCard/);
});

test('the plugin card shows its settings only while it is on', () => {
  const panel = readFileSync(new URL('../web/plugins-panel.js', import.meta.url), 'utf8');
  assert.match(panel, /isOn \? el\('details', \{ class: 'plug-config' \}, el\('summary', \{\}, 'Réglages'\), journalPanel\(\)\) : /);
  assert.doesNotMatch(panel, /plug-config[^)]*open/);
});

test('calendar names are content: never translated, and no longer drawn as messages', () => {
  const read = (file) => readFileSync(new URL(`../web/${file}`, import.meta.url), 'utf8');
  assert.match(read('i18n.js'), /const CONTENT = '[^']*\.jn-cal-name/);
  assert.doesNotMatch(read('journal-settings.js'), /msg-bubble/);
});

test('inside Claudar the journal has a sync button and keeps its gear', () => {
  const page = readFileSync(new URL('../plugins/claudar-journal/page/page.html', import.meta.url), 'utf8');
  assert.match(page, /id="syncbtn"[^>]*hidden/);
  assert.match(page, /location\.pathname === "\/journal\/"/);
  assert.doesNotMatch(page, /\$\("settingsbtn"\)\.hidden = true/);
  assert.match(page, /api\("sync", \{ day: model\.day \}\)/);
});
