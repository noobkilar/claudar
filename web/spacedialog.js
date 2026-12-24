import { el, api, toast } from './api.js';
import { uiButton } from './ui.js';
import { webProfile } from './format.js';

// A folder chosen with the system's own dialog (Explorer, Finder, the desktop's file chooser): the shown path,
// and the button that opens it. `chosen()` is `{path, name}`.
export function folderChoice({ start = '', onChoose = () => {} } = {}) {
  let chosen = { path: start, name: start.split(/[\\/]/).filter(Boolean).pop() ?? start };
  const shown = (path) => path.replace(/^(?:\/home|\/Users)\/[^/]+/, '~');
  const pathChip = el('code', { class: 'folder-path' });
  const paint = () => { pathChip.textContent = shown(chosen.path); pathChip.title = chosen.path; onChoose(chosen); };
  const open = uiButton('Choisir…', { size: 'sm', type: 'button', onclick: async () => {
    open.disabled = true;
    const res = await api.fsPick(chosen.path).catch(() => null);
    open.disabled = false;
    if (res?.status === 501) return toast('Pas d’explorateur système sur cette machine : le dossier par défaut est gardé.');
    if (!res?.ok) return toast('Dossier refusé : choisis-en un autre.');
    if (res.data?.isCancelled) return;
    chosen = { path: res.data.path, name: res.data.name };
    paint();
  } });
  paint();
  return { node: el('div', { class: 'folder-choice' }, el('span', { class: 'folder-icon', 'aria-hidden': 'true' }, '📁'), pathChip, open), chosen: () => chosen };
}

// A new space: a name and a folder.
export function openSpaceCreate() {
  const name = el('input', { class: 'ui-field', 'aria-label': 'Nom de l’espace', maxlength: '80' });
  const picker = folderChoice({ start: webProfile().workspace, onChoose: (folder) => { name.placeholder = folder.name; } });
  const create = uiButton('Créer l’espace', { tone: 'primary', type: 'submit', value: 'ok' });

  const dialog = el('dialog', { class: 'ui-modal space-create' },
    el('form', { method: 'dialog' },
      el('h3', {}, 'Nouvel espace'),
      el('p', { class: 'muted ui-modal-text' }, 'Un espace garde un nom et un dossier : les sessions qu’on y lance s’ouvrent dans ce dossier, et l’espace reste même vide.'),
      el('p', { class: 'muted ui-modal-text' }, 'Claude fera confiance à ce dossier : ses réglages et ses hooks pourront s’exécuter. Choisis un dossier dont tu connais la source.'),
      el('label', { class: 'field-label' }, 'Nom', name),
      el('div', { class: 'field-label' }, 'Dossier', picker.node),
      el('div', { class: 'actions' }, uiButton('Annuler', { onclick: () => dialog.close('') }), create)));
  dialog.addEventListener('close', async () => {
    dialog.remove();
    if (dialog.returnValue !== 'ok') return;
    const res = await api.spaceCreate(name.value.trim() || picker.chosen().name, picker.chosen().path);
    if (!res.ok) return toast('Impossible de créer l’espace.');
    toast(res.data?.isTrusted ? 'Espace créé, Claude fait confiance à son dossier.' : 'Espace créé. Claude demandera s’il peut faire confiance au dossier à la première session.');
  });
  document.body.append(dialog);
  dialog.showModal();
  name.focus();
}
