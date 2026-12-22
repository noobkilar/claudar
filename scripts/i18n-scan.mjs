// Finds the French text the interface shows: string literals in web/*.js, and
// the text and labelling attributes of web/page.html. Prompts sent to Claude are not interface text.
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = join(dirname(fileURLToPath(import.meta.url)), '..', 'web');
const FRENCH = /[àâçéèêëîïôûùœÀÂÇÉÈÊÎÔÛ’«»]|\b(le|la|les|des|du|une|un|et|ou|pour|dans|sur|avec|sans|pas|aucun|aucune|cette|ce|ses|son|sa|tes|ton|ta|qui|que)\b/;
const UI_LINE = /\bel\(|toast\(|\b(title|label|hint|placeholder|aria-label|text|summary|why|message)\s*:|choice\(|confirm|textContent|\.append\(|\bui[A-Z]\w*\(|\bui\.\w+\(/;
const SKIP_FILES = new Set(['i18n.js', 'i18n-en.js']);

// A template literal becomes a pattern: each ${…} is {}.
const shape = (raw) => raw.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '{}');

const unescape = (raw) => raw.replace(/\\(.)/g, (_, c) => ({ n: '\n', t: '\t' })[c] ?? c);

export function scanSource(text) {
  const found = [];
  const lines = text.split('\n');
  let inPrompt = false;
  for (const line of lines) {
    if (/^\s*(\/\/|\*)/.test(line)) continue;
    if (/_PROMPT\b\s*=|prompt\s*[:=]\s*[`'"]/.test(line)) { inPrompt = !/[`'"];?\s*$/.test(line.trim()) || /`[^`]*$/.test(line); continue; }
    if (inPrompt) { if (/`/.test(line)) inPrompt = false; continue; }
    for (const m of line.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)) {
      const raw = m[1] ?? m[2] ?? m[3];
      const isUiLine = UI_LINE.test(line);
      const isWordy = /^[A-ZÀ-Ý][A-Za-zÀ-ÿ’' ,.:!?«»()-]{2,}$/.test(raw) && /[a-zà-ÿ]/.test(raw);
      if (!raw || !/[a-zA-Zà-ÿ]{2}/.test(raw) || !(FRENCH.test(raw) || (isUiLine && isWordy))) continue;
      if (/^[\w.-]+$/.test(raw) && !/[à-ÿ]/.test(raw)) continue;
      if (/^(\/|\.|#|\[|<|https?:)/.test(raw) || /[{};]\s*$/.test(raw.trim()) && /:\s/.test(raw) && /[a-z-]+:\s/.test(raw)) continue;
      const text = unescape(m[3] != null ? shape(raw) : raw);
      // A piece of code caught between two template literals is not text.
      if (/\$\{|\?\s*'|'\s*:|\b[a-z]\.\w+\b.*[?:]/.test(text)) continue;
      found.push(text);
    }
  }
  return found;
}

export function scanHtml(text) {
  const body = text.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, '');
  const found = [];
  for (const m of body.matchAll(/>([^<>]*[a-zA-Zà-ÿ]{2}[^<>]*)</g)) { const t = m[1].trim(); if (t && FRENCH.test(t)) found.push(t); }
  for (const m of body.matchAll(/\b(?:title|placeholder|aria-label|data-hint)="([^"]+)"/g)) if (FRENCH.test(m[1])) found.push(m[1]);
  return found;
}

export function interfaceStrings() {
  const all = new Map();
  for (const f of readdirSync(web).filter((f) => f.endsWith('.js') && !SKIP_FILES.has(f))) for (const s of scanSource(readFileSync(join(web, f), 'utf8'))) if (!all.has(s)) all.set(s, f);
  for (const s of scanHtml(readFileSync(join(web, 'page.html'), 'utf8'))) if (!all.has(s)) all.set(s, 'page.html');
  return all;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) { let i = 0; for (const [s, f] of interfaceStrings()) console.log(`${++i}\t${f}\t${JSON.stringify(s)}`); }
