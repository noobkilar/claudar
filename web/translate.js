import { el, api } from './api.js';
import { currentLanguage, isForeignText } from './i18n.js';

// A text the session wrote in the other language than the interface's is shown translated, with a
// link back to the original. Without the runner the original stays, untouched.
const translations = new Map();

export function showTranslated(node, text, render, { isForced = false } = {}) {
  const lang = currentLanguage();
  if (!node || !text || (!isForced && !isForeignText(text, lang))) return;
  const key = `${lang}\n${text}`;
  const apply = (translation) => {
    if (!translation) return;
    let isOriginal = false;
    const toggle = el('button', { type: 'button', class: 'tr-toggle', title: 'Traduit par Haiku' });
    const paint = () => {
      node.replaceChildren(...render(isOriginal ? text : translation), toggle);
      toggle.textContent = isOriginal ? 'Voir la traduction' : 'Voir l’original';
    };
    toggle.onclick = (ev) => { ev.preventDefault(); ev.stopPropagation(); isOriginal = !isOriginal; paint(); };
    paint();
  };
  if (translations.has(key)) return apply(translations.get(key));
  api.translate(text, lang).then((res) => {
    const translation = res.ok ? res.data.text : null;
    if (translation) translations.set(key, translation);
    apply(translation);
  }).catch(() => {});
}
