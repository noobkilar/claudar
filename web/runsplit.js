import { el } from './api.js';
import { ansiNodes, durationText, relativeTime } from './format.js';
import { readerShell } from './conversation.js';
import { uiEmpty, uiPager, signatureOf } from './ui.js';
import { patchChildren } from './keeptyped.js';

// One look for Tests, Scripts, Tâches and Sous-agents, in the bottom dock and in their full-screen history: the
// list on the left and the picked item on the right, each with its own scroll, the picked item's
// title kept at the top of its side.

export const splitOutNodes = (text) => String(text).split('\n').flatMap((line, i, all) => [...ansiNodes(line.split('\r').filter(Boolean).at(-1) ?? '', el), i < all.length - 1 ? '\n' : '']);

export function splitDuration({ at, endedAt, isRunning }, now = Date.now()) {
  const start = Date.parse(at ?? '');
  if (!Number.isFinite(start)) return '';
  const end = isRunning ? now : Date.parse(endedAt ?? '');
  return Number.isFinite(end) ? durationText(Math.max(0, end - start)) : '';
}

// A row: its title, then its state with how long it ran, and how long ago it started.
export function splitItem({ glyph, title, tip, stateLabel, stateClass, at, endedAt, isRunning, isPicked, onclick }) {
  const took = splitDuration({ at, endedAt, isRunning });
  return el('button', { type: 'button', role: 'option', class: `sc-item${isPicked ? ' is-picked' : ''}`, 'aria-selected': String(Boolean(isPicked)), title: tip ?? title, onclick },
    el('span', { class: 'sc-item-title' }, glyph ? `${glyph} ` : '', title),
    el('span', { class: 'sc-item-meta' },
      el('span', { class: `sc-state ${stateClass ?? ''}` }, took ? `${stateLabel} · ${took}` : stateLabel),
      at ? el('span', { class: 'sc-item-ago' }, relativeTime(at)) : ''));
}

// The picked item's side: its title, small and sticky, then whatever the tab shows of it. `sig` says
// when the content changed, so a repaint with nothing new keeps the selection and the scroll.
export function splitPane({ key, sig, title, children }) {
  return el('div', { class: 'sc-pane', 'data-key': key, 'data-sig': sig },
    el('div', { class: 'sc-pane-title', title }, title), ...children);
}

const isAtBottom = (n) => n.scrollHeight - n.scrollTop - n.clientHeight < 40;

// The picked item's side reads like a log: it stays at the bottom and follows what is written, until
// the reader scrolls up; scrolling back down follows again. Picking another item follows again too.
const following = new WeakMap();
const stickToBottom = (pane) => {
  pane.scrollTop = pane.scrollHeight;
  // A pane painted before its tab is on screen has no height yet: once it is, go down again.
  requestAnimationFrame(() => { if (following.get(pane) !== false) pane.scrollTop = pane.scrollHeight; });
};

export function paintSplit(node, { items, itemNode, isPicked, pane, empty, label, pagerKey = label, isLog = true }) {
  if (!items.length) { patchChildren(node, [uiEmpty(empty, { class: 'addon-empty-state' })]); return; }
  const oldList = node.querySelector(':scope > .sc-split > .sc-list');
  const oldPane = node.querySelector(':scope > .sc-split > .sc-pane');
  uiPager.reveal(pagerKey, items, isPicked);
  const list = el('div', { class: 'sc-list', role: 'listbox', 'aria-label': label, 'data-ids': signatureOf(items.map((i) => i.id)) }, ...uiPager(items, { key: pagerKey, render: itemNode }));
  const isSamePane = oldPane && oldPane.dataset.key === pane.dataset.key;
  const keptPane = isSamePane && oldPane.dataset.sig === pane.dataset.sig ? oldPane : pane;
  const isFollowing = isLog && (isSamePane ? following.get(oldPane) !== false : true);
  const scroll = isSamePane ? oldPane.scrollTop : 0;
  const listScroll = oldList?.scrollTop ?? 0;
  if (!oldList || !oldPane) node.replaceChildren(el('div', { class: 'sc-split' }, list, keptPane));
  else {
    if (!oldList.isEqualNode(list)) oldList.replaceWith(list);
    if (keptPane !== oldPane) oldPane.replaceWith(keptPane);
  }
  if (list.isConnected) list.scrollTop = listScroll;
  if (keptPane !== oldPane) {
    following.set(keptPane, isFollowing);
    keptPane.addEventListener('scroll', () => following.set(keptPane, isAtBottom(keptPane)), { passive: true });
  }
  if (isFollowing) stickToBottom(keptPane);
  else keptPane.scrollTop = scroll;
}

// The full-screen history: the same two sides over every item of the session. `paneOf` may be async
// (an item whose content is read on demand).
export async function openSplitHistory({ glyph, title, load, itemOf, paneOf, empty, label, chips = [], isLog = true }) {
  const body = readerShell({ glyph, title, chips });
  body.replaceChildren(uiEmpty('Chargement…', { class: 'addon-empty-state' }));
  const items = await load();
  if (!items) { body.replaceChildren(uiEmpty('L’historique n’a pas pu être lu.', { class: 'addon-empty-state' })); return; }
  const host = el('div', { class: 'sc-body sc-history' });
  body.replaceChildren(host);
  let picked = items[0]?.id ?? null;
  const pagerKey = `history:${label}`;
  uiPager.reset(pagerKey);
  const paint = async () => {
    const item = items.find((i) => i.id === picked);
    const loading = splitPane({ key: `${picked}:loading`, sig: '0', title: item ? itemOf(item).title : '', children: [el('p', { class: 'muted sc-pane-note' }, 'Chargement…')] });
    const list = { items, itemNode: (i) => splitItem({ ...itemOf(i), isPicked: i.id === picked, onclick: () => { picked = i.id; paint(); } }), isPicked: (i) => i.id === picked, empty, label, pagerKey, isLog };
    paintSplit(host, { ...list, pane: loading });
    if (!item) return;
    const pane = await paneOf(item);
    if (picked === item.id) paintSplit(host, { ...list, pane });
  };
  paint();
}
