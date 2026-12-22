import { el } from './api.js';
import { MESSAGE_TYPES } from './format.js';
import { CODE_PALETTES, MESSAGE_THEMES, TYPE_VARS, isColour, messageThemeOf } from './theme.js';
import { preview, saveTheme, savedTheme, shownVariant, translated, variantPicker, VARIANT_LABEL } from './theme-settings.js';
import { uiButton, uiConfirm, uiSegmented } from './ui.js';

const MAX_MESSAGE_THEMES = 20;
// Where a type with no colour of its own gets it from.
const UNSET_TYPE_VARS = { prompt: '--tertiary', reply: '--on-surface' };

const withMessageTheme = (mine) => ({ ...savedTheme(), messageCustom: savedTheme().messageCustom.map((t) => (t.id === mine.id ? mine : t)) });

export function messageThemeMenu(rerender, openSection) {
  const theme = savedTheme();
  const save = (next) => { saveTheme(next); rerender(); };
  const create = () => {
    const now = savedTheme();
    const { code, light, dark } = messageThemeOf(now);
    const id = `messages-${Date.now()}`;
    save({ ...now, messageTheme: id, messageCustom: [...now.messageCustom, { id, name: 'Mon thème', code, light: { ...light }, dark: { ...dark } }] });
  };
  return [
    el('h4', {}, 'Thème des messages'),
    el('p', { class: 'muted settings-lead' }, 'Les couleurs de la conversation, à part du thème de Claudar.'),
    uiButton('Thème de Claudar →', { size: 'sm', onclick: () => openSection('theme') }),
    el('div', { class: 'theme-menu' },
    variantPicker(rerender),
    uiSegmented({ label: 'Thème des messages', class: 'theme-choices', value: messageThemeOf(theme).id,
      options: [...MESSAGE_THEMES, ...theme.messageCustom].map((t) => ({ key: t.id, text: t.name })),
      onPick: (messageTheme) => save({ ...savedTheme(), messageTheme }) }),
    uiButton('Créer le mien', { disabled: theme.messageCustom.length >= MAX_MESSAGE_THEMES, onclick: create })),
  ];
}

export function messageThemeEditor(rerender) {
  const theme = savedTheme();
  const mine = theme.messageCustom.find((t) => t.id === theme.messageTheme);
  if (!mine) return '';
  const variant = shownVariant();
  const styles = typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement) : null;
  const shownColour = (type) => {
    const value = mine[variant][type] ?? styles?.getPropertyValue(UNSET_TYPE_VARS[type] ?? TYPE_VARS[type]).trim();
    return isColour(value) ? value : '#888888';
  };
  const colour = (type, label) => {
    const next = (value) => withMessageTheme({ ...mine, [variant]: { ...mine[variant], [type]: value } });
    return el('input', {
      type: 'color', value: shownColour(type), 'aria-label': `${label} ${VARIANT_LABEL[variant]}`,
      oninput: (e) => preview(next(e.target.value)),
      onchange: (e) => { saveTheme(next(e.target.value)); rerender(); },
    });
  };
  const rename = (e) => { saveTheme(withMessageTheme({ ...mine, name: e.target.value.trim() || mine.name })); rerender(); };
  const remove = async () => {
    if (!(await uiConfirm({ title: `Supprimer le thème « ${mine.name} » ?`, confirm: 'Supprimer', tone: 'danger' }))) return;
    saveTheme({ ...savedTheme(), messageTheme: 'claudar', messageCustom: savedTheme().messageCustom.filter((t) => t.id !== mine.id) });
    rerender();
  };
  return el('div', { class: 'theme-editor' },
    el('input', { type: 'text', value: mine.name, maxlength: '40', 'aria-label': 'Nom du thème', onchange: rename }),
    el('div', { class: 'message-colours' }, ...MESSAGE_TYPES.filter((t) => Object.hasOwn(TYPE_VARS, t.key))
      .flatMap((t) => [el('span', {}, t.label), colour(t.key, t.label)])),
    el('h4', {}, 'Blocs de code'),
    uiSegmented({ label: 'Blocs de code', class: 'theme-choices', value: mine.code, options: CODE_PALETTES.map((p) => ({ key: p.id, text: p.name })),
      onPick: (code) => { saveTheme(withMessageTheme({ ...mine, code })); rerender(); } }),
    uiButton('Supprimer le thème', { onclick: remove }));
}

export function messagePreview() {
  return el('div', { class: 'message-preview', 'aria-label': 'Aperçu' },
    el('div', { class: 'msg-bubble' }, 'Ajoute un test pour ce cas.'),
    el('div', { class: 'thinking' }, '💭 Je regarde d’abord les tests existants.'),
    el('div', { class: 'reply' },
      el('p', {}, 'Voici le test que j’ajoute.'),
      el('figure', { class: 'code-block' }, el('pre', {}, el('span', { class: 'tk-kw' }, 'const'), ' total = ', el('span', { class: 'tk-num' }, '42'), ';'))),
    el('div', { class: 'message-sample t-tool_shell' }, '⌨️ Bash : node --test'),
    el('div', { class: 'message-sample t-question' }, '❓ Je l’ajoute au même fichier ?'));
}
