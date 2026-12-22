import { el, toast } from './api.js';
import { showTranslated } from './translate.js';
import { markdown, lineDiff, ansiNodes, pathPieces, jsonOf, withoutReminders, RESULT_FOLD } from './format.js';
import { uiButton } from './ui.js';
import { jsonTree } from './jsontree.js';

// Shell code, lightly coloured: comments, strings, flags and operators. Built from text nodes only.
const SHELL_TOKEN = /(#[^\n]*)|('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")|(\s--?[A-Za-z][\w-]*)|(&&|\|\||\||;|>>?|<|\$\([^)]*\)|\$\{?\w+\}?)/g;
export function shellNodes(code = '') {
  const out = [];
  let last = 0;
  for (const m of code.matchAll(SHELL_TOKEN)) {
    if (m.index > last) out.push(code.slice(last, m.index));
    const cls = m[1] ? 'sh-comment' : m[2] ? 'sh-string' : m[3] ? 'sh-flag' : 'sh-op';
    out.push(el('span', { class: cls }, m[0]));
    last = m.index + m[0].length;
  }
  out.push(code.slice(last));
  return out;
}

const copyButton = (text) => uiButton('Copier', { size: 'sm', class: 'tb-copy', onclick: async (e) => { e.stopPropagation(); await navigator.clipboard?.writeText(text).catch(() => {}); toast('Copié.'); } });

function codeBlock(text, { isShell = false, label = null } = {}) {
  return el('div', { class: 'tb-code' },
    el('div', { class: 'tb-code-head' }, el('span', {}, label ?? (isShell ? 'bash' : '')), copyButton(text)),
    el('pre', { class: isShell ? 'is-shell' : '' }, ...(isShell ? shellNodes(text) : [text])));
}

const DIFF_MARK = { add: '+', del: '−', same: ' ' };

function diffBlock(oldText = '', newText = '') {
  const rows = lineDiff(oldText, newText);
  return el('pre', { class: 'tb-diff' }, ...rows.map(([kind, line]) => (kind === 'gap'
    ? el('span', { class: 'd-gap' }, `… ${line} ligne${line > 1 ? 's' : ''} inchangée${line > 1 ? 's' : ''}`, '\n')
    : el('span', { class: `d-${kind}` }, `${DIFF_MARK[kind]} ${line}\n`))));
}

// What a tool call did, in full: the real code for Bash, a diff for an edit, a checklist for todos.
// Opened, a call reads as it was made: the tool's real name, then its parameters as written.
export function toolBody(e, result = null, openPath = () => {}) {
  const body = toolBodyOf(e);
  body.prepend(el('p', { class: 'tb-raw' }, e.name));
  if (result) body.append(toolResultNode(result, openPath));
  return body;
}

const SGR = /\u001b\[/;

function resultTextNodes(text, openPath) {
  if (SGR.test(text)) return ansiNodes(text, el);
  return pathPieces(text).map((piece) => (typeof piece === 'string' ? piece
    : uiButton(piece.text, { class: 'tr-path', title: piece.line ? `Ouvrir ${piece.path}, ligne ${piece.line}` : `Ouvrir ${piece.path}`, onclick: (ev) => { ev.stopPropagation(); openPath(piece.path, piece.line); } })));
}

// What a call returned: folded past a few KB, JSON as a tree, errors in red, file paths that open.
export function toolResultNode(result, openPath = () => {}) {
  const { text, reminders } = withoutReminders(result.text ?? '');
  const parts = [];
  const value = jsonOf(text);
  if (value !== undefined && typeof value === 'object') parts.push(jsonTree(value, { depthOpen: 1 }));
  else if (text) {
    const isLong = text.length > RESULT_FOLD;
    const pre = el('pre', { class: 'tr-text' }, ...resultTextNodes(isLong ? text.slice(0, RESULT_FOLD) : text, openPath));
    parts.push(pre);
    if (isLong) {
      const more = uiButton(`Voir plus (${(text.length - RESULT_FOLD).toLocaleString('fr-FR')} caractères)`, { size: 'sm', class: 'tr-more', onclick: () => { pre.replaceChildren(...resultTextNodes(text, openPath)); more.remove(); } });
      parts.push(more);
    }
  } else parts.push(el('p', { class: 'tb-meta muted' }, 'Aucune sortie.'));
  if (result.size > (result.text ?? '').length) parts.push(el('p', { class: 'tb-meta muted' }, `… ${(result.size - result.text.length).toLocaleString('fr-FR')} caractères non gardés.`));
  for (const r of reminders) parts.push(el('details', { class: 'tr-reminder' }, el('summary', {}, 'Rappel du système'), el('pre', {}, r)));
  return el('div', { class: `tool-result${result.isError ? ' is-error' : ''}` }, el('p', { class: 'tb-raw' }, result.isError ? 'Résultat : erreur' : 'Résultat'), ...parts);
}

function argRow(key, value) {
  const isText = typeof value === 'string';
  if (isText && value.length <= 80 && !value.includes('\n')) return [el('dt', {}, key), el('dd', {}, value)];
  if (value !== null && typeof value === 'object') return [el('dt', {}, key), el('dd', {}, jsonTree(value, { depthOpen: 1 }))];
  return [el('dt', {}, key), el('dd', {}, isText ? el('pre', { class: 'tb-val' }, value) : String(value))];
}

function toolBodyOf(e) {
  const i = e.input ?? {};
  switch (e.name) {
    case 'Bash': return el('div', { class: 'tool-body' }, codeBlock(String(i.command ?? e.summary ?? ''), { isShell: true }),
      i.run_in_background || i.timeout ? el('p', { class: 'tb-meta muted' }, [i.run_in_background ? 'en arrière-plan' : null, i.timeout ? `délai ${Math.round(i.timeout / 1000)} s` : null].filter(Boolean).join(' · ')) : '');
    case 'Edit': return el('div', { class: 'tool-body' }, el('p', { class: 'tb-path' }, i.file_path ?? ''), diffBlock(i.old_string, i.new_string));
    case 'MultiEdit': return el('div', { class: 'tool-body' }, el('p', { class: 'tb-path' }, i.file_path ?? ''), ...(i.edits ?? []).map((x) => diffBlock(x.old_string, x.new_string)));
    case 'Write': return el('div', { class: 'tool-body' }, el('p', { class: 'tb-path' }, i.file_path ?? ''), codeBlock(String(i.content ?? ''), { label: String(i.file_path ?? '').split('.').pop() }));
    case 'Agent': case 'Task': {
      const prompt = String(i.prompt ?? '');
      const md = el('div', { class: 'tb-md', html: markdown(prompt) });
      showTranslated(md, prompt, (t) => [el('div', { html: markdown(t) })]);
      return el('div', { class: 'tool-body' }, md);
    }
    case 'TodoWrite': return el('ul', { class: 'tool-body tb-todos' }, ...(i.todos ?? []).map((t) => el('li', { class: `is-${t.status}` }, el('span', { class: 'tt-box', 'aria-hidden': 'true' }, t.status === 'completed' ? '✓' : t.status === 'in_progress' ? '◐' : ''), t.content ?? t.activeForm ?? '')));
    case 'Read': return el('div', { class: 'tool-body' }, el('p', { class: 'tb-path' }, i.file_path ?? ''), i.offset || i.limit ? el('p', { class: 'tb-meta muted' }, `lignes ${i.offset ?? 1} à ${(i.offset ?? 1) + (i.limit ?? 0)}`) : '');
    default: return el('div', { class: 'tool-body' }, Object.keys(i).length ? el('dl', { class: 'tb-args' }, ...Object.entries(i).flatMap(([k, v]) => argRow(k, v))) : el('p', { class: 'tb-meta muted' }, 'Sans paramètre.'));
  }
}
