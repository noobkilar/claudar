// An addon may open a link of the conversation in its own tool. The href stays the original: a
// copied link has to work for someone else.
const WEB_ADDRESS = /^https?:\/\//i;
const isWebAddress = (value) => typeof value === 'string' && WEB_ADDRESS.test(value);

export function linkTargetOf(url, addons, isOn) {
  if (!isWebAddress(url)) return null;
  for (const addon of addons) {
    const target = addon.linkFor && isOn(addon.key) ? addon.linkFor(url) : null;
    if (isWebAddress(target)) return target;
  }
  return null;
}

export function setupAddonLinks(root, { addons, isOn, open }) {
  const follow = (button) => (e) => {
    if (e.button !== button || e.shiftKey || e.defaultPrevented) return;
    const target = linkTargetOf(e.target.closest?.('a[href]')?.getAttribute('href'), addons(), isOn);
    if (!target) return;
    e.preventDefault();
    open(target);
  };
  root.addEventListener('click', follow(0));
  root.addEventListener('auxclick', follow(1));
}
