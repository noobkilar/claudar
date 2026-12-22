import { uiButton, uiIconButton, uiCloseButton } from '../../web/ui.js';

export default {
  title: 'Components/Button',
  render: ({ label, ...args }) => uiButton(label, args),
  args: { label: 'Normal', tone: 'plain', size: 'md', disabled: false },
  argTypes: {
    tone: { control: 'inline-radio', options: ['plain', 'primary', 'danger'] },
    size: { control: 'inline-radio', options: ['md', 'sm'] },
  },
};

export const Plain = {};
export const Primary = { args: { label: 'Principal', tone: 'primary' } };
export const Danger = { args: { label: 'Supprimer', tone: 'danger' } };
export const Small = { args: { size: 'sm' } };
export const Link = { args: { label: 'Lien ↗', href: '#' } };

export const Icon = {
  args: { label: 'Plus d’actions', glyph: '⋯', shape: 'square' },
  argTypes: {
    tone: { control: 'select', options: ['plain', 'ghost', 'primary', 'danger', 'inverse', 'accent'] },
    shape: { control: 'inline-radio', options: ['square', 'round'] },
  },
  render: ({ glyph, ...args }) => uiIconButton(glyph, args),
};

export const Close = { render: () => uiCloseButton(() => {}) };
