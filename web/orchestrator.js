import { api, S, el, allRows, toast } from './api.js';
import { keptField, dropTyped } from './keeptyped.js';
import { relativeTime } from './format.js';
import { heldLine } from './held.js';
import { untilAnswered } from './untilanswered.js';
import { uiButton, uiCard, uiSegmented } from './ui.js';

export async function loadOrchestrator() {
  const res = await untilAnswered(api.orchestrator);
  if (res.ok) S.orchestrator = res.data;
}

export const openProposals = () => (S.orchestrator?.proposals ?? []).filter((p) => p.status === 'open');
export const orchestrators = () => S.orchestrator?.orchestrators ?? [];
// One of its sub-sessions works: it is not relaunched until that turn ends.
export const hasWorkingChild = (r) => {
  const o = orchestrators().find((x) => !x.isDetected && x.pane === r.pane);
  const ids = new Set((o?.children ?? []).map((c) => c.sessionId).filter(Boolean));
  return allRows().some((c) => c.pane && c.status === 'working' && ids.has(c.sessionId));
};
export const isMaster = (r) => Boolean(r.pane) && orchestrators().some((o) => !o.isDetected && o.pane === r.pane);

// The one checkbox of every way a session starts or comes back.
export function orchestratorCheck({ checked = false, onChange = null } = {}) {
  const input = el('input', { type: 'checkbox', checked: checked || null, onchange: () => onChange?.(input.checked) });
  return { input, node: el('label', { class: 'orch-check' }, input, el('span', {}, 'Démarrer en tant qu’orchestrateur Claudar')) };
}

function proposalCard(p, rerender) {
  const key = `proposal:${p.id}`;
  const text = keptField(key, el('textarea', { class: 'proposal-text', rows: '3', 'aria-label': 'Texte proposé' }), p.text);
  const act = (action) => async () => {
    const res = await api.resolveProposal(p.id, action, action === 'send' ? text.value : undefined);
    if (!res.ok) return;
    dropTyped(key);
    if (res.data?.isWaiting) toast('Claude attend une réponse dans son onglet avant de commencer, souvent pour faire confiance au dossier. Le prompt partira ensuite.');
    await loadOrchestrator();
    rerender();
  };
  return el('div', { class: 'proposal' },
    el('div', { class: 'proposal-head' }, el('span', { class: 'proposal-target' }, `Nouvelle session · ${p.repo}`), el('span', { class: 'muted' }, relativeTime(p.at))),
    el('div', { class: 'proposal-why' }, p.why),
    text,
    el('div', { class: 'proposal-actions' },
      uiButton('Envoyer', { tone: 'primary', size: 'sm', onclick: act('send') }),
      uiButton('Ignorer', { size: 'sm', onclick: act('drop') })));
}

const CARD_REFUSALS = {
  stale_card: 'Le plan a changé depuis cette carte : une nouvelle va la remplacer.',
  not_open: 'Cette carte a déjà reçu sa réponse.',
  no_work: 'Ce flow est arrêté : sa carte ne sert plus.',
};
// A redraw while a click is being answered must not offer the same buttons again.
const resolvingCards = new Set();

function flowCard(p, rerender, { title, content, buttons }) {
  const lock = (isLocked) => {
    for (const button of document.querySelectorAll(`[data-card="${p.id}"] button`)) button.disabled = isLocked;
  };
  const act = (action) => async () => {
    if (resolvingCards.has(p.id)) return;
    resolvingCards.add(p.id);
    lock(true);
    try {
      const res = await api.resolveProposal(p.id, action).catch(() => ({ ok: false }));
      if (!res.ok) toast(CARD_REFUSALS[res.data?.code] ?? 'La réponse n’a pas été prise en compte.');
      await loadOrchestrator();
      rerender();
    } finally {
      resolvingCards.delete(p.id);
      lock(false);
    }
  };
  return uiCard([
    el('div', { class: 'proposal-head' }, el('span', { class: 'proposal-target' }, title), el('span', { class: 'muted' }, relativeTime(p.at))),
    ...content,
    el('div', { class: 'proposal-actions' }, ...buttons.map(({ label, action, tone }) =>
      uiButton(label, { tone, size: 'sm', disabled: resolvingCards.has(p.id), onclick: act(action) })))],
  { tag: 'div', class: 'proposal flow-card', 'data-card': p.id });
}

// Repo text goes in `code`: the English layer leaves it as written.
const gateList = (lines, extraClass = '') => el('ul', { class: `flow-gates ${extraClass}` }, ...lines.map((line) => el('li', {}, el('code', {}, line))));

const trustCard = (p, rerender) => flowCard(p, rerender, {
  title: `Approuver le flow de ${p.repo}`,
  content: [
    el('code', { class: 'flow-text' }, p.path),
    el('span', { class: 'muted' }, 'Étapes'),
    gateList(p.gates),
    ...(p.removed.length ? [el('span', { class: 'muted' }, 'Étapes retirées'), gateList(p.removed, 'is-removed')] : []),
  ],
  buttons: [{ label: 'Approuver', action: 'send', tone: 'primary' }, { label: 'Ignorer', action: 'drop' }],
});

export const gateButtons = (p) => [
  { label: p.isRetry ? 'Réessayer' : p.gate === 'merge' ? 'Merger' : 'Approuver', action: 'send', tone: 'primary' },
  { label: 'Sauter', action: 'skip' },
  { label: 'Arrêter', action: 'drop', tone: 'danger' },
];

const gateCard = (p, rerender) => flowCard(p, rerender, {
  title: `${p.gate} · ${p.repo}`,
  content: p.detail ? [el('code', { class: 'flow-text' }, p.detail)] : [],
  buttons: gateButtons(p),
});

const CARD_OF_KIND = { trust: trustCard, gate: gateCard };

// A sub-session with no transcript yet has no card: the line leads to its tab.
function unseenLine(child, rerender) {
  if (child.isHeld) return heldLine({ pane: child.pane, name: child.repo }, { rerender, onChanged: async () => { await loadOrchestrator(); rerender(); } });
  const dot = el('span', { class: 'sub-dot is-idle', 'aria-hidden': 'true' });
  return uiButton([dot, el('span', { class: 'sub-text' }, `${child.repo} · démarre…`)], { class: 'sub-line is-unseen', onclick: async () => {
    const res = await api.focusOrchestratorPane(child.pane);
    if (res.ok) return;
    if (res.status === 404) toast('Son onglet n’existe plus.');
    await loadOrchestrator();
    rerender();
  } });
}

// What follows an orchestrator's card: its sessions not yet seen, then its proposals.
export function orchestratorExtras(row, rows, rerender) {
  const list = orchestrators().filter((o) => row.pane && o.pane === row.pane);
  return list.flatMap((o) => [
    ...o.children.filter((c) => !c.sessionId && !rows.some((r) => r.pane === c.pane))
      .map((c) => unseenLine(c, rerender)),
    ...openProposals().filter((p) => p.orchestratorId === o.id).map((p) => (CARD_OF_KIND[p.kind] ?? proposalCard)(p, rerender)),
  ]);
}
