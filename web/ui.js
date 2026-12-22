// Claudar's components: every control of a family listed in the design is built here.
import { el } from './api.js';
import { windowOf, segmentsOf } from './listwindow.js';

export function uiButton(label, { tone = 'plain', size = 'md', href, ...attrs } = {}) {
  const names = ['ui-btn', tone !== 'plain' && `is-${tone}`, size === 'sm' && 'is-sm', attrs.class].filter(Boolean).join(' ');
  return el(href ? 'a' : 'button', { type: href ? null : 'button', ...attrs, href, class: names }, label);
}

export function uiIconButton(content, { label, tone = 'plain', size = 'md', shape = 'square', ...attrs } = {}) {
  const names = ['ui-icon', shape === 'round' && 'is-round', tone !== 'plain' && `is-${tone}`, size === 'sm' && 'is-sm', attrs.class].filter(Boolean).join(' ');
  return el('button', { type: 'button', title: label, ...attrs, 'aria-label': label, class: names }, content);
}

export const uiCloseButton = (onclick, { title = 'Fermer (Échap)', ...attrs } = {}) =>
  uiIconButton('×', { label: 'Fermer', title, tone: 'ghost', onclick, ...attrs, class: ['ui-close', attrs.class].filter(Boolean).join(' ') });

export function uiSegmented({ label, value, options, onPick, isTabs = false, disabled = null, ...attrs } = {}) {
  const buttons = options.map((o) => el('button', {
    type: 'button', 'data-key': o.key, title: o.title, disabled,
    role: isTabs ? 'tab' : null, [isTabs ? 'aria-selected' : 'aria-pressed']: String(o.key === value),
    onclick: () => onPick(o.key),
  }, o.text));
  return el('div', { role: isTabs ? 'tablist' : 'group', 'aria-label': label, ...attrs, class: ['ui-seg', attrs.class].filter(Boolean).join(' ') }, ...buttons);
}

export function uiTab(content, { isActive = false, ...attrs } = {}) {
  return el('button', { type: 'button', ...attrs, class: ['ui-tab', isActive && 'active', attrs.class].filter(Boolean).join(' ') }, content);
}

export function uiSwitch({ label, isOn, onToggle, ...attrs }) {
  return el('button', { type: 'button', role: 'switch', ...attrs, 'aria-label': label, 'aria-checked': String(isOn), class: isOn ? 'vpop-switch on' : 'vpop-switch', onclick: (e) => onToggle(e.currentTarget) }, el('i', {}));
}

export function uiChip(content, { tone = 'neutral', ...attrs } = {}) {
  return el('span', { ...attrs, class: ['ui-chip', tone !== 'neutral' && `is-${tone}`, attrs.class].filter(Boolean).join(' ') }, content);
}

export function uiCard(children, { tone = 'plain', tag = 'section', ...attrs } = {}) {
  const names = ['ui-card', tone !== 'plain' && `is-${tone}`, attrs.class].filter(Boolean).join(' ');
  return el(tag, { ...attrs, class: names }, ...[children].flat());
}

export function uiWindowHead(title, { onClose, closeTitle, closeClass, icon, above, meta, actions = [], heading = 'h3', titlesClass, ...attrs } = {}) {
  const titles = el('div', { class: ['ui-head-titles', titlesClass].filter(Boolean).join(' ') }, above, el(heading, { title }, title), meta);
  return el('header', { ...attrs, class: ['ui-head', attrs.class].filter(Boolean).join(' ') },
    icon, titles, ...actions, uiCloseButton(onClose, { title: closeTitle, class: closeClass }));
}

export function uiEmpty(content, { action, tag = 'p', ...attrs } = {}) {
  return el(tag, { ...attrs, class: ['ui-empty', attrs.class].filter(Boolean).join(' ') }, content, action);
}

// A modal of Claudar's own, never the browser's: it resolves when the developer answers or dismisses it.
function uiModal({ title, body, actions, onClose }) {
  const dialog = el('dialog', { class: 'ui-modal' }, el('form', { method: 'dialog' }, el('h3', {}, title), ...body, el('div', { class: 'actions' }, ...actions)));
  dialog.addEventListener('close', () => { dialog.remove(); onClose(dialog.returnValue); });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

// A question with one text field: the answer, or null when dismissed or left empty.
export function uiPrompt({ title, label = title, value = '', placeholder = '', confirm = 'OK', note = null } = {}) {
  return new Promise((resolve) => {
    const input = el('input', { class: 'ui-field', value, placeholder, 'aria-label': label, maxlength: '200' });
    const dialog = uiModal({
      title,
      body: [note, input],
      actions: [uiButton('Annuler', { onclick: () => dialog.close('') }), uiButton(confirm, { tone: 'primary', type: 'submit', value: 'ok' })],
      onClose: (returned) => resolve(returned === '' ? null : input.value.trim() || null),
    });
    input.focus();
    input.select();
  });
}

// A yes or no: true only on the confirm button.
export function uiConfirm({ title, text = '', confirm = 'Confirmer', tone = 'primary' } = {}) {
  return new Promise((resolve) => {
    const yes = uiButton(confirm, { tone, type: 'submit', value: 'ok' });
    const dialog = uiModal({
      title,
      body: text ? [el('p', { class: 'muted ui-modal-text' }, text)] : [],
      actions: [uiButton('Annuler', { onclick: () => dialog.close('') }), yes],
      onClose: (returned) => resolve(returned === 'ok'),
    });
    yes.focus();
  });
}

const LW_DEFAULT_PX = 40;
// Per list key: what survives the list being drawn again.
const listStates = new Map();
const listStateOf = (key) => {
  if (!listStates.has(key)) listStates.set(key, { start: 0, startId: null, reveal: -1, heights: new Map() });
  return listStates.get(key);
};
const itemIdOf = (item) => item?.id ?? item?.uuid ?? item;

export function signatureOf(items) {
  let text;
  try { text = JSON.stringify(items); } catch { return String(Math.random()); }
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (Math.imul(hash, 31) + text.charCodeAt(i)) | 0;
  return `${items.length}:${hash}`;
}

function heightReader({ items, state }) {
  let sum = 0;
  for (const px of state.heights.values()) sum += px;
  const average = state.heights.size ? sum / state.heights.size : LW_DEFAULT_PX;
  return (i) => state.heights.get(itemIdOf(items[i])) ?? average;
}

const spacerStyle = (px) => `height:${Math.round(px)}px`;
const spacer = (tag, px, attrs = {}) => el(tag, { class: 'ui-window', 'aria-hidden': 'true', style: spacerStyle(px), ...attrs });

function nodeAt(list, index) {
  const node = list.nodes.get(index) ?? list.kept.get(index) ?? list.render(list.items[index]);
  list.kept.delete(index);
  list.nodes.set(index, node);
  return node;
}

// The nodes to draw now: the window, the pinned items, and the spacers between them.
function drawnNodes(list, pinned) {
  const { items, size, state } = list;
  const segments = segmentsOf({ count: items.length, start: state.start, end: Math.min(items.length, state.start + Math.max(size, list.length)), pinned, heightOf: heightReader(list) });
  const indices = segments.filter((s) => 'index' in s).map((s) => s.index);
  const drawn = indices.map((i) => nodeAt(list, i));
  list.tag ??= drawn[0]?.tagName === 'LI' ? 'li' : 'div';
  let at = 0;
  return segments.map((segment, i) => ('index' in segment ? drawn[at++] : spacer(list.tag, segment.gap, i === 0 ? { 'data-sig': list.signature } : {})));
}

// The only way a list that grows is drawn: the items around what is on screen, the rest as height.
export function uiPager(items, { key, size = 50, render }) {
  if (items.length <= size) return items.map((item) => render(item));
  const state = listStateOf(key);
  const moved = state.start && itemIdOf(items[state.start]) !== state.startId ? items.findIndex((item) => itemIdOf(item) === state.startId) : -1;
  state.start = Math.max(0, Math.min(items.length - size, moved >= 0 ? moved : state.start));
  state.startId = itemIdOf(items[state.start]);
  const list = { items, size, render, state, signature: signatureOf(items), length: size, tag: null, nodes: new Map(), kept: new Map() };
  const nodes = drawnNodes(list, [state.reveal]);
  list.pinned = state.reveal;
  state.reveal = -1;
  watchList(nodes[0], nodes.at(-1), list, nodes);
  return nodes;
}

uiPager.reveal = (key, items, isWanted) => {
  const index = items.findIndex(isWanted);
  if (index >= 0) listStateOf(key).reveal = index;
};
uiPager.reset = (key) => (key == null ? listStates.clear() : listStates.delete(key));

const liveLists = typeof WeakMap === 'function' ? new WeakMap() : null;
let isUpdateDue = false;
let listSizes = null;

function scheduleLists() {
  if (isUpdateDue) return;
  isUpdateDue = true;
  requestAnimationFrame(() => {
    isUpdateDue = false;
    for (const head of document.querySelectorAll('.ui-window[data-sig]')) if (liveLists.has(head)) updateList(liveLists.get(head));
  });
}

function watchList(head, tail, list, nodes) {
  Object.assign(list, { head, tail, shown: nodes });
  liveLists.set(head, list);
  if (typeof ResizeObserver !== 'function') return;
  listSizes ??= new ResizeObserver(scheduleLists);
  // Also fires when the list comes on screen: attached, unfolded or its tab shown.
  listSizes.observe(head);
}

if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('scroll', scheduleLists, { capture: true, passive: true });
  window.addEventListener('resize', scheduleLists);
  window.addEventListener('toggle', scheduleLists, { capture: true });
}

function visibleBandOf(node) {
  let top = 0;
  let bottom = window.innerHeight;
  let scroller = null;
  for (let p = node.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if (overflowY === 'visible') continue;
    const rect = p.getBoundingClientRect();
    top = Math.max(top, rect.top);
    bottom = Math.min(bottom, rect.bottom);
    if (!scroller && /auto|scroll/.test(overflowY)) scroller = p;
  }
  return { top, bottom: Math.max(top, bottom), scroller: scroller ?? document.scrollingElement };
}

const hasKeptState = (node) => node.matches?.('details[open]') || node.querySelector?.('details[open], input, textarea, select');

function updateList(list) {
  const { head, tail, items } = list;
  const parent = head.parentNode;
  if (!parent || tail.parentNode !== parent || head.checkVisibility?.() === false) return;
  // A list drawn bottom up (column-reverse) grows the other way.
  const isReversed = tail.getBoundingClientRect().top < head.getBoundingClientRect().top;
  const edgeOf = (node) => (isReversed ? -node.getBoundingClientRect().bottom : node.getBoundingClientRect().top);
  const indexOf = new Map([...list.nodes].map(([index, node]) => [node, index]));
  list.shown.forEach((node, i) => {
    if (!indexOf.has(node) || !node.getClientRects().length) return;
    const px = edgeOf(list.shown[i + 1]) - edgeOf(node);
    if (px >= 0) list.state.heights.set(itemIdOf(items[indexOf.get(node)]), px);
  });
  const { top, bottom, scroller } = visibleBandOf(head);
  const origin = edgeOf(head);
  const [from, to] = isReversed ? [-bottom - origin, -top - origin] : [top - origin, bottom - origin];
  const { start, end } = windowOf({ count: items.length, size: list.size, heightOf: heightReader(list), top: from, bottom: to, start: list.state.start });
  list.state.start = start;
  list.state.startId = itemIdOf(items[start]);
  list.length = end - start;
  const focused = [...list.nodes].find(([, node]) => node.contains?.(document.activeElement))?.[0] ?? -1;
  const pinned = [focused, list.pinned ?? -1];
  const wanted = segmentsOf({ count: items.length, start, end, pinned, heightOf: heightReader(list) });
  const isSame = wanted.length === list.shown.length && wanted.every((segment, i) => ('index' in segment ? list.shown[i] === list.nodes.get(segment.index) : list.shown[i].className === 'ui-window' && list.shown[i].getAttribute('style') === spacerStyle(segment.gap)));
  if (isSame) return;
  const isWanted = new Set(wanted.map((s) => s.index));
  const anchor = [...list.nodes].sort((a, b) => a[0] - b[0]).find(([i, node]) => isWanted.has(i) && node.getBoundingClientRect?.().bottom > top)?.[1];
  const anchorTop = anchor?.getBoundingClientRect().top;
  for (const [index, node] of list.nodes) {
    if (isWanted.has(index)) continue;
    if (hasKeptState(node)) list.kept.set(index, node);
    list.nodes.delete(index);
  }
  const nodes = drawnNodes(list, pinned);
  const [first, last] = [head, tail];
  first.setAttribute('style', nodes[0].getAttribute('style'));
  last.setAttribute('style', nodes.at(-1).getAttribute('style'));
  nodes[0] = first;
  nodes[nodes.length - 1] = last;
  const staying = new Set(nodes);
  for (const node of list.shown) if (!staying.has(node)) node.remove();
  // Only what is new is inserted: moving a focused node would drop its focus.
  let cursor = first.nextSibling;
  for (const node of nodes.slice(1)) {
    if (node === cursor) cursor = node.nextSibling;
    else parent.insertBefore(node, cursor);
  }
  list.shown = nodes;
  if (anchor) {
    const drift = anchor.getBoundingClientRect().top - anchorTop;
    if (Math.abs(drift) >= 1) scroller.scrollBy({ top: drift, behavior: 'instant' });
  }
}
