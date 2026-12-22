import { el, api, toast } from './api.js';
import { ansiNodes } from './format.js';
import { uiButton, uiWindowHead } from './ui.js';

// The session's terminal, live, for what a slash command draws there and never writes to the
// transcript: /mcp, /context, /config, /permissions… Keys typed here go to the pane.

const KEY_OF = { ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Enter: 'Enter', Escape: 'Escape', Tab: 'Tab', Backspace: 'Backspace', PageUp: 'PageUp', PageDown: 'PageDown', Home: 'Home', End: 'End', ' ': 'Space' };
// Fast right after a key or a change, slow once the screen sits still.
const POLL_FAST_MS = 110;
const POLL_IDLE_MS = 450;
const FAST_FOR_MS = 2500;
const BATCH_MS = 25;
const FONT_MIN_PX = 12;
const FONT_MAX_PX = 20;
const CHAR_WIDTH_EM = 0.6;
const ANSI_CODES = /\u001b\[[0-9;]*m/g;

let current = null;

export function openTerminal(row, { isAuto = false } = {}) {
  if (!row?.sessionId) return;
  current?.close();
  const screen = el('pre', { class: 'term-screen', tabindex: '0', 'aria-label': 'Écran du terminal de la session' });
  // Keys typed fast leave together, in order, one request at a time; the screen is read right after.
  let pendingKeys = [];
  let batchTimer = null;
  let sending = Promise.resolve();
  let lastActivity = Date.now();
  const flushKeys = () => {
    batchTimer = null;
    const keys = pendingKeys.splice(0, 20);
    if (!keys.length) return;
    sending = sending.then(() => api.keys(row.sessionId, keys)).then((res) => {
      if (!res.ok) toast('Le terminal ne répond pas.');
      poll();
      setTimeout(poll, 70);
      if (pendingKeys.length) flushKeys();
    });
  };
  const send = (keys) => {
    lastActivity = Date.now();
    pendingKeys.push(...keys);
    if (!batchTimer) batchTimer = setTimeout(flushKeys, BATCH_MS);
  };
  const keyButton = (label, key, title) => uiButton(label, { size: 'sm', title, onclick: () => { send([key]); screen.focus(); } });
  const dialog = el('dialog', { class: 'term-dialog', 'aria-label': `Terminal de ${row.label || row.title}` },
    uiWindowHead(row.label || row.title, { class: 'term-head', titlesClass: 'term-title', onClose: () => close(), closeTitle: 'Fermer',
      meta: el('span', { class: 'muted term-hint' }, 'Les flèches, Entrée, Échap, Tab et les lettres vont au terminal.') }),
    screen,
    el('div', { class: 'term-keys' },
      keyButton('↑', 'Up'), keyButton('↓', 'Down'), keyButton('←', 'Left'), keyButton('→', 'Right'),
      keyButton('Entrée', 'Enter'), keyButton('Tab', 'Tab'), keyButton('Espace', 'Space'), keyButton('Échap', 'Escape', 'Ferme le dialogue de Claude Code')));
  let timer = null;
  let shown = null;
  let isPolling = false;
  let sawScreen = false;
  let freeCount = 0;
  const openedAt = Date.now();
  let isClosed = false;

  async function poll() {
    if (isClosed) return;
    if (isPolling) return;
    clearTimeout(timer);
    isPolling = true;
    let res;
    try {
      res = await api.screen(row.sessionId);
    } finally {
      isPolling = false;
    }
    if (isClosed) return;
    if (!res.ok) { close(); return; }
    // Repainted only when the screen changed, without its blank top and bottom rows.
    const lines = String(res.data.ansi ?? '').replace(/\r/g, '').split('\n');
    const isBlank = (l) => !l.replace(ANSI_CODES, '').trim();
    while (lines.length && isBlank(lines[0])) lines.shift();
    while (lines.length && isBlank(lines.at(-1))) lines.pop();
    const text = lines.join('\n');
    if (text !== shown) {
      shown = text;
      lastActivity = Date.now();
      screen.replaceChildren(...ansiNodes(text, el));
      fitFont(lines);
    }
    if (!res.data.isPromptFree) { sawScreen = true; freeCount = 0; } else freeCount += 1;
    // Opened by a command: once its screen is gone (or never came), the sheet goes too.
    if (isAuto && ((sawScreen && freeCount >= 3) || (!sawScreen && Date.now() - openedAt > 2500))) { close(); return; }
    timer = setTimeout(poll, Date.now() - lastActivity < FAST_FOR_MS ? POLL_FAST_MS : POLL_IDLE_MS);
  }

  // The widest row fills the sheet's width, between 12 and 20 px.
  let columns = 0;
  function fitFont(lines) {
    columns = Math.max(40, ...lines.map((l) => [...l.replace(ANSI_CODES, '')].length));
    const width = screen.clientWidth - 28;
    if (width > 0) screen.style.fontSize = `${Math.max(FONT_MIN_PX, Math.min(FONT_MAX_PX, Math.floor(width / (columns * CHAR_WIDTH_EM))))}px`;
  }
  const onResize = () => { if (columns) fitFont([' '.repeat(columns)]); };
  window.addEventListener('resize', onResize);

  function close() {
    if (isClosed) return;
    isClosed = true;
    clearTimeout(timer);
    clearTimeout(batchTimer);
    window.removeEventListener('resize', onResize);
    if (dialog.open) dialog.close();
    dialog.remove();
    if (current?.close === close) current = null;
  }

  dialog.addEventListener('keydown', (e) => {
    if (e.target.closest('button') && (e.key === 'Enter' || e.key === ' ')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = KEY_OF[e.key] ?? (e.key.length === 1 ? e.key : null);
    if (!key) return;
    e.preventDefault();
    send([e.shiftKey && key === 'Tab' ? 'Shift+Tab' : key]);
  });
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); send(['Escape']); });
  dialog.addEventListener('close', () => close());
  document.body.append(dialog);
  current = { close };
  if (!isAuto) { dialog.showModal(); screen.focus(); }
  poll();
  // Auto-opened, it takes the page over only once Claude Code has drawn a screen.
  const reveal = setInterval(() => {
    if (isClosed) return clearInterval(reveal);
    if (sawScreen && !dialog.open) { dialog.showModal(); screen.focus(); clearInterval(reveal); }
  }, 150);
}
