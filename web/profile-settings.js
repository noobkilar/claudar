import { el, api, toast } from './api.js';
import { uiButton, uiCard } from './ui.js';

// Réglages › Profil: every key of the profile. Only what changed is sent, so a key edited in the
// file while the window is open is left alone.
const profileTextOf = (field) => {
  if (field.value === null) return '';
  if (['json', 'map', 'sections'].includes(field.type)) return JSON.stringify(field.value, null, 2);
  if (Array.isArray(field.value)) return field.value.join(field.type === 'lines' ? '\n' : ', ');
  return String(field.value);
};

function profileValueOf(field, text, key = field.key) {
  if (field.type === 'list' || field.type === 'lines') return text.split(field.type === 'lines' ? '\n' : ',').map((x) => x.trim()).filter(Boolean);
  if (field.type === 'hosts') {
    const hosts = text.split(',').map((x) => x.trim()).filter(Boolean);
    return hosts.length > 1 ? hosts : text.trim();
  }
  if (field.type === 'number') return text.trim() && Number.isFinite(Number(text)) ? Number(text) : text.trim();
  if (!['json', 'map', 'sections'].includes(field.type) || !text.trim()) return text.trim();
  try { return JSON.parse(text); } catch { throw Object.assign(new Error('invalid JSON'), { key }); }
}

export const profileDraftOf = (fields) => Object.fromEntries(fields.map((f) => [f.key, f.type === 'object'
  ? { isOn: f.value !== null, values: Object.fromEntries(f.fields.map((sub) => [sub.key, profileTextOf(sub)])) }
  : profileTextOf(f)]));

export function changedValues(fields, draft) {
  const changed = {};
  for (const field of fields) {
    const entry = draft[field.key];
    if (field.type !== 'object') {
      if (entry !== profileTextOf(field)) changed[field.key] = profileValueOf(field, entry);
      continue;
    }
    const wasOn = field.value !== null;
    if (!entry.isOn) { if (wasOn) changed[field.key] = null; continue; }
    const subs = Object.fromEntries(field.fields.filter((sub) => entry.values[sub.key] !== profileTextOf(sub)).map((sub) => [sub.key, profileValueOf(sub, entry.values[sub.key], `${field.key}.${sub.key}`) || null]));
    if (!wasOn || Object.keys(subs).length) changed[field.key] = subs;
  }
  return changed;
}

const PROFILE_GROUP_TITLES = { repos: 'Dépôts', tickets: 'Tickets', forge: 'Forge et messages', tools: 'Outils', voice: 'Voix', other: 'Autres' };

export function profilePanel() {
  const root = el('div', { class: 'sb-panel' }, el('p', { class: 'muted' }, 'Lecture du profil…'));
  let view = null;
  let draft = null;
  let failure = null;

  const show = (data) => { view = data; draft = profileDraftOf(data.fields); failure = null; render(); };

  async function save() {
    let values;
    try { values = changedValues(view.fields, draft); } catch (err) { failure = { key: err.key, text: 'JSON invalide.' }; return render(); }
    if (!Object.keys(values).length) return toast('Rien à enregistrer.');
    const res = await api.profileSave(values);
    if (res.ok) { show(res.data); return toast('Profil enregistré.'); }
    failure = res.data?.code === 'bad_value' ? { key: res.data.key, text: 'Valeur refusée.' } : { key: null, text: 'Profil non enregistré.' };
    render();
  }

  async function restart() {
    const res = await api.profileRestart();
    toast(res.ok ? 'Claudar redémarre, la page se reconnecte.' : 'Redémarrage refusé.');
  }

  function control(field, key, text, onInput) {
    const isLong = ['json', 'map', 'sections', 'lines'].includes(field.type);
    const placeholder = field.default === null ? '' : String(field.default);
    const input = el(isLong ? 'textarea' : 'input', { class: 'pf-input', placeholder, rows: field.type === 'json' ? '10' : isLong ? '4' : null, spellcheck: 'false', autocomplete: 'off', oninput: (e) => onInput(e.currentTarget.value) });
    input.value = text;
    return el('label', { class: 'pf-field' }, el('span', { class: 'pf-label' }, field.label), el('small', { class: 'muted' }, field.help), input,
      failure?.key === key ? el('small', { class: 'pf-error' }, failure.text) : '');
  }

  function card(field) {
    if (field.type !== 'object') return uiCard(control(field, field.key, draft[field.key], (value) => { draft[field.key] = value; }), { class: 'ac-card' });
    const entry = draft[field.key];
    return uiCard([el('div', { class: 'ac-line' }, el('span', {}, field.label),
        el('input', { type: 'checkbox', 'aria-label': field.label, checked: entry.isOn ? '' : null, onchange: (e) => { entry.isOn = e.currentTarget.checked; render(); } })), el('small', { class: 'muted' }, field.help), ...(entry.isOn ? field.fields.map((sub) => control(sub, `${field.key}.${sub.key}`, entry.values[sub.key], (value) => { entry.values[sub.key] = value; })) : [])], { class: 'ac-card' });
  }

  function render() {
    const restartBanner = view.needsRestart
      ? uiCard([el('span', {}, 'Le fichier a changé : redémarre Claudar pour l’appliquer.'), view.canRestart ? uiButton('Redémarrer', { tone: 'primary', onclick: restart }) : el('small', { class: 'muted' }, 'Redémarre claudar serve à la main.')], { tag: 'div', class: 'ac-card pf-restart' })
      : '';
    const groups = Object.entries(PROFILE_GROUP_TITLES).flatMap(([group, title]) => [el('h4', { class: 'pf-group' }, title), ...view.fields.filter((f) => f.group === group).map(card)]);
    root.replaceChildren(
      el('p', { class: 'muted settings-lead' }, 'Ce qui est propre à ce poste. Un champ vide prend la valeur par défaut.'),
      el('p', { class: 'muted ac-help' }, el('code', {}, view.path)),
      view.error ? el('p', { class: 'pf-error' }, 'Le fichier du profil est illisible : corrige-le à la main.') : '',
      restartBanner,
      ...(view.error ? [] : groups),
      view.error ? '' : el('div', { class: 'pf-save' }, failure && !failure.key ? el('small', { class: 'pf-error' }, failure.text) : '', uiButton('Enregistrer', { tone: 'primary', onclick: save })),
    );
  }

  api.profile().then((res) => (res.ok ? show(res.data) : root.replaceChildren(el('p', { class: 'pf-error' }, 'Profil non lu.'))));
  return root;
}
