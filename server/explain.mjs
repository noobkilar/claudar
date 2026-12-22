import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// What Claudar has to interpret for the developer (a tool call shown as its raw arguments, a command
// with no description) is put into one plain sentence by Haiku, through Claudar's own
// claude-runner (runner/, its own service): their own Claude Code, in its tool-less text mode. Calls are batched, every answer
// is kept on disk, and the same call is never asked twice.

export const RUNNER_ENV_FILE = join(homedir(), '.local', 'state', 'claudar', 'runner', 'runner.env');
const MAX_BATCH = 20;
const MAX_VALUE_CHARS = 300;
const MAX_CACHE = 5000;
const RETRY_AFTER_FAILURE_MS = 5 * 60_000;
const MAX_TEXT_CHARS = 140;

export const needsExplaining = (name, input) => /^mcp__/.test(String(name ?? '')) || (name === 'Bash' && !input?.description && Boolean(input?.command));

const clip = (v, depth = 0) => {
  if (typeof v === 'string') return v.length > MAX_VALUE_CHARS ? `${v.slice(0, MAX_VALUE_CHARS)}…` : v;
  if (Array.isArray(v)) return depth > 3 ? '[…]' : v.slice(0, 10).map((x) => clip(x, depth + 1));
  if (v && typeof v === 'object') return depth > 3 ? '{…}' : Object.fromEntries(Object.entries(v).slice(0, 20).map(([k, x]) => [k, clip(x, depth + 1)]));
  return v;
};
const callText = (name, input) => `${name} ${JSON.stringify(clip(input ?? {}))}`;
export const explainKey = (name, input, lang = 'fr') => createHash('sha1').update(`${lang}\n${callText(name, input)}`).digest('hex').slice(0, 20);

const LANGUAGE = { fr: 'en français', en: 'in English' };
export function explainPrompt(items, lang = 'fr') {
  const example = lang === 'en' ? '« Creates a story in the ABC project »' : '« Crée une story dans le projet ABC »';
  return [
    `Pour chaque appel d'outil ci-dessous, écris une phrase courte ${LANGUAGE[lang] ?? LANGUAGE.fr} (moins de 90 caractères) qui dit ce que l'appel fait, pour un humain : sans nom d'outil, sans commande ni code, sans identifiant technique inutile, au présent, sujet implicite (ex. ${example}).`,
    'Réponds seulement un tableau JSON de chaînes, une par appel, dans le même ordre.',
    ...items.map((it, i) => `${i + 1}. ${callText(it.name, it.input)}`),
  ].join('\n');
}

export function parseExplanations(text, count) {
  const match = String(text ?? '').match(/\[[\s\S]*\]/);
  if (!match) return null;
  try {
    const list = JSON.parse(match[0]);
    if (!Array.isArray(list) || list.length !== count) return null;
    return list.map((s) => (typeof s === 'string' && s.trim() ? s.trim().replace(/\s+/g, ' ').slice(0, MAX_TEXT_CHARS) : null));
  } catch {
    return null;
  }
}

// The runner's address and token, read from its own env file; null when it is not installed.
export function runnerFromEnv(file = RUNNER_ENV_FILE) {
  if (!existsSync(file)) return null;
  const env = Object.fromEntries(readFileSync(file, 'utf8').split('\n')
    .map((l) => l.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean).map(([, k, v]) => [k, v.replace(/^['"]|['"]$/g, '')]));
  if (!env.CLAUDE_RUNNER_TOKEN) return null;
  return { base: `http://${env.CLAUDE_RUNNER_HOST || '127.0.0.1'}:${env.CLAUDE_RUNNER_PORT || 3021}`, token: env.CLAUDE_RUNNER_TOKEN };
}

// One text job on the runner, waited for: its answer, or an error.
export async function runnerJob(runner, prompt, { fetchImpl = fetch, pollMs = 1000, model = 'haiku', purpose, timeoutMs = 120_000 } = {}) {
  const headers = { authorization: `Bearer ${runner.token}`, 'content-type': 'application/json' };
  const res = await fetchImpl(`${runner.base}/jobs`, { method: 'POST', headers, body: JSON.stringify({ caller: 'claudar', purpose, mode: 'text', model, prompt, timeoutMs }) });
  if (!res.ok) throw new Error(`runner ${res.status}`);
  const { id } = await res.json();
  for (let waited = 0; waited < timeoutMs + 60_000; waited += pollMs) {
    await new Promise((r) => setTimeout(r, pollMs));
    const job = await (await fetchImpl(`${runner.base}/jobs/${encodeURIComponent(id)}`, { headers })).json();
    if (job.status === 'done') return job.result?.text ?? '';
    if (job.status !== 'queued' && job.status !== 'running') throw new Error(job.error ?? `job ${job.status}`);
  }
  throw new Error('runner timeout');
}

export function createExplainer({ runner, file, fetchImpl = fetch, batchMs = 600, pollMs = 1000, now = Date.now, model = 'haiku' }) {
  const events = new EventEmitter();
  const cache = new Map();
  try { for (const [k, v] of Object.entries(JSON.parse(readFileSync(file, 'utf8')))) cache.set(k, v); } catch {}
  const queued = new Map();
  const inFlight = new Set();
  let timer = null;
  let failedAt = 0;

  const save = () => {
    while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
    try { writeFileSync(`${file}.tmp`, JSON.stringify(Object.fromEntries(cache))); renameSync(`${file}.tmp`, file); } catch {}
  };
  const isAvailable = () => Boolean(runner) && now() - failedAt > RETRY_AFTER_FAILURE_MS;

  const runJob = (prompt) => runnerJob(runner, prompt, { fetchImpl, pollMs, model, purpose: 'explain:tools' });

  async function flush() {
    timer = null;
    for (const [lang, items] of Map.groupBy([...queued.values()], (it) => it.lang)) {
      for (let i = 0; i < items.length; i += MAX_BATCH) {
        const batch = items.slice(i, i + MAX_BATCH);
        for (const it of batch) { queued.delete(it.key); inFlight.add(it.key); }
        try {
          const texts = parseExplanations(await runJob(explainPrompt(batch, lang)), batch.length);
          if (!texts) throw new Error('unreadable answer');
          const done = {};
          batch.forEach((it, j) => { if (texts[j]) { cache.set(it.key, texts[j]); done[it.key] = texts[j]; } });
          save();
          events.emit('explained', done);
        } catch {
          failedAt = now();
          events.emit('unavailable', batch.map((it) => it.key));
        } finally {
          for (const it of batch) inFlight.delete(it.key);
        }
      }
    }
  }

  return {
    events,
    isAvailable,
    // The known sentences now; the others are asked for and arrive on the 'explained' event.
    request(items, lang = 'fr') {
      const keys = [];
      const texts = {};
      for (const { name, input } of items) {
        const key = explainKey(name, input, lang);
        keys.push(key);
        if (cache.has(key)) texts[key] = cache.get(key);
        else if (isAvailable() && !inFlight.has(key)) queued.set(key, { key, name, input, lang });
      }
      if (queued.size && !timer) timer = setTimeout(() => { flush().catch(() => {}); }, batchMs);
      return { keys, texts, isAvailable: isAvailable() };
    },
  };
}
