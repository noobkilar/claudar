import { mergePolicyOf, owedBy } from './flowledger.mjs';

export const oneLine = (text) => String(text).replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim();

const isLenient = (work, id) => work.flow.gates[id].isBlocking === false;
export const mergeNeedsOf = ({ flow: { gates } }) => Object.values(gates).filter((gate) => gate.by === 'merge').flatMap((gate) => gate.needs ?? []);

function proofCommand(work, id) {
  const gate = work.flow.gates[id];
  // Claude Code caps a foreground Bash call at 10 minutes.
  if (gate.by === 'command') return `\`claudar-gate run ${id}\` in the background, then wait for it`;
  if (gate.mission === 'plan') return `\`claudar-gate plan ${work.planFolder ? oneLine(work.planFolder) : '<plan folder>'}\`, once spec.md, plan.md and qa.md are committed there`;
  return `\`claudar-gate pass ${id} <file>\` or \`claudar-gate fail ${id} <file>\`, <file> being your verdict in your scratchpad (600 characters max)`;
}

function gateLine(work, id, state) {
  const gate = work.flow.gates[id];
  const how = [isLenient(work, id) && 'not blocking', gate.by === 'subagent' && 'a subagent does it', gate.skill && `skill ${oneLine(gate.skill)}`].filter(Boolean).join(', ');
  const last = work.proofs[id];
  const isJudged = last?.kind === 'verdict' && gate.mission !== 'build';
  const diff = isJudged && state !== 'passed' ? `. Judge the fix only: \`git diff ${last.head}..HEAD\`` : '';
  // The end of the work quotes this verdict, clipped: the URL goes first.
  const url = mergeNeedsOf(work).includes(id) && gate.by !== 'command' ? '. Start that verdict with the pull request URL' : '';
  return `- ${id}${how ? ` (${how})` : ''}: ${proofCommand(work, id)}${url}${diff}`;
}

const isMergeHost = (work, sessionGate) => mergePolicyOf(work) === 'auto' && mergeNeedsOf(work).some((id) => (work.flow.gates[id].in ?? id) === sessionGate);

export const missionFileName = (workId, gate, lot) => `${workId}-${gate}${lot ? `-${lot}` : ''}.md`;

const PLAN_LOTS_LINE = 'When two groups of 3 tasks or more touch different areas, write `lots.json`, `contract.md` and `lots/<id>.md` (the tasks of that lot only) in the plan folder; otherwise write none of them.';

function lotLines({ lot, lotFile, contract, rules = [], roles }) {
  if (!lot) return [];
  return [
    '',
    `Lot: ${oneLine(lot.id)}`,
    `Lot file: ${oneLine(lotFile)}`,
    ...(contract ? [`Contract: ${oneLine(contract)}`] : []),
    ...rules.map((path) => `Rule file: ${oneLine(path)}`),
    ...(roles ? [`Implementer: ${oneLine(roles.implementer)}`, `Reviewer: ${oneLine(roles.reviewer)}`, ...roles.notes.map((note) => `Note: ${oneLine(note)}`)] : []),
    `Work in ${oneLine(lot.folder)} on branch ${oneLine(lot.branch)}`,
  ];
}

export function missionText(work, sessionGate, { stateOfGate, ...lotOptions }) {
  const { mission } = work.flow.gates[sessionGate];
  const owed = owedBy(work, sessionGate).filter((id) => stateOfGate[id] !== 'skipped');
  const planFolder = work.planFolder && oneLine(work.planFolder);
  return [
    `# Mission: ${sessionGate}, work ${work.id}`,
    '',
    "Do the gates below and nothing further: this file wins over claudar-plan's `Next:`.",
    ...(mission === 'plan' ? ['Use the skill claudar-plan.', PLAN_LOTS_LINE] : []),
    ...(mission === 'build' && planFolder && !lotOptions.lot ? [`Build every unticked task of ${planFolder}/plan.md.`] : []),
    ...(mission === 'build' && lotOptions.lot ? [`Build every unticked task of ${oneLine(lotOptions.lotFile)}, and tick them there only: never plan.md, other lots tick it too.`] : []),
    `Request: ${oneLine(work.request)}`,
    `Repository: ${oneLine(work.folder)}`,
    `Plan folder: ${planFolder ?? 'not created yet'}`,
    ...lotLines(lotOptions),
    '',
    'Gates owed, each with the command that proves it:',
    ...owed.map((id) => gateLine(work, id, stateOfGate[id])),
    '',
    'Commit before proving: a proof counts at HEAD with a clean tree.',
    'A blocking gate that fails: add an unticked fix task to plan.md, record `fail`, end.',
    ...(owed.some((id) => isLenient(work, id)) ? ['A gate that does not block and fails: record `fail` and carry on.'] : []),
    'When nothing settles a choice that matters, ask with AskUserQuestion.',
    ...(isMergeHost(work, sessionGate) ? ['', 'Once every gate above passed and the pull request is open, run `claudar-gate merge`: it merges that commit only.'] : []),
    '',
  ].join('\n');
}
