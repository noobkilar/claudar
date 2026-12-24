import { recallUi, rememberUi, keepUiWhileOpen } from './uistate.js';
import { S, el, api, allRows, toast, skeleton } from './api.js';
import { openSubagent, readerShell } from './conversation.js';
import { showAddon, iconNode } from './dock.js';
import { isPhone } from './phone.js';
import { isMaster, hasWorkingChild, orchestrators, orchestratorCheck, orchestratorExtras, loadOrchestrator } from './orchestrator.js';
import { replaceKeepingFocus } from './keeptyped.js';
import { heldAlone, heldLine, forgetUnheld, trustReadOf } from './held.js';
import { popoverAt, closePop } from './controls.js';
import { formatTokens, relativeTime, orderRecent, recentView, repoCounts, sessionIdIn, groupBySpace, lastUsedText, webProfile, familyTreeOf, sessionKindOf, rowMarkOf, sessionHeading, childrenAwaitingDeveloper, keepWarmTitle } from './format.js';
import { filterTickets, ticketGroupOf, sourceNoteOf, sourceNamesOf } from './tickets.js';
import { openSpaceCreate } from './spacedialog.js';
import { bringIn, OUTSIDE_HINT } from './bringin.js';
import { relaunch, RELAUNCH_HINT, CHILD_WORKING_HINT } from './relaunch.js';
import { uiButton, uiIconButton, uiPrompt, uiConfirm, uiChip, uiCard, uiWindowHead, uiEmpty, uiPager, signatureOf } from './ui.js';

export const STATUS_LABEL = { blocked: 'bloquée', working: 'travaille', waiting: 'en attente', idle: 'au repos', done: 'terminée', compacting: 'compacte', unknown: '?' };

const COMPACTING_TEXT = { note: 'Autocompact : la session écrit son point de reprise', compact: 'Autocompact : /compact en cours' };

// One shape per status, so the menu reads without relying on colour.
const STATUS_ICON = {
  blocked: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12m0-6.5v-1a1.5 1.5 0 0 1 3 0V12m0-5.5a1.5 1.5 0 0 1 3 0V12m0-3.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.5a6 6 0 0 1-4.8-2.4L4.5 15.5a1.5 1.5 0 0 1 2.3-1.9L8 15"/>',
  done: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8L16.5 9.5"/>',
  working: '<path d="M21 12a9 9 0 1 1-6.2-8.6"/>',
  idle: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>',
  waiting: '<path d="M6 3h12M6 21h12M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9s10 4 10 9"/>',
  compacting: '<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>',
  unknown: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/>',
};

// At rest but with a command, a watch or an agent still out: the session waits, it is not done.
// Autocompact in progress outranks the rest: the session is busy rewriting its context, not working on the task.
export const shownStatus = (r) => (r?.compacting ? 'compacting' : r?.waitingOn?.length ? 'waiting' : r?.status ?? 'unknown');
export const waitingText = (r) => (r?.compacting ? COMPACTING_TEXT[r.compacting] ?? COMPACTING_TEXT.compact : r?.waitingOn?.length ? `En attente : ${r.waitingOn.map((w) => w.description).join(' · ')}` : null);

export function statusIcon(status, title = null) {
  const span = el('span', { class: `status-icon ${status}`, title: title ?? STATUS_LABEL[status], role: 'img', 'aria-label': title ?? STATUS_LABEL[status] });
  span.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${STATUS_ICON[status] ?? STATUS_ICON.unknown}</svg>`;
  return span;
}

// The session's running subagents, open under it unless the developer folded them; each one opens its thread.
const closedFolds = new Set(recallUi('closedFolds', []));
// What the session has at work right now: tests, scripts, background tasks, watches and agents. A click opens the
// tab that follows it (an agent opens its own thread).
const RUN_KIND = {
  test: { label: 'Test', tab: 'tests', open: 'suivre dans Tests' },
  script: { label: 'Script', tab: 'scripts', open: 'suivre dans Scripts' },
  task: { label: 'Tâche', tab: 'tasks', open: 'suivre dans Tâches' },
  watch: { label: 'Surveillance', tab: 'tasks', open: 'suivre dans Tâches' },
  agent: { label: 'Agent', tab: null, open: 'ouvrir son fil' },
};
function runningFold(r, onSelect) {
  const list = r.running ?? [];
  if (!list.length) return '';
  const openItem = (item) => {
    if (item.kind === 'agent') { const a = (r.subagents ?? []).find((x) => x.id === item.id); openSubagent({ id: item.id, meta: { description: item.text, agentType: a?.agentType } }, r.sessionId); return; }
    if (r.sessionId !== S.selected) onSelect(r.sessionId);
    showAddon(RUN_KIND[item.kind].tab);
  };
  const fold = el('details', { class: 'row-subagents has-running', open: !closedFolds.has(r.sessionId) || null },
    el('summary', { onclick: (e) => e.stopPropagation() },
      el('span', { class: 'sa-dot live', 'aria-hidden': 'true' }),
      `${list.length} en cours`),
    ...list.map((item) => el('button', { type: 'button', class: `row-subagent running is-${item.kind}`, title: `${item.text}\n${RUN_KIND[item.kind].label} · ${RUN_KIND[item.kind].open}`, onclick: () => openItem(item) },
      el('span', { class: 'sa-dot', 'aria-hidden': 'true' }),
      el('span', { class: 'row-run-kind' }, RUN_KIND[item.kind].label),
      el('span', { class: 'row-subagent-text' }, item.text))));
  fold.addEventListener('toggle', () => { if (fold.open) closedFolds.delete(r.sessionId); else closedFolds.add(r.sessionId); rememberUi('closedFolds', [...closedFolds]); });
  fold.addEventListener('click', (e) => e.stopPropagation());
  return fold;
}

// The names a session goes by, each with where it shows: the hover card lists them.
function namesOf(r) {
  const n = r.names ?? {};
  const lines = [
    [n.given, 'Nom donné', '/rename, affiché partout'],
    [n.transcript, 'Titre de Claude', 'app mobile, Reprendre, transcript'],
    [n.terminal, 'Titre du terminal', 'terminal, claudar'],
    [n.tab, 'Onglet', ''],
    [n.folder, 'Dossier', ''],
  ];
  const seen = new Set([r.label || r.title]);
  return lines.filter(([v]) => v && !seen.has(v) && seen.add(v));
}

// A card beside the menu while the pointer or the keyboard rests on a session: who it is, where it
// stands, and every name it goes by. One element for the whole menu.
let tipNode = null;
let tipTimer = null;
const TIP_DELAY_MS = 380;

// What a one-line row has no room for.
function lineFacts(r) {
  return el('div', { class: 'tip-line' },
    el('span', { class: 'tip-label' }, 'Sous-session'),
    rowGauges(r),
    r.lastActivityAt ? el('time', { datetime: r.lastActivityAt }, lastUsedText(r.lastActivityAt)) : '');
}

// Only what the row does not already show: the other names first, then where the session runs.
function tipCard(r, isLine) {
  const names = namesOf(r);
  return [
    isLine ? lineFacts(r) : '',
    el('div', { class: 'tip-label' }, names.length ? 'Aussi appelée' : 'Aucun autre nom'),
    names.length ? el('dl', { class: 'tip-names' }, ...names.flatMap(([value, label, where]) => [
      el('dt', {}, label, where ? el('small', {}, where) : ''),
      el('dd', {}, value)])) : '',
    r.contextTitle && r.contextTitle !== (r.label || r.title) && !names.some(([v]) => v === r.contextTitle)
      ? el('div', { class: 'tip-context' }, el('span', { class: 'tip-label' }, 'Contexte'), r.contextTitle) : '',
    el('div', { class: 'tip-foot' },
      r.weighted ? el('span', {}, `${formatTokens(r.weighted)} tokens aujourd’hui`) : '',
      r.cwd ? el('span', { class: 'tip-cwd' }, r.cwd.replace(/^\/home\/[^/]+/, '~')) : '',
      el('span', { class: 'tip-ids' }, `session ${r.sessionId?.slice(0, 8) ?? '?'}`, r.pane ? ` · pane ${r.pane}` : '')),
  ];
}

function showTip(row, r) {
  clearTimeout(tipTimer);
  if (isPhone()) return;
  tipTimer = setTimeout(() => {
    if (!row.isConnected || document.querySelector('.pop')) return;
    tipNode ??= document.body.appendChild(el('div', { class: 'session-tip', role: 'tooltip', id: 'session-tip' }));
    tipNode.replaceChildren(...tipCard(r, row.classList.contains('is-line')).filter(Boolean));
    const box = row.getBoundingClientRect();
    const menu = row.closest('.menu, aside, nav')?.getBoundingClientRect() ?? box;
    tipNode.classList.add('is-on');
    const { offsetWidth: width, offsetHeight: height } = tipNode;
    tipNode.style.left = `${Math.round(menu.right + 10 + width > innerWidth - 8 ? Math.max(8, menu.left - width - 10) : menu.right + 10)}px`;
    tipNode.style.top = `${Math.round(Math.max(8, Math.min(box.top - 6, innerHeight - height - 8)))}px`;
    row.setAttribute('aria-describedby', 'session-tip');
  }, TIP_DELAY_MS);
}

function hideTip(row) {
  clearTimeout(tipTimer);
  tipNode?.classList.remove('is-on');
  row?.removeAttribute('aria-describedby');
}

addEventListener('scroll', () => hideTip(), true);

// Inside a menu row the hover card says it all: no native tooltip on top of it.
const quiet = (node) => (node.removeAttribute('title'), node);

const SUMMARY_PROMPT = 'Résume cette session en entier, du premier message à maintenant : le but de départ, ce qui a été fait (commits, fichiers, décisions et pourquoi), ce qui a été essayé puis abandonné, ce qui reste à faire, et où on en est exactement. Sans préambule.';

// Right click on a session, in the menu or in Reprendre.
// What the selection falls back to once a session closes: the one below it, else the one above.
function rememberNextOf(sessionId) {
  const order = allRows().map((x) => x.sessionId);
  const at = order.indexOf(sessionId);
  S.afterClose = { from: sessionId, next: order[at + 1] ?? order[at - 1] ?? null };
}

// Closing with the backlog check, from the menu or from the card's x.
async function closeAfterCheck(sessionId) {
  rememberNextOf(sessionId);
  const res = await api.closeAfterCheck(sessionId);
  if (!res.ok) { S.afterClose = null; toast('Impossible de lancer la fermeture.'); return; }
  toast(res.status === 202 ? 'Fermeture demandée : elle vérifie le backlog à la fin du tour en cours, puis l’onglet se ferme.' : 'Elle vérifie ce qui reste en attente ; l’onglet se ferme ensuite.');
}

function sessionMenu(e, { row, sessionId, isLive, onResume }) {
  const action = (icon, label, hint, onclick, { isDisabled = false, isDanger = false } = {}) =>
    // One line per action; the explanation is a tooltip, not text to read each time.
    el('button', { type: 'button', class: `pop-item${isDanger ? ' is-danger' : ''}`, role: 'menuitem', title: hint || null, disabled: isDisabled || null, onclick },
      el('span', { class: 'pop-icon', 'aria-hidden': 'true' }, icon),
      el('span', { class: 'pop-label' }, label));
  let isConfirming = false;
  hideTip();
  popoverAt(e.clientX, e.clientY, (refill) => {
    const isAtRest = row && ['idle', 'done'].includes(row.status);
    const isOrch = row && isMaster(row);
    const items = [];
    if (row) {
      // Both go through the prompt route: held while the session works, sent once it rests.
      const send = async (text, done) => {
        closePop();
        const res = await api.prompt(row.pane, text, { sessionId, draft: { value: text, attached: [] } });
        toast(res.ok ? (res.status === 202 ? `${done} à la fin du tour en cours.` : `${done}.`) : 'L’envoi a échoué.');
      };
      items.push(action('✎', 'Renommer', 'Envoie /rename : le nom donné s’affiche partout', () => {
        closePop();
        uiPrompt({ title: 'Renommer la session', label: 'Nouveau nom de la session', value: row.names?.given ?? row.title ?? '', confirm: 'Renommer' }).then((name) => { if (name) send(`/rename ${name}`, 'Renommage envoyé'); });
      }, { isDisabled: isOrch }));
      items.push(action('≡', 'Résumer la session', 'Lui demande un résumé complet, du premier message à maintenant', () => send(SUMMARY_PROMPT, 'Résumé demandé')));
      items.push(action('↻', 'Relancer', hasWorkingChild(row) ? CHILD_WORKING_HINT : RELAUNCH_HINT, () => { closePop(); relaunch(sessionId); }));
      items.push(action('⧉', 'Copier l’identifiant', sessionId, async () => { closePop(); await navigator.clipboard?.writeText(sessionId).catch(() => {}); toast('Identifiant copié.'); }));
      items.push(action('↗', 'Aller à son onglet', '', async () => { closePop(); await api.resume(sessionId); }));
      const rememberNext = () => rememberNextOf(sessionId);
      items.push(action('✕', 'Fermer', 'Elle vérifie d’abord ce qui reste en attente et le met au backlog s’il n’y est pas, puis l’onglet se ferme', () => { closePop(); closeAfterCheck(sessionId); }, { isDanger: true }));
      items.push(action('⨯', isConfirming ? 'Confirmer : elle travaille encore' : 'Fermer sans vérifier', isConfirming ? 'Le tour en cours sera perdu' : 'Ferme son onglet tout de suite ; la session reste dans Reprendre', async () => {
        if (!isAtRest && !isConfirming && row.status !== 'blocked') { isConfirming = true; refill(); return; }
        closePop();
        rememberNext();
        const res = await api.closeSession(sessionId);
        if (!res.ok) S.afterClose = null;
        toast(res.ok ? 'Onglet fermé. La session reste dans Reprendre.' : 'Impossible de fermer l’onglet.');
      }, { isDanger: true }));
    } else {
      items.push(action('↩', isLive ? 'Ouvrir' : 'Reprendre', isLive ? 'Elle est déjà ouverte' : 'Dans un nouvel onglet', () => { closePop(); onResume(); }));
      items.push(action('⧉', 'Copier l’identifiant', sessionId, async () => { closePop(); await navigator.clipboard?.writeText(sessionId).catch(() => {}); toast('Identifiant copié.'); }));
    }
    return [el('div', { class: 'pop-group' }, ...items)];
  });
}

// The head's 5 h and 7 d pill, without the bars: this session's share of each limit.
// This session's share of the 5 h and 7 d limits as one pill, « 5 h 12 % | 7 j 3 % »: the menu
// row and the session header use the same one.
export function rowGauges(r, { className = 'row-gauges' } = {}) {
  if (r.fiveHourShare == null && r.sevenDayShare == null) return el('span', { class: 'tokens', title: `${formatTokens(r.weighted)} tokens aujourd'hui` }, formatTokens(r.weighted));
  const shown = (p) => (p > 0 && p < 1 ? '<1' : String(Math.round(p ?? 0)));
  const level = (p) => (p >= 80 ? 'high' : p >= 50 ? 'mid' : 'low');
  const part = (label, p) => (p == null ? null : el('span', { class: `rg is-${level(p)}` }, el('span', { class: 'sg-label' }, label), el('span', { class: 'sg-value' }, `${shown(p)} %`)));
  const parts = [part('5 h', r.fiveHourShare), part('7 j', r.sevenDayShare)].filter(Boolean);
  return el('span', { class: `gauge-pill ${className}`, title: className === 'row-gauges' ? null : r.isFamilyShare ? `Part des limites prise par l’orchestrateur et toutes ses sous-sessions : ${shown(r.fiveHourShare)} % du bloc de 5 h, ${shown(r.sevenDayShare)} % de la semaine` : `Part des limites prise par cette session : ${shown(r.fiveHourShare)} % du bloc de 5 h, ${shown(r.sevenDayShare)} % de la semaine (${formatTokens(r.weighted)} tokens aujourd'hui)` },
    ...parts.flatMap((x, i) => (i ? [el('span', { class: 'rg-sep', 'aria-hidden': 'true' }), x] : [x])));
}

const DRAG_TYPE = 'application/x-claudar-session';

// A session dropped on a space header, or on another session, goes to that space.
function dropTarget(node, spaceId) {
  node.addEventListener('dragover', (e) => { if (!e.dataTransfer?.types.includes(DRAG_TYPE)) return; e.preventDefault(); node.classList.add('is-drop'); });
  node.addEventListener('dragleave', () => node.classList.remove('is-drop'));
  node.addEventListener('drop', async (e) => {
    node.classList.remove('is-drop');
    const sessionId = e.dataTransfer?.getData(DRAG_TYPE);
    if (!sessionId) return;
    e.preventDefault();
    const res = await api.spaceMoveSession(sessionId, spaceId);
    if (!res.ok) toast('Impossible de déplacer la session.');
  });
}

// Start a session there, rename, delete: beside the space's name. Delete is offered only on a space with no session in it.
function spaceTools(g, isEmpty) {
  const stop = (fn) => (e) => { e.preventDefault(); e.stopPropagation(); fn(); };
  return el('span', { class: 'space-tools' },
    uiIconButton('+', { label: 'Nouvelle session dans cet espace', tone: 'ghost', size: 'sm', class: 'space-act is-add', 'data-pop-anchor': `new-in-${g.id}`, 'aria-haspopup': 'menu', onclick: (e) => { e.preventDefault(); e.stopPropagation(); S.openNewMenu?.(e.currentTarget, g.isUnassigned ? {} : { space: g.id, spaceLabel: g.label, spaceDir: g.dir }); } }),
    g.isRoot || g.isUnassigned ? '' : uiIconButton('✎', { label: 'Renommer l’espace', tone: 'ghost', size: 'sm', class: 'space-act', onclick: stop(async () => {
      const label = await uiPrompt({ title: 'Renommer l’espace', label: 'Nouveau nom de l’espace', value: g.label, confirm: 'Renommer', note: g.dir ? spaceWhere({ spaceLabel: g.label, spaceDir: g.dir }) : null });
      if (!label || label === g.label) return;
      const res = await api.spaceRename(g.id, label);
      if (!res.ok) toast('Impossible de renommer l’espace.');
    }) }),
    isEmpty && !g.isRoot && !g.isUnassigned ? uiIconButton('✕', { label: 'Supprimer l’espace', tone: 'ghost', size: 'sm', class: 'space-act is-close', onclick: stop(async () => {
      const isSure = await uiConfirm({ title: `Supprimer l’espace « ${g.label} » ?`, text: g.isKept ? 'L’espace ne sera plus gardé. Les terminaux qu’il contient seront fermés.' : 'Les terminaux qu’il contient seront fermés.', confirm: 'Supprimer', tone: 'danger' });
      if (!isSure) return;
      const res = await api.spaceDelete(g.id);
      if (!res.ok) toast('Impossible de supprimer l’espace.');
    }) }) : '');
}

function kindIcon(icon) {
  if (!icon) return '';
  const name = icon === 'sub' ? 'Sous-session' : 'Orchestrateur';
  return el('span', { class: `row-kind is-${icon}`, role: 'img', title: name, 'aria-label': name }, icon === 'sub' ? '↳' : iconNode(icon));
}

function rowNode(r, onSelect, isNested = false, awaiting = 0) {
  const mark = rowMarkOf(sessionKindOf(r, orchestrators()), isNested);
  const badges = [];
  if (r.sameSubjectCount > 1 && !r.unattended) badges.push(uiChip(`×${r.sameSubjectCount}`, { title: `${r.sameSubjectCount} sessions ouvertes sur ${r.subject?.label}` }));
  const title = el('span', { class: mark.isLine ? 'title sub-text' : 'title' }, r.label || r.title);
  const warm = r.keepAlive ? el('span', { class: r.keepAliveWarning ? 'row-warm is-warning' : 'row-warm', role: 'img', title: keepWarmTitle(r), 'aria-label': keepWarmTitle(r) }, iconNode('keepwarm')) : '';
  const needsYou = awaiting ? el('span', { class: 'row-needs-you' }, statusIcon('blocked', awaiting > 1 ? `${awaiting} sous-sessions attendent ta réponse` : '1 sous-session attend ta réponse')) : '';
  const actions = r.sessionId ? el('span', { class: 'row-actions' },
    r.isOutside ? uiIconButton('⚠', { label: OUTSIDE_HINT, tone: 'ghost', size: 'sm', class: 'row-act row-outside', onclick: (e) => { e.stopPropagation(); bringIn(r); } }) : '',
    uiIconButton('⋯', { label: 'Menu de la session', tone: 'ghost', size: 'sm', class: 'row-act', onclick: (e) => { e.stopPropagation(); const box = e.currentTarget.getBoundingClientRect(); sessionMenu({ clientX: box.left, clientY: box.bottom }, { row: r, sessionId: r.sessionId }); } }),
    uiIconButton('✕', { label: 'Fermer la session', tone: 'ghost', size: 'sm', class: 'row-act is-close', title: 'Fermer : elle vérifie d’abord le backlog', onclick: (e) => { e.stopPropagation(); closeAfterCheck(r.sessionId); } })) : '';
  const content = mark.isLine ? [
    quiet(statusIcon(shownStatus(r), waitingText(r))),
    kindIcon(mark.icon),
    warm,
    needsYou,
    el('span', { class: 'sub-word' }, 'Session'),
    title,
    badges.length ? el('span', { class: 'sub-marks' }, ...badges) : '',
    actions,
  ] : [
    quiet(statusIcon(shownStatus(r), waitingText(r))),
    mark.icon || r.keepAlive ? el('span', { class: 'row-name' }, kindIcon(mark.icon), warm, needsYou, title) : title,
    actions,
    el('span', { class: 'row-sub' },
      rowGauges(r),
      (r.label || r.title) !== r.contextTitle && r.contextTitle ? el('span', { class: 'context-title' }, r.contextTitle) : el('span', { class: 'context-title' }),
      r.lastActivityAt ? el('time', { class: 'last-used', datetime: r.lastActivityAt }, lastUsedText(r.lastActivityAt)) : ''),
    badges.length ? el('span', { class: 'meta' }, ...badges) : '',
  ];
  const node = el(
    'div',
    { class: mark.isLine ? 'row is-line' : 'row', role: 'option', draggable: r.sessionId ? 'true' : null, ondragstart: (e) => { e.dataTransfer.setData(DRAG_TYPE, r.sessionId); e.dataTransfer.effectAllowed = 'move'; }, 'aria-selected': String(r.sessionId === S.selected), tabindex: '0', 'data-session': r.sessionId, onmouseenter: (e) => showTip(e.currentTarget, r), onmouseleave: (e) => hideTip(e.currentTarget), onfocus: (e) => showTip(e.currentTarget, r), onblur: (e) => hideTip(e.currentTarget), onclick: (e) => { hideTip(e.currentTarget); onSelect(r.sessionId); }, oncontextmenu: (e) => { if (!r.sessionId) return; e.preventDefault(); sessionMenu(e, { row: r, sessionId: r.sessionId }); } },
    ...content,
    runningFold(r, onSelect),
  );
  if (r.workspace?.id) dropTarget(node, r.workspace.id);
  return node;
}

// A card, what its orchestration adds to it, then the sessions it started, folded under it.
function familyNodes(r, tree, onSelect, rerender, isNested = false) {
  const extras = orchestratorExtras(r, allRows(), rerender);
  const children = tree.childrenOf.get(r) ?? [];
  if (!children.length) return [rowNode(r, onSelect, isNested), ...extras];
  const awaiting = childrenAwaitingDeveloper(children).length;
  const key = `orch:${r.sessionId ?? r.pane}`;
  const hasSelected = children.some((c) => c.sessionId === S.selected);
  const fold = el('details', { class: 'row-children', open: !closedFolds.has(key) || hasSelected || null },
    el('summary', {}, `${children.length} sous-session${children.length > 1 ? 's' : ''}`),
    ...children.flatMap((c) => familyNodes(c, tree, onSelect, rerender, true)));
  fold.addEventListener('toggle', () => { if (fold.open) closedFolds.delete(key); else closedFolds.add(key); rememberUi('closedFolds', [...closedFolds]); });
  return [rowNode(r, onSelect, isNested, awaiting), ...extras, fold];
}

// Which spaces the developer folded, per browser.
function closedSpaces() {
  try { return new Set(JSON.parse(localStorage.getItem('claudar:spaces-closed') ?? '[]')); } catch { return new Set(); }
}
function saveClosedSpace(id, isClosed) {
  const set = closedSpaces();
  if (isClosed) set.add(id); else set.delete(id);
  try { localStorage.setItem('claudar:spaces-closed', JSON.stringify([...set])); } catch {}
}

// Folding the spaces is off unless the developer turns it on in Réglages › Sessions.
const areSpacesFoldable = () => recallUi('spacesFoldable', false) === true;
let menuOnSelect = null;

export function sessionsPanel() {
  return [
    el('p', { class: 'muted settings-lead' }, 'Le menu de gauche range les sessions par espace : le dépôt ou le dossier où elles tournent.'),
    uiCard(el('label', { class: 'ac-switch' },
        el('input', { type: 'checkbox', checked: areSpacesFoldable() || null, onchange: (e) => { rememberUi('spacesFoldable', e.target.checked); if (menuOnSelect) renderMenu(menuOnSelect); } }),
        el('span', {}, 'Pouvoir replier les espaces du menu')), { class: 'ac-card' }),
  ];
}

export function renderMenu(onSelect) {
  menuOnSelect = onSelect;
  const root = document.getElementById('menu');
  const foot = document.getElementById('menu-foot');
  const parts = [];
  if (!S.rows.herdrUp) parts.push(el('div', { class: 'herdr-down' }, 'Terminal indisponible'));
  const all = [...S.rows.attended, ...S.rows.unattended];
  forgetUnheld(orchestrators());
  const held = heldAlone(orchestrators());
  if (!all.length && !held.length) parts.push(el('p', { class: 'muted', style: 'padding:0 8px' }, 'Aucune session ouverte.'));
  const rerender = () => renderMenu(onSelect);
  const tree = familyTreeOf(all, orchestrators());
  const familyOf = (r) => [r, ...(tree.childrenOf.get(r) ?? []).flatMap(familyOf)];
  const closed = closedSpaces();
  const isFoldable = areSpacesFoldable();
  for (const g of groupBySpace(tree.top, S.rows.spaces ?? [], all)) {
    const members = g.rows.flatMap(familyOf);
    const waiting = (status) => members.filter((r) => r.status === status && (status === 'blocked' || !r.waitingOn?.length)).length;
    const heldHere = held.filter((h) => h.workspaceId === g.id);
    const blockedCount = waiting('blocked') + heldHere.length;
    const hasSelected = members.some((r) => r.sessionId === S.selected);
    const isOpen = !isFoldable || !closed.has(g.id) || hasSelected || heldHere.length > 0;
    const details = el('details', { class: `space${isFoldable ? '' : ' is-fixed'}`, open: isOpen || null },
      el('summary', { class: 'section-title space-head', title: g.dir ?? null },
        el('span', { class: 'space-name' }, g.label),
        el('span', { class: 'space-count' }, String(members.length + heldHere.length)),
        spaceTools(g, members.length + heldHere.length === 0),
        blockedCount ? el('span', { class: 'space-flag blocked', title: `${blockedCount} session(s) t'attendent` }, statusIcon('blocked'), String(blockedCount)) : '',
        waiting('done') ? el('span', { class: 'space-flag done', title: `${waiting('done')} session(s) terminée(s)` }, statusIcon('done'), String(waiting('done'))) : ''),
      ...heldHere.map((h) => heldLine({ pane: h.pane, name: h.cwd?.split('/').pop() || g.label }, { rerender })),
      ...g.rows.flatMap((r) => familyNodes(r, tree, onSelect, rerender)));
    if (!g.isUnassigned) dropTarget(details.querySelector('summary'), g.id);
    if (isFoldable) details.addEventListener('toggle', () => saveClosedSpace(g.id, !details.open));
    else details.querySelector('summary').addEventListener('click', (e) => e.preventDefault());
    // Its buttons hold the data they were built from: kept only while that data is the same.
    details.setAttribute('data-sig', signatureOf([members, S.orchestrator, heldHere.map((h) => [h, trustReadOf(h.pane)])]));
    parts.push(details);
  }
  parts.push(uiButton('+ Nouvel espace', { tone: 'ghost', size: 'sm', class: 'space-new', onclick: () => openSpaceCreate() }));
  replaceKeepingFocus(root, parts);
  const t = S.rows.total;
  foot.replaceChildren(el('span', {}, `Depuis minuit : ${formatTokens(t.weighted)} tokens, toutes sessions`), t.unattendedWeighted ? scriptedNode(t.unattendedWeighted, onSelect) : '');
}

// Sessions nobody typed into: their prompts came from a script (cron, a routine, claude --bg) or were
// pasted in by one. Listed on click, so the share of the day they cost is never a mystery.
function scriptedNode(weighted, onSelect) {
  return el('button', { type: 'button', class: 'foot-scripted-btn', title: 'Sessions où personne n’a tapé de message : lancées par un script, un cron ou une routine.', onclick: () => openScripted(onSelect) }, `dont ${formatTokens(weighted)} lancées par des scripts`);
}

// The scripted sessions full screen: what they cost today, space by space, largest first.
function openScripted(onSelect) {
  const rows = [...S.rows.unattended].sort((a, b) => b.weighted - a.weighted);
  const total = rows.reduce((n, r) => n + r.weighted, 0);
  const day = S.rows.total?.weighted || total || 1;
  const max = rows[0]?.weighted || 1;
  const body = readerShell({ glyph: '⏱', title: 'Lancées par des scripts', chips: [`${rows.length} session${rows.length > 1 ? 's' : ''}`, `${formatTokens(total)} tokens depuis minuit`, `${Math.round((total / day) * 100)} % de la journée`] });
  const groups = groupBySpace(rows).map((g) => ({ ...g, weighted: g.rows.reduce((n, r) => n + r.weighted, 0) })).sort((a, b) => b.weighted - a.weighted);
  body.replaceChildren(el('div', { class: 'scripted-view' },
    el('p', { class: 'scripted-why' }, 'Aucun message n’y a été tapé à la main : le premier prompt vient d’un cron, d’une routine ou de ', el('code', {}, 'claude --bg'), '. Elles comptent dans ta limite comme les autres.'),
    el('div', { class: 'scripted-split', title: 'Part de chaque espace dans les tokens des sessions lancées par des scripts' },
      ...groups.map((g, i) => el('i', { class: `c${i % 6}`, style: `flex:${g.weighted || 0.0001}`, title: `${g.label} : ${formatTokens(g.weighted)}` }))),
    ...groups.map((g, gi) => el('section', { class: 'scripted-group' },
      el('h4', {}, el('span', { class: `dot c${gi % 6}` }), g.label, el('span', { class: 'muted' }, `${g.rows.length} · ${formatTokens(g.weighted)}`)),
      el('div', { class: 'scripted-cards' }, ...g.rows.map((r) => el('button', { type: 'button', class: 'scripted-card', onclick: () => { document.getElementById('reader-dialog').close(); onSelect(r.sessionId); } },
        el('span', { class: 'sc-top' }, statusIcon(shownStatus(r), waitingText(r)), el('b', {}, r.label || r.title), el('span', { class: 'sc-tok' }, formatTokens(r.weighted))),
        el('span', { class: 'sc-bar' }, el('i', { style: `width:${Math.max(2, Math.round((r.weighted / max) * 100))}%` })),
        el('span', { class: 'sc-meta' }, STATUS_LABEL[shownStatus(r)] ?? r.status, r.lastActivityAt ? ` · ${lastUsedText(r.lastActivityAt)}` : ''))))))));
}

const isRepetitive = (g) => g.count >= 5 && g.kind === 'title';

async function resume(session, isOrchestrator = false) {
  const res = await api.resume(session.sessionId, isOrchestrator);
  if (!res.ok) return toast(res.data?.message || 'Impossible de reprendre cette session.');
  S.followStarted?.(res);
  if (isOrchestrator) loadOrchestrator().then(() => S.reloadOrchestrators?.());
  document.getElementById('recent-dialog').close();
  toast(res.data.isLive ? 'Session déjà ouverte : son onglet passe au premier plan.' : 'Session reprise dans un nouvel onglet.');
}

// A session taken back by its id, pasted bare or inside a `claude --resume <id>` command.
export async function resumeById(text, field, isOrchestrator = false) {
  const sessionId = sessionIdIn(text);
  if (!sessionId) { field?.focus(); return toast('Ce n\'est pas un id de session (8-4-4-4-12).'); }
  await resume({ sessionId }, isOrchestrator);
}

// Where a session started from a space opens: the space and its folder, as two pills.
export function spaceWhere({ spaceLabel = null, spaceDir = null } = {}) {
  const folder = spaceDir ?? webProfile().workspace;
  return el('p', { class: 'start-where' },
    uiChip(`Espace « ${spaceLabel ?? webProfile().rootSpace} »`, { tone: 'accent' }),
    uiChip(folder, { class: 'where-path', title: folder }));
}

export function resumeIdRow({ onDone = null, check = null } = {}) {
  const asOrchestrator = check ?? orchestratorCheck();
  const field = el('input', { type: 'text', class: 'resume-id-input', placeholder: '8c2f1d3e-… ou claude --resume 8c2f1d3e-…', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Identifiant de la session à reprendre',
    onkeydown: (e) => { if (e.key !== 'Escape') e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); go(); } } });
  const go = async () => { onDone?.(); await resumeById(field.value, field, asOrchestrator.input.checked); };
  return el('div', { class: 'resume-id-row', onclick: (e) => e.stopPropagation() }, el('span', { class: 'field-label resume-id-label' }, 'Reprendre avec un identifiant'), field, uiButton('Reprendre', { tone: 'primary', size: 'sm', onclick: go }), check ? '' : asOrchestrator.node);
}

const RECENT_SORTS = [['latest', 'Plus récentes'], ['project', 'Par projet']];

// Reprendre: the last 30 days, one row per session, latest first or by project.
export function openRecent() {
  const dialog = document.getElementById('recent-dialog');
  let keepRecent = null;
  const check = orchestratorCheck();
  const view = { sortMode: RECENT_SORTS.some(([k]) => k === recallUi('recentSort')) ? recallUi('recentSort') : 'latest', repo: recallUi('recentRepo', ''), check };
  const list = el('div', { class: 'recent-list' });
  const search = el('input', { type: 'search', placeholder: 'Chercher un titre, un ticket, un repo…', value: S.recentQuery, oninput: (e) => { S.recentQuery = e.target.value; keepRecent?.({ query: S.recentQuery }); renderRecentList(list, view); } });
  const sort = el('select', { class: 'bl-sort', title: 'Ordre des sessions', onchange: (e) => { view.sortMode = e.target.value; rememberUi('recentSort', view.sortMode); renderRecentList(list, view); } },
    ...RECENT_SORTS.map(([key, label]) => el('option', { value: key, selected: key === view.sortMode || null }, label)));
  const repoSelect = el('select', { class: 'bl-sort', title: 'Filtrer par repo', onchange: (e) => { view.repo = e.target.value; rememberUi('recentRepo', view.repo); renderRecentList(list, view); } }, el('option', { value: '' }, 'Tous les repos'));
  const fillRepos = () => {
    const counts = repoCounts(S.recent ?? []);
    if (view.repo && !counts.some(([r]) => r === view.repo)) view.repo = '';
    repoSelect.replaceChildren(el('option', { value: '' }, `Tous les repos (${counts.reduce((n, [, c]) => n + c, 0)})`),
      ...counts.map(([repo, n]) => el('option', { value: repo, selected: repo === view.repo || null }, `${repo} (${n})`)));
  };
  const hide = el('label', { class: 'muted' }, el('input', { type: 'checkbox', checked: S.hideRepetitive || null, onchange: (e) => { S.hideRepetitive = e.target.checked; renderRecentList(list, view); } }), ' Masquer les sessions répétitives (scripts)');
  dialog.replaceChildren(el('div', { class: 'recent-dialog' },
    uiWindowHead('Reprendre une session', { class: 'recent-head', onClose: () => dialog.close() }),
    resumeIdRow({ check }),
    check.node,
    el('div', { class: 'recent-tools' }, el('div', { class: 'recent-tools is-row is-three' }, search, repoSelect, sort), hide),
    list));
  S.recent = null;
  list.replaceChildren(skeleton({ count: 6, label: 'Chargement des sessions' }));
  api.recent().then((res) => {
    S.recent = res.ok ? orderRecent(res.data) : [];
    fillRepos();
    if (list.isConnected) renderRecentList(list, view);
  });
  dialog.showModal();
  keepRecent = keepUiWhileOpen(dialog, 'startFlow', { kind: 'recent', query: S.recentQuery });
  search.focus();
}

// One click: the session opens in the profile's start repo and follows its ticket steps.
async function startTicket(t, button, { isOrchestrator, name, space }) {
  button.disabled = true;
  button.textContent = 'Démarrage…';
  const res = await api.startTicket(t.id, { isOrchestrator, title: name?.value.trim() ?? '', space: space?.space ?? '' });
  if (!res.ok) {
    button.disabled = false;
    button.textContent = 'On commence';
    return toast(res.data?.message || `Impossible de démarrer ${t.label}.`);
  }
  S.followStarted?.(res);
  if (isOrchestrator) S.reloadOrchestrators?.();
  document.getElementById('recent-dialog').close();
  toast(`${t.label} : session lancée. Elle lit le ticket et prépare le travail.`);
}
// « Depuis un ticket »: only the tickets, a search, and the session starts on one click.
export function openTicketPicker({ query: startQuery = '', space = {} } = {}) {
  const dialog = document.getElementById('recent-dialog');
  const list = el('div', { class: 'recent-list' });
  const check = orchestratorCheck();
  const name = el('input', { class: 'ui-field', 'aria-label': 'Nom de la session', placeholder: 'Nom de la session (optionnel, le ticket par défaut)' });
  let isAll = recallUi('ticketAll', false);
  let query = startQuery;
  let keepTicket = null;
  const sources = webProfile().ticketSources ?? [];
  const rerender = () => renderTickets(list, query, { check, name, space, status: statusSelect.value, isSprintOnly: !sprintLabel.hidden && sprintBox.checked, isMineOnly: !mineLabel.hidden && mineBox.checked });
  const search = el('input', { type: 'search', placeholder: 'Chercher une clé, un titre, un statut…', value: query, oninput: (e) => { query = e.target.value; keepTicket?.({ query }); rerender(); } });
  const statusSelect = el('select', { class: 'bl-sort', title: 'Filtrer par statut', onchange: () => { rememberUi('ticketStatus', statusSelect.value); rerender(); } }, el('option', { value: '' }, 'Tous les statuts'));
  const filterBox = (key) => {
    const box = el('input', { type: 'checkbox', checked: recallUi(key, false) || null, onchange: () => { rememberUi(key, box.checked); rerender(); } });
    return box;
  };
  const mineBox = filterBox('ticketMineOnly');
  const sprintBox = filterBox('ticketSprintOnly');
  const mineLabel = el('label', { class: 'tk-filter' }, mineBox, 'Assignés à moi');
  const sprintLabel = el('label', { class: 'tk-filter' }, sprintBox, 'Sprint en cours');
  mineLabel.hidden = !sources.some((s) => s !== 'jira');
  sprintLabel.hidden = true;
  // The statuses come from the tickets, one group per source in workflow order, each with its count.
  const fillStatuses = (tickets) => {
    const order = { indeterminate: 0, new: 1 };
    const wanted = recallUi('ticketStatus', '');
    const groups = sources.map((source) => {
      const counts = new Map();
      for (const t of tickets.filter((x) => x.source === source).sort((a, b) => (order[a.statusCategory] ?? 2) - (order[b.statusCategory] ?? 2))) counts.set(t.status, (counts.get(t.status) ?? 0) + 1);
      return el('optgroup', { label: sourceNamesOf([source]) }, ...[...counts].map(([status, n]) => { const value = `${source}|${status}`; return el('option', { value, selected: value === wanted || null }, `${status} (${n})`); }));
    }).filter((g) => g.children.length);
    statusSelect.replaceChildren(el('option', { value: '' }, `Tous les statuts (${tickets.length})`), ...groups);
  };
  const load = async () => {
    S.tickets = null;
    renderTickets(list);
    const res = await api.tickets(isAll);
    S.tickets = res.ok ? res.data : { sources: [], tickets: [], isLost: true };
    fillStatuses(S.tickets.tickets);
    sprintLabel.hidden = !S.tickets.tickets.some((t) => t.sprint);
    if (list.isConnected) rerender();
  };
  const allBox = el('input', { type: 'checkbox', checked: isAll || null, onchange: () => { isAll = allBox.checked; rememberUi('ticketAll', isAll); load(); } });
  const allSwitch = el('label', { class: 'tk-filter' }, allBox, 'Tickets terminés');
  dialog.replaceChildren(el('div', { class: 'recent-dialog' },
    uiWindowHead('Démarrer depuis un ticket', { class: 'recent-head', onClose: () => dialog.close() }),
    el('p', { class: 'muted' }, `Les tickets de ${sourceNamesOf(sources)}. La session lit le ticket et suit les étapes de départ du profil.`),
    spaceWhere(space),
    el('label', { class: 'field-label' }, 'Nom', name),
    el('div', { class: 'recent-tools is-row is-tickets' }, search, statusSelect, el('span', { class: 'tk-filters' }, mineLabel, sprintLabel, allSwitch)),
    check.node,
    list));
  if (!S.recent) api.recent().then((recent) => { if (recent.ok) S.recent = orderRecent(recent.data); if (list.isConnected && S.tickets) rerender(); });
  load();
  dialog.showModal();
  keepTicket = keepUiWhileOpen(dialog, 'startFlow', { kind: 'ticket', query });
  search.focus();
}

// The tickets tab: each open ticket, its sessions in the journal when it has some, and « On commence ».
function renderTickets(list, query = '', filters = {}) {
  const data = S.tickets;
  if (!data) return list.replaceChildren(skeleton({ count: 6, label: 'Lecture des tickets' }));
  if (data.isLost) return list.replaceChildren(el('p', { class: 'muted' }, 'Claudar ne répond pas.'));
  const notes = data.sources.map(sourceNoteOf).filter(Boolean).map((note) => el('p', { class: 'muted' }, note));
  const say = (node) => list.replaceChildren(...notes, node);
  if (!data.tickets.length) return data.sources.some((s) => s.isAvailable) ? say(uiEmpty('Aucun ticket ouvert.')) : list.replaceChildren(...notes);
  const shown = filterTickets(data.tickets, { ...filters, query });
  if (!shown.length) return say(el('p', { class: 'muted' }, query.trim() ? `Aucun ticket ne contient « ${query.trim()} ».` : 'Aucun ticket pour ces filtres.'));
  list.replaceChildren(...notes, ...uiPager(shown, { key: 'tickets', render: (t) => {
    const g = ticketGroupOf(S.recent ?? [], t);
    const latest = g?.sessions?.[0];
    return el('article', { class: `ticket-row${t.isStarted ? ' started' : ''}` },
      el('div', { class: 'ticket-main' },
        el('a', { class: 'ticket-key', href: t.url, target: '_blank', rel: 'noopener' }, t.label),
        el('span', { class: 'ticket-summary', title: t.title }, t.title),
        el('span', { class: 'ticket-meta' }, uiChip(t.status, { tone: t.isStarted ? 'ok' : 'neutral' }), t.sprint ? uiChip(t.sprint, { tone: 'accent' }) : '', el('span', {}, t.type), t.updatedAt ? el('span', {}, `modifié ${relativeTime(t.updatedAt)}`) : '', el('span', {}, g ? `${g.count} session${g.count > 1 ? 's' : ''} au journal` : 'aucune session au journal'))),
      el('div', { class: 'ticket-actions' },
        latest ? uiButton(latest.isLive ? 'Ouvrir' : 'Reprendre', { size: 'sm', onclick: () => resume(latest, filters.check?.input.checked) }) : '',
        uiButton('On commence', { tone: 'primary', size: 'sm', title: 'Lance une session : elle lit le ticket et suit les étapes de départ du profil', onclick: (e) => startTicket(t, e.currentTarget, { isOrchestrator: filters.check?.input.checked, name: filters.name, space: filters.space }) })));
  } }));
}

function renderRecentList(list, { sortMode, repo, check }) {
  if (!S.recent) return;
  const q = S.recentQuery.trim().toLowerCase();
  const kept = S.recent.filter((g) => !S.hideRepetitive || !isRepetitive(g));
  const matches = (s) => (!repo || s.repo === repo) && (!q || `${s.title ?? ''} ${s.repo ?? ''} ${s.branch ?? ''} ${s.ticket ?? ''} ${s.subject ?? ''} ${(s.summary ?? []).join(' ')} ${s.sessionId}`.toLowerCase().includes(q));
  const sections = recentView(kept, sortMode).map((g) => ({ ...g, sessions: g.sessions.filter(matches) })).filter((g) => g.sessions.length);
  if (!sections.length) return list.replaceChildren(el('p', { class: 'muted' }, q ? `Aucune session ne contient « ${S.recentQuery.trim()} ».` : repo ? `Aucune session dans ${repo}.` : 'Aucune session dans les 30 derniers jours.'));
  const kindOf = { todo: 'backlog', ticket: 'ticket', branch: 'branche' };
  const bulletsOf = (s) => (s.summary ?? []).filter((b) => !s.title?.startsWith(b.replace(/…$/, '')));
  const sessionNode = (s) =>
    el(
      'div',
      { class: 'session', oncontextmenu: (e) => { e.preventDefault(); sessionMenu(e, { sessionId: s.sessionId, isLive: s.isLive, onResume: () => resume(s, check.input.checked) }); } },
      el('span', { class: 's-title', title: sessionHeading(s) }, sessionHeading(s)),
      uiButton(s.isLive ? 'Ouvrir' : 'Reprendre', { size: 'sm', onclick: () => resume(s, check.input.checked) }),
      bulletsOf(s).length ? el('ul', { class: 's-summary' }, ...bulletsOf(s).map((b) => el('li', {}, el('span', { title: b }, b)))) : '',
      el('span', { class: 's-meta' }, [relativeTime(s.lastAt), sortMode === 'project' ? null : s.repo, s.branch && s.branch !== 'main' ? s.branch : null, s.subject && s.subjectKind !== 'ticket' ? `${kindOf[s.subjectKind] ?? ''} ${s.subject}`.trim() : null, s.ticket, s.prompts == null ? null : `${s.prompts} prompt${s.prompts > 1 ? 's' : ''}`, s.isLive ? 'ouverte' : null].filter(Boolean).join(' · ')),
    );
  const LIMIT = 150;
  let left = LIMIT;
  const nodes = sections.map((g) => {
    const rows = g.sessions.slice(0, Math.max(0, left)).map((s) => el('div', { class: 'group single' }, sessionNode(s)));
    left -= rows.length;
    if (sortMode !== 'project') return el('div', { class: 'recent-flat' }, ...rows);
    return el('section', { class: 'recent-project' }, el('h4', { class: 'bl-name' }, g.label ?? 'sans repo', el('span', { class: 'bl-count' }, String(g.sessions.length))), ...rows);
  });
  const total = sections.reduce((n, g) => n + g.sessions.length, 0);
  list.replaceChildren(...nodes, total > LIMIT ? el('p', { class: 'muted', style: 'padding:8px' }, `${total - LIMIT} sessions de plus : affine la recherche.`) : '');
}

export function moveSelection(delta, onSelect) {
  const rows = allRows();
  if (!rows.length) return;
  const at = rows.findIndex((r) => r.sessionId === S.selected);
  const next = rows[(at + delta + rows.length) % rows.length];
  onSelect(next.sessionId);
}
