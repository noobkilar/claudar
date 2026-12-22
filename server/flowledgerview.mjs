import { gateStates } from './flowledger.mjs';
import { parseInstanceKey } from './flowlots.mjs';

const PER_REPO = 5;
const IN_ALL = 30;
const REQUEST_CHARS = 200;

// Newest first, at most 5 per repo and 30 in all.
export function selectedOf(works, repo) {
  const perRepo = new Map();
  const picked = [];
  for (const work of [...works].reverse()) {
    if (picked.length >= IN_ALL) break;
    if (repo && work.repo !== repo) continue;
    const count = perRepo.get(work.repo) ?? 0;
    if (count >= PER_REPO) continue;
    perRepo.set(work.repo, count + 1);
    picked.push(work);
  }
  return picked;
}

const gatesOf = (work, head) => Object.entries(gateStates(work, head)).map(([key, state]) => {
  const { gate, lot } = parseInstanceKey(key);
  return { id: gate, lot, state, failures: work.failures[key] ?? 0 };
});

// `heads` maps a work id to what the engine read for it, absent or null when its folder is gone.
export const ledgerOf = (works, repo, heads) => ({
  works: selectedOf(works, repo).map((work) => ({
    id: work.id,
    repo: work.repo,
    request: work.request.slice(0, REQUEST_CHARS),
    isDone: Boolean(work.isDone),
    isStopped: Boolean(work.isStopped),
    startedAt: work.startedAt ?? null,
    gates: gatesOf(work, heads[work.id] ?? null),
    log: work.log ?? [],
    questions: work.questions ?? [],
  })),
});
