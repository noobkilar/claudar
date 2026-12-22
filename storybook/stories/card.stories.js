import { uiCard, uiEmpty, uiButton } from '../../web/ui.js';

export default {
  title: 'Components/Card',
  args: { text: 'Carte simple', tone: 'plain' },
  argTypes: { tone: { control: 'inline-radio', options: ['plain', 'alert'] } },
  render: ({ text, tone }) => uiCard(text, { tone }),
};

export const Plain = {};
export const Alert = { args: { text: 'Carte en alerte', tone: 'alert' } };

export const Empty = {
  args: { text: 'Rien à montrer.' },
  render: ({ text }) => uiEmpty(text, { action: uiButton('Ajouter', { size: 'sm' }) }),
};
