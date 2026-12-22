import { S, el, api, skeleton, selectedRow, toast } from './api.js';
import { splitItem, splitPane, paintSplit, splitOutNodes, openSplitHistory } from './runsplit.js';
import { e2eRecapOf } from './testparse.js';
import { recallUi, rememberUi } from './uistate.js';
import { syncAutoTab, hasAutoTab } from './dock.js';
import { uiEmpty, uiPager } from './ui.js';

// The Tests addon, for the selected session: the tests it is running and the ones it ran. A vitest
// run shows its recap; an e2e run its results, live while it runs.
const TESTS_POLL_MS = 2_500;
const TESTS_BUFFER_CHARS = 300_000;
let testsNode = null;
let testsTimer = null;
let testsFor = null;
const testsOutputs = new Map();

const testsPlain = (t) => String(t).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');

// What a run has done so far, from the lines vitest and playwright print as tests finish.
function liveCountsOf(text) {
  const t = testsPlain(text);
  return { passed: (t.match(/^\s*(✓|✔|√|ok\b)/gm) ?? []).length, failed: (t.match(/^\s*(✘|✖|×|✗|not ok\b)/gm) ?? []).length };
}

// Same shape as Scripts and Tâches: the runs on the left (running first, then the session's past runs,
// newest first), the picked one on the right with its recap and its output.
const TESTS_STATE_LABEL = { running: 'en cours', passed: 'réussi', failed: 'en échec', ended: 'terminé' };
const TESTS_STATE_CLASS = { running: 'is-running', passed: 'is-success', failed: 'is-failed' };
let testsPicked = null;
const isE2eRun = (run) => run.kind === 'playwright' || /playwright\s+test|\be2e\b|e2e:/.test(run.runner ?? '');
const tsTitleOf = (run) => run.description ?? run.runner ?? run.command ?? 'Tests';

// One line of what the run counted: vitest's recap, playwright's results, or the passed and failed lines.
function tsRecapOf(run) {
  const out = testsOutputs.get(run.task)?.text ?? '';
  const isRunning = run.state === 'running';
  if (run.isVitest || run.kind === 'vitest') {
    const r = run.recap;
    if (r) return { text: [r.files.passed + r.files.failed === 1 ? '1 fichier' : `${r.files.passed + r.files.failed} fichiers`, `${r.tests.passed} réussis`, r.tests.failed ? `${r.tests.failed} en échec` : null, r.tests.skipped ? `${r.tests.skipped} ignorés` : null, r.duration].filter(Boolean).join(' · '), failures: r.failures ?? [] };
  }
  if (isE2eRun(run)) {
    const r = isRunning ? e2eRecapOf(out) : run.e2e;
    if (r) {
      const done = r.passed + r.failed + r.skipped + r.flaky;
      return { text: [r.total ? `${done} sur ${r.total}` : null, `${r.passed} réussis`, r.failed ? `${r.failed} en échec` : null, r.flaky ? `${r.flaky} instables` : null, r.skipped ? `${r.skipped} ignorés` : null, r.duration].filter(Boolean).join(' · '), failures: (r.failures ?? []).map((f) => f.title), progress: isRunning && r.total ? { ...r, done } : null };
    }
  }
  const c = isRunning ? (out ? liveCountsOf(out) : null) : run.summary;
  return { text: c ? (c.failed ? `${c.failed} en échec · ${c.passed} réussis` : `${c.passed} réussis`) : '', failures: [] };
}

const RECENT_MS = 10 * 60_000;
const tsItemOf = (run) => ({ glyph: '✓', title: tsTitleOf(run), tip: run.runner ?? run.command ?? '', stateLabel: TESTS_STATE_LABEL[run.state] ?? run.state, stateClass: TESTS_STATE_CLASS[run.state], at: run.at, endedAt: run.endedAt, isRunning: run.state === 'running' });

function tsPaneOf(run, { isFull = false } = {}) {
  const recap = tsRecapOf(run);
  const p = recap.progress;
  const text = run.state === 'running' ? (testsOutputs.get(run.task)?.text ?? '') : (run.output ?? testsOutputs.get(run.task)?.text ?? '');
  const command = run.runner ?? run.command ?? '';
  return splitPane({ key: run.id, sig: `${run.state}:${text.length}:${recap.text}`, title: tsTitleOf(run), children: [
    isFull ? el('pre', { class: 'sc-command sc-command-full' }, command) : el('code', { class: 'sc-command', title: command }, command.split('\n')[0]),
    recap.text ? el('div', { class: 'sc-recap' }, recap.text) : '',
    p ? el('div', { class: 'tests-progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(p.total), 'aria-valuenow': String(p.done) },
      el('span', { class: 'tests-progress-ok', style: `width:${(100 * (p.passed + p.flaky + p.skipped)) / p.total}%` }),
      el('span', { class: 'tests-progress-ko', style: `width:${(100 * p.failed) / p.total}%` })) : '',
    recap.failures.length ? el('ul', { class: 'tests-failures ts-failures' }, ...uiPager(recap.failures, { key: `failures:${run.id}`, render: (f) => el('li', { title: f }, el('code', {}, f)) })) : '',
    el('pre', { class: 'sc-out' }, ...(text ? splitOutNodes(text) : [el('span', { class: 'muted' }, run.state === 'running' ? 'En attente de la sortie…' : 'Aucune sortie gardée pour ce run.')]))] });
}

const liveRunsOf = (t) => [...t.runs.filter((r) => r.state === 'running'), ...t.orphans.map((p) => ({ id: `pid${p.pid}`, state: 'running', task: p.task, kind: p.kind, runner: `${p.kind} ${p.args}`.trim(), at: new Date(Date.now() - p.elapsedS * 1000).toISOString() }))];
const doneRunsOf = (t) => t.runs.filter((r) => r.state !== 'running').sort((a, b) => Date.parse(b.at ?? 0) - Date.parse(a.at ?? 0));

// What the panel lists, and what the tab counts: the runs going on and the ones that ended in the last ten minutes.
export const testsShownOf = (t) => [...liveRunsOf(t), ...doneRunsOf(t).filter((r) => Date.now() - Date.parse(r.endedAt ?? r.at ?? 0) < RECENT_MS)];

function paintTests() {
  const t = S.tests;
  if (!testsNode || !t) return;
  const runs = testsShownOf(t);
  if (!runs.some((r) => r.id === testsPicked)) testsPicked = runs[0]?.id ?? null;
  const picked = runs.find((r) => r.id === testsPicked);
  paintSplit(testsNode, {
    items: runs,
    itemNode: (r) => splitItem({ ...tsItemOf(r), isPicked: r.id === testsPicked, onclick: () => { testsPicked = r.id; paintTests(); } }),
    isPicked: (r) => r.id === testsPicked,
    pane: picked ? tsPaneOf(picked) : el('div'),
    empty: 'Aucun test depuis dix minutes. L’historique s’ouvre avec l’horloge de l’onglet.',
    label: 'Runs de tests',
  });
}

// Right-click on the tab: every test run of the session, full screen.
export const testsMenuItems = () => [{ glyph: '⟲', label: 'Historique des tests', onclick: openTestsHistory }];

function openTestsHistory() {
  const sessionId = testsFor ?? selectedRow()?.sessionId;
  if (!sessionId) return toast('Choisis une session.');
  openSplitHistory({
    glyph: '✓', title: 'Tests de la session', label: 'Runs de tests', empty: 'Cette session n’a lancé aucun test.',
    load: async () => { const res = await api.tests(sessionId); return res.ok ? [...liveRunsOf(res.data), ...doneRunsOf(res.data)] : null; },
    itemOf: tsItemOf,
    paneOf: (run) => tsPaneOf(run, { isFull: true }),
  });
}

// Optional: the addon comes forward while the selected session runs tests, and closes once they end.
const TESTS_AUTO_KEY = 'tests.autoOpen';
const TESTS_AUTO_MS = 4_000;

// In the addon's header: a small switch, its meaning in the tooltip.
export function testsAutoToggle() {
  return el('label', { class: 'head-switch', title: 'Ouvrir quand un test tourne, refermer à la fin' },
    el('input', { type: 'checkbox', role: 'switch', checked: recallUi(TESTS_AUTO_KEY, true) ? '' : null, onchange: (ev) => rememberUi(TESTS_AUTO_KEY, ev.target.checked), onclick: (ev) => ev.stopPropagation() }),
    el('span', { class: 'head-switch-track', 'aria-hidden': 'true' }), 'Auto');
}

async function autoOpenTick() {
  const row = selectedRow();
  if (!recallUi(TESTS_AUTO_KEY, true)) { syncAutoTab('tests', false); return; }
  if (document.hidden) return;
  if (!row?.sessionId || (row.status !== 'working' && !(row.running ?? []).some((r) => r.kind === 'test') && !hasAutoTab('tests'))) return;
  const res = await api.tests(row.sessionId);
  if (!res.ok || S.selected !== row.sessionId) return;
  syncAutoTab('tests', res.data.runs.some((r) => r.state === 'running') || res.data.orphans.length > 0);
}
setInterval(autoOpenTick, TESTS_AUTO_MS);
export const testsAutoOnSelect = () => { autoOpenTick(); };

// Appends what each running run wrote since the last poll.
async function pullOutputs(t) {
  const tasks = [...t.runs, ...t.orphans].filter((r) => (r.state ?? 'running') === 'running' && r.task).map((r) => r.task);
  await Promise.all([...new Set(tasks)].map(async (task) => {
    const prev = testsOutputs.get(task) ?? { text: '', size: 0 };
    const res = await api.testsOutput(testsFor, task, prev.size);
    if (!res.ok) return;
    const text = (res.data.from < prev.size ? '' : prev.text) + res.data.text;
    testsOutputs.set(task, { text: text.slice(-TESTS_BUFFER_CHARS), size: res.data.size });
  }));
}

async function loadTests() {
  const sessionId = testsFor;
  if (!sessionId) return;
  const res = await api.tests(sessionId);
  if (!res.ok || sessionId !== testsFor) return;
  await pullOutputs(res.data);
  S.tests = res.data;
  paintTests();
}

export function testsAddon() {
  const sessionId = S.selected && !String(S.selected).includes(':') ? S.selected : null;
  if (sessionId !== testsFor) { testsFor = sessionId; S.tests = null; testsPicked = null; testsOutputs.clear(); testsNode = null; }
  if (!sessionId) return el('section', { class: 'addon addon-tests', 'data-addon': 'tests' }, uiEmpty('Choisis une session.', { class: 'addon-empty-state' }));
  if (!testsNode) testsNode = el('div', { class: 'sc-body' }, skeleton({ count: 3, label: 'Chargement des tests' }));
  if (S.tests) paintTests();
  else loadTests();
  if (!testsTimer) testsTimer = setInterval(() => { if (testsNode?.isConnected && !document.hidden) loadTests(); else if (!testsNode?.isConnected) { clearInterval(testsTimer); testsTimer = null; } }, TESTS_POLL_MS);
  return el('section', { class: 'addon addon-tests', 'data-addon': 'tests' }, testsNode);
}
