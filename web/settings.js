import { rememberUi } from './uistate.js';
import { el } from './api.js';
import { autocompactPanel } from './autocompact.js';
import { statusbarPanel } from './statusbar.js';
import { dictationPanel } from './dictation-settings.js';
import { addonPanel } from './dock.js';
import { displayPanel } from './display.js';
import { themePanel } from './theme-settings.js';
import { sessionsPanel } from './menu.js';
import { boardsPanel } from './boardsmenu.js';
import { profilePanel } from './profile-settings.js';
import { noticesPanel } from './notices-settings.js';
import { pluginsPanel } from './plugins-panel.js';
import { runnerPanel } from './runnerusage.js';
import { uiWindowHead, uiButton } from './ui.js';
import { startTour } from './tour.js';

// One settings window: a section list on the left, the section on the right.
let dialog = null;

export function openSettings(onDisplayChange, section = 'addons') {
  const sections = [
    { key: 'addons', icon: '▦', label: 'Addons', hint: 'Placer, régler, ajouter', panel: addonPanel },
    { key: 'plugins', icon: '▤', label: 'Plugins', hint: 'Le journal et ses réglages', panel: pluginsPanel },
    { key: 'statusbar', icon: '▭', label: 'Barre d’état', hint: 'Widgets de Claudar et du terminal', panel: statusbarPanel },
    { key: 'dictation', icon: '⌨', label: 'Saisie', hint: 'Raccourcis des actions et dictée', panel: dictationPanel },
    { key: 'autocompact', icon: '⇲', label: 'Autocompact', hint: 'Note de reprise, puis /compact', panel: autocompactPanel },
    { key: 'boards', icon: '▦', label: 'Boards', hint: 'Le bouton ▦ de la barre du haut', panel: boardsPanel },
    { key: 'sessions', icon: '☷', label: 'Sessions', hint: 'Le menu des sessions à gauche', panel: sessionsPanel },
    { key: 'notices', icon: '⚑', label: 'Notifications', hint: 'Dans la page et sur le bureau', panel: noticesPanel },
    { key: 'runner', icon: '⏱', label: 'Runner', hint: 'Ce que le runner consomme', panel: runnerPanel },
    { key: 'help', icon: '?', label: 'Aide', hint: 'Revoir la visite guidée', panel: () => helpPanel() },
    { key: 'profile', icon: '⚙', label: 'Profil', hint: 'Dépôts, tickets et intégrations', panel: profilePanel },
    { key: 'theme', icon: '◐', label: 'Thème', hint: 'Les couleurs de Claudar', panel: () => themePanel(show) },
    { key: 'messages', icon: '☰', label: 'Messages', hint: 'Thème des messages, affiché ou caché', panel: () => displayPanel(onDisplayChange, show) },
  ];
  dialog ??= (() => {
    const d = el('dialog', { class: 'settings-dialog', 'aria-label': 'Réglages' });
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    d.addEventListener('close', () => rememberUi('settings', null));
    document.body.append(d);
    return d;
  })();
  const nav = el('nav', { class: 'settings-nav' });
  const main = el('div', { class: 'settings-main' });
  const show = (key) => {
    const s = sections.find((x) => x.key === key) ?? sections[0];
    rememberUi('settings', s.key);
    nav.replaceChildren(el('h3', {}, 'Réglages'), ...sections.map((x) => el('button', { type: 'button', 'aria-current': x.key === s.key ? 'page' : null, onclick: () => show(x.key) }, el('span', { class: 'nav-icon' }, x.icon), el('span', {}, x.label, el('small', {}, x.hint)))));
    main.replaceChildren(uiWindowHead(s.label, { class: 'settings-head', onClose: () => dialog.close() }), ...[s.panel()].flat());
  };
  show(section);
  dialog.replaceChildren(nav, main);
  if (!dialog.open) dialog.showModal();
}

function helpPanel() {
  return el('section', { class: 'help-panel' },
    el('p', {}, 'La visite guidée présente chaque partie de Claudar. Elle s’ouvre seule la première fois.'),
    uiButton('Revoir la visite', { tone: 'primary', onclick: () => { document.querySelector('.settings-dialog')?.close(); startTour(); } }));
}
