import { api, toast } from './api.js';
import { currentLanguage } from './i18n.js';
import { recallUi, rememberUi } from './uistate.js';
import { shortcuts } from './shortcuts.js';

// Dictation in the composer: the server holds Claude Code's /voice open in a hidden session, and the
// text read from it grows in the prompt while the developer speaks.

export const DEFAULT_DICTATION = { mode: 'toggle', language: '' };
export const dictationSettings = () => ({ ...DEFAULT_DICTATION, ...(recallUi('dictation', {}) ?? {}), hotkey: shortcuts().dictate });
export const saveDictationSettings = (patch) => rememberUi('dictation', { ...(recallUi('dictation', {}) ?? {}), ...patch });
export const dictationLanguage = () => ({ language: dictationSettings().language, fallback: currentLanguage() === 'en' ? 'english' : 'french' });

const DICTATION_REASONS = {
  no_tmux: 'tmux n’est pas installé : relance install.sh.',
  no_recorder: 'Aucun enregistreur audio (parecord ou pw-record) : relance install.sh.',
  no_claude: 'Claude Code est introuvable.',
  folder_not_trusted: 'Claude Code doit d’abord faire confiance au dossier de la dictée : clique sur le micro.',
  not_logged_in: 'Claude Code n’est pas connecté : lance claude et connecte-toi.',
  voice_unsupported: 'Claude Code n’écoute pas : vérifie /voice dans une session, puis redémarre Claudar.',
  unknown_screen: 'Claude Code n’a pas affiché sa zone de saisie.',
  busy: 'Une dictée est déjà en cours dans un autre onglet.',
};
export const dictationReason = (reason) => DICTATION_REASONS[reason] ?? '';
// The button stays, disabled with its reason, except for an untrusted folder: there a click is what fixes it.
export const isMicBlocked = (status) => status?.status === 'unavailable' && status.reason !== 'folder_not_trusted';

const PEEK_MS = 500;
const START_RETRY_MS = 500;
const START_TRIES = 60;
const NO_ANSWER = 'La dictée ne répond pas.';

const repeatEvery = (fn, ms) => { const timer = setInterval(fn, ms); return () => clearInterval(timer); };

// One recording at a time. `write(text)` replaces what this dictation put in the prompt so far.
export function createDictation({ onState, write, backend = api, notify = toast, every = repeatEvery, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let run = null;

  function finish(current) {
    current.cancel?.();
    if (run !== current) return;
    run = null;
    onState('off');
  }

  async function pass(current) {
    if (current.isPeeking || current.isStopping) return;
    current.isPeeking = true;
    const res = await backend.dictationPeek().catch(() => null);
    current.isPeeking = false;
    if (run !== current || current.isStopping || !res?.ok) return;
    if (res.data.text) {
      current.text = res.data.text;
      write(current.text, { isFinal: false });
    }
    if (!res.data.isRecording) await stop();
  }

  async function refuse({ reason }) {
    if (reason !== 'folder_not_trusted') return notify(dictationReason(reason) || NO_ANSWER);
    const res = await backend.dictationTrust().catch(() => null);
    if (!res?.ok) return notify(NO_ANSWER);
    notify('Réponds à la question de confiance dans le terminal ouvert, puis reclique sur le micro.');
  }

  async function begin(current) {
    for (let tries = 0; tries < START_TRIES && current.isWanted; tries += 1) {
      const res = await backend.dictationStart(dictationLanguage()).catch(() => null);
      if (!res?.ok) { notify(NO_ANSWER); return finish(current); }
      if (res.data.isRecording) {
        if (!current.isWanted) {
          await backend.dictationStop().catch(() => null);
          notify('Dictée arrêtée avant d’écouter : attends que le micro soit actif.');
          return finish(current);
        }
        current.isRecording = true;
        current.cancel = every(() => pass(current), PEEK_MS);
        return onState('recording');
      }
      if (res.data.status !== 'starting') { await refuse(res.data); return finish(current); }
      await sleep(START_RETRY_MS);
    }
    if (current.isWanted) notify(NO_ANSWER);
    finish(current);
  }

  function start() {
    if (run) return run.begun;
    const current = { isWanted: true, isRecording: false, isPeeking: false, isStopping: false, text: '' };
    run = current;
    onState('starting');
    current.begun = begin(current);
    return current.begun;
  }

  function stop() {
    const current = run;
    if (!current) return Promise.resolve();
    if (current.stopped) return current.stopped;
    if (!current.isRecording) {
      current.isWanted = false;
      return current.begun;
    }
    current.stopped = settle(current);
    return current.stopped;
  }

  async function settle(current) {
    current.isStopping = true;
    current.cancel();
    onState('transcribing');
    while (current.isPeeking) await sleep(50);
    const res = await backend.dictationStop().catch(() => null);
    const text = (res?.ok && res.data.text) || current.text;
    if (text) write(text, { isFinal: true });
    else notify(res?.ok ? 'Rien entendu : vérifie le micro.' : NO_ANSWER);
    finish(current);
  }

  return { get isActive() { return Boolean(run); }, start, stop };
}
