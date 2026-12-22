import { instanceKey, parseInstanceKey, readyLots } from './flowlots.mjs';

export const MAX_FAILURES = 2;

export const FIX_LOT = 'fix';
const NEVER_STALE = ['plan', 'developer', 'merge'];

const isBlocking = (gate) => gate.isBlocking !== false;
const isFixStep = (gate) => gate.by === 'session' && gate.mission === 'build';
export const isFailure = (proof) => (proof?.kind === 'command' && proof.exitCode !== 0) || (proof?.kind === 'verdict' && proof.verdict === 'fail');
const isNewer = (proof, other) => proof.seq > other.seq;

export function isCleanPass(proof) {
  if (NEVER_STALE.includes(proof.kind)) return true;
  if (proof.kind === 'command') return proof.exitCode === 0 && proof.isClean;
  if (proof.kind === 'integrate') return proof.isClean;
  return proof.kind === 'verdict' && proof.verdict === 'pass' && proof.isClean;
}

// A merge stays valid while the lot heads it merged are the ones now: its own commits move the work head.
function isMergeCurrent(proof, heads) {
  if (!heads || typeof heads === 'string') return proof.head === heads;
  const lotIds = Object.keys(heads).filter((id) => id !== 'work');
  return lotIds.length === Object.keys(proof.lotHeads ?? {}).length && lotIds.every((id) => heads[id] === proof.lotHeads[id]);
}

const isPass = (proof, head) => isCleanPass(proof) && (NEVER_STALE.includes(proof.kind) || proof.head === head);

export const mergePolicyOf = (work) => work.flow.merge ?? 'ask';

export function upstreamOf(gates, id) {
  const found = new Set([id]);
  for (const next of found) {
    for (const up of [...(gates[next].needs ?? []), gates[next].in]) if (up) found.add(up);
  }
  found.delete(id);
  return [...found];
}

const isLotLane = (gates, id) => gates[id].per === 'lot' || gates[gates[id].in]?.per === 'lot';
const hasLots = (work) => (work.lots ?? []).length > 0;

// A work-level failure downstream of a fix step is what opens the virtual lot.
function isFixOpen(work) {
  const { flow: { gates }, proofs, failures, sessions } = work;
  const isFixKey = (key) => parseInstanceKey(key).lot === FIX_LOT;
  if ([proofs, failures, sessions].some((held) => Object.keys(held ?? {}).some(isFixKey))) return true;
  return Object.entries(proofs).some(([id, proof]) => gates[id] && isBlocking(gates[id]) && isFailure(proof)
    && upstreamOf(gates, id).some((up) => isFixStep(gates[up])));
}

// One entry per gate, or per gate and lot once the plan split the work; a lot 1 work has no lots and keys by gate.
function instancesOf(work) {
  const { gates } = work.flow;
  const lots = work.lots ?? [];
  const lotIds = lots.map((lot) => lot.id);
  const withFix = hasLots(work) && isFixOpen(work) ? [...lotIds, FIX_LOT] : lotIds;
  const insts = new Map();
  for (const gate of Object.keys(gates)) {
    const perLot = hasLots(work) && isLotLane(gates, gate);
    for (const lot of perLot ? withFix : [null]) insts.set(lot ? instanceKey(gate, lot) : gate, { id: lot ? instanceKey(gate, lot) : gate, gate, lot, def: gates[gate] });
  }
  for (const inst of insts.values()) {
    const { def, lot } = inst;
    const expand = (need) => {
      if (!hasLots(work) || !isLotLane(gates, need)) return [need];
      if (lot) return [instanceKey(need, lot)];
      return (def.by === 'integrate' ? lotIds : withFix).map((id) => instanceKey(need, id));
    };
    inst.own = (def.needs ?? []).flatMap(expand);
    if (lot && lot !== FIX_LOT && def.per === 'lot') inst.own.push(...lots.find((entry) => entry.id === lot).needs.map((need) => instanceKey(inst.gate, need)));
    inst.host = def.in && (lot && isLotLane(gates, def.in) ? instanceKey(def.in, lot) : def.in);
    inst.session = def.by === 'session' ? inst.id : inst.host;
  }
  return insts;
}

const upstreamInstances = (insts, id) => {
  const found = new Set([id]);
  for (const next of found) {
    for (const up of [...insts.get(next).own, insts.get(next).host]) if (up && insts.has(up)) found.add(up);
  }
  found.delete(id);
  return [...found];
};

const headOf = (heads, lot) => {
  if (!heads || typeof heads === 'string') return heads;
  return lot && lot !== FIX_LOT ? heads[lot] : heads.work;
};

function ledgerOf(work, heads, insts) {
  const { proofs, failures: counts } = work;
  const defOf = (id) => insts.get(id).def;
  const failures = Object.entries(proofs).filter(([id, proof]) => insts.has(id) && isBlocking(defOf(id)) && isFailure(proof));
  // A lot's failure reopens its own build, a work-level one reopens the fix lot.
  const isAnswerBy = (id, other) => {
    const { lot } = insts.get(id);
    const { lot: otherLot } = insts.get(other);
    return lot === otherLot || (lot === FIX_LOT && otherLot === null);
  };
  const isReopened = (id) => isFixStep(defOf(id)) && failures.some(([other, failure]) => other !== id && isAnswerBy(id, other) && isNewer(failure, proofs[id]));
  const headFor = (id) => headOf(heads, insts.get(id).lot);
  const isPassedAt = (id) => (proofs[id].kind === 'integrate' ? isCleanPass(proofs[id]) && isMergeCurrent(proofs[id], heads) : isPass(proofs[id], headFor(id)));
  const isPassed = (id) => Boolean(proofs[id]) && isPassedAt(id) && !isReopened(id);
  const isSkipped = (id) => proofs[id]?.kind === 'skip';

  // Without a fix step upstream, nothing else would ever change the outcome.
  const isDueAgain = (id) => {
    const upstream = upstreamInstances(insts, id);
    return !upstream.some((up) => isFixStep(defOf(up)) && !isSkipped(up))
      || upstream.some((up) => isPassed(up) && isNewer(proofs[up], proofs[id]));
  };
  // A non-blocking gate is not redone at the same head: nothing would bound the retries.
  const isFailed = (id) => isFailure(proofs[id]) && proofs[id].head === headFor(id) && !(isBlocking(defOf(id)) && isDueAgain(id));
  const isExhausted = (id) => counts[id] >= MAX_FAILURES;
  const isSettled = (id) => isSkipped(id) || isPassed(id) || (!isBlocking(defOf(id)) && (isExhausted(id) || isFailed(id)));

  return { isPassed, isSkipped, isExhausted, isFailed, isSettled };
}

// Failed twice and not skipped: the whole work waits for the developer.
export function heldGates(work) {
  const { proofs, failures } = work;
  return [...instancesOf(work).values()]
    .filter(({ id, def }) => def.by !== 'merge' && isBlocking(def) && failures[id] >= MAX_FAILURES && proofs[id]?.kind !== 'skip')
    .map(({ id }) => id);
}

export function gateStates(work, heads, { running = [] } = {}) {
  const insts = instancesOf(work);
  const { isPassed, isSkipped, isExhausted, isFailed, isSettled } = ledgerOf(work, heads, insts);
  const isLotSessionOpen = running.length > 0 || Object.keys(work.sessions).some((key) => {
    const { lot } = parseInstanceKey(key);
    return lot && lot !== FIX_LOT;
  });
  const stateOf = (id) => {
    const { def, lot, host, own } = insts.get(id);
    if (isSkipped(id)) return 'skipped';
    if (isPassed(id)) return 'passed';
    if (isExhausted(id)) return isBlocking(def) ? 'held' : 'failed';
    if (work.sessions[insts.get(id).session]) return 'running';
    if (isFailed(id)) return 'failed';
    // The fix lot runs in the work folder: no lot may be writing elsewhere meanwhile.
    if (lot === FIX_LOT && isLotSessionOpen) return 'waiting';
    // A hosted gate cannot run before its session can open.
    const needs = [...own, ...(host ? insts.get(host)?.own ?? [] : [])];
    if (!needs.every(isSettled)) return 'waiting';
    if (def.by !== 'merge') return 'ready';
    if (!upstreamInstances(insts, id).every((up) => !isBlocking(insts.get(up).def) || isSettled(up))) return 'waiting';
    return mergePolicyOf(work) === 'auto' ? 'ready' : 'held';
  };
  return Object.fromEntries([...insts.keys()].map((id) => [id, stateOf(id)]));
}

export function owedBy(work, sessionGate, lot = null) {
  const { gates } = work.flow;
  const owed = [sessionGate, ...Object.keys(gates).filter((id) => gates[id].in === sessionGate)];
  if (!lot || !hasLots(work)) return owed;
  return owed.map((id) => (isLotLane(gates, id) ? instanceKey(id, lot) : id));
}

export function nextSessions(work, heads, { maxParallel, running = [] } = {}) {
  if (work.isStopped) return [];
  const { gates } = work.flow;
  const sessionGates = Object.keys(gates).filter((id) => gates[id].by === 'session');
  if (!hasLots(work)) {
    if (Object.keys(work.sessions).length) return [];
    const states = gateStates(work, heads);
    // A gate that failed twice stops the whole work, not only its own branch.
    if (Object.keys(states).some((id) => states[id] === 'held' && gates[id].by !== 'merge')) return [];
    const next = sessionGates.find((id) => owedBy(work, id).some((owed) => states[owed] === 'ready'));
    return next ? [next] : [];
  }
  const states = gateStates(work, heads, { running });
  if (Object.keys(states).some((id) => states[id] === 'held' && gates[parseInstanceKey(id).gate].by !== 'merge')) return [];
  const isReadyFor = (gate, lot) => !work.sessions[instanceKey(gate, lot)] && owedBy(work, gate, lot).some((owed) => states[owed] === 'ready');
  const openLots = [...new Set([...Object.keys(work.sessions).map((key) => parseInstanceKey(key).lot), ...running])].filter(Boolean);
  const lotGates = sessionGates.filter((gate) => isLotLane(gates, gate));
  const candidates = work.lots.filter((lot) => !openLots.includes(lot.id) && lotGates.some((gate) => isReadyFor(gate, lot.id)));
  const picked = readyLots({
    lots: [...candidates, ...work.lots.filter((lot) => openLots.includes(lot.id))].map((lot) => ({ ...lot, needs: [] })),
    passed: new Set(),
    running: openLots,
    maxParallel: maxParallel ?? work.flow.maxParallel ?? 1,
  });
  if (picked.length) return picked.map((lot) => ({ gate: lotGates.find((gate) => isReadyFor(gate, lot)), lot }));
  if (Object.keys(work.sessions).length || running.length) return [];
  const fix = lotGates.find((gate) => isReadyFor(gate, FIX_LOT));
  if (fix) return [{ gate: fix, lot: FIX_LOT }];
  const next = sessionGates.find((gate) => !isLotLane(gates, gate) && states[gate] === 'ready');
  return next ? [{ gate: next, lot: null }] : [];
}

export function addProof(work, gate, proof) {
  const seq = (work.seq ?? 0) + 1;
  const failures = { ...work.failures };
  if (isFailure(proof)) failures[gate] = (failures[gate] ?? 0) + 1;
  else if (isCleanPass(proof)) delete failures[gate];
  return { ...work, seq, failures, proofs: { ...work.proofs, [gate]: { ...proof, seq } } };
}
