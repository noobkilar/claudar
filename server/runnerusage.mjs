const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIMEOUT_MS = 10_000;

const fail = (status, code) => Object.assign(new Error(code), { status, code });

// The runner's ledger rows for a period, read with the runner's own token. Only days are forwarded.
export async function readRunnerEntries(runner, { since, until } = {}, { fetchImpl = fetch } = {}) {
  if (!runner?.token) throw fail(503, 'runner_missing');
  const query = new URLSearchParams();
  if (DAY.test(since ?? '')) query.set('since', since);
  if (DAY.test(until ?? '')) query.set('until', until);
  let res;
  try {
    res = await fetchImpl(`${runner.base}/usage/entries?${query}`, { headers: { authorization: `Bearer ${runner.token}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw fail(502, 'runner_unreachable');
  }
  if (res.status === 401) throw fail(502, 'runner_refused');
  if (res.status === 404) throw fail(502, 'runner_old');
  if (!res.ok) throw fail(502, 'runner_error');
  return res.json();
}
