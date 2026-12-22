const CLIPPED = '.lu-log, .command-output, .shell-out, .ask-card .menu-detail, .tb-code pre, .tb-diff, .tb-val, .tb-md, .tr-text, .fx-pre, .fx-text, .mk-given';

function markClip(box) {
  const isOpen = box.classList.contains('clip-open');
  const isCut = !isOpen && box.scrollHeight > box.clientHeight + 1;
  let toggle = box.nextElementSibling?.classList.contains('clip-toggle') ? box.nextElementSibling : null;
  box.classList.toggle('is-cut', isCut);
  if (!isCut && !isOpen) return toggle?.remove();
  if (!toggle) {
    toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'clip-toggle';
    toggle.addEventListener('click', (e) => { e.stopPropagation(); box.classList.toggle('clip-open'); markClip(box); });
    box.after(toggle);
  }
  toggle.textContent = isOpen ? 'Réduire' : 'Tout afficher';
}

function watchClips() {
  const sizes = new ResizeObserver((entries) => entries.forEach((e) => markClip(e.target)));
  const watch = (node) => {
    if (!node.querySelectorAll) return;
    if (node.matches(CLIPPED)) sizes.observe(node);
    node.querySelectorAll(CLIPPED).forEach((box) => sizes.observe(box));
  };
  watch(document.body);
  new MutationObserver((changes) => changes.forEach((c) => c.addedNodes.forEach(watch))).observe(document.body, { childList: true, subtree: true });
}

if (typeof document !== 'undefined') watchClips();
