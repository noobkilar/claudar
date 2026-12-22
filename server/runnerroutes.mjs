import { readRunnerEntries } from './runnerusage.mjs';

// What the runner consumed, for the Runner section of Réglages.
export function runnerRoutes({ runner, fetchImpl }) {
  return {
    'GET /runner/entries': async ({ url }) => {
      try {
        const period = { since: url.searchParams.get('since'), until: url.searchParams.get('until') };
        return { json: await readRunnerEntries(runner, period, { fetchImpl }) };
      } catch (err) {
        return { status: err.status ?? 502, json: { code: err.code ?? 'runner_error' } };
      }
    },
  };
}
