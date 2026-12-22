// The menu is redrawn on every update: what the developer is typing has to outlive the node.
const typed = new Map();

export function keptField(key, node, initial = '') {
  node.value = typed.get(key) ?? initial;
  node.dataset.keep = key;
  node.addEventListener('input', () => typed.set(key, node.value));
  return node;
}

export const dropTyped = (key) => typed.delete(key);

// What a field holds is not part of its markup.
const fieldsOf = (node) => JSON.stringify([...(node.querySelectorAll?.('input, textarea, select') ?? [])].map((f) => [f.value, f.checked]));

// Keeps the children that would draw the same, so that a redraw with nothing new touches nothing.
export function patchChildren(root, nodes) {
  const wanted = nodes.filter(Boolean);
  wanted.forEach((node, i) => {
    const old = root.childNodes[i];
    if (!old) root.append(node);
    else if (old !== node && !(old.isEqualNode?.(node) && fieldsOf(old) === fieldsOf(node))) root.replaceChild(node, old);
  });
  while (root.childNodes.length > wanted.length) root.childNodes[root.childNodes.length - 1].remove();
}

export function swapIfChanged(node, next) {
  if (!node.isEqualNode(next)) node.replaceWith(next);
}

export function replaceKeepingFocus(root, nodes) {
  const focused = root.contains(document.activeElement) ? document.activeElement : null;
  const key = focused?.dataset?.keep;
  const caret = key ? [focused.selectionStart, focused.selectionEnd] : null;
  patchChildren(root, nodes);
  if (!key || focused.isConnected) return;
  const next = [...root.querySelectorAll('[data-keep]')].find((n) => n.dataset.keep === key);
  if (!next) return;
  next.focus({ preventScroll: true });
  next.setSelectionRange(...caret);
}
