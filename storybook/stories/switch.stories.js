import { uiSwitch } from '../../web/ui.js';

export default {
  title: 'Components/Switch',
  args: { label: 'Activer', isOn: false },
  render: (args) => uiSwitch({ ...args, onToggle: (node) => node.setAttribute('aria-checked', String(node.classList.toggle('on'))) }),
};

export const Off = {};
export const On = { args: { isOn: true } };
