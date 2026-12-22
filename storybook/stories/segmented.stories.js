import { uiSegmented, uiTab } from '../../web/ui.js';

export default {
  title: 'Components/Segmented',
  args: { value: 'first', isTabs: false },
  argTypes: { value: { control: 'inline-radio', options: ['first', 'second'] } },
  render: (args) => uiSegmented({ label: 'Choix', ...args, options: [{ key: 'first', text: 'Premier' }, { key: 'second', text: 'Second' }], onPick: () => {} }),
};

export const Choice = {};
export const Tabs = { args: { isTabs: true } };

export const Tab = {
  args: { label: 'Onglet', isActive: true },
  render: ({ label, isActive }) => uiTab(label, { isActive }),
};
