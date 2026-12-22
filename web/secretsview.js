import { S, el, api, toast } from './api.js';
import { uiButton } from './ui.js';

// A secret a session asked for (bin/claudar-secret, bin/claudar-askpass), typed here so it never
// crosses the session: the server writes it to its file or hands it to sudo. One dialog at a time,
// the oldest ask first.
let secretAsks = [];
let secretShown = null;

const sessionTitle = (sessionId) => {
  for (const rows of Object.values(S.rows ?? {})) for (const r of Array.isArray(rows) ? rows : []) if (r.sessionId === sessionId) return r.title ?? null;
  return null;
};

function secretDialog(ask) {
  const input = el('input', { type: 'password', class: 'sx-input', autocomplete: 'off', spellcheck: 'false', 'aria-label': ask.label });
  const reveal = uiButton('Afficher', { class: 'sx-reveal', onclick: () => { input.type = input.type === 'password' ? 'text' : 'password'; reveal.textContent = input.type === 'password' ? 'Afficher' : 'Masquer'; input.focus(); } });
  const finish = async (isSent) => {
    const value = input.value;
    input.value = '';
    dialog.remove();
    secretShown = null;
    const res = isSent ? await api.secretAnswer(ask.id, value) : await api.secretCancel(ask.id);
    if (!res.ok) toast('Le secret n’a pas pu être transmis');
    paintSecrets();
  };
  const from = ask.sessionId ? sessionTitle(ask.sessionId) : null;
  const dialog = el('div', { class: 'sx', role: 'dialog', 'aria-modal': 'true', 'aria-label': ask.label },
    el('form', { class: 'sx-card', onsubmit: (e) => { e.preventDefault(); finish(true); } },
      el('span', { class: 'sx-lock', 'aria-hidden': 'true' }, ask.kind === 'sudo' ? '#' : '🔑'),
      el('h2', {}, ask.kind === 'sudo' ? 'Mot de passe sudo' : 'Secret demandé'),
      el('p', { class: 'sx-label' }, ask.label),
      ask.dest ? el('p', { class: 'sx-dest' }, 'Écrit dans ', el('code', {}, ask.dest), ', mode 600.') : el('p', { class: 'sx-dest' }, 'Passé directement à sudo, jamais écrit.'),
      from ? el('p', { class: 'sx-from muted' }, `Demandé par « ${from} »`) : '',
      el('div', { class: 'sx-field' }, input, reveal),
      el('p', { class: 'sx-note muted' }, 'La session ne voit jamais la valeur, seulement le résultat.'),
      el('div', { class: 'sx-actions' },
        uiButton('Annuler', { onclick: () => finish(false) }),
        uiButton('Transmettre', { tone: 'primary', type: 'submit' }))));
  dialog.addEventListener('keydown', (e) => { if (e.key === 'Escape') finish(false); });
  return { dialog, input };
}

function paintSecrets() {
  if (secretShown && !secretAsks.some((a) => a.id === secretShown.id)) { secretShown.dialog.remove(); secretShown = null; }
  if (secretShown || !secretAsks.length) return;
  const ask = secretAsks[0];
  const { dialog, input } = secretDialog(ask);
  secretShown = { id: ask.id, dialog };
  document.body.append(dialog);
  input.focus();
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted') new Notification('Secret demandé', { body: ask.label });
}

export function secretsChanged(asks) {
  secretAsks = Array.isArray(asks) ? asks : [];
  paintSecrets();
}

export async function loadSecrets() {
  const res = await api.secrets();
  if (res.ok) secretsChanged(res.data);
}
