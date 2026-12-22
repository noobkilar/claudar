// Claude Code's menus as herdr reads them, and the keys measured against Claude Code 2.1.340 and 2.1.348:
// a digit picks a single choice (and moves to the next question), toggles a multi-select one,
// Right leaves a multi-select question, and "1" on the last tab submits. A lone multi-select has no
// tabs: Right moves to its Submit line, Enter confirms. The free-text option only takes the cursor;
// the text is typed, then Enter, and on a multi-select a second Enter leaves the question.
import { createHash } from 'node:crypto';

const OPTION = /^(\s*(?:[❯↓↑]\s*)?)(\d+)\.\s+(?:\[[ ✔]\]\s+)?(.+?)\s*$/;
const FREE_TEXT = /^Type something/;
const TICKED_OPTION = /^\s*(?:[❯↓↑]\s*)?\d+\.\s+\[✔\]/;
// Claude Code writes « Esc to cancel », or « esc to cancel » on a dialog it scrolls in a short pane.
const MENU_FOOTER = /esc to cancel/i;
// Only a question's footer offers to navigate: it tells a question whose tab line scrolled away.
const QUESTION_FOOTER = /to navigate/i;
// What the menu is about (the command, the file, the question's context), shown on the card.
const DETAIL_LINES = 12;
// What a short pane writes under a list it cut: the count of options left out, or only that something is.
const OPTIONS_LEFT_OUT = /^\s*(?:[↑↓] \d+ more lines? · )?\+(\d+) more options?\b/;
const MORE_BELOW = /^\s*(?:↓ \d+ more\b|↑ \d+ more lines?\b)/;
const RULE_ONLY = /^[\s─━╌═│┃]*$/;
const QUOTED = /^\s*[│┃]\s?/;
// The line Claude Code draws above a dialog (▔ or a full rule): nothing above it belongs to the menu.
const DIALOG_TOP = /^\s*(▔{10,}|─{40,})\s*$/;
// Claude Code counts down before blocking an unattended request; the count is not the menu.
const COUNTDOWN = /\b\d+:\d{2}\b/g;

export class StaleMenuError extends Error {
  constructor(reason = 'changed') {
    super(reason === 'typed' ? 'text is being typed in this menu' : 'the pane no longer shows this menu');
    this.reason = reason;
    this.code = 'stale_menu';
    this.status = 409;
  }
}

const digitColumn = (line) => {
  const m = OPTION.exec(line);
  return m ? m[1].length : -1;
};

function isEndOfList(below, lastIndex, shownCount) {
  const counted = below.map((l) => OPTIONS_LEFT_OUT.exec(l)).find(Boolean);
  return counted ? lastIndex === shownCount + Number(counted[1]) : !below.some((l) => MORE_BELOW.test(l));
}

export function parseMenu(paneText) {
  if (!paneText || !MENU_FOOTER.test(paneText)) return null;
  const lines = paneText.split('\n');
  let last = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (OPTION.test(lines[i])) {
      last = i;
      break;
    }
  }
  if (last < 0) return null;
  const column = digitColumn(lines[last]);
  let first = last;
  for (let i = last - 1; i >= 0; i--) {
    const line = lines[i];
    if (OPTION.test(line) && digitColumn(line) === column) first = i;
    else if (line.trim() && line.search(/\S/) > column) continue;
    else break;
  }
  const hasTickedBox = lines.slice(first, last + 1).some((l) => TICKED_OPTION.test(l) && digitColumn(l) === column);
  const options = lines.slice(first, last + 1).flatMap((l) => {
    const m = OPTION.exec(l);
    return m && digitColumn(l) === column ? [{ index: Number(m[2]), label: m[3], marker: m[1] }] : [];
  });
  let q = first - 1;
  while (q >= 0 && !lines[q].trim()) q--;
  // Claude Code 2.1.341 draws a question behind a quote bar, wrapped over several lines.
  let questionLines = q >= 0 ? [lines[q]] : [];
  if (q >= 0 && QUOTED.test(lines[q])) {
    while (q > 0 && QUOTED.test(lines[q - 1])) questionLines.unshift(lines[--q]);
  }
  const question = questionLines.map((l) => l.replace(QUOTED, '').trim()).join(' ').trim();
  const tabLine = lines.slice(0, first).reverse().find((l) => /^\s*Ask(\s{2,}|\s·\s)/.test(l));
  const tabTokens = tabLine && /^\s*Ask\s{2,}/.test(tabLine) ? tabLine.trim().slice(3).trim().split(/\s{2,}/) : [];
  const tabs = tabTokens.map((t) => t.replace(/\s*✔$/, ''));
  const tabsDone = tabTokens.map((t) => /✔$/.test(t));
  const tabAt = tabLine ? lines.lastIndexOf(tabLine, first) : -1;
  const detail = [];
  for (let i = q - 1; i > tabAt && detail.length < DETAIL_LINES; i--) {
    if (DIALOG_TOP.test(lines[i])) break;
    const line = lines[i].replace(/^\s*[│┃]\s?/, '').trimEnd();
    if (line.trim() && !RULE_ONLY.test(line)) detail.unshift(line.trim());
  }
  const footer = lines.slice(last + 1).find((l) => MENU_FOOTER.test(l)) ?? '';
  const kind = tabLine || QUESTION_FOOTER.test(footer) ? 'question' : 'permission';
  // Text typed in the free-text row replaces its label: only its position, last and not cut off, names it.
  const tail = options.at(-1);
  const freeText = options.find((o) => FREE_TEXT.test(o.label))
    ?? (kind === 'question' && tail.index >= 3 && !tail.marker.includes('↓') && isEndOfList(lines.slice(last + 1), tail.index, options.length) ? tail : undefined);
  const choices = options.filter((o) => o !== freeText).map(({ index, label }) => ({ index, label }));
  const fingerprint = createHash('sha256')
    .update([kind, ...detail.map((l) => l.replace(COUNTDOWN, '')), question, ...choices.map((c) => `${c.index}.${c.label}`), ...(freeText ? ['free-text'] : [])].join('\n'))
    .digest('hex')
    .slice(0, 32);
  return {
    kind,
    question,
    detail,
    fingerprint,
    answered: tabLine ? (tabLine.match(/✔/g) ?? []).length : 0,
    choices,
    allowsText: Boolean(freeText),
    hasTickedBox,
    ...(freeText && { textIndex: freeText.index }),
    isOnFreeText: Boolean(freeText?.marker.includes('❯')),
    hasTypedText: Boolean(freeText && !FREE_TEXT.test(freeText.label)),
    tabs,
    tabsDone,
  };
}

// A lone multi-select has no Submit tab: it ends on its Submit line.
function tabSteps(a, isLone) {
  if (a.text) return [{ keys: [String(a.textIndex)] }, { text: a.text, keys: ['Enter'] }, ...(a.multiSelect ? [{ keys: ['Enter'] }] : [])];
  const digits = (a.indexes ?? []).map((n) => ({ keys: [String(n)] }));
  if (!a.multiSelect) return digits.slice(0, 1);
  return [...digits, { keys: ['Right'] }, ...(isLone ? [{ keys: ['Enter'] }] : [])];
}

const SUBMIT_SET = { keys: ['1'] };

export function keysFor({ index, textIndex, text, answers }) {
  if (Array.isArray(answers)) {
    const steps = answers.flatMap((a) => tabSteps(a, answers.length === 1));
    return answers.length > 1 ? [...steps, SUBMIT_SET] : steps;
  }
  if (text) return [{ keys: [String(textIndex)] }, { text, keys: ['Enter'] }];
  return [{ keys: [String(index)] }];
}

const pause = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

async function claudeStatusOf(herdr, pane) {
  const snapshot = await herdr.snapshot();
  return (snapshot?.agents ?? []).find((a) => a.pane_id === pane && a.agent === 'claude')?.agent_status ?? null;
}

export function isDialogAtBottom(screen) {
  const tail = String(screen ?? '').split('\n').filter((l) => l.trim()).slice(-3);
  return tail.some((l) => /\besc\b/i.test(l));
}

// Claude Code 2.1.348 draws markdown markers as written but wraps inside a long word: only spaces differ.
const bare = (t) => String(t ?? '').replace(/\s+/g, '');

// The tab a question set is on: the menu shows its question, or only its last lines.
export function currentTabOf(menu, questions) {
  const shown = bare(menu.question);
  if (!shown || !Array.isArray(questions)) return -1;
  const all = questions.map(bare);
  const tabsWhere = (isMatch) => all.flatMap((q, i) => (isMatch(q) ? [i] : []));
  const exact = tabsWhere((q) => q === shown);
  const found = exact.length ? exact : tabsWhere((q) => q.endsWith(shown));
  return found.length === 1 ? found[0] : -1;
}

// A live dialog ends the screen with its key hints (Esc to cancel). Anything else at the bottom, the
// prompt box above all, means the menu is history, and arrows or Enter would accept and send Claude
// Code's suggested prompt instead.
async function liveMenuOf(herdr, pane) {
  const screen = await herdr.read(pane, { source: 'visible' });
  const menu = isDialogAtBottom(screen) ? parseMenu(screen) : null;
  if (!menu) throw new StaleMenuError('gone');
  return menu;
}

// A draft left on another tab shows no mark: every tab is read before the first answer is sent.
async function answerEveryTab({ press, readTab, from, answers }) {
  let at = from;
  const walkTo = async (to) => {
    while (at !== to) {
      const step = Math.sign(to - at);
      await press({ keys: [step > 0 ? 'Right' : 'Left'] });
      at += step;
      if ((await readTab(at)).answered > 0) throw new StaleMenuError();
    }
  };
  await walkTo(0);
  await walkTo(answers.length - 1);
  await walkTo(0);
  for (const [tab, a] of answers.entries()) {
    if (tab > 0) await readTab(tab);
    for (const step of tabSteps(a, false)) await press(step);
  }
  await press(SUBMIT_SET);
}

export async function answer({ herdr, pane, shown, index, text, answers, questions, pauseMs = 250, keepsTerminalInput = false }) {
  // Keys and text go to the pane only while it is a Claude waiting on this exact menu: a menu
  // answered in the terminal, or a Claude that exited leaving its last frame, must not get them.
  // herdr reads a multi-select question as idle, or done while unseen: the screen below is the proof.
  const status = await claudeStatusOf(herdr, pane);
  if (!status) throw new StaleMenuError('gone');
  const menu = await liveMenuOf(herdr, pane);
  if (!shown?.fingerprint || menu.fingerprint !== shown.fingerprint) throw new StaleMenuError();
  if (status !== 'blocked' && !(menu.kind === 'question' && (status === 'idle' || status === 'done'))) throw new StaleMenuError();
  if (keepsTerminalInput && menu.hasTypedText) throw new StaleMenuError('typed');
  if (keepsTerminalInput && menu.answered > 0) throw new StaleMenuError();
  // The keys assume the first tab, and arrows move between tabs without answering: walk back with Left.
  // An answered multi-select tab is refused, since its boxes cannot be read and a digit would untick them.
  let back = 0;
  if (menu.kind === 'question') {
    const at = answers && questions ? currentTabOf(menu, questions) : -1;
    // On the Submit tab no question is shown, and there a 2 cancels the set.
    if (at < 0 && ((answers && (questions || menu.tabs.length)) || menu.answered > 0)) throw new StaleMenuError();
    if (menu.answered > 0 && answers?.some((a, i) => a.multiSelect && menu.tabsDone?.[i])) throw new StaleMenuError();
    back = Math.max(at, 0);
  }
  if (menu.hasTypedText && (text || answers?.[back]?.text)) throw new StaleMenuError('typed');
  // A digit on a box ticked in the terminal would untick it.
  if (menu.hasTickedBox && answers?.some((a) => a.multiSelect)) throw new StaleMenuError();
  if (text && !menu.allowsText && !answers) throw new StaleMenuError();
  let sent = 0;
  const press = async (step) => {
    if (sent++ > 0) await pause(pauseMs);
    if (step.text !== undefined) await herdr.sendInput(pane, { text: step.text, keys: step.keys });
    else await herdr.sendKeys(pane, step.keys);
  };
  // A digit typed on the free-text row goes into the field, and Right does not switch tabs there.
  if (menu.isOnFreeText) await press({ keys: ['Up'] });
  if (keepsTerminalInput && answers?.length > 1) {
    const readTab = async (tab) => {
      await pause(pauseMs);
      const seen = await liveMenuOf(herdr, pane);
      if (currentTabOf(seen, questions) !== tab) throw new StaleMenuError();
      if (seen.hasTypedText) throw new StaleMenuError('typed');
      return seen;
    };
    await answerEveryTab({ press, readTab, from: back, answers });
    return;
  }
  for (const step of [...Array.from({ length: back }, () => ({ keys: ['Left'] })), ...keysFor({ index, text, textIndex: menu.textIndex, answers })]) await press(step);
}

// Every poll re-reads the blocked panes and broadcasts a new fingerprint; one unreadable frame there keeps the menu.
export function createBlockedWatcher({ hub, herdr, broadcast }) {
  const menus = new Map();
  const reading = new Map();
  const missed = new Set();
  function read(pane) {
    if (!reading.has(pane)) reading.set(pane, readMenu(pane).finally(() => reading.delete(pane)));
    return reading.get(pane);
  }
  async function readMenu(pane) {
    try {
      const screen = await herdr.read(pane, { source: 'visible' });
      return isDialogAtBottom(screen) ? parseMenu(screen) : null;
    } catch {
      return null;
    }
  }
  function publish(pane, menu) {
    missed.delete(pane);
    const isNew = !menus.has(pane) || menus.get(pane)?.fingerprint !== menu?.fingerprint;
    menus.set(pane, menu);
    if (isNew) broadcast('blocked', { pane, sessionId: hub.sessionByPane(pane)?.sessionId ?? null, menu });
    return menu;
  }
  const refresh = async (pane) => publish(pane, await read(pane));
  // A screen caught mid-redraw reads as nothing: only the second such frame in a row drops the menu.
  async function follow(pane) {
    const menu = await read(pane);
    if (!menu && menus.get(pane) && !missed.has(pane)) missed.add(pane);
    else publish(pane, menu);
  }
  // A read already in flight can predate what the caller just saw: let it land, then act.
  const reread = async (pane) => { await reading.get(pane); return refresh(pane); };
  const drop = async (pane) => { await reading.get(pane); return publish(pane, null); };
  hub.on('polled', (rows) => {
    const blocked = new Set([...rows.attended, ...rows.unattended].filter((r) => r.status === 'blocked').map((r) => r.pane));
    // A read slower than a poll is one frame, not two.
    for (const pane of blocked) if (!reading.has(pane)) follow(pane);
    for (const pane of [...menus.keys()]) {
      if (blocked.has(pane)) continue;
      menus.delete(pane);
      missed.delete(pane);
      broadcast('blocked', { pane, sessionId: hub.sessionByPane(pane)?.sessionId ?? null, menu: null });
    }
  });
  // What the page asks for: a blocked pane whose menu was read too early is read again.
  const currentMenuOf = async (pane) => (menus.has(pane) && !menus.get(pane) ? refresh(pane) : menus.get(pane) ?? null);
  return { menuOf: (pane) => menus.get(pane) ?? null, currentMenuOf, refresh, reread, drop };
}

export const answerRoute = ({ herdr, watcher, pauseMs }) => async ({ body }) => {
  const pane = String(body.pane ?? '');
  if (!/^[\w:.-]{1,64}$/.test(pane)) return { status: 400, json: { code: 'bad_request', message: 'pane' } };
  try {
    await answer({ herdr, pane, shown: body.shown, index: Number(body.index), text: typeof body.text === 'string' ? body.text : undefined, answers: Array.isArray(body.answers) ? body.answers : undefined, questions: Array.isArray(body.questions) ? body.questions.map(String) : undefined, pauseMs });
  } catch (err) {
    if (!(err instanceof StaleMenuError)) throw err;
    console.warn(`claudar: answer refused on ${pane}: ${err.reason}`);
    // Once gone, nothing is read back: a Claude that exited can leave its last frame on screen.
    const menu = (await (err.reason === 'gone' ? watcher?.drop(pane) : watcher?.reread(pane))) ?? null;
    return { status: 409, json: { code: err.code, reason: err.reason, menu } };
  }
  return { status: 204 };
};
