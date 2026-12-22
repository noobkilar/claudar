import { S, el, api, allRows, selectedRow, toast } from './api.js';
import { loadOrchestrator } from './orchestrator.js';
import { familyOfSelected, familyShownOf, formatTokens, relativeTime } from './format.js';
import { uiButton, uiChip, uiConfirm, uiEmpty, uiPager } from './ui.js';
import { splitPane, openSplitHistory } from './runsplit.js';

const STALE_MS = 30_000;
let famReadAt = 0;

// The session is a plain one: it can be reopened as an orchestrator, once at rest.
async function relaunchAsOrchestrator(row) {
  if (!(await uiConfirm({ title: 'Fermer cette session et la rouvrir en tant qu’orchestrateur ?', confirm: 'Fermer et rouvrir' }))) return;
  const res = await api.resume(row.sessionId, true, true);
  if (!res.ok) return toast(res.data?.code === 'busy' ? 'La session travaille : attends qu’elle soit au repos.' : res.data?.message || 'Impossible de relancer cette session.');
  S.followStarted?.(res);
  loadOrchestrator().then(() => S.reloadOrchestrators?.());
  toast('Session rouverte en tant qu’orchestrateur.');
}

function notOrchestrator() {
  const row = selectedRow();
  const isResting = ['idle', 'done'].includes(row?.status);
  return uiEmpty([
    'Cette session n’est pas un orchestrateur.',
    row?.pane ? el('p', {}, uiButton('Relancer en tant qu’orchestrateur', { tone: 'primary', size: 'sm', disabled: !isResting || null, title: isResting ? 'Ferme la session puis la rouvre avec le prompt et les outils d’un orchestrateur' : 'Disponible quand la session est au repos', onclick: () => relaunchAsOrchestrator(row) })) : '',
  ], { class: 'addon-empty-state' });
}

// What the tab counts: the sub-sessions still open and the ones closed in the last ten minutes.
export const familyShownCount = (family, rows) => familyShownOf(family, rows).length;

// Every session the orchestrator of the selected one has run, the closed ones included.
export function orchestrationAddon() {
  const family = familyOfSelected(S.orchestrator?.orchestrators ?? [], allRows(), S.selected);
  const node = (...children) => el('section', { class: 'addon addon-orchestration', 'data-addon': 'orchestration' }, ...children);
  if (!family) return node(notOrchestrator());
  // A closed session's share moves with the window, and nothing pushes it.
  if (Date.now() - famReadAt > STALE_MS) { famReadAt = Date.now(); S.reloadOrchestrators?.(); }
  const rows = new Map(allRows().filter((r) => r.pane && r.sessionId).map((r) => [r.sessionId, r]));
  const history = familyShownOf(family, allRows()).reverse();
  if (!history.length) return node(uiEmpty((family.history ?? []).length ? 'Aucune sous-session depuis dix minutes. L’historique s’ouvre avec l’horloge de l’onglet.' : 'Aucune sous-session pour le moment.', { class: 'addon-empty-state' }));
  const share = (label, p) => (p == null ? '' : el('span', { class: 'muted' }, `${label} ${p > 0 && p < 1 ? '<1' : Math.round(p)} %`));
  return node(el('ul', { class: 'fam-list' }, ...uiPager(history, { key: `family:${family.id}`, render: (entry) => {
    const live = rows.get(entry.sessionId);
    const spent = live ?? entry;
    const status = !live ? 'fermée' : live.status === 'blocked' ? 't’attend' : live.status === 'working' ? 'en cours' : 'au repos';
    const body = [
      el('span', { class: 'fam-title' }, live?.label || live?.title || entry.title || entry.sessionId.slice(0, 8)),
      uiChip(status, { tone: live?.status === 'blocked' ? 'warn' : live?.status === 'working' ? 'accent' : 'neutral' }),
      el('span', { class: 'fam-meta' },
        el('span', { class: 'muted' }, entry.repo ?? ''),
        share('5 h', spent.fiveHourShare), share('7 j', spent.sevenDayShare),
        spent.fiveHourShare == null && spent.weighted ? el('span', { class: 'muted' }, `${formatTokens(spent.weighted)} tokens`) : '',
        el('time', { class: 'muted', datetime: entry.closedAt ?? entry.startedAt }, relativeTime(entry.closedAt ?? entry.startedAt))),
    ];
    const shown = S.previous?.sessionId ?? S.selected;
    const open = () => (live ? S.selectSession?.(entry.sessionId) : S.openPast?.({ sessionId: entry.sessionId, title: entry.title ?? '' }));
    return el('li', {}, uiButton(body, { class: `fam-item${live ? '' : ' is-closed'}`, 'aria-current': entry.sessionId === shown ? 'true' : null, title: live ? null : 'Relire cette session', onclick: open }));
  } })));
}

const statusOf = (live) => (!live ? 'fermée' : live.status === 'blocked' ? 't’attend' : live.status === 'working' ? 'en cours' : 'au repos');
const nameOf = (entry, live) => live?.label || live?.title || entry.title || entry.sessionId.slice(0, 8);

function openFamilyHistory() {
  const family = familyOfSelected(S.orchestrator?.orchestrators ?? [], allRows(), S.selected);
  if (!family) return toast('Cette session n’est pas un orchestrateur.');
  const live = new Map(allRows().filter((r) => r.pane && r.sessionId).map((r) => [r.sessionId, r]));
  const entries = [...(family.history ?? [])].reverse().map((entry) => ({ ...entry, id: entry.sessionId }));
  openSplitHistory({
    glyph: '⑃', title: 'Sous-sessions de l’orchestrateur', label: 'Sous-sessions', empty: 'Cet orchestrateur n’a lancé aucune sous-session.', isLog: false,
    chips: entries.length ? [`${entries.length} sous-session${entries.length > 1 ? 's' : ''}`] : [],
    load: async () => entries,
    itemOf: (entry) => ({ glyph: '⑃', title: nameOf(entry, live.get(entry.id)), stateLabel: statusOf(live.get(entry.id)), stateClass: live.get(entry.id) ? 'is-running' : 'is-success', at: entry.startedAt, endedAt: entry.closedAt, isRunning: false }),
    paneOf: (entry) => {
      const row = live.get(entry.id);
      const spent = row ?? entry;
      const facts = [entry.repo, spent.fiveHourShare != null ? `5 h ${Math.round(spent.fiveHourShare)} %` : null, spent.sevenDayShare != null ? `7 j ${Math.round(spent.sevenDayShare)} %` : null, spent.weighted ? `${formatTokens(spent.weighted)} tokens` : null].filter(Boolean);
      const open = () => { document.getElementById('reader-dialog')?.close(); if (row) S.selectSession?.(entry.id); else S.openPast?.({ sessionId: entry.id, title: entry.title ?? '' }); };
      return splitPane({ key: entry.id, sig: `${statusOf(row)}:${facts.join()}`, title: nameOf(entry, row), children: [
        el('p', { class: 'muted' }, facts.join(' · ') || 'Aucun chiffre pour cette session.'),
        el('p', {}, uiButton(row ? 'Ouvrir la session' : 'Relire cette session', { tone: 'primary', size: 'sm', onclick: open })),
      ] });
    },
  });
}

export const orchestrationMenuItems = () => [{ glyph: '⟲', label: 'Historique des sous-sessions', onclick: openFamilyHistory }];
