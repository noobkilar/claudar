import { rememberUi, recallUi } from './uistate.js';
import { explainCall, needsExplaining } from './explain.js';
import { uiLocale, currentLanguage, isForeignText } from './i18n.js';
import { imagesOfEntry, thumbs, fileChips, openImageUrl } from './images.js';
import { toolBody, toolResultNode } from './tools.js';
import { showTranslated } from './translate.js';
import { openTerminal } from './terminal.js';
import { renderBlocked } from './blocked.js';
import { S, el, api, selectedRow, toast, skeleton } from './api.js';
import { markdown, durationText, wordsOf, locate, escapeHtml, messageTypeOf, displayModeOf, workingActivity, turnSteps, sideOf, settlePending, messageTypeInfo, withoutImagePaths, linkedText, promptIsMarkdown, fileNamesIn, answerOf, formatTokens, ansiNodes, compactSummaryOf, toolHeadline, toolVerb } from './format.js';
import { uiButton, uiChip, uiWindowHead, uiEmpty, uiPager } from './ui.js';
import { patchChildren } from './keeptyped.js';
import { notifyDesktop } from './notices.js';

const toolNodes = new Map();
const toolResults = new Map();
// The last ! command shown: its output, recorded as the next entry, lands in the same card.
let lastShellNode = null;
let turnStartIndex = 0;

const shownSessionId = () => S.subagent?.sessionId ?? S.previous?.sessionId ?? S.selected;

// An Agent call unfolds into the subagent's own thread, refreshed while it works.
function attachSubThread(node, toolUseId) {
  const sessionId = shownSessionId();
  const thread = el('div', { class: 'sub-thread' }, skeleton({ kind: 'lines', count: 3, label: 'Chargement du fil du sous-agent' }));
  const details = node.tagName === 'DETAILS' ? node : null;
  let timer = null;
  const load = async () => {
    const res = await api.subagentOfCall(sessionId, toolUseId);
    if (!res.ok) {
      thread.replaceChildren(el('p', { class: 'muted' }, 'Le fil de ce sous-agent n’est pas encore écrit.'));
      return;
    }
    // Its first prompt is the brief, already shown in the Délègue card above.
    const firstPrompt = res.data.entries.findIndex((x) => x.kind === 'prompt');
    const entries = res.data.entries.filter((x, i) => x.kind !== 'tool_result' && i !== firstPrompt);
    const nodes = entries.map((x) => {
      const n = entryNode(x);
      if (n && x.kind === 'reply') showTranslated(n, x.text, (t) => [el('div', { html: markdown(t) })]);
      return n;
    }).filter(Boolean);
    const head = el('div', { class: 'sub-head' }, `${res.data.meta?.agentType ?? 'Agent'}${res.data.meta?.model ? ` · ${res.data.meta.model}` : ''} · ${res.data.meta?.finished ? 'terminé' : 'en cours…'}`);
    if (res.data.id) head.append(uiButton('Ouvrir le fil', { size: 'sm', class: 'sub-open', onclick: (e) => { e.preventDefault(); openSubagent({ id: res.data.id, meta: res.data.meta }, sessionId); } }));
    thread.replaceChildren(head, ...nodes);
    clearTimeout(timer);
    if (!res.data.meta?.finished && (!details || details.open) && thread.isConnected) timer = setTimeout(load, 3000);
  };
  if (details) {
    details.append(thread);
    details.addEventListener('toggle', () => { if (details.open) load(); else clearTimeout(timer); });
  } else {
    node.append(thread);
    queueMicrotask(load);
  }
}

// Agent and Task always run a subagent. A Skill loads into the session itself unless it forks,
// so its thread is attached only once the transcript shows one exists.
const SPAWNS_SUBAGENT = /^(Agent|Task)$/;

function attachSubThreadIfAny(node, toolUseId) {
  const sessionId = shownSessionId();
  api.subagentOfCall(sessionId, toolUseId).then((res) => {
    if (res.ok && node.isConnected && shownSessionId() === sessionId) attachSubThread(node, toolUseId);
  }).catch(() => {});
}

const promptNodes = (e) => (promptIsMarkdown(e) ? [el('div', { class: 'reply prompt-md', html: markdown(withoutImagePaths(e.text)) })] : linkedText(withoutImagePaths(e.text)));

function entryNode(e) {
  if (e.kind === 'shell_output') {
    if (!lastShellNode) return null;
    lastShellNode.classList.remove('running');
    lastShellNode.querySelector('.shell-state').textContent = e.stderr && !e.stdout ? 'terminée, avec une erreur' : 'terminée';
    const out = [e.stdout, e.stderr].filter(Boolean).join('\n');
    if (out) lastShellNode.append(el('pre', { class: `shell-out${e.stderr ? ' has-stderr' : ''}` }, out));
    else lastShellNode.append(uiEmpty('Aucune sortie.', { class: 'shell-empty' }));
    lastShellNode = null;
    return null;
  }
  if (e.kind === 'tool_result') {
    if (e.isError) toolNodes.get(e.id)?.classList.add('error');
    toolResults.set(e.id, e);
    const body = toolNodes.get(e.id)?.querySelector('.tool-body');
    if (body && !body.querySelector('.tool-result')) body.append(toolResultNode(e, openLocalAt));
    return null;
  }
  const type = messageTypeOf(e);
  const mode = displayModeOf(S.display, type);
  if (mode === 'hidden') return null;
  const node = typedNode(e, mode, type);
  if (!node) return null;
  node.classList.add(`t-${type}`);
  if (e.kind !== 'tool') node.classList.add(`side-${sideOf(e.kind)}`);
  if (e.at && e.kind !== 'tool') node.append(el('time', { class: 'msg-at', datetime: e.at }, messageTime(e.at)));
  return node;
}

// Today's messages say the hour; older ones the day too.
function messageTime(iso) {
  const at = new Date(iso);
  const isToday = at.toDateString() === new Date().toDateString();
  return at.toLocaleString(uiLocale(), isToday ? { hour: '2-digit', minute: '2-digit' } : { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

const questionNodes = new Map();

function markAnswered(card, answers) {
  card.classList.add('answered');
  card.querySelectorAll('.ask-one').forEach((one, i) => {
    const picked = answerOf(card.questions[i], answers);
    if (!picked) return;
    one.querySelectorAll('.opt').forEach((o) => o.classList.toggle('chosen', picked.chosen.includes(o.dataset.option)));
    if (picked.typed) one.querySelector('.ask-options').append(el('span', { class: 'opt chosen typed' }, picked.typed));
    if (picked.notes) one.append(el('div', { class: 'ask-note' }, picked.notes));
  });
}

// The type's icon, explained on hover.
function icon(type) {
  const info = messageTypeInfo(type);
  return el('span', { class: 'type-icon', title: `${info.label} : ${info.hint}`, 'aria-label': info.label }, info.icon);
}

function typedNode(e, mode, type) {
  switch (e.kind) {
    case 'prompt':
      return el('div', { class: `entry msg-bubble prompt${e.isPasted ? ' pasted' : ''}` }, e.isPasted ? el('span', { class: 'msg-bubble-tag' }, 'collé') : '', ...promptNodes(e), thumbs(imagesOfEntry(e)), fileChips(fileNamesIn(e.text)));
    case 'command':
      return el('div', { class: 'entry msg-bubble command' }, e.text);
    case 'command_output':
      return el('pre', { class: `entry command-output${e.isError ? ' is-error' : ''}` }, ...ansiNodes(e.text, el));
    case 'shell':
      lastShellNode = el('div', { class: 'entry shell-run running' },
        el('div', { class: 'shell-head' }, el('span', { class: 'shell-tag' }, 'Commande shell'), el('span', { class: 'shell-state' }, 'en cours…')),
        el('code', { class: 'shell-cmd' }, `$ ${e.text}`));
      return lastShellNode;
    case 'reply':
      return el('div', { class: 'entry reply', html: markdown(e.text) });
    case 'thinking':
      // Shown means shown: no toggle. Only the folded mode gets the fold.
      if (mode === 'open') return el('div', { class: 'entry thinking shown' }, el('div', { class: 'claude-bubble' }, el('div', { class: 'cb-head' }, icon(type), 'Réflexion'), el('div', { class: 'thinking-text', html: markdown(e.text) })));
      return el('details', { class: 'entry thinking' }, el('summary', {}, icon(type), 'Réflexion'), el('div', { class: 'thinking-text', html: markdown(e.text) }));
    case 'tool': {
      const line = toolHeadline(e.name, e.input ?? {});
      const what = line.what || e.summary.split('\n')[0];
      const head = [el('span', { class: 'act-dot', 'aria-hidden': 'true' }), actionNode(e.name, e.input ?? {})];
      const isImageRead = /^(Read|NotebookRead)$/.test(e.name) && IMAGE_FILE.test(String(e.input?.file_path ?? e.summary ?? ''));
      const tail = isImageRead ? [el('span', { class: 'act-what is-code', title: what }, what.slice(0, 160)), filePreview(e)] : [el('span', { class: `act-what${line.isCode ? ' is-code' : ''}`, title: what }, what.slice(0, 160)), line.where ? el('span', { class: 'act-where' }, line.where) : '', filePreview(e)];
      const body = () => (e.input ? toolBody(e, toolResults.get(e.id), openLocalAt) : el('pre', {}, e.summary));
      // A call the page can only show as its arguments reads as one sentence instead; the arguments stay in the body.
      let lineNode = null;
      let shownLine = [...head, ...tail];
      if (needsExplaining(e.name, e.input)) {
        const raw = shownLine;
        const sentence = explainCall(e.name, e.input ?? {}, (text) => lineNode?.replaceChildren(...(text ? explainedLine(e, text) : raw)));
        shownLine = explainedLine(e, sentence ?? null);
      }
      lineNode = mode === 'open' ? el('div', { class: 'act-head' }, ...shownLine) : el('summary', {}, ...shownLine);
      const node = mode === 'open'
        ? el('div', { class: 'act shown' }, el('div', { class: 'claude-bubble' }, lineNode, body()))
        : el('details', { class: 'act' }, lineNode);
      // The body is built on first open: a long session has hundreds of these.
      if (mode !== 'open') node.addEventListener('toggle', () => { if (node.open && !node.querySelector('.tool-body, :scope > pre')) node.append(body()); });
      if (isImageRead) node.title = String(e.input?.file_path ?? e.summary);
      if (e.id) { toolNodes.set(e.id, node); node.dataset.toolId = e.id; }
      if (type === 'tool_agent' && e.id) {
        if (SPAWNS_SUBAGENT.test(e.name)) {
          attachSubThread(node, e.id);
          // The title is too short to tell its language: it follows its brief's.
          const what = lineNode.querySelector('.act-what');
          if (what && isForeignText(String(e.input?.prompt ?? ''), currentLanguage())) showTranslated(what, what.textContent, (t) => [t], { isForced: true });
        }
        else attachSubThreadIfAny(node, e.id);
      }
      return node;
    }
    case 'question': {
      const node = el('div', { class: 'entry ask', 'data-tool-use-id': e.toolUseId ?? '' }, ...e.questions.map((q, qi) => el('div', { class: 'ask-one', 'data-q': String(qi) },
        el('div', { class: 'ask-head' }, icon(type), q.header || 'Question'),
        el('div', { class: 'ask-text' }, q.text),
        el('div', { class: 'ask-options' }, ...q.options.map((o, oi) => el('span', { class: 'opt', 'data-option': o, 'data-o': String(oi + 1) }, o))))));
      node.questions = e.questions;
      if (e.toolUseId) questionNodes.set(e.toolUseId, node);
      return node;
    }
    case 'answer': {
      // The answer marks its question's card; it stands alone only when that card is not on screen.
      const card = questionNodes.get(e.toolUseId);
      if (card?.isConnected) {
        markAnswered(card, e.answers);
        return null;
      }
      return el('div', { class: 'entry picked' }, ...e.answers.map((a) => el('span', { class: 'opt chosen', title: a.header }, a.choice, a.notes ? el('span', { class: 'opt-note' }, a.notes) : '')));
    }
    case 'interrupt':
      return el('div', { class: 'entry mark interrupt' }, el('span', {}, icon(type), 'Interrompu'));
    case 'compact':
      return el('div', { class: 'entry mark compact' }, el('span', {}, icon(type), `Contexte compacté${e.trigger === 'manual' ? ' (/compact)' : ' automatiquement'}${e.preTokens ? ` · ${formatTokens(e.preTokens)} tokens résumés` : ''}`));
    case 'compact_summary':
    {
      const summary = compactSummaryOf(e.text);
      return el('button', { type: 'button', class: 'entry compact-summary', title: 'Lire le résumé en plein écran', onclick: () => openCompactSummary(summary) },
        el('span', { class: 'cs-mark', 'aria-hidden': 'true' }, '↺'),
        el('span', { class: 'cs-title' }, 'Claude repart de ce résumé'),
        el('span', { class: 'cs-meta' }, `${summary.sections.length ? `${summary.sections.length} sections · ` : ''}${summary.words} mots`, el('span', { class: 'cs-full', 'aria-hidden': 'true' }, '⤢')),
        summary.sections.length ? el('span', { class: 'cs-chips' }, ...summary.sections.map((s) => uiChip(s))) : '');
    }
    case 'turn':
      return el('div', { class: 'entry mark turn' }, el('span', {}, icon(type), `Tour terminé en ${durationText(e.ms)}`));
    default:
      return null;
  }
}

function compactNotice(e) {
  const title = selectedRow()?.title ?? 'Session';
  toast(`${title} : contexte compacté${e.preTokens ? ` (${formatTokens(e.preTokens)} tokens)` : ''}. Claude repart d’un résumé.`);
  notifyDesktop({ id: `compacted-${S.selected}-${e.at}`, title: 'Contexte compacté', text: title, key: `compacted-${S.selected}` });
}

// « Appelle Atlassian › getJiraIssue », « Lit », « Cherche dans le code »: the action in the family
// colour, the raw tool name on hover.
function explainedLine(e, text) {
  return [el('span', { class: 'act-dot', 'aria-hidden': 'true' }),
    el('span', { class: `act-what act-explained${text ? '' : ' is-pending'}`, title: shortToolName(e.name) }, text ?? `${toolVerb(e.name, e.input ?? {})}…`)];
}

function actionNode(name, input) {
  const mcp = name.match(/^mcp__(?:claude_ai_)?(.+?)__(.+)$/);
  return el('span', { class: 'act-name', title: name }, toolVerb(name, input), mcp ? el('span', { class: 'act-sep' }, '›') : '', mcp ? el('span', { class: 'act-server' }, mcp[2]) : '');
}

const localUrl = (path) => `/local?path=${encodeURIComponent(path)}&secret=${encodeURIComponent(window.CLAUDAR_SECRET)}`;
const IMAGE_FILE = /\.(png|jpe?g|gif|webp|svg)$/i;

// A file Claude read gets a thumbnail; a click shows the real thing (the image, or the text).
function filePreview(e) {
  if (!/^(Read|NotebookRead)$/.test(e.name) || !e.summary?.startsWith('/')) return '';
  const path = e.summary.split('\n')[0];
  const name = path.split('/').pop();
  const open = (ev) => { ev.preventDefault(); ev.stopPropagation(); openLocal(path); };
  if (IMAGE_FILE.test(path)) return el('button', { type: 'button', class: 'act-thumb', title: `Voir ${name}`, onclick: open }, el('img', { src: localUrl(path), alt: name, loading: 'lazy', 'data-lightbox': localUrl(path), 'data-label': name, onerror: (x) => x.currentTarget.closest('.act-thumb')?.remove() }));
  return el('button', { type: 'button', class: 'act-thumb is-file', title: `Lire ${name}`, onclick: open }, el('span', { 'aria-hidden': 'true' }, '¶'), el('span', {}, name.split('.').pop()?.slice(0, 4) ?? ''));
}

const openLocalAt = (path) => openLocal(path);

async function openLocal(path) {
  const name = path.split('/').pop();
  if (IMAGE_FILE.test(path)) return openImageUrl(localUrl(path), name);
  const body = readerShell({ glyph: '¶', title: name, chips: [path.replace(/^\/home\/[^/]+/, '~')] });
  const res = await fetch(localUrl(path));
  const data = res.ok ? await res.json() : null;
  if (!data?.text && data?.text !== '') return body.replaceChildren(el('p', { class: 'reader-loading' }, res.status === 403 ? 'Ce fichier n’est pas montré : hors des dossiers permis, ou il ressemble à un secret.' : 'Fichier introuvable : il a peut-être été déplacé ou supprimé.'));
  body.replaceChildren(/\.md$/i.test(name) ? el('article', { class: 'reader-doc md', html: markdown(data.text) }) : el('pre', { class: 'reader-doc local-text' }, data.text));
}

function shortToolName(name = '') {
  const m = name.match(/^mcp__(?:claude_ai_)?(.+?)__(.+)$/);
  return m ? `${m[1].replace(/_MCP$/, '').replace(/_/g, ' ')} › ${m[2]}` : name;
}

// Consecutive tool calls share one work trail; the first of Claude's messages after yours carries
// its mark. Used by the full render and by each append, so both build the same page.
function place(box, node, before) {
  const prev = before ? before.previousElementSibling : box.lastElementChild;
  if (node.classList.contains('act')) {
    if (prev?.classList.contains('trail')) return void prev.append(node);
    const trail = el('div', { class: 'trail side-claude' }, node);
    return place(box, trail, before);
  }
  if (node.classList.contains('side-claude') && !prev?.classList.contains('side-claude')) node.classList.add('run-start');
  box.insertBefore(node, before ?? null);
}

// A button back to the latest message, shown while the developer reads further up.
export function setupJumpToPresent() {
  const box = document.getElementById('conversation');
  const button = el('button', { type: 'button', class: 'jump-present', hidden: true, onclick: () => box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' }) }, '↓ Retour au présent');
  box.after(button);
  const update = () => { button.hidden = box.scrollHeight - box.scrollTop - box.clientHeight < 400; };
  box.addEventListener('scroll', update, { passive: true });
  new MutationObserver(update).observe(box, { childList: true });
}

function isNearBottom(box) {
  return box.scrollHeight - box.scrollTop - box.clientHeight < 120;
}

// False until the server has said which sessions are open.
export const hasNoSession = () => S.isRowsRead === true && !S.rows.attended.length && !S.rows.unattended.length;

const firstSession = () => uiEmpty('Aucune session ouverte. Démarre la première ici, ou avec le « + » d’un espace dans le menu des sessions.', {
  tag: 'div', class: 'empty first-session',
  action: uiButton('Démarrer une session', { tone: 'primary', 'data-pop-anchor': 'first-session', 'aria-haspopup': 'menu', onclick: (e) => S.openNewMenu?.(e.currentTarget, {}) }),
});

export function renderConversation() {
  const box = document.getElementById('conversation');
  toolNodes.clear();
  toolResults.clear();
  lastShellNode = null;
  questionNodes.clear();
  if (!S.session) {
    if (hasNoSession()) box.replaceChildren(firstSession());
    else box.replaceChildren(S.selected ? el('div', { class: 'conv-skel' }, skeleton({ kind: 'lines', count: 6, label: 'Chargement de la conversation' })) : el('p', { class: 'empty' }, 'Choisis une session dans la liste.'));
    return;
  }
  box.replaceChildren();
  if (S.previous) return renderPrevious(box);
  // One at a time: an answer looks for its question's card already on the page.
  for (const e of S.session.entries) {
    const node = entryNode(e);
    if (node) place(box, node, null);
  }
  if (!box.children.length) box.append(uiEmpty('Pas encore de conversation : le transcript apparaîtra au premier message.', { class: 'empty' }));
  showClearedLine(box);
  box.append(el('div', { id: 'pending-slot' }), el('div', { id: 'working-slot' }), el('div', { id: 'blocked-slot' }));
  if (S.subagent) box.append(el('p', { class: 'sub-readonly' }, S.subagent.isRunning ? 'Fil du sous-agent, en direct. On ne lui écrit pas : il répond à sa session.' : 'Fil du sous-agent, terminé. On ne lui écrit pas : il a répondu à sa session.'));
  const pending = S.pending[S.selected] ?? [];
  if (pending.length) {
    const since = Math.min(...pending.map((p) => p.at)) - 5000;
    S.pending[S.selected] = settlePending(pending, S.session.entries.filter((e) => Date.parse(e.at) >= since));
  }
  renderPending();
  renderWorking();
  turnStartIndex = lastTurnStart();
  box.style.scrollBehavior = 'auto';
  box.scrollTop = box.scrollHeight;
  box.style.scrollBehavior = '';
  highlightReading();
}

function showClearedLine(box) {
  if (S.subagent || !S.session.clearedFrom?.length || box.querySelector('.mark.cleared')) return;
  box.prepend(el('div', { class: 'entry mark cleared' }, el('button', { type: 'button', onclick: openPrevious }, 'Conversation effacée · voir la précédente')));
}

async function openPrevious() {
  const sessionId = S.selected;
  const res = await api.previousSession(sessionId);
  if (sessionId !== S.selected || S.subagent) return;
  if (!res.ok) return toast('La conversation précédente est introuvable.');
  S.previous = res.data;
  renderConversation();
}

// A closed session of an orchestrator, read in place of the selected one.
S.openPast = async ({ sessionId, title }) => {
  const selected = S.selected;
  const res = await api.pastSession(sessionId);
  if (selected !== S.selected) return;
  if (!res.ok) return toast('La conversation de cette session est introuvable.');
  S.leaveSubagent?.();
  S.previous = { ...res.data, closedTitle: title };
  renderConversation();
  S.redrawView?.();
};

function closePrevious() {
  S.previous = null;
  renderConversation();
  S.redrawView?.();
  renderBlocked();
}

function renderPrevious(box) {
  box.append(uiButton('← Revenir à la session', { size: 'sm', class: 'previous-back', onclick: closePrevious }));
  for (const e of S.previous.entries) {
    const node = entryNode(e);
    if (node) place(box, node, null);
  }
  const { closedTitle } = S.previous;
  box.append(el('p', { class: 'sub-readonly' }, closedTitle ? `Session fermée « ${closedTitle} », en lecture seule. Ce que tu écris part à la session sélectionnée.` : 'Conversation précédente, en lecture seule. Ce que tu écris part à la session actuelle.'));
  box.style.scrollBehavior = 'auto';
  box.scrollTop = box.scrollHeight;
  box.style.scrollBehavior = '';
}

function lastTurnStart() {
  const entries = S.session?.entries ?? [];
  for (let i = entries.length - 1; i >= 0; i--) if (entries[i].kind === 'prompt' || entries[i].kind === 'command') return i;
  return 0;
}

export function appendEntries(entries) {
  const box = document.getElementById('conversation');
  if (!S.session || S.previous) return;
  const stick = isNearBottom(box);
  const slot = document.getElementById('pending-slot');
  if (box.querySelector('.empty')) box.querySelector('.empty').remove();
  showClearedLine(box);
  for (const e of entries) {
    const node = entryNode(e);
    if (node) place(box, node, slot);
    if (e.kind === 'compact') compactNotice(e);
  }
  turnStartIndex = lastTurnStart();
  if (S.pending[S.selected]?.length) S.pending[S.selected] = settlePending(S.pending[S.selected], entries);
  renderPending();
  renderWorking();
  if (stick) box.scrollTop = box.scrollHeight;
}

// Long enough for a resting session to write the message it was given.
const LOST_AFTER_MS = 30_000;
let lostTimer = null;
const DRAFT_REFRESH_MS = 3000;
const terminalDrafts = new Map();
let draftTimer = null;

// Terminal typing sends no event: while messages wait on it, the prompt box is read again.
function watchTerminalDraft(sessionId) {
  if (draftTimer) return;
  const read = async () => {
    const res = await api.screen(sessionId);
    const draft = res.ok ? res.data.draft ?? null : null;
    const isNew = draft !== (terminalDrafts.get(sessionId) ?? null);
    terminalDrafts.set(sessionId, draft);
    draftTimer = setTimeout(() => { draftTimer = null; renderPending(); }, DRAFT_REFRESH_MS);
    if (isNew) renderPending();
  };
  draftTimer = setTimeout(read, 0);
}

function draftNotice(sessionId, draft) {
  const act = (action) => async () => {
    const res = await api.draft(sessionId, action, draft);
    terminalDrafts.delete(sessionId);
    if (!res.ok) toast(res.data?.code === 'draft_changed' ? 'Le texte du terminal a changé : relis-le avant d’agir.' : 'Le texte est resté dans le terminal.');
    renderPending();
  };
  return el('div', { class: 'entry msg-bubble prompt pending side-me held held-draft' },
    el('span', { class: 'msg-bubble-tag' }, 'Ce texte, resté dans le terminal, retient tes messages'),
    el('div', { class: 'held-draft-text' }, draft),
    el('span', { class: 'held-actions' },
      uiButton('Envoyer', { size: 'sm', title: 'Envoie ce texte : tes messages partent après la réponse', onclick: act('send') }),
      uiButton('Effacer', { size: 'sm', title: 'Vide la zone de saisie : tes messages partent tout de suite', onclick: act('clear') })));
}

// What was sent from the page and is not in the transcript yet: Claude Code holds a message typed
// while it works until the current step ends.
export function renderPending() {
  if (S.subagent) return document.getElementById('pending-slot')?.replaceChildren();
  const slot = document.getElementById('pending-slot');
  if (!slot) return;
  const pending = S.pending[S.selected] ?? [];
  const act = (p, action) => () => document.dispatchEvent(new CustomEvent('claudar:held', { detail: { sessionId: S.selected, item: p, action } }));
  // At rest and still held: a Claude Code panel or text typed in the terminal holds the prompt.
  const row = selectedRow();
  // Claudar's own compaction runs first on a cold session: the row shows it at rest meanwhile.
  const isCompacting = Boolean(row?.compacting);
  const isTerminalBusy = !isCompacting && ['idle', 'done'].includes(row?.status);
  const heldTag = isCompacting ? 'en file : compaction du contexte d’abord, le message part juste après'
    : isTerminalBusy ? 'en file : le terminal est occupé (un écran de Claude Code ou du texte tapé)' : 'en file, part dès que la session peut le recevoir';
  // Only what the server recorded can be called lost, and only once the session rests.
  const isResting = !isCompacting && ['idle', 'done'].includes(row?.status);
  const lostIn = (p) => (isResting && p.id ? p.at + LOST_AFTER_MS - Date.now() : Infinity);
  clearTimeout(lostTimer);
  const nextLostMs = Math.min(...pending.map(lostIn).filter((ms) => ms > 0));
  if (Number.isFinite(nextLostMs)) lostTimer = setTimeout(renderPending, nextLostMs + 50);
  const bubble = (p, isHeld) => {
    const isLost = !isHeld && lostIn(p) <= 0;
    return el('div', { class: `entry msg-bubble prompt pending side-me${isHeld ? ' held' : ''}${p.error || isLost ? ' refused' : ''}`, title: isHeld ? 'Gardé par Claudar : part dès que Claude termine son tour' : isLost ? 'Aucune trace de ce message dans le transcript' : 'Envoyé, pas encore reçu par Claude' },
    el('span', { class: 'msg-bubble-tag' }, p.error ? `refusé : ${p.error}` : isHeld ? heldTag : isLost ? 'pas arrivé dans la conversation' : 'envoyé, en attente'),
    ...linkedText(withoutImagePaths(p.text)), thumbs(imagesOfEntry(p)), fileChips(fileNamesIn(p.text)),
    isHeld ? el('span', { class: 'held-actions' },
      isTerminalBusy && !p.error ? uiButton('Voir le terminal', { size: 'sm', title: 'Ferme l’écran avec Échap ou envoie le texte tapé : le message part ensuite', onclick: () => openTerminal(row) }) : '',
      !p.error ? uiButton('Envoyer maintenant', { size: 'sm', class: 'held-force', onclick: act(p, 'force') }) : '',
      uiButton('Modifier', { size: 'sm', onclick: act(p, 'edit') }),
      uiButton('Annuler', { size: 'sm', onclick: act(p, 'cancel') })) : '',
    isLost ? el('span', { class: 'held-actions' },
      uiButton('Renvoyer', { size: 'sm', onclick: act(p, 'resend') }),
      uiButton('Oublier', { size: 'sm', title: 'Retire ce message de la conversation sans le renvoyer', onclick: act(p, 'forget') })) : '');
  };
  const held = S.outbox[S.selected] ?? [];
  const isHeldByTerminal = isTerminalBusy && held.some((p) => !p.error);
  if (isHeldByTerminal) watchTerminalDraft(S.selected);
  else terminalDrafts.delete(S.selected);
  const draft = isHeldByTerminal ? terminalDrafts.get(S.selected) : null;
  // Sent first: they reach Claude before anything Claudar still holds.
  slot.replaceChildren(...pending.map((p) => bubble(p, false)), ...(draft ? [draftNotice(S.selected, draft)] : []), ...held.map((p) => bubble(p, true)));
}

// Claude Code's spinner, in the page: what the session does now and for how long, while it works.
export function renderWorking() {
  if (S.subagent) return document.getElementById('working-slot')?.replaceChildren();
  const slot = document.getElementById('working-slot');
  if (!slot) return;
  const row = selectedRow();
  if (row?.status !== 'working' || !S.session) return slot.replaceChildren();
  const { label, detail, tool, steps, quietMs, elapsedMs } = workingActivity(S.session.entries, Date.now());
  // What the running tool does, in words: its own description, a Haiku sentence, or its verb and target.
  let doing = label;
  let doingDetail = detail;
  let isDetailCode = true;
  if (tool) {
    const head = toolHeadline(tool.name, tool.input ?? {});
    if (needsExplaining(tool.name, tool.input)) {
      doing = explainCall(tool.name, tool.input ?? {}, (text) => { if (text) renderWorking(); }) ?? `${toolVerb(tool.name, tool.input ?? {})}…`;
      doingDetail = null;
    } else {
      doing = toolVerb(tool.name, tool.input ?? {});
      doingDetail = head.what || detail;
      isDetailCode = head.isCode;
    }
  }
  patchChildren(slot, [el('div', { class: 'working-now', role: 'status' },
    el('span', { class: 'typing', 'aria-hidden': 'true' }, el('i'), el('i'), el('i')),
    el('span', { class: tool && needsExplaining(tool.name, tool.input) ? 'act-explained' : null, title: tool?.name ?? null }, doing),
    doingDetail ? el(isDetailCode ? 'code' : 'span', { class: 'working-detail', title: doingDetail }, doingDetail) : '',
    elapsedMs === null ? '' : el('span', { class: 'working-time' }, durationText(elapsedMs)),
    S.session.usage?.turnOutput ? el('span', { class: 'working-time', title: 'Tokens écrits par Claude depuis ton dernier message' }, `↓ ${formatTokens(S.session.usage.turnOutput)} tokens`) : '',
    steps ? el('button', { type: 'button', class: `working-steps-toggle${isStepsOpen ? ' is-open' : ''}`, 'aria-expanded': String(isStepsOpen), title: 'Voir les étapes de ce tour', onclick: () => { isStepsOpen = !isStepsOpen; rememberUi('workingStepsOpen', isStepsOpen); renderWorking(); } }, `${steps} étape${steps > 1 ? 's' : ''}`, el('span', { class: 'working-caret', 'aria-hidden': 'true' }, '▾')) : '',
    quietMs !== null && quietMs > 20_000 ? el('span', { class: 'working-quiet', title: 'Rien de nouveau dans le transcript depuis ce temps : une commande longue, ou Claude qui réfléchit' }, `rien de neuf depuis ${durationText(quietMs)}`) : ''),
    steps && isStepsOpen ? workingStepList(turnSteps(S.session.entries)) : '']);
}

let isStepsOpen = recallUi('workingStepsOpen', false) === true;
const STEP_MARKS = { done: '✓', failed: '✕', running: '●' };

// Every tool of the turn, newest last: what it did and on what, running ones lit.
function workingStepList(list) {
  return el('ol', { class: 'working-steps' }, ...uiPager(list, { key: 'working-steps', render: (s) => {
    const head = toolHeadline(s.name, s.input);
    if (needsExplaining(s.name, s.input)) {
      const what = el('span', { class: 'ws-what', title: shortToolName(s.name) });
      const sentence = explainCall(s.name, s.input ?? {}, (text) => { if (text) what.textContent = text; });
      what.textContent = sentence ?? `${toolVerb(s.name, s.input)}…`;
      return el('li', { class: `is-${s.state}` }, el('span', { class: 'ws-mark', 'aria-hidden': 'true' }, STEP_MARKS[s.state]), what,
        s.at ? el('span', { class: 'ws-at' }, new Date(s.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })) : '');
    }
    return el('li', { class: `is-${s.state}` },
      el('span', { class: 'ws-mark', 'aria-hidden': 'true' }, STEP_MARKS[s.state]),
      el('span', { class: 'ws-verb' }, toolVerb(s.name, s.input)),
      head.what ? el(head.isCode ? 'code' : 'span', { class: 'ws-what', title: head.what }, head.what) : '',
      s.at ? el('span', { class: 'ws-at' }, new Date(s.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })) : '');
  } }));
}

// The sentence chatmode is reading, lit where it was printed: searched in the current turn's
// replies first, then everywhere.
export function highlightReading() {
  if (!('highlights' in CSS)) return;
  CSS.highlights.delete('reading');
  if (S.previous) return;
  const reading = S.session?.reading;
  if (!reading || !Array.isArray(reading.sentences)) return;
  const sentence = reading.sentences[reading.current];
  if (!sentence) return;
  const replies = [...document.querySelectorAll('#conversation .entry.reply')];
  const wanted = wordsOf(sentence);
  for (const scope of [replies.slice(-Math.max(1, countRepliesSince(turnStartIndex))), replies]) {
    const words = [];
    for (const reply of scope) {
      const walker = document.createTreeWalker(reply, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const m of node.data.matchAll(/[\p{L}\p{N}_]+/gu)) words.push({ text: m[0].toLowerCase(), node, start: m.index, end: m.index + m[0].length });
      }
    }
    const span = locate(words.map((w) => w.text), wanted);
    if (!span) continue;
    const first = words[span[0]];
    const last = words[span[1] - 1];
    const range = new Range();
    range.setStart(first.node, first.start);
    range.setEnd(last.node, last.end);
    CSS.highlights.set('reading', new Highlight(range));
    const box = document.getElementById('conversation');
    const rect = range.getBoundingClientRect();
    const boxRect = box.getBoundingClientRect();
    box.scrollTop += rect.top - boxRect.top - box.clientHeight / 3;
    return;
  }
}

function countRepliesSince(index) {
  return (S.session?.entries ?? []).slice(index).filter((e) => e.kind === 'reply').length;
}

// A full-screen reader over the page: the compaction summary and a subagent's whole thread open in it.
export function readerShell({ glyph, title, chips = [], onClose, isFit = false }) {
  const dialog = document.getElementById('reader-dialog');
  dialog.classList.toggle('is-fit', isFit);
  const body = el('div', { class: 'reader-body', tabindex: isFit ? '-1' : null, autofocus: isFit || null });
  // Escape closes it even when the focus sits in something that would swallow the native cancel.
  if (!dialog.dataset.escapeBound) {
    dialog.dataset.escapeBound = '1';
    dialog.addEventListener('keydown', (e) => { if (e.key === 'Escape' && dialog.open) { e.preventDefault(); dialog.close(); } });
  }
  dialog.replaceChildren(uiWindowHead(title, { class: 'reader-head', heading: 'h2', titlesClass: 'reader-titles', onClose: () => dialog.close(),
    icon: el('span', { class: 'reader-glyph', 'aria-hidden': 'true' }, glyph),
    meta: chips.length ? el('div', { class: 'reader-chips' }, ...chips.filter(Boolean).map((c) => uiChip(c))) : '' }), body);
  if (onClose) dialog.addEventListener('close', onClose, { once: true });
  if (!dialog.open) dialog.showModal();
  return body;
}

function openCompactSummary(summary) {
  const body = readerShell({ glyph: '↺', title: 'Claude repart de ce résumé', chips: [`${summary.words} mots`, summary.sections.length ? `${summary.sections.length} sections` : null] });
  const toc = summary.sections.length ? el('nav', { class: 'reader-toc', 'aria-label': 'Sections' }, ...summary.sections.map((name, i) => el('button', { type: 'button', onclick: () => body.querySelectorAll('.reader-doc h1, .reader-doc h2, .reader-doc h3, .reader-doc ol > li > strong:first-child, .reader-doc p > strong:first-child')[i]?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, name))) : '';
  body.replaceChildren(el('div', { class: `reader-grid${toc ? ' has-side' : ''}` }, toc, el('article', { class: 'reader-doc md', html: markdown(summary.body) })));
}

// A subagent opens as the main view, in place of its session: app.js owns the swap.
export function openSubagent(agent, sessionId) {
  return S.focusSubagent?.(agent, sessionId);
}

export { escapeHtml };
