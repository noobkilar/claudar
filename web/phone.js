import { S, el, allRows } from './api.js';
import { uiSegmented, uiIconButton } from './ui.js';

// Under this width the page shows one view at a time: the sessions, the conversation or the addons.
const PHONE_QUERY = '(max-width: 900px)';

let pickedView = null;
let addonsBadge = 0;
let paintedNav = '';
let redraw = () => {};

export const isPhone = () => globalThis.document?.body?.classList.contains('is-phone') === true;
export const phoneView = () => pickedView ?? (S.selected ? 'chat' : 'sessions');

export function showPhoneView(view) {
  if (!isPhone()) return;
  pickedView = view;
  applyView();
  redraw();
}

export function setHeaderOpen(isOpen) {
  document.getElementById('topbar').classList.toggle('is-open', isOpen);
  document.querySelector('.topbar-more')?.setAttribute('aria-expanded', String(isOpen));
}

// Returns the way back to the view on screen now, for what walks through the views.
export function keepPhoneView() {
  const view = pickedView;
  return () => {
    pickedView = view;
    setHeaderOpen(false);
    applyView();
    redraw();
  };
}

export function setAddonsBadge(count) {
  addonsBadge = count;
  paintPhoneNav();
}

function applyView() {
  const view = isPhone() ? phoneView() : 'chat';
  document.body.dataset.view = view;
  // A view laid over the conversation leaves it where it was, out of reach of the keyboard.
  const workspace = document.querySelector('.workspace');
  if (workspace) workspace.inert = view !== 'chat';
  paintPhoneNav();
}

export function paintPhoneNav() {
  const nav = document.getElementById('phone-nav');
  if (!nav || !isPhone()) return;
  const blocked = allRows().filter((r) => r.status === 'blocked').length + (S.rows.held ?? []).length;
  const shown = `${phoneView()}|${blocked}|${addonsBadge}`;
  if (shown === paintedNav && nav.firstElementChild) return;
  paintedNav = shown;
  const badge = (count) => (count ? el('span', { class: 'phone-badge' }, String(count)) : '');
  nav.replaceChildren(uiSegmented({
    label: 'Vues', isTabs: true, value: phoneView(), onPick: showPhoneView,
    options: [
      { key: 'sessions', text: [el('span', {}, 'Sessions'), badge(blocked)] },
      { key: 'chat', text: [el('span', {}, 'Conversation')] },
      { key: 'addons', text: [el('span', {}, 'Addons'), badge(addonsBadge)] },
    ],
  }));
}

function setupHeaderToggle() {
  const bar = document.getElementById('topbar');
  const tools = bar.querySelector('.topbar-tools');
  const toggle = uiIconButton('⋯', { label: 'Autres actions', class: 'topbar-more', 'aria-expanded': 'false', onclick: () => setHeaderOpen(!bar.classList.contains('is-open')) });
  tools.before(toggle);
  // The guided tour opens this menu itself: a tap on it must not fold what it is showing.
  document.addEventListener('pointerdown', (e) => { if (!bar.contains(e.target) && !e.target.closest?.('.tour')) setHeaderOpen(false); });
}

export function setupPhone(onChange) {
  redraw = onChange;
  setupHeaderToggle();
  const media = matchMedia(PHONE_QUERY);
  const follow = () => {
    document.body.classList.toggle('is-phone', media.matches);
    applyView();
  };
  media.addEventListener('change', () => { follow(); redraw(); });
  follow();
  const menu = document.getElementById('menu');
  // A session tapped in the list opens its conversation; its own buttons stay on the list.
  menu.addEventListener('click', (e) => { if (e.target.closest('.row') && !e.target.closest('button')) showPhoneView('chat'); });
  menu.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.row')) showPhoneView('chat'); });
  new MutationObserver(applyView).observe(menu, { childList: true, subtree: true });
}
