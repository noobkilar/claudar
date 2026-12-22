import { api } from './api.js';
import { currentLanguage } from './i18n.js';

// One plain sentence per tool call the page cannot word itself (an MCP call, a command with no
// description), written by Haiku through the runner. A known sentence comes back at once; the
// others arrive by the 'explained' event. apply(null) means no sentence will come: show the call.
export const needsExplaining = (name, input) => /^mcp__/.test(String(name ?? '')) || (name === 'Bash' && !input?.description && Boolean(input?.command));

const explainKeyByCall = new Map();
const explainTextByKey = new Map();
const explainWaiting = new Map();
let explainBatch = [];

const explainCallIdOf = (name, input) => `${currentLanguage()}\n${name}\n${JSON.stringify(input ?? {})}`;

export function explainCall(name, input, apply) {
  const key = explainKeyByCall.get(explainCallIdOf(name, input));
  if (key && explainTextByKey.has(key)) return explainTextByKey.get(key);
  explainBatch.push({ name, input, apply });
  if (explainBatch.length === 1) queueMicrotask(sendExplainBatch);
  return undefined;
}

async function sendExplainBatch() {
  const items = explainBatch;
  explainBatch = [];
  const res = await api.explain({ items: items.map(({ name, input }) => ({ name, input })), lang: currentLanguage() }).catch(() => null);
  const data = res?.ok ? res.data : null;
  items.forEach((it, i) => {
    const key = data?.keys?.[i];
    if (!key) return it.apply(null);
    explainKeyByCall.set(explainCallIdOf(it.name, it.input), key);
    if (data.texts?.[key]) { explainTextByKey.set(key, data.texts[key]); return it.apply(data.texts[key]); }
    if (!data.isAvailable) return it.apply(null);
    if (!explainWaiting.has(key)) explainWaiting.set(key, []);
    explainWaiting.get(key).push(it.apply);
  });
}

export function onExplained({ texts = {}, failed = [] }) {
  for (const [key, text] of Object.entries(texts)) {
    explainTextByKey.set(key, text);
    for (const apply of explainWaiting.get(key) ?? []) apply(text);
    explainWaiting.delete(key);
  }
  for (const key of failed) {
    for (const apply of explainWaiting.get(key) ?? []) apply(null);
    explainWaiting.delete(key);
  }
}
