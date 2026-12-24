import { S, el, api, toast } from './api.js';
import { uiButton } from './ui.js';

// Per held pane: reading, read (dialog or null) or failed. A failed read is retried only after a click or once the pane stops being held.
const trustReads = new Map();
const REREAD_AFTER_ANSWER_MS = 3000;

async function readTrustDialog(pane, rerender) {
  trustReads.set(pane, { state: 'reading' });
  const res = await api.trustDialog(pane).catch(() => ({ ok: false }));
  if (!trustReads.has(pane)) return;
  if (!res.ok || !res.data) {
    trustReads.set(pane, { state: 'failed' });
    return;
  }
  trustReads.set(pane, { state: 'read', dialog: res.data.dialog });
  rerender();
}

// The held sessions no orchestrator's line shows: they are drawn in their space.
export function heldAlone(orchestrators) {
  const shown = new Set(orchestrators.flatMap((o) => o.children.map((c) => c.pane)));
  return (S.rows.held ?? []).filter((h) => !shown.has(h.pane));
}

export function forgetUnheld(orchestrators) {
  const held = new Set([...(S.rows.held ?? []), ...orchestrators.flatMap((o) => o.children.filter((c) => c.isHeld))].map((h) => h.pane));
  for (const pane of trustReads.keys()) if (!held.has(pane)) trustReads.delete(pane);
}

export const trustReadOf = (pane) => trustReads.get(pane) ?? null;

async function openHeldTab(pane, onStale) {
  const res = await api.focusHeld(pane);
  if (res.ok) return;
  if (res.status === 404) toast('Son onglet n’existe plus.');
  await onStale();
}

// Only the folder the developer read is trusted: the server types nothing if the dialog changed.
export function trustBlock({ pane, name }, dialog, { rerender, onChanged }) {
  const trust = async (e) => {
    const button = e?.currentTarget;
    if (button) button.disabled = true;
    const res = await api.trustHeld(pane, dialog.path).catch(() => ({ ok: false }));
    if (res.ok) {
      const answer = { state: 'answered' };
      trustReads.set(pane, answer);
      // Another startup dialog may follow: a pane still held then waits again.
      setTimeout(async () => {
        if (trustReads.get(pane) !== answer) return;
        await readTrustDialog(pane, rerender);
        rerender();
      }, REREAD_AFTER_ANSWER_MS);
      return onChanged();
    }
    if (button) button.disabled = false;
    if (res.status === 409) toast('Le dialogue a changé, regarde l’onglet.');
    else if (res.status === 404) toast('Son onglet n’existe plus.');
    else toast('La réponse n’a pas été prise en compte.');
    await readTrustDialog(pane, rerender);
    rerender();
  };
  return el('div', { class: 'trust-block' },
    el('span', { class: 'sub-dot is-blocked', 'aria-hidden': 'true' }),
    el('div', { class: 'trust-body' },
      el('div', { class: 'sub-text' }, `${name} · Faire confiance à tout le dossier ${dialog.path} ?`),
      el('span', { class: 'muted' }, 'Ses réglages peuvent lancer des commandes.'),
      el('div', { class: 'proposal-actions' },
        uiButton('Faire confiance', { tone: 'primary', size: 'sm', onclick: trust }),
        uiButton('Ouvrir l’onglet', { size: 'sm', onclick: () => openHeldTab(pane, onChanged) }))));
}

export function heldLine({ pane, name }, { rerender, onChanged = rerender }) {
  if (!trustReads.has(pane)) readTrustDialog(pane, rerender);
  const read = trustReads.get(pane);
  if (read.dialog) return trustBlock({ pane, name }, read.dialog, { rerender, onChanged });
  const isAnswered = read.state === 'answered';
  return uiButton([
    el('span', { class: isAnswered ? 'sub-dot is-idle' : 'sub-dot is-blocked', 'aria-hidden': 'true' }),
    el('span', { class: 'sub-text' }, isAnswered ? `${name} · démarre…` : `${name} · t’attend dans son onglet`),
  ], { class: 'sub-line is-unseen', onclick: () => openHeldTab(pane, onChanged) });
}
