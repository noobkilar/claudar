import { el, allRows, toast } from './api.js';
import { translateText } from './i18n.js';
import { uiButton, uiIconButton } from './ui.js';

// What Claudar and its addons announce: a card in the page, and the system's own notification when
// the developer looks elsewhere. A click on either opens what it announces.
const SHOWN_MS = 12_000;
const MAX_SHOWN = 4;
// How long a page nobody looks at waits for one that says it is being looked at.
const LISTEN_MS = 400;

let openNotice = () => {};
let shownNotices = [];
const noticeStack = el('div', { class: 'notice-stack', role: 'status' });
const noticeChannel = 'BroadcastChannel' in window ? new BroadcastChannel('claudar-notices') : null;
const seenElsewhere = new Set();
const onDesktop = new Map();

export const desktopState = () => ('Notification' in window ? Notification.permission : 'unsupported');
export const askForDesktop = () => ('Notification' in window ? Notification.requestPermission() : Promise.resolve('unsupported'));

// A window left on another screen is visible and yet not looked at.
const isLookedAt = () => !document.hidden && document.hasFocus();

export function setupNotices({ open, selected }) {
  openNotice = open;
  window.addEventListener('focus', () => settleNotices(selected()));
  noticeChannel?.addEventListener('message', ({ data }) => { seenElsewhere.add(data); setTimeout(() => seenElsewhere.delete(data), 10_000); });
  // A card inside a dialog that closes would leave with it.
  document.addEventListener('close', () => { if (shownNotices.length) placeStack(); }, true);
}

// The system's notification alone, unless the developer is looking at this page.
export function notifyDesktop({ id, title, text = '', key = null, isForced = false, onOpen = () => {} }) {
  if ((isLookedAt() && !isForced) || desktopState() !== 'granted') return;
  try {
    // Every open page asks for it: with the same tag the system shows one. The tag is the notice's own, since
    // replacing an earlier notification updates it without a banner or a sound.
    const shown = new Notification(translateText(title), { body: text, tag: id, icon: document.querySelector('link[rel="icon"]')?.href });
    shown.onclick = () => { window.focus(); shown.close(); onOpen(); };
    if (!key) return;
    onDesktop.get(key)?.close();
    onDesktop.set(key, shown);
  } catch { /* Chrome on Android has the class and refuses the call: the card is there. */ }
}

// An open dialog makes the rest of the page inert: the cards go inside it to stay clickable.
function placeStack() {
  const host = [...document.querySelectorAll('dialog:modal')].at(-1) ?? document.body;
  if (noticeStack.parentElement === host) return false;
  host.append(noticeStack);
  return true;
}

function drawNoticeCard(notice) {
  let timer = null;
  const card = { notice, drop, isShown: () => shownNotices.includes(card) };
  const node = el('div', { class: `notice${notice.status === 'blocked' ? ' is-alert' : ''}`, onmouseleave: wait, onfocusout: wait },
    uiButton([el('strong', {}, notice.title), notice.text ? el('span', { class: notice.sessionId && !notice.addon ? 'notice-name' : 'notice-text' }, notice.text) : ''],
      { tone: 'ghost', class: 'notice-open', onclick: () => { drop(); openNotice(notice); } }),
    uiIconButton('×', { label: 'Fermer la notification', size: 'sm', tone: 'ghost', onclick: drop }));

  function drop() {
    clearTimeout(timer);
    shownNotices = shownNotices.filter((one) => one !== card);
    node.remove();
  }
  function wait() {
    clearTimeout(timer);
    // A session that waits stays announced until it is answered.
    if (!card.isShown() || notice.status === 'blocked') return;
    timer = setTimeout(() => { if (placeStack() || document.hidden || node.matches(':hover, :focus-within')) wait(); else drop(); }, SHOWN_MS);
  }

  placeStack();
  noticeStack.append(node);
  shownNotices.push(card);
  wait();
}

const keyOf = (notice) => (notice.status ? `session-${notice.sessionId}` : notice.tag ? `${notice.addon}-${notice.tag}` : null);

export function showNotice(notice, { selected = null, isForced = false } = {}) {
  const key = keyOf(notice);
  if (key) for (const card of shownNotices.filter((one) => keyOf(one.notice) === key)) card.drop();
  const isOnScreen = Boolean(notice.status) && notice.sessionId === selected && isLookedAt();
  if (notice.isInPage && !isOnScreen) {
    drawNoticeCard(notice);
    if (shownNotices.length > MAX_SHOWN) shownNotices[0].drop();
  }
  if (isLookedAt()) noticeChannel?.postMessage(notice.id);
  if (!notice.isOnDesktop) return;
  const onOpen = () => { shownNotices.find((one) => one.notice === notice)?.drop(); openNotice(notice); };
  const send = () => { if (!seenElsewhere.has(notice.id)) notifyDesktop({ ...notice, key, isForced, onOpen }); };
  if (isForced) send();
  else setTimeout(send, LISTEN_MS);
}

// A card about a session leaves once what it says is no longer true, or once its session was opened.
export function settleNotices(openedId = null) {
  if (!shownNotices.some((card) => card.notice.status)) return;
  const statuses = new Map(allRows().map((row) => [row.sessionId, row.status]));
  for (const { notice, drop } of shownNotices) {
    if (!notice.status) continue;
    const status = statuses.get(notice.sessionId);
    const isTrue = notice.status === 'blocked' ? status === 'blocked' : ['idle', 'done'].includes(status);
    if (!isTrue || notice.sessionId === openedId) drop();
  }
}

export function openSessionNotice(notice, { select }) {
  if (allRows().some((row) => row.sessionId === notice.sessionId)) select(notice.sessionId);
  else toast('Cette session n’est plus ouverte.');
}
