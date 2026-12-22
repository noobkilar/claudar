import { execFile } from 'node:child_process';
import { accessSync, constants, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { isPromptEmpty } from './suggestion.mjs';
import { isListening, promptTextOf, screenStateOf } from './voicescreen.mjs';

// Claude Code has no dictation API: a hidden interactive `claude` in a private tmux server, Space held
// by repeating it, the text read from its prompt box. Enter is never sent.
const SPACE_MS = 30;
const SCREEN_MS = 500;
const HEARD_WITHIN_MS = 3000;
// /voice drops what is said before this; announcing the recording earlier loses the first words.
const WARMUP_MS = 2000;
const UNREAD_STOP_MS = 15_000;
const MAX_RECORDING_MS = 10 * 60_000;
const SETTLED_MS = 1000;
const SETTLE_MAX_MS = 5000;
const START_MAX_MS = 30_000;
const RETRY_AFTER_MS = 10_000;
const UNSUPPORTED_MS = 60_000;
const IDLE_KILL_MS = 15 * 60_000;
const PASSED_ENV = ['HOME', 'PATH', 'XDG_RUNTIME_DIR', 'CLAUDE_CONFIG_DIR', 'PULSE_SERVER', 'PULSE_SOURCE', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy', 'NODE_EXTRA_CA_CERTS'];
const ANSI = /\u001b\[[0-9;]*m/g;
// Claude Code records through the system: macOS has it built in, elsewhere one of these must be on the PATH.
const RECORDERS = ['parecord', 'pw-record', 'arecord', 'rec'];
const WSLG_PULSE = '/mnt/wslg/PulseServer';

const onPath = (cmd) => (process.env.PATH ?? '').split(delimiter).some((dir) => {
  try { accessSync(join(dir, cmd), constants.X_OK); return true; } catch { return false; }
});

function claudeLanguage() {
  try {
    return JSON.parse(readFileSync(join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'settings.json'), 'utf8')).language ?? '';
  } catch {
    return '';
  }
}

function sessionEnv() {
  const env = { TERM: 'xterm-256color', LANG: 'C.UTF-8' };
  for (const name of PASSED_ENV) if (process.env[name]) env[name] = process.env[name];
  if (!env.PULSE_SERVER && existsSync(WSLG_PULSE)) env.PULSE_SERVER = `unix:${WSLG_PULSE}`;
  return env;
}

const repeat = (fn, ms) => { const timer = setInterval(fn, ms); timer.unref?.(); return () => clearInterval(timer); };

export function createVoiceSession({
  dir, socket, exec = promisify(execFile), has = onPath, platform = process.platform, settingsLanguage = claudeLanguage, now = Date.now,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)), every = repeat,
}) {
  let isAlive = false;
  let language = '';
  let spawnedAt = 0;
  let usedAt = 0;
  let failure = null;
  let unsupportedUntil = 0;
  let spawning = null;
  let stopping = null;
  let starting = null;
  let recording = null;

  const tmux = async (...args) => (await exec('tmux', ['-S', socket, '-f', '/dev/null', ...args], { env: sessionEnv(), cwd: dir, timeout: 10_000 })).stdout;
  const screen = () => tmux('capture-pane', '-e', '-p', '-t', 'v');
  // The dimmed placeholder of an empty box reads as text once its colours are gone.
  const textOf = (ansi) => (isPromptEmpty(ansi) ? '' : promptTextOf(ansi.replace(ANSI, '')));

  async function kill() {
    isAlive = false;
    await tmux('kill-server').catch(() => {});
  }

  async function spawn(wanted) {
    mkdirSync(dirname(socket), { recursive: true, mode: 0o700 });
    mkdirSync(dir, { recursive: true });
    await kill();
    const settings = { language: wanted, voice: { enabled: true, mode: 'hold', autoSubmit: false }, voiceEnabled: true };
    await tmux('new-session', '-d', '-s', 'v', '-x', '500', '-y', '200', 'claude',
      '--setting-sources', 'project', '--strict-mcp-config', '--model', 'haiku', '--settings', JSON.stringify(settings));
    isAlive = true;
    failure = null;
    language = wanted;
    spawnedAt = now();
  }

  const unavailable = (reason) => ({ status: 'unavailable', reason });

  async function status(wantedLanguage, fallback = '') {
    if (!has('tmux')) return unavailable('no_tmux');
    if (!has('claude')) return unavailable('no_claude');
    if (platform !== 'darwin' && !RECORDERS.some(has)) return unavailable('no_recorder');
    if (now() < unsupportedUntil) return unavailable('voice_unsupported');
    usedAt = now();
    if (recording) return { status: 'ready', reason: null };
    const wanted = wantedLanguage || settingsLanguage() || fallback || 'english';
    try {
      while (spawning) await spawning.catch(() => {});
      if (!recording && (!isAlive || language !== wanted)) {
        spawning = spawn(wanted).finally(() => { spawning = null; });
        await spawning;
      }
      const state = screenStateOf((await screen()).replace(ANSI, ''));
      if (state === 'ready') {
        failure = null;
        return { status: 'ready', reason: null };
      }
      const age = now() - spawnedAt;
      const reason = { untrusted: 'folder_not_trusted', login: 'not_logged_in' }[state] ?? (age > START_MAX_MS ? 'unknown_screen' : null);
      // The developer may have answered the dialog since: a new CLI shows whether they did.
      if (reason === 'folder_not_trusted' && age > RETRY_AFTER_MS) {
        await kill();
        failure = null;
        return { status: 'starting', reason: null };
      }
      if (reason) {
        failure = reason;
        if (age > RETRY_AFTER_MS) await kill();
        return unavailable(reason);
      }
    } catch {
      isAlive = false;
      failure = 'unknown_screen';
    }
    return failure ? unavailable(failure) : { status: 'starting', reason: null };
  }

  async function clearBox() {
    for (let i = 0; i < 2; i += 1) {
      if (!textOf(await screen())) return;
      await tmux('send-keys', '-t', 'v', 'Escape', 'Escape');
      await sleep(300);
    }
    if (textOf(await screen())) await kill();
  }

  async function settledText() {
    let text = textOf(await screen());
    let since = now();
    const until = now() + SETTLE_MAX_MS;
    while (now() - since < SETTLED_MS && now() < until) {
      await sleep(100);
      const next = textOf(await screen());
      if (next !== text) [text, since] = [next, now()];
    }
    return text;
  }

  function stop() {
    // A button released before the recording began must still end it.
    if (starting) return starting.then(stop, stop);
    if (stopping) return stopping;
    if (!recording) return Promise.resolve({ text: '' });
    recording.cancel();
    recording = null;
    stopping = (async () => {
      try {
        const text = await settledText();
        await clearBox();
        return { text };
      } catch {
        await kill();
        return { text: '' };
      }
    })().finally(() => { stopping = null; usedAt = now(); });
    return stopping;
  }

  async function tick(current) {
    if (recording !== current || current.isBusy) return;
    current.isBusy = true;
    try {
      if (now() - current.readAt > UNREAD_STOP_MS || now() - current.startedAt > MAX_RECORDING_MS) return void await stop();
      await tmux('send-keys', '-t', 'v', 'Space');
      if (now() - current.lookedAt < SCREEN_MS) return;
      current.lookedAt = now();
      const ansi = await screen();
      const plain = ansi.replace(ANSI, '');
      if (screenStateOf(plain) !== 'ready') return void await stop();
      current.isHeard ||= isListening(plain) || textOf(ansi) !== '';
      if (current.isHeard || now() - current.startedAt < HEARD_WITHIN_MS) return;
      unsupportedUntil = now() + UNSUPPORTED_MS;
      await stop();
    } catch {
      await stop();
    } finally {
      current.isBusy = false;
    }
  }

  function start(wantedLanguage, fallback) {
    // One recording at a time: a second tab would read and write the first one's words.
    if (starting || recording) return Promise.resolve({ isRecording: false, ...unavailable('busy') });
    starting = begin(wantedLanguage, fallback).finally(() => { starting = null; });
    return starting;
  }

  async function begin(wantedLanguage, fallback) {
    await stopping;
    const state = await status(wantedLanguage, fallback);
    if (state.status !== 'ready') return { isRecording: false, ...state };
    await clearBox();
    if (!isAlive) return { isRecording: false, status: 'starting', reason: null };
    const current = { startedAt: now(), readAt: now(), lookedAt: now(), isHeard: false, isBusy: false };
    recording = current;
    current.cancel = every(() => tick(current), SPACE_MS);
    await sleep(WARMUP_MS);
    return { isRecording: recording === current, ...state };
  }

  async function peek() {
    if (!recording) return { text: '', isRecording: false };
    recording.readAt = now();
    try {
      const text = textOf(await screen());
      return { text, isRecording: Boolean(recording) };
    } catch {
      await stop();
      return { text: '', isRecording: false };
    }
  }

  async function sweep() {
    if (isAlive && !recording && !stopping && now() - usedAt > IDLE_KILL_MS) await kill();
  }
  const stopSweeping = repeat(() => sweep().catch(() => {}), 60_000);

  async function close() {
    stopSweeping();
    recording?.cancel();
    recording = null;
    await kill();
  }

  return { status, start, peek, stop, sweep, close };
}
