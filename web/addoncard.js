import { el } from './api.js';
import { addonFacts } from './format.js';
import { uiCard, uiChip } from './ui.js';

// One addon as a card, installed or on offer: what it touches, where it sits, what it needs, then its controls.
export function addonCard({ icon, name, tags = [], description, entry, controls = [], more = '', error = null, isOff = false, notices = [] }) {
  const rows = addonFacts(entry);
  return uiCard([
    el('header', { class: 'ac-head' }, icon ? el('span', { class: 'picker-icon' }, icon) : '', el('h4', {}, name, ...tags)),
    description ? el('p', { class: 'ac-desc' }, description) : '',
    rows.length ? el('dl', { class: 'ac-facts' }, ...rows.flatMap(([label, items]) => [el('dt', {}, label), el('dd', {}, ...items.map((i) => uiChip(i)))])) : '',
    error ? el('p', { class: 'ad-error' }, `En erreur : ${error}`) : '',
    ...notices,
    controls.length ? el('div', { class: 'ac-controls' }, ...controls) : '',
    more,
  ], { tag: 'article', class: isOff ? 'mk-card ac-card off' : 'mk-card ac-card' });
}
