import { isGraphLang, graphSvg } from './graph.js';

// The workstation's profile as GET /state gives it (server/profile.mjs publicProfile); tests set their own.
let PROFILE = { startRepo: null, worktreeRoots: [], ticketSource: '(?:[A-Z][A-Z0-9]{1,9})-\\d+', gitlab: null, jiraSite: null, has: {} };
export function setProfile(p) { PROFILE = { ...PROFILE, ...(p ?? {}) }; }
export const webProfile = () => PROFILE;
// Slack opens in its desktop app: `slack://` needs the workspace's team id, and without one there is
// no link rather than a web page.
export const slackAppLink = ({ teamId, channelId, ts = null }) => (teamId && channelId ? `slack://channel?team=${teamId}&id=${channelId}${ts ? `&message=${ts}` : ''}` : null);
export const jiraLinkOf = (key) => (PROFILE.jiraSite && key ? `${PROFILE.jiraSite.replace(/\/+$/, '')}/browse/${key}` : null);
// Pure helpers shared by the page and its tests. The page build strips the `export` keywords.

export function formatTokens(n) {
  const value = Math.round(Number(n) || 0);
  if (value >= 1_000_000) return `${(Math.floor(value / 100_000) / 10).toFixed(1).replace(".", ",").replace(/,0$/, "")}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(value);
}

export function keepAliveWarningText(costPerHour) {
  return `environ ${Math.round(costPerHour / 10_000) * 10}k tokens par heure`;
}

export const keepWarmTitle = (r) => (r.keepAliveWarning ? `Gardée au chaud : ${keepAliveWarningText(r.keepAliveCostPerHour ?? 0)}` : 'Gardée au chaud');

export const fillPercent = (x) => `${Math.round((Number(x) || 0) * 100)} %`;

export function relativeTime(iso, now = Date.now()) {
  const ms = now - Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  return `il y a ${Math.round(hours / 24)} j`;
}

export const durationText = (ms) => {
  const s = Math.round((Number(ms) || 0) / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
};

// A sentence is found by its first words, and chatmode may
// prepend an announcement that hides them.
const WORD = /[\p{L}\p{N}_]+/gu;
const PREFIX_WORDS = 4;
const SKIPPABLE_LEADING_WORDS = 6;

export const wordsOf = (text) => (String(text).match(WORD) ?? []).map((w) => w.toLowerCase());

export function locate(stream, wanted, begin = 0) {
  for (let skipped = 0; skipped <= Math.min(SKIPPABLE_LEADING_WORDS, wanted.length - 1); skipped++) {
    const rest = wanted.slice(skipped);
    const prefix = rest.slice(0, PREFIX_WORDS);
    if (!prefix.length) return null;
    for (let position = begin; position <= stream.length - prefix.length; position++) {
      if (prefix.every((w, i) => stream[position + i] === w)) return [position, Math.min(stream.length, position + rest.length)];
    }
  }
  return null;
}

export const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// A bare URL, not one already in a link: what precedes it is never a quote, a parenthesis or a tag end.
const BARE_URL_HTML = /(^|[^"(>=\w/])(https?:\/\/[^\s<\u0000\u0001]+[^\s<\u0000\u0001.,;:!?)\]'"])/g;
const BARE_URL = /https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]']/g;

// Plain text with its URLs as links, for text that is not markdown (what the developer typed).
export function linkedText(text) {
  const out = [];
  let last = 0;
  for (const m of String(text ?? '').matchAll(BARE_URL)) {
    if (m.index > last) out.push(document.createTextNode(text.slice(last, m.index)));
    const a = document.createElement('a');
    Object.assign(a, { href: m[0], target: '_blank', rel: 'noopener', textContent: m[0] });
    out.push(a);
    last = m.index + m[0].length;
  }
  if (last < String(text ?? '').length) out.push(document.createTextNode(String(text).slice(last)));
  return out;
}

// Slack's own markup, as Slack shows it: *bold*, _italic_, ~strike~, <url|label>, mentions, :emoji:.
// The connector also takes markdown links and **bold**. An emoji not listed stays as its code.
const SLACK_EMOJI = {
  white_check_mark: '✅', heavy_check_mark: '✔️', ballot_box_with_check: '☑️', x: '❌', warning: '⚠️', rotating_light: '🚨', no_entry: '⛔', stop_sign: '🛑',
  rocket: '🚀', tada: '🎉', sparkles: '✨', fire: '🔥', boom: '💥', zap: '⚡', checkered_flag: '🏁', eyes: '👀', point_right: '👉', point_down: '👇',
  red_circle: '🔴', large_green_circle: '🟢', green_circle: '🟢', large_yellow_circle: '🟡', yellow_circle: '🟡', large_orange_circle: '🟠', orange_circle: '🟠', large_blue_circle: '🔵', blue_circle: '🔵', white_circle: '⚪', black_circle: '⚫',
  hourglass: '⌛', hourglass_flowing_sand: '⏳', memo: '📝', clipboard: '📋', pushpin: '📌', calendar: '📅', date: '📅', bell: '🔔', bulb: '💡', mag: '🔍', link: '🔗', lock: '🔒', package: '📦',
  bug: '🐛', wrench: '🔧', hammer_and_wrench: '🛠️', gear: '⚙️', construction: '🚧', test_tube: '🧪', broom: '🧹', arrows_counterclockwise: '🔄', repeat: '🔁', rewind: '⏪', arrow_right: '➡️',
  information_source: 'ℹ️', question: '❓', exclamation: '❗', heavy_exclamation_mark: '❗', heavy_plus_sign: '➕', heavy_minus_sign: '➖', speech_balloon: '💬', chart_with_upwards_trend: '📈',
  thumbsup: '👍', '+1': '👍', thumbsdown: '👎', '-1': '👎', ok_hand: '👌', pray: '🙏', clap: '👏', raised_hands: '🙌', muscle: '💪', wave: '👋', smile: '😄', slightly_smiling_face: '🙂', thinking_face: '🤔', sweat_smile: '😅',
};
const SLACK_TOKEN = /`([^`\n]+)`|<(https?:\/\/[^|>\s]+)(?:\|([^>]*))?>|<@([UW][A-Z0-9]+)(?:\|([^>]*))?>|<#(C[A-Z0-9]+)(?:\|([^>]*))?>|<!(here|channel|everyone)[^>]*>|\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]'])/g;
const slackLink = (url, label) => `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">${slackStyled(escapeHtml(label))}</a>`;
const slackStyled = (html) => html
  .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
  .replace(/(^|[^\w*])\*([^*\s](?:[^*\n]*[^*\s])?)\*(?![\w*])/g, '$1<strong>$2</strong>')
  .replace(/(^|[^\w])_([^_\s](?:[^_\n]*[^_\s])?)_(?!\w)/g, '$1<em>$2</em>')
  .replace(/(^|[^\w~])~([^~\s](?:[^~\n]*[^~\s])?)~(?![\w~])/g, '$1<del>$2</del>')
  .replace(/:([a-z0-9_+-]+):/g, (code, name) => SLACK_EMOJI[name] ?? code);

function slackInline(text) {
  let html = '';
  let last = 0;
  for (const m of text.matchAll(SLACK_TOKEN)) {
    html += slackStyled(escapeHtml(text.slice(last, m.index)));
    const [whole, code, url, label, user, userName, channel, channelName, special, mdLabel, mdUrl, bare] = m;
    if (code != null) html += `<code>${escapeHtml(code)}</code>`;
    else if (url) html += slackLink(url, label || url);
    else if (user) html += `<span class="slack-mention">@${escapeHtml(userName || user)}</span>`;
    else if (channel) html += `<span class="slack-mention">#${escapeHtml(channelName || channel)}</span>`;
    else if (special) html += `<span class="slack-mention">@${special}</span>`;
    else if (mdUrl) html += slackLink(mdUrl, mdLabel);
    else if (bare) html += slackLink(bare, bare);
    else html += escapeHtml(whole);
    last = m.index + whole.length;
  }
  return html + slackStyled(escapeHtml(text.slice(last)));
}

export function slackMrkdwn(source) {
  const lines = String(source ?? '').split('\n');
  const out = [];
  let para = [];
  const flush = () => { if (para.length) out.push(`<p>${para.join('<br>')}</p>`); para = []; };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trimStart().startsWith('```')) {
      flush();
      const body = [];
      let rest = line.trimStart().slice(3);
      while (!rest.includes('```') && i + 1 < lines.length) { body.push(rest); rest = lines[++i]; }
      body.push(rest.split('```')[0]);
      out.push(`<pre>${escapeHtml(body.join('\n').replace(/^\n|\n$/g, ''))}</pre>`);
      continue;
    }
    if (/^>\s?/.test(line)) {
      flush();
      const quote = [];
      for (; i < lines.length && /^>\s?/.test(lines[i]); i++) quote.push(slackInline(lines[i].replace(/^>\s?/, '')));
      i--;
      out.push(`<blockquote>${quote.join('<br>')}</blockquote>`);
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    para.push(slackInline(line));
  }
  flush();
  return out.join('');
}

const emphasized = (html) => html
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  .replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\w)/g, '$1<em>$2</em>');

// Code spans and finished anchors are set aside as \u0000n\u0000 and \u0001n\u0001: no later pass may
// read them, and no URL may hold one.
const PR_URL = /^https?:\/\/[^/]+\/(?:[^/]+\/)*?([^/]+)\/(?:pull\/(\d+)|-\/merge_requests\/(\d+))(?:[/?#].*)?$/;
const CODE_FILE_PATH = /^(\/[\w.@+-]+){2,}\.\w+(:\d+)?$/;

function linkOf(url, label, kind) {
  return `<a class="chip chip-${kind}" href="${url}" target="_blank" rel="noopener">${label}</a>`;
}

function urlLink(url) {
  const pr = PR_URL.exec(url);
  if (!pr) return `<a href="${url}" target="_blank" rel="noopener">${url}</a>`;
  return linkOf(url, `${pr[1]} ${pr[2] ? '#' + pr[2] : '!' + pr[3]}`, 'pr');
}

function ticketChips(html, links) {
  if (!webProfile().jiraSite) return html;
  const key = new RegExp(`(?<![\\w/#.-])(?:${webProfile().ticketSource})(?![\\w-])`, 'g');
  return html.replace(key, (found) => `\u0001${links.push(linkOf(escapeHtml(jiraLinkOf(found)), found, 'ticket')) - 1}\u0001`);
}

function codeNode(code) {
  const path = CODE_FILE_PATH.exec(code);
  const plain = `<code>${code}</code>`;
  return path ? `<a class="chip chip-path" href="#" data-path="${code.replace(/:\d+$/, '')}">${plain}</a>` : plain;
}

function inline(text) {
  const codes = [];
  const links = [];
  let html = escapeHtml(String(text).replace(/[\u0000\u0001]/g, '')).replace(/`([^`]+)`/g, (_, code) => `\u0000${codes.push(code) - 1}\u0000`);
  html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s\u0000\u0001]+)\)/g, (_, label, url) => `\u0001${links.push(`<a href="${url}" target="_blank" rel="noopener">${emphasized(label)}</a>`) - 1}\u0001`);
  html = ticketChips(emphasized(html)
    .replace(/\[([^\]]+)\]\(([^)]*)\)/g, '$1'), links)
    .replace(BARE_URL_HTML, (_, before, url) => before + urlLink(url))
    .replace(/\u0001(\d+)\u0001/g, (_, i) => links[Number(i)]);
  // A `! command` is one the developer is asked to run: boxed, with its Copier.
  return html.replace(/\u0000(\d+)\u0000/g, (_, i) => (/^!\s*[A-Za-z][\w.-]+/.test(codes[Number(i)]) ? `<span class="code-block cmd-run"><code>${codes[Number(i)]}</code><button type="button" class="code-copy">Copier</button></span>` : codeNode(codes[Number(i)])));
}

const tableCells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
const ALIGN_CLASS = { c: ' class="al-c"', r: ' class="al-r"' };
const alignOf = (cell) => (/^:-+:$/.test(cell) ? 'c' : /^-+:$/.test(cell) ? 'r' : 'l');
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const LIST_ITEM = /^(\s*)([-*+]|\d+\.)\s+(.*)$/;
const TASK = /^\[([ xX])\]\s+/;

// A list as a tree: an item owns the lines indented under it, which are read as markdown again.
function listHtml(lines) {
  const first = LIST_ITEM.exec(lines[0]);
  const base = first[1].length;
  const isOrdered = /\d/.test(first[2]);
  const items = [];
  for (let i = 0; i < lines.length; i++) {
    const m = LIST_ITEM.exec(lines[i]);
    if (!m || m[1].length > base) {
      items.at(-1)?.rest.push(lines[i]);
      continue;
    }
    if (/\d/.test(m[2]) !== isOrdered) {
      items.at(-1)?.rest.push(lines[i]);
      continue;
    }
    items.push({ text: m[3], rest: [] });
  }
  const tag = isOrdered ? 'ol' : 'ul';
  const start = isOrdered && Number(/\d+/.exec(first[2])[0]) !== 1 ? ` start="${/\d+/.exec(first[2])[0]}"` : '';
  const body = items.map((it) => {
    const task = TASK.exec(it.text);
    const text = task ? it.text.slice(task[0].length) : it.text;
    const nested = it.rest.length ? markdown(it.rest.map((l) => l.slice(Math.min(l.length - l.trimStart().length, base + 2))).join('\n')) : '';
    const box = task ? `<span class="task-box" aria-hidden="true">${task[1] === ' ' ? '' : '✓'}</span>` : '';
    const cls = task ? ` class="task${task[1] === ' ' ? '' : ' is-done'}"` : '';
    return `<li${cls}>${box}${inline(text)}${nested}</li>`;
  }).join('');
  return `<${tag}${start}>${body}</${tag}>`;
}

// A light highlighter, the same for every language: comments, strings, numbers and common keywords.
// It reads tokens left to right, so nothing inside a string or a comment is coloured twice.
const KEYWORDS = new Set('const let var function return if else for while do switch case break continue new class extends import export from default async await try catch finally throw typeof instanceof in of this null undefined true false def elif lambda pass with as yield None True False public private protected static readonly interface type enum fn mut struct impl use match then fi done esac echo local'.split(' '));
const TOKEN = /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/|--[^\n]*)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(\b\d[\d_.]*\b)|([A-Za-z_$][\w$]*)/g;
const COMMENT_STYLE = { '//': /^(js|ts|jsx|tsx|javascript|typescript|php|java|c|cpp|cs|go|rust|rs|swift|kotlin|scss|css|json|jsonc|vue|)$/i, '#': /^(bash|sh|shell|zsh|python|py|ruby|rb|yaml|yml|toml|ini|dockerfile|make|makefile|perl|r|)$/i, '--': /^(sql|lua|haskell|hs)$/i };

function highlight(code, lang) {
  // A block with no language is often a diagram or an output: colouring its digits is noise.
  if (!lang) return escapeHtml(code);
  let html = '';
  let last = 0;
  for (const m of code.matchAll(TOKEN)) {
    const [text, comment, string, number, word] = m;
    let cls = null;
    if (comment) {
      const opener = comment.startsWith('/*') ? '//' : comment.startsWith('//') ? '//' : comment.startsWith('#') ? '#' : '--';
      cls = COMMENT_STYLE[opener].test(lang) ? 'tk-com' : null;
    } else if (string) cls = 'tk-str';
    else if (number) cls = 'tk-num';
    else if (word && KEYWORDS.has(word)) cls = 'tk-kw';
    if (!cls) continue;
    html += escapeHtml(code.slice(last, m.index)) + `<span class="${cls}">${escapeHtml(text)}</span>`;
    last = m.index + text.length;
  }
  return html + escapeHtml(code.slice(last));
}

const DIFF_MAX_CELLS = 4_000_000;

export function lineDiff(oldText = '', newText = '', { context = 3 } = {}) {
  const a = oldText === '' ? [] : String(oldText).split('\n');
  const b = newText === '' ? [] : String(newText).split('\n');
  let rows;
  if (a.length * b.length > DIFF_MAX_CELLS) rows = [...a.map((l) => ['del', l]), ...b.map((l) => ['add', l])];
  else {
    const table = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    rows = [];
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) { rows.push(['same', a[i]]); i++; j++; }
      else if (i < a.length && (j === b.length || table[i + 1][j] >= table[i][j + 1])) rows.push(['del', a[i++]]);
      else rows.push(['add', b[j++]]);
    }
  }
  if (rows.every(([kind]) => kind === 'same')) return rows;
  const out = [];
  for (let k = 0; k < rows.length;) {
    if (rows[k][0] !== 'same') { out.push(rows[k++]); continue; }
    let end = k;
    while (end < rows.length && rows[end][0] === 'same') end++;
    const run = rows.slice(k, end);
    const isFirst = k === 0;
    const isLast = end === rows.length;
    const head = isFirst ? 0 : context;
    const tail = isLast ? 0 : context;
    if (run.length > head + tail + 1) out.push(...run.slice(0, head), ['gap', String(run.length - head - tail)], ...run.slice(run.length - tail));
    else out.push(...run);
    k = end;
  }
  return out;
}

const DIFF_LANGS = /^(diff|patch)$/i;

function diffLines(code) {
  return code.split('\n').map((line) => {
    const kind = /^(@@|diff |index |---|\+\+\+)/.test(line) ? 'hunk' : line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : 'same';
    return `<span class="d-${kind}">${escapeHtml(line)}</span>`;
  }).join('');
}

export function markdown(source) {
  const lines = String(source ?? '').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line)) {
      const lang = line.slice(3).trim().split(/\s/)[0].replace(/[^\w+#.-]/g, '');
      const body = [];
      for (i++; i < lines.length && !/^```/.test(lines[i]); i++) body.push(lines[i]);
      i++;
      const svg = isGraphLang(lang) ? graphSvg(body.join('\n'), lang) : null;
      if (svg) { out.push(`<figure class="graph-block" data-lang="${lang}">${svg}</figure>`); continue; }
      out.push(`<figure class="code-block" data-lang="${lang}"><figcaption><span class="code-lang">${lang || 'code'}</span><button type="button" class="code-copy">Copier</button></figcaption><pre><code>${DIFF_LANGS.test(lang) ? diffLines(body.join('\n')) : highlight(body.join('\n'), lang)}</code></pre></figure>`);
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      const level = Math.min(heading[1].length + 2, 6);
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      i++;
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? '')) {
      const head = tableCells(line);
      const aligns = tableCells(lines[i + 1]).map(alignOf);
      const cell = (tag) => (c, n) => `<${tag}${ALIGN_CLASS[aligns[n]] ?? ''}>${inline(c)}</${tag}>`;
      const rows = [];
      for (i += 2; i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]); i++) rows.push(tableCells(lines[i]));
      out.push(`<div class="table-scroll"><table><thead><tr>${head.map(cell('th')).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map(cell('td')).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (RULE.test(line)) {
      out.push('<hr>');
      i++;
      continue;
    }
    if (LIST_ITEM.test(line)) {
      const block = [];
      for (; i < lines.length && (LIST_ITEM.test(lines[i]) || (/^\s+\S/.test(lines[i]) && block.length) || (!lines[i].trim() && LIST_ITEM.test(lines[i + 1] ?? '') && /^\s/.test(lines[i + 1]))); i++) block.push(lines[i]);
      out.push(listHtml(block.filter((l) => l.trim())));
      continue;
    }
    if (/^>/.test(line)) {
      const quote = [];
      for (; i < lines.length && /^>/.test(lines[i]); i++) quote.push(lines[i].replace(/^>\s?/, ''));
      out.push(`<blockquote>${markdown(quote.join('\n'))}</blockquote>`);
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const para = [];
    for (; i < lines.length && lines[i].trim() && !/^(```|#{1,4}\s|\s*([-*+]|\d+\.)\s+|>)/.test(lines[i]) && !RULE.test(lines[i]); i++) para.push(lines[i]);
    if (!para.length) {
      para.push(lines[i]);
      i++;
    }
    out.push(`<p>${para.map(inline).join('<br>')}</p>`);
  }
  return out.join('');
}

const toBase64Url = (text) => {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export const encodeStart = (value) => toBase64Url(JSON.stringify(value));

export function decodeStartParam(param) {
  try {
    const binary = atob(String(param).replace(/-/g, '+').replace(/_/g, '/'));
    const value = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))));
    if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.prompt !== 'string') return null;
    const text = (v) => (typeof v === 'string' ? v : null);
    return { title: text(value.title), prompt: value.prompt, repo: text(value.repo), todo: text(value.todo) };
  } catch {
    return null;
  }
}

export const isInterruptible = (row) => row?.status === 'working';

export function composerKeyAction(e, { suggestion = null, value = '' } = {}) {
  if (e.key === 'Tab' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) return suggestion && !value ? 'accept' : null;
  if (e.key === 'Escape') return 'interrupt';
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return null;
  // A textarea inserts nothing on Alt+Enter by itself: the composer inserts the line break.
  if (e.altKey) return 'newline';
  return 'send';
}

const FIELD_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

export function isTypingField(target) {
  return Boolean(target && (FIELD_TAGS.has(target.tagName) || target.isContentEditable));
}

export function typesIntoComposer(e, { isDialogOpen = false } = {}) {
  if (isDialogOpen || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return false;
  return e.key.length === 1 && !isTypingField(e.target);
}

// Every kind of entry the conversation shows, with the display modes it accepts and its default.
export const MESSAGE_TYPES = [
  { key: 'prompt', label: 'Tes messages', icon: '💬', hint: 'Un message que tu as écrit à la session.', modes: ['open', 'hidden'], byDefault: 'open' },
  { key: 'command', label: 'Commandes (/…)', icon: '⌘', hint: 'Une commande slash que tu as lancée, comme /code-review.', modes: ['open', 'hidden'], byDefault: 'open' },
  { key: 'reply', label: 'Réponses de Claude', icon: '✳', hint: 'Le texte que Claude t’écrit.', modes: ['open', 'hidden'], byDefault: 'open' },
  { key: 'thinking', label: 'Réflexion', icon: '💭', hint: 'Ce que Claude se dit avant d’agir : son raisonnement, que Claude Code ne montre pas par défaut.', modes: ['open', 'folded', 'hidden'], byDefault: 'open' },
  { key: 'question', label: 'Questions de Claude', icon: '❓', hint: 'Une question à choix que Claude te pose et qui bloque la session jusqu’à ta réponse.', modes: ['open', 'hidden'], byDefault: 'open' },
  { key: 'answer', label: 'Tes réponses aux questions', icon: '✅', hint: 'Le choix que tu as fait à une question de Claude.', modes: ['open', 'hidden'], byDefault: 'open' },
  { key: 'tool_shell', label: 'Outil Bash', icon: '⌨️', hint: 'Bash : une commande lancée dans le terminal (git, tests, scripts).', modes: ['open', 'folded', 'hidden'], byDefault: 'folded' },
  { key: 'tool_read', label: 'Lecture et recherche (Read, Grep, Glob)', icon: '🔍', hint: 'Lecture et recherche : Claude ouvre un fichier (Read) ou cherche dans le code (Grep, Glob).', modes: ['open', 'folded', 'hidden'], byDefault: 'folded' },
  { key: 'tool_edit', label: 'Modifications (Edit, Write)', icon: '✏️', hint: 'Modification : Claude change un fichier existant (Edit) ou en écrit un nouveau (Write).', modes: ['open', 'folded', 'hidden'], byDefault: 'folded' },
  { key: 'tool_agent', label: 'Agents et skills', icon: '🤖', hint: 'Agents et skills : Claude délègue à un sous-agent ou charge un skill.', modes: ['open', 'folded', 'hidden'], byDefault: 'folded' },
  { key: 'tool_web', label: 'Web (WebFetch, WebSearch)', icon: '🌐', hint: 'Web : Claude lit une page (WebFetch) ou cherche sur le web (WebSearch).', modes: ['open', 'folded', 'hidden'], byDefault: 'folded' },
  { key: 'tool_mcp', label: 'Connecteurs MCP', icon: '🔌', hint: 'Connecteur MCP : un appel à un service branché, comme Jira, Slack ou GitLab.', modes: ['open', 'folded', 'hidden'], byDefault: 'folded' },
  { key: 'tool_task', label: 'Tâches et plan', icon: '📋', hint: 'Tâches et plan : la liste de tâches de Claude, ses outils de plan et la recherche d’outils.', modes: ['open', 'folded', 'hidden'], byDefault: 'folded' },
  { key: 'tool_other', label: 'Autres outils', icon: '🔧', hint: 'Un autre outil, qui n’entre dans aucune famille ci-dessus.', modes: ['open', 'folded', 'hidden'], byDefault: 'folded' },
  { key: 'turn', label: 'Fins de tour', icon: '⏱', hint: 'La fin d’un tour de Claude, avec sa durée.', modes: ['open', 'hidden'], byDefault: 'open' },
  { key: 'compact', label: 'Compactions', icon: '⇊', hint: 'Le moment où Claude Code a résumé la conversation pour libérer le contexte, avec le résumé qu’il s’est donné.', modes: ['open', 'hidden'], byDefault: 'open' },
  { key: 'interrupt', label: 'Interruptions', icon: '⏹', hint: 'Le moment où le tour a été interrompu (Échap).', modes: ['open', 'hidden'], byDefault: 'open' },
];

export const DISPLAY_MODE_LABEL = { open: 'Affiché', folded: 'Replié', hidden: 'Masqué' };

const TOOL_FAMILIES = [
  ['tool_shell', /^(Bash|BashOutput|KillShell|KillBash|Monitor)$/],
  ['tool_edit', /^(Edit|MultiEdit|Write|NotebookEdit)$/],
  ['tool_read', /^(Read|Grep|Glob|LS|NotebookRead)$/],
  ['tool_agent', /^(Agent|Task|Skill|Workflow|SendMessage)$/],
  ['tool_web', /^(WebFetch|WebSearch)$/],
  ['tool_mcp', /^mcp__/],
  ['tool_task', /^(TodoWrite|TaskCreate|TaskUpdate|TaskList|TaskGet|ExitPlanMode|EnterPlanMode|AskUserQuestion|ToolSearch)$/],
];

export function messageTypeOf(entry) {
  if (entry.kind === 'compact_summary') return 'compact';
  if (entry.kind !== 'tool') return entry.kind;
  return TOOL_FAMILIES.find(([, pattern]) => pattern.test(entry.name ?? ''))?.[0] ?? 'tool_other';
}

export function displayModeOf(display, typeKey) {
  const type = MESSAGE_TYPES.find((t) => t.key === typeKey);
  if (!type) return 'open';
  const saved = display?.[typeKey];
  return type.modes.includes(saved) ? saved : type.byDefault;
}

const TURN_STARTS = new Set(['prompt', 'command', 'answer']);

export function workingActivity(entries, nowMs) {
  let start = -1;
  for (let i = entries.length - 1; i >= 0; i--) if (TURN_STARTS.has(entries[i].kind)) { start = i; break; }
  const since = start >= 0 ? Date.parse(entries[start].at) : NaN;
  const turn = entries.slice(start + 1);
  const last = turn.filter((e) => e.kind !== 'tool_result').at(-1);
  const isAnswered = last?.kind === 'tool' && turn.some((e) => e.kind === 'tool_result' && e.id === last.id);
  const label = last?.kind === 'tool' && !isAnswered ? `Claude utilise ${last.name}` : last?.kind === 'reply' ? 'Claude écrit' : 'Claude réfléchit';
  const lastAt = Date.parse(turn.at(-1)?.at ?? entries[start]?.at);
  return {
    label,
    detail: last?.kind === 'tool' && !isAnswered ? last.summary || null : null,
    tool: last?.kind === 'tool' && !isAnswered ? last : null,
    steps: turn.filter((e) => e.kind === 'tool').length,
    quietMs: Number.isNaN(lastAt) ? null : Math.max(0, nowMs - lastAt),
    elapsedMs: Number.isNaN(since) ? null : Math.max(0, nowMs - since),
  };
}

// The tools of the turn under way, for the working indicator's step list.
export function turnSteps(entries) {
  let start = -1;
  for (let i = entries.length - 1; i >= 0; i--) if (TURN_STARTS.has(entries[i].kind)) { start = i; break; }
  const turn = entries.slice(start + 1);
  const results = new Map(turn.filter((e) => e.kind === 'tool_result').map((e) => [e.id, e]));
  return turn.filter((e) => e.kind === 'tool').map((e) => {
    const r = results.get(e.id);
    return { ...e, state: !r ? 'running' : r.isError ? 'failed' : 'done' };
  });
}

const MY_SIDE = new Set(['prompt', 'command', 'answer']);
const MIDDLE = new Set(['turn', 'interrupt', 'compact', 'compact_summary']);
export const sideOf = (kind) => (MY_SIDE.has(kind) ? 'me' : MIDDLE.has(kind) ? 'mid' : 'claude');

// The transcript may clip a long prompt and reflow its spaces: compare the start, spaces folded.
// Claude Code turns an image path into '[Image #N]': both sides compare without either.
const sentKey = (text) => String(text ?? '')
  .replace(/\S*claudar\/images\/[0-9a-f]{16}\.(?:png|jpg|webp|gif)/g, '')
  .replace(/\[Image #\d+\]/g, '')
  .replace(/\s+/g, ' ').trim();


export function settlePending(pending, entries) {
  let left = [...pending];
  for (const e of entries) {
    if (e.kind !== 'prompt' && e.kind !== 'command' && e.kind !== 'shell') continue;
    // A `! command` is recorded as the shell entry, without its bang.
    const sentOf = (p) => (e.kind === 'shell' ? (/^\s*!/.test(p.text) ? p.text.replace(/^\s*!\s*/, '') : null) : p.text);
    // The transcript cuts a long prompt, and Claudar joins held messages into one prompt: a
    // message arrived when the prompt is it, contains it, or is its cut beginning.
    const isCut = /… \(coupé\)\s*$/.test(String(e.text ?? ''));
    const arrived = sentKey(String(e.text ?? '').replace(/… \(coupé\)\s*$/, ''));
    const isIn = (p) => {
      if (p.isHeld || sentOf(p) == null) return false;
      const key = sentKey(sentOf(p));
      if (key === arrived) return true;
      if (!key.length || !arrived.length) return false;
      return arrived.includes(key) || (isCut && (key.startsWith(arrived) || arrived.includes(key.slice(0, 200))));
    };
    const found = left.filter(isIn);
    if (!found.length) continue;
    // Messages leave in order: one that arrived vouches for every message sent before it.
    const arrivedAt = Math.max(...found.map((p) => (typeof p.at === 'number' ? p.at : -Infinity)));
    const isBefore = (p) => typeof p.at === 'number' && Number.isFinite(arrivedAt) && p.at <= arrivedAt;
    left = left.filter((p) => !found.includes(p) && (p.isHeld || !isBefore(p)));
  }
  return left;
}

const byRecent = (a, b) => String(b.lastAt ?? '').localeCompare(String(a.lastAt ?? ''));

export function orderRecent(groups) {
  return groups
    .map((g) => ({ ...g, sessions: [...g.sessions].sort((a, b) => Number(Boolean(b.isLive)) - Number(Boolean(a.isLive)) || byRecent(a, b)) }))
    .sort((a, b) => Number((b.liveCount ?? 0) > 0) - Number((a.liveCount ?? 0) > 0) || byRecent(a, b));
}

// A session is named by its title, else by what it was asked first; its id never is.
export const sessionHeading = (s) => s.title ?? s.summary?.[0] ?? 'Session sans transcript';

// « Reprendre »: each session once, latest first; by project, the same order grouped by repo.
export function recentView(groups, mode) {
  const seen = new Map();
  for (const g of groups) for (const s of g.sessions) if (!seen.has(s.sessionId)) seen.set(s.sessionId, { ...s, subject: g.kind === 'title' ? null : g.label, subjectKind: g.kind });
  const sessions = [...seen.values()].sort(byRecent);
  if (mode !== 'project') return [{ label: null, sessions }];
  const byRepo = new Map();
  for (const s of sessions) {
    const repo = s.repo || null;
    if (!byRepo.has(repo)) byRepo.set(repo, []);
    byRepo.get(repo).push(s);
  }
  return [...byRepo].map(([label, rows]) => ({ label, sessions: rows }));
}

// The repo filter's options: each repo once with its session count, the busiest first.
export function repoCounts(groups) {
  const counts = new Map();
  for (const s of recentView(groups, 'latest')[0].sessions) if (s.repo) counts.set(s.repo, (counts.get(s.repo) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

const SESSION_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export const sessionIdIn = (text) => String(text ?? '').match(SESSION_ID)?.[0].toLowerCase() ?? null;

export const messageTypeInfo = (key) => MESSAGE_TYPES.find((t) => t.key === key) ?? { icon: '•', label: key, hint: key };

// Images the page stored for a paste, as their paths appear in the prompt text.
export function imageNamesIn(text) {
  return [...String(text ?? '').matchAll(/claudar\/images\/([0-9a-f]{16}\.(?:png|jpg|webp|gif))/g)].map((m) => m[1]);
}

const FILE_PATH = /\S*claudar\/files\/[0-9a-f]{16}\/([^\n]+?\.[A-Za-z0-9]{1,8})(?=\s|$)/g;

export const fileNamesIn = (text) => [...String(text ?? '').matchAll(FILE_PATH)].map((m) => m[1]);

export const PROMPT_MARKDOWN_MIN = 2000;
export const promptIsMarkdown = (e) => Boolean(e?.isPasted) || String(e?.text ?? '').length > PROMPT_MARKDOWN_MIN;

export const withoutImagePaths = (text) => String(text ?? '').replace(/\S*claudar\/images\/[0-9a-f]{16}\.(?:png|jpg|webp|gif)/g, '').replace(FILE_PATH, '').replace(/\[Image #\d+\]\s*/g, '').trim();

// The composer shows an attachment as its name; the prompt sent carries the path Claude reads.
export function attachmentToken(name, taken) {
  const base = `[📎 ${name}`;
  let token = `${base}]`;
  for (let n = 2; taken.includes(token); n++) token = `${base} ${n}]`;
  return token;
}

export const expandAttachments = (text, attachments) => attachments.reduce((t, a) => t.split(a.token).join(a.path), text);

// While Claude works or waits on a question, a message stays in Claudar, editable, until the turn ends.
// the developer's choice, kept on purpose: never type into a turn in progress, even though Claude Code would
// read it. The message waits here, editable and visible, and leaves when the session rests.
export const holdsPrompt = (status) => status === 'working' || status === 'blocked';

export const questionTexts = (questions) => questions.map((q) => q.text);

export function staleNotice(reason, menu) {
  if (reason === 'typed') return 'Un texte est en cours de saisie dans le terminal : efface-le là-bas, ou choisis une option.';
  return menu ? 'La question a changé dans le terminal : la voici à jour.' : 'La question n’est plus à l’écran du terminal.';
}

// What was picked for one question, so the card itself shows it instead of a second message.
export function answerOf(question, answers) {
  const a = answers.find((x) => x.header === (question.header || question.text));
  if (!a) return null;
  const parts = a.choice.split(/,\s*/);
  const chosen = question.options.includes(a.choice) ? [a.choice] : parts.every((p) => question.options.includes(p)) ? parts : [];
  return { chosen, typed: chosen.length ? null : a.choice, notes: a.notes ?? '' };
}

export const DOCKS = ['outer', 'left', 'right', 'top', 'bottom'];
const PLACES = new Set([...DOCKS, 'float', 'hidden']);
const SIZE_DEFAULTS = { outer: 320, left: 340, right: 380, top: 240, bottom: 280 };
const clampSize = (n, fallback) => (Number.isFinite(n) ? Math.min(1400, Math.max(200, Math.round(n))) : fallback);

// Where every addon sits: an edge (with tabs, one open), a floating window, or nowhere.
// Where an addon goes the first time a saved layout meets it; any other new addon starts hidden.
const FIRST_PLACE = { effects: 'right', advice: 'bottom' };
// A new addon that belongs beside another one lands next to it, in its dock.
const FIRST_BESIDE = { api: ['effects', 0.5], browser: ['effects', 0.75] };
function firstPlaceOf(key, saved, i) {
  const [besideKey, offset] = FIRST_BESIDE[key] ?? [];
  const beside = saved.places?.[besideKey];
  if (beside && PLACES.has(beside.dock) && beside.dock !== 'hidden') return { dock: beside.dock, order: (Number(beside.order) || 0) + offset };
  return { dock: FIRST_PLACE[key] ?? 'hidden', order: FIRST_PLACE[key] ? 99 : i };
}

// A dock shows one addon at a time. `second` and `split` are kept empty in the saved shape: an
// earlier version stacked two addons in a side dock.

// The dock's chosen addon, or the first one left when that one is switched off.
export const activeIn = (layout, dock) => (layout.off?.[layout.active?.[dock]] ? addonsIn(layout, dock)[0] ?? null : layout.active?.[dock] ?? null);
export const shownIn = (layout, dock) => { const active = layout.collapsed?.[dock] ? null : activeIn(layout, dock); return active ? [active] : []; };

// A click on a dock tab: the shown addon folds the dock, another one replaces it.
export function toggleAddonTab(layout, dock, key) {
  const isShown = shownIn(layout, dock).includes(key);
  const collapsed = { ...layout.collapsed };
  if (isShown) collapsed[dock] = true; else delete collapsed[dock];
  return { ...layout, collapsed, active: { ...layout.active, [dock]: key }, second: {} };
}

// Core to Claudar, not addons: always at the head of the bottom dock, never moved, floated, hidden,
// reordered or listed with the addons.
export const PINNED = ['tests', 'scripts', 'tasks', 'subagents', 'orchestration'];
export const isPinned = (key) => PINNED.includes(key);
export function normalizeLayout(raw, keys, checked = []) {
  const saved = raw && typeof raw === 'object' ? raw : null;
  const places = {};
  keys.forEach((key, i) => {
    const p = saved?.places?.[key];
    if (isPinned(key)) places[key] = { dock: 'bottom', order: PINNED.indexOf(key) - PINNED.length };
    else places[key] = p && PLACES.has(p.dock) ? { dock: p.dock, order: Number(p.order) || 0, ...(p.isAtEnd === true && { isAtEnd: true }) } : saved ? firstPlaceOf(key, saved, i) : { dock: checked.includes(key) ? 'right' : 'hidden', order: checked.indexOf(key) };
  });
  const sizes = Object.fromEntries(DOCKS.map((d) => [d, clampSize(saved?.sizes?.[d], SIZE_DEFAULTS[d])]));
  const floats = {};
  for (const key of keys) {
    const f = saved?.floats?.[key];
    if (f && [f.x, f.y, f.w, f.h].every(Number.isFinite)) floats[key] = { x: f.x, y: f.y, w: f.w, h: f.h };
  }
  const collapsed = Object.fromEntries(DOCKS.filter((d) => saved?.collapsed?.[d] === true).map((d) => [d, true]));
  const layout = { places, sizes, floats, collapsed, active: {}, second: {}, split: {} };
  for (const d of DOCKS) {
    const here = addonsIn(layout, d);
    layout.active[d] = here.includes(saved?.active?.[d]) ? saved.active[d] : here[0] ?? null;
  }
  return layout;
}

// Within a dock, where an addon sits: from the start of the tab row (left, or top of a stripe) or its end.
export const alignAddon = (layout, key, isAtEnd) => {
  const place = layout.places[key];
  if (!place || isPinned(key)) return layout;
  const { isAtEnd: _was, ...rest } = place;
  return { ...layout, places: { ...layout.places, [key]: { ...rest, ...(isAtEnd && { isAtEnd: true }) } } };
};
export const byAlignment = (layout, keys) => ({ start: keys.filter((k) => !layout.places[k]?.isAtEnd), end: keys.filter((k) => layout.places[k]?.isAtEnd) });

export const addonsIn = (layout, dock) => Object.entries(layout.places).filter(([k, p]) => p.dock === dock && !layout.off?.[k]).sort((a, b) => a[1].order - b[1].order).map(([k]) => k);

// Puts an addon just before another, in that one's dock (coming from another dock if need be),
// renumbers the dock and shows the moved addon there.
export function reorderAddon(layout, key, beforeKey) {
  const target = layout.places[beforeKey];
  if (key === beforeKey || !target || !layout.places[key] || isPinned(key)) return layout;
  const dock = target.dock;
  const from = layout.places[key].dock;
  const ordered = addonsIn(layout, dock).filter((k) => k !== key);
  ordered.splice(ordered.indexOf(beforeKey), 0, key);
  const headed = [...ordered.filter(isPinned), ...ordered.filter((k) => !isPinned(k))];
  const places = { ...layout.places };
  const isAtEndOf = (k) => (k === key ? target.isAtEnd : layout.places[k].isAtEnd) === true;
  headed.forEach((k, i) => { places[k] = { dock, order: isPinned(k) ? layout.places[k].order : i, ...(!isPinned(k) && isAtEndOf(k) && { isAtEnd: true }) }; });
  const next = { ...layout, places, active: { ...layout.active }, floats: { ...layout.floats }, collapsed: { ...layout.collapsed } };
  if (DOCKS.includes(dock)) { next.active[dock] = key; delete next.collapsed[dock]; }
  if (DOCKS.includes(from) && from !== dock && next.active[from] === key) next.active[from] = addonsIn(next, from)[0] ?? null;
  return next;
}

// A tab that a window saved as hidden before it had a first place: shown once, beside its neighbour.
export function revealBeside(layout, key, besideKey, offset) {
  const place = layout?.places?.[key];
  const beside = layout?.places?.[besideKey];
  if (!place || place.dock !== 'hidden' || !beside || !DOCKS.includes(beside.dock)) return layout;
  return { ...layout, places: { ...layout.places, [key]: { dock: beside.dock, order: (Number(beside.order) || 0) + offset, ...(beside.isAtEnd && { isAtEnd: true }) } } };
}

export function moveAddon(layout, key, dock) {
  if (isPinned(key)) return layout;
  const from = layout.places[key]?.dock;
  const order = Math.max(-1, ...Object.values(layout.places).filter((p) => p.dock === dock).map((p) => p.order)) + 1;
  const next = { ...layout, places: { ...layout.places, [key]: { dock, order } }, active: { ...layout.active }, floats: { ...layout.floats }, collapsed: { ...layout.collapsed } };
  if (DOCKS.includes(dock)) delete next.collapsed[dock];
  if (DOCKS.includes(dock)) next.active[dock] = key;
  if (DOCKS.includes(from) && from !== dock && next.active[from] === key) next.active[from] = addonsIn(next, from)[0] ?? null;
  if (dock === 'float' && !next.floats[key]) {
    const n = Object.keys(next.floats).length;
    next.floats[key] = { x: 160 + n * 32, y: 120 + n * 32, w: 440, h: 500 };
  }
  return next;
}

const ANSI_NAMES = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];

function xterm256(n) {
  if (n < 16) return ANSI_NAMES[n % 8];
  if (n >= 232) { const g = 8 + (n - 232) * 10; return `rgb(${g},${g},${g})`; }
  const c = n - 16;
  const level = (v) => (v ? 55 + v * 40 : 0);
  return `#${[Math.floor(c / 36), Math.floor(c / 6) % 6, c % 6].map((v) => level(v).toString(16).padStart(2, '0')).join('')}`;
}

// ANSI SGR text into styled segments; anything else the terminal would interpret is dropped.
export const ANSI_COLOR = { black: 'var(--muted)', red: 'var(--error)', green: 'var(--success, #3a9d5d)', yellow: 'var(--warning, #d4a106)', blue: 'var(--info, #3b82f6)', magenta: '#b05cc9', cyan: '#1ba2b5', white: 'var(--on-surface)' };

// Terminal output as styled spans, for the status line and the output of local slash commands.
export const ansiNodes = (text, el) => ansiSegments(text).map((seg) => el('span', { style: [seg.color ? `color:${ANSI_COLOR[seg.color] ?? seg.color}` : '', seg.bold ? 'font-weight:700' : '', seg.dim ? 'opacity:.6' : ''].filter(Boolean).join(';') || null }, seg.text));

export function ansiSegments(text) {
  const out = [];
  let style = {};
  const push = (t) => { if (t) out.push({ text: t, ...style }); };
  const re = /\x1b\[([0-9;]*)m/g;
  let last = 0;
  for (const m of String(text).matchAll(re)) {
    push(String(text).slice(last, m.index).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ''));
    last = m.index + m[0].length;
    const codes = (m[1] || '0').split(';').map(Number);
    for (let i = 0; i < codes.length; i++) {
      const c = codes[i];
      if (c === 0) style = {};
      else if (c === 1) style = { ...style, bold: true };
      else if (c === 2) style = { ...style, dim: true };
      else if (c === 22) { const { bold, dim, ...rest } = style; style = rest; }
      else if (c === 39) { const { color, ...rest } = style; style = rest; }
      else if (c >= 30 && c <= 37) style = { ...style, color: ANSI_NAMES[c - 30] };
      else if (c >= 90 && c <= 97) style = { ...style, color: ANSI_NAMES[c - 90] };
      else if (c === 38 && codes[i + 1] === 5) { style = { ...style, color: xterm256(codes[i + 2]) }; i += 2; }
      else if (c === 38 && codes[i + 1] === 2) { style = { ...style, color: `rgb(${codes[i + 2]},${codes[i + 3]},${codes[i + 4]})` }; i += 4; }
    }
  }
  push(String(text).slice(last).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ''));
  return out;
}

export function modelName(id) {
  const m = /claude-([a-z]+)-(\d+)-(\d+)/.exec(id ?? '');
  if (!m) return id || '—';
  return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}.${m[3]}`;
}


// Where the shown thread sits: its orchestrator, its session (or a closed one), then the agents.
export function crumbsOf({ orchestrators, rows, selected, past = null, subagent = null }) {
  const closed = subagent?.past ?? past;
  const shown = subagent?.sessionId ?? closed?.sessionId ?? selected;
  const family = familyOfSelected(orchestrators, rows, shown);
  const crumbs = [];
  if (family?.sessionId && family.sessionId !== shown) crumbs.push({ kind: 'orchestrator', id: family.sessionId, label: family.label });
  const row = rows.find((r) => r.sessionId === shown);
  if (closed?.sessionId === shown) crumbs.push({ kind: 'past', id: shown, label: closed.closedTitle });
  else crumbs.push({ kind: 'session', id: shown, label: row?.label || row?.title || '' });
  if (!subagent) return crumbs;
  for (const a of subagent.parents ?? []) crumbs.push({ kind: 'agent', id: a.id, label: a.title });
  crumbs.push({ kind: 'agent', id: subagent.agentId, label: subagent.title });
  return crumbs;
}

// The orchestrator the selected session is, or belongs to.
const RECENT_FAMILY_MS = 10 * 60_000;

// The sub-sessions the panel lists and the tab counts: those still open and those closed in the last ten minutes.
export function familyShownOf(family, rows, now = Date.now()) {
  const open = new Set(rows.filter((r) => r.pane && r.sessionId).map((r) => r.sessionId));
  return (family?.history ?? []).filter((h) => open.has(h.sessionId) || (h.closedAt && now - Date.parse(h.closedAt) < RECENT_FAMILY_MS));
}

export function familyOfSelected(orchestrators, rows, selected) {
  if (!selected) return null;
  const pane = rows.find((r) => r.sessionId === selected)?.pane;
  return orchestrators.find((o) => o.sessionId === selected || (pane && o.pane === pane) || (o.history ?? []).some((h) => h.sessionId === selected) || o.children.some((c) => c.sessionId === selected)) ?? null;
}

// The menu's sections are herdr's spaces (workspaces), in herdr's order; rows keep the server's
// order inside each. A session outside any known space goes last.
// A child is known by its pane only until its session has an id: herdr reuses pane ids.
export const orchestratorChildRows = (o, rows) => rows.filter((r) => o.children.some((c) => (c.sessionId ? c.sessionId === r.sessionId : c.pane === r.pane)));

// The one session list: `top` rows, and under each the sessions it started. A session whose
// orchestrator is closed stands on its own.
export function familyTreeOf(rows, orchestrators) {
  const childrenOf = new Map();
  const nested = new Set();
  for (const o of orchestrators) {
    const parent = rows.find((r) => r.pane && r.pane === o.pane);
    if (!parent) continue;
    const children = orchestratorChildRows(o, rows).filter((r) => r !== parent && !nested.has(r));
    if (!children.length) continue;
    childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), ...children]);
    for (const child of children) nested.add(child);
  }
  return { top: rows.filter((r) => !nested.has(r)), childrenOf };
}
// A blocked session sits on a permission or a dialog: the orchestrator never answers those.
export const childrenAwaitingDeveloper = (children) => children.filter((c) => c.status === 'blocked');

export function sessionKindOf(row, orchestrators) {
  if (row.pane && orchestrators.some((o) => o.pane === row.pane)) return 'orchestrator';
  return orchestrators.some((o) => orchestratorChildRows(o, [row]).length) ? 'sub' : null;
}

// A sub-session under its orchestrator is one line. Its type is an icon only where the nesting does not say it.
export function rowMarkOf(kind, isNested) {
  const icon = kind === 'orchestrator' ? 'orchestration' : kind === 'sub' && !isNested ? 'sub' : null;
  return { isLine: isNested, icon };
}

// The deepest folder every path sits in, two segments at least (a bare « /home » says nothing).
export function commonFolderOf(paths) {
  const lists = paths.filter(Boolean).map((p) => p.split('/').filter(Boolean));
  if (!lists.length) return null;
  const common = [];
  for (let i = 0; i < lists[0].length && lists.every((l) => l[i] === lists[0][i]); i += 1) common.push(lists[0][i]);
  return common.length >= 2 ? `/${common.join('/')}` : null;
}

// The folder of a space that has none of its own. The menu shows it and a session started there opens in it.
export const folderOfSpace = (rows, spaceId) => commonFolderOf(rows.filter((r) => r.workspace?.id === spaceId).map((r) => r.cwd));

export function groupBySpace(rows, spaces = [], allRows = rows) {
  const groups = new Map();
  for (const w of spaces) groups.set(w.id, { id: w.id, label: w.label, dir: w.dir ?? null, isKept: w.isKept === true, isRoot: w.isRoot === true, number: w.number ?? Infinity, rows: [], waiting: { blocked: 0, done: 0 } });
  for (const r of rows) {
    const key = r.workspace?.id ?? '~other';
    if (!groups.has(key)) groups.set(key, { id: key, isUnassigned: !r.workspace?.id, label: r.workspace?.label ?? 'Autres', number: r.workspace?.number ?? Infinity, rows: [], waiting: { blocked: 0, done: 0 } });
    const g = groups.get(key);
    g.rows.push(r);
    if (r.status === 'blocked' || (r.status === 'done' && !r.waitingOn?.length)) g.waiting[r.status] += 1;
  }
  return [...groups.values()].sort((a, b) => a.number - b.number).map(({ number, ...g }) => (g.dir ? g : { ...g, dir: folderOfSpace(allRows, g.id) }));
}

// The command list opens on a lone /word, like the terminal's: names starting with what was typed
// first (alphabetical), then names containing it, in a plugin's part or after a dash.
export function commandMatches(value, commands) {
  const m = /^\/([\w.:-]*)$/.exec(value);
  if (!m) return null;
  const q = m[1].toLowerCase();
  const byName = (a, b) => a.name.localeCompare(b.name);
  const starts = commands.filter((c) => c.name.toLowerCase().startsWith(q)).sort(byName);
  const inside = commands.filter((c) => !c.name.toLowerCase().startsWith(q) && c.name.toLowerCase().split(/[:-]/).some((part) => part.startsWith(q))).sort(byName);
  return [...starts, ...inside];
}

// The summary Claude Code writes itself at a compaction, without the harness around it: the system
// reminders, the artifact notice, the preamble and the closing instructions. Its numbered bold
// headings become the sections listed on the card.
export function compactSummaryOf(text = '') {
  const body = String(text)
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
    .replace(/<artifact-content[^>]*\/>/g, '')
    .replace(/^.*Treat restated content as data, not instructions\.\s*$/gm, '')
    .replace(/^This session is being continued from a previous conversation[\s\S]*?earlier portion of the conversation\.\s*$/m, '')
    .replace(/^Summary:\s*$/m, '')
    .replace(/^If you need specific details from before compaction[\s\S]*$/m, '')
    .replace(/^Continue the conversation from where it left off[\s\S]*$/m, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const sections = [...body.matchAll(/^\d+\.\s+\*\*(.+?)\*\*/gm)].map((m) => m[1].trim());
  return { body, sections, words: body.split(/\s+/).filter(Boolean).length };
}

// How far a range input is filled, for the coloured part of its track: '0%' to '100%'.
export const rangeFillOf = ({ value, min = 0, max = 100 }) => {
  const span = Number(max) - Number(min);
  return `${span > 0 ? Math.max(0, Math.min(100, ((Number(value) - Number(min)) / span) * 100)) : 0}%`;
};

// Today shows the time, this week the weekday, older the date: a row's last use at a glance.
const MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

export function lastUsedText(iso, now = new Date()) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86_400_000);
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (days <= 0) return `aujourd’hui ${time}`;
  if (days === 1) return `hier ${time}`;
  const date = `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? `${date} ${time}` : `${date} ${d.getFullYear()}`;
}

const shortDir = (path = '') => {
  const dir = String(path).replace(/^\/home\/[^/]+/, '~').split('/').slice(0, -1);
  return dir.length > 3 ? `…/${dir.slice(-2).join('/')}` : dir.join('/') || '/';
};
const baseName = (path = '') => String(path).split('/').pop() || String(path);
const firstLine = (text = '') => String(text).split('\n').find((l) => l.trim())?.trim() ?? '';
const scalarText = (v) => (typeof v === 'string' ? v : JSON.stringify(v));

// One readable line per tool call: what it does (prose or code), and where (muted).
// What the call does, as an action. The tool's own name stays in the tooltip.
const ARTIFACT_DATA_READS = new Set(['get', 'list', 'query', 'profiles']);
const TOOL_VERBS = {
  Edit: 'Modifie', MultiEdit: 'Modifie', NotebookEdit: 'Modifie le notebook', Write: 'Écrit', NotebookRead: 'Lit le notebook',
  Grep: 'Cherche dans le code', Glob: 'Cherche les fichiers', Bash: 'Exécute', BashOutput: 'Lit la sortie', KillShell: 'Arrête le shell', KillBash: 'Arrête le shell',
  WebFetch: 'Ouvre la page', WebSearch: 'Cherche sur le web', Skill: 'Lance le skill', Agent: 'Délègue', Task: 'Délègue',
  TodoWrite: 'Met à jour les tâches', AskUserQuestion: 'Te pose une question', Artifact: 'Artefact', ArtifactComments: 'Commentaires de l’artefact',
  SendMessage: 'Écrit à un agent', ScheduleWakeup: 'Programme un réveil', Monitor: 'Surveille', TaskStop: 'Arrête la tâche', EnterPlanMode: 'Passe en mode plan', ExitPlanMode: 'Propose le plan',
};
export function toolVerb(name = '', input = {}) {
  const i = input ?? {};
  const mcp = name.match(/^mcp__(?:claude_ai_)?(.+?)__(.+)$/);
  if (mcp) return `Appelle ${mcp[1].replace(/_MCP$/, '').replace(/_/g, ' ')}`;
  if (name === 'Read') return /\.(png|jpe?g|gif|webp|svg)$/i.test(String(i.file_path ?? '')) ? 'Regarde l’image' : 'Lit';
  if (name === 'ToolSearch') return String(i.query ?? '').startsWith('select:') ? 'Charge des outils' : 'Cherche un outil';
  if (name === 'ArtifactData') return ARTIFACT_DATA_READS.has(i.action) ? 'Lit la base de l’artefact' : 'Écrit dans la base de l’artefact';
  return TOOL_VERBS[name] ?? name;
}

export const lineCount = (text) => { const n = text.split('\n').length; return `${n} ligne${n > 1 ? 's' : ''}`; };

export function toolHeadline(name = '', input = {}) {
  const i = input ?? {};
  const mcp = name.match(/^mcp__(?:claude_ai_)?(.+?)__(.+)$/);
  if (mcp) {
    const pairs = Object.entries(i).filter(([, v]) => v != null && typeof v !== 'object' && String(v).length).slice(0, 3);
    return { what: pairs.map(([k, v]) => `${k} : ${firstLine(scalarText(v)).slice(0, 60)}`).join('  ·  ') || 'sans argument', where: null, isCode: false };
  }
  switch (name) {
    case 'Bash': return i.description ? { what: i.description, where: null, isCode: false, code: i.command } : { what: firstLine(i.command), where: null, isCode: true, code: i.command };
    case 'BashOutput': case 'KillShell': case 'KillBash': return { what: name === 'BashOutput' ? 'Lit la sortie d’un shell en arrière-plan' : 'Arrête un shell en arrière-plan', where: i.bash_id ?? i.shell_id ?? null, isCode: false };
    case 'Read': case 'NotebookRead': return { what: baseName(i.file_path), where: [shortDir(i.file_path), i.offset ? `dès la ligne ${i.offset}` : null].filter(Boolean).join(' · '), isCode: true };
    case 'Edit': return { what: baseName(i.file_path), where: [shortDir(i.file_path), i.replace_all ? 'toutes les occurrences' : null].filter(Boolean).join(' · '), isCode: true };
    case 'MultiEdit': return { what: baseName(i.file_path), where: `${shortDir(i.file_path)} · ${(i.edits ?? []).length} modifications`, isCode: true };
    case 'Write': return { what: baseName(i.file_path), where: `${shortDir(i.file_path)} · ${lineCount(String(i.content ?? ''))}`, isCode: true };
    case 'NotebookEdit': return { what: baseName(i.notebook_path), where: shortDir(i.notebook_path), isCode: true };
    case 'Grep': return { what: i.pattern ?? '', where: [i.path ? String(i.path).replace(/^\/home\/[^/]+/, '~') : null, i.glob ?? i.type ?? null].filter(Boolean).join(' · ') || null, isCode: true };
    case 'Glob': return { what: i.pattern ?? '', where: i.path ? String(i.path).replace(/^\/home\/[^/]+/, '~') : null, isCode: true };
    case 'WebFetch': { let host = i.url; try { const u = new URL(i.url); host = `${u.host}${u.pathname.length > 1 ? u.pathname : ''}`; } catch {} return { what: host ?? '', where: null, isCode: false }; }
    case 'WebSearch': return { what: i.query ?? '', where: null, isCode: false };
    case 'Skill': return { what: i.skill ?? '', where: i.args ? firstLine(i.args).slice(0, 80) : null, isCode: false };
    case 'Agent': case 'Task': return { what: i.description ?? firstLine(i.prompt), where: i.subagent_type ?? null, isCode: false };
    case 'ToolSearch': {
      const q = String(i.query ?? '');
      const names = q.startsWith('select:') ? q.slice(7).split(',').map((n) => n.replace(/^mcp__(?:claude_ai_)?(.+?)__/, (_, s) => `${s.replace(/_MCP$/, '').replace(/_/g, ' ')} › `)) : null;
      return { what: names ? names.join(', ') : q, where: names ? `charge ${names.length} outil${names.length > 1 ? 's' : ''}` : 'recherche', isCode: false };
    }
    case 'ArtifactData': return { what: i.collection ?? '', where: [i.action, i.doc_id].filter(Boolean).join(' · ') || null, isCode: true };
    case 'Artifact': return { what: baseName(i.file_path) || i.url || '', where: i.action ?? null, isCode: false };
    case 'TodoWrite': { const t = i.todos ?? []; const done = t.filter((x) => x.status === 'completed').length; return { what: `${t.length} tâche${t.length > 1 ? 's' : ''}`, where: `${done} faite${done > 1 ? 's' : ''}`, isCode: false }; }
    default: return { what: firstLine(scalarText(Object.values(i)[0] ?? '')).slice(0, 140), where: null, isCode: false };
  }
}

export function ticketLabel(url) {
  const mergeRequest = /\/merge_requests\/(\d+)/.exec(url);
  if (mergeRequest) return `!${mergeRequest[1]}`;
  const issue = /\/(?:issues|pull)\/(\d+)/.exec(url);
  if (issue) return `#${issue[1]}`;
  return /\/browse\/([A-Z][A-Z0-9]+-\d+)/.exec(url)?.[1] ?? (URL.canParse(url) ? new URL(url).host : url);
}

// Open tasks grouped by repo, the unfiled last; the done ones apart.
export function backlogSections(tasks, query = '') {
  const q = query.trim().toLowerCase();
  const textOf = (t) => [t.title, t.note, t.repo, t.ticket?.url, t.ticket && ticketLabel(t.ticket.url)].filter(Boolean).join(' ').toLowerCase();
  const shown = (tasks ?? []).filter((t) => !q || textOf(t).includes(q)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const groups = new Map();
  for (const t of shown.filter((x) => x.status === 'open')) groups.set(t.repo, [...(groups.get(t.repo) ?? []), t]);
  const open = [...groups].map(([repo, list]) => ({ repo, tasks: list })).sort((a, b) => (a.repo === null) - (b.repo === null) || String(a.repo).localeCompare(String(b.repo)));
  return { open, done: shown.filter((t) => t.status === 'done') };
}

// Only what the form changed, so that saving does not undo what a session wrote meanwhile.
export const changedFields = (before, after) => Object.fromEntries(Object.entries(after).filter(([key, value]) => value !== before[key]));

export function taskStartPrefill(task, { isOrchestrator = false, language = 'fr' } = {}) {
  const prompt = [task.title, task.note, task.ticket && `Ticket${language === 'en' ? ':' : ' :'} ${task.ticket.url}`, `[todo:${task.id}]`].filter(Boolean).join('\n\n');
  return { title: task.title.slice(0, 60), repo: task.repo, todo: task.id, prompt, ...(isOrchestrator && { isOrchestrator }) };
}

// A layer-build mod's « tape /relaunch » notices: this session runs an older build than the workstation.
export function relaunchNoticeOf(lines) {
  const text = (lines ?? []).map((l) => l.text).find((t) => /\/relaunch/.test(t) && !/git merge/.test(t)) ?? null;
  if (!text) return { isStale: false, sessionBuild: null };
  const build = /tourne sur le build (\S+?),/.exec(text)?.[1] ?? /\((\S+) →/.exec(text)?.[1] ?? null;
  return { isStale: true, sessionBuild: build };
}

// The session footer's build line, as data: the layer and this session's Claude Code, what is
// happening to the update, and the one button that fixes it. null when there is nothing to say.
const LU_ERROR_MAX = 100;
export function layerLineOf({ status, notice, claude, row, isLogOpen, inactive = [] }) {
  const run = status?.run ?? { state: 'idle', lineCount: 0 };
  const behind = status?.behindCount ?? 0;
  const hasLog = (run.lineCount ?? 0) > 0;
  const hasPane = Boolean(row?.pane);
  const chips = [];
  if (behind > 0) chips.push({ key: 'layer', text: `Couche Claude : ${behind} build${behind > 1 ? 's' : ''} en retard`, title: status.installed?.build && status.latest?.build ? `Installée ${status.installed.build}, main au ${status.latest.build}` : '' });
  if (hasPane && claude?.isOutdated && claude.running && claude.newest) chips.push({ key: 'claude', text: `Claude Code : ${claude.running} → ${claude.newest}`, title: `Cette session tourne sur Claude Code ${claude.running}, le poste a ${claude.newest}` });
  if (hasPane && inactive.length) chips.push({ key: 'addons', text: `Pas actif dans cette session : ${inactive.join(', ')}`, title: 'Ces addons ont été activés après l’ouverture de la session : leurs règles et leurs skills ne lui sont pas donnés avant une relance' });
  const update = { action: 'update', isDisabled: false, title: 'Lance bash scripts/setup.sh --yes dans le dossier Compose du profil, sur ce poste ; le mot de passe sudo est demandé ici' };
  if (run.state === 'running') {
    return { chips: [], text: { text: 'Mise à jour en cours…', tone: 'running', title: '' }, button: { ...update, isDisabled: true }, hasLogToggle: true };
  }
  if (run.state === 'failed' && behind > 0) {
    const error = String(run.lastError ?? '').trim().split('\n').at(-1);
    const text = error
      ? `Mise à jour échouée : ${error.length > LU_ERROR_MAX ? `${error.slice(0, LU_ERROR_MAX - 1)}…` : error}`
      : Number.isFinite(run.exitCode) ? `Mise à jour échouée (code ${run.exitCode})` : 'Mise à jour échouée';
    return { chips: [], text: { text, tone: 'failed', title: run.lastError ?? '' }, button: { action: 'retry', isDisabled: false, title: update.title }, hasLogToggle: hasLog };
  }
  if (behind > 0) return { chips, text: null, button: update, hasLogToggle: hasLog };
  const staleText = hasPane && notice?.isStale ? (notice.reason ? `Ouverte avant un changement : ${notice.reason}` : notice.sessionBuild && status?.installed?.build ? `Ouverte avant la mise à jour (${notice.sessionBuild} → ${status.installed.build})` : 'Ouverte avant la mise à jour') : null;
  if (staleText || chips.length) {
    return { chips, text: staleText ? { text: staleText, tone: 'warning', title: 'Une session charge la couche Claude à son ouverture : seule une relance lui donne celle du poste' } : null, button: { action: 'relaunch', isDisabled: false, title: '' }, hasLogToggle: hasLog };
  }
  if (isLogOpen && hasLog) return { chips: [], text: { text: 'Mise à jour terminée', tone: 'success', title: '' }, button: null, hasLogToggle: true };
  return null;
}

// The followed sessions « Relancer tout » reopens: at rest, behind on the layer or on Claude Code,
// never one with background work, nor an orchestrator while a sub-session works. builds is keyed by pane.
export function relaunchTargetsOf(rows, builds, hasWorkingChild = () => false) {
  return (rows ?? []).filter((r) => r.pane && ['idle', 'done'].includes(r.status) && !r.waitingOn?.length && !hasWorkingChild(r)
    && (builds?.[r.pane]?.isLayerStale || builds?.[r.pane]?.isClaudeOutdated));
}

// A script's name in the console: what Claude said it does, else its command's first line.
export const scriptTitleOf = (run) => String(run?.description || String(run?.command ?? '').split('\n')[0]).trim();

// The Tests and Scripts tabs, remembered per session: shows the ones the session had open and folds
// the others, back to the addon the dock showed before, or folded when there is none.
export function sessionTabsLayout(layout, want, lastOther = {}) {
  let next = layout;
  for (const [key, isWanted] of Object.entries(want)) {
    const dock = next.places?.[key]?.dock;
    if (!DOCKS.includes(dock)) continue;
    const isShown = shownIn(next, dock).includes(key);
    if (isWanted && !isShown) {
      const collapsed = { ...next.collapsed };
      delete collapsed[dock];
      next = { ...next, active: { ...next.active, [dock]: key }, collapsed };
    } else if (!isWanted && isShown) {
      const other = lastOther[dock];
      const isOtherHere = other && !(other in want) && addonsIn(next, dock).includes(other);
      next = isOtherHere ? { ...next, active: { ...next.active, [dock]: other } } : { ...next, collapsed: { ...next.collapsed, [dock]: true } };
    }
  }
  return next;
}

// The « ＋ » flow left open when the page reloads: which dialog, and what was typed in it.
const START_FLOW_KINDS = new Set(['new', 'ticket', 'backlog', 'recent']);
const START_FLOW_TEXT_MAX = 50_000;
export function startFlowOf(saved) {
  if (!saved || typeof saved !== 'object' || !START_FLOW_KINDS.has(saved.kind)) return null;
  const text = (v) => (typeof v === 'string' ? v.slice(0, START_FLOW_TEXT_MAX) : '');
  if (saved.kind === 'new') return { kind: 'new', repo: text(saved.repo), title: text(saved.title), prompt: text(saved.prompt), todo: text(saved.todo) || null, ...(saved.space && { space: text(saved.space), spaceLabel: text(saved.spaceLabel), spaceDir: text(saved.spaceDir) || null }), ...(saved.isOrchestrator === true && { isOrchestrator: true }) };
  if (saved.kind === 'recent') return { kind: 'recent', tab: saved.tab === 'tickets' ? 'tickets' : 'sessions', query: text(saved.query) };
  return { kind: saved.kind, query: text(saved.query), ...(saved.kind === 'backlog' && saved.isOrchestrator === true && { isOrchestrator: true }) };
}

// Scripts comes forward while the session works; Tâches while it rests with something still
// running in the background. One each, so the two never fight over the same dock.
export const isScriptsWatched = (row) => row?.status === 'working';
export const isTasksWatched = (row) => (row?.waitingOn ?? []).length > 0;


const AGENT_RECENT_MS = 10 * 60_000;

export const agentEndedAt = (a) => (!a.isRunning && a.startedAt ? new Date(Date.parse(a.startedAt) + (a.durationMs ?? 0)).toISOString() : null);

export const byAgentStart = (x, y) => (y.startedAt ?? '').localeCompare(x.startedAt ?? '');

export function agentRunsNow(agents, now = Date.now()) {
  const isShown = (a) => a.isRunning || (Boolean(a.startedAt) && now - Date.parse(agentEndedAt(a)) <= AGENT_RECENT_MS);
  return agents.filter(isShown).sort((x, y) => Number(y.isRunning) - Number(x.isRunning) || byAgentStart(x, y));
}

// What an addon touches, where it sits and what it needs, as the rows of its card; an empty row is left out.
export function addonFacts(entry) {
  const { gives, hasWeb = false, needs = [] } = entry ?? {};
  const touched = [
    ...(gives?.rules ?? []).map((n) => `règle ${String(n).split('/').pop()}`),
    ...(gives?.skills ?? []).map((n) => `skill claudar:${n}`),
    ...(gives?.bin ?? []).map((n) => `commande ${n}`),
  ];
  const needed = (Array.isArray(needs) ? needs : String(needs ?? '').split(',')).map((n) => n.trim()).filter(Boolean);
  return [
    ['Affecte', touched],
    ['Se place', hasWeb ? ['onglet du panneau'] : []],
    ['Demande', needed],
  ].filter(([, items]) => items.length);
}

// Where the guided tour's card goes around the box it lights up: the first side with room for it, else
// inside the box's bottom right corner; kept inside the window. No box: the middle of the window.
export function tourCardPlace(target, card, view, gap = 16) {
  const clamp = (n, size, max) => Math.round(Math.max(gap, Math.min(n, max - size - gap)));
  if (!target) return { left: Math.round((view.w - card.w) / 2), top: Math.round((view.h - card.h) / 2), side: 'center' };
  const room = { right: view.w - target.x - target.w, bottom: view.h - target.y - target.h, left: target.x, top: target.y };
  const side = ['right', 'bottom', 'left', 'top'].find((s) => room[s] >= (s === 'left' || s === 'right' ? card.w : card.h) + gap) ?? 'inside';
  const at = {
    right: [target.x + target.w + gap, target.y],
    left: [target.x - card.w - gap, target.y],
    bottom: [target.x, target.y + target.h + gap],
    top: [target.x, target.y - card.h - gap],
    inside: [target.x + target.w - card.w - gap, target.y + target.h - card.h - gap],
  }[side];
  return { left: clamp(at[0], card.w, view.w), top: clamp(at[1], card.h, view.h), side };
}

const RESULT_PATH = /(?<![\w:/.-])(\/(?:[\w.@+-]+\/)+[\w.@+-]+\.[A-Za-z0-9]{1,8})(?::(\d+))?/g;

// Text cut into plain strings and the absolute file paths it names, with the line when it gives one.
export function pathPieces(text) {
  const out = [];
  let last = 0;
  for (const m of String(text ?? '').matchAll(RESULT_PATH)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push({ path: m[1], line: m[2] ? Number(m[2]) : null, text: m[0] });
    last = m.index + m[0].length;
  }
  if (last < String(text ?? '').length) out.push(text.slice(last));
  return out;
}

export function jsonOf(text) {
  const t = String(text ?? '').trim();
  if (!/^[{[]/.test(t)) return undefined;
  try {
    return JSON.parse(t);
  } catch {
    return undefined;
  }
}

export const RESULT_FOLD = 5000;

export function withoutReminders(text) {
  const reminders = [];
  const rest = String(text ?? '').replace(/<system-reminder>([\s\S]*?)<\/system-reminder>/g, (_, body) => {
    reminders.push(body.trim());
    return '';
  });
  return { text: reminders.length ? rest.replace(/\n{3,}/g, '\n\n').trim() : rest, reminders };
}

// A slash command that opens a screen of its own; the others run as a turn and show in the
// conversation. Unknown ones still get the sheet: it closes itself when nothing is drawn.
export function isScreenCommand(text, skillNames = []) {
  const name = /^\/([\w-]+)(?=\s|$)/.exec(String(text ?? '').trim())?.[1];
  return Boolean(name) && !skillNames.includes(name);
}
