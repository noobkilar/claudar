import { mergePolicyOf } from './flowledger.mjs';

const urlOf = (text) => {
  const [token] = String(text ?? '').split(/\s+/);
  try {
    const { protocol, host } = new URL(token);
    return /^https?:$/.test(protocol) ? { url: token, host } : null;
  } catch {
    return null;
  }
};

// The pull request is named by the first token of a verdict of a gate the merge needs.
export function mergeGateOf(work, states) {
  const needs = Object.values(work.flow.gates).filter((gate) => gate.by === 'merge').flatMap((gate) => gate.needs ?? []);
  const found = needs.filter((id) => states[id] === 'passed').map((id) => urlOf(work.proofs[id]?.text)).find(Boolean);
  return { policy: mergePolicyOf(work), url: found?.url ?? null, host: found?.host ?? null };
}
