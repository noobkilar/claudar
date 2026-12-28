import { recallUi } from './uistate.js';

// The interface is written in French. In English, one layer translates what the page shows: every
// text node and labelling attribute, as it appears, before it is painted. What Claude and the developer
// wrote (the conversation, questions, session names) is content and stays as it is.
export const LANGUAGES = [['fr', 'FR', 'Français'], ['en', 'EN', 'English']];
// A first visit, before the tour is done, reads English; the tour offers the switch to French.
export const currentLanguage = () => {
  const chosen = recallUi('lang');
  if (chosen === 'en' || chosen === 'fr') return chosen;
  return recallUi('tour.done', false) ? 'fr' : 'en';
};
export const uiLocale = () => (currentLanguage() === 'en' ? 'en-CA' : 'fr-CA');

const CONTENT = '.jn-cal-name, .act-explained, .ws-what, .reply, .msg-bubble, .thinking-text, .tool-body, pre, code, .ask-text, .opt, .ask-options, .md, .reader-doc, .cs-chips, textarea, .row .title, .notice-name, .context-title, .tip-names dd, .term, .xterm, .task-title, .task-note';
// Controls Claudar draws inside content.
const INTERFACE = '.code-copy, .tb-copy, .msg-bubble-tag, .held-actions .ui-btn';
export const isContentText = (element) => Boolean(element?.closest(CONTENT)) && !element.closest(INTERFACE);
const LABELS = ['title', 'placeholder', 'aria-label', 'data-hint'];
// A pattern backtracks on what it does not match: a page's code and a long text are not interface text.
const MAX_TEXT = 2000;
export const isTranslatable = (node) => !['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT'].includes(node.nodeName);

// Entries whose French carries {} are patterns: each {} matches anything, itself translated.
// In the English, {-} drops its part: a French agreement (« terminée{} ») has no English twin.
export function compileDictionary(dict) {
  const exact = new Map();
  const patterns = [];
  for (const [fr, en] of Object.entries(dict)) {
    if (!fr.includes('{}')) { exact.set(fr.trim(), en.trim()); continue; }
    const source = fr.trim().split('{}').map((part) => part.replace(/[.*+?^$()|[\]\\]/g, '\\$&')).join('(.*?)');
    patterns.push({ re: new RegExp(`^${source}$`, 's'), en: en.trim(), weight: fr.replace(/\{\}/g, '').length });
  }
  patterns.sort((a, b) => b.weight - a.weight);
  const translate = (text, depth = 0) => {
    if (typeof text !== 'string' || text.length > MAX_TEXT || !/[A-Za-zÀ-ÿ]/.test(text) || depth > 3) return text;
    const lead = text.match(/^\s*/)[0];
    const trail = text.match(/\s*$/)[0];
    const core = text.slice(lead.length, text.length - trail.length);
    if (exact.has(core)) return lead + exact.get(core) + trail;
    for (const p of patterns) {
      const m = core.match(p.re);
      if (!m) continue;
      let i = 1;
      return lead + p.en.replace(/\{-?\}/g, (slot) => { const part = m[i++] ?? ''; return slot === '{-}' ? '' : translate(part, depth + 1); }) + trail;
    }
    return text;
  };
  return translate;
}

function translateTree(root, translate) {
  if (root.nodeType === Node.TEXT_NODE) {
    if (isContentText(root.parentElement)) return;
    const next = translate(root.nodeValue);
    if (next !== root.nodeValue) root.nodeValue = next;
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  for (const control of [...(root.matches(INTERFACE) ? [root] : []), ...root.querySelectorAll(INTERFACE)]) {
    translateLabels(control, translate);
    control.childNodes.forEach((n) => translateTree(n, translate));
  }
  if (root.closest(CONTENT)) return translateLabels(root, translate);
  translateLabels(root, translate);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) => {
      if (n.nodeType !== Node.ELEMENT_NODE) return NodeFilter.FILTER_ACCEPT;
      // A field's text is the developer's, its placeholder is the interface's.
      if (n.matches('textarea, input')) translateLabels(n, translate);
      return n.matches(CONTENT) || !isTranslatable(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.ELEMENT_NODE) { translateLabels(n, translate); continue; }
    const next = translate(n.nodeValue);
    if (next !== n.nodeValue) n.nodeValue = next;
  }
}

function translateLabels(node, translate) {
  for (const name of LABELS) {
    const value = node.getAttribute?.(name);
    if (value == null) continue;
    const next = translate(value);
    if (next !== value) node.setAttribute(name, next);
  }
}

let baseDictionary = null;
let translateNow = null;
const addonDictionary = {};

// An addon's own entries, added to the page's once it loads: what was painted before is translated again.
export function addDictionary(entries) {
  if (!baseDictionary || !entries || typeof entries !== 'object') return;
  Object.assign(addonDictionary, entries);
  translateNow = compileDictionary({ ...baseDictionary, ...addonDictionary });
  translateTree(document.body, translateNow);
}

// For a text that never enters the page, a system notification for one.
export const translateText = (text) => (translateNow ? translateNow(text) : text);

export function installTranslation(dict) {
  document.documentElement.lang = currentLanguage();
  if (currentLanguage() === 'fr') return;
  baseDictionary = dict;
  translateNow = compileDictionary(dict);
  const translate = (text) => translateNow(text);
  document.title = translate(document.title);
  translateTree(document.body, translate);
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'childList') r.addedNodes.forEach((n) => translateTree(n, translate));
      else if (r.type === 'characterData') translateTree(r.target, translate);
      else translateLabels(r.target, translate);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: LABELS });
}

// Whether a text is written in the other language than the interface's, from its common words, code left out.
const COMMON_WORDS = {
  en: new Set('the and of to is with for that this not you what when are be it on or by from which do does have has should must each'.split(' ')),
  fr: new Set('le la les des et du un une est pour que qui dans pas avec sur au aux ce cette sont être il elle ne se en par fait chaque'.split(' ')),
};
export function isForeignText(text, lang) {
  const prose = String(text ?? '').replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ').toLowerCase();
  const words = prose.match(/[a-zàâçéèêëîïôûùüÿœ']+/g) ?? [];
  const count = (l) => words.filter((w) => COMMON_WORDS[l].has(w)).length;
  const other = lang === 'en' ? 'fr' : 'en';
  return count(other) >= 3 && count(other) > 2 * count(lang === 'en' ? 'en' : 'fr');
}
