// One tooltip for the whoClaudar. Any element's `title` is taken over on hover or keyboard
// focus: kept in data-tip so the browser draws nothing, and shown in a styled tipBubble instead.
// Nothing calling code has to change; a session row keeps its own hover card.
const TIP_SHOW_DELAY_MS = 320;
const TIP_WARM_MS = 400;
let tipBubble = null;
let tipTarget = null;
let tipShowTimer = null;
let tipHiddenAt = 0;

function claimTitle(node) {
  const title = node.getAttribute('title');
  if (title == null) return node.dataset.hint ?? null;
  node.removeAttribute('title');
  if (!title.trim()) return null;
  node.dataset.hint = title;
  // An icon-only control named by its title keeps that name once the title is gone.
  if (!node.textContent.trim() && !node.hasAttribute('aria-label') && !node.hasAttribute('aria-labelledby')) node.setAttribute('aria-label', title);
  return title;
}

function placeTipBubble(node) {
  const r = node.getBoundingClientRect();
  const { offsetWidth: w, offsetHeight: h } = tipBubble;
  const below = r.top - h - 10 < 4;
  tipBubble.classList.toggle('is-below', below);
  const left = Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2));
  tipBubble.style.left = `${Math.round(left)}px`;
  tipBubble.style.top = `${Math.round(below ? r.bottom + 8 : r.top - h - 8)}px`;
  tipBubble.style.setProperty('--arrow-x', `${Math.round(Math.max(10, Math.min(w - 10, r.left + r.width / 2 - left)))}px`);
}

function showTipBubble(node, text) {
  tipBubble ??= document.body.appendChild(Object.assign(document.createElement('div'), { className: 'tip-bubble', role: 'tooltip', id: 'tip-bubble' }));
  tipBubble.textContent = text;
  tipBubble.classList.add('is-on');
  placeTipBubble(node);
  node.setAttribute('aria-describedby', 'tip-bubble');
}

function hideTipBubble() {
  clearTimeout(tipShowTimer);
  if (tipTarget) tipTarget.removeAttribute('aria-describedby');
  if (tipBubble?.classList.contains('is-on')) tipHiddenAt = Date.now();
  tipBubble?.classList.remove('is-on');
  tipTarget = null;
}

function enterTipped(node) {
  if (!node || node === tipTarget) return;
  hideTipBubble();
  const text = claimTitle(node);
  if (!text) return;
  tipTarget = node;
  // Moving from one tooltip to the next shows the next at once, as native ones do.
  tipShowTimer = setTimeout(() => tipTarget === node && node.isConnected && showTipBubble(node, node.dataset.hint), Date.now() - tipHiddenAt < TIP_WARM_MS ? 0 : TIP_SHOW_DELAY_MS);
}

const tippedOf = (start) => start?.closest?.('[title], [data-hint]') ?? null;
const hasOwnTip = (node) => node.classList.contains('row') || Boolean(node.closest('.session-tip'));

export function installTooltips() {
  document.addEventListener('mouseover', (e) => {
    const node = tippedOf(e.target);
    if (!node || hasOwnTip(node)) return hideTipBubble();
    enterTipped(node);
  }, true);
  document.addEventListener('mouseout', (e) => { if (tipTarget && !tipTarget.contains(e.relatedTarget)) hideTipBubble(); }, true);
  document.addEventListener('focusin', (e) => { const node = tippedOf(e.target); if (node && !hasOwnTip(node) && e.target.matches(':focus-visible')) enterTipped(node); });
  document.addEventListener('focusout', hideTipBubble);
  document.addEventListener('mousedown', hideTipBubble, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTipBubble(); }, true);
  addEventListener('scroll', hideTipBubble, true);
}
