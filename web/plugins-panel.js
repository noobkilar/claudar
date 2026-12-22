import { S, api, el, toast } from './api.js';
import { journalPanel } from './journal-settings.js';
import { uiSwitch } from './ui.js';

// The plugins of the settings window: each with its switch, and its own settings while it is on.
export function pluginsPanel() {
  const root = el('div', { class: 'plug-panel' });
  const render = (isOn) => {
    const toggle = uiSwitch({ label: 'Activer le journal', isOn, onToggle: async (button) => {
      button.disabled = true;
      const res = await api.addonSwitch('journal', !isOn);
      if (res.ok) return render(!isOn);
      button.disabled = false;
      toast('Refusé.');
    } });
    root.replaceChildren(el('section', { class: isOn ? 'plug-card on' : 'plug-card' },
      el('header', { class: 'plug-head' }, el('span', { class: 'plug-icon', 'aria-hidden': 'true' }, '▤'),
        el('div', { class: 'plug-about' }, el('h4', {}, 'Journal'),
          el('p', {}, 'Ta journée reconstituée : une colonne par session, les trous et l’agenda. Le bouton calendrier de la barre du haut.'),
          el('p', { class: 'muted' }, 'Demande le plugin claudar-journal, qui enregistre l’activité')),
        ),
      el('div', { class: 'plug-switch' }, toggle, el('b', {}, isOn ? 'Journal activé' : 'Journal désactivé'),
        el('p', { class: 'muted' }, 'Désactivé, le journal continue d’enregistrer l’activité de tes sessions : seuls le bouton calendrier et la page disparaissent.')),
      isOn ? el('details', { class: 'plug-config' }, el('summary', {}, 'Réglages'), journalPanel()) : ''));
  };
  render(S.catalog?.addons.find((a) => a.id === 'journal')?.isOn !== false);
  return root;
}
