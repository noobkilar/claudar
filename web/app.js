import { loadControls, controlsOf, modelEffortChips, onControls, popover, closePop } from './controls.js';
import { createForges, signOf, FORGE_WORDS } from './forge.js';
import { onExplained, explainCall } from './explain.js';
import { watchPerformance, isAppWindow } from './perf.js';
import { recallUi, rememberUi } from './uistate.js';
import { scriptsAutoOnSelect } from './scriptsview.js';
import { loadWithRetry } from './sessionload.js';
import { tasksAutoOnSelect } from './tasksview.js';
import { testsAutoOnSelect } from './testsview.js';
import { applySessionTabs, carrySessionTabs, resetAutoTabs, setTabBadge, syncAutoTab, reopenAutoTab, hasAutoTab } from './dock.js';
import { successorOf, pendingAfterClear, goneAncestorsOf } from './cleared.js';
import { secretsChanged, loadSecrets } from './secretsview.js';
import { startBoardsButton, boardsChanged } from './boardsmenu.js';
import { bringIn, OUTSIDE_HINT } from './bringin.js';
import { followRelaunched } from './relaunch.js';
import { setupJumpToPresent, openSubagent } from './conversation.js';
import { loadOrchestrator } from './orchestrator.js';
import { applyTheme } from './theme.js';
import { S, el, api, call, isAddonOn, connect, allRows, selectedRow, toast, skeleton } from './api.js';
import { openTerminal } from './terminal.js';
import { untilAnswered } from './untilanswered.js';
import { renderMenu, moveSelection, STATUS_LABEL, openRecent, statusIcon, shownStatus, waitingText, rowGauges, openTicketPicker, resumeIdRow } from './menu.js';
import { openBacklog, startBacklogButton, backlogChanged, loadBacklog } from './backlogview.js';
import { renderConversation, appendEntries, highlightReading, renderWorking, renderPending, hasNoSession } from './conversation.js';
import { renderBlocked } from './blocked.js';
import { renderComposer, focusComposer, pasteIntoComposer, pasteImages, setSuggestion } from './composer.js';
import { imageFilesOf } from './images.js';
import { openSettings } from './settings.js';
import { renderAddons, renderLiveAddons, renderStatsOnly, ADDONS, addInstalledAddons } from './addons.js';
import { loadInstalledAddons, addonEventBus, needsReload } from './installed.js';
import { setupAddonLinks } from './addonlinks.js';
import { readerShell } from './conversation.js';
import { setupDocks, refreshPicker, leaveFull } from './dock.js';
import { setupPhone, showPhoneView } from './phone.js';
import { countRunningAgents } from './agentsview.js';
import { openStart, startFromUrl, resumeStartFlow } from './start.js';
import { installTooltips } from './tooltips.js';
import { maybeStartTour } from './tour.js';
import { maybeWelcome } from './welcome.js';
import { startTabCounts } from './tabcounts.js';
import { startUpdates, setSessionNotice, setClaudeVersion, refreshUpdates, setFooterAddons, renderFooter } from './updates.js';
import { isNoticeCovered } from './sessionline.js';
import { startSelfUpdate } from './selfupdate.js';
import { installTranslation, addDictionary, LANGUAGES, currentLanguage, uiLocale } from './i18n.js';
import { EN } from './i18n-en.js';
import { setProfile, webProfile, formatTokens, markdown, relativeTime, durationText, isInterruptible, typesIntoComposer, isTypingField, normalizeLayout, revealBeside, ansiNodes, rangeFillOf, lastUsedText, relaunchNoticeOf, slackMrkdwn, slackAppLink, crumbsOf } from './format.js';
import { jsonTree } from './jsontree.js';
import { uiButton, uiIconButton, uiCloseButton, uiSegmented, uiTab, uiChip, uiCard, uiWindowHead, uiEmpty, uiPager, uiSwitch } from './ui.js';

const LIMITS_TEXT = (l) => (l ? `${Math.round(l.percent)} %` : '—');
let loadToken = 0;

// Every level above the shown thread is a way back to it.
function crumbsNode(crumbs) {
  const parts = crumbs.slice(0, -1).flatMap((c, i) => [
    uiButton([i === 0 ? el('span', { class: 'crumb-back', 'aria-hidden': 'true' }, '‹') : '', el('span', { class: 'crumb-label' }, c.label)], { class: 'crumb', title: c.label, onclick: () => goToCrumb(c) }),
    el('span', { class: 'crumb-sep', 'aria-hidden': 'true' }, '›'),
  ]);
  return el('nav', { class: 'crumbs', 'aria-label': 'Fil d’Ariane' }, ...parts, el('h2', { class: 'crumb-here', title: crumbs.at(-1).label }, crumbs.at(-1).label));
}

async function goToCrumb({ kind, id, label }) {
  if (kind === 'agent') return S.focusSubagent({ id, meta: { description: label } }, S.subagent.sessionId);
  leaveSubagent({ isQuiet: kind === 'orchestrator' });
  if (kind !== 'orchestrator') return;
  S.previous = null;
  if (S.selected !== id) return select(id);
  renderConversation();
  renderHead();
  renderComposer();
  renderAddons();
}

function renderHead() {
  const head = document.getElementById('conv-head');
  const row = selectedRow();
  if (!row) return head.replaceChildren();
  head.title = row.cwd ? `Dossier de la session : ${row.cwd.replace(/^\/home\/[^/]+/, '~')}` : '';
  const past = S.previous?.closedTitle !== undefined ? S.previous : null;
  const crumbs = crumbsOf({ orchestrators: S.orchestrator?.orchestrators ?? [], rows: allRows(), selected: S.selected, past, subagent: S.subagent });
  if (S.subagent) {
    const d = S.subagent.digest ?? {};
    return head.replaceChildren(
      crumbsNode(crumbs),
      el('span', { class: `head-status is-${S.subagent.isRunning ? 'working' : 'done'}`, role: 'status' }, statusIcon(S.subagent.isRunning ? 'working' : 'done'), S.subagent.isRunning ? 'en cours' : 'terminé'),
      ...[d.agentType, d.model, d.durationMs != null ? durationText(d.durationMs) : null, S.session?.usage ? `${formatTokens(S.session.usage.weighted ?? 0)} tokens` : null].filter(Boolean).map((t) => uiChip(t)));
  }
  if (past) return head.replaceChildren(crumbsNode(crumbs), uiChip('fermée'));
  head.replaceChildren(
    crumbs.length > 1 ? crumbsNode(crumbs) : el('h2', {}, row.title),
    row.lastActivityAt ? el('time', { class: 'head-last-used', datetime: row.lastActivityAt }, lastUsedText(row.lastActivityAt)) : '',
    // The same icon and colour as the session's row in the menu, spinning while it works.
    el('span', { class: `head-status is-${shownStatus(row)}`, role: 'status', title: waitingText(row) }, statusIcon(shownStatus(row), waitingText(row)), STATUS_LABEL[shownStatus(row)] ?? row.status),
    // This session in the current 5 h block: its tokens, and its part of the plan limit.
    row.fiveHourShare != null || row.sevenDayShare != null ? rowGauges(row, { className: 'head-gauges' }) : '',
    row.subject && (row.subject.kind !== 'title' || row.sameSubjectCount > 1) ? uiChip(row.sameSubjectCount > 1 ? `${row.subject.label} ×${row.sameSubjectCount}` : row.subject.label, { title: row.subject.key }) : '',
    row.isOutside ? uiButton('Hors Claudar', { size: 'sm', tone: 'ghost', class: 'head-outside', title: OUTSIDE_HINT, onclick: () => bringIn(row) }) : '',
    row.pane ? el('button', { type: 'button', class: `remote-toggle${row.isRemoteReachable ? ' on' : ''}`, role: 'switch', 'aria-checked': String(row.isRemoteReachable), disabled: !['idle', 'done'].includes(row.status) || null, title: !['idle', 'done'].includes(row.status) ? `Remote Control ${row.isRemoteReachable ? 'actif' : 'coupé'} : se change quand la session est au repos` : row.isRemoteReachable ? 'Remote Control actif : clic pour le couper' : 'Remote Control coupé : clic pour suivre cette session sur ton téléphone', onclick: async (e) => { e.currentTarget.disabled = true; const res = await api.remote(row.pane, !row.isRemoteReachable); if (!res.ok) { toast(row.isRemoteReachable ? 'Impossible de couper Remote Control : regarde le terminal.' : "Impossible d'allumer Remote Control."); e.currentTarget.disabled = false; } } }, el('i'), 'Remote') : '',
    statusBar,
  );
}

// The user's own status line (ccusage, model, cost, cache), as the terminal shows it.
const statusBar = el('div', { class: 'statusbar', title: 'Ta status line, rendue sur la dernière entrée que Claude Code lui a donnée' });
// What the mods print under the prompt box in the terminal (a layer-build mod's setup and relaunch notices).
async function refreshModStatus() {
  const box = document.getElementById('mod-status');
  const row = selectedRow();
  if (!box) return;
  if (!row?.pane) { box.hidden = true; setSessionNotice(row ?? null, relaunchNoticeOf([])); setClaudeVersion(null); return; }
  const [res, version] = await Promise.all([api.modStatus(row.pane), api.claudeVersion(row.pane)]);
  if (row.sessionId !== S.selected) return;
  const lines = res.ok ? res.data.lines : [];
  const notice = relaunchNoticeOf(lines);
  setSessionNotice(row, notice);
  setClaudeVersion(version.ok ? version.data : null);
  // The layer line above already says these two, with its buttons.
  const pieces = lines.flatMap((l) => l.text.split(' · ').map((text) => ({ mod: l.mod, text })))
    .filter((l) => !isNoticeCovered(installedPage, isAddonOn, l.text) && !/Setup en retard/.test(l.text) && !(notice.isStale && /\/relaunch/.test(l.text)));
  box.hidden = !pieces.length;
  box.replaceChildren(...pieces.map((l) => el('div', {}, el('span', { 'aria-hidden': 'true' }, '⚠'), el('b', {}, `${l.mod} :`), el('span', {}, ...l.text.split(/(\/relaunch|bash \S+)/).map((part, i) => (i % 2 ? el('code', {}, part) : part))))));
}

// Claude Code's proposed next prompt for the selected session, only once it is at rest.
async function refreshSuggestion() {
  const row = selectedRow();
  if (!row?.pane || !['idle', 'done'].includes(row.status)) return setSuggestion(null);
  const res = await api.suggestion(row.pane);
  if (row.sessionId !== S.selected) return;
  setSuggestion(res.ok ? res.data.text : null);
}

const stripAnsi = (t) => t.replace(/\u001b\[[0-9;]*m/g, '');
onControls((sid) => { addonBus.emitAll('controls', { sessionId: sid }); if (sid === S.selected) paintStatusBar(); });
addEventListener('claudar:statusbar', () => refreshStatusBar());
let lastStatusLine = null;
let isPageBarCustom = false;
function paintStatusBar() {
  let line = lastStatusLine;
  const chips = modelEffortChips();
  // Model and effort become buttons: the line's own first segment, when it is that, gives way.
  const model = controlsOf(S.selected)?.model?.name;
  if (line && chips.length && model && stripAnsi(line.split('│')[0]).trim().startsWith(model)) line = line.slice(line.indexOf('│') + 1);
  // The plan limits are in the header and the spend under the sessions: not a third time here.
  if (line && !isPageBarCustom) line = line.split('│').filter((part) => !/^(5h|7d) \d|^\$\d/.test(stripAnsi(part).trim())).join('│').replace(/^(?:\u001b\[[0-9;]*m|\s)*│/, '');
  statusBar.hidden = !line && !chips.length;
  statusBar.replaceChildren(...chips, ...(line ? ansiNodes(line, el) : []));
}

async function refreshStatusBar() {
  const sid = S.selected;
  if (!sid) return statusBar.replaceChildren();
  const res = await api.statusLine(sid);
  if (sid !== S.selected) return;
  // The cache's state is shown beside « Garder au chaud » in the composer, not twice.
  isPageBarCustom = res.ok && res.data.isPageCustom === true;
  lastStatusLine = res.ok && res.data.line ? res.data.line.replace(/(?:\u001b\[[0-9;]*m|\s)*│(?:\u001b\[[0-9;]*m|\s)*cache [^│]*/, ' ') : null;
  paintStatusBar();
  loadControls(sid);
}

// The account's plan limits at a glance, with when each resets; today's spend is under the sessions.
function renderLimits() {
  const l = S.limits?.limits;
  const at = (sec, withDay) => new Date(sec * 1000).toLocaleString(uiLocale(), withDay ? { weekday: 'short', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' });
  const limit = (name, w, withDay, tip) => el('span', { class: `acc${(w?.percent ?? 0) >= 80 ? ' warn' : ''}`, title: tip }, name, el('b', {}, LIMITS_TEXT(w)), w?.resetsAt ? el('span', { class: 'reset' }, `reprise ${at(w.resetsAt, withDay)}`) : '');
  document.getElementById('limits').replaceChildren(
    limit('5 h', l?.fiveHour, false, 'Limite de 5 heures de ton forfait, et quand elle repart à zéro'),
    limit('7 j', l?.sevenDay, true, 'Limite hebdomadaire de ton forfait, et quand elle repart à zéro'),
  );
}

// The addons open a session through S, since they load before this module.
S.select = (sessionId) => select(sessionId);

// A subagent shown as the main view: its thread in the conversation, its own addons in the docks,
// the session kept aside and given back by the breadcrumb.
let subagentTimer = null;
async function loadSubagentView() {
  const sub = S.subagent;
  if (!sub) return;
  const res = await api.subagent(sub.sessionId, sub.agentId);
  if (S.subagent !== sub) return;
  if (!res.ok) { toast('Ce sous-agent est introuvable.'); return leaveSubagent(); }
  const v = res.data;
  const box = document.getElementById('conversation');
  const isAtBottom = !S.session || box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  sub.digest = v.digest ?? {};
  sub.isRunning = Boolean(sub.digest.isRunning);
  sub.title = sub.digest.description || sub.title;
  sub.parents = v.parents ?? [];
  S.session = { ...v, sessionId: `${sub.sessionId}:${sub.agentId}` };
  renderHead();
  renderConversation();
  if (!isAtBottom) box.scrollTop = box.scrollHeight;
  renderAddons();
  clearTimeout(subagentTimer);
  addonBus.emitAll('view', { viewId: S.session.sessionId });
  if (sub.isRunning) subagentTimer = setTimeout(loadSubagentView, 5000);
}
S.focusSubagent = async (agent, sessionId = S.subagent?.sessionId ?? S.previous?.sessionId ?? S.selected) => {
  // An agent of a closed session is read without selecting that session, which herdr no longer has.
  const closed = [S.subagent?.past, S.previous].find((p) => p?.closedTitle !== undefined && p.sessionId === sessionId) ?? null;
  if (!closed && sessionId !== S.selected) await select(sessionId, { focus: false });
  showPhoneView('chat');
  if (S.subagent?.agentId === agent.id) return;
  if (!S.subagent) S.parentSession = S.session;
  S.previous = null;
  S.subagent = { sessionId, agentId: agent.id, title: agent.meta?.description || agent.meta?.agentType || agent.id, digest: {}, isRunning: false, parents: [], past: closed };
  rememberUi('subagent', closed ? null : { sessionId, agent: { id: agent.id, meta: agent.meta ?? null } });
  S.session = null;
  renderHead();
  renderConversation();
  renderComposer();
  await loadSubagentView();
};
function leaveSubagent({ isQuiet = false } = {}) {
  if (!S.subagent) return;
  clearTimeout(subagentTimer);
  if (!isQuiet) S.previous = S.subagent.past;
  S.subagent = null;
  S.session = S.parentSession ?? null;
  S.parentSession = null;
  rememberUi('subagent', null);
  if (isQuiet) return;
  renderHead();
  renderConversation();
  renderComposer();
  renderAddons();
}
S.leaveSubagent = () => leaveSubagent();
// A session started from Claudar is selected as soon as herdr reports it, for two minutes at most.
S.openStart = openStart;
S.followStarted = (res) => { if (res?.ok && res.data?.pane) S.startedPane = { pane: res.data.pane, until: Date.now() + 120_000 }; };
S.selectSession = (sessionId) => { showPhoneView('chat'); return select(sessionId); };
S.redrawView = () => { renderHead(); renderAddons(); };
let drawnOrchestrators = '';
S.reloadOrchestrators = () => {
  loadOrchestrator().then(() => {
    renderMenu(select);
    // The orchestration panel asks every half minute: the docks are redrawn only for news.
    const loaded = JSON.stringify(S.orchestrator);
    if (loaded === drawnOrchestrators) return;
    drawnOrchestrators = loaded;
    renderAddons();
  });
};
// Goes with the performance measures, so the server's journal says why a session was slow to show.
function reportLoadFailure({ reason, durationMs, attempt }) {
  api.perf({ loadFailures: [{ reason, durationMs, attempt }] }).catch(() => {});
  if (attempt === 2) toast('La conversation tarde à se charger, nouvel essai en cours.');
}

async function select(sessionId, { focus = true } = {}) {
  leaveSubagent({ isQuiet: true });
  // Picking a session leaves the closed one being read.
  if (S.previous?.closedTitle !== undefined) { S.previous = null; renderConversation(); }
  if (S.selected !== sessionId) {
    resetAutoTabs();
    applySessionTabs(S.selected, sessionId);
    S.selected = sessionId;
    countRunningAgents();
    addonBus.emitAll('session', addonServices.session());
    S.session = null;
    S.previous = null;
    renderConversation();
    scriptsAutoOnSelect();
    testsAutoOnSelect();
    tasksAutoOnSelect();
  }
  renderMenu(select);
  renderHead();
  const token = ++loadToken;
  const isWanted = () => token === loadToken;
  // Asked before the side requests, so none of them holds a connection it is waiting for.
  const loading = loadWithRetry((signal) => api.session(sessionId, signal), { isWanted, onFail: reportLoadFailure });
  refreshStatusBar();
  refreshModStatus();
  setSuggestion(null);
  refreshSuggestion();
  renderComposer();
  api.select(sessionId, focus);
  const session = await loading;
  if (!isWanted()) return;
  S.session = session;
  const arrived = (S.arriving ?? []).filter((a) => a.sessionId === sessionId);
  S.arriving = [];
  if (S.session) {
    const known = new Set(S.session.entries.map((e) => `${e.uuid ?? ''}|${e.at}|${e.kind}|${e.id ?? ''}`));
    for (const a of arrived) {
      S.session.entries.push(...a.entries.filter((e) => !known.has(`${e.uuid ?? ''}|${e.at}|${e.kind}|${e.id ?? ''}`)));
      if (a.meta) Object.assign(S.session, a.meta);
    }
  }
  renderConversation();
  const row = selectedRow();
  if (row?.status === 'blocked' && !S.blocked[row.pane]) {
    const b = await api.blocked(row.pane);
    S.blocked[row.pane] = b.data?.menu ?? null;
  }
  renderBlocked();
  renderAddons();
}

function notifyBlocked(row) {
  if (!document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
  const n = new Notification('Session bloquée', { body: row.title, tag: `blocked-${row.sessionId}` });
  n.onclick = () => {
    window.focus();
    select(row.sessionId);
  };
}

// What this window keeps under a cleared session's id; the server moves the rest.
function carryCleared(fromId, toId) {
  carrySessionTabs(fromId, toId);
  if (!S.pending[fromId]) return;
  S.pending[toId] = pendingAfterClear([...S.pending[fromId], ...(S.pending[toId] ?? [])]);
  delete S.pending[fromId];
}

function onRows(rows) {
  const before = new Map(allRows().map((r) => [r.sessionId, r.status]));
  const wasEmpty = hasNoSession();
  S.rows = rows;
  S.isRowsRead = true;
  if (!S.session && !S.subagent && !S.previous && wasEmpty !== hasNoSession()) renderConversation();
  for (const r of allRows()) if (r.status === 'blocked' && before.get(r.sessionId) && before.get(r.sessionId) !== 'blocked') notifyBlocked(r);
  const isGone = S.selected && !allRows().some((r) => r.sessionId === S.selected);
  // Closed from the menu: move to its neighbour. Gone on its own: keep its conversation on screen.
  const started = S.startedPane && Date.now() < S.startedPane.until ? allRows().find((r) => r.pane === S.startedPane.pane && r.sessionId) : null;
  if (started || (S.startedPane && Date.now() >= S.startedPane.until)) S.startedPane = null;
  if (started) return void (renderMenu(select), select(started.sessionId));
  const liveIds = new Set(allRows().map((r) => r.sessionId));
  for (const row of allRows()) {
    for (const fromId of goneAncestorsOf(row, liveIds)) if (fromId !== S.selected) carryCleared(fromId, row.sessionId);
  }
  // A cleared session that is still listed was resumed: it stays selected.
  const successor = isGone ? successorOf(allRows(), S.selected) : null;
  if (successor) {
    carryCleared(S.selected, successor.sessionId);
    return void (renderMenu(select), select(successor.sessionId, { focus: false }));
  }
  if (isGone && S.afterClose?.from === S.selected) {
    const next = allRows().find((r) => r.sessionId === S.afterClose.next) ?? allRows()[0];
    S.afterClose = null;
    if (next) return void (renderMenu(select), select(next.sessionId));
  }
  renderMenu(select);
  renderHead();
  renderComposer();
  renderBlocked();
  renderWorking();
  renderPending();
  renderStatsOnly();
}

// Escape interrupts the session only from the conversation itself: in a field, a panel, an addon or
// any open popover it closes that thing and nothing else.
function isEscapeForSession(active) {
  if (document.querySelector('dialog[open], .addon-top [aria-expanded="true"]')) return false;
  if (!active || active === document.body) return true;
  if (active.id === 'prompt' || isTypingField(active)) return false;
  return !active.closest('.dock, .float-win, .phone-dock, .phone-nav, .addon-top, .topbar, .menu, [role=menu]');
}

// Copier on a code block in a reply: the code as written, without the highlighting.
function setupCodeCopy() {
  document.addEventListener('click', (e) => {
    const chip = e.target.closest?.('.chip-path');
    if (!chip) return;
    e.preventDefault();
    openLocal(chip.dataset.path);
  });
  document.addEventListener('click', async (e) => {
    const button = e.target.closest?.('.code-copy');
    if (!button) return;
    const code = button.closest('.code-block')?.querySelector('code')?.textContent ?? '';
    try {
      await navigator.clipboard.writeText(code);
      button.textContent = 'Copié';
    } catch {
      button.textContent = 'Copie refusée';
    }
    setTimeout(() => { button.textContent = 'Copier'; }, 1500);
  });
}

// Every range input of the page keeps its track filled up to the thumb.
document.addEventListener('input', (e) => { if (e.target instanceof HTMLInputElement && e.target.type === 'range') e.target.style.setProperty('--fill', rangeFillOf(e.target)); }, true);

function bindPageKeys() {
  document.addEventListener('keydown', (e) => {
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      moveSelection(e.key === 'ArrowUp' ? -1 : 1, select);
    } else if (e.key === 'Escape' && !document.querySelector('dialog[open]') && leaveFull()) {
      e.preventDefault();
    } else if (e.key === 'Escape' && isEscapeForSession(document.activeElement)) {
      const row = selectedRow();
      if (isInterruptible(row)) api.interrupt(row.pane);
    } else if (typesIntoComposer(e, { isDialogOpen: Boolean(document.querySelector('dialog[open]')) })) {
      // Focus moved during keydown receives the character itself: the key lands in the composer.
      focusComposer();
    }
  });
  document.addEventListener('paste', (e) => {
    if (isTypingField(e.target) || document.querySelector('dialog[open]')) return;
    const files = imageFilesOf(e.clipboardData);
    if (files.length) {
      e.preventDefault();
      pasteImages(files);
      return;
    }
    const text = e.clipboardData?.getData('text');
    if (!text) return;
    e.preventDefault();
    pasteIntoComposer(text);
  });
}

// The ＋ of a space: every way a session starts, in that space.
function newSessionMenu(anchor, space = {}) {
  const choice = (glyph, title, hint, onclick) => el('button', { type: 'button', class: 'new-choice', role: 'menuitem', onclick: () => { closePop(); onclick(); } },
    el('span', { class: 'new-glyph', 'aria-hidden': 'true' }, glyph),
    el('span', { class: 'new-text' }, el('b', {}, title), el('small', {}, hint)));
  popover(anchor, () => [el('div', { class: 'new-menu' },
    choice('✦', 'Nouvelle session', 'Un premier prompt, dans le dossier de l’espace', () => openStart(space)),
    webProfile().has.tickets ? choice('◆', 'Depuis un ticket', 'Choisis le ticket : la session trouve le reste', () => openTicketPicker({ space })) : '',
    choice('☰', 'Depuis une tâche', 'Une tâche du backlog : tu relis le prompt avant de démarrer', () => openBacklog({ space })),
    choice('↺', 'Reprendre une session', 'Les 30 derniers jours, ou par identifiant', () => openRecent()))], { above: false });
}

// The journal, on its own port, follows the mode and the language picked here.
function shareAppearance() {
  let shared = null;
  const share = () => {
    const variant = document.documentElement.dataset.theme;
    if (variant === shared) return;
    shared = variant;
    api.appearance(variant, currentLanguage());
  };
  new MutationObserver(share).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  share();
}

// The language is read once at load: switching reloads, so every view is built in one language.
function setupLanguagePill() {
  const pill = document.getElementById('lang-pill');
  if (!pill) return;
  pill.replaceChildren(uiSegmented({ label: 'Langue', class: 'lang-pill', value: currentLanguage(), options: LANGUAGES.map(([key, text, title]) => ({ key, text, title })),
    onPick: (code) => { if (code === currentLanguage()) return; rememberUi('lang', code); location.reload(); } }));
}

function applyCatalog(catalog) {
  S.catalog = catalog;
  if (S.layout) S.layout = { ...S.layout, off: Object.fromEntries(catalog.addons.filter((a) => !a.isOn).map((a) => [a.id, true])) };
  document.getElementById('journal-btn').hidden = catalog.addons.some((a) => a.id === 'journal' && !a.isOn);
}

async function refreshCatalog() {
  const res = await untilAnswered(api.addonCatalog);
  if (!res.ok) return;
  if (needsReload(res.data, installedPage)) return location.reload();
  applyCatalog(res.data);
}

const addonBus = addonEventBus();
let installedPage = [];
const addonServices = {
  session: () => { const row = selectedRow(); return row ? { id: row.sessionId, cwd: row.cwd, status: row.status, title: row.title } : null; },
  // `<session>:<agent>` while a subagent is the main view; kept when the session leaves the list.
  // What the page already loaded, read only: the session view (usage, rules, skills, subagents, entries), the limits, the model and connectors.
  view: () => S.session ?? null,
  limits: () => S.limits ?? null,
  controls: () => { const c = controlsOf(S.selected); if (S.selected && !c) loadControls(); return c; },
  rule: (path) => api.rule(path),
  prompt: (text) => {
    const row = selectedRow();
    return row?.pane ? api.prompt(row.pane, text, { sessionId: row.sessionId, draft: { value: text, attached: [] } }) : Promise.resolve({ ok: false, status: 0, data: null });
  },
  openSettings: (section) => openSettings(null, section),
  viewId: () => (S.session?.sessionId?.includes(':') ? S.session.sessionId : S.selected),
  uiLocale,
  rerender: () => { renderAddons(); renderFooter(); },
  toast,
  markdown,
  formatTokens,
  relativeTime,
  openReader: (title, node) => readerShell({ glyph: '◇', title }).replaceChildren(node),
  locale: () => currentLanguage(),
  setBadge: setTabBadge,
  syncAutoTab,
  reopenAutoTab,
  hasAutoTab,
  addDictionary,
  isOn: isAddonOn,
  // Selects that session when it is followed, then brings the addon's tab forward; nothing while it is off.
  show: async (key, sessionId) => {
    if (!isAddonOn(key)) return;
    if (sessionId && sessionId !== S.selected && allRows().some((r) => r.sessionId === sessionId)) await select(sessionId, { focus: false });
    showAddon(key);
  },
  skeleton,
  profile: webProfile,
  forge: { createForges, signOf, FORGE_WORDS },
  slackMrkdwn,
  slackAppLink,
  reader: readerShell,
  recall: recallUi,
  remember: rememberUi,
  explain: explainCall,
  translateAll: (texts) => api.translateAll(texts, currentLanguage()).then((res) => (res.ok ? res.data.texts : texts.map(() => null))),
  jsonTree,
  ui: { button: uiButton, iconButton: uiIconButton, closeButton: uiCloseButton, segmented: uiSegmented, tab: uiTab, chip: uiChip, card: uiCard, windowHead: uiWindowHead, empty: uiEmpty, pager: uiPager, switch: uiSwitch },
};

// Before the layout is read, so that it keeps the installed addons' places.
async function loadAddons(layout) {
  const res = await untilAnswered(api.addonCatalog);
  if (!res.ok) return [];
  const installed = await loadInstalledAddons(res.data, { context: { el, call: (method, path, body) => call(method, path, body), bus: addonBus, services: addonServices } });
  addInstalledAddons(installed);
  installedPage = installed;
  setFooterAddons(() => installedPage);
  document.getElementById('addon-top')?.replaceChildren(...installed.map((a) => a.topControl?.()).filter(Boolean));
  S.catalog = res.data;
  return installed.filter((a) => !layout?.places?.[a.key]).map((a) => a.key);
}

async function boot() {
  installTranslation(EN);
  setupLanguagePill();
  shareAppearance();
  installTooltips();
  if (new URLSearchParams(location.search).get('embed') === 'side') document.body.classList.add('side');
  let reports = [];
  api.reports().then((r) => { if (r.ok) reports = r.data; });
  S.chrome = mountChrome({
    themeHost: document.querySelector('.topbar-tools'),
    where: () => (selectedRow() ? `session ${selectedRow().title}` : 'claudar'),
    list: () => reports,
    save: async (report) => {
      const res = await api.report(report);
      if (!res.ok) throw new Error('Le signalement n’a pas été enregistré.');
      reports = [res.data, ...reports];
    },
  });
  // In the header, the reporter covers no control; the right stripe takes over when it is there.
  document.getElementById('open-settings').before(document.querySelector('.bubble'));
  document.addEventListener('keydown', (e) => {
    const panel = document.querySelector('.bubblepanel');
    if (e.key !== 'Escape' || !panel || panel.hidden || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    e.stopPropagation();
    panel.hidden = true;
  }, true);
  S.openNewMenu = newSessionMenu;
  setupCodeCopy();
  setupAddonLinks(document.getElementById('conversation'), { addons: () => installedPage, isOn: isAddonOn, open: (url) => window.open(url, '_blank', 'noopener') });
  setupJumpToPresent();
  document.getElementById('open-settings').addEventListener('click', () => openSettings(renderConversation));
  startBoardsButton((section) => openSettings(renderConversation, section));
  startBacklogButton();
  setupDocks(ADDONS, renderAddons);
  setupPhone(renderAddons);
  keepWindowSize();
  watchPerformance();
  bindPageKeys();
  setInterval(renderWorking, 1000);
  // A hidden window asks nothing; it catches up when it comes back.
  const whileShown = (refresh) => () => { if (!document.hidden) refresh(); };
  const refreshers = [[refreshStatusBar, 15_000], [refreshModStatus, 15_000], [refreshSuggestion, 4_000]];
  for (const [refresh, everyMs] of refreshers) setInterval(whileShown(refresh), everyMs);
  document.addEventListener('visibilitychange', whileShown(() => refreshers.forEach(([refresh]) => refresh())));
  const state = await untilAnswered(api.state);
  if (state.ok) {
    S.addons = new Set(state.data.addons ?? ['stats']);
    const newAddons = await loadAddons(state.data.layout);
    S.layout = normalizeLayout(state.data.layout, ADDONS.map((a) => a.key), [...S.addons]);
    // An addon just installed shows in the right dock rather than nowhere.
    for (const key of newAddons) S.layout.places[key] = { dock: 'right', order: 99 };
    S.layout.active.right ??= newAddons[0] ?? null;
    // Once per browser: the API and Navigateur tabs, saved hidden by a window open when they shipped, come out beside Effets.
    if (!recallUi('layout.apiShown', false)) {
      const shown = revealBeside(revealBeside(S.layout, 'api', 'effects', 0.5), 'browser', 'effects', 0.75);
      if (shown !== S.layout) { S.layout = shown; api.layout(S.layout); }
      rememberUi('layout.apiShown', true);
    }
    S.display = state.data.display ?? {};
    S.theme = state.data.theme;
    applyTheme(S.theme);
    S.outbox = state.data.outbox ?? {};
    setProfile(state.data.profile);
    startUpdates({ hasLayerUpdate: webProfile().has.layerUpdate });
    startSelfUpdate();
    if (state.data.selected) S.selected = state.data.selected;
  }
  await refreshCatalog();
  await loadOrchestrator();
  renderMenu(select);
  renderComposer();
  renderAddons();
  restoreScreen();
  api.limits().then((r) => { if (r.ok) { S.limits = r.data; renderLimits(); renderStatsOnly(); } });
  if ('Notification' in window && Notification.permission === 'default') {
    document.addEventListener('click', () => Notification.requestPermission(), { once: true });
  }
  // Where the conversation was scrolled; the composer keeps its own draft.
  window.addEventListener('beforeunload', () => {
    const box = document.getElementById('conversation');
    if (box && S.selected) rememberUi('scroll', { sessionId: S.selected, fromBottom: box.scrollHeight - box.scrollTop - box.clientHeight });
  });
  let wasLost = false;
  connect({
    backlog: backlogChanged,
    relaunched: followRelaunched,
    build: ({ build }) => {
      if (!window.CLAUDAR_BUILD || build === window.CLAUDAR_BUILD) return;
      location.reload();
    },
    // Events sent while the stream was down are gone: reload the selected session and forget the
    // menus a restarted server no longer holds.
    open: () => {
      loadSecrets();
      S.connected = true;
      if (!wasLost) return;
      loadBacklog();
      wasLost = false;
      S.blocked = {};
      if (S.selected) select(S.selected, { focus: false });
      api.state().then((r) => { if (r.ok) { S.outbox = r.data.outbox ?? {}; renderPending(); } });
      api.limits().then((r) => { if (r.ok) { S.limits = r.data; renderLimits(); renderStatsOnly(); } });
      refreshCatalog().then(renderAddons);
    },
    addon: ({ id, event, data }) => addonBus.emit(id, event, data),
    addons: (catalog) => {
      if (needsReload(catalog, installedPage)) return location.reload();
      applyCatalog(catalog);
      renderAddons();
      refreshPicker();
    },
    lost: () => { S.connected = false; wasLost = true; },
    rows: (rows) => {
      const first = !allRows().length;
      onRows(rows);
      countRunningAgents();
      addonBus.emitAll('rows', rows);
      if (first && S.selected && allRows().some((r) => r.sessionId === S.selected)) select(S.selected, { focus: false });
    },
    entries: ({ sessionId, entries, meta }) => {
      if (sessionId !== S.selected) return;
      // Entries landing while the session loads are kept and replayed onto the loaded reply.
      if (S.subagent) {
        if (S.parentSession) { S.parentSession.entries.push(...entries); if (meta) Object.assign(S.parentSession, meta); }
        return;
      }
      if (!S.session) return void (S.arriving = [...(S.arriving ?? []), { sessionId, entries, meta }]);
      S.session.entries.push(...entries);
      if (meta) Object.assign(S.session, meta);
      appendEntries(entries);
      addonBus.emitAll('entries', { sessionId, entries });
      renderLiveAddons();
      if (entries.some((e) => e.kind === 'question' || e.kind === 'answer')) renderBlocked();
    },
    reading: ({ sessionId, reading }) => {
      if (sessionId !== S.selected || !S.session || S.subagent) return;
      S.session.reading = reading;
      highlightReading();
    },
    blocked: ({ pane, menu }) => {
      S.blocked[pane] = menu;
      renderBlocked();
    },
    proposals: (proposals) => {
      S.orchestrator = { ...(S.orchestrator ?? {}), proposals };
      renderMenu(select);
      S.reloadOrchestrators();
    },
    outbox: (outbox) => {
      S.outbox = outbox;
      renderPending();
    },
    explained: (data) => onExplained(data),
    'outbox-sent': ({ sessionId, item, isPanel }) => {
      // A panel opened from the queue shows here like one sent directly; it never reaches the transcript.
      if (isPanel) {
        const row = allRows().find((r) => r.sessionId === sessionId);
        if (sessionId === S.selected && row) openTerminal(row, { isAuto: true });
        return;
      }
      S.pending[sessionId] = [...(S.pending[sessionId] ?? []), { text: item.text, at: Date.now() }];
      renderPending();
    },
    limits: (limits) => {
      S.limits = limits;
      renderLimits();
      renderHead();
      renderComposer();
      renderStatsOnly();
    },
    secrets: (asks) => secretsChanged(asks),
    boards: (list) => boardsChanged(list),
    updates: () => { refreshUpdates(); refreshModStatus(); },
    notify: ({ title, text }) => {
      toast(`${title} : ${text}`);
      if (document.hidden && 'Notification' in window && Notification.permission === 'granted') new Notification(title, { body: text });
    },
  });
  const hasStartLink = new URLSearchParams(location.search).has('start');
  startFromUrl();
  if (!hasStartLink) resumeStartFlow();
  startTabCounts();
  // The tour keeps the steps whose part is on screen: the sessions, and the selected one, come first.
  const isFilled = () => S.isRowsRead && (Boolean(S.session) || !allRows().some((r) => r.sessionId === S.selected));
  if (!(await maybeWelcome())) maybeStartTour(isFilled);
}

boot().catch((err) => {
  console.error(err);
  toast('Claudar n’a pas démarré : voir la console.');
});

// The app window (opened with --app) comes back at the size it was left. Under Wayland
// the compositor alone places a window, so only the size can be restored, and a maximized window
// is left to the compositor.
function keepWindowSize() {
  if (!isAppWindow()) return;
  const isMaximized = () => window.outerWidth >= screen.availWidth - 4 && window.outerHeight >= screen.availHeight - 4;
  const kept = recallUi('window');
  const isOff = (a, b) => Math.abs(a - b) > 16;
  if (kept?.width && !kept.isMaximized && !isMaximized() && (isOff(kept.width, window.outerWidth) || isOff(kept.height, window.outerHeight))) {
    window.resizeTo(Math.min(kept.width, screen.availWidth), Math.min(kept.height, screen.availHeight));
  }
  let timer = null;
  window.addEventListener('resize', () => {
    clearTimeout(timer);
    timer = setTimeout(() => rememberUi('window', { width: window.outerWidth, height: window.outerHeight, isMaximized: isMaximized() }), 500);
  });
}

// Reopens what was open before the refresh, once the session's conversation is on screen.
function restoreScreen() {
  const section = recallUi('settings');
  if (section) openSettings(renderConversation, section);
  const sub = recallUi('subagent');
  if (sub?.agent?.id && sub.sessionId) openSubagent(sub.agent, sub.sessionId);
  const scroll = recallUi('scroll');
  if (!scroll || scroll.sessionId !== S.selected || scroll.fromBottom < 40) return;
  // The conversation keeps growing while its entries load: hold the distance from the bottom until
  // it settles, and let go as soon as the developer scrolls themselves.
  const box = document.getElementById('conversation');
  let isHeld = true;
  const release = () => { isHeld = false; };
  box?.addEventListener('wheel', release, { once: true, passive: true });
  box?.addEventListener('touchstart', release, { once: true, passive: true });
  const startedAt = Date.now();
  const hold = () => {
    if (!isHeld || !box) return;
    if (box.scrollHeight > box.clientHeight + scroll.fromBottom) box.scrollTop = box.scrollHeight - box.clientHeight - scroll.fromBottom;
    if (Date.now() - startedAt < 5000) setTimeout(hold, 200);
  };
  hold();
}
