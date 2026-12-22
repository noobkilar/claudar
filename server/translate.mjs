import { createHash } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { runnerJob } from './explain.mjs';

// What a session writes in another language than the interface's (a subagent's brief, its
// answers) is translated by Haiku through the runner, once per text, and kept on disk.

const MAX_CACHE = 2000;
const MAX_TEXT_CHARS = 20_000;
const RETRY_AFTER_FAILURE_MS = 5 * 60_000;
const LANGUAGE = { fr: 'en français québécois neutre', en: 'into English' };
const MAX_BATCH = 40;

const batchPrompt = (texts, lang) => [
  `Traduis chaque chaîne du tableau JSON ci-dessous ${LANGUAGE[lang] ?? LANGUAGE.fr}.`,
  'Ne traduis ni le code, ni les commandes, ni les chemins, ni les noms de fichiers ou d’outils. Une chaîne déjà dans la bonne langue reste telle quelle.',
  'Réponds seulement le tableau JSON des traductions, même longueur, même ordre.',
  JSON.stringify(texts),
].join('\n');

const listIn = (answer, count) => {
  try {
    const list = JSON.parse(/\[[\s\S]*\]/.exec(answer)?.[0]);
    return Array.isArray(list) && list.length === count && list.every((t) => typeof t === 'string') ? list : null;
  } catch {
    return null;
  }
};

export const translateKey = (text, lang) => createHash('sha1').update(`${lang}\n${text}`).digest('hex').slice(0, 24);

export const translatePrompt = (text, lang) => [
  `Traduis le texte ci-dessous ${LANGUAGE[lang] ?? LANGUAGE.fr}.`,
  'Garde le Markdown tel quel, et ne traduis ni le code, ni les commandes, ni les chemins, ni les noms de fichiers, de colonnes, de classes ou d’outils, ni le contenu entre accents graves.',
  'Réponds seulement la traduction, sans phrase autour.',
  '---',
  text,
].join('\n');

export function createTranslator({ runner, file, fetchImpl = fetch, pollMs = 1000, now = Date.now, model = 'haiku' }) {
  const cache = new Map();
  try { for (const [k, v] of Object.entries(JSON.parse(readFileSync(file, 'utf8')))) cache.set(k, v); } catch {}
  const pending = new Map();
  let failedAt = 0;
  let chain = Promise.resolve();
  const save = () => {
    while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
    try { writeFileSync(`${file}.tmp`, JSON.stringify(Object.fromEntries(cache))); renameSync(`${file}.tmp`, file); } catch {}
  };
  const isAvailable = () => Boolean(runner) && now() - failedAt > RETRY_AFTER_FAILURE_MS;

  // One job for every text not known yet.
  const translateBatch = async (sources, lang) => {
    const missing = [...new Set(sources)].filter((s) => s.trim() && !cache.has(translateKey(s, lang)));
    if (missing.length && isAvailable()) {
      const job = chain.then(async () => {
        try {
          const list = listIn(await runnerJob(runner, batchPrompt(missing, lang), { fetchImpl, pollMs, model, purpose: 'translate' }), missing.length);
          list?.forEach((out, i) => cache.set(translateKey(missing[i], lang), out.trim()));
          if (list) save();
        } catch {
          failedAt = now();
        }
      });
      chain = job.catch(() => {});
      await job;
    }
    return sources.map((s) => cache.get(translateKey(s, lang)) ?? null);
  };

  return {
    isAvailable,
    translateAll: (texts, lang = 'fr') => translateBatch(texts.slice(0, MAX_BATCH).map((t) => String(t ?? '').slice(0, MAX_TEXT_CHARS)), lang),
    // The translation, or null when the runner is missing or failed: the caller keeps the original.
    translate(text, lang = 'fr') {
      const source = String(text ?? '').slice(0, MAX_TEXT_CHARS);
      const key = translateKey(source, lang);
      if (cache.has(key)) return Promise.resolve(cache.get(key));
      if (pending.has(key)) return pending.get(key);
      if (!source.trim() || !isAvailable()) return Promise.resolve(null);
      // One job at a time: a thread opened with ten answers must not start ten Claude processes.
      const job = chain.then(async () => {
        try {
          const out = (await runnerJob(runner, translatePrompt(source, lang), { fetchImpl, pollMs, model, purpose: 'translate' })).trim();
          if (!out) return null;
          cache.set(key, out);
          save();
          return out;
        } catch {
          failedAt = now();
          return null;
        } finally {
          pending.delete(key);
        }
      });
      chain = job.catch(() => {});
      pending.set(key, job);
      return job;
    },
  };
}
