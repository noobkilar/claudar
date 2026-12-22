import { test } from 'node:test';
import assert from 'node:assert/strict';

// The page's modules listen on the DOM as they load.
globalThis.document = { addEventListener: () => {} };
globalThis.addEventListener = () => {};
globalThis.window = globalThis;
const { loadOrchestrator } = await import('../web/orchestrator.js');
const { S, api } = await import('../web/api.js');

test('the orchestrator read survives a server that is restarting', async () => {
  let attempts = 0;
  api.orchestrator = async () => {
    attempts += 1;
    if (attempts === 1) throw new TypeError('Failed to fetch');
    return { ok: true, data: { orchestrators: [] } };
  };
  await loadOrchestrator();
  assert.deepEqual(S.orchestrator, { orchestrators: [] });
});
