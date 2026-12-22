import { uiWindowHead, uiChip } from '../../web/ui.js';

export default {
  title: 'Components/Window head',
  args: { title: 'Titre de la fenêtre', detail: 'détail' },
  render: ({ title, detail }) => uiWindowHead(title, { onClose: () => {}, meta: detail && uiChip(detail) }),
};

export const Default = {};
