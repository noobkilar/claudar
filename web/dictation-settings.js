import { el, api } from './api.js';
import { dictationSettings, saveDictationSettings, dictationLanguage, dictationReason } from './dictation.js';
import { COMPOSER_ACTIONS, shortcuts, saveShortcut, comboOf, isUsableCombo } from './shortcuts.js';
import { uiButton, uiSegmented, uiCard } from './ui.js';

// Réglages › Saisie: a key combination per composer action, captured by pressing it, and how
// dictation listens.
export function dictationPanel() {
  const root = el('div', { class: 'sb-panel' });
  function render(note = '') {
    const keys = shortcuts();
    const s = dictationSettings();
    const availability = el('p', { class: 'muted ac-help', role: 'status' });
    api.dictationStatus(dictationLanguage()).then((res) => { if (res.ok) availability.textContent = dictationReason(res.data.reason); }).catch(() => {});
    const captureButton = (action) => {
      let isCapturing = false;
      const button = uiButton(keys[action.key]?.replace(/Meta/g, 'Win') || 'aucun', { class: 'hotkey-capture', 'aria-label': `${action.label} : ${keys[action.key] || 'aucun raccourci'}. Clique puis appuie sur la combinaison.`, onclick: (e) => { isCapturing = true; e.currentTarget.textContent = 'Appuie sur la combinaison…'; } });
      button.addEventListener('keydown', (e) => {
        if (!isCapturing) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape') return render();
        if (e.key === 'Backspace' || e.key === 'Delete') { saveShortcut(action.key, ''); return render(); }
        const combo = comboOf(e);
        if (!combo) return;
        if (!isUsableCombo(combo)) { button.textContent = 'Ajoute Ctrl, Alt ou Win (ou une touche F)'; return; }
        const taken = COMPOSER_ACTIONS.find((a) => a.key !== action.key && keys[a.key] === combo);
        if (taken) { button.textContent = `Déjà pris par « ${taken.label} »`; return; }
        saveShortcut(action.key, combo);
        render();
      });
      return button;
    };
    root.replaceChildren(
      el('p', { class: 'muted settings-lead' }, 'Chaque action de la zone de saisie a son raccourci, actif partout dans la page. Clique un raccourci puis appuie sur la combinaison ; Retour arrière l’enlève.'),
      uiCard([...COMPOSER_ACTIONS.map((a) => el('div', { class: 'ac-line' }, el('span', {}, a.icon, ' ', a.label), captureButton(a))), note ? el('p', { class: 'muted ac-help' }, note) : ''], { class: 'ac-card' }),
      uiCard([el('div', { class: 'ac-line' }, el('span', {}, 'Dictée'),
          uiSegmented({ label: 'Dictée', value: s.mode, options: [{ key: 'toggle', text: 'Appuyer : démarre, appuyer : arrête' }, { key: 'hold', text: 'Maintenir pour parler' }], onPick: (mode) => { saveDictationSettings({ mode }); render(); } })),
        el('div', { class: 'ac-line' }, el('span', {}, 'Langue parlée'),
          uiSegmented({ label: 'Langue parlée', value: s.language, options: [{ key: '', text: 'Celle de Claude Code' }, { key: 'french', text: 'Français' }, { key: 'english', text: 'Anglais' }], onPick: (language) => { saveDictationSettings({ language }); render(); } })),
        el('p', { class: 'muted ac-help' }, 'Le texte apparaît pendant que tu parles, par la commande /voice de Claude Code : le son part chez Anthropic.'),
        availability], { class: 'ac-card' }),
    );
  }
  render();
  return root;
}
