import { el, api, toast, S, isAddonOn } from './api.js';
import { footerOf } from './sessionline.js';
import { hasWorkingChild } from './orchestrator.js';
import { layerLineOf, ansiNodes, relaunchTargetsOf, lineCount } from './format.js';
import { readerShell } from './conversation.js';
import { addonLabelOf } from './dock.js';
import { uiButton, uiChip, uiEmpty } from './ui.js';
import { relaunch, RELAUNCH_HINT, CHILD_WORKING_HINT } from './relaunch.js';

// The Claude layer's update, in the session footer: how far behind the workstation is, one button
// that runs the setup on the server with its log, then « Relancer » on a session left on the old build.
let luStatus = null;
let luTimer = null;
let isLuLogOpen = false;
let luLogNext = 0;
let luLogLines = [];
let luSession = { row: null, notice: { isStale: false, sessionBuild: null } };
let luClaude = null;
let luBuilds = {};
let isBulkArmed = false;
let hasLayerUpdate = false;
let footerAddons = () => [];
let bulkTimer = null;

// The selected session's Claude Code against the newest installed, from GET /claude-version.
export function setClaudeVersion(version) {
  luClaude = version;
  luRender();
}

export function setSessionNotice(row, notice) {
  luSession = { row, notice };
  luRender();
}

export const setFooterAddons = (read) => { footerAddons = read; };
export const renderFooter = () => luRender();
const hasFooterAddon = () => footerAddons().some((a) => a.sessionLine && isAddonOn(a.key));

// Without the profile's layer nor an addon for the footer, nothing is asked until one is switched on.
export function startUpdates(options) {
  hasLayerUpdate = Boolean(options.hasLayerUpdate);
  luPoll();
}

// A run started or ended somewhere: the server says so, every page reads again at once.
export const refreshUpdates = () => luPoll();

async function luPoll() {
  clearTimeout(luTimer);
  const isAddon = hasFooterAddon();
  const res = hasLayerUpdate && !isAddon ? await api.updates().catch(() => null) : null;
  if (res?.ok) luStatus = res.data;
  if ((hasLayerUpdate || isAddon) && luStatus?.run?.state !== 'running') {
    const builds = await api.sessionBuilds().catch(() => null);
    if (builds?.ok) luBuilds = builds.data;
  }
  if (isLuLogOpen) await luPullLog();
  luRender();
  luTimer = setTimeout(luPoll, luStatus?.run?.state === 'running' ? 2000 : 30000);
}

async function luPullLog() {
  const res = await api.updatesLog(luLogNext).catch(() => null);
  if (!res?.ok) return;
  if (res.data.next < luLogNext) luLogLines = [];
  luLogLines = [...luLogLines, ...res.data.lines].slice(-400);
  luLogNext = res.data.next;
}

async function luRun() {
  const res = await api.updatesRun().catch(() => null);
  if (!res?.ok) return toast('La mise à jour n’a pas pu démarrer.');
  luLogNext = 0;
  luLogLines = [];
  isLuLogOpen = true;
  luPoll();
}

function luRelaunchButton(row) {
  const isResting = ['idle', 'done'].includes(row.status);
  return uiButton('Relancer', { tone: 'primary', size: 'sm', disabled: !isResting || null, title: !isResting ? 'Disponible quand la session est au repos' : hasWorkingChild(row) ? CHILD_WORKING_HINT : RELAUNCH_HINT, onclick: async (e) => {
      e.currentTarget.disabled = true;
      await relaunch(row.sessionId);
    } });
}

function luLogToggle() {
  return uiButton(isLuLogOpen ? 'Masquer le journal' : 'Journal', { size: 'sm', 'aria-expanded': String(isLuLogOpen), onclick: async () => { isLuLogOpen = !isLuLogOpen; if (isLuLogOpen) await luPullLog(); luRender(); } });
}

function luRender() {
  const box = document.getElementById('layer-update');
  if (!box) return;
  const row = luSession.row;
  // An addon that draws the footer speaks for the layer: Claudar's own line keeps the rest.
  const footer = footerOf(footerAddons(), isAddonOn);
  const status = footer.hasLine ? null : luStatus;
  const reason = luBuilds[row?.pane]?.reason ?? null;
  const notice = footer.hasLine ? { isStale: Boolean(reason), sessionBuild: null, reason } : luSession.notice;
  const targets = footer.holdsRelaunch || (status?.behindCount ?? 0) > 0 || status?.run?.state === 'running' ? [] : relaunchTargetsOf(S.rows?.attended, luBuilds, hasWorkingChild);
  const others = targets.filter((r) => r.sessionId !== row?.sessionId);
  let view = layerLineOf({ status, notice, claude: luClaude, row, isLogOpen: isLuLogOpen, inactive: (row?.inactiveAddons ?? []).map(addonLabelOf) });
  // This session is current but others are not: the line still offers to relaunch them.
  if (!view && others.length) view = { chips: [{ key: 'others', text: others.length > 1 ? `${others.length} sessions ouvertes avant la mise à jour` : '1 session ouverte avant la mise à jour', title: others.map((r) => r.title).filter(Boolean).join('\n') }], text: null, button: null, hasLogToggle: false };
  const isAddonSilent = !footer.chips.length && !footer.actions.length && !footer.below.length;
  box.hidden = !view && isAddonSilent;
  if (box.hidden) return box.replaceChildren();
  view ??= { chips: [], text: null, button: null, hasLogToggle: false };
  const button = !view.button || footer.holdsRelaunch ? ''
    : view.button.action === 'relaunch' ? (row?.pane ? luRelaunchButton(row) : '')
    : uiButton(view.button.action === 'retry' ? 'Réessayer' : 'Mettre à jour', { tone: 'primary', size: 'sm', title: view.button.title, disabled: view.button.isDisabled || null, onclick: luRun });
  const log = isLuLogOpen ? el('pre', { class: 'lu-log' }, ...(luLogLines.length ? luLogNodes(luLogLines) : ['…'])) : '';
  box.replaceChildren(el('div', { class: 'lu-line' },
    ...footer.chips.map((c) => uiChip(c.text, { tone: c.tone, class: 'lu-chip-text', title: c.title })),
    ...view.chips.map((c) => uiChip(c.text, { tone: 'warn', class: 'lu-chip-text', title: c.title })),
    view.text ? uiChip(view.text.text, { tone: { running: 'info', failed: 'danger', success: 'ok' }[view.text.tone] ?? 'warn', class: 'lu-chip-text', title: view.text.title }) : '',
    view.hasLogToggle ? luLogToggle() : '',
    el('span', { class: 'lu-actions' }, ...footer.actions, view.button && view.button.action !== 'relaunch' ? luScriptButton() : '', targets.length > 1 || others.length ? luBulkButton(targets) : '', button)), log, ...footer.below);
  if (log) log.scrollTop = log.scrollHeight;
}

// The setup prints colours and redraws progress lines with \r: each line keeps its last redraw.
function luLogNodes(lines) {
  return lines.flatMap((line) => [...ansiNodes(String(line).split('\r').filter(Boolean).at(-1) ?? '', el), '\n']);
}

function luScriptButton() {
  return uiButton('Voir le script', { size: 'sm', class: 'lu-script-btn', title: 'Voir le script que « Mettre à jour » lance', onclick: luOpenScript });
}

async function luOpenScript() {
  const res = await api.updatesScript().catch(() => null);
  if (!res?.ok) return toast('Le script n’a pas pu être lu.');
  const { path, command, cwd, text } = res.data;
  const body = readerShell({ glyph: '$', title: command, chips: [cwd, text ? lineCount(text) : null] });
  if (!text) return body.replaceChildren(uiEmpty(`Introuvable : ${path}`, { class: 'addon-empty-state' }));
  body.replaceChildren(el('ol', { class: 'lu-script' }, ...text.replace(/\n$/, '').split('\n').map((line) => el('li', { class: /^\s*#/.test(line) ? 'is-comment' : '' }, line || ' '))));
}

// One click arms it, the second within 5 s relaunches every session listed.
function luBulkButton(targets) {
  const names = targets.map((r) => `· ${r.title || r.sessionId.slice(0, 8)}`).join('\n');
  return uiButton(isBulkArmed ? `Confirmer : relancer ${targets.length}` : `Relancer tout (${targets.length})`, {
    tone: isBulkArmed ? 'primary' : 'plain',
    size: 'sm',
    title: `Ferme et rouvre les sessions suivies au repos qui tournent sur une ancienne couche ou un ancien Claude Code (jamais une session au travail, ni un orchestrateur dont une sous-session travaille) :\n${names}`,
    onclick: async (e) => {
      if (!isBulkArmed) {
        isBulkArmed = true;
        clearTimeout(bulkTimer);
        bulkTimer = setTimeout(() => { isBulkArmed = false; luRender(); }, 5000);
        return luRender();
      }
      isBulkArmed = false;
      clearTimeout(bulkTimer);
      e.currentTarget.disabled = true;
      let sent = 0;
      for (const r of targets) {
        const res = await api.relaunch(r.sessionId).catch(() => null);
        if (res?.ok) sent += 1;
      }
      toast(sent === targets.length ? `Relance demandée pour ${sent} sessions.` : `Relance demandée pour ${sent} sessions sur ${targets.length}.`);
      luPoll();
    },
  });
}
