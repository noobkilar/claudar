import { api, el, skeleton, toast } from './api.js';
import { addonLabelOf } from './dock.js';
import { askForDesktop, desktopState, showNotice } from './notices.js';
import { uiButton, uiCard, uiChip, uiSwitch } from './ui.js';

const DESKTOP_STATES = {
  granted: { tone: 'ok', text: 'Autorisées', hint: 'Rien ne s’affiche ? Vérifie que ton système laisse ce navigateur envoyer des notifications, et que « Ne pas déranger » est éteint.' },
  default: { tone: 'warn', text: 'À autoriser', hint: 'Ton navigateur n’a pas encore dit oui.' },
  denied: { tone: 'danger', text: 'Refusées', hint: 'Ce navigateur les a refusées : remets « Notifications » à « Autoriser » dans les réglages du site, à gauche de l’adresse, puis recharge la page.' },
  unsupported: { tone: 'neutral', text: 'Indisponibles', hint: 'Ce navigateur n’en a pas : il reste celles dans la page.' },
};

export function noticesPanel() {
  const root = el('div', { class: 'ac-panel' }, skeleton({ kind: 'cards', count: 3, label: 'Chargement des réglages' }));
  const draw = (settings) => {
    const save = async (patch) => {
      const res = await api.saveNotices(patch);
      if (!res.ok) toast('Réglage refusé.');
      draw(res.ok ? res.data : settings);
    };
    const line = (label, isOn, onToggle) => el('div', { class: 'ac-line' }, el('span', {}, label), uiSwitch({ label, isOn, onToggle }));
    const toggle = (key, label) => line(label, settings[key], () => save({ [key]: !settings[key] }));
    const muted = settings.mutedAddons;
    const addonLine = (id) => { const isMuted = muted.includes(id); return line(addonLabelOf(id), !isMuted, () => save({ mutedAddons: isMuted ? muted.filter((one) => one !== id) : [...muted, id] })); };
    const desktop = DESKTOP_STATES[desktopState()];
    const allow = desktopState() === 'default' ? uiButton('Autoriser', { size: 'sm', tone: 'primary', onclick: async () => { await askForDesktop(); draw(settings); } }) : '';
    const test = uiButton('Essayer', { size: 'sm', onclick: () => showNotice({ id: `test-${Date.now()}`, title: 'Notification d’essai', text: 'Claudar te prévient ici.', isInPage: settings.isInPage, isOnDesktop: settings.isOnDesktop }, { isForced: true }) });
    root.replaceChildren(
      el('p', { class: 'muted settings-lead' }, 'Un clic sur une notification ouvre la session ou l’addon qu’elle annonce. Il faut une page de Claudar ouverte, même en arrière-plan.'),
      uiCard([toggle('isInPage', 'Dans la page'), toggle('isOnDesktop', 'Sur le bureau'),
        el('div', { class: 'notice-desktop' }, el('span', {}, 'Dans ce navigateur'), uiChip(desktop.text, { tone: desktop.tone }), allow, test), el('p', { class: 'muted ac-help' }, desktop.hint)], { class: 'ac-card' }),
      uiCard([el('strong', {}, 'Sessions'), toggle('isBlocked', 'Une session attend ma réponse'), toggle('isFinished', 'Une session a terminé son tour'),
        el('p', { class: 'muted ac-help' }, 'Pas pour les sous-sessions d’un orchestrateur, sauf si l’une attend une permission.')], { class: 'ac-card' }),
      uiCard([el('strong', {}, 'Addons'), ...settings.senders.map(addonLine), settings.senders.length ? '' : el('p', { class: 'muted ac-help' }, 'Aucun addon n’a encore envoyé de notification. Ils apparaîtront ici.')], { class: 'ac-card' }));
  };
  api.notices().then((res) => (res.ok ? draw(res.data) : root.replaceChildren(el('p', { class: 'muted' }, 'Claudar ne répond pas.'))));
  return root;
}
