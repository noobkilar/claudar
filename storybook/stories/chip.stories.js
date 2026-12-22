import { uiChip } from '../../web/ui.js';

export default {
  title: 'Components/Chip',
  args: { label: 'Neutre', tone: 'neutral' },
  argTypes: { tone: { control: 'select', options: ['neutral', 'ok', 'warn', 'danger', 'info', 'accent'] } },
  render: ({ label, tone }) => uiChip(label, { tone }),
};

export const Neutral = {};
export const Ok = { args: { label: 'Réussi', tone: 'ok' } };
export const Warn = { args: { label: 'Attention', tone: 'warn' } };
export const Danger = { args: { label: 'Échec', tone: 'danger' } };
