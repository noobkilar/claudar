import { S, el, api, selectedRow } from './api.js';
import { uiButton, uiTab, uiCard } from './ui.js';
import { questionTexts, staleNotice } from './format.js';
import { openTerminal } from './terminal.js';

let notice = null;
// Keys take seconds to reach the terminal, and the card is redrawn meanwhile with the picks still in it.
const sending = new Set();

function lastQuestion() {
  const entries = S.session?.entries ?? [];
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i].kind === 'answer') return null;
    if (entries[i].kind === 'question') return entries[i];
  }
  return null;
}

async function send(card, body) {
  if (sending.has(body.pane)) return;
  sending.add(body.pane);
  const sessionId = S.selected;
  notice = null;
  document.querySelector('.blocked-notice')?.remove();
  for (const b of card.querySelectorAll('button')) b.disabled = true;
  const res = await api.answer(body).finally(() => sending.delete(body.pane));
  if (res.status === 409) {
    const menu = res.data?.menu ?? null;
    S.blocked[body.pane] = menu;
    notice = { sessionId, text: staleNotice(res.data?.reason, menu), isWithoutMenu: !menu && res.data?.reason !== 'typed', isDrawn: false };
    const slot = document.getElementById('blocked-slot');
    if (slot) delete slot.dataset.key;
    renderBlocked();
    document.querySelector('.blocked-notice')?.scrollIntoView({ block: 'nearest' });
  } else if (!res.ok) {
    card.append(el('p', { class: 'stale' }, res.data?.message || 'Échec de la réponse.'));
    for (const b of card.querySelectorAll('button')) b.disabled = false;
  }
}

const detailNode = (menu) => (menu.detail?.length ? el('pre', { class: 'menu-detail' }, menu.detail.join('\n')) : '');

function permissionCard(row, menu) {
  const card = uiCard([el('h4', {}, '⏸ ', menu.question), detailNode(menu)], { tone: 'alert', tag: 'div', class: 'ask-card blocked' });
  card.append(el('div', { class: 'choices' }, ...menu.choices.map((c) => uiButton(`${c.index}. ${c.label}`, { tone: c.index === 1 ? 'primary' : 'plain', onclick: () => send(card, { pane: row.pane, shown: { fingerprint: menu.fingerprint }, index: c.index }) }))));
  return card;
}

// Keyed by the question, not the menu: what was picked survives a redraw of the card.
const livePicks = new Map();

function picksOf(row, menu, question) {
  const id = `${row.pane}|${question.toolUseId || menu.fingerprint}`;
  const before = livePicks.get(id);
  const picks = question.questions.map((q, qi) => {
    const options = q.options.join('\n');
    return before?.[qi]?.options === options ? before[qi] : { options, indexes: [], text: '' };
  });
  picks.at = before?.at;
  livePicks.set(id, picks);
  return picks;
}

// One tab per question, then « Envoyer » with the recap, as the terminal shows it.
function questionCard(row, menu, question) {
  const qs = question.questions;
  const picks = picksOf(row, menu, question);
  let at = picks.at ?? 0;
  const card = uiCard([], { tone: 'alert', tag: 'div', class: 'ask-card blocked ask-live', tabindex: '-1' });
  const isDone = (qi) => picks[qi].text.trim() || picks[qi].indexes.length;
  const answerText = (qi) => picks[qi].text.trim() || picks[qi].indexes.map((i) => qs[qi].options[i - 1]).join(', ');
  const hasSubmitTab = qs.length > 1;
  const go = (i) => { at = picks.at = Math.max(0, Math.min(hasSubmitTab ? qs.length : qs.length - 1, i)); draw(); };
  const submit = () => {
    if (qs.some((_, qi) => !isDone(qi))) return go(qs.findIndex((_, qi) => !isDone(qi)));
    send(card, { pane: row.pane, shown: { fingerprint: menu.fingerprint }, questions: questionTexts(qs), answers: qs.map((q, qi) => (picks[qi].text.trim() ? { text: picks[qi].text.trim(), textIndex: q.options.length + 1, multiSelect: q.multiSelect } : { indexes: picks[qi].indexes, multiSelect: q.multiSelect })) });
  };
  const choose = (qi, index) => {
    const p = picks[qi];
    p.text = '';
    if (qs[qi].multiSelect) p.indexes = p.indexes.includes(index) ? p.indexes.filter((x) => x !== index) : [...p.indexes, index].sort((x, y) => x - y);
    else { p.indexes = [index]; if (!hasSubmitTab) return submit(); return go(qi + 1); }
    draw();
  };
  function tabs() {
    if (!hasSubmitTab) return '';
    return el('div', { class: 'al-tabs', role: 'tablist', 'aria-label': `${qs.length} questions` },
      el('span', { class: 'al-count' }, `${qs.length} questions`),
      ...qs.map((q, qi) => uiTab([el('span', { class: 'al-n' }, isDone(qi) ? '✓' : String(qi + 1)), q.header || `Question ${qi + 1}`], { role: 'tab', 'aria-selected': String(at === qi), class: `al-tab${isDone(qi) ? ' is-done' : ''}`, onclick: () => go(qi) })),
      uiTab('Envoyer', { role: 'tab', 'aria-selected': String(at === qs.length), class: 'al-tab is-submit', onclick: () => go(qs.length) }));
  }
  function questionPane(qi) {
    const q = qs[qi];
    const p = picks[qi];
    const free = el('input', { class: 'al-free', type: 'text', placeholder: 'Autre réponse, écrite…', value: p.text, oninput: (e) => { p.text = e.target.value; if (p.text) p.indexes = []; for (const o of card.querySelectorAll('.al-opt')) o.classList.toggle('is-picked', false); card.querySelector(`.al-tab:nth-of-type(${qi + 1})`)?.classList.toggle('is-done', Boolean(isDone(qi))); }, onkeydown: (e) => { if (e.key === 'Enter' && p.text.trim()) { e.preventDefault(); hasSubmitTab ? go(qi + 1) : submit(); } } });
    return el('div', { class: 'al-pane' },
      el('div', { class: 'al-head' }, el('span', { class: 'al-kicker' }, q.header || 'Question'), q.multiSelect ? el('span', { class: 'al-hint' }, 'plusieurs choix') : ''),
      el('p', { class: 'al-text' }, q.text),
      el('div', { class: 'al-opts', role: q.multiSelect ? 'group' : 'radiogroup' }, ...q.options.map((o, oi) => el('button', { type: 'button', class: `al-opt${p.indexes.includes(oi + 1) ? ' is-picked' : ''}${q.multiSelect ? ' is-multi' : ''}`, role: q.multiSelect ? 'checkbox' : 'radio', 'aria-checked': String(p.indexes.includes(oi + 1)), onclick: () => choose(qi, oi + 1) }, el('span', { class: 'al-key' }, String(oi + 1)), el('span', { class: 'al-label' }, o), el('span', { class: 'al-mark', 'aria-hidden': 'true' })))),
      free,
      el('div', { class: 'al-actions' },
        hasSubmitTab && qi > 0 ? uiButton('← Précédente', { onclick: () => go(qi - 1) }) : el('span'),
        hasSubmitTab ? uiButton(qi === qs.length - 1 ? 'Revoir et envoyer →' : 'Suivante →', { tone: 'primary', disabled: !isDone(qi), onclick: () => go(qi + 1) }) : uiButton('Répondre', { tone: 'primary', disabled: !isDone(qi), onclick: submit })));
  }
  function submitPane() {
    const missing = qs.filter((_, qi) => !isDone(qi)).length;
    return el('div', { class: 'al-pane' },
      el('div', { class: 'al-head' }, el('span', { class: 'al-kicker' }, 'Tes réponses')),
      el('dl', { class: 'al-recap' }, ...qs.flatMap((q, qi) => [el('dt', {}, q.header || `Question ${qi + 1}`), el('dd', { class: isDone(qi) ? '' : 'is-missing', onclick: () => go(qi) }, isDone(qi) ? answerText(qi) : 'pas encore répondue')])),
      el('div', { class: 'al-actions' }, uiButton('← Modifier', { onclick: () => go(qs.length - 1) }),
        uiButton(missing ? `Encore ${missing} à répondre` : 'Envoyer les réponses', { tone: 'primary', disabled: missing > 0, onclick: submit })));
  }
  function draw() {
    card.replaceChildren(detailNode(menu), tabs(), at < qs.length ? questionPane(at) : submitPane());
  }
  card.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (e.key === 'ArrowRight') { e.preventDefault(); go(at + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(at - 1); }
    else if (/^[1-9]$/.test(e.key) && at < qs.length && Number(e.key) <= qs[at].options.length) { e.preventDefault(); choose(at, Number(e.key)); }
    else if (e.key === 'Enter' && at === qs.length) { e.preventDefault(); submit(); }
  });
  draw();
  return card;
}

function answersOf(qs, picks) {
  return qs.map((q, qi) => (picks[qi].text.trim() ? { text: picks[qi].text.trim(), textIndex: q.options.length + 1, multiSelect: q.multiSelect } : { indexes: picks[qi].indexes, multiSelect: q.multiSelect }));
}

function unwireThread() {
  for (const n of document.querySelectorAll('.entry.ask.is-live')) {
    n.classList.remove('is-live');
    delete n.dataset.liveKey;
    n.querySelectorAll('.ask-free, .ask-chat, .ask-live-foot').forEach((x) => x.remove());
    // An answer that landed first has already marked the chosen options: they stay.
    const isAnswered = n.classList.contains('answered');
    n.querySelectorAll('.opt').forEach((o) => { if (!isAnswered) o.classList.remove('chosen'); o.removeAttribute('role'); o.removeAttribute('tabindex'); o.onclick = null; o.onkeydown = null; });
  }
}

function threadQuestionCard(row, menu, question, key) {
  const node = question.toolUseId ? document.querySelector(`.entry.ask[data-tool-use-id="${CSS.escape(question.toolUseId)}"]`) : null;
  // Rewired from scratch: a listener kept from the previous card would answer for it.
  unwireThread();
  if (!node) return null;
  const qs = question.questions;
  const picks = picksOf(row, menu, question);
  const isDone = (qi) => Boolean(picks[qi].text.trim() || picks[qi].indexes.length);
  const done = () => qs.filter((_, qi) => isDone(qi)).length;
  const submits = [];
  const progress = [];
  const tabs = [];
  const slotCard = uiCard([], { tone: 'alert', tag: 'div', class: 'ask-card blocked ask-dock' });
  const submit = () => { if (done() === qs.length) send(slotCard, { pane: row.pane, shown: { fingerprint: menu.fingerprint }, questions: questionTexts(qs), answers: answersOf(qs, picks) }); };
  const sync = () => {
    node.querySelectorAll('.ask-one').forEach((one) => {
      const qi = Number(one.dataset.q);
      one.classList.toggle('is-answered', isDone(qi));
      one.querySelectorAll('.opt').forEach((o) => o.classList.toggle('chosen', !picks[qi].text.trim() && picks[qi].indexes.includes(Number(o.dataset.o))));
    });
    for (const b of submits) { b.disabled = done() < qs.length; b.textContent = done() < qs.length ? `Encore ${qs.length - done()} à répondre` : 'Envoyer les réponses'; }
    for (const p of progress) p.textContent = `${done()} sur ${qs.length} répondue${done() > 1 ? 's' : ''}`;
    tabs.forEach((t, qi) => { t.classList.toggle('is-done', isDone(qi)); t.querySelector('.al-n').textContent = isDone(qi) ? '✓' : String(qi + 1); });
  };
  const choose = (qi, index) => {
    const p = picks[qi];
    p.text = '';
    const free = node.querySelector(`.ask-one[data-q="${qi}"] .ask-free`);
    if (free) free.value = '';
    p.indexes = qs[qi].multiSelect ? (p.indexes.includes(index) ? p.indexes.filter((x) => x !== index) : [...p.indexes, index].sort((x, y) => x - y)) : [index];
    sync();
    if (qs.length === 1 && !qs[0].multiSelect) submit();
  };
  node.dataset.liveKey = key;
  node.classList.add('is-live');
  node.querySelectorAll('.ask-one').forEach((one) => {
    const qi = Number(one.dataset.q);
    one.querySelectorAll('.opt').forEach((o) => {
      o.setAttribute('role', qs[qi]?.multiSelect ? 'checkbox' : 'radio');
      o.setAttribute('tabindex', '0');
      o.onclick = () => choose(qi, Number(o.dataset.o));
      o.onkeydown = (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); choose(qi, Number(o.dataset.o)); } };
    });
    one.append(el('input', { class: 'ask-free', type: 'text', placeholder: 'Autre réponse, écrite…', value: picks[qi]?.text ?? '', oninput: (ev) => { picks[qi].text = ev.target.value; if (picks[qi].text) picks[qi].indexes = []; sync(); }, onkeydown: (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); submit(); } } }));
    // Claude Code's last option, under the free text: no answer, the session talks it over instead.
    if (qs.length === 1 && !qs[qi]?.multiSelect) one.append(uiButton('Discuter de la question', { size: 'sm', class: 'ask-chat', title: 'La dernière option de Claude Code : au lieu de choisir, tu en discutes avec la session', onclick: () => send(slotCard, { pane: row.pane, shown: { fingerprint: menu.fingerprint }, questions: questionTexts(qs), answers: [{ indexes: [qs[qi].options.length + 2], multiSelect: false }] }) }));
  });
  const footSubmit = uiButton([], { tone: 'primary', onclick: submit });
  const footProgress = el('span', { class: 'muted' });
  submits.push(footSubmit); progress.push(footProgress);
  node.append(el('div', { class: 'ask-live-foot' }, footProgress, footSubmit));
  const dockSubmit = uiButton([], { tone: 'primary', onclick: submit });
  const dockProgress = el('span', { class: 'muted' });
  submits.push(dockSubmit); progress.push(dockProgress);
  slotCard.append(detailNode(menu), el('div', { class: 'al-tabs' },
    el('span', { class: 'al-count' }, `${qs.length} question${qs.length > 1 ? 's' : ''}`),
    ...qs.map((q, qi) => { const t = uiTab([el('span', { class: 'al-n' }, String(qi + 1)), q.header || `Question ${qi + 1}`], { class: 'al-tab', title: 'Aller à cette question', onclick: () => node.querySelector(`.ask-one[data-q="${qi}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }); tabs.push(t); return t; }),
    el('span', { class: 'ask-dock-end' }, dockProgress, dockSubmit)));
  sync();
  return slotCard;
}

// A menu read before Claude Code drew it comes back empty: read again, at most every 2 s.
let lastReread = 0;
function rereadMenu(pane) {
  if (Date.now() - lastReread < 2000) return;
  lastReread = Date.now();
  setTimeout(async () => {
    const res = await api.blocked(pane);
    if (res.data?.menu) { S.blocked[pane] = res.data.menu; renderBlocked(); } else renderBlocked();
  }, 2000);
}

// Past this, a menu Claudar cannot read is one to answer in the terminal.
const UNREADABLE_AFTER_MS = 8000;
const unreadSince = new Map();

function unreadCard(row, isUnreadable) {
  const text = isUnreadable ? 'Claudar n’arrive pas à lire ce menu : réponds dans le terminal.' : 'Lecture du menu…';
  return uiCard([el('h4', {}, '⏸ La session attend une réponse dans le terminal.'), el('p', { class: 'muted' }, text),
    isUnreadable ? el('div', { class: 'choices' }, uiButton('Voir le terminal', { tone: 'primary', onclick: () => openTerminal(row) })) : ''], { tone: 'alert', tag: 'div', class: 'ask-card blocked' });
}

// With no menu left the session soon stops being blocked: that line stays until a menu returns, is given up as unreadable, or the developer moves on.
function drawNotice(slot, row, menu) {
  slot.querySelector('.blocked-notice')?.remove();
  if (!notice) return;
  if (notice.sessionId !== S.selected) {
    if (notice.isWithoutMenu && notice.isDrawn) notice = null;
    return;
  }
  if (notice.isWithoutMenu ? menu : row?.status !== 'blocked') { notice = null; return; }
  notice.isDrawn = true;
  slot.append(el('p', { class: 'blocked-notice', role: 'status' }, notice.text));
}

export function renderBlocked() {
  const slot = document.getElementById('blocked-slot');
  if (!slot) return;
  const row = selectedRow();
  const menu = row?.status === 'blocked' ? S.blocked[row.pane] : null;
  drawCard(slot, row, menu);
  drawNotice(slot, row, menu);
}

function drawCard(slot, row, menu) {
  if (row && (row.status !== 'blocked' || menu)) unreadSince.delete(row.pane);
  if (!row || row.status !== 'blocked') { unwireThread(); delete slot.dataset.key; delete slot.dataset.unread; return slot.replaceChildren(); }
  if (!menu) {
    unwireThread();
    delete slot.dataset.key;
    rereadMenu(row.pane);
    if (!unreadSince.has(row.pane)) unreadSince.set(row.pane, Date.now());
    const isUnreadable = Date.now() - unreadSince.get(row.pane) >= UNREADABLE_AFTER_MS;
    // The notice says it all until then: no loading line above it.
    if (notice?.isWithoutMenu && notice.sessionId === S.selected) {
      if (!isUnreadable) { delete slot.dataset.unread; return slot.replaceChildren(); }
      notice = null;
    }
    const shown = `${row.pane}|${isUnreadable}`;
    // Drawn once per state: a card rebuilt on every reread would swallow the click on its button.
    if (slot.dataset.unread === shown && slot.firstElementChild) return;
    slot.dataset.unread = shown;
    slot.replaceChildren(unreadCard(row, isUnreadable));
    const thread = document.getElementById('conversation');
    thread.scrollTop = thread.scrollHeight;
    return;
  }
  delete slot.dataset.unread;
  // The same menu keeps its card: rebuilding it on every refresh dropped the focus and what the developer
  // had typed or picked in it.
  const key = `${row.pane}|${menu.fingerprint ?? ''}`;
  const question = menu.kind === 'question' ? lastQuestion() : null;
  const threadNode = question?.toolUseId ? document.querySelector(`.entry.ask[data-tool-use-id="${CSS.escape(question.toolUseId)}"]`) : null;
  const isThreadWired = !threadNode || threadNode.dataset.liveKey === key;
  if (slot.dataset.key === key && slot.firstElementChild?.classList.contains('blocked') && isThreadWired) return;
  slot.dataset.key = key;
  slot.replaceChildren(question ? (threadQuestionCard(row, menu, question, key) ?? questionCard(row, menu, question)) : (unwireThread(), permissionCard(row, menu)));
  const box = document.getElementById('conversation');
  box.scrollTop = box.scrollHeight;
}
