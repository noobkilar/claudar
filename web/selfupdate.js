import { el, api, toast } from './api.js';
import { uiButton, uiChip } from './ui.js';

// Claudar's own update, in the session footer: this checkout against origin/main, one button that runs
// scripts/update.sh on the server (it restarts Claudar), then « Recharger » once it is done.
const IDLE_POLL_MS = 5 * 60_000;
const RUN_POLL_MS = 2_000;
let suStatus = null;
let suTimer = null;
let suDidRun = false;
let suLastLine = '';

export function startSelfUpdate() {
  suPoll();
}

async function suPoll() {
  clearTimeout(suTimer);
  const res = await api.selfUpdate().catch(() => null);
  // The server is down while it restarts: the last status stays, the run goes on.
  if (res?.ok) suStatus = res.data;
  const state = suStatus?.run?.state;
  if (state === 'running') suDidRun = true;
  if (state === 'running' || (state === 'failed' && suDidRun)) {
    const log = await api.selfUpdateLog(0).catch(() => null);
    suLastLine = log?.ok ? log.data.lines.at(-1) ?? '' : suLastLine;
  }
  suRender();
  suTimer = setTimeout(suPoll, state === 'running' ? RUN_POLL_MS : IDLE_POLL_MS);
}

async function suRun() {
  const res = await api.selfUpdateRun().catch(() => null);
  if (!res?.ok) return toast('La mise à jour n’a pas pu démarrer.');
  suDidRun = true;
  suPoll();
}

const suCommit = (c) => `${c.short} · ${new Date(c.at).toLocaleDateString(document.documentElement.lang || 'fr', { day: 'numeric', month: 'short' })}`;
const suReasonOf = (reason) => ({ 'not-main': 'Ce dossier n’est pas sur la branche main.', 'local-changes': 'Ce dossier a des changements non commités.', diverged: 'Ce dossier a des commits que origin/main n’a pas.' })[reason] ?? 'Le dépôt n’est pas lisible.';

function suView() {
  if (!suStatus || suStatus.error) return null;
  const state = suStatus.run?.state;
  const reason = suStatus.canUpdate ? null : suReasonOf(suStatus.reason);
  if (state === 'running') return { chips: [{ text: 'Mise à jour de Claudar en cours…', tone: 'info', title: suLastLine }] };
  if (state === 'failed' && suDidRun) return { chips: [{ text: 'La mise à jour a échoué', tone: 'danger' }, ...(suLastLine ? [{ text: suLastLine, tone: 'danger' }] : [])], button: 'Réessayer', reason };
  if (suDidRun && state === 'succeeded') return { chips: [{ text: 'Claudar est à jour', tone: 'ok' }], button: 'Recharger', isReload: true };
  if (!suStatus.behindCount) return null;
  const title = suStatus.latest.subject;
  return { chips: [{ text: 'Mise à jour de Claudar disponible', tone: 'warn', title },
    { text: `${suCommit(suStatus.installed)} → ${suCommit(suStatus.latest)} · ${suStatus.behindCount}`, tone: 'warn', title },
    ...(reason ? [{ text: reason, tone: 'danger' }] : [])], button: 'Mettre à jour Claudar', reason };
}

function suRender() {
  const box = document.getElementById('self-update');
  if (!box) return;
  const view = suView();
  box.hidden = !view;
  if (!view) return box.replaceChildren();
  const button = view.button ? uiButton(view.button, { tone: 'primary', size: 'sm', disabled: view.reason || null, title: view.reason, onclick: view.isReload ? () => location.reload() : suRun }) : '';
  box.replaceChildren(el('div', { class: 'lu-line' },
    ...view.chips.map((c) => uiChip(c.text, { tone: c.tone, class: 'lu-chip-text', title: c.title })),
    el('span', { class: 'lu-actions' }, button)));
}
