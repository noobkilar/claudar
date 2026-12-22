import { api, el, skeleton, toast } from './api.js';
import { uiButton } from './ui.js';

// The values a setting's input holds, in the type the manifest declared; null when left empty.
function valueOfInput(setting, input) {
  if (setting.type === 'boolean') return input.checked;
  if (input.value === '') return null;
  return setting.type === 'number' ? Number(input.value) : input.value;
}

function inputOf(setting) {
  const shown = setting.value ?? setting.default ?? null;
  if (setting.type === 'boolean') return el('input', { type: 'checkbox', checked: shown === true ? true : null });
  if (setting.type === 'choice') {
    return el('select', {}, ...setting.options.map((o) => el('option', { value: o, selected: o === shown ? true : null }, o)));
  }
  return el('input', { type: setting.type === 'number' ? 'number' : setting.type === 'url' ? 'url' : 'text', value: shown ?? '', placeholder: setting.default != null ? String(setting.default) : '' });
}

// The form of an addon that declared `settings`: read when opened, saved as one block.
export function addonSettingsForm(id) {
  const root = el('div', { class: 'as-form' }, skeleton({ kind: 'rows', count: 2, label: 'Lecture des réglages' }));
  const show = (settings) => {
    const fields = settings.map((setting) => ({ setting, input: inputOf(setting) }));
    const save = uiButton('Enregistrer', {
      size: 'sm', tone: 'primary',
      onclick: async () => {
        save.disabled = true;
        const values = Object.fromEntries(fields.map(({ setting, input }) => [setting.key, valueOfInput(setting, input)]));
        const res = await api.saveAddonSettings(id, values);
        save.disabled = false;
        if (!res.ok) return toast(res.data?.key ? `Valeur refusée pour « ${res.data.key} ».` : 'Réglages refusés.');
        toast('Réglages enregistrés.');
        show(res.data.settings);
      },
    });
    root.replaceChildren(
      ...fields.map(({ setting, input }) => el('label', { class: setting.type === 'boolean' ? 'as-field is-check' : 'as-field' }, el('span', {}, setting.label), input, setting.help ? el('small', { class: 'muted' }, setting.help) : '')),
      el('div', { class: 'as-actions' }, save));
  };
  api.addonSettings(id).then((res) => (res.ok ? show(res.data.settings) : root.replaceChildren(el('p', { class: 'muted' }, 'Réglages illisibles.'))));
  return root;
}
