import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { BadRequest } from './http.mjs';
import { addWorktree as gitAddWorktree, isEveryFileTracked, isMerged as gitIsMerged, mergeBranch as gitMergeBranch, readBranch as gitReadBranch, readCheckout } from './flowgit.mjs';
import { addProof, FIX_LOT, gateStates, mergePolicyOf, heldGates, isCleanPass, isFailure, MAX_FAILURES, nextSessions, owedBy, upstreamOf } from './flowledger.mjs';
import { ledgerOf, selectedOf } from './flowledgerview.mjs';
import { answeredQuestion, logged, questioned } from './flowlog.mjs';
import { pullRefOf } from './flowmerge.mjs';
import { mergeGateOf } from './flowmergegate.mjs';
import { instanceKey, parseInstanceKey, validateLots, withIntegrate, withoutIntegrate } from './flowlots.mjs';
import { mergeNeedsOf, missionFileName, missionText, oneLine } from './flowmission.mjs';
import { rolesOf } from './flowroles.mjs';
import { ruleFilesFor } from './flowrules.mjs';
import { MISSION_AGENTS } from './missions.mjs';
import { AT_REST, flowLaunchArgs } from './orchestrator.mjs';
import { hasBackgroundWork } from './selfclose.mjs';

const UNSEEN_GONE_MS = 120_000;
// herdr can lose sight of an agent for a moment.
const SEEN_GONE_MS = 30_000;
const REQUEST_CHARS = 6000;
const WORKS_MAX = 50;
const LINE_CHARS = 300;
const VERDICT_LINE_CHARS = 200;
const SETTLED = ['passed', 'skipped'];
const CARD_ACTIONS = ['send', 'drop', 'skip'];
const PROOF_KINDS = ['command', 'verdict', 'plan'];
const PROOF_TEXT_CHARS = 600;
const PATH_CHARS = 500;
const SHA = /^[0-9a-f]{40}$/;
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const PLAN_FILES = ['spec.md', 'plan.md', 'qa.md'];
// The path ends up in mission lines and in commands the sessions type.
const PLAIN_PATH = /^[A-Za-z0-9._/-]+$/;
const INTERRUPTED = "lancement interrompu par un redémarrage : fermer son onglet s'il est resté ouvert, puis réessayer.";

const refusal = (code, message) => Object.assign(new Error(message), { code, status: 400 });

// The plan session works in the repo itself; the next ones where its plan was committed.
const folderOfWork = ({ planFolder, folder }) => {
  const end = planFolder?.lastIndexOf('/docs/') ?? -1;
  return end > 0 ? planFolder.slice(0, end) : folder;
};

const LOT_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
const LOTS_FILE_BYTES = 100_000;
const defOf = (work, id) => work.flow.gates[parseInstanceKey(id).gate];
// A session is keyed by its instance, `gate@lot` for a lot's.
const owedOf = (work, key) => {
  const { gate, lot } = parseInstanceKey(key);
  return owedBy(work, gate, lot);
};
const isSettled = (work, states, id) => SETTLED.includes(states[id]) || (states[id] === 'failed' && defOf(work, id).isBlocking === false);
const unprovenOf = (work, key, states) => owedOf(work, key).filter((id) => !isSettled(work, states, id));
// Counted on a passed gate, the failure of a hosted one would reopen the session for ever.
const blamedOf = (work, key, states) => (isSettled(work, states, key) ? unprovenOf(work, key, states)[0] : key);

// Cut between words, the first one kept whole: a URL cut short can still be a valid one.
function quotedVerdict(gate, text) {
  const [first, ...rest] = oneLine(text.replace(/[«»]/g, '')).split(' ');
  let kept = first;
  for (const word of rest) {
    if (kept.length + word.length >= VERDICT_LINE_CHARS) return ` verdict de ${gate} : « ${kept} … »`;
    kept += ` ${word}`;
  }
  return ` verdict de ${gate} : « ${kept} »`;
}

const proofTextOf = ({ kind, exitCode, logPath, text, url }) => {
  if (kind === 'command' && exitCode !== 0) return `code ${exitCode}${logPath ? `, journal : ${logPath}` : ''}`;
  return kind === 'merge' ? url : text;
};

const kindOf = ({ by, mission }) => {
  if (by === 'command') return 'command';
  return by === 'session' && mission === 'plan' ? 'plan' : 'verdict';
};

const isFile = (path) => {
  try { return statSync(path).isFile(); } catch { return false; }
};

function checkedProof({ kind, head, isClean, exitCode, logPath, verdict, text, planFolder }) {
  if (!PROOF_KINDS.includes(kind)) throw new BadRequest('kind');
  if (typeof head !== 'string' || !SHA.test(head)) throw new BadRequest('head');
  if (typeof isClean !== 'boolean') throw new BadRequest('isClean');
  if (kind === 'plan') return { kind, head, isClean, planFolder };
  if (kind === 'verdict') {
    if (verdict !== 'pass' && verdict !== 'fail') throw new BadRequest('verdict');
    if (typeof text !== 'string') throw new BadRequest('text');
    return { kind, head, isClean, verdict, text: oneLine(text).slice(0, PROOF_TEXT_CHARS) };
  }
  if (!Number.isInteger(exitCode)) throw new BadRequest('exitCode');
  const isPath = typeof logPath === 'string' && logPath.length <= PATH_CHARS && !INVISIBLE.test(logPath);
  if (logPath !== undefined && !isPath) throw new BadRequest('logPath');
  return { kind, head, isClean, exitCode, ...(isPath && { logPath }) };
}

export const BUILT_IN_AGENTS = ['general-purpose', ...Object.keys(MISSION_AGENTS)];

export function createFlowWork({ orchestrator, load, readHead, merger, readTip, readRemote, forgesOf, state, save, stateDir, projectsHome, addWorktree = gitAddWorktree, readBranch = gitReadBranch, mergeBranch = gitMergeBranch, isMerged = gitIsMerged, knownAgents = BUILT_IN_AGENTS, missionOptions, now = Date.now, warn = console.warn }) {
  state.flows ??= [];
  const launchArgsOf = (mission) => flowLaunchArgs(join(resolve(stateDir), 'missions'), mission, missionOptions && { ...missionOptions, dir: typeof missionOptions.dir === 'function' ? missionOptions.dir() : missionOptions.dir });
  const launching = new Set();
  const present = new Set();
  const missingSince = new Map();
  const warned = new Set();
  let queue = Promise.resolve();
  let pending = null;

  // An orchestrator id is taken again after a close: only the same one, or its session taken back.
  function ownerOf(work) {
    const all = orchestrator.list().filter((o) => !o.isDetected);
    const owner = all.find((o) => work.orchestratorSession && o.sessionId === work.orchestratorSession)
      ?? all.find((o) => o.id === work.orchestratorId && o.startedAt === work.orchestratorStartedAt);
    if (!owner) return null;
    const identity = { orchestratorId: owner.id, orchestratorStartedAt: owner.startedAt, orchestratorSession: owner.sessionId ?? work.orchestratorSession };
    if (Object.entries(identity).some(([key, value]) => work[key] !== value)) {
      Object.assign(work, identity);
      save();
    }
    return owner;
  }

  function workOf(oid, id) {
    const work = state.flows.find((w) => w.id === id);
    if (!work || ownerOf(work)?.id !== oid) throw refusal('no_work', `no work ${id}`);
    return work;
  }

  const lotFolderOf = (work, lotId) => join(resolve(projectsHome), '.worktrees', `${work.repo}-${work.id}-${lotId}`);
  const lotOf = (work, id) => (work.lots ?? []).find((lot) => lot.id === id);

  // One head for a work with no lots; with lots, the work folder's and each existing worktree's.
  async function headOf(work) {
    const { head } = await readHead(folderOfWork(work), work.planFolder);
    if (!work.lots?.length) return head;
    const heads = { work: head };
    for (const lot of work.lots) heads[lot.id] = await readHead(lot.folder, work.planFolder).then((read) => read.head, () => undefined);
    return heads;
  }
  const note = (work, key, outcome, text) => {
    const { gate, lot } = key ? parseInstanceKey(key) : { gate: null, lot: null };
    logged(work, { gate, lot, outcome, text }, new Date(now()).toISOString());
  };
  const openCards = (work) => orchestrator.proposals().filter((p) => p.status === 'open' && p.kind === 'gate' && p.workId === work.id);
  const tell = (work, line, quotes = '') => orchestrator.tell(work.orchestratorId, `Flow ${work.id} (${work.repo}) : ${oneLine(line).slice(0, LINE_CHARS)}${quotes}`);

  function tellOnce(work, flag, line, holder = work, quotes = '') {
    if (holder[flag]) return;
    tell(work, line, quotes);
    holder[flag] = true;
    save();
  }

  // Under auto the hosting session merges; its card is the fallback once it is gone or a refusal was recorded.
  function isMergeCardWanted(work, gate, states) {
    const { policy } = mergeGateOf(work, states);
    if (work.mergeAsked || !['ready', 'held'].includes(states[gate]) || policy === 'never') return false;
    if (policy === 'ask' || work.holds?.[gate]) return true;
    return !Object.keys(work.sessions).some((key) => owedOf(work, key).some((id) => mergeNeedsOf(work).includes(id)));
  }

  function mergeCardOf(work, gate, states, tip) {
    const { url } = mergeGateOf(work, states);
    const hold = work.holds?.[gate];
    return { detail: hold ?? (url && tip ? `${url} @ ${tip.slice(0, 7)}` : url), isRetry: Boolean(hold) };
  }

  function askDeveloper(work, states, tip) {
    const isMerge = (id) => defOf(work, id)?.by === 'merge';
    const wanted = Object.keys(states).filter((id) => (isMerge(id) ? isMergeCardWanted(work, id, states) : (defOf(work, id).by === 'developer' && states[id] === 'ready') || states[id] === 'held'));
    const cardFor = (gate) => (isMerge(gate)
      ? mergeCardOf(work, gate, states, tip)
      : { detail: states[gate] === 'held' ? work.holds?.[gate] ?? work.proofs[gate]?.text ?? work.proofs[gate]?.logPath ?? null : work.planFolder ?? null, isRetry: states[gate] === 'held' });
    for (const card of openCards(work)) {
      const isStale = isMerge(card.gate) && wanted.includes(card.gate) && card.isRetry !== cardFor(card.gate).isRetry;
      if (!wanted.includes(card.gate) || isStale) orchestrator.dropCard(card.id);
    }
    for (const gate of wanted) {
      if (openCards(work).some((card) => card.gate === gate)) continue;
      orchestrator.addCard({ kind: 'gate', orchestratorId: work.orchestratorId, repo: work.repo, workId: work.id, gate, ...cardFor(gate) });
      tell(work, `l'étape ${gate} attend le développeur, sur sa carte.`);
    }
  }

  function countFailure(work, gate, why) {
    delete work.holds?.[gate];
    work.failures[gate] = (work.failures[gate] ?? 0) + 1;
    note(work, gate, 'fail', why);
    save();
    // The second one gets a card, with its own line.
    if (work.failures[gate] < MAX_FAILURES) return tell(work, `échec de l'étape ${gate}, ${why}`);
    work.holds = { ...work.holds, [gate]: oneLine(why).slice(0, LINE_CHARS) };
    note(work, gate, 'held');
    save();
  }

  function isGone(work, gate, rows) {
    const session = work.sessions[gate];
    const key = `${work.id}:${gate}`;
    if (launching.has(key)) return false;
    // herdr reuses pane ids: a new session id in the pane is followed only while it stayed there.
    const found = rows.find((r) => r.pane && session.sessionId && r.sessionId === session.sessionId)
      ?? rows.find((r) => r.pane && r.pane === session.pane && (!session.sessionId || present.has(key)));
    if (found) {
      present.add(key);
      missingSince.delete(key);
      const seen = { pane: found.pane, sessionId: found.sessionId ?? session.sessionId, isSeen: true };
      if (Object.entries(seen).some(([field, value]) => session[field] !== value)) {
        Object.assign(session, seen);
        save();
      }
      return false;
    }
    present.delete(key);
    if (!missingSince.has(key)) missingSince.set(key, now());
    return session.isSeen ? now() - missingSince.get(key) >= SEEN_GONE_MS : now() - Date.parse(session.at) >= UNSEEN_GONE_MS;
  }

  // A session held on a startup dialog has no row, yet herdr lists an agent in its pane.
  async function isEnded(work, gate, rows) {
    if (!isGone(work, gate, rows)) return false;
    const { isSeen, pane } = work.sessions[gate];
    return isSeen || orchestrator.hasAgent(pane).then((isThere) => !isThere, () => false);
  }

  function dropSession(work, gate) {
    const { pane } = work.sessions[gate];
    delete work.sessions[gate];
    if (pane) orchestrator.release(work.orchestratorId, pane);
    save();
  }

  function endSession(work, gate, head) {
    const { seq } = work.sessions[gate];
    dropSession(work, gate);
    const states = gateStates(work, head);
    const isRecorded = owedOf(work, gate).some((id) => defOf(work, id).isBlocking !== false && work.proofs[id]?.seq > seq && isFailure(work.proofs[id]));
    if (!unprovenOf(work, gate, states).length || isRecorded) return;
    const isProven = owedOf(work, gate)
      .filter((id) => defOf(work, id).isBlocking !== false && states[id] !== 'skipped')
      .every((id) => work.proofs[id]?.seq > seq && isCleanPass(work.proofs[id]));
    // The head moved after the proofs. Forgiven once: nothing else bounds the reopening.
    if (isProven && !work.forgiven?.[gate]) {
      work.forgiven = { ...work.forgiven, [gate]: true };
      return save();
    }
    countFailure(work, blamedOf(work, gate, states), 'sa session s\'est terminée sans les preuves.');
  }

  // Whether its session opened is unknown: only the developer may open another.
  function holdSession(work, gate, head) {
    dropSession(work, gate);
    const states = gateStates(work, head);
    if (!unprovenOf(work, gate, states).length) return;
    const blamed = blamedOf(work, gate, states);
    work.failures[blamed] = MAX_FAILURES;
    work.holds = { ...work.holds, [blamed]: INTERRUPTED };
    note(work, blamed, 'cut', INTERRUPTED);
    save();
  }

  const isSafeLot = (lot) => LOT_ID.test(lot.id) && PLAIN_PATH.test(lot.branch) && !lot.branch.startsWith('-');

  // The instance's own gates, named as the session sees them.
  const stateSeenBy = (states, lot) => Object.fromEntries(Object.entries(states)
    .filter(([id]) => [null, lot].includes(parseInstanceKey(id).lot))
    .map(([id, value]) => [parseInstanceKey(id).gate, value]));

  function lotMission(work, lot) {
    const contract = join(work.planFolder, 'contract.md');
    const known = typeof knownAgents === 'function' ? knownAgents() : knownAgents;
    const workFolder = folderOfWork(work);
    // The session reads its own worktree: the same files, under the lot's folder.
    const inLot = (path) => (path.startsWith(`${workFolder}${sep}`) ? join(lot.folder, relative(workFolder, path)) : path);
    return {
      lot,
      lotFile: inLot(join(work.planFolder, 'lots', `${lot.id}.md`)),
      contract: existsSync(contract) ? inLot(contract) : null,
      rules: ruleFilesFor(workFolder, lot.touches).map(inLot),
      roles: rolesOf(work.flow, lot, known),
    };
  }

  async function launch(work, { gate, lot }, states) {
    const key = lot ? instanceKey(gate, lot) : gate;
    const entry = lot && lot !== FIX_LOT ? lotOf(work, lot) : null;
    const cwd = entry?.folder ?? work.folder;
    const path = join(stateDir, 'missions', missionFileName(work.id, gate, lot));
    const lockKey = `${work.id}:${key}`;
    if (lot && lot !== FIX_LOT && (!entry || !isSafeLot(entry))) return countFailure(work, blamedOf(work, key, states), `le lot ${oneLine(lot).slice(0, 40)} n'a pas un identifiant ou une branche valides.`);
    mkdirSync(join(stateDir, 'missions'), { recursive: true, mode: 0o700 });
    writeFileSync(path, missionText({ ...work, folder: cwd }, gate, { stateOfGate: stateSeenBy(states, lot), ...(entry && lotMission(work, entry)) }), { mode: 0o600 });
    // Saved before the launch: a restart in between must not open it a second time.
    work.sessions[key] = { pane: null, at: new Date(now()).toISOString(), seq: work.seq ?? 0 };
    launching.add(lockKey);
    save();
    try {
      // Created again over a worktree left by a cut launch: git reuses it.
      if (entry) await addWorktree({ repoDir: folderOfWork(work), path: entry.folder, branch: entry.branch, from: work.branch });
      const prompt = `Read ${path}.\nReport to: ${orchestrator.nameOf(work.orchestratorId)}`;
      const title = `${key} · ${work.repo}`;
      const started = await orchestrator.startUnder(work.orchestratorId, { repo: work.repo, cwd, title, isFlow: true, args: launchArgsOf(work.flow.gates[gate].mission), prompt });
      if (!started?.pane) throw new Error('no pane');
      work.sessions[key].pane = started.pane;
      save();
      if (started.isWaiting) tell(work, `la session de l'étape ${key} attend un dialogue au démarrage : au développeur d'y répondre.`);
    } catch (error) {
      delete work.sessions[key];
      countFailure(work, blamedOf(work, key, states), `sa session n'a pas démarré : ${error.message}`);
    } finally {
      launching.delete(lockKey);
    }
  }

  // A session at rest with no report holds its folder, and nothing else would say so.
  function tellStalled(work, states, rows) {
    for (const [gate, session] of Object.entries(work.sessions)) {
      const row = session.isTurnEnded && rows.find((r) => r.pane && r.pane === session.pane);
      if (!row || !AT_REST.has(row.status) || hasBackgroundWork(row) || orchestrator.hasReport(row.sessionId)) continue;
      const owed = unprovenOf(work, gate, states).filter((id) => defOf(work, id).isBlocking !== false);
      if (owed.length) tellOnce(work, 'isStallTold', `la session de l'étape ${gate} a fini son tour sans rapport, preuves manquantes : ${owed.join(', ')}.`, session);
    }
  }

  function turnEnded(pane) {
    for (const session of state.flows.flatMap((work) => Object.values(work.sessions ?? {}))) {
      if (session.pane !== pane || session.isTurnEnded) continue;
      session.isTurnEnded = true;
      save();
    }
  }

  const mergeGateId = (work) => Object.keys(work.flow.gates).find((id) => work.flow.gates[id].by === 'merge');

  function mergedLine(work, merges, isMerging) {
    if (!merges.length) return 'terminé.';
    if (!isMerging) return 'prêt à être mergé par des personnes, sur la forge, sans carte.';
    const proof = work.proofs[merges[0]];
    return proof?.kind === 'merge' ? `terminé, pull request mergée : ${proof.url}.` : 'terminé, mergé par le développeur sur la forge.';
  }

  function holdMerge(work, message) {
    const [line = ''] = String(message).split('\n');
    work.holds = { ...work.holds, [mergeGateId(work)]: line.trim().slice(0, LINE_CHARS) };
    save();
  }

  async function viaForge(work, call) {
    try {
      return await call();
    } catch (error) {
      const [line = ''] = String(error.message).split('\n');
      holdMerge(work, line);
      throw refusal('forge', line.trim().slice(0, LINE_CHARS));
    }
  }

  function recordMerge(work, gate, url, sha) {
    record(work, gate, { kind: 'merge', url, sha });
    delete work.mergeAsked;
    save();
    tell(work, `pull request mergée : ${url}`);
    return { state: 'merged', url, sha };
  }

  const unprovenAt = (work, gate, states) => upstreamOf(work.flow.gates, gate).filter((id) => work.flow.gates[id].isBlocking !== false && !isSettled(work, states, id));

  // The only place the forge is asked to merge: every refusal comes before the call.
  async function mergeNow(work) {
    const gate = mergeGateId(work);
    const done = work.proofs[gate];
    if (work.isStopped) throw refusal('no_work', `work ${work.id} is stopped`);
    if (done?.kind === 'merge') return { state: 'merged', url: done.url, sha: done.sha };
    if (done?.kind === 'skip') throw refusal('skipped', `the developer skipped gate ${gate}`);
    const states = gateStates(work, await headOf(work));
    const unproven = unprovenAt(work, gate, states);
    if (unproven.length) throw refusal('unproven', `not passed at this commit: ${unproven.join(', ')}`);
    const { url } = mergeGateOf(work, states);
    const folder = folderOfWork(work);
    const ref = pullRefOf(url, forgesOf(), await readRemote(folder));
    if (!ref) throw refusal('pr_url', 'the verdict does not start with the URL of a pull request of this repository');
    const seen = await viaForge(work, () => merger.view(ref));
    if (seen.state === 'merged') return recordMerge(work, gate, url, seen.headSha);
    if (seen.state === 'closed') throw refusal('pr_closed', 'the pull request is closed');
    const tip = await readTip(folder).catch((error) => { throw refusal('forge', `cannot read the local HEAD: ${oneLine(error.message).slice(0, LINE_CHARS)}`); });
    if (seen.headSha !== tip) throw refusal('head_moved', "the local HEAD is not the pull request's head: push or fix");
    if (work.isStopped) throw refusal('no_work', `work ${work.id} is stopped`);
    // The proofs were read before the network calls: a push in between would leave them covering another commit.
    const after = gateStates(work, await headOf(work));
    const moved = unprovenAt(work, gate, after);
    if (moved.length) throw refusal('unproven', `not passed at this commit: ${moved.join(', ')}`);
    await viaForge(work, () => merger.merge(ref, tip));
    return recordMerge(work, gate, url, tip);
  }

  async function mergeWhenAsked(work) {
    if (!work.mergeAsked) return;
    delete work.mergeAsked;
    save();
    try {
      await mergeNow(work);
    } catch (error) {
      holdMerge(work, error.message);
    }
  }

  const tipForCard = (work, states) => {
    const gate = mergeGateId(work);
    return gate && isMergeCardWanted(work, gate, states) ? readTip(folderOfWork(work)).catch(() => null) : null;
  };

  async function advanceWork(work) {
    if (work.isDone || (work.isStopped && !Object.keys(work.sessions).length)) return;
    const owner = ownerOf(work);
    const rows = orchestrator.rows();
    // A closed orchestrator starts nothing; no row of it also means herdr may not be read yet.
    if (!owner || !rows.some((r) => r.pane && r.pane === owner.pane)) return;
    const gates = Object.keys(work.sessions);
    const cut = gates.filter((gate) => work.sessions[gate].pane === null && !launching.has(`${work.id}:${gate}`));
    const gone = [];
    for (const gate of gates) if (!cut.includes(gate) && await isEnded(work, gate, rows)) gone.push(gate);
    if (work.isStopped) {
      for (const gate of [...cut, ...gone]) dropSession(work, gate);
      return;
    }
    if (work.folder !== folderOfWork(work)) {
      work.folder = folderOfWork(work);
      save();
    }
    let head = null;
    try {
      head = await headOf(work);
    } catch (error) {
      tellOnce(work, 'isUnreadableTold', `dossier illisible, le flow n'avance plus : ${error.message}`);
    }
    if (work.isStopped) return;
    for (const gate of gone) endSession(work, gate, head);
    for (const gate of cut) holdSession(work, gate, head);
    if (!head) return;
    delete work.isUnreadableTold;
    await mergeWhenAsked(work);
    if (work.isStopped) return;
    if (await integrateWhenReady(work)) head = await headOf(work);
    const states = gateStates(work, head);
    askDeveloper(work, states, await tipForCard(work, states));
    tellStalled(work, states, rows);
    if (isFinished(work, states)) return;
    const picks = nextSessions(work, head).map((pick) => (typeof pick === 'string' ? { gate: pick, lot: null } : pick));
    for (const pick of picks) {
      if (work.isStopped) return;
      const key = pick.lot ? instanceKey(pick.gate, pick.lot) : pick.gate;
      const folder = basename(lotOf(work, pick.lot)?.folder ?? work.folder);
      if (orchestrator.isHeld(folder)) {
        const line = `l'étape ${key} attend que le dossier ${folder} soit libre : une session y est ouverte.`;
        if (pick.lot) tellOnce(work, key, line, work.waits ??= {});
        else tellOnce(work, 'isWaitTold', line);
        continue;
      }
      if (pick.lot) delete work.waits?.[key];
      else delete work.isWaitTold;
      await launch(work, pick, states);
    }
  }

  // Once per set of lot heads: a lot already in the work branch is skipped, so a cut pass resumes where it stopped.
  async function integrateWhenReady(work) {
    const gate = 'integrate';
    if (work.isStopped || !work.flow.gates[gate]) return false;
    const heads = await headOf(work);
    if (gateStates(work, heads)[gate] !== 'ready') return false;
    if (Object.keys(work.sessions).some((key) => [null, FIX_LOT].includes(parseInstanceKey(key).lot))) return false;
    const folder = folderOfWork(work);
    if (!(await readHead(folder, work.planFolder)).isClean) {
      countFailure(work, gate, 'le dossier du travail a des changements non validés : rien n\'est fusionné.');
      return false;
    }
    for (const lot of work.lots) {
      if (work.isStopped) return false;
      if (!isSafeLot(lot)) {
        countFailure(work, gate, `le lot ${oneLine(lot.id).slice(0, 40)} n'a pas un identifiant ou une branche valides.`);
        return false;
      }
      try {
        if (await isMerged({ folder, branch: lot.branch })) continue;
        const merged = await mergeBranch({ folder, branch: lot.branch, tickedPaths: [join(work.planFolder, 'plan.md')] });
        if (merged.isMerged) continue;
        const files = oneLine(merged.files.join(', '));
        record(work, gate, { kind: 'verdict', verdict: 'fail', text: files.slice(0, PROOF_TEXT_CHARS), head: heads.work, isClean: true });
        work.failures[gate] = MAX_FAILURES;
        work.holds = { ...work.holds, [gate]: files.slice(0, LINE_CHARS) };
        note(work, gate, 'held');
        save();
        return true;
      } catch (error) {
        countFailure(work, gate, `la fusion du lot ${lot.id} a échoué : ${error.message}`);
        return false;
      }
    }
    const { work: workHead, ...lotHeads } = await headOf(work);
    const { isClean } = await readHead(folder, work.planFolder);
    if (!isClean) {
      countFailure(work, gate, 'le dossier du travail a des changements non validés après la fusion.');
      return false;
    }
    record(work, gate, { kind: 'integrate', head: workHead, isClean, lotHeads });
    save();
    return true;
  }

  // Tells the end; true once nothing is left to do.
  function isFinished(work, states) {
    const { gates } = work.flow;
    const merges = Object.keys(gates).filter((id) => gates[id].by === 'merge');
    const isMerging = mergePolicyOf(work) !== 'never';
    const isAllSettled = Object.keys(states).every((id) => (merges.includes(id) && !isMerging) || isSettled(work, states, id));
    const isEnded = merges.length && !isMerging ? merges.every((id) => states[id] !== 'waiting') : isAllSettled;
    const quotes = mergeNeedsOf(work).filter((id) => work.proofs[id]?.text).map((id) => quotedVerdict(id, work.proofs[id].text)).join('');
    const failed = Object.keys(states).filter((id) => !merges.includes(id) && states[id] === 'failed');
    const outcome = mergedLine(work, merges, isMerging);
    const endLine = failed.length ? `${outcome} Étapes non bloquantes en échec : ${failed.join(', ')}.` : outcome;
    if (isEnded) tellOnce(work, 'isEndTold', endLine, work, quotes);
    if (!work.isEndTold || !isAllSettled || Object.keys(work.sessions).length) return false;
    work.isDone = true;
    save();
    return true;
  }

  async function advanceAll() {
    for (const work of state.flows) {
      try {
        await advanceWork(work);
      } catch (error) {
        const message = `claudar: flow ${work.id} not advanced: ${error.message}`;
        if (!warned.has(message)) warn(message);
        warned.add(message);
      }
    }
  }

  // One pass at a time: two would open the same session twice.
  // A pass not started yet covers every later call.
  function advance() {
    if (!pending) {
      pending = queue.then(() => {
        pending = null;
        return advanceAll();
      });
      queue = pending;
    }
    return pending;
  }

  function askTrust(oid, repo, { path, hash, gates, removed }) {
    const cards = orchestrator.proposals().filter((p) => p.status === 'open' && p.kind === 'trust' && p.path === path);
    for (const card of cards) if (card.hash !== hash) orchestrator.dropCard(card.id);
    if (!cards.some((card) => card.hash === hash)) orchestrator.addCard({ kind: 'trust', orchestratorId: oid, repo, path, hash, gates, removed });
  }

  async function startWork(oid, { repo, request }) {
    const owner = orchestrator.list().find((o) => o.id === oid);
    if (!owner) throw refusal('unknown_orchestrator', `unknown orchestrator ${oid}`);
    const folder = /^\w[\w.-]*$/.test(String(repo ?? '')) ? orchestrator.folderOf(String(repo)) : null;
    if (!folder) throw refusal('repo', `no folder named ${repo}`);
    const text = String(request ?? '').trim();
    if (!text || text.length > REQUEST_CHARS) throw refusal('request', `a request is 1 to ${REQUEST_CHARS} characters`);
    const { flow, errors, untrusted, unset } = await load({ repo: String(repo), repoDir: folder, trusted: state.trustedFlows ?? {} });
    if (errors.length) throw refusal('flow_errors', errors.join('\n'));
    if (untrusted) {
      askTrust(oid, String(repo), untrusted);
      throw refusal('flow_untrusted', `${untrusted.path} waits for the developer's approval, on its card`);
    }
    if (unset.length) throw refusal('unset_command', `no command for the gates: ${unset.join(', ')}. Give each, as a whole gate with its "run", in .claudar/flow.json in the repository or in ~/.config/claudar/flow.json`);
    const id = `f${now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const work = { id, startedAt: new Date(now()).toISOString(), orchestratorId: oid, orchestratorStartedAt: owner.startedAt, orchestratorSession: owner.sessionId, repo: String(repo), folder, request: text, flow, planFolder: null, isStopped: false, proofs: {}, sessions: {}, failures: {} };
    let excess = state.flows.length + 1 - WORKS_MAX;
    state.flows = [...state.flows.filter((w) => !((w.isStopped || w.isDone) && excess-- > 0)), work];
    save();
    await advance();
    return { id };
  }

  const gatesAt = (work, head) => {
    const states = gateStates(work, head);
    return Object.keys(states).map((key) => {
      const { gate, lot } = parseInstanceKey(key);
      return { id: gate, lot, state: states[key], by: work.flow.gates[gate].by, key };
    });
  };
  const listed = (gates) => gates.map(({ key, ...gate }) => gate);

  async function status(oid, id) {
    const work = workOf(oid, id);
    // A merged work often has its worktree removed.
    const head = await headOf(work).catch(() => null);
    const gates = listed(gatesAt(work, head).map((gate) => {
      const text = work.proofs[gate.key]?.text;
      return text ? { ...gate, text } : gate;
    }));
    const note = head ? undefined : 'the work folder cannot be read: states are computed without its last commit';
    return { id, repo: work.repo, planFolder: work.planFolder, isStopped: work.isStopped, merge: mergePolicyOf(work), gates, ...(note && { note }) };
  }

  async function ledger(repo) {
    if (repo !== null && !(typeof repo === 'string' && /^\w[\w.-]*$/.test(repo))) throw refusal('repo', 'repo is a folder name');
    const heads = {};
    for (const work of selectedOf(state.flows, repo)) heads[work.id] = await headOf(work).catch(() => null);
    return ledgerOf(state.flows, repo, heads);
  }

  async function retry(oid, id, gate) {
    const work = workOf(oid, id);
    if (work.isStopped) throw refusal('stopped', `work ${id} is stopped`);
    const states = gateStates(work, await headOf(work));
    if (typeof gate !== 'string' || !Object.hasOwn(states, gate)) throw refusal('unknown_gate', `no gate ${oneLine(gate).slice(0, 64)}`);
    if (defOf(work, gate).by === 'merge' || states[gate] !== 'held') throw refusal('not_held', `gate ${gate} is not held`);
    if (work.holds?.[gate] === INTERRUPTED) throw refusal('developer_only', `only the developer may reopen gate ${gate}, on its card`);
    delete work.failures[gate];
    delete work.holds?.[gate];
    if (defOf(work, gate).by === 'integrate') delete work.proofs[gate];
    note(work, gate, 'retry');
    save();
    for (const card of openCards(work)) if (card.gate === gate) orchestrator.dropCard(card.id);
    await advance();
    return { isRetried: true };
  }

  function halt(work) {
    if (!work.isStopped) note(work, null, 'stop');
    work.isStopped = true;
    delete work.mergeAsked;
    save();
    for (const card of openCards(work)) orchestrator.dropCard(card.id);
  }

  async function stop(oid, id) {
    halt(workOf(oid, id));
    return { isStopped: true };
  }

  // A session the engine never saw is known by what its orchestrator recorded for the pane.
  function isSameSession(session, sessionId, key) {
    if (present.has(key)) return true;
    if (session.sessionId) return session.sessionId === sessionId;
    return orchestrator.list().some((o) => o.children.some((c) => c.pane === session.pane && c.sessionId === sessionId));
  }

  // The gate session in the caller's pane; herdr reuses pane ids, so the session id must still fit.
  function callerOf(sessionId) {
    const pane = orchestrator.rows().find((r) => r.pane && r.sessionId === sessionId)?.pane;
    const found = !pane ? [] : state.flows.flatMap((work) => Object.entries(work.sessions ?? {})
      .filter(([key, session]) => session.pane === pane && isSameSession(session, sessionId, `${work.id}:${key}`))
      .map(([key]) => ({ work, sessionGate: parseInstanceKey(key).gate, lot: parseInstanceKey(key).lot })));
    const caller = found.find(({ work }) => !work.isStopped) ?? found[0];
    if (!caller) {
      const isRunning = state.flows.some((w) => !w.isStopped && Object.keys(w.sessions ?? {}).length);
      throw isRunning ? refusal('not_yours', 'this session holds no gate of a flow') : refusal('no_work', 'no flow is running');
    }
    if (caller.work.isStopped) throw refusal('no_work', `work ${caller.work.id} is stopped`);
    return caller;
  }

  // The gate a session names is bare or already qualified by its own lot; its instance key is what the ledger holds.
  function ownedGate({ work, sessionGate, lot }, given) {
    const { gate, lot: namedLot } = typeof given === 'string' ? parseInstanceKey(given) : { gate: given, lot: null };
    if (typeof gate !== 'string' || !Object.hasOwn(work.flow.gates, gate)) throw refusal('unknown_gate', `no gate ${oneLine(given).slice(0, 64)}`);
    const key = owedBy(work, sessionGate, lot).find((id) => parseInstanceKey(id).gate === gate);
    if (!key || (namedLot && namedLot !== lot)) throw refusal('not_yours', `gate ${oneLine(given).slice(0, 64)} is not this session's`);
    return { def: work.flow.gates[gate], key };
  }
  const sessionKeyOf = ({ sessionGate, lot }) => (lot ? instanceKey(sessionGate, lot) : sessionGate);

  function refuseWhileHeld(work) {
    const held = heldGates(work);
    if (held.length) throw refusal('held', `the work waits for the developer on: ${held.join(', ')}`);
  }

  const cwdOf = ({ work, lot }) => lotOf(work, lot)?.folder ?? folderOfWork(work);

  function command(sessionId, gate) {
    const caller = callerOf(sessionId);
    const { by, run } = ownedGate(caller, gate).def;
    refuseWhileHeld(caller.work);
    if (by !== 'command') throw refusal('unknown_gate', `gate ${gate} runs no command`);
    return { run, cwd: cwdOf(caller), planFolder: caller.work.planFolder };
  }

  async function checkedPlanFolder(work, given) {
    const outside = () => refusal('plan_files', `the plan folder is the absolute path of a folder under ${projectsHome}`);
    if (typeof given !== 'string' || !isAbsolute(given) || INVISIBLE.test(given)) throw outside();
    let folder;
    let home;
    try {
      folder = realpathSync(given);
      home = realpathSync(projectsHome);
    } catch {
      throw outside();
    }
    if (!folder.startsWith(home + sep) || INVISIBLE.test(folder)) throw outside();
    const missing = PLAN_FILES.filter((name) => !isFile(join(folder, name)));
    if (missing.length) throw refusal('plan_files', `missing in the plan folder: ${missing.join(', ')}`);
    const checkout = await readCheckout(folder).catch(() => null);
    const own = await readCheckout(orchestrator.folderOf(work.repo) ?? work.folder).catch(() => null);
    if (!checkout || checkout.commonDir !== own?.commonDir) throw refusal('plan_files', `the plan folder must be in the repository ${work.repo} or one of its worktrees`);
    // The projects folder is the developer's; a session names everything below it.
    if (![checkout.prefix, relative(home, folder)].every((path) => PLAIN_PATH.test(path))) throw refusal('plan_files', 'below the projects folder, the plan folder path takes letters, digits, ".", "_", "-" and "/" only');
    // The next sessions open in the folder that holds docs/.
    if (!/(^|\/)docs\//.test(checkout.prefix)) throw refusal('plan_files', 'the plan folder must be under a docs/ folder of the repository');
    if (!await isEveryFileTracked(folder, PLAN_FILES)) throw refusal('plan_files', `${PLAN_FILES.join(', ')} must be tracked by git`);
    return folder;
  }

  // Absent: the work stays one implicit lot.
  async function checkedLots(work, planFolder) {
    const path = join(planFolder, 'lots.json');
    if (!isFile(path)) return null;
    const refuseLots = (message) => refusal('plan_lots', message);
    let value;
    try {
      if (statSync(path).size > LOTS_FILE_BYTES) throw new Error('too large');
      value = JSON.parse(readFileSync(path, 'utf8'));
    } catch (error) {
      throw refuseLots(`lots.json is not readable JSON: ${oneLine(error.message).slice(0, 100)}`);
    }
    const { lots, errors } = validateLots(value, { repo: work.repo, isFile: (id) => isFile(join(planFolder, 'lots', `${id}.md`)) });
    if (errors.length) throw refuseLots(errors[0]);
    const branch = await gitReadBranch(folderOfWork({ planFolder, folder: work.folder })).catch(() => null);
    if (!branch || !PLAIN_PATH.test(branch) || branch.startsWith('-')) throw refuseLots('the work folder must be on a branch named with letters, digits, ".", "_", "-" and "/" only');
    return { lots, branch };
  }

  const hasLotStarted = (work) => Object.keys(work.sessions).some((key) => parseInstanceKey(key).lot)
    || work.lots.some((lot) => existsSync(lot.folder));

  // Synchronous, right before the proof is recorded: nothing changes between the check and the change.
  function planLots(work, found) {
    if (!work.lots?.length) return;
    if (!found) {
      if (hasLotStarted(work)) throw refusal('plan_lots', 'lots.json is gone, but a lot session or worktree already exists: close them first');
      return;
    }
    const kept = new Set(found.lots.map((lot) => lot.id));
    for (const lot of work.lots) {
      const isStarted = Object.keys(work.sessions).some((key) => parseInstanceKey(key).lot === lot.id) || existsSync(lot.folder);
      if (!kept.has(lot.id) && isStarted) throw refusal('plan_lots', `lot "${lot.id}" is gone from lots.json, but its session or worktree already exists: close them first`);
    }
    for (const { id } of found.lots) {
      const branch = `${found.branch}-${id}`;
      const same = work.lots.find((lot) => lot.id === id);
      const other = work.lots.find((lot) => lot.id !== id && lot.branch === branch);
      if (same && same.branch !== branch) throw refusal('plan_lots', `lot "${id}": its branch ${same.branch} already exists, the plan now names ${branch}`);
      if (other) throw refusal('plan_lots', `lot "${id}": its branch ${branch} is the one of lot "${other.id}"`);
    }
  }

  function applyLots(work, { lots, branch }) {
    work.branch = branch;
    work.lots = lots.map(({ id, needs, touches }) => ({ id, needs, touches, folder: lotFolderOf(work, id), branch: `${branch}-${id}` }));
    if (lots.length > 1 && !work.flow.gates.integrate) work.flow = withIntegrate(work.flow);
    if (lots.length === 1 && work.flow.gates.integrate) work.flow = withoutIntegrate(work.flow);
  }

  function clearLots(work) {
    delete work.lots;
    if (work.flow.gates.integrate) work.flow = withoutIntegrate(work.flow);
  }

  const developerGatesAfter = ({ flow: { gates } }, gate) => Object.keys(gates).filter((id) => gates[id].by === 'developer' && upstreamOf(gates, id).includes(gate));

  // What the developer approved was the plan of another folder.
  function movePlan(work, gate, planFolder) {
    if (planFolder === work.planFolder) return;
    const downstream = developerGatesAfter(work, gate);
    for (const id of downstream) delete work.proofs[id];
    for (const card of openCards(work)) if (downstream.includes(card.gate)) orchestrator.dropCard(card.id);
    work.planFolder = planFolder;
  }

  function record(work, gate, proof) {
    // Mutated in place: a running pass holds the work across its awaits.
    Object.assign(work, addProof(work, gate, { ...proof, at: new Date(now()).toISOString() }));
    delete work.holds?.[gate];
    const isFailed = isFailure(proof);
    note(work, gate, isFailed ? 'fail' : proof.kind === 'skip' ? 'skip' : 'pass', proofTextOf(proof));
    if (isFailed && heldGates(work).includes(gate)) note(work, gate, 'held');
  }

  const advanceSoon = () => { advance().catch((error) => warn(`claudar: flows not advanced: ${error.message}`)); };

  function tellFailure(work, gate, { kind, exitCode, logPath, text }) {
    // A blocking gate failing again gets a card, with its own line.
    if (work.failures[gate] >= MAX_FAILURES && work.flow.gates[gate].isBlocking !== false) return;
    if (!ownerOf(work)) return;
    const what = kind === 'command' ? `code ${exitCode}${logPath ? `, journal : ${logPath}` : ''}` : text;
    tell(work, `échec de l'étape ${gate} : ${what}`);
  }

  function admitted(sessionId, body) {
    const caller = callerOf(sessionId);
    const { def, key: gate } = ownedGate(caller, body.gate);
    const kind = kindOf(def);
    refuseWhileHeld(caller.work);
    // Only the developer skips, and their skip stands.
    if (caller.work.proofs[gate]?.kind === 'skip') throw refusal('skipped', `the developer skipped gate ${gate}`);
    const proven = checkedProof(body);
    if (proven.kind !== kind) throw refusal('unknown_gate', `gate ${gate} is proven by a ${kind}`);
    // A pass over uncommitted files proves no commit.
    if (!isFailure(proven) && !proven.isClean) throw refusal('dirty', 'commit before proving: the folder has uncommitted changes');
    return { ...caller, gate, proven };
  }

  async function proof(sessionId, body) {
    let admission = admitted(sessionId, body);
    let found = null;
    if (admission.proven.kind === 'plan') {
      const planFolder = await checkedPlanFolder(admission.work, admission.proven.planFolder);
      found = await checkedLots(admission.work, planFolder);
      // Asked again: the work may have been stopped or held while git answered.
      admission = admitted(sessionId, body);
      admission.proven.planFolder = planFolder;
    }
    const { work, gate, proven } = admission;
    if (proven.kind === 'plan') planLots(work, found);
    record(work, gate, proven);
    if (proven.kind === 'plan') movePlan(work, gate, proven.planFolder);
    if (found) applyLots(work, found);
    else if (proven.kind === 'plan' && work.lots) clearLots(work);
    save();
    const isFailed = isFailure(proven);
    if (isFailed) tellFailure(work, gate, proven);
    advanceSoon();
    // Without its session, a failed gate does not read « running ».
    const states = gateStates({ ...work, sessions: {} }, proven.head);
    return { state: isFailed ? 'failed' : 'passed', owed: unprovenOf(work, sessionKeyOf(admission), states).map((id) => parseInstanceKey(id).gate) };
  }

  async function show(sessionId) {
    const caller = callerOf(sessionId);
    const { work, sessionGate, lot } = caller;
    return { gates: listed(gatesAt(work, await headOf(work))), cwd: cwdOf(caller), planFolder: work.planFolder, sessionGate, lot, merge: mergePolicyOf(work) };
  }

  // Synchronous: the card is marked resolved before any pass can see it open.
  function resolveCard(card, action) {
    if (!CARD_ACTIONS.includes(action)) throw refusal('action', 'action');
    if (card.kind === 'trust') {
      if (action === 'skip') throw refusal('action', 'a flow file is approved or ignored');
      // The loader applies the file only while it still has the hash the card showed.
      if (action === 'send') state.trustedFlows = { ...state.trustedFlows, [card.path]: card.hash };
      save();
      const answer = action === 'send' ? 'approuvé par le développeur : rappeler start_work.' : 'ignoré par le développeur : il reste sans effet.';
      orchestrator.tell(card.orchestratorId, `Flow (${card.repo}) : fichier ${oneLine(card.path)} ${answer}`);
      return;
    }
    const work = state.flows.find((w) => w.id === card.workId);
    if (action === 'drop') {
      if (work) halt(work);
      return;
    }
    if (!work || work.isStopped) throw refusal('no_work', `no running work ${card.workId}`);
    const { gate } = card;
    const isDeveloperGate = defOf(work, gate).by === 'developer';
    if (isDeveloperGate && card.detail !== (work.planFolder ?? null)) {
      orchestrator.dropCard(card.id);
      advanceSoon();
      throw refusal('stale_card', 'the plan moved since this card: a new one follows');
    }
    if (action === 'skip') {
      delete work.mergeAsked;
      record(work, gate, { kind: 'skip' });
    } else if (isDeveloperGate) record(work, gate, { kind: 'developer' });
    else {
      if (defOf(work, gate).by === 'merge') work.mergeAsked = true;
      else note(work, gate, 'retry');
      delete work.failures[gate];
      delete work.holds?.[gate];
      if (defOf(work, gate).by === 'integrate') delete work.proofs[gate];
    }
    save();
    advanceSoon();
  }

  // Serialised with the passes: the forge call of a pass and of a session never overlap.
  function merge(sessionId) {
    const run = queue.then(async () => {
      const { work, sessionGate } = callerOf(sessionId);
      if (!owedBy(work, sessionGate).some((id) => mergeNeedsOf(work).includes(id))) throw refusal('not_yours', `gate ${sessionGate} is not one the merge needs`);
      if (mergePolicyOf(work) !== 'auto') throw refusal('policy', 'this flow merges on the developer\'s click, not from a session');
      return mergeNow(work);
    });
    queue = run.catch(() => {});
    return run;
  }

  // The gate session in this pane, whichever work it is: herdr reuses pane ids, so a stopped work comes last.
  function sessionOfPane(pane) {
    const found = state.flows.flatMap((work) => Object.entries(work.sessions ?? {})
      .filter(([, session]) => pane && session.pane === pane)
      .map(([key]) => ({ work, gate: parseInstanceKey(key).gate })));
    return found.find(({ work }) => !work.isStopped) ?? found[0];
  }

  function questionAsked(pane, { text }) {
    const found = sessionOfPane(pane);
    if (!found) return;
    questioned(found.work, { gate: found.gate, text }, new Date(now()).toISOString());
    save();
  }

  function questionAnswered(pane, by) {
    const found = sessionOfPane(pane);
    if (!found) return;
    if (answeredQuestion(found.work, found.gate, by)) save();
  }

  return { questionAsked, questionAnswered, startWork, status, ledger, retry, stop, advance, turnEnded, command, proof, show, resolveCard, merge };
}
