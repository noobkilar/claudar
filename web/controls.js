import { S, el, api, toast, selectedRow } from './api.js';

// The session's model, effort, permission mode and connectors: read from the server, changed
// through it. One small cache per session so the composer, the status bar and the addon agree.

const EFFORTS = ['auto', 'low', 'medium', 'high', 'xhigh', 'max'];
const MODELS = [['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku'], ['fable', 'Fable']];

const cache = new Map();
const listeners = new Set();
export const onControls = (fn) => listeners.add(fn);

export function controlsOf(sessionId) {
  return cache.get(sessionId) ?? null;
}

export async function loadControls(sessionId = S.selected) {
  if (!sessionId) return null;
  const res = await api.controls(sessionId);
  if (!res.ok) return null;
  cache.set(sessionId, res.data);
  for (const fn of listeners) fn(sessionId);
  return res.data;
}

async function change(patch) {
  const row = selectedRow();
  if (!row) return;
  const res = await api.setControls({ sessionId: row.sessionId, ...patch });
  if (!res.ok) {
    const code = res.data?.code;
    toast(code === 'not_at_rest' ? 'La session travaille : réessaie à la fin du tour.' : code === 'blocked' ? 'La session attend une réponse.' : code === 'terminal_draft' ? 'Un brouillon est dans le terminal.' : 'Changement refusé.');
    return;
  }
  cache.set(row.sessionId, res.data);
  for (const fn of listeners) fn(row.sessionId);
  // The status line catches up on Claude Code's next refresh.
  setTimeout(() => loadControls(row.sessionId), 2500);
}

// A small menu anchored to a button, closed by a click elsewhere or Escape.
let openPop = null;
export function closePop() {
  openPop?.remove();
  openPop = null;
}
document.addEventListener('pointerdown', (e) => { if (openPop && !openPop.contains(e.target) && !e.target.closest('[data-pop-anchor]')) closePop(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openPop) { e.stopPropagation(); closePop(); } }, true);

export function popover(anchor, build, { above = true } = {}) {
  if (openPop?.dataset.for === anchor.dataset.popAnchor) return closePop();
  closePop();
  const pop = el('div', { class: 'pop', role: 'menu', 'data-for': anchor.dataset.popAnchor });
  const fill = () => pop.replaceChildren(...build(fill));
  fill();
  document.body.append(pop);
  const r = anchor.getBoundingClientRect();
  const w = pop.offsetWidth;
  pop.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left))}px`;
  // Opens on the side with room: the status bar sits at the top, the composer at the bottom.
  const h = pop.offsetHeight;
  const roomAbove = r.top - 8;
  const roomBelow = window.innerHeight - r.bottom - 8;
  const isAbove = above ? roomAbove >= h || roomAbove > roomBelow : !(roomBelow >= h || roomBelow > roomAbove);
  if (isAbove) pop.style.bottom = `${window.innerHeight - r.top + 6}px`;
  else pop.style.top = `${r.bottom + 6}px`;
  pop.style.maxHeight = `${Math.max(160, (isAbove ? roomAbove : roomBelow) - 6)}px`;
  openPop = pop;
  return pop;
}

// The same menu, opened where the pointer is: the right-click menus.
export function popoverAt(x, y, build) {
  return popover({ dataset: { popAnchor: `at-${x}-${y}` }, getBoundingClientRect: () => ({ left: x, top: y, bottom: y }) }, build, { above: false });
}

const item = (label, { hint, isOn, onclick, trailing } = {}) =>
  el('button', { type: 'button', class: `pop-item${isOn ? ' is-on' : ''}`, role: 'menuitem', onclick },
    el('span', { class: 'pop-label' }, label, hint ? el('span', { class: 'pop-hint' }, hint) : ''),
    trailing ?? (isOn ? el('span', { class: 'pop-check', 'aria-hidden': 'true' }, '✓') : ''));

const effortText = (c) => (c?.effort?.isAuto ? `auto · ${c.effort.level ?? '?'}` : c?.effort?.level ?? '?');

// Model and effort at the head of the status bar, each a button that changes it for this session.
export function modelEffortChips() {
  const c = controlsOf(S.selected);
  if (!c?.model?.name) return [];
  const model = el('button', { type: 'button', class: 'sb-chip', 'data-pop-anchor': 'model', title: 'Changer de modèle pour cette session', onclick: (e) => popover(e.currentTarget, () => [
    el('div', { class: 'pop-title' }, 'Modèle'),
    ...MODELS.map(([k, label]) => item(label, { isOn: c.model.name.toLowerCase().startsWith(k), onclick: () => { closePop(); change({ model: k }); } })),
    el('p', { class: 'pop-note' }, 'Changer de modèle relit tout l’historique : le cache repart à froid. Ton modèle par défaut ne bouge pas.'),
  ]) }, c.model.name, el('span', { class: 'sb-caret', 'aria-hidden': 'true' }, '▾'));
  const effort = el('button', { type: 'button', class: 'sb-chip', 'data-pop-anchor': 'effort', title: 'Changer l’effort pour cette session', onclick: (e) => popover(e.currentTarget, () => [
    el('div', { class: 'pop-title' }, 'Effort'),
    ...EFFORTS.map((k) => item(k === 'auto' ? `auto (${c.effort.level ?? '?'})` : k, { hint: k === 'auto' ? 'Le défaut du modèle' : null, isOn: k === 'auto' ? c.effort.isAuto : !c.effort.isAuto && c.effort.level === k, onclick: () => { closePop(); change({ effort: k }); } })),
    el('p', { class: 'pop-note' }, 'Pour cette session seulement.'),
  ]) }, effortText(c), el('span', { class: 'sb-caret', 'aria-hidden': 'true' }, '▾'));
  return [model, effort];
}
