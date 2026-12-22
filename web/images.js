import { el, api, toast } from './api.js';
import { imageNamesIn } from './format.js';

export const imageUrl = (name) => `/image?name=${encodeURIComponent(name)}&secret=${encodeURIComponent(window.CLAUDAR_SECRET)}`;

export const imagesOfEntry = (e) => [...new Set([...(e.images ?? []), ...imageNamesIn(e.text)])];

// The one preview of every image in the conversation: pasted ones and files a tool read. It steps through
// all of them on the page, in order, with the arrow keys or the buttons.
export function openImageUrl(url, label = '') {
  const dialog = document.getElementById('image-dialog');
  const items = [];
  for (const i of document.querySelectorAll('#conversation img[data-lightbox], #composer img[data-lightbox]')) if (!items.some((x) => x.url === i.dataset.lightbox)) items.push({ url: i.dataset.lightbox, label: i.dataset.label ?? '' });
  if (!items.some((x) => x.url === url)) items.push({ url, label });
  let at = items.findIndex((x) => x.url === url);
  const show = () => {
    const current = items[at];
    const many = items.length > 1;
    dialog.replaceChildren(
      el('figure', { class: 'lightbox' },
        el('img', { src: current.url, alt: current.label || 'Image', onclick: () => dialog.close() }),
        el('figcaption', {}, many ? `${at + 1} / ${items.length}` : '', current.label ? el('span', {}, current.label) : '', el('a', { href: current.url, target: '_blank', rel: 'noopener' }, 'Ouvrir l’original'))),
      el('button', { type: 'button', class: 'lb-close', title: 'Fermer (Échap)', onclick: () => dialog.close() }, '×'),
      many ? el('button', { type: 'button', class: 'lb-prev', title: 'Précédente (←)', onclick: () => step(-1) }, '‹') : '',
      many ? el('button', { type: 'button', class: 'lb-next', title: 'Suivante (→)', onclick: () => step(1) }, '›') : '');
    dialog.tabIndex = -1;
    if (dialog.open) dialog.focus();
  };
  const step = (d) => { at = (at + d + items.length) % items.length; show(); };
  dialog.onkeydown = (e) => { if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1); };
  dialog.onclick = (e) => { if (e.target === dialog) dialog.close(); };
  show();
  if (!dialog.open) dialog.showModal();
}

export const openImage = (name) => openImageUrl(imageUrl(name), '');

export function thumbs(names, { onRemove } = {}) {
  if (!names.length) return '';
  return el('div', { class: 'thumbs' }, ...names.map((name) =>
    el('span', { class: 'thumb' },
      el('img', { src: imageUrl(name), alt: 'Image collée', loading: 'lazy', title: 'Agrandir', 'data-name': name, 'data-lightbox': imageUrl(name), onclick: () => openImage(name) }),
      onRemove ? el('button', { class: 'thumb-x', type: 'button', title: 'Retirer cette image', 'aria-label': 'Retirer cette image', onclick: () => onRemove(name) }, '×') : '')));
}

const asBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

export const imageFilesOf = (clipboard) => [...(clipboard?.files ?? [])].filter((f) => f.type.startsWith('image/'));

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

// Stores a file on this machine: an image where the thumbnails find it, anything else under its name.
export async function uploadAttachment(file) {
  const data = await asBase64(file);
  const res = IMAGE_TYPES.has(file.type) ? await api.image(file.type, data) : await api.file(file.name, data);
  if (!res.ok) {
    toast(res.data?.message || `${file.name} refusé.`);
    return null;
  }
  return { path: res.data.path, imageName: IMAGE_TYPES.has(file.type) ? res.data.name : null };
}

export function fileChips(names, { onRemove } = {}) {
  if (!names.length) return '';
  return el('div', { class: 'file-chips' }, ...names.map((name) =>
    el('span', { class: 'file-chip', title: name }, '📎 ', el('span', {}, name),
      onRemove ? el('button', { class: 'thumb-x', type: 'button', title: 'Retirer ce fichier', 'aria-label': 'Retirer ce fichier', onclick: () => onRemove(name) }, '×') : '')));
}
