import { S, el, api, toast } from './api.js';
import { compileDictionary, currentLanguage } from './i18n.js';
import { EN } from './i18n-en.js';
import { BUILTIN_THEMES, SEEDS, VARIANTS, applyTheme, contrastRatio, themeOf } from './theme.js';
import { uiButton, uiConfirm, uiSegmented } from './ui.js';
import { uiGallery } from './uigallery.js';

const SEED_LABEL = { accent: 'Accent', background: 'Fond', text: 'Texte', success: 'Succès', error: 'Erreur' };
export const VARIANT_LABEL = { light: 'Clair', dark: 'Sombre' };
const MAX_CUSTOM_THEMES = 20;
const MIN_TEXT_CONTRAST = 4.5;

export const translated = (text) => (currentLanguage() === 'en' ? compileDictionary(EN)(text) : text);
export const savedTheme = () => ({ selected: 'claudar', custom: [], messageTheme: 'claudar', messageCustom: [], ...S.theme });

export function preview(next) {
  S.theme = next;
  applyTheme(next);
}

export async function saveTheme(next) {
  preview(next);
  const res = await api.theme(next);
  if (!res.ok) toast('Réglage non enregistré.');
}

const withCustom = (theme) => ({ ...savedTheme(), custom: savedTheme().custom.map((t) => (t.id === theme.id ? theme : t)) });

function choiceRow(label, options, selected, onChoose) {
  return uiSegmented({ label, class: 'theme-choices', value: selected, options: options.map((o) => ({ key: o.id, text: o.name })), onPick: onChoose });
}

export function themePanel(openSection) {
  const panel = el('div', {});
  const render = () => {
    const theme = savedTheme();
    const chosen = themeOf(theme);
    const save = (next) => { saveTheme(next); render(); };
    const create = () => {
      const now = savedTheme();
      const { light, dark } = themeOf(now);
      const id = `custom-${Date.now()}`;
      save({ ...now, selected: id, custom: [...now.custom, { id, name: 'Mon thème', light: { ...light }, dark: { ...dark } }] });
    };
    panel.replaceChildren(
        el('p', { class: 'muted settings-lead' }, 'Les couleurs de l’application, à part de celles des messages.'),
        uiButton('Couleurs des messages →', { size: 'sm', onclick: () => openSection('messages') }),
        el('p', { class: 'muted settings-lead' }, 'Chaque thème a une version claire et une version sombre : la bascule Sombre / Clair choisit laquelle.'),
      el('div', { class: 'theme-menu' },
        variantPicker(render),
        choiceRow('Thème', [...BUILTIN_THEMES, ...theme.custom], chosen.id, (selected) => save({ ...savedTheme(), selected })),
        uiButton('Nouveau thème', { disabled: theme.custom.length >= MAX_CUSTOM_THEMES, onclick: create })),
      theme.custom.some((t) => t.id === chosen.id) ? editor(chosen, render) : '',
      el('h4', {}, 'Composants'),
      uiGallery(),
    );
  };
  render();
  return panel;
}

function editor(theme, render) {
  const warning = el('p', { class: 'theme-warning' });
  let draft = theme;
  const check = () => {
    const hard = VARIANTS.filter((v) => contrastRatio(draft[v].text, draft[v].background) < MIN_TEXT_CONTRAST);
    warning.textContent = hard.length ? `Texte peu lisible sur le fond : ${hard.map((v) => VARIANT_LABEL[v]).join(', ')}` : '';
  };
  const colour = (variant, seed) => el('input', {
    type: 'color', value: theme[variant][seed], 'aria-label': `${SEED_LABEL[seed]} ${VARIANT_LABEL[variant]}`,
    oninput: (e) => { draft = { ...draft, [variant]: { ...draft[variant], [seed]: e.target.value } }; preview(withCustom(draft)); check(); },
    onchange: () => saveTheme(withCustom(draft)),
  });
  const remove = async () => {
    if (!(await uiConfirm({ title: `Supprimer le thème « ${draft.name} » ?`, confirm: 'Supprimer', tone: 'danger' }))) return;
    saveTheme({ ...savedTheme(), selected: 'claudar', custom: savedTheme().custom.filter((t) => t.id !== theme.id) });
    render();
  };
  const name = el('input', { type: 'text', value: theme.name, maxlength: '40', 'aria-label': 'Nom du thème', onchange: (e) => { saveTheme(withCustom({ ...draft, name: e.target.value.trim() || draft.name })); render(); } });
  check();
  return el('div', { class: 'theme-editor' }, name,
    el('div', { class: 'theme-colours' }, el('span', {}), ...VARIANTS.map((v) => el('b', {}, VARIANT_LABEL[v])),
      ...SEEDS.flatMap((seed) => [el('span', {}, SEED_LABEL[seed]), ...VARIANTS.map((v) => colour(v, seed))])),
    warning,
    uiButton('Supprimer le thème', { onclick: remove }));
}

export const shownVariant = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

export const variantPicker = (rerender) => uiSegmented({ label: 'Version', class: 'theme-choices theme-variant', value: shownVariant(), options: ['dark', 'light'].map((v) => ({ key: v, text: VARIANT_LABEL[v] })), onPick: (v) => { S.chrome?.setVariant(v); rerender(); } });
