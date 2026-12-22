import { S, el, api, skeleton, selectedRow, toast } from './api.js';
import { scriptTitleOf, isScriptsWatched } from './format.js';
import { recallUi, rememberUi } from './uistate.js';
import { syncAutoTab, hasAutoTab } from './dock.js';
import { splitItem, splitPane, paintSplit, splitOutNodes, openSplitHistory } from './runsplit.js';
import { uiEmpty } from './ui.js';

// The Scripts console, in the bottom dock: the commands the selected session runs and the ones that
// ended in the last ten minutes, the list on the left and the picked one's output on the right.
// « Historique » (the tab's clock) has every script of the session, the same way, full screen.
const SC_POLL_MS = 1_500;
const SC_MIN_MS = 2_000;
const SC_SHOWN_CHARS = 60_000;
const SC_STATE_LABEL = { running: 'en cours', ended: 'terminé', failed: 'en échec' };
const SC_STATE_CLASS = { running: 'is-running', ended: 'is-success', failed: 'is-failed' };
let scNode = null;
let scTimer = null;
let scFor = null;
let scRuns = null;
let scRecent = [];
let scPicked = null;
const scOutputs = new Map();
const scEnded = new Map();

// What the panel lists, and what the tab counts: the commands going on and the ones that ended in the last ten minutes.
export const scriptsShownOf = (data) => [...scShown(data?.runs), ...(data?.recent ?? [])];
const scShown = (runs) => (runs ?? []).filter((r) => r.at && Date.now() - Date.parse(r.at) >= SC_MIN_MS);

const scItemOf = (r) => ({ glyph: '$', title: scriptTitleOf(r), tip: r.command, stateLabel: SC_STATE_LABEL[r.state] ?? r.state, stateClass: SC_STATE_CLASS[r.state], at: r.at, endedAt: r.endedAt, isRunning: r.state === 'running' });

function scPaneOf(r, text, { isFull = false } = {}) {
  return splitPane({ key: r.id, sig: `${r.state}:${text.length}`, title: scriptTitleOf(r), children: [
    isFull ? el('pre', { class: 'sc-command sc-command-full' }, r.command) : el('code', { class: 'sc-command', title: r.command }, r.command.split('\n')[0]),
    el('pre', { class: 'sc-out' }, ...(text ? splitOutNodes(text) : [el('span', { class: 'muted' }, r.state === 'running' ? 'En attente de la sortie…' : 'Aucune sortie.')]))] });
}

async function scPull(runs) {
  await Promise.all(runs.filter((r) => r.task).map(async (r) => {
    const prev = scOutputs.get(r.task) ?? { text: '', size: 0 };
    const res = await api.testsOutput(scFor, r.task, prev.size);
    if (!res.ok) return;
    const text = (res.data.from < prev.size ? '' : prev.text) + res.data.text;
    scOutputs.set(r.task, { text: text.slice(-SC_SHOWN_CHARS), size: res.data.size });
  }));
}

async function scReadEnded(r) {
  const sessionId = scFor;
  const res = await api.scriptOne(sessionId, r.id);
  if (sessionId !== scFor) return;
  scEnded.set(r.id, res.ok ? String(res.data.output ?? '').slice(-SC_SHOWN_CHARS) : '');
  scPaint();
}

function scPaint() {
  if (!scNode) return;
  const runs = [...scShown(scRuns), ...scRecent];
  if (!runs.some((r) => r.id === scPicked)) scPicked = runs[0]?.id ?? null;
  const picked = runs.find((r) => r.id === scPicked);
  if (picked && picked.state !== 'running' && !scEnded.has(picked.id)) { scEnded.set(picked.id, ''); scReadEnded(picked); }
  const text = !picked ? '' : picked.state === 'running' ? (scOutputs.get(picked.task)?.text ?? '') : scEnded.get(picked.id) ?? '';
  paintSplit(scNode, {
    items: runs,
    itemNode: (r) => splitItem({ ...scItemOf(r), isPicked: r.id === scPicked, onclick: () => { scPicked = r.id; scPaint(); } }),
    isPicked: (r) => r.id === scPicked,
    pane: picked ? scPaneOf(picked, text) : el('div'),
    empty: 'Aucun script depuis dix minutes. L’historique s’ouvre avec l’horloge de l’onglet.',
    label: 'Scripts',
  });
}

async function scLoad() {
  const sessionId = scFor;
  if (!sessionId) return;
  const res = await api.scripts(sessionId);
  if (!res.ok || sessionId !== scFor) return;
  scRuns = res.data.runs;
  scRecent = res.data.recent ?? [];
  await scPull(scShown(scRuns));
  scPaint();
}

// Right-click on the tab: every script of the session, full screen.
export const scriptsMenuItems = () => [{ glyph: '⟲', label: 'Historique des scripts', onclick: scOpenHistory }];

function scOpenHistory() {
  const sessionId = scFor ?? selectedRow()?.sessionId;
  if (!sessionId) return toast('Choisis une session.');
  openSplitHistory({
    glyph: '$', title: 'Scripts de la session', label: 'Scripts', empty: 'Cette session n’a lancé aucun script.',
    load: async () => { const res = await api.scriptsHistory(sessionId); return res.ok ? [...res.data.runs].sort((a, b) => Date.parse(b.at ?? 0) - Date.parse(a.at ?? 0)) : null; },
    itemOf: scItemOf,
    paneOf: async (r) => { const res = await api.scriptOne(sessionId, r.id); return scPaneOf(res.ok ? res.data : r, res.ok ? String(res.data.output ?? '') : '', { isFull: true }); },
  });
}

// With Auto on, the console comes forward in its dock while a script runs and closes after.
const SC_AUTO_KEY = 'scripts.autoOpen';
const SC_AUTO_MS = 3_000;

export function scriptsAutoToggle() {
  return el('label', { class: 'head-switch', title: 'Ouvrir quand un script tourne, refermer à la fin' },
    el('input', { type: 'checkbox', role: 'switch', checked: recallUi(SC_AUTO_KEY, true) ? '' : null, onchange: (ev) => rememberUi(SC_AUTO_KEY, ev.target.checked), onclick: (ev) => ev.stopPropagation() }),
    el('span', { class: 'head-switch-track', 'aria-hidden': 'true' }), 'Auto');
}

async function scAutoTick() {
  if (!recallUi(SC_AUTO_KEY, true)) { syncAutoTab('scripts', false); return; }
  if (document.hidden || !S.layout) return;
  const row = selectedRow();
  if (!row?.sessionId || (!isScriptsWatched(row) && !hasAutoTab('scripts'))) return;
  const res = await api.scripts(row.sessionId);
  if (!res.ok || S.selected !== row.sessionId) return;
  const isRunning = scShown(res.data.runs).length > 0;
  syncAutoTab('scripts', isRunning);
}
setInterval(scAutoTick, SC_AUTO_MS);
// An auto-opened console belongs to the session that runs the script.
export const scriptsAutoOnSelect = () => { scAutoTick(); };

export function scriptsAddon() {
  const sessionId = S.selected && !String(S.selected).includes(':') ? S.selected : null;
  if (sessionId !== scFor) { scFor = sessionId; scRuns = null; scRecent = []; scPicked = null; scOutputs.clear(); scEnded.clear(); scNode = null; }
  if (!sessionId) return el('section', { class: 'addon addon-scripts', 'data-addon': 'scripts' }, uiEmpty('Choisis une session.', { class: 'addon-empty-state' }));
  if (!scNode) scNode = el('div', { class: 'sc-body' }, skeleton({ count: 2, label: 'Chargement des scripts' }));
  if (scRuns) scPaint();
  else scLoad();
  if (!scTimer) scTimer = setInterval(() => { if (scNode?.isConnected && !document.hidden) scLoad(); else if (!scNode?.isConnected) { clearInterval(scTimer); scTimer = null; } }, SC_POLL_MS);
  return el('section', { class: 'addon addon-scripts', 'data-addon': 'scripts' }, scNode);
}
