import { api, el, S, skeleton } from './api.js';
import { ansiNodes } from './format.js';
import { uiButton, uiIconButton, uiSegmented, uiCard, uiEmpty } from './ui.js';

// Réglages › Barre d'état: two bars from the same widgets, Claudar page's and the terminal's,
// with a live preview on the selected session. Nothing reaches the terminal until « Utiliser dans
// le terminal »; Claudar's bar applies to this page only.
export function statusbarPanel() {
  const root = el('div', { class: 'sb-panel' }, skeleton({ kind: 'cards', count: 3, label: 'Chargement des réglages' }));
  let draft = null;
  let info = null;
  let target = 'page';
  const configOf = () => (target === 'page' ? info.pageConfig : info.config);
  const preview = el('div', { class: 'sb-preview', 'aria-live': 'polite' });
  let previewTimer = null;
  const refreshPreview = () => {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(async () => {
      const res = await api.previewStatusbar(S.selected, draft);
      preview.replaceChildren(...(res.ok && res.data.line ? ansiNodes(res.data.line, el) : [uiEmpty('Aucun aperçu : la session n’a pas encore affiché sa barre.', { tag: 'span' })]));
    }, 150);
  };
  let saveTimer = null;
  const changed = () => {
    render();
    refreshPreview();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      const res = await api.saveStatusbar(draft, target);
      if (res.ok) info = { ...info, ...res.data };
      if (target === 'page') dispatchEvent(new Event('claudar:statusbar'));
    }, 400);
  };
  const labelOf = (key) => info.widgets.find((w) => w.key === key)?.label ?? key;

  function widgetRow(w, index) {
    const move = (delta) => () => {
      const list = [...draft.widgets];
      const [item] = list.splice(index, 1);
      list.splice(index + delta, 0, item);
      draft = { ...draft, widgets: list };
      changed();
    };
    return el('li', { class: `sb-widget${w.isOn ? '' : ' is-off'}` },
      el('label', { class: 'sb-widget-name' },
        el('input', { type: 'checkbox', checked: w.isOn || null, onchange: (e) => { draft = { ...draft, widgets: draft.widgets.map((x) => (x.key === w.key ? { ...x, isOn: e.target.checked } : x)) }; changed(); } }),
        labelOf(w.key)),
      el('span', { class: 'sb-moves' },
        uiIconButton('↑', { label: `Monter ${labelOf(w.key)}`, title: 'Monter', tone: 'ghost', size: 'sm', disabled: index === 0 || null, onclick: move(-1) }),
        uiIconButton('↓', { label: `Descendre ${labelOf(w.key)}`, title: 'Descendre', tone: 'ghost', size: 'sm', disabled: index === draft.widgets.length - 1 || null, onclick: move(1) })));
  }

  function render() {
    const targetSwitch = uiSegmented({ label: 'Barre à régler', class: 'sb-target', value: target, options: [{ key: 'page', text: 'Claudar' }, { key: 'terminal', text: 'Terminal' }], onPick: (key) => { target = key; draft = configOf(); render(); refreshPreview(); } });
    const pageState = el('div', { class: 'ac-line' },
      el('span', { class: 'muted sb-state' }, info.isPageCustom ? 'Claudar affiche cette barre. Le terminal garde la sienne.' : 'Claudar affiche la barre du terminal. Coche ou ordonne un widget pour lui donner la sienne.'),
      info.isPageCustom ? uiButton('Reprendre la barre du terminal', { size: 'sm', onclick: async () => {
        const res = await api.resetPageStatusbar();
        if (res.ok) { info = { ...info, ...res.data }; draft = configOf(); render(); refreshPreview(); dispatchEvent(new Event('claudar:statusbar')); }
      } }) : '');
    const use = uiButton(info.isActive ? 'Revenir à ma barre d’avant' : 'Utiliser dans le terminal', { tone: info.isActive ? 'plain' : 'primary', size: 'sm', onclick: async (e) => {
      e.currentTarget.disabled = true;
      const res = await api.useStatusbar(!info.isActive);
      if (res.ok) { info = { ...info, ...res.data }; render(); }
    } });
    root.replaceChildren(
      el('div', { class: 'ac-line sb-head' }, el('p', { class: 'muted settings-lead' }, target === 'page' ? 'La barre sous la conversation, dans Claudar seulement.' : 'La barre de Claude Code dans ton terminal.'), targetSwitch),
      uiCard([preview, target === 'page' ? pageState : el('div', { class: 'ac-line' },
          el('span', { class: 'muted sb-state' }, info.isActive ? 'Active dans le terminal : chaque session la prend à son prochain rafraîchissement (30 s).' : `Le terminal affiche encore : ${info.command ?? 'aucune barre'}`),
          use)], { class: 'ac-card sb-top' }),
      uiCard([el('div', { class: 'ac-line' }, el('span', {}, 'Préréglages'),
        el('div', { class: 'ui-row' }, ...(info.presets ?? []).map((p) => uiButton(p.label, { size: 'sm', onclick: async () => {
          const res = await api.presetStatusbar(p.key, target);
          if (!res.ok) return;
          info = { ...info, ...res.data };
          draft = configOf();
          render();
          refreshPreview();
        } })))), el('p', { class: 'muted ac-help' }, 'Les widgets « ccusage » couvrent toutes tes sessions, aux prix de l’API (ton forfait ne les facture pas) ; recalculés chaque minute.')], { class: 'ac-card' }),
      uiCard([el('div', { class: 'ac-line' }, el('span', {}, 'Widgets'), el('span', { class: 'muted' }, `${draft.widgets.filter((w) => w.isOn).length} affichés`)), el('ul', { class: 'sb-widgets' }, ...draft.widgets.map(widgetRow))], { class: 'ac-card' }),
      uiCard([el('div', { class: 'ac-line' }, el('span', {}, 'Couleurs des pourcentages'),
          el('span', { class: 'sb-thresholds' },
            'jaune dès ', el('input', { type: 'number', min: '1', max: '100', value: String(draft.warnAt), onchange: (e) => { draft = { ...draft, warnAt: Number(e.target.value) }; changed(); } }), ' %, rouge dès ',
            el('input', { type: 'number', min: '1', max: '100', value: String(draft.alertAt), onchange: (e) => { draft = { ...draft, alertAt: Number(e.target.value) }; changed(); } }), ' %')), el('div', { class: 'ac-line' }, el('span', {}, 'Séparateur'),
          uiSegmented({ value: draft.separator, options: [' │ ', ' · ', '  ', ' | '].map((key) => ({ key, text: key.trim() || 'espace' })), onPick: (separator) => { draft = { ...draft, separator }; changed(); } })), el('label', { class: 'ac-line' }, el('span', {}, 'Texte libre'),
          el('input', { type: 'text', class: 'sb-text', maxlength: '120', value: draft.text, onchange: (e) => { draft = { ...draft, text: e.target.value }; changed(); } }))], { class: 'ac-card' }),
    );
  }

  api.statusbar().then((res) => {
    if (!res.ok) return root.replaceChildren(el('p', { class: 'muted' }, 'Claudar ne répond pas.'));
    info = res.data;
    draft = configOf();
    render();
    refreshPreview();
  });
  return root;
}
