import { S, el, api, toast } from './api.js';
import { MESSAGE_TYPES, DISPLAY_MODE_LABEL, displayModeOf } from './format.js';
import { messageThemeMenu, messageThemeEditor, messagePreview } from './message-theme-settings.js';
import { uiSegmented } from './ui.js';

// One row per message type: shown, folded or hidden. Saved on the server, so every window and the
// side panel share it.
export function displayPanel(onChange, openSection) {
  const panel = el('div', {});
  const rerender = () => panel.replaceWith(displayPanel(onChange, openSection));
  const rows = MESSAGE_TYPES.map((type) => {
    const choose = async (mode) => {
      S.display = { ...S.display, [type.key]: mode };
      for (const b of seg.children) b.setAttribute('aria-pressed', String(b.dataset.key === mode));
      onChange();
      const res = await api.display(S.display);
      if (!res.ok) toast('Réglage non enregistré.');
    };
    const seg = uiSegmented({ label: type.label, value: displayModeOf(S.display, type.key), options: type.modes.map((key) => ({ key, text: DISPLAY_MODE_LABEL[key] })), onPick: choose });
    return el('div', { class: `display-row t-${type.key}`, title: type.hint }, el('span', { class: 'swatch' }), el('span', { class: 'type-icon', 'aria-hidden': 'true' }, type.icon), el('span', {}, type.label, el('small', { class: 'muted' }, type.hint)), seg);
  });
  panel.append(...messageThemeMenu(rerender, openSection), messageThemeEditor(rerender), messagePreview(), el('p', { class: 'muted settings-lead' }, 'Pour chaque type de message : affiché en entier, replié sur une ligne, ou caché.'), el('div', { class: 'display-grid' }, ...rows));
  return panel;
}
