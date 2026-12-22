import { shelved } from './installed.js';
import { orchestrationAddon, orchestrationMenuItems } from './orchestrationview.js';
import { swapIfChanged } from './keeptyped.js';
import { testsAddon, testsAutoToggle, testsMenuItems } from './testsview.js';
import { scriptsAddon, scriptsAutoToggle, scriptsMenuItems } from './scriptsview.js';
import { subagentsAddon, agentsMenuItems } from './agentsview.js';
import { tasksAddon, tasksAutoToggle, tasksMenuItems } from './tasksview.js';
import { S } from './api.js';
import { isTypingField } from './format.js';
import { renderDocks } from './dock.js';
import { uiPager } from './ui.js';

export const ADDONS = [
  { key: 'orchestration', scope: 'session', label: 'Sous-sessions', icon: '⑃', desc: 'Les sous-sessions de l’orchestrateur : celles ouvertes et celles fermées depuis moins de dix minutes ; l’historique (l’horloge de l’onglet) les garde toutes, fermées comprises.', menuItems: orchestrationMenuItems },
  { key: 'subagents', scope: 'session', label: 'Sous-agents', icon: '⑂', desc: 'Les sous-agents de la session : ceux en cours et ceux des dix dernières minutes à gauche, le détail de celui choisi à droite ; l’historique (l’horloge de l’onglet) les garde tous.', menuItems: agentsMenuItems },
  { key: 'tests', scope: 'session', label: 'Tests', icon: '✓', desc: 'Les suites de tests de la session : celles en cours et celles des dix dernières minutes à gauche, le récap et la sortie de celle choisie à droite ; l’historique (l’horloge de l’onglet) les garde toutes.', headControl: testsAutoToggle, menuItems: testsMenuItems },
  { key: 'scripts', scope: 'session', label: 'Scripts', icon: '$', desc: 'Les commandes de la session : celles en cours et celles des dix dernières minutes à gauche, la sortie de celle choisie à droite ; l’historique (l’horloge de l’onglet) les garde toutes.', headControl: scriptsAutoToggle, menuItems: scriptsMenuItems },
  { key: 'tasks', scope: 'session', label: 'Tâches', icon: '⧗', desc: 'Ce que la session laisse tourner en arrière-plan (commandes, surveillances, agents) : en cours et des dix dernières minutes à gauche, la sortie à droite ; l’historique (l’horloge de l’onglet) les garde toutes.', headControl: tasksAutoToggle, menuItems: tasksMenuItems },
];

// Renders one addon for another session-shaped view (a subagent opened full screen): the addons
// read S.session, so it is swapped for the call and given back.
S.addonNodeFor = (key, view) => {
  const own = S.session;
  S.session = view;
  try { return RENDER[key]?.() ?? null; } finally { S.session = own; }
};
const RENDER = { orchestration: orchestrationAddon, tests: testsAddon, scripts: scriptsAddon, tasks: tasksAddon, subagents: subagentsAddon };

export function addInstalledAddons(list) {
  for (const addon of list) {
    ADDONS.push(addon);
    RENDER[addon.key] = addon.render;
    if (addon.isLive) LIVE.add(addon.key);
  }
  ADDONS.splice(0, ADDONS.length, ...shelved(ADDONS));
}

let pagedViewId = null;
export function renderAddons() {
  if (!S.layout) return;
  const viewId = S.session?.sessionId?.includes(':') ? S.session.sessionId : S.selected;
  if (viewId !== pagedViewId) { pagedViewId = viewId; uiPager.reset(); }
  const typing = isTypingField(document.activeElement) && document.activeElement.closest('.dock, .float-win, .phone-dock') ? document.activeElement : null;
  const caret = typing && 'selectionStart' in typing ? [typing.selectionStart, typing.selectionEnd] : null;
  renderDocks((key) => RENDER[key]());
  // Re-inserting a focused field drops its focus: give it back where the caret was.
  if (typing?.isConnected && document.activeElement !== typing) {
    typing.focus();
    if (caret) try { typing.setSelectionRange(...caret); } catch {}
  }
}

// The addons that follow the session's transcript, redrawn in place when entries arrive: their
// scroll is kept, and one the developer is typing in is left alone.
const LIVE = new Set();
let liveTimer = null;
export function renderLiveAddons() {
  clearTimeout(liveTimer);
  liveTimer = setTimeout(() => {
    for (const key of LIVE) {
      const node = document.querySelector(`[data-addon=${key}]`);
      if (!node || node.contains(document.activeElement) && isTypingField(document.activeElement)) continue;
      const scroller = node.closest('.dock-body, .float-body') ?? node;
      const top = scroller.scrollTop;
      swapIfChanged(node, RENDER[key]());
      scroller.scrollTop = top;
    }
  }, 400);
}

// The limits arrived: what follows them is redrawn in place.
export function renderStatsOnly() {
  for (const key of LIVE) {
    const node = document.querySelector(`[data-addon=${key}]`);
    if (node) swapIfChanged(node, RENDER[key]());
  }
}

