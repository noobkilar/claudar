import { el } from './api.js';
import { uiButton, uiIconButton, uiCloseButton, uiSegmented, uiTab, uiChip, uiCard, uiWindowHead, uiEmpty } from './ui.js';

const uiGalleryRow = (title, ...items) => el('section', { class: 'ui-gallery-row' }, el('h4', {}, title), el('div', { class: 'ui-gallery-items' }, ...items));

export function uiGallery() {
  const buttons = (size) => [
    uiButton('Normal', { size }),
    uiButton('Principal', { size, tone: 'primary' }),
    uiButton('Supprimer', { size, tone: 'danger' }),
    uiButton('Désactivé', { size, disabled: true }),
    uiButton('Lien ↗', { size, href: '#' , onclick: (e) => e.preventDefault() }),
  ];
  return el('div', { class: 'ui-gallery' },
    el('p', { class: 'muted settings-lead' }, 'Les composants de Claudar, dans le thème choisi.'),
    uiGalleryRow('Boutons', ...buttons('md')),
    uiGalleryRow('Petits boutons', ...buttons('sm')),
    uiGalleryRow('Boutons icône',
      uiIconButton('⋯', { label: 'Normal' }),
      uiIconButton('⋯', { label: 'Discret', tone: 'ghost' }),
      uiIconButton('↑', { label: 'Petit', size: 'sm' }),
      uiIconButton('+', { label: 'Rond', shape: 'round' }),
      uiIconButton('↑', { label: 'Principal', shape: 'round', tone: 'primary' }),
      uiIconButton('■', { label: 'Inversé', shape: 'round', tone: 'inverse' }),
      uiIconButton('»', { label: 'Contour', shape: 'round', tone: 'accent' }),
      uiCloseButton(() => {})),
    uiGalleryRow('Choix segmenté', uiSegmented({ value: 'first', options: [{ key: 'first', text: 'Premier' }, { key: 'second', text: 'Second' }], onPick: () => {} })),
    uiGalleryRow('Onglets', uiTab('Actif', { isActive: true }), uiTab('Autre')),
    uiGalleryRow('Puces', uiChip('Neutre'), uiChip('Réussi', { tone: 'ok' }), uiChip('Attention', { tone: 'warn' }), uiChip('Échec', { tone: 'danger' }), uiChip('Info', { tone: 'info' }), uiChip('Accent', { tone: 'accent' })),
    uiGalleryRow('Cartes', uiCard('Carte simple'), uiCard('Carte en alerte', { tone: 'alert' })),
    uiGalleryRow('En-tête de fenêtre', uiWindowHead('Titre de la fenêtre', { onClose: () => {}, meta: uiChip('détail') })),
    uiGalleryRow('État vide', uiEmpty('Rien à montrer.', { action: uiButton('Ajouter', { size: 'sm' }) })));
}
