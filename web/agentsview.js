import { S, el, api, skeleton, selectedRow, toast } from './api.js';
import { agentRunsNow, agentEndedAt, byAgentStart, durationText, formatTokens } from './format.js';
import { openSubagent } from './conversation.js';
import { setTabBadge } from './dock.js';
import { splitItem, splitPane, paintSplit, openSplitHistory } from './runsplit.js';
import { uiButton, uiChip, uiEmpty } from './ui.js';

// The Sub-agents console: the agents running or ended in the last ten minutes on the left, the picked
// one on the right. The tab's clock has every agent of the session, the same way, full screen.
const AG_POLL_MS = 2_000;
let agNode = null;
let agTimer = null;
let agFor = null;
let agList = null;
let agPicked = null;

const agItemOf = (a) => ({ glyph: '⑂', title: a.description, stateLabel: a.isRunning ? 'en cours' : 'terminé', stateClass: a.isRunning ? 'is-running' : 'is-success', at: a.startedAt, endedAt: agentEndedAt(a), isRunning: a.isRunning });

function agPaneOf(a, { onOpen } = {}) {
  const tools = Object.entries(a.tools ?? {}).sort((x, y) => y[1] - x[1]);
  const skills = [...new Set((a.skills ?? []).map((k) => k.name))];
  return splitPane({ key: a.id, sig: `${a.isRunning}:${a.weighted}:${a.answer?.length ?? 0}:${tools.length}`, title: a.description, children: [
    el('div', { class: 'agent-detail' },
      el('div', { class: 'agent-figures' },
        el('span', {}, [a.agentType, a.model].filter(Boolean).join(' · ')),
        el('span', {}, `${formatTokens(a.weighted)} tokens`)),
      uiButton('Ouvrir le fil', { size: 'sm', onclick: () => { onOpen?.(); openSubagent({ id: a.id, meta: { description: a.description, agentType: a.agentType } }); } }),
      tools.length ? el('div', { class: 'chips' }, ...tools.map(([name, n]) => uiChip(`${name} ×${n}`))) : '',
      skills.length ? el('div', { class: 'chips' }, ...skills.map((n) => uiChip(`✦ ${n}`, { class: 'skill' }))) : '',
      a.rules?.length ? el('div', { class: 'agent-rules muted', title: a.rules.join('\n') }, `${a.rules.length} rule${a.rules.length > 1 ? 's' : ''} chargée${a.rules.length > 1 ? 's' : ''}`) : '',
      a.answer ? el('p', { class: 'agent-answer' }, a.answer) : '')] });
}

function agPaint() {
  if (!agNode || !agList) return;
  const shown = agentRunsNow(agList);
  if (!shown.some((a) => a.id === agPicked)) agPicked = shown[0]?.id ?? null;
  const picked = shown.find((a) => a.id === agPicked);
  paintSplit(agNode, {
    items: shown,
    itemNode: (a) => splitItem({ ...agItemOf(a), isPicked: a.id === agPicked, onclick: () => { agPicked = a.id; agPaint(); } }),
    isPicked: (a) => a.id === agPicked,
    pane: picked ? agPaneOf(picked) : el('div'),
    empty: agList.length ? 'Aucun sous-agent depuis dix minutes. L’historique s’ouvre avec l’horloge de l’onglet.' : 'Cette session n’a lancé aucun sous-agent.',
    label: 'Sous-agents',
    isLog: false,
  });
}

async function agFetch(sessionId) {
  const res = await api.subagents(sessionId);
  return res.ok ? res.data.agents : null;
}

async function agLoad() {
  const sessionId = agFor;
  if (!sessionId) return;
  const list = await agFetch(sessionId);
  if (!list || sessionId !== agFor) return;
  agList = list;
  agPaint();
}

function agOpenHistory() {
  const sessionId = agFor ?? selectedRow()?.sessionId;
  if (!sessionId) return toast('Choisis une session.');
  const all = agList ?? [];
  openSplitHistory({
    glyph: '⑂', title: 'Sous-agents de la session', label: 'Sous-agents', empty: 'Cette session n’a lancé aucun sous-agent.', isLog: false,
    chips: all.length ? [`${all.length} sous-agent${all.length > 1 ? 's' : ''}`, `${formatTokens(all.reduce((sum, a) => sum + (a.weighted ?? 0), 0))} tokens`, `${durationText(all.reduce((sum, a) => sum + (a.durationMs ?? 0), 0)) || '0 s'} cumulés`] : [],
    load: async () => (await agFetch(sessionId))?.sort(byAgentStart) ?? null,
    itemOf: agItemOf,
    paneOf: (a) => agPaneOf(a, { onOpen: () => document.getElementById('reader-dialog').close() }),
  });
}

// From the session rows, so the tab says it even while folded.
export function countRunningAgents() {
  setTabBadge('subagents', (selectedRow()?.subagents ?? []).filter((a) => a.isRunning).length);
}

export const agentsMenuItems = () => [{ glyph: '⟲', label: 'Historique des sous-agents', onclick: agOpenHistory }];

export function subagentsAddon() {
  const sessionId = S.selected && !String(S.selected).includes(':') ? S.selected : null;
  if (sessionId !== agFor) { agFor = sessionId; agList = null; agPicked = null; agNode = null; }
  if (!sessionId) return el('section', { class: 'addon addon-subagents', 'data-addon': 'subagents' }, uiEmpty('Choisis une session.', { class: 'addon-empty-state' }));
  if (!agNode) agNode = el('div', { class: 'sc-body' }, skeleton({ count: 2, label: 'Chargement des sous-agents' }));
  if (agList) agPaint();
  agLoad();
  if (!agTimer) agTimer = setInterval(() => { if (agNode?.isConnected && !document.hidden) agLoad(); else if (!agNode?.isConnected) { clearInterval(agTimer); agTimer = null; } }, AG_POLL_MS);
  return el('section', { class: 'addon addon-subagents', 'data-addon': 'subagents' }, agNode);
}
