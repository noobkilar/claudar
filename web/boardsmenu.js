import { el, api, toast } from './api.js';
import { readerShell } from './conversation.js';
import { uiButton, uiIconButton, uiEmpty } from './ui.js';

// The boards the developer watches often: a header button lists them by title, a click opens one in the app.
// claude.ai refuses to be framed, so an artifact opens in its own Chrome window, or in a tab beside the side panel.
let boards = [];
let boardsPanelNode = null;

const boardHostOf = (url) => { try { return new URL(url, location.href).host; } catch { return url; } };

// In Chrome's side panel, the extension opens the artifact in a tab beside Claudar, where it is signed in.
const isInSidePanel = () => document.body.classList.contains('side') && window.parent !== window;

function openBoard(board) {
  if (!board.isFramable && isInSidePanel()) {
    window.parent.postMessage({ type: 'claudar:open-board', url: board.url }, '*');
    return;
  }
  if (!board.isFramable) {
    window.open(board.url, `claudar-board-${board.id}`, 'popup,width=1400,height=900');
    return;
  }
  const isBleed = board.id === JOURNAL.id;
  const body = readerShell({ glyph: '▦', title: board.title, chips: isBleed ? [] : [boardHostOf(board.url)] });
  // The journal is Claudar's own page: it takes the whole reader.
  body.replaceChildren(el('div', { class: isBleed ? 'board-reader is-bleed' : 'board-reader' },
    isBleed ? '' : el('div', { class: 'board-reader-bar' }, uiButton('Ouvrir dans Chrome', { size: 'sm', onclick: () => window.open(board.url, '_blank', 'noopener') })),
    el('iframe', { class: 'board-frame', src: board.url, title: board.title })));
}

function closeBoardsMenu() { document.querySelectorAll('.boards-menu').forEach((m) => m.remove()); }

function openBoardsMenu(anchor, openSettings) {
  if (document.querySelector('.boards-menu')) return closeBoardsMenu();
  const menu = el('div', { class: 'place-menu boards-menu', role: 'menu' },
    ...boards.map((b) => el('button', { type: 'button', role: 'menuitem', title: b.url, onclick: () => { closeBoardsMenu(); openBoard(b); } },
      el('span', { class: 'glyph' }, b.kind === 'claude' ? '✳' : '▦'), el('span', { class: 'boards-menu-title' }, b.title), b.isFramable ? '' : el('span', { class: 'boards-menu-out', 'aria-label': 'dans une fenêtre' }, '↗'))),
    boards.length ? el('hr', { class: 'place-menu-sep' }) : uiEmpty('Aucun board. Colle leurs adresses dans les réglages.', { class: 'boards-menu-empty' }),
    el('button', { type: 'button', role: 'menuitem', onclick: () => { closeBoardsMenu(); openSettings('boards'); } }, el('span', { class: 'glyph' }, '⚙'), 'Gérer les boards'));
  document.body.append(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(r.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${r.bottom + 4}px`;
  setTimeout(() => document.addEventListener('pointerdown', (e) => { if (!menu.contains(e.target) && e.target !== anchor) closeBoardsMenu(); }, { once: true }));
}

const JOURNAL = { id: 'claudar-journal', url: '/journal/', title: 'Journal de journée', isFramable: true };

export function boardsChanged(list) {
  boards = Array.isArray(list) ? list : [];
  if (boardsPanelNode?.isConnected) paintBoardsPanel();
}

export async function startBoardsButton(openSettings) {
  const button = document.getElementById('boards-btn');
  if (!button) return;
  button.addEventListener('click', () => openBoardsMenu(button, openSettings));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !document.querySelector('.boards-menu')) return;
    e.preventDefault();
    e.stopPropagation();
    closeBoardsMenu();
    button.focus();
  }, true);
  document.getElementById('journal-btn')?.addEventListener('click', () => openBoard(JOURNAL));
  const res = await api.boards();
  if (res.ok) boardsChanged(res.data);
}

async function boardsAct(call) {
  const res = await call;
  if (!res.ok) return toast(res.data?.message ?? 'Refusé.');
  boardsChanged(res.data);
}

function paintBoardsPanel() {
  const stored = boards;
  const field = el('input', { type: 'url', class: 'boards-add-field', placeholder: 'Colle l’adresse d’un artefact ou d’un board local' });
  const add = async () => {
    const urls = field.value.split(/\s+/).filter(Boolean);
    if (!urls.length) return;
    field.value = '';
    for (const url of urls) await boardsAct(api.boardsAdd(url));
  };
  field.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
  field.addEventListener('paste', () => setTimeout(add));
  boardsPanelNode.replaceChildren(
    el('p', { class: 'muted' }, 'Ils apparaissent dans le bouton ▦ de la barre du haut. Le titre d’un artefact arrive quand tu l’ouvres dans Chrome, avec l’extension Claudar.'),
    el('div', { class: 'boards-add' }, field, uiButton('Ajouter', { tone: 'primary', onclick: add })),
    el('ol', { class: 'boards-list' }, ...stored.map((b, i) => el('li', { class: 'boards-row' },
      el('input', { class: 'boards-title', value: b.title, 'aria-label': 'Titre', title: b.isTitleManual ? 'Titre choisi par toi (vide pour reprendre celui de la page)' : 'Titre lu de la page', onchange: (e) => boardsAct(api.boardsRename(b.id, e.target.value)) }),
      el('span', { class: 'boards-host muted', title: b.url }, boardHostOf(b.url), b.isFramable ? '' : ' ↗'),
      uiIconButton('↑', { label: 'Monter', tone: 'ghost', size: 'sm', disabled: i === 0 ? '' : null, onclick: () => boardsAct(api.boardsMove(b.id, i - 1)) }),
      uiIconButton('↓', { label: 'Descendre', tone: 'ghost', size: 'sm', disabled: i === stored.length - 1 ? '' : null, onclick: () => boardsAct(api.boardsMove(b.id, i + 1)) }),
      uiIconButton('×', { label: 'Retirer', tone: 'ghost', size: 'sm', onclick: () => boardsAct(api.boardsRemove(b.id)) })))));
}

export function boardsPanel() {
  boardsPanelNode = el('div', { class: 'boards-panel' });
  paintBoardsPanel();
  return boardsPanelNode;
}
