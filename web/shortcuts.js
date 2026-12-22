import { recallUi, rememberUi } from './uistate.js';

// What the composer can do, each with a key combination the developer sets in Réglages › Saisie. Alt with
// Shift by default: Chrome keeps several plain Alt letters for its own menus.
export const COMPOSER_ACTIONS = [
  { key: 'dictate', label: 'Dicter', icon: '◖', combo: 'Alt+M' },
  { key: 'screenshot', label: 'Capture de l’écran', icon: '▭', combo: 'Alt+Shift+S' },
  { key: 'region', label: 'Capture d’une zone', icon: '⬚', combo: 'Shift+Meta+S' },
  { key: 'photo', label: 'Appareil photo', icon: '◉', combo: 'Alt+Shift+P' },
  { key: 'files', label: 'Ajouter des fichiers', icon: '⤒', combo: 'Alt+Shift+F' },
  { key: 'terminal', label: 'Terminal de la session', icon: '▤', combo: 'Alt+Shift+T' },
  { key: 'plus', label: 'Ouvrir le menu +', icon: '+', combo: 'Alt+Shift+A' },
];

// "Alt+M", "Ctrl+Shift+Space": modifiers in a fixed order, then the key.
export function comboOf(e) {
  const key = e.code === 'Space' ? 'Space' : /^Key[A-Z]$/.test(e.code ?? '') ? e.code.slice(3) : /^Digit\d$/.test(e.code ?? '') ? e.code.slice(5) : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(key)) return null;
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta', key].filter(Boolean).join('+');
}

// A bare letter would fire while typing a prompt.
export const isUsableCombo = (combo) => /^(Ctrl|Alt|Meta)\+|^F\d{1,2}$/.test(String(combo ?? ''));

export function shortcuts() {
  const saved = recallUi('shortcuts', {}) ?? {};
  // The dictation hotkey was saved on its own before the other actions had one.
  const legacy = recallUi('dictation', {})?.hotkey;
  return Object.fromEntries(COMPOSER_ACTIONS.map((a) => [a.key, saved[a.key] ?? (a.key === 'dictate' ? legacy : undefined) ?? a.combo]));
}

export function saveShortcut(key, combo) {
  rememberUi('shortcuts', { ...shortcuts(), [key]: combo });
}

export const actionOfCombo = (combo) => Object.entries(shortcuts()).find(([, c]) => c && c === combo)?.[0] ?? null;
