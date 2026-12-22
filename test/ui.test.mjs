import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanSource } from '../scripts/i18n-scan.mjs';

const node = (tag) => ({
  tag, attrs: {}, listeners: {}, children: [],
  setAttribute(k, v) { this.attrs[k] = v; },
  addEventListener(k, f) { this.listeners[k] = f; },
  append(...c) { this.children.push(...c); },
});
globalThis.Node = Object;
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
globalThis.window = {};
globalThis.document = { createElement: node };

const { uiButton, uiIconButton, uiCloseButton, uiSegmented, uiTab, uiChip, uiCard, uiWindowHead, uiEmpty, uiPager } = await import('../web/ui.js');

test('a button is plain, medium and not a form submit by default', () => {
  const b = uiButton('Copier');
  assert.equal(b.tag, 'button');
  assert.equal(b.className, 'ui-btn');
  assert.equal(b.attrs.type, 'button');
  assert.deepEqual(b.children, ['Copier']);
});

test('tone, size and placement class add up', () => {
  assert.equal(uiButton('x', { tone: 'primary', size: 'sm', class: 'tb-copy' }).className, 'ui-btn is-primary is-sm tb-copy');
  assert.equal(uiButton('x', { tone: 'danger' }).className, 'ui-btn is-danger');
});

test('submit, disabled, listeners and several children pass through', () => {
  const click = () => {};
  const b = uiButton(['↻ ', 'Recharger'], { type: 'submit', disabled: true, onclick: click });
  assert.equal(b.attrs.type, 'submit');
  assert.equal(b.attrs.disabled, '');
  assert.equal(b.listeners.click, click);
  assert.equal(b.children.length, 2);
});

test('an href makes a link, with no button type', () => {
  const a = uiButton('GitHub ↗', { href: 'https://example.com', target: '_blank' });
  assert.equal(a.tag, 'a');
  assert.equal(a.attrs.href, 'https://example.com');
  assert.equal(a.attrs.type, undefined);
});

test('an icon button is named by its label, which is also its tooltip unless a title is given', () => {
  const b = uiIconButton('↑', { label: 'Monter' });
  assert.equal(b.className, 'ui-icon');
  assert.equal(b.attrs['aria-label'], 'Monter');
  assert.equal(b.attrs.title, 'Monter');
  assert.equal(b.attrs.type, 'button');
  assert.equal(uiIconButton('↑', { label: 'Monter', title: 'Monter d’un cran' }).attrs.title, 'Monter d’un cran');
});

test('shape, size, tone and placement class of an icon button add up', () => {
  assert.equal(uiIconButton('+', { label: 'Ajouter', shape: 'round', tone: 'primary', size: 'sm', class: 'send' }).className, 'ui-icon is-round is-primary is-sm send');
  assert.equal(uiIconButton('×', { label: 'Retirer', tone: 'ghost', disabled: true }).attrs.disabled, '');
});

test('a close button says Escape closes, unless its window says otherwise', () => {
  const close = () => {};
  const b = uiCloseButton(close);
  assert.equal(b.className, 'ui-icon is-ghost ui-close');
  assert.equal(b.attrs['aria-label'], 'Fermer');
  assert.equal(b.attrs.title, 'Fermer (Échap)');
  assert.equal(b.listeners.click, close);
  assert.equal(uiCloseButton(close, { title: 'Fermer' }).attrs.title, 'Fermer');
});

test('a segmented control presses the chosen option and reports the one picked', () => {
  const picked = [];
  const seg = uiSegmented({ label: 'Vue', value: 'b', options: [{ key: 'a', text: 'Alpha', title: 'Premier' }, { key: 'b', text: 'Bêta' }], onPick: (key) => picked.push(key), class: 'av-tabs' });
  assert.equal(seg.className, 'ui-seg av-tabs');
  assert.equal(seg.attrs.role, 'group');
  assert.equal(seg.attrs['aria-label'], 'Vue');
  const [a, b] = seg.children;
  assert.deepEqual([a.attrs['aria-pressed'], b.attrs['aria-pressed'], a.attrs.title, a.attrs['data-key']], ['false', 'true', 'Premier', 'a']);
  a.listeners.click();
  assert.deepEqual(picked, ['a']);
});

test('a segmented control that switches panels is a tab list', () => {
  const seg = uiSegmented({ value: 'a', options: [{ key: 'a', text: 'Alpha' }], onPick: () => {}, isTabs: true });
  assert.equal(seg.attrs.role, 'tablist');
  assert.equal(seg.children[0].attrs.role, 'tab');
  assert.equal(seg.children[0].attrs['aria-selected'], 'true');
  assert.equal(seg.children[0].attrs['aria-pressed'], undefined);
});

test('a disabled segmented control disables every option', () => {
  const seg = uiSegmented({ value: 'a', options: [{ key: 'a', text: 'A' }], onPick: () => {}, disabled: true });
  assert.equal(seg.children[0].attrs.disabled, '');
});

test('a tab keeps its placement class and says it is active', () => {
  const tab = uiTab(['1', 'Question'], { isActive: true, class: 'al-tab', role: 'tab' });
  assert.equal(tab.className, 'ui-tab active al-tab');
  assert.equal(tab.attrs.type, 'button');
  assert.equal(tab.attrs.role, 'tab');
  assert.equal(uiTab('x').className, 'ui-tab');
});

test('a chip is neutral unless a tone says otherwise, and keeps its attributes', () => {
  assert.equal(uiChip('×2').className, 'ui-chip');
  assert.equal(uiChip('x').tag, 'span');
  const c = uiChip(['✦ ', 'skill'], { tone: 'danger', class: 'scope-repo', title: 'Pourquoi' });
  assert.equal(c.className, 'ui-chip is-danger scope-repo');
  assert.equal(c.attrs.title, 'Pourquoi');
  assert.equal(c.children.length, 2);
});

test('a card holds its children, with a tone, a tag and a placement class', () => {
  const c = uiCard(['a', 'b'], { tone: 'alert', tag: 'article', class: 'blocked', tabindex: '0' });
  assert.equal(c.tag, 'article');
  assert.equal(c.className, 'ui-card is-alert blocked');
  assert.equal(c.attrs.tabindex, '0');
  assert.deepEqual(c.children, ['a', 'b']);
  assert.equal(uiCard('x').tag, 'section');
  assert.equal(uiCard('x').className, 'ui-card');
});

test('a window head shows its title and closes its window', () => {
  const close = () => {};
  const head = uiWindowHead('Réglages', { class: 'settings-head', onClose: close });
  assert.equal(head.tag, 'header');
  assert.equal(head.className, 'ui-head settings-head');
  const [titles, button] = head.children;
  assert.equal(titles.className, 'ui-head-titles');
  assert.equal(titles.children[0].tag, 'h3');
  assert.equal(button.listeners.click, close);
});

test('a window head orders icon, titles, actions and close', () => {
  const icon = uiChip('i');
  const action = uiButton('Ouvrir');
  const head = uiWindowHead('Titre', { onClose: () => {}, icon, above: uiChip('qui'), meta: uiChip('puce'), actions: [action], heading: 'h2', titlesClass: 'reader-titles', closeClass: 'rvx-close', closeTitle: 'Fermer' });
  assert.equal(head.children[0], icon);
  assert.equal(head.children[1].className, 'ui-head-titles reader-titles');
  assert.deepEqual(head.children[1].children.map((c) => c.tag), ['span', 'h2', 'span']);
  assert.equal(head.children[2], action);
  assert.equal(head.children[3].className, 'ui-icon is-ghost ui-close rvx-close');
  assert.equal(head.children[3].attrs.title, 'Fermer');
});

test('an empty state says what is missing and can offer an action', () => {
  const action = uiButton('Ajouter');
  const e = uiEmpty('Aucun board.', { action, class: 'boards-menu-empty' });
  assert.equal(e.tag, 'p');
  assert.equal(e.className, 'ui-empty boards-menu-empty');
  assert.deepEqual(e.children, ['Aucun board.', action]);
  assert.equal(uiEmpty('Rien.', { tag: 'span' }).tag, 'span');
});

test('the translation scan sees the labels handed to the components', () => {
  assert.deepEqual(scanSource("uiButton('Copier tout', {})"), ['Copier tout']);
  assert.deepEqual(scanSource("claudar.ui.button('Copier tout')"), ['Copier tout']);
});

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sources = () => [
  ...readdirSync(join(root, 'web')).filter((f) => f.endsWith('.js')).map((f) => join('web', f)),
].map((file) => ({ file, text: readFileSync(join(root, file), 'utf8') }));

const MIGRATED_CLASSES = ['btn', 'fx-btn', 'icon-btn', 'round-btn', 'dock-act', 'modal-x', 'seg', 'chip', 'bl-chip', 'lu-chip', 'rv-chip', 'cs-chip', 'reader-chip', 'scope-badge', 'wt-pill', 'fx-state', 'card', 'addon-empty'];

test('no control of a migrated family is built by hand', () => {
  const found = sources().flatMap(({ file, text }) => [...text.matchAll(/class: [`'"]([^`'"$]*)/g)]
    .flatMap(([, names]) => names.split(' ').filter((n) => MIGRATED_CLASSES.includes(n)).map((n) => `${file}: ${n}`)));
  const inMarkup = [...readFileSync(join(root, 'web/page.html'), 'utf8').matchAll(/ class="([^"]*)"/g)]
    .flatMap(([, names]) => names.split(' ').filter((n) => MIGRATED_CLASSES.includes(n)).map((n) => `web/page.html: ${n}`));
  assert.deepEqual([...found, ...inMarkup], []);
});

// The loading placeholder, the secrets dialog and a card that is a button stay as they are.
const OTHER_CARDS = ['skel-card', 'sx-card', 'scripted-card'];

test('no card is built by hand', () => {
  const found = sources().filter(({ file }) => file !== 'web/ui.js').flatMap(({ file, text }) => [...text.matchAll(/\bel\('\w+', \{ class: [`']([^`'$]*)/g)]
    .flatMap(([, names]) => names.split(' ').filter((n) => n.endsWith('-card') && !OTHER_CARDS.includes(n)).map((n) => `${file}: ${n}`)));
  assert.deepEqual(found, []);
});

// Buttons still built by hand, per file. A new one goes through web/ui.js; a migration lowers its file.
const HAND_BUILT_BUTTONS = {
  'web/app.js': 2,
  'web/blocked.js': 1,
  'web/boardsmenu.js': 2,
  'web/composer.js': 1,
  'web/controls.js': 3,
  'web/conversation.js': 7,
  'web/dock.js': 1,
  'web/images.js': 5,
  'web/menu.js': 4,
  'web/runsplit.js': 1,
  'web/settings.js': 1,
  'web/translate.js': 1,
};

test('no new button is built by hand', () => {
  const counts = Object.fromEntries(sources()
    .map(({ file, text }) => [file, text.match(/\bel\('button'/g)?.length ?? 0])
    .filter(([file, n]) => n && file !== 'web/ui.js'));
  assert.deepEqual(counts, HAND_BUILT_BUTTONS);
});

const pagerOf = (key, items) => uiPager(items, { key, render: (i) => `item ${i}` });
const numbers = (length) => Array.from({ length }, (_, i) => i);
const drawnOf = (nodes) => nodes.filter((n) => typeof n === 'string').map((n) => Number(n.split(' ')[1]));
const heightsOf = (nodes) => nodes.filter((n) => n.className === 'ui-window').map((n) => n.attrs.style);

test('a short list is drawn as it is, with nothing around it', () => {
  assert.deepEqual(pagerOf('exact', numbers(50)), numbers(50).map((i) => `item ${i}`));
});

test('a long list draws one window between two spacers that stand for the rest', () => {
  const nodes = pagerOf('long', numbers(500));
  assert.deepEqual(drawnOf(nodes), numbers(50));
  assert.deepEqual(heightsOf(nodes), ['height:0px', `height:${450 * 40}px`]);
});

test('an item revealed far down is drawn too, once', () => {
  uiPager.reveal('found', numbers(500), (i) => i === 320);
  assert.deepEqual(drawnOf(pagerOf('found', numbers(500))), [...numbers(50), 320]);
  assert.deepEqual(drawnOf(pagerOf('found', numbers(500))), numbers(50));
});

test('the spacer says when the items behind it changed', () => {
  const sig = (items) => pagerOf('sig', items)[0].attrs['data-sig'];
  assert.equal(sig(numbers(500)), sig(numbers(500)));
  assert.notEqual(sig(numbers(500)), sig([...numbers(499), 'changed']));
});
