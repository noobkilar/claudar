import { S, el, api, selectedRow, toast } from './api.js';
import { recallUi, rememberUi } from './uistate.js';
import { draftSync, mergeDraft, sentDraftKey } from './draftsync.js';

const MIC_PATH = 'M12 14a3 3 0 0 0 3-3V5a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1a7 7 0 0 0 6-6.9z';
// An arrow pointing up, drawn as strokes so it stays legible at 18 px on the yellow button.
const SEND_PATH = 'M12 19V5M5.5 11.5 12 5l6.5 6.5';
const FORCE_PATH = 'M13 3 5 14h6l-1 7 8-11h-6l1-7Z';
function svgIcon(d, { isStroke = false, size = 18 } = {}) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', String(size)); svg.setAttribute('height', String(size)); svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  if (isStroke) { path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '2.6'); path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round'); } else path.setAttribute('fill', 'currentColor');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}
const micIcon = () => svgIcon(MIC_PATH);
import { renderPending } from './conversation.js';
import { thumbs, fileChips, uploadAttachment, imageFilesOf } from './images.js';
import { openTerminal } from './terminal.js';
import { createDictation, dictationSettings, dictationLanguage, dictationReason, isMicBlocked } from './dictation.js';
import { COMPOSER_ACTIONS, shortcuts, comboOf, actionOfCombo } from './shortcuts.js';
import { popover, closePop } from './controls.js';
import { keepAliveWarningText, isInterruptible, composerKeyAction, attachmentToken, expandAttachments, commandMatches, isScreenCommand } from './format.js';
import { uiIconButton } from './ui.js';

let textarea = null;
let bar = null;
let strip = null;

// What is attached, shown by name in the text; the path replaces the name when the prompt is sent.
let attached = [];
let picker = null;

// Each session keeps its own composer: text and attachments, saved in the browser as typed.
const COMPOSER_DRAFTS = 'composerDrafts';
let composerSessionId = null;
let draftSaveTimer = null;
const composerDrafts = () => recallUi(COMPOSER_DRAFTS) ?? {};

// What each session was sent from this composer: a saved draft with the same text and attachments is a leftover, not a draft.
const COMPOSER_SENT = 'composerSent';
const SENT_KEPT = 5;
const sentTexts = () => recallUi(COMPOSER_SENT) ?? {};
const markSent = (sessionId, { value, attached }) => {
  const all = sentTexts();
  all[sessionId] = [sentDraftKey(value, attached), ...(all[sessionId] ?? [])].slice(0, SENT_KEPT);
  rememberUi(COMPOSER_SENT, all);
};
const unmarkSent = (sessionId, { value, attached }) => {
  const all = sentTexts();
  all[sessionId] = (all[sessionId] ?? []).filter((t) => t !== sentDraftKey(value, attached));
  rememberUi(COMPOSER_SENT, all);
};
const isAlreadySent = (sessionId, { value = '', attached = [] }) => Boolean(value.trim()) && (sentTexts()[sessionId] ?? []).includes(sentDraftKey(value, attached));
const sync = draftSync(() => composerDrafts()[composerSessionId]?.at);
function saveComposerDraft() {
  clearTimeout(draftSaveTimer);
  if (!composerSessionId || !textarea || !sync.isCurrent()) return;
  const all = composerDrafts();
  if ((textarea.value || attached.length) && !isAlreadySent(composerSessionId, { value: textarea.value, attached })) all[composerSessionId] = { value: textarea.value, attached, at: Date.now() };
  else delete all[composerSessionId];
  rememberUi(COMPOSER_DRAFTS, all);
  sync.adopt();
}
function saveComposerDraftOf(sessionId) {
  const all = composerDrafts();
  delete all[sessionId];
  rememberUi(COMPOSER_DRAFTS, all);
}
const saveComposerDraftSoon = () => { sync.adopt(); clearTimeout(draftSaveTimer); draftSaveTimer = setTimeout(saveComposerDraft, 300); };
function swapComposerSession() {
  if (S.selected === composerSessionId) return;
  saveComposerDraft();
  composerSessionId = S.selected;
  const saved = composerDrafts()[S.selected];
  const draft = saved && !isAlreadySent(S.selected, saved) ? saved : null;
  if (saved && !draft) saveComposerDraftOf(S.selected);
  textarea.value = draft?.value ?? '';
  attached = draft?.attached ?? [];
  sync.adopt();
  renderStrip();
}
// Another tab changed this session's draft: an idle tab follows it, the one being typed in keeps its own.
window.addEventListener('storage', (e) => {
  if (e.key !== 'claudar:ui' || !textarea || !composerSessionId || sync.isCurrent() || document.activeElement === textarea) return;
  const draft = composerDrafts()[composerSessionId];
  textarea.value = draft && !isAlreadySent(composerSessionId, draft) ? draft.value : '';
  attached = draft?.attached ?? [];
  sync.adopt();
  renderStrip();
});

function removeAttachment(a) {
  textarea.value = textarea.value.split(a.token).join('').replace(/ {2,}/g, ' ');
  attached = attached.filter((x) => x !== a);
  renderStrip();
  textarea.focus();
}

// Typing anywhere in the page lands in the composer: the key's character follows the focus.
export function focusComposer() {
  if (!textarea || textarea.disabled || textarea.readOnly) return;
  textarea.focus();
}

export function pasteIntoComposer(text) {
  if (!textarea || textarea.disabled || textarea.readOnly) return;
  textarea.focus();
  textarea.setRangeText(text, textarea.selectionStart, textarea.selectionEnd, 'end');
  renderStrip();
}

function renderStrip() {
  attached = attached.filter((a) => textarea.value.includes(a.token));
  const images = attached.filter((a) => a.imageName);
  const others = attached.filter((a) => !a.imageName);
  strip.replaceChildren(
    thumbs(images.map((a) => a.imageName), { onRemove: (name) => removeAttachment(images.find((a) => a.imageName === name)) }),
    fileChips(others.map((a) => a.token.slice(3, -1)), { onRemove: (name) => removeAttachment(others.find((a) => a.token.slice(3, -1) === name)) }),
  );
}

// One frame of what the developer picks in the browser's share dialog, attached as a PNG. The stream is
// stopped as soon as the frame is drawn.
async function captureScreen({ isRegion = false } = {}) {
  const desktop = await api.screenshot({ isRegion });
  if (desktop.ok && desktop.data?.isCancelled) return;
  if (desktop.ok && desktop.data?.data) {
    const bytes = Uint8Array.from(atob(desktop.data.data), (c) => c.charCodeAt(0));
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    return attachFiles([new File([bytes], `ecran-${stamp}.png`, { type: 'image/png' })]);
  }
  // No desktop tool on this machine: the browser asks which screen to share.
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'monitor' }, audio: false });
  } catch {
    return;
  }
  try {
    const video = el('video', { muted: true, playsinline: true });
    video.srcObject = stream;
    await video.play();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const canvas = el('canvas', { width: String(video.videoWidth), height: String(video.videoHeight) });
    canvas.getContext('2d').drawImage(video, 0, 0);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    if (blob) await attachFiles([new File([blob], `capture-${stamp}.png`, { type: 'image/png' })]);
  } finally {
    for (const track of stream.getTracks()) track.stop();
  }
}

export async function attachFiles(files) {
  if (!textarea || textarea.disabled || !files.length) return;
  textarea.focus();
  for (const file of files) {
    const stored = await uploadAttachment(file);
    if (!stored) continue;
    const token = attachmentToken(file.name || 'image.png', attached.map((a) => a.token));
    attached.push({ token, id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, ...stored });
    saveComposerDraftSoon();
    const before = textarea.value.slice(0, textarea.selectionStart);
    textarea.setRangeText(`${before && !/\s$/.test(before) ? ' ' : ''}${token} `, textarea.selectionStart, textarea.selectionEnd, 'end');
  }
  renderStrip();
}

export const pasteImages = attachFiles;

const PLACEHOLDER = 'Écris à la session… (Entrée pour envoyer, Alt+Entrée pour une nouvelle ligne, Échap pour interrompre)';
let suggestion = null;

// Claude Code's proposed next prompt, shown greyed in the empty box like in the terminal; Tab takes it.
export function setSuggestion(text) {
  suggestion = text || null;
  if (!textarea) return;
  textarea.placeholder = suggestion ? `${suggestion}   (Tab pour la prendre)` : PLACEHOLDER;
  textarea.classList.toggle('has-suggestion', Boolean(suggestion));
}

// Whether the next message rereads the cache or rewrites the whole context, beside the switch that keeps it warm.
function cacheState(row) {
  const cache = row && S.limits?.cacheBySession?.[row.sessionId];
  if (!cache) return '';
  const ttlMs = S.session?.sessionId === row.sessionId && S.session.usage?.ttl === '1h' ? 3_600_000 : 300_000;
  const left = row.lastActivityAt ? Date.parse(row.lastActivityAt) + ttlMs - Date.now() : null;
  const isWarm = cache.isWarm && (left == null || left > 0);
  const hit = cache.hitRatio != null ? ` · ${Math.round(cache.hitRatio * 100)} % relu` : '';
  const expires = isWarm && left != null && row.status !== 'working' ? ` · expire dans ${Math.max(1, Math.round(left / 60_000))} min` : '';
  return el('span', { class: `cache-state ${isWarm ? 'warm' : 'cold'}`, title: isWarm ? 'Le prochain message relit le contexte depuis le cache, à bas prix.' : 'Cache expiré : le prochain message réécrit tout le contexte, au prix fort.' }, isWarm ? `Cache chaud${hit}${expires}` : 'Cache froid');
}

// Typing a lone /word opens the session's commands and skills, like the terminal's list.
let commands = { sessionId: null, list: [] };
let commandMenu = null;
let commandIndex = 0;
let commandShown = [];

async function loadCommands(sessionId) {
  if (commands.sessionId === sessionId) return;
  commands = { sessionId, list: [] };
  const res = await api.commands(sessionId);
  if (res.ok && commands.sessionId === sessionId) commands.list = res.data.commands;
}

function closeCommandMenu() {
  commandMenu?.remove();
  commandMenu = null;
  commandShown = [];
  textarea?.removeAttribute('aria-activedescendant');
}

async function renderCommandMenu() {
  const row = selectedRow();
  if (!row?.sessionId || !textarea.value.startsWith('/')) return closeCommandMenu();
  await loadCommands(row.sessionId);
  const found = commandMatches(textarea.value, commands.list);
  if (!found?.length) return closeCommandMenu();
  commandShown = found.slice(0, 50);
  commandIndex = Math.min(commandIndex, commandShown.length - 1);
  if (!commandMenu) {
    commandMenu = el('div', { class: 'command-menu', id: 'command-menu', role: 'listbox', 'aria-label': 'Commandes et skills' });
    textarea.before(commandMenu);
  }
  commandMenu.replaceChildren(...commandShown.map((c, i) => el('div', {
    class: `command-item${i === commandIndex ? ' active' : ''}`, role: 'option', id: `cmd-${i}`, 'aria-selected': String(i === commandIndex),
    onmousedown: (e) => { e.preventDefault(); commandIndex = i; pickCommand(false); },
  }, el('span', { class: 'command-name' }, `/${c.name}`), el('span', { class: `command-kind ${c.kind}` }, c.kind === 'skill' ? 'skill' : 'Claude Code'), el('span', { class: 'command-desc' }, c.description))));
  textarea.setAttribute('aria-activedescendant', `cmd-${commandIndex}`);
  commandMenu.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
}

function pickCommand(isSend) {
  const c = commandShown[commandIndex];
  if (!c) return;
  textarea.value = isSend ? `/${c.name}` : `/${c.name} `;
  closeCommandMenu();
  textarea.focus();
  if (isSend) sendPrompt();
}

// Arrows move in the list, Tab completes, Enter picks and sends, Escape closes the list only.
function commandMenuKey(e) {
  if (!commandMenu) return false;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    commandIndex = (commandIndex + (e.key === 'ArrowDown' ? 1 : -1) + commandShown.length) % commandShown.length;
    renderCommandMenu();
  } else if (e.key === 'Tab' && !e.shiftKey) pickCommand(false);
  else if (e.key === 'Enter' && !e.shiftKey && !e.altKey) pickCommand(true);
  else if (e.key === 'Escape') { e.stopPropagation(); closeCommandMenu(); }
  else return false;
  e.preventDefault();
  return true;
}

// A prompt starting with ! is not for Claude: Claude Code runs it in the session's shell.
// One frame from the webcam, like the phone's « Appareil photo ».
async function takePhoto() {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  } catch {
    return toast('Pas de caméra accessible.');
  }
  try {
    const video = el('video', { muted: true, playsinline: true });
    video.srcObject = stream;
    await video.play();
    await new Promise((r) => setTimeout(r, 600));
    const canvas = el('canvas', { width: String(video.videoWidth), height: String(video.videoHeight) });
    canvas.getContext('2d').drawImage(video, 0, 0);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    if (blob) await attachFiles([new File([blob], `photo-${stamp}.jpg`, { type: 'image/jpeg' })]);
  } finally {
    for (const track of stream.getTracks()) track.stop();
  }
}

const kbd = (combo) => (combo ? el('kbd', { class: 'pop-kbd' }, combo.replace(/Meta/g, 'Win').replace(/\+/g, ' + ')) : '');

// What each composer action does; the + menu and the shortcuts run the same function.
const RUN = {
  dictate: () => toggleDictation(),
  screenshot: () => captureScreen(),
  region: () => captureScreen({ isRegion: true }),
  photo: () => takePhoto(),
  files: () => picker.click(),
  terminal: () => openTerminal(selectedRow()),
  plus: () => { const anchor = document.querySelector('.ui-icon.plus'); if (anchor) openPlusMenu(anchor); },
};

function openPlusMenu(anchor) {
  popover(anchor, () => {
    const keys = shortcuts();
    return [el('div', { class: 'pop-group' }, ...COMPOSER_ACTIONS.filter((a) => a.key !== 'plus' && a.key !== 'dictate').map((a) =>
      el('button', { type: 'button', class: 'pop-item', role: 'menuitem', onclick: () => { closePop(); RUN[a.key](); } },
        el('span', { class: 'pop-icon', 'aria-hidden': 'true' }, a.icon), el('span', { class: 'pop-label' }, a.label), kbd(keys[a.key]))))];
  });
}

// The microphone button, and the hotkey set in Réglages › Saisie: the text grows in the prompt
// while the developer speaks, at the caret where they started.
let micState = 'off';
let micStatus = null;
let micStatusTimer = null;
let isMicHeld = false;
let dictRange = null;
let dictSessionId = null;
async function refreshMicStatus() {
  clearTimeout(micStatusTimer);
  const res = await api.dictationStatus(dictationLanguage()).catch(() => null);
  if (!res?.ok) return;
  micStatus = res.data;
  renderComposer();
  if (micStatus.status === 'starting') micStatusTimer = setTimeout(refreshMicStatus, 2000);
}
window.addEventListener('focus', () => { if (micStatus?.status === 'unavailable') refreshMicStatus(); });
const dictation = createDictation({
  onState: (state) => {
    micState = state;
    textarea.readOnly = state !== 'off';
    if (state === 'off') { dictRange = null; textarea.classList.remove('is-dictating'); textarea.focus(); refreshMicStatus(); }
    renderComposer();
  },
  write: (text, { isFinal }) => {
    if (!dictRange) return;
    // Left mid-dictation: the last words go to the draft of the session they were said for.
    const isAway = composerSessionId !== dictSessionId;
    if (isAway && !isFinal) return;
    const value = isAway ? composerDrafts()[dictSessionId]?.value ?? '' : textarea.value;
    const before = value.slice(0, dictRange.start);
    const glue = before && !/\s$/.test(before) && text ? ' ' : '';
    const piece = glue + text;
    const next = before + piece + value.slice(dictRange.start + dictRange.length);
    if (isAway) {
      const all = composerDrafts();
      all[dictSessionId] = { attached: [], ...all[dictSessionId], value: next, at: Date.now() };
      return rememberUi(COMPOSER_DRAFTS, all);
    }
    textarea.value = next;
    dictRange.length = piece.length;
    const caret = dictRange.start + piece.length;
    textarea.setSelectionRange(caret, caret);
    textarea.classList.toggle('is-dictating', !isFinal);
    renderStrip();
  },
});
function startDictation() {
  if (dictation.isActive || !selectedRow() || isMicBlocked(micStatus)) return;
  dictSessionId = S.selected;
  dictRange = { start: textarea.selectionStart, length: 0 };
  if (textarea.selectionEnd > textarea.selectionStart) textarea.setRangeText('', textarea.selectionStart, textarea.selectionEnd, 'start');
  dictation.start();
}
function toggleDictation() {
  if (dictation.isActive) dictation.stop();
  else startDictation();
}
function holdMic(e) {
  if (dictationSettings().mode !== 'hold' || e.button !== 0) return;
  e.preventDefault();
  // The bar re-renders while recording: without this, a touch keeps reporting to the removed button.
  e.target.releasePointerCapture?.(e.pointerId);
  isMicHeld = true;
  startDictation();
}
function releaseMic() {
  if (!isMicHeld) return;
  isMicHeld = false;
  dictation.stop();
}
document.addEventListener('pointerup', releaseMic);
document.addEventListener('pointercancel', releaseMic);
window.addEventListener('blur', () => { if (dictationSettings().mode === 'hold') { isMicHeld = false; dictation.stop(); } });
function micButton(row) {
  const isBlocked = isMicBlocked(micStatus);
  const isHold = dictationSettings().mode === 'hold';
  const isOn = micState === 'starting' || micState === 'recording';
  const label = isOn ? 'Arrêter la dictée' : 'Dicter';
  const title = isBlocked ? `Dictée indisponible : ${dictationReason(micStatus.reason) || '?'}` : micState === 'starting' ? 'La dictée démarre…' : micState === 'transcribing' ? 'Dernière passe…' : isOn ? 'Arrêter la dictée' : isHold ? `Maintenir pour dicter (${shortcuts().dictate})` : `Dicter (${shortcuts().dictate})`;
  return uiIconButton(micIcon(), {
    label, title, shape: 'round', class: `mic is-${isBlocked ? 'blocked' : micState}`, disabled: !row || micState === 'transcribing' || null, 'aria-pressed': String(isOn), 'aria-disabled': isBlocked ? 'true' : null,
    onpointerdown: isBlocked ? null : holdMic,
    // A blocked mic stays focusable so its reason can be read: a click states it.
    // A keyboard activation has no press to hold: it toggles in both modes.
    onclick: (e) => { if (isBlocked) return toast(title); if (dictationSettings().mode !== 'hold' || e.detail === 0) toggleDictation(); },
  });
}
// The shortcuts work anywhere in the page, the composer focused or not; hold-to-talk dictation
// records while its keys are held.
document.addEventListener('keydown', (e) => {
  if (e.repeat || e.target.closest?.('.hotkey-capture') || document.querySelector('dialog[open]')) return;
  const action = actionOfCombo(comboOf(e));
  if (!action || !selectedRow()) return;
  e.preventDefault();
  if (action === 'dictate') {
    if (dictationSettings().mode === 'hold') startDictation();
    else toggleDictation();
  } else RUN[action]();
}, true);
document.addEventListener('keyup', (e) => {
  const { hotkey, mode } = dictationSettings();
  if (mode !== 'hold' || !dictation.isActive) return;
  const main = hotkey.split('+').at(-1);
  if ((e.code === 'Space' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key) === main || ['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) dictation.stop();
}, true);

let shellHint = null;
function renderShellHint() {
  const isShell = textarea.value.trimStart().startsWith('!');
  textarea.classList.toggle('is-shell', isShell);
  const send = bar?.querySelector('.ui-icon.send');
  if (send) send.title = isShell ? 'Exécuter la commande (Entrée)' : 'Envoyer (Entrée)';
  if (isShell && !shellHint) {
    const row = selectedRow();
    shellHint = el('div', { class: 'shell-hint', role: 'status' }, `Commande shell : Claude Code va l'exécuter dans ${row?.cwd?.replace(/^\/home\/[^/]+/, '~') ?? 'le dossier de la session'}, sans passer par Claude. La sortie s'affichera dans la conversation.`);
    textarea.before(shellHint);
  } else if (!isShell && shellHint) {
    shellHint.remove();
    shellHint = null;
  }
}

export function renderComposer() {
  const root = document.getElementById('composer');
  root.style.display = S.subagent ? 'none' : '';
  const row = selectedRow();
  if (!textarea) {
    textarea = el('textarea', { id: 'prompt', placeholder: PLACEHOLDER, rows: '3' });
    textarea.addEventListener('keydown', (e) => {
      if (commandMenuKey(e)) return;
      const action = composerKeyAction(e, { suggestion, value: textarea.value });
      if (!action) return;
      e.preventDefault();
      if (action === 'accept') { textarea.value = suggestion; textarea.setSelectionRange(suggestion.length, suggestion.length); renderStrip(); }
      else if (action === 'send') sendPrompt();
      else if (action === 'newline') textarea.setRangeText('\n', textarea.selectionStart, textarea.selectionEnd, 'end');
      else interrupt();
    });
    textarea.addEventListener('paste', (e) => {
      const files = imageFilesOf(e.clipboardData);
      if (!files.length) return;
      e.preventDefault();
      pasteImages(files);
    });
    // Typing at the end, Chrome scrolls only to the caret and leaves the bottom padding hidden: go to the very end.
    const keepEndInView = () => { if (textarea.selectionEnd === textarea.value.length) textarea.scrollTop = textarea.scrollHeight; };
    textarea.addEventListener('input', () => { keepEndInView(); renderStrip(); renderShellHint(); renderCommandMenu(); saveComposerDraftSoon(); });
    textarea.addEventListener('blur', () => { setTimeout(closeCommandMenu, 150); saveComposerDraft(); });
    window.addEventListener('beforeunload', saveComposerDraft);
    bar = el('div', { class: 'bar' });
    strip = el('div', { class: 'composer-images' });
    picker = el('input', { type: 'file', multiple: true, hidden: true, onchange: () => { attachFiles([...picker.files]); picker.value = ''; } });
    root.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); root.classList.add('drop'); } });
    root.addEventListener('dragleave', () => root.classList.remove('drop'));
    root.addEventListener('drop', (e) => {
      root.classList.remove('drop');
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      attachFiles([...e.dataTransfer.files]);
    });
    // Moving a focused textarea in the DOM drops its focus: it is inserted once, only the bar re-renders.
    root.replaceChildren(strip, textarea, bar, picker);
    refreshMicStatus();
  }
  if (dictation.isActive && S.selected !== dictSessionId) queueMicrotask(() => dictation.stop());
  const keepAlive = el('label', { class: 'composer-note' }, el('input', { type: 'checkbox', checked: row?.keepAlive || null, disabled: !row || null, onchange: (e) => api.keepAlive(row.sessionId, e.target.checked) }), ' Garder au chaud');
  const warning = row?.keepAlive && row.keepAliveWarning ? el('span', { class: 'keepalive-warning' }, `Cache de 5 minutes : ${keepAliveWarningText(row.keepAliveCostPerHour ?? 0)}`) : row?.keepAlive ? el('span', { class: 'composer-note muted' }, `Ping toutes les 55 min, ${keepAliveWarningText(row.keepAliveCostPerHour ?? 0)}`) : '';
  bar.replaceChildren(
    keepAlive,
    cacheState(row),
    warning,
    el('span', { class: 'bar-actions' },
      uiIconButton('+', { label: 'Ajouter', shape: 'round', class: 'plus', 'data-pop-anchor': 'plus', title: `Capture, photo, fichiers, terminal (${shortcuts().plus})`, disabled: textarea.disabled || null, onclick: (e) => openPlusMenu(e.currentTarget) }),
      micButton(row),
      // Stop only while Claude works, as on the phone.
      isInterruptible(row) ? uiIconButton(el('span', { class: 'stop-square', 'aria-hidden': 'true' }), { label: 'Interrompre', shape: 'round', tone: 'inverse', class: 'stop', title: 'Interrompre (Échap)', onclick: interrupt }) : '',
      // While Claude works: typed into the session now instead of waiting in Claudar's queue.
      isInterruptible(row) ? uiIconButton(svgIcon(FORCE_PATH, { isStroke: true, size: 18 }), { label: 'Envoyer maintenant', shape: 'round', tone: 'accent', class: 'force', title: 'Envoyer maintenant, sans attendre la fin du tour', onclick: () => sendPrompt({ isForced: true }) }) : '',
      uiIconButton(svgIcon(SEND_PATH, { isStroke: true, size: 20 }), { label: 'Envoyer', shape: 'round', tone: 'primary', class: 'send', title: 'Envoyer (Entrée)', disabled: !row || null, onclick: () => sendPrompt() })),
  );
  textarea.disabled = !row;
  swapComposerSession();
  renderStrip();
  renderShellHint();
}

async function sendPrompt({ isForced = false } = {}) {
  // Sent mid-dictation, the next pass would write the whole text back into the emptied box.
  if (dictation.isActive) await dictation.stop();
  const row = selectedRow();
  const text = expandAttachments(textarea.value, attached);
  if (!row || !text.trim()) return;
  setSuggestion(null);
  const draft = { value: textarea.value, attached };
  sync.adopt();
  markSent(row.sessionId, draft);
  const item = { text, at: Date.now(), draft };
  attached = [];
  S.pending[row.sessionId] = [...(S.pending[row.sessionId] ?? []), item];
  textarea.value = '';
  saveComposerDraft();
  // Read back up the conversation, the developer stays where they are: the sent bubble only pulls them down
  // when they were already at the bottom.
  const box = document.getElementById('conversation');
  const wasAtBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  const keptTop = box.scrollTop;
  renderShellHint();
  renderStrip();
  renderPending();
  box.scrollTop = wasAtBottom ? box.scrollHeight : keptTop;
  textarea.focus({ preventScroll: true });
  // The server holds it while the session works (202) and sends it itself once the session rests.
  const res = await api.prompt(row.pane, text, { sessionId: row.sessionId, draft, isForced: isForced || null });
  if (res.ok && res.status !== 202) {
    // A panel never reaches the transcript: its bubble would wait forever for it.
    if (res.data?.isPanel) { S.pending[row.sessionId] = (S.pending[row.sessionId] ?? []).filter((p) => p !== item); renderPending(); }
    const listed = commands.sessionId === row.sessionId ? commands.list : [];
    const skillNames = listed.filter((c) => c.kind === 'skill').map((c) => c.name);
    if (isScreenCommand(text, skillNames)) openTerminal(row, { isAuto: true });
    return;
  }
  S.pending[row.sessionId] = (S.pending[row.sessionId] ?? []).filter((p) => p !== item);
  if (res.ok) {
    const held = res.data.held;
    // Joined to the held ones and sent at once: the outbox-sent event already shows it as sent.
    if (res.data.isHeld === false) { renderPending(); return; }
    S.outbox[row.sessionId] = [...(S.outbox[row.sessionId] ?? []).filter((x) => x.id !== held.id), held];
    renderPending();
    if (wasAtBottom && row.sessionId === S.selected) box.scrollTop = box.scrollHeight;
    if (res.data.reason === 'cold_cache') toast('Cache froid : la session écrit sa note et se compacte d’abord. Ton message part juste après.');
    return;
  }
  renderPending();
  unmarkSent(row.sessionId, draft);
  if (row.sessionId === S.selected) restoreDraft(draft);
  if (res.data?.code === 'agent_blocked') toast('La session attend une réponse : réponds à la carte au-dessus.');
  else toast(res.data?.message || 'Envoi refusé.');
}

function restoreDraft(draft) {
  const merged = mergeDraft({ value: textarea.value, attached }, draft);
  attached = merged.attached;
  saveComposerDraftSoon();
  textarea.value = merged.value;
  renderStrip();
  textarea.focus();
}

// The held bubble's buttons: both take the message back from the server; edit puts it in the composer.
document.addEventListener('claudar:held', async (e) => {
  const { sessionId, item, action } = e.detail;
  if (action === 'force') {
    const forced = await api.outboxForce(sessionId, item.id);
    if (forced.ok) { S.outbox[sessionId] = (S.outbox[sessionId] ?? []).filter((x) => x.id !== item.id); renderPending(); return; }
    return toast(forced.data?.code === 'agent_blocked' ? 'La session attend une réponse : réponds à la carte au-dessus, le message reste en file.' : forced.status === 404 ? 'Ce message vient de partir.' : forced.data?.message || 'Envoi refusé, le message reste en file.');
  }
  const res = await api.outboxTake(sessionId, item.id);
  if (!res.ok) return toast('Ce message vient de partir : il n’est plus modifiable.');
  S.outbox[sessionId] = (S.outbox[sessionId] ?? []).filter((x) => x.id !== item.id);
  renderPending();
  if (action === 'edit') {
    if (textarea.value.trim()) toast('Le message reprend sa place sous ce que tu étais en train d’écrire.');
    unmarkSent(sessionId, res.data.draft);
    restoreDraft(res.data.draft);
  }
});

async function interrupt() {
  const row = selectedRow();
  if (isInterruptible(row)) await api.interrupt(row.pane);
}
