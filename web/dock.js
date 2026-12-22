import { S, el, api, isAddonOn } from './api.js';
import { DOCKS, addonsIn, alignAddon, byAlignment, isPinned, moveAddon, reorderAddon, toggleAddonTab, shownIn, activeIn, sessionTabsLayout } from './format.js';
import { recallUi, rememberUi } from './uistate.js';
import { uiIconButton, uiTab, uiChip } from './ui.js';
import { isPhone, phoneView, showPhoneView, setAddonsBadge } from './phone.js';
import { addonCard } from './addoncard.js';
import { addonSettingsForm } from './addonsettings.js';
import { availableAddons } from './marketplace.js';

// Where an addon can go, in the order the place controls show them.
const DOCK_PLACES = [
  ['outer', '⇤', 'Tout à gauche, avant les sessions'],
  ['left', '◧', 'À gauche, avant le chat'],
  ['right', '◨', 'Bord droit'],
  ['top', '⬒', 'En haut'],
  ['bottom', '⬓', 'En bas'],
  ['float', '⧉', 'Fenêtre flottante'],
  ['hidden', '⊘', 'Retirer'],
];
const SIZE_MIN = 200;

// Stroke icons, one per addon, drawn on a 24 grid so they share a weight.
const ICON_PATHS = {
  orchestration: 'M12 3v5M12 8H5v4M12 8h7v4M3 12h4v4H3zM10 16h4v5h-4zM12 8v8M17 12h4v4h-4z',
  stats: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  subagents: 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4',
  rules: 'M4 4h12l4 4v12H4zM8 10h8M8 14h8M8 18h5',
  skills: 'M12 2l2.6 6.3L21 9l-5 4.4L17.5 20 12 16.6 6.5 20 8 13.4 3 9l6.4-.7z',
  flows: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  advice: 'M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.1V17h6v-.2c0-.8.4-1.6 1-2.1A7 7 0 0 0 12 2z',
  usage: 'M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
  connectors: 'M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4',
  scripts: 'M4 5h16v14H4zM7 9l3 3-3 3M12 15h5',
  tasks: 'M6 2h12M6 22h12M7 2c0 5 10 5 10 10s-10 5-10 10M17 2c0 5-10 5-10 10s10 5 10 10',
  tests: 'M9 2h6M10 2v6L4 19a2 2 0 0 0 1.7 3h12.6a2 2 0 0 0 1.7-3L14 8V2M7 15h10',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',
  keepwarm: 'M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4.1 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3a2.5 2.5 0 0 0 2.5 2.5z',
};

export function iconNode(key) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'ico');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  const own = addonInfo.find((a) => a.key === key)?.icon ?? '';
  path.setAttribute('d', ICON_PATHS[key] ?? (/^[Mm][\d\s.,a-zA-Z-]+$/.test(own) ? own : 'M12 12h.01'));
  svg.append(path);
  return svg;
}

let saveTimer = null;
let fullKey = null;
const floatWins = new Map();
let addonInfo = [];
let renderAll = () => {};

export const addonInfoOf = (key) => addonInfo.find((a) => a.key === key);

export function setupDocks(info, render) {
  addonInfo = info;
  renderAll = render;
  dropZones();
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !document.querySelector('.place-menu:not(.boards-menu)')) return;
    e.preventDefault();
    e.stopPropagation();
    closeMenus();
  }, true);
}

// Whether an addon reads the selected session or every session: said beside each title.
const SCOPE_LABELS = { session: ['Session', 'Porte sur la session sélectionnée'], global: ['Global', 'Porte sur toutes les sessions'] };
export const scopeBadge = (info) => { const [label, hint] = SCOPE_LABELS[info?.scope] ?? []; return label ? uiChip(label, { tone: info.scope === 'session' ? 'accent' : 'neutral', class: 'scope-mark', title: hint }) : ''; };
const infoOf = (key) => addonInfo.find((a) => a.key === key) ?? { key, label: key, icon: '·' };
export const addonLabelOf = (key) => infoOf(key).label;

// A count an addon shows beside its name, in its tab and its title: « Scripts (2) ».
const tabCounts = new Map();
const tabCountText = (key) => (tabCounts.get(key) ? ` (${tabCounts.get(key)})` : '');
const tabCountNode = (key) => el('span', { class: 'tab-count', 'data-count-of': key }, tabCountText(key));
export function setTabCount(key, count) {
  if ((tabCounts.get(key) ?? 0) === (count ?? 0)) return;
  tabCounts.set(key, count ?? 0);
  for (const n of document.querySelectorAll(`[data-count-of="${key}"]`)) n.textContent = tabCountText(key);
}

// A number of new things on an addon's icon, readable even when the addon is folded or behind another.
const tabBadges = new Map();
const tabBadgeNode = (key) => el('span', { class: 'tab-badge', 'data-badge-of': key, hidden: tabBadges.get(key) ? null : '' }, tabBadges.get(key) ? String(tabBadges.get(key)) : '');
export function setTabBadge(key, count) {
  const n = count > 99 ? 99 : count ?? 0;
  if ((tabBadges.get(key) ?? 0) === n) return;
  tabBadges.set(key, n);
  for (const node of document.querySelectorAll(`[data-badge-of="${key}"]`)) { node.textContent = n ? String(n) : ''; node.hidden = !n; }
  setAddonsBadge([...tabBadges.values()].reduce((sum, c) => sum + c, 0));
}

function saveLayout() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => api.layout(S.layout), 300);
}

// Tabs « Auto » brought forward: shown over the layout, never written to it. True once closed by hand,
// so the same run does not bring it back.
const autoTabs = new Map();
// A removed addon comes forward in the bottom dock, for the time of the tab only.
const autoDockOf = (key) => { const dock = S.layout?.places?.[key]?.dock; return dock === 'hidden' ? 'bottom' : dock; };
export function shownLayout() {
  let layout = S.layout;
  for (const [key, isClosed] of autoTabs) {
    const dock = autoDockOf(key);
    if (isClosed || !DOCKS.includes(dock)) continue;
    if (layout.places[key].dock === 'hidden') { layout = moveAddon(layout, key, dock); continue; }
    const collapsed = { ...layout.collapsed };
    delete collapsed[dock];
    layout = { ...layout, active: { ...layout.active, [dock]: key }, collapsed };
  }
  return layout;
}
export const hasAutoTab = (key) => autoTabs.has(key);
export function syncAutoTab(key, isRunning) {
  if (!isRunning) { if (autoTabs.delete(key)) renderAll(); return; }
  const dock = autoDockOf(key);
  if (autoTabs.has(key) || !isAddonOn(key) || !DOCKS.includes(dock) || shownIn(shownLayout(), dock).includes(key)) return;
  autoTabs.set(key, false);
  renderAll();
}
// A new event brings the tab back, even closed by hand.
export function reopenAutoTab(key) {
  autoTabs.delete(key);
  syncAutoTab(key, true);
}
export function resetAutoTabs() {
  if (!autoTabs.size) return;
  autoTabs.clear();
  renderAll();
}
// What the developer does in a dock wins over what came forward there on its own.
function closeAutoTabs(dock) {
  for (const key of autoTabs.keys()) if (autoDockOf(key) === dock) autoTabs.set(key, true);
}

export function chooseTab(dock, key) {
  if (autoTabs.get(key) === false && shownIn(shownLayout(), dock).includes(key)) autoTabs.set(key, true);
  else {
    const { active, collapsed } = shownLayout();
    S.layout = toggleAddonTab({ ...S.layout, active: { ...S.layout.active, [dock]: active[dock] }, collapsed: { ...S.layout.collapsed, [dock]: collapsed[dock] } }, dock, key);
    closeAutoTabs(dock);
    saveLayout();
  }
  renderAll();
}

export function foldDock(dock) {
  S.layout = { ...S.layout, collapsed: { ...S.layout.collapsed, [dock]: true } };
  closeAutoTabs(dock);
  saveLayout();
  renderAll();
}

// Brings an addon to the front: placed in its dock (the bottom one when hidden), active, not folded.
export function showAddon(key) {
  if (!isAddonOn(key)) return;
  const place = S.layout.places[key];
  if (!place || place.dock === 'hidden') S.layout = moveAddon(S.layout, key, 'bottom');
  if (isPhone()) {
    phoneKey = key;
    saveLayout();
    return showPhoneView('addons');
  }
  const dock = S.layout.places[key].dock;
  closeAutoTabs(dock);
  if (!shownIn(S.layout, dock).includes(key)) S.layout = { ...S.layout, active: { ...S.layout.active, [dock]: key }, collapsed: { ...S.layout.collapsed, [dock]: false } };
  saveLayout();
  renderAll();
}

// The Tests and Scripts tabs follow the session: what the one left had open is kept for it, and what
// the one chosen had open comes back.
const SESSION_TABS = ['tests', 'scripts', 'tasks'];
const SESSION_TABS_KEY = 'tabs.bySession';
const SESSION_TABS_MAX = 200;
function shownSessionTabs() {
  const isShown = (key) => { const dock = S.layout.places?.[key]?.dock; return Boolean(dock && shownIn(S.layout, dock).includes(key)); };
  return Object.fromEntries(SESSION_TABS.map((k) => [k, isShown(k)]));
}
function keepSessionTabs(memory, sessionId, tabs) {
  delete memory[sessionId];
  memory[sessionId] = tabs;
  const ids = Object.keys(memory);
  for (const id of ids.slice(0, Math.max(0, ids.length - SESSION_TABS_MAX))) delete memory[id];
  rememberUi(SESSION_TABS_KEY, memory);
}
// The session on screen has its tabs in the layout, not yet in memory.
export function carrySessionTabs(fromId, toId) {
  if (!S.layout || fromId === toId) return;
  const memory = recallUi(SESSION_TABS_KEY, {});
  const tabs = fromId === S.selected ? shownSessionTabs() : memory[toId] ?? memory[fromId];
  if (!tabs) return;
  delete memory[fromId];
  keepSessionTabs(memory, toId, tabs);
}
export function applySessionTabs(fromId, toId) {
  if (!S.layout || fromId === toId) return;
  const memory = recallUi(SESSION_TABS_KEY, {});
  const lastOther = { ...recallUi('tabs.lastOther', {}) };
  for (const dock of DOCKS) { const a = S.layout.active?.[dock]; if (a && !SESSION_TABS.includes(a)) lastOther[dock] = a; }
  rememberUi('tabs.lastOther', lastOther);
  if (fromId) keepSessionTabs(memory, fromId, shownSessionTabs());
  const want = Object.fromEntries(SESSION_TABS.map((k) => [k, memory[toId]?.[k] === true]));
  const next = sessionTabsLayout(S.layout, want, lastOther);
  if (next === S.layout) return;
  S.layout = next;
  saveLayout();
  renderAll();
}

export function alignPlaced(key, isAtEnd) {
  S.layout = alignAddon(S.layout, key, isAtEnd);
  saveLayout();
  renderAll();
  refreshPicker();
}

const isInDock = (key) => DOCKS.includes(S.layout.places[key]?.dock);
const ALIGNS = {
  vertical: [{ label: 'En haut', menu: 'Aligner en haut' }, { label: 'En bas', menu: 'Aligner en bas' }],
  horizontal: [{ label: 'À gauche', menu: 'Aligner à gauche' }, { label: 'À droite', menu: 'Aligner à droite' }],
};
const alignsOf = (dock) => (dock === 'left' || dock === 'right' ? ALIGNS.vertical : ALIGNS.horizontal);

export function placeAddon(key, dock) {
  if (fullKey === key && dock === 'hidden') fullKey = null;
  S.layout = moveAddon(S.layout, key, dock);
  closeAutoTabs(dock);
  saveLayout();
  renderAll();
  refreshPicker();
}

function closeMenus() {
  for (const m of document.querySelectorAll('.place-menu')) m.remove();
}

function placeMenu(key, anchor) {
  closeMenus();
  const here = S.layout.places[key]?.dock;
  const own = infoOf(key).menuItems?.() ?? [];
  const places = isPinned(key) ? [] : DOCK_PLACES.filter(([p]) => p !== here);
  const aligns = isPinned(key) || !isInDock(key) ? [] : alignsOf(here).map((a, i) => [i === 1, a.menu]).filter(([isAtEnd]) => isAtEnd !== (S.layout.places[key].isAtEnd === true));
  if (!own.length && !places.length) return;
  const entry = (glyph, label, run) => el('button', { type: 'button', role: 'menuitem', onclick: () => { closeMenus(); run(); } }, el('span', { class: 'glyph' }, glyph), label);
  const menu = el('div', { class: 'place-menu', role: 'menu' },
    ...own.map((item) => entry(item.glyph ?? '', item.label, item.onclick)),
    own.length && places.length ? el('hr', { class: 'place-menu-sep' }) : '',
    ...aligns.map(([isAtEnd, menu]) => entry(isAtEnd ? '⇥' : '⇤', menu, () => alignPlaced(key, isAtEnd))),
    aligns.length && places.length ? el('hr', { class: 'place-menu-sep' }) : '',
    ...places.map(([p, glyph, label]) => entry(glyph, label, () => placeAddon(key, p))));
  document.body.append(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.left = `${Math.min(r.left, innerWidth - menu.offsetWidth - 8)}px`;
  menu.style.top = `${r.bottom + menu.offsetHeight + 8 > innerHeight ? r.top - menu.offsetHeight - 4 : r.bottom + 4}px`;
  setTimeout(() => document.addEventListener('pointerdown', (e) => { if (!menu.contains(e.target)) closeMenus(); }, { once: true }));
}

// The drop zones cover the docks while dragging: a tab under the pointer means « put it before this one ».
const tabUnder = (e) => document.elementsFromPoint(e.clientX, e.clientY).find((n) => n.classList?.contains('dock-tab')) ?? null;

function reorderBefore(key, beforeKey) {
  document.body.classList.remove('dragging-addon');
  S.layout = reorderAddon(S.layout, key, beforeKey);
  saveLayout();
  renderAll();
}

// Dragging a tab or a window title shows the five targets; dropping on one moves the addon there.
function dropZones() {
  if (document.getElementById('drop-zones')) return;
  const zones = el('div', { id: 'drop-zones', 'aria-hidden': 'true' }, ...DOCK_PLACES.filter(([p]) => p !== 'hidden').map(([p, glyph, label]) => {
    const zone = el('div', { class: `drop-zone zone-${p}`, 'data-place': p }, el('span', {}, glyph, ' ', label));
    zone.addEventListener('dragover', (e) => {
      e.preventDefault();
      const target = tabUnder(e);
      for (const t of document.querySelectorAll('.dock-tab.drop-before')) if (t !== target) t.classList.remove('drop-before');
      target?.classList.add('drop-before');
      zone.classList.toggle('over', !target);
    });
    zone.addEventListener('dragleave', () => zone.classList.remove('over'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('over');
      const key = e.dataTransfer.getData('text/x-addon');
      if (!key) return;
      const target = tabUnder(e);
      target?.classList.remove('drop-before');
      if (target) reorderBefore(key, target.dataset.tab);
      else placeAddon(key, p);
    });
    return zone;
  }));
  document.body.append(zones);
}

function draggable(node, key) {
  node.draggable = true;
  node.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/x-addon', key);
    e.dataTransfer.effectAllowed = 'move';
    requestAnimationFrame(() => document.body.classList.add('dragging-addon'));
  });
  node.addEventListener('dragend', () => document.body.classList.remove('dragging-addon'));
}

// A tab whose addon keeps a history opens it from a small clock beside its name.
function historyClock(info) {
  const history = info.menuItems?.()[0];
  if (!history) return null;
  const open = (e) => { e.preventDefault(); e.stopPropagation(); history.onclick(); };
  return el('span', { class: 'tab-history', role: 'button', tabindex: '0', title: history.label, 'aria-label': history.label, onclick: open, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') open(e); } }, iconNode('history'));
}

function tab(key, dock) {
  const info = infoOf(key);
  const isShown = shownIn(shownLayout(), dock).includes(key);
  const button = uiTab([el('span', { class: 'tab-icon' }, iconNode(key), tabBadgeNode(key)), el('span', { class: 'tab-label' }, info.label, tabCountNode(key))], { isActive: isShown, class: 'dock-tab', 'data-tab': key, title: isPinned(key) ? `${info.label} : ${info.desc ?? ''}` : `${info.label} : ${info.desc ?? ''}\nClic droit pour le déplacer ; glisse-le sur un autre onglet pour changer l'ordre, ou vers un bord pour changer de dock.`, 'aria-pressed': String(isShown) });
  button.addEventListener('click', () => chooseTab(dock, key));
  button.addEventListener('contextmenu', (e) => { e.preventDefault(); placeMenu(key, button); });
  // A tab whose addon keeps a history opens it from a small clock beside its name.
  const clock = historyClock(info);
  if (clock) button.append(clock);
  if (!isPinned(key)) draggable(button, key);
  return button;
}

// The defect reporter (web/chrome/chrome.js), opened from the foot of the right stripe instead of its
// floating bubble (hidden while this tab exists); the bubble keeps the panel and the count.
function reportTab() {
  const bubble = document.querySelector('.bubble');
  const count = bubble?.querySelector('.bubble-n')?.textContent?.trim();
  return uiTab([el('span', { class: 'tab-icon' }, '⚑'), count && count !== '0' ? el('span', { class: 'report-count' }, count) : ''], { class: 'dock-tab report-tab', title: 'Signaler un défaut de Claudar', 'aria-label': 'Signaler un défaut', onclick: () => bubble?.click() });
}

function grip(dockNode, dock) {
  const handle = el('div', { class: 'dock-grip', title: 'Glisse pour redimensionner' });
  handle.addEventListener('pointerdown', (down) => {
    down.preventDefault();
    handle.setPointerCapture(down.pointerId);
    const rect = dockNode.getBoundingClientRect();
    const isWidth = dock !== 'top' && dock !== 'bottom';
    const measure = (e) => ({ outer: e.clientX - rect.left, left: e.clientX - rect.left, right: rect.right - e.clientX, top: e.clientY - rect.top, bottom: rect.bottom - e.clientY })[dock];
    const max = isWidth ? innerWidth * 0.7 : innerHeight * 0.7;
    let size = S.layout.sizes[dock];
    const move = (e) => {
      size = Math.round(Math.min(max, Math.max(SIZE_MIN, measure(e))));
      dockNode.style[isWidth ? 'width' : 'height'] = `${size}px`;
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      S.layout = { ...S.layout, sizes: { ...S.layout.sizes, [dock]: size } };
      saveLayout();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up, { once: true });
  });
  return handle;
}

// Keeps the nodes already in place attached: a detached iframe reloads and loses where it was.
export function placeChildren(root, wanted) {
  for (const child of [...root.children]) if (!wanted.includes(child)) child.remove();
  wanted.forEach((node, i) => {
    if (root.children[i] !== node) root.insertBefore(node, root.children[i] ?? null);
  });
}

export function leaveFull() {
  if (!fullKey) return false;
  fullKey = null;
  renderAll();
  return true;
}

function withFull(key, node) {
  node.classList.toggle('fullsize', fullKey === key);
  return node;
}

function fullButton(key) {
  return uiIconButton(fullKey === key ? '⤡' : '⤢', { label: fullKey === key ? 'Réduire' : 'Plein écran', tone: 'ghost', size: 'sm', onclick: () => { fullKey = fullKey === key ? null : key; renderAll(); } });
}

// The stripe hides its scrollbar: the dock says which way more addons wait.
function markOverflow(dockNode, stripe) {
  dockNode.classList.toggle('has-more-above', stripe.scrollTop > 1);
  dockNode.classList.toggle('has-more-below', stripe.scrollHeight - stripe.clientHeight - stripe.scrollTop > 1);
}

// Left and right edges: a stripe of icons on the outer side, the open addon beside it (WebStorm's
// tool windows); a stripe never runs out of room. Top and bottom: tabs that scroll sideways.
function renderDock(dock, nodeOf) {
  const node = document.querySelector(`.dock[data-dock="${dock}"]`);
  if (!node) return;
  const layout = shownLayout();
  const keys = addonsIn(layout, dock);
  node.hidden = keys.length === 0;
  if (dock === 'right') document.body.classList.toggle('has-report-tab', keys.length > 0);
  if (!keys.length) return;
  const isSide = dock !== 'top' && dock !== 'bottom';
  node.parts ??= (() => {
    const parts = { tabs: el('div', { class: isSide ? 'dock-stripe' : 'dock-tabs', role: 'tablist' }), head: el('div', { class: 'dock-head' }), body: el('div', { class: 'dock-body' }), grip: grip(node, dock) };
    parts.panel = el('div', { class: 'dock-panel' }, ...(isSide ? [parts.head] : []), parts.body);
    if (!isSide) parts.tabs.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { parts.tabs.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
    node.replaceChildren(parts.tabs, parts.panel, parts.grip);
    if (isSide) {
      parts.tabs.addEventListener('scroll', () => markOverflow(node, parts.tabs), { passive: true });
      new ResizeObserver(() => markOverflow(node, parts.tabs)).observe(parts.tabs);
    }
    return parts;
  })();
  const isCollapsed = layout.collapsed[dock] === true;
  const active = activeIn(layout, dock) ?? keys[0];
  node.classList.toggle('collapsed', isCollapsed);
  node.style.width = isSide && !isCollapsed ? `${S.layout.sizes[dock]}px` : '';
  node.style.height = !isSide && !isCollapsed ? `${S.layout.sizes[dock]}px` : '';
  const fold = () => foldDock(dock);
  const hasMenu = (key) => !isPinned(key) || Boolean(infoOf(key).menuItems?.()?.length);
  const actions = (key) => [fullButton(key), hasMenu(key) ? uiIconButton('⋯', { label: isPinned(key) || infoOf(key).menuItems?.()?.length ? 'Plus d’actions' : 'Déplacer', tone: 'ghost', size: 'sm', onclick: (e) => placeMenu(key, e.currentTarget) }) : '', uiIconButton('–', { label: 'Replier ce bord', tone: 'ghost', size: 'sm', onclick: fold })];
  const headOf = (key) => [el('span', { class: 'dock-title' }, iconNode(key), infoOf(key).label, tabCountNode(key), scopeBadge(infoOf(key)), infoOf(key).headControl?.() ?? ''), el('span', { class: 'dock-spacer' }), ...actions(key)];
  if (isSide) {
    const { start, end } = byAlignment(S.layout, keys);
    node.parts.tabs.replaceChildren(...start.map((k) => tab(k, dock)), el('span', { class: 'dock-stripe-spacer' }), ...end.map((k) => tab(k, dock)), ...(dock === 'right' ? [reportTab()] : []));
    node.parts.head.replaceChildren(...headOf(active));
    markOverflow(node, node.parts.tabs);
  } else {
    const { start, end } = byAlignment(S.layout, keys);
    node.parts.tabs.replaceChildren(...start.map((k) => tab(k, dock)), ...(end.length ? [el('span', { class: 'dock-spacer' }), ...end.map((k) => tab(k, dock))] : []), ...(isCollapsed ? [] : [el('span', { class: end.length ? 'dock-actions-gap' : 'dock-spacer' }), ...actions(active)]));
    node.parts.tabs.querySelector('.dock-tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  placeChildren(node.parts.body, isCollapsed ? [] : [withFull(active, nodeOf(active))]);
}

function floatWindow(key) {
  const info = infoOf(key);
  const title = el('div', { class: 'float-title' }, el('span', { class: 'tab-icon' }, iconNode(key), tabBadgeNode(key)), el('span', { class: 'float-label' }, info.label, tabCountNode(key)), historyClock(info) ?? '', scopeBadge(info), info.headControl?.() ?? '');
  const body = el('div', { class: 'float-body' });
  const actions = el('span', { class: 'float-actions' });
  const win = el('section', { class: 'float-win', 'data-float': key }, el('header', {}, title, actions), body);
  win.parts = { body, actions };
  title.addEventListener('pointerdown', (down) => {
    if (down.button !== 0) return;
    down.preventDefault();
    const start = { x: win.offsetLeft, y: win.offsetTop, px: down.clientX, py: down.clientY };
    const move = (e) => {
      win.style.left = `${Math.min(innerWidth - 80, Math.max(0, start.x + e.clientX - start.px))}px`;
      win.style.top = `${Math.min(innerHeight - 40, Math.max(0, start.y + e.clientY - start.py))}px`;
    };
    const up = () => {
      removeEventListener('pointermove', move);
      win.classList.remove('dragging');
      remember(key, win);
    };
    if (win.classList.contains('maximized')) return;
    win.classList.add('dragging');
    addEventListener('pointermove', move);
    addEventListener('pointerup', up, { once: true });
  });
  title.addEventListener('pointerdown', () => raise(win));
  title.addEventListener('dblclick', () => toggleMaximized(key, win));
  win.addEventListener('pointerdown', () => raise(win));
  win.append(...EDGES.map((edge) => resizeHandle(key, win, edge)));
  new ResizeObserver(() => { if (win.isConnected && win.dataset.ready && !win.classList.contains('maximized')) remember(key, win); }).observe(win);
  return win;
}

const MIN_W = 260;
const MIN_H = 160;
const EDGES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

// Any edge or corner resizes, kept inside the viewport.
function resizeHandle(key, win, edge) {
  const handle = el('div', { class: `float-edge e-${edge}`, 'aria-hidden': 'true' });
  handle.addEventListener('pointerdown', (down) => {
    if (down.button !== 0) return;
    down.preventDefault();
    down.stopPropagation();
    win.classList.remove('maximized');
    const r = { x: win.offsetLeft, y: win.offsetTop, w: win.offsetWidth, h: win.offsetHeight };
    const move = (e) => {
      const dx = e.clientX - down.clientX;
      const dy = e.clientY - down.clientY;
      let { x, y, w, h } = r;
      if (edge.includes('e')) w = Math.min(innerWidth - x, Math.max(MIN_W, r.w + dx));
      if (edge.includes('s')) h = Math.min(innerHeight - y, Math.max(MIN_H, r.h + dy));
      if (edge.includes('w')) { w = Math.max(MIN_W, Math.min(r.w - dx, r.x + r.w)); x = r.x + r.w - w; }
      if (edge.includes('n')) { h = Math.max(MIN_H, Math.min(r.h - dy, r.y + r.h)); y = r.y + r.h - h; }
      Object.assign(win.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    };
    const up = () => { removeEventListener('pointermove', move); remember(key, win); };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up, { once: true });
  });
  return handle;
}

// Maximised fills the viewport with a margin; the remembered geometry stays the restored one.
function toggleMaximized(key, win) {
  const isMax = win.classList.toggle('maximized');
  if (!isMax) {
    const f = S.layout.floats[key];
    if (f) Object.assign(win.style, { left: `${f.x}px`, top: `${f.y}px`, width: `${f.w}px`, height: `${f.h}px` });
  }
  win.parts.maxButton.textContent = isMax ? '❐' : '□';
  win.parts.maxButton.title = isMax ? 'Restaurer' : 'Agrandir';
}

let topZ = 40;
const raise = (win) => { win.style.zIndex = String(++topZ); };

function remember(key, win) {
  const f = { x: win.offsetLeft, y: win.offsetTop, w: win.offsetWidth, h: win.offsetHeight };
  const old = S.layout.floats[key];
  if (old && old.x === f.x && old.y === f.y && old.w === f.w && old.h === f.h) return;
  S.layout = { ...S.layout, floats: { ...S.layout.floats, [key]: f } };
  saveLayout();
}

function renderFloats(nodeOf) {
  const keys = addonsIn(shownLayout(), 'float');
  for (const [key, win] of floatWins) if (!keys.includes(key)) { win.remove(); floatWins.delete(key); }
  for (const key of keys) {
    let win = floatWins.get(key);
    if (!win) {
      win = floatWindow(key);
      floatWins.set(key, win);
      const f = S.layout.floats[key];
      Object.assign(win.style, { left: `${Math.min(f.x, innerWidth - 120)}px`, top: `${Math.min(f.y, innerHeight - 80)}px`, width: `${f.w}px`, height: `${f.h}px` });
      document.body.append(win);
      raise(win);
      requestAnimationFrame(() => { win.dataset.ready = '1'; });
    }
    win.parts.maxButton ??= uiIconButton('□', { label: 'Agrandir', tone: 'ghost', size: 'sm', class: 'float-max', onclick: () => toggleMaximized(key, win) });
    win.parts.actions.replaceChildren(
      win.parts.maxButton,
      uiIconButton('⋯', { label: 'Ancrer ou retirer', tone: 'ghost', size: 'sm', onclick: (e) => placeMenu(key, e.currentTarget) }),
      uiIconButton('×', { label: 'Fermer', tone: 'ghost', size: 'sm', onclick: () => placeAddon(key, 'hidden') }));
    placeChildren(win.parts.body, [withFull(key, nodeOf(key))]);
  }
}

// The addon the phone view shows: kept in the page, the layout being shared with the wide screens.
let phoneKey = null;

function renderPhoneDock(nodeOf) {
  const root = document.getElementById('phone-addons');
  const layout = shownLayout();
  const keys = [...DOCKS, 'float'].flatMap((dock) => addonsIn(layout, dock));
  if (!keys.includes(phoneKey)) phoneKey = keys[0] ?? null;
  root.parts ??= (() => {
    const parts = { tabs: el('div', { class: 'dock-tabs', role: 'tablist' }), head: el('div', { class: 'dock-head' }), body: el('div', { class: 'dock-body' }) };
    root.replaceChildren(parts.tabs, parts.head, parts.body);
    return parts;
  })();
  const { tabs, head, body } = root.parts;
  tabs.replaceChildren(...keys.map((key) => {
    const info = infoOf(key);
    const button = uiTab([el('span', { class: 'tab-icon' }, iconNode(key), tabBadgeNode(key)), el('span', { class: 'tab-label' }, info.label, tabCountNode(key))], { isActive: key === phoneKey, class: 'dock-tab', 'data-tab': key, 'aria-pressed': String(key === phoneKey), onclick: () => { phoneKey = key; renderAll(); } });
    const clock = historyClock(info);
    if (clock) button.append(clock);
    return button;
  }));
  head.replaceChildren(...(phoneKey ? [el('span', { class: 'dock-title' }, infoOf(phoneKey).label, scopeBadge(infoOf(phoneKey)), infoOf(phoneKey).headControl?.() ?? '')] : []));
  const isShown = phoneView() === 'addons';
  placeChildren(body, isShown && phoneKey ? [nodeOf(phoneKey)] : []);
  if (isShown) tabs.querySelector('.dock-tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

export function renderDocks(nodeOf) {
  if (fullKey && S.layout.places[fullKey]?.dock === 'hidden') fullKey = null;
  if (isPhone()) {
    fullKey = null;
    for (const win of floatWins.values()) win.remove();
    floatWins.clear();
    return renderPhoneDock(nodeOf);
  }
  document.querySelector('#phone-addons .dock-body')?.replaceChildren();
  for (const dock of DOCKS) renderDock(dock, nodeOf);
  renderFloats(nodeOf);
}

// The picker: every installed addon, with where it sits now.
let pickerGrid = null;

const catalogOf = (key) => S.catalog?.addons.find((x) => x.id === key) ?? null;

function placeControl(info) {
  const here = S.layout.places[info.key]?.dock ?? 'hidden';
  const places = [['hidden', '', 'Masqué'], ...DOCK_PLACES.filter(([p]) => p !== 'hidden')];
  return el('select', { class: 'ad-place', 'aria-label': `Où placer ${info.label}`, onchange: (e) => placeAddon(info.key, e.target.value) },
    ...places.map(([p, , label]) => el('option', { value: p, selected: here === p ? true : null }, label)));
}

// What an installed addon gives the sessions, and its settings form when it declared some.
function addonMore(entry) {
  const gives = entry?.gives ?? { rules: [], skills: [], bin: [] };
  const lines = [
    gives.rules.length ? ['Rules', gives.rules.join(', ')] : null,
    gives.skills.length ? ['Skills', gives.skills.map((n) => `claudar:${n}`).join(', ')] : null,
    gives.bin.length ? ['Commandes', gives.bin.join(', ')] : null,
  ].filter(Boolean);
  if (!lines.length && !entry?.hasSettings) return '';
  const body = el('div', { class: 'ad-more-body' }, ...lines.map(([label, text]) => el('p', {}, el('b', {}, `${label} : `), text)));
  let isFormShown = false;
  return el('details', { class: 'ad-more', ontoggle: (e) => {
    if (!e.target.open || isFormShown || !entry.hasSettings) return;
    isFormShown = true;
    body.append(el('h5', {}, 'Réglages'), addonSettingsForm(entry.id));
  } }, el('summary', {}, entry.hasSettings ? 'Réglages et détails' : 'Ce qu’il donne aux sessions'), body);
}

function alignControl(info) {
  const here = S.layout.places[info.key]?.dock;
  if (!isInDock(info.key) || isPinned(info.key)) return '';
  const isAtEnd = S.layout.places[info.key].isAtEnd === true;
  const [{ label: startLabel }, { label: endLabel }] = alignsOf(here);
  return el('select', { class: 'ad-place ad-align', 'aria-label': `Alignement dans le bord : ${info.label}`, onchange: (e) => alignPlaced(info.key, e.target.value === 'end') },
    el('option', { value: 'start', selected: isAtEnd ? null : true }, startLabel), el('option', { value: 'end', selected: isAtEnd ? true : null }, endLabel));
}

const addonTags = (info, ...more) => [scopeBadge(info), ...more];

// Where an installed addon that is on sits: the selects its card carries.
export const placementControls = (key) => {
  const info = addonInfoOf(key);
  return info && isAddonOn(key) && !isPinned(key) ? [placeControl(info), alignControl(info)].filter(Boolean) : [];
};
export { addonMore };

// The panels Claudar itself provides: no catalog, nothing to install, only where they sit.
function builtinCard(info) {
  const entry = catalogOf(info.key);
  return addonCard({
    icon: iconNode(info.key), name: info.label, tags: addonTags(info), description: info.desc, error: entry?.error ?? info.error,
    entry: { gives: entry?.gives, hasWeb: true, needs: entry?.needs?.length ? entry.needs : info.needs },
    controls: placementControls(info.key),
  });
}

function fillPicker() {
  if (!pickerGrid) return;
  const own = addonInfo.filter((a) => !isPinned(a.key) && isAddonOn(a.key) && (!catalogOf(a.key) || catalogOf(a.key).origin === 'builtin'));
  pickerGrid.replaceChildren(...(own.length ? [el('section', { class: 'mk-catalog' }, el('div', { class: 'mk-catalog-head' }, el('h4', {}, 'Inclus dans Claudar')), el('div', { class: 'mk-grid' }, ...own.map(builtinCard)))] : []));
}

export const refreshPicker = () => { if (pickerGrid?.isConnected) fillPicker(); };

// One section, the marketplace: the addons the catalogs offer (an installed one carries its place,
// its switch and its settings), then what Claudar itself provides.
export function addonPanel() {
  pickerGrid = el('div', {});
  fillPicker();
  return el('div', { class: 'ad' },
    el('p', { class: 'muted settings-lead' }, 'Choisis où chacun s’affiche. Tu peux aussi glisser un onglet vers un bord, ou faire un clic droit dessus.'),
    availableAddons(), pickerGrid);
}
