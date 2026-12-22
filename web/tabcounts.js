import { S, api, allRows, selectedRow } from './api.js';
import { setTabCount } from './dock.js';
import { familyOfSelected } from './format.js';
import { testsShownOf } from './testsview.js';
import { scriptsShownOf } from './scriptsview.js';
import { familyShownCount } from './orchestrationview.js';

// The five bottom tabs count the same thing: what their panel lists, the items going on and the ones
// that ended in the last ten minutes. Tasks, sub-agents and sub-sessions come from the session rows;
// tests and scripts are read from the session's transcript, so they are fetched, for the selected one.
const ROW_TICK_MS = 1_500;
const FETCH_TICK_MS = 5_000;
let fetchedAt = 0;
let fetchedFor = null;

function countFromRows() {
  const row = selectedRow();
  setTabCount('tasks', row?.tasks?.length ?? 0);
  setTabCount('subagents', row?.subagents?.length ?? 0);
  setTabCount('orchestration', familyShownCount(familyOfSelected(S.orchestrator?.orchestrators ?? [], allRows(), S.selected), allRows()));
}

async function countFromTranscript() {
  const sessionId = selectedRow()?.sessionId ?? null;
  if (sessionId !== fetchedFor) { fetchedFor = sessionId; fetchedAt = 0; setTabCount('tests', 0); setTabCount('scripts', 0); }
  if (!sessionId || document.hidden || Date.now() - fetchedAt < FETCH_TICK_MS) return;
  fetchedAt = Date.now();
  const [tests, scripts] = await Promise.all([api.tests(sessionId), api.scripts(sessionId)]);
  if (fetchedFor !== sessionId) return;
  if (tests.ok) setTabCount('tests', testsShownOf(tests.data).length);
  if (scripts.ok) setTabCount('scripts', scriptsShownOf(scripts.data).length);
}

export function startTabCounts() {
  const tick = () => { countFromRows(); countFromTranscript(); };
  setInterval(tick, ROW_TICK_MS);
  tick();
}
