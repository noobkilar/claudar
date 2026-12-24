import { el, api, toast, S, isAddonOn } from './api.js';
import { footerOf } from './sessionline.js';
import { hasWorkingChild } from './orchestrator.js';
import { layerLineOf, relaunchTargetsOf } from './format.js';
import { addonLabelOf } from './dock.js';
import { uiButton, uiChip } from './ui.js';
import { relaunch, RELAUNCH_HINT, CHILD_WORKING_HINT } from './relaunch.js';

// The session footer: what the addons say of the layer, then « Relancer » on a session older than the workstation.
let luTimer = null;
let luRow = null;
let luClaude = null;
let luBuilds = {};
let isBulkArmed = false;
let hasOldSetting = false;
let footerAddons = () => [];
let bulkTimer = null;

// The selected session's Claude Code against the newest installed, from GET /claude-version.
export function setClaudeVersion(version) {
  luClaude = version;
  luRender();
}

export function setFooterSession(row) {
  luRow = row;
  luRender();
}

export const setFooterAddons = (read) => { footerAddons = read; };
export const renderFooter = () => luRender();

export function startUpdates(options) {
  hasOldSetting = Boolean(options.hasOldSetting);
  luPoll();
}

// A run started or ended somewhere: the server says so, every page reads again at once.
export const refreshUpdates = () => luPoll();

async function luPoll() {
  clearTimeout(luTimer);
  const builds = await api.sessionBuilds().catch(() => null);
  if (builds?.ok) luBuilds = builds.data;
  luRender();
  luTimer = setTimeout(luPoll, 30000);
}

function luRelaunchButton(row) {
  const isResting = ['idle', 'done'].includes(row.status);
  return uiButton('Relancer', { tone: 'primary', size: 'sm', disabled: !isResting || null, title: !isResting ? 'Disponible quand la session est au repos' : hasWorkingChild(row) ? CHILD_WORKING_HINT : RELAUNCH_HINT, onclick: async (e) => {
      e.currentTarget.disabled = true;
      await relaunch(row.sessionId);
    } });
}

function luRender() {
  const box = document.getElementById('layer-update');
  if (!box) return;
  const row = luRow;
  const footer = footerOf(footerAddons(), isAddonOn);
  const targets = footer.holdsRelaunch ? [] : relaunchTargetsOf(S.rows?.attended, luBuilds, hasWorkingChild);
  const others = targets.filter((r) => r.sessionId !== row?.sessionId);
  let view = layerLineOf({ reason: luBuilds[row?.pane]?.reason, claude: luClaude, row, inactive: (row?.inactiveAddons ?? []).map(addonLabelOf), needsAddon: hasOldSetting && !footer.hasLine });
  // This session is current but others are not: the line still offers to relaunch them.
  if (!view && others.length) view = { chips: [{ key: 'others', text: others.length > 1 ? `${others.length} sessions ouvertes avant la mise à jour` : '1 session ouverte avant la mise à jour', title: others.map((r) => r.title).filter(Boolean).join('\n') }], text: null, canRelaunch: false };
  const isAddonSilent = !footer.chips.length && !footer.actions.length && !footer.below.length;
  box.hidden = !view && isAddonSilent;
  if (box.hidden) return box.replaceChildren();
  view ??= { chips: [], text: null, canRelaunch: false };
  box.replaceChildren(el('div', { class: 'lu-line' },
    ...footer.chips.map((c) => uiChip(c.text, { tone: c.tone, class: 'lu-chip-text', title: c.title })),
    ...view.chips.map((c) => uiChip(c.text, { tone: 'warn', class: 'lu-chip-text', title: c.title })),
    view.text ? uiChip(view.text.text, { tone: 'warn', class: 'lu-chip-text', title: view.text.title }) : '',
    el('span', { class: 'lu-actions' }, ...footer.actions, targets.length > 1 || others.length ? luBulkButton(targets) : '', view.canRelaunch && !footer.holdsRelaunch ? luRelaunchButton(row) : '')), ...footer.below);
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
