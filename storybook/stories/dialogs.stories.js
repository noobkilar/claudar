import { uiButton, uiConfirm, uiPrompt } from '../../web/ui.js';

export default {
  title: 'Components/Dialogs',
  args: { title: 'Renommer la session', value: 'Ma session', confirm: 'Renommer' },
  render: ({ title, value, confirm }) => {
    const out = document.createElement('p');
    const ask = uiButton('Ouvrir la question', { tone: 'primary', onclick: async () => { out.textContent = `Réponse : ${await uiPrompt({ title, value, confirm })}`; } });
    const box = document.createElement('div');
    box.append(ask, out);
    return box;
  },
};

export const Question = {};
export const YesOrNo = {
  render: () => {
    const out = document.createElement('p');
    const ask = uiButton('Supprimer', { tone: 'danger', onclick: async () => { out.textContent = `Réponse : ${await uiConfirm({ title: 'Supprimer l’espace ?', text: 'Les terminaux qu’il contient seront fermés.', confirm: 'Supprimer', tone: 'danger' })}`; } });
    const box = document.createElement('div');
    box.append(ask, out);
    return box;
  },
};
