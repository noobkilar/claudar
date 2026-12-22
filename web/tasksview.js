import { S, el, api, selectedRow } from './api.js';
import { isTasksWatched } from './format.js';
import { splitItem, splitPane, paintSplit, splitOutNodes, openSplitHistory } from './runsplit.js';
import { syncAutoTab } from './dock.js';
import { recallUi, rememberUi } from './uistate.js';
import { openSubagent } from './conversation.js';
import { uiButton, uiEmpty } from './ui.js';

// What the selected session left running in the background (commands, Monitor watches, agents) and
// what ended in the last minutes: the list on the left, the picked one's output on the right.
const TK_KIND_LABEL = { command: 'commande', monitor: 'surveillance', agent: 'agent' };
const TK_STATE_LABEL = { running: 'en cours', completed: 'terminée', failed: 'échouée', stopped: 'arrêtée', killed: 'tuée', expired: 'expirée' };
const TK_STATE_CLASS = { running: 'is-running', failed: 'is-failed', killed: 'is-failed', completed: 'is-success' };
const TK_TICK_MS = 1_500;

let tkFor = null;
let tkPicked = null;
let tkNode = null;
let tkOut = { id: null, from: 0, text: '' };

const tkTasksOfSelected = () => selectedRow()?.tasks ?? [];

const tkGlyph = (task) => (task.kind === 'monitor' ? '◉' : task.kind === 'agent' ? '⑂' : '$');
const tkItemOf = (task) => ({ glyph: tkGlyph(task), title: task.description, tip: task.summary ?? task.description, stateLabel: TK_STATE_LABEL[task.state] ?? task.state, stateClass: TK_STATE_CLASS[task.state], at: task.startedAt, endedAt: task.endedAt, isRunning: task.state === 'running' });

function tkPaneOf(task, text) {
  const head = el('div', { class: 'sc-command', title: task.description }, `${TK_KIND_LABEL[task.kind] ?? task.kind} · ${TK_STATE_LABEL[task.state] ?? task.state}${task.summary ? ` · ${task.summary}` : ''}${task.lastEvent ? ` · dernier événement : ${task.lastEvent}` : ''}`);
  const body = task.kind === 'agent'
    ? uiEmpty(['Un agent n’écrit pas de sortie : ', uiButton('ouvre son fil', { onclick: () => openSubagent({ id: task.id, meta: { description: task.description, agentType: task.agentType } }, S.selected) }), '.'], { class: 'addon-empty-state' })
    : el('pre', { class: 'sc-out' }, ...(text ? splitOutNodes(text) : [uiEmpty('Aucune sortie pour l’instant.', { tag: 'span' })]));
  return splitPane({ key: task.id, sig: `${task.state}:${text.length}:${task.summary ?? ''}`, title: task.description, children: [head, body] });
}

async function tkPullOutput(task) {
  if (!task || task.kind === 'agent' || !S.selected) return;
  if (tkOut.id !== task.id) tkOut = { id: task.id, from: 0, text: '' };
  const res = await api.testsOutput(S.selected, task.id, tkOut.from);
  if (!res.ok || tkOut.id !== task.id || !res.data.text) return;
  tkOut.text = (tkOut.text + res.data.text).slice(-400_000);
  tkOut.from = res.data.size;
  tkPaint();
}

function tkPaint() {
  if (!tkNode) return;
  const tasks = tkTasksOfSelected();
  if (!tasks.some((t) => t.id === tkPicked)) tkPicked = tasks[0]?.id ?? null;
  const picked = tasks.find((t) => t.id === tkPicked) ?? null;
  paintSplit(tkNode, {
    items: tasks,
    itemNode: (t) => splitItem({ ...tkItemOf(t), isPicked: t.id === tkPicked, onclick: () => { tkPicked = t.id; tkPaint(); tkPullOutput(t); } }),
    isPicked: (t) => t.id === tkPicked,
    pane: picked ? tkPaneOf(picked, tkOut.id === picked.id ? tkOut.text : '') : el('div'),
    empty: 'Rien en arrière-plan depuis dix minutes : aucune commande, surveillance ou agent. L’historique s’ouvre avec l’horloge de l’onglet.',
    label: 'Tâches',
  });
  if (picked && tkOut.id !== picked.id) tkPullOutput(picked);
}

// Right-click on the tab: every background task of the session, full screen.
export const tasksMenuItems = () => [{ glyph: '⟲', label: 'Historique des tâches', onclick: openTasksHistory }];

function openTasksHistory() {
  const sessionId = S.selected;
  if (!sessionId || String(sessionId).includes(':')) return;
  openSplitHistory({
    glyph: '⧗', title: 'Tâches de la session', label: 'Tâches', empty: 'Cette session n’a rien lancé en arrière-plan.',
    load: async () => { const res = await api.tasksHistory(sessionId); return res.ok ? res.data.tasks : null; },
    itemOf: tkItemOf,
    paneOf: async (task) => {
      if (task.kind === 'agent') return tkPaneOf(task, '');
      const res = await api.testsOutput(sessionId, task.id, 0);
      return tkPaneOf(task, res.ok ? String(res.data.text ?? '').slice(-400_000) : '');
    },
  });
}

// With Auto on, the tab comes forward while the session waits on something in the background and
// closes after.
const TK_AUTO_KEY = 'tasks.autoOpen';
export function tasksAutoToggle() {
  return el('label', { class: 'head-switch', title: 'Ouvrir quand la session attend une tâche en arrière-plan, refermer à la fin' },
    el('input', { type: 'checkbox', role: 'switch', checked: recallUi(TK_AUTO_KEY, true) ? '' : null, onchange: (ev) => rememberUi(TK_AUTO_KEY, ev.target.checked), onclick: (ev) => ev.stopPropagation() }),
    el('span', { class: 'head-switch-track', 'aria-hidden': 'true' }), 'Auto');
}
function tkAutoTick() {
  if (!recallUi(TK_AUTO_KEY, true)) { syncAutoTab('tasks', false); return; }
  if (document.hidden || !S.layout) return;
  syncAutoTab('tasks', isTasksWatched(selectedRow()));
}
export const tasksAutoOnSelect = () => { tkAutoTick(); };

setInterval(() => {
  tkAutoTick();
  const tasks = tkTasksOfSelected();
  if (!tkNode?.isConnected || document.hidden) return;
  tkPaint();
  const picked = tasks.find((t) => t.id === tkPicked);
  if (picked?.state === 'running') tkPullOutput(picked);
}, TK_TICK_MS);

export function tasksAddon() {
  if (S.selected !== tkFor) { tkFor = S.selected; tkPicked = null; tkOut = { id: null, from: 0, text: '' }; }
  tkNode = el('div', { class: 'sc-body' });
  tkPaint();
  return el('section', { class: 'addon addon-tasks', 'data-addon': 'tasks' }, S.selected ? tkNode : uiEmpty('Choisis une session.', { class: 'addon-empty-state' }));
}
