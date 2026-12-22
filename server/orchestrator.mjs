import { basename, dirname, resolve as resolvePath } from 'node:path';
import { childrenOf } from './spawned.mjs';
import { isPassing } from './childstatus.mjs';
import { pendingQuestionOf, answersFor } from './orchestratoranswer.mjs';
import { hasBackgroundWork, hasUnsentDraft, isUncommitted } from './selfclose.mjs';
import { holdsPrompt } from './outbox.mjs';
import { shellQuote } from './master.mjs';
import { MISSIONS, REPORT_LAUNCH_ARGS, missionArgs } from './missions.mjs';

// The orchestrators' side of Claudar. The developer can run several; each one sees only the sessions
// started under it by itself, never the sessions
// already running elsewhere. It opens sessions on its own; a plan step whose folder is held starts
// once the folder is free. A card left open can be sent or dropped by the developer.

const TEXT_CHARS = 600;
const READ_DEFAULT = 6;
const READ_LIMIT = 20;
const HISTORY_MAX = 200;
const BATCH_MS = 20_000;
const NEWS_CHARS = 300;
const NEWS_MAX = 20;
const MESSAGE_CHARS = 6000;
const NEWS_HEADER = '[claudar]';
const DESCRIPTION_CHARS = 120;
const QUESTION_CHARS = 3500;
const REPORT_CHARS = 1500;
const REPORTS_MAX = 50;
const NOTE_CHARS = 300;
const MEMORY_CHARS = 6000;
const RECALL_REPORTS = 10;
const HEADLINE_CHARS = 100;
const STARTING_MS = 120_000;
export const AT_REST = new Set(['idle', 'done']);
const MISSION_NAMES = Object.keys(MISSIONS);
const MISSION_DESCRIPTION = 'What the session loads. plan: a spec or plan step. build: an execution step, or a change with no plan. check: validation or e2e. research: a question, no file of a repo changes. full: anything else. hasConnectors: true only when it needs Jira, Drive or another claude.ai connector.';
export const REPORT_BRIEF = 'When your work is done, write your report to a file in your scratchpad and run `claudar-report <file>` as your last action: Claudar closes this session. 1500 characters max, one line each: asked, done (branch, commits, PR, paths, not content), learned that matters later, left. A plan step adds its `[INFO]` and `Next:` lines. Refused or missing: `SendMessage` it to the `Report to:` name if `ListAgents` shows it once, else tell the developer. Not done while you await an answer, merge or command.';

// One flag for all three; Claude Code 2.1.350 refuses a mission outside its folder without the Read rule.
// The mission's own arguments end with the variadic flag, so the gate tools go after them.
export function flowLaunchArgs(missionsDir, mission, missionOptions) {
  const own = mission && missionOptions ? missionArgs({ mission, ...missionOptions }) : REPORT_LAUNCH_ARGS;
  return [...own, shellQuote('Bash(claudar-gate:*)'), shellQuote(`Read(/${missionsDir}/**)`)];
}

// `continue <plan folder>` then `Report to:`, and nothing else: the owner does not want to be asked
// for these, so any further line makes it a request like another.
const isPlanStep = (folder, prompt) => {
  const [first, second, ...rest] = String(prompt ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
  const planRoot = /^continue (\/.+?)\/docs\/superpowers\/plans\/[^/\s]+\/?$/.exec(first ?? '')?.[1];
  return !!planRoot && !rest.length && resolvePath(planRoot) === resolvePath(folder) && /^Report to: .{1,80}$/.test(second ?? '');
};

const FLOW_NOTE = 'this repo has a flow: start_work(repo, request) runs its gates';

const clip = (text, max) => {
  const t = String(text ?? '').trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
};

// One line per field: the block is read line by line.
const oneLine = (text) => String(text ?? '').replace(/\s+/g, ' ').replace(/\p{Cc}/gu, '').trim();

const questionNews = (title, sessionId, { toolUseId, questions }) => {
  const block = (isDescribed) => [
    `${oneLine(title)} pose une question (id ${sessionId}, toolUseId ${toolUseId})`,
    ...questions.flatMap((q) => [
      `  ${q.header ? `[${oneLine(q.header)}] ` : ''}${oneLine(q.text)} (${q.multiSelect ? 'plusieurs choix' : 'un seul choix'})`,
      ...q.options.map((label, i) => {
        const description = isDescribed ? oneLine(q.descriptions?.[i]) : '';
        return `  ${i + 1}. ${oneLine(label)}${description ? ` : ${clip(description, DESCRIPTION_CHARS)}` : ''}`;
      }),
    ]),
  ].join('\n');
  // Every question takes an answer: descriptions go before any question is cut off.
  const full = block(true);
  return clip(full.length > QUESTION_CHARS ? block(false) : full, QUESTION_CHARS);
};

// Quoted line by line: a report is the child's account and must not read as Claudar's own news.
const reportNews = ({ title, sessionId, text, isClosed, reason, hasLeftPane }) => {
  const fate = isClosed ? "elle s'est fermée" : hasLeftPane ? reason : `elle reste ouverte : ${reason}`;
  return [
    `Rapport de ${oneLine(title)} (id ${sessionId}), ${fate} :`,
    ...text.split(/\r\n|[\r\n\u2028\u2029]/).map((line) => `  > ${line.replace(/\t/g, ' ').replace(/\p{Cc}/gu, '')}`),
  ].join('\n');
};

export const TOOLS = [
  { name: 'list_sessions', description: 'The sessions started under you: id, title, repo, status, last activity. Sessions the developer runs elsewhere are not yours and are not listed.', inputSchema: { type: 'object', properties: {} } },
  { name: 'read_session', description: 'The last prompts and replies of one of your sessions (text only, 600 characters each), newest last.', inputSchema: { type: 'object', properties: { id: { type: 'string' }, limit: { type: 'number', description: 'How many turns, 6 by default, 20 at most' } }, required: ['id'] } },
  { name: 'answer_question', description: 'Answer the question one of your sessions is asking, with the id and toolUseId of the [claudar] message. One answer per question, in order: either choices (option numbers) or text (your own answer, one line).', inputSchema: { type: 'object', properties: { id: { type: 'string' }, toolUseId: { type: 'string' }, answers: { type: 'array', items: { type: 'object', properties: { choices: { type: 'array', items: { type: 'number' } }, text: { type: 'string' } } } } }, required: ['id', 'toolUseId', 'answers'] } },
  { name: 'session_changes', description: 'The files one of your sessions changed in its repo, with added and removed line counts.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  { name: 'proposals', description: 'Your session starts: the ones waiting for the developer and what became of the others.', inputSchema: { type: 'object', properties: {} } },
  { name: 'close_session', description: 'Close one of your sessions once it has ended its step. Refused while it works, waits or has background work, after a report left it open, or with uncommitted changes in its folder, an unsent draft in its prompt or other panes in its tab.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  { name: 'start_session', description: 'Start a new session under you, with a first prompt. It opens at once. `repo` is a folder name looked up under your own directory first, then in the workspace; leave it out to start in your own directory. The next step of a plan (`continue <folder>` then `Report to:`) waits while a session is still open in that folder, then starts by itself.', inputSchema: { type: 'object', properties: { repo: { type: 'string' }, prompt: { type: 'string' }, title: { type: 'string' }, mission: { type: 'string', enum: MISSION_NAMES, description: MISSION_DESCRIPTION }, hasConnectors: { type: 'boolean' } }, required: ['prompt', 'mission'] } },
  { name: 'backlog', description: "The developer's backlog, the one Claudar shows in its header. `action`: `list` (open tasks; `isAll` for the done ones too, `repo` to filter), `add` (`title`, optional `note`, `repo`, `ticketUrl`), `done` (`id`), `link` (`id`, `ticketUrl`). It replaces the `claudar-backlog` skill. List before adding: add only what no task covers.", inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['list', 'add', 'done', 'link'] }, id: { type: 'string' }, title: { type: 'string' }, note: { type: 'string' }, repo: { type: 'string' }, ticketUrl: { type: 'string' }, isAll: { type: 'boolean' } }, required: ['action'] } },
  { name: 'remember', description: 'Keep a note for later: 300 characters, 6000 in all. `replaces` removes the notes it supersedes.', inputSchema: { type: 'object', properties: { text: { type: 'string' }, replaces: { type: 'array', items: { type: 'string' } } }, required: ['text'] } },
  { name: 'recall', description: 'Your notes and the headlines of the last reports; with sessionId, that report in full.', inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } } } },
  { name: 'repo_flow', description: 'Whether a repo has a flow of its own (`hasFlow`), with its merge policy and gates. Ask it for the repo of a request before any plan: with a flow, the work goes through `start_work`.', inputSchema: { type: 'object', properties: { repo: { type: 'string' } }, required: ['repo'] } },
  { name: 'start_work', description: 'Run a request through the flow of a repo, up to an open pull request, then the merge policy of the flow: `auto` merges it from the session, `ask` (default) puts a Merge card in front of the developer, `never` leaves it to people on the forge. You never merge: Claudar opens each session itself and you get `Flow <id>` lines. `request` is what the developer asked, in their words.', inputSchema: { type: 'object', properties: { repo: { type: 'string' }, request: { type: 'string' } }, required: ['repo', 'request'] } },
  { name: 'work_status', description: 'The gates of one of your works, their states and verdicts; a per-lot gate is listed once per lot (`lot`), a work gate has `lot: null`.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  { name: 'retry_gate', description: "Try a held gate (failed twice) again, once the cause of the failure is settled. The merge gate is the developer's: it is refused.", inputSchema: { type: 'object', properties: { id: { type: 'string' }, gate: { type: 'string' } }, required: ['id', 'gate'] } },
  { name: 'stop_work', description: 'Stop one of your works for good, when the developer asks: Claudar opens nothing more for it.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
];

const OUTCOME = { sent: 'envoyée telle quelle', edited: 'modifiée puis envoyée', dropped: 'ignorée' };
const refusal = (code, message) => Object.assign(new Error(message), { code });
const unknown = (id) => Object.assign(new Error(`unknown session ${id}`), { code: 'unknown_session' });
const newId = (prefix, at) => `${prefix}${at.toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// The single master of earlier versions becomes the first of the list; it had no sessions of its own.
export function migrateOrchestrators(state) {
  state.orchestrators ??= [];
  if (state.orchestrator) {
    if (state.orchestrator.pane && !state.orchestrators.some((o) => o.pane === state.orchestrator.pane)) {
      state.orchestrators.push({ id: 'o1', label: 'Orchestrateur', children: [], ...state.orchestrator });
    }
    delete state.orchestrator;
  }
  delete state.followed;
  for (const o of state.orchestrators) o.children ??= [];
  return state.orchestrators;
}

export function createOrchestrator({ rows, entriesOf, changesOf, startSession, closeSession, isDirty, isAlone, read, deliver, answerQuestion, folderOf, state, save, now = Date.now, launchesOf = () => [], bornAt = () => null, namesOf = () => new Map(), isBusy = () => false, warn = console.warn, statusFiles = null, hasAgent = async () => false, backlog = null, onBacklogChange = () => {}, loadFlow = null }) {
  // Earlier versions also kept cards holding a message for an open session.
  state.proposals = (state.proposals ?? []).filter((p) => ['start', 'trust', 'gate'].includes(p.kind));
  // A launch cut by a restart may or may not have happened: back to a card, never retried.
  for (const p of state.proposals.filter((x) => x.status === 'sending')) {
    p.status = 'open';
    delete p.isWaitingTurn;
  }
  migrateOrchestrators(state);
  const lastFlush = new Map();
  const createdAt = now();
  const flushing = new Set();
  const deliveryErrors = new Set();
  const seenLive = new Set();
  const listeners = new Set();
  // A launch holds its folder before it has a pane, a row or a child.
  const launching = new Set();
  let flow = null;
  // A flow file that cannot be read is the flow's own refusal to give later: the start goes on.
  const ownFlowOf = (repo, repoDir) => {
    try {
      const loaded = loadFlow?.({ repo, repoDir, trusted: state.trustedFlows ?? {} });
      return loaded?.hasOwnLayer === true ? loaded : null;
    } catch { return null; }
  };
  const hasOwnFlow = (repo, repoDir) => ownFlowOf(repo, repoDir) !== null;
  // Never in `state`: a restart in the middle of a start must not hide the closed block for good.
  const starting = new Map();
  const changed = () => { save(); for (const fn of listeners) fn(); };

  const orchestratorOf = (oid) => {
    const o = state.orchestrators.find((x) => x.id === oid);
    if (!o) throw Object.assign(new Error(`unknown orchestrator ${oid}`), { code: 'unknown_orchestrator' });
    return o;
  };
  const ownerOf = (sessionId) => state.orchestrators.find((o) => o.children.some((c) => c.sessionId === sessionId)) ?? null;
  const childRows = (o) => rows().filter((r) => r.sessionId && o.children.some((c) => c.sessionId === r.sessionId || (!c.sessionId && c.pane === r.pane)));
  const rowOf = (o, id) => childRows(o).find((x) => x.sessionId === id) ?? (() => { throw unknown(id); })();
  const titleOf = (r) => r.label || r.title;

  const tools = {
    list_sessions: (o) => {
      const names = namesOf();
      const held = [...names.values()];
      return {
        sessions: childRows(o).map((r) => {
          const name = names.get(r.sessionId) ?? null;
          return { id: r.sessionId, name, isNameShared: !!name && held.filter((n) => n === name).length > 1, title: titleOf(r), contextTitle: r.contextTitle ?? null, repo: basename(r.cwd ?? ''), status: r.status, lastActivityAt: r.lastActivityAt ?? null };
        }),
      };
    },
    read_session: (o, { id, limit }) => {
      const r = rowOf(o, id);
      const n = Math.max(1, Math.min(READ_LIMIT, Number(limit) || READ_DEFAULT));
      const turns = entriesOf(id).filter((e) => e.kind === 'prompt' || e.kind === 'reply' || e.kind === 'question').slice(-n)
        .map((e) => ({ kind: e.kind, at: e.at ?? null, text: clip(e.text ?? e.questions?.map((q) => q.text).join(' / '), TEXT_CHARS) }));
      return { id, title: titleOf(r), status: r.status, turns };
    },
    answer_question: async (o, { id, toolUseId, answers }) => {
      const r = rowOf(o, id);
      const question = pendingQuestionOf(entriesOf(id));
      if (!question || question.toolUseId !== toolUseId) throw refusal('no_question', `no open question ${toolUseId} for session ${id}`);
      await answerQuestion(r.pane, question, answersFor(question, answers));
      flow?.questionAnswered(r.pane, 'orchestrator');
      return { isAnswered: true };
    },
    session_changes: async (o, { id }) => { rowOf(o, id); return changesOf(id); },
    proposals: (o) => ({ proposals: state.proposals.filter((p) => p.orchestratorId === o.id).slice(-40) }),
    start_session: async (o, { repo, prompt, title, mission, hasConnectors }) => {
      const name = String(repo ?? '');
      if (name && !/^\w[\w.-]*$/.test(name)) throw refusal('repo', 'repo');
      const ownDir = rows().find((r) => r.pane && r.pane === o.pane)?.cwd ?? null;
      const folder = name ? folderOf(name, ownDir) : ownDir;
      if (!folder) throw refusal('repo', name ? `no folder named ${name}` : 'no repo given and your own directory is unknown');
      // Under its own directory the launch is told the folder, never left to the workspace lookup.
      const isOwn = !!ownDir && (folder === ownDir || dirname(folder) === ownDir);
      if (!MISSION_NAMES.includes(mission)) throw refusal('mission', `mission is one of ${MISSION_NAMES.join(', ')}`);
      // One session writes per folder: a plan step waits while another one still holds it.
      const folderName = basename(folder);
      const isWaitingTurn = isPlanStep(folder, prompt) && isHeld(folderName);
      const id = add({ orchestratorId: o.id, kind: 'start', repo: name || basename(folder), ...(isOwn && { cwd: folder }), title: clip(title, 80) || null, mission, hasConnectors: hasConnectors === true, text: String(prompt ?? ''), why: `Nouvelle session dans ${name || basename(folder)}`, status: isWaitingTurn ? 'open' : 'sending', ...(isWaitingTurn && { isWaitingTurn, folderName }) });
      if (!isWaitingTurn) {
        const own = state.proposals.find((p) => p.id === id);
        await send(own, String(prompt ?? ''));
        // It opened it itself: the tool's answer already says so.
        own.isReported = true;
      }
      const hasFlow = !isPlanStep(folder, prompt) && hasOwnFlow(name || basename(folder), folder);
      return { id, isStarted: !isWaitingTurn, ...(hasFlow && { flow: FLOW_NOTE }) };
    },
    close_session: async (o, { id }) => {
      const r = rowOf(o, id);
      await assertCloseable(o, r);
      const code = await closeSession(id);
      if (code) throw refusal(code, `session ${id}: ${code}`);
      o.children = o.children.filter((c) => c.sessionId !== id);
      reportSettled(id, { isClosed: true });
      changed();
      return { isClosed: true };
    },
    backlog: (o, { action, id, title, note, repo, ticketUrl, isAll }) => {
      if (!backlog) throw refusal('backlog', 'the backlog is not available');
      const taskLine = (t) => ({ id: t.id, status: t.status, repo: t.repo, title: t.title, ticketUrl: t.ticket?.url ?? null });
      const found = (task) => {
        if (!task) throw refusal('unknown_task', `no task ${id} in the backlog`);
        onBacklogChange();
        return { task: taskLine(task) };
      };
      if (action === 'list') {
        const { isAvailable, tasks } = backlog.list();
        if (!isAvailable) throw refusal('backlog', 'backlog.json cannot be read: tell the developer');
        return { tasks: tasks.filter((t) => (isAll || t.status === 'open') && (!repo || t.repo === repo)).map(taskLine) };
      }
      if (action === 'add') {
        const task = backlog.add({ title, note, repo, ticketUrl });
        onBacklogChange();
        return { task: taskLine(task) };
      }
      if (action === 'done') return found(backlog.update(String(id ?? ''), { status: 'done' }));
      if (action === 'link') return found(backlog.update(String(id ?? ''), { ticketUrl }));
      throw refusal('action', 'action is one of list, add, done, link');
    },
    remember: (o, { text, replaces }) => {
      const body = typeof text === 'string' ? text.trim() : '';
      if (!body || body.length > NOTE_CHARS) throw refusal('note', `a note is 1 to ${NOTE_CHARS} characters`);
      const replaced = new Set([].concat(replaces ?? []));
      const kept = (o.memory ?? []).filter((n) => !replaced.has(n.id));
      if (kept.reduce((sum, n) => sum + n.text.length, body.length) > MEMORY_CHARS) throw refusal('memory_full', `notes hold ${MEMORY_CHARS} characters in all: name the ones to drop in replaces`);
      const id = newId('n', now());
      o.memory = [...kept, { id, text: body }];
      changed();
      return { id };
    },
    recall: (o, { sessionId }) => {
      const reports = o.reports ?? [];
      if (sessionId) {
        const found = reports.findLast((r) => r.sessionId === sessionId);
        if (!found) throw unknown(sessionId);
        return { report: found.text };
      }
      return {
        notes: o.memory ?? [],
        reports: reports.slice(-RECALL_REPORTS).map((r) => ({ sessionId: r.sessionId, title: r.title, headline: r.text.slice(0, HEADLINE_CHARS) })),
      };
    },
    repo_flow: (o, { repo }) => {
      const name = String(repo ?? '');
      if (!/^\w[\w.-]*$/.test(name)) throw refusal('repo', 'repo');
      const ownDir = rows().find((r) => r.pane && r.pane === o.pane)?.cwd ?? null;
      const folder = folderOf(name, ownDir);
      if (!folder) throw refusal('repo', `no folder named ${name}`);
      const loaded = ownFlowOf(name, folder);
      if (!loaded || loaded.errors?.length) return { hasFlow: false };
      return { hasFlow: true, merge: loaded.flow.merge ?? 'ask', gates: Object.keys(loaded.flow.gates), note: FLOW_NOTE.replace('this repo has a flow: ', '') };
    },
    start_work: (o, { repo, request }) => flow.startWork(o.id, { repo, request }),
    work_status: (o, { id }) => flow.status(o.id, id),
    retry_gate: (o, { id, gate }) => flow.retry(o.id, id, gate),
    stop_work: (o, { id }) => flow.stop(o.id, id),
  };

  // Held by a live session, or by one started whose transcript is not there yet.
  const isHeld = (folder, ignored = new Set()) => rows().some((r) => r.pane && !ignored.has(r.pane) && basename(r.cwd ?? '') === folder)
    || state.orchestrators.some((o) => o.children.some((c) => !c.sessionId && (c.folder ?? c.repo) === folder))
    || [...launching].some((l) => l.folder === folder);

  function add(fields) {
    const proposal = { id: newId('p', now()), at: new Date(now()).toISOString(), status: 'open', ...fields };
    state.proposals = [...state.proposals, proposal].slice(-200);
    changed();
    return proposal.id;
  }

  // A session started under an orchestrator: known by its pane until its transcript gives the id.
  async function startUnder(oid, { repo, prompt, title, mission, hasConnectors = false, cwd, isFlow, args }) {
    const o = orchestratorOf(oid);
    const launch = { folder: cwd ? basename(cwd) : repo };
    launching.add(launch);
    try {
      // A flow session comes with its own arguments and folder; any other loads what its mission says.
      const loaded = args ? { args } : { mission, hasConnectors };
      const started = await startSession(repo, `${prompt}\n\n${REPORT_BRIEF}`, title, { ...loaded, ...(cwd && { cwd }) });
      if (started?.pane) {
        o.children = [...o.children, { pane: started.pane, repo, ...(launch.folder !== repo && { folder: launch.folder }), ...(isFlow && { isFlow }), ...loaded, sessionId: null, startedAt: new Date(now()).toISOString(), ...(started.isWaiting && { isHeld: true }) }];
        changed();
      }
      return started;
    } finally {
      launching.delete(launch);
    }
  }

  const dropCard = (id) => {
    const card = state.proposals.find((p) => p.id === id && p.status === 'open');
    if (!card) return;
    Object.assign(card, { status: 'dropped', resolvedAt: new Date(now()).toISOString(), isReported: true });
    changed();
  };

  // Kept past the cap: a flow tells such a line once.
  function tell(oid, text) {
    const owner = state.orchestrators.find((o) => o.id === oid);
    if (!owner) return;
    owner.news = [...(owner.news ?? []), { text, isKept: true }];
    save();
  }

  // A session that never got its id would hold its folder for good.
  function release(oid, pane) {
    const o = state.orchestrators.find((x) => x.id === oid);
    if (!o?.children.some((c) => !c.sessionId && c.pane === pane)) return;
    o.children = o.children.filter((c) => c.sessionId || c.pane !== pane);
    changed();
  }

  const nameOf = (oid) => {
    const o = orchestratorOf(oid);
    return namesOf().get(o.sessionId) ?? o.label;
  };

  function register(fields) {
    const n = state.orchestrators.reduce((max, o) => Math.max(max, Number(String(o.id).slice(1)) || 0), 0) + 1;
    const o = { id: `o${n}`, label: fields.label || `Orchestrateur ${n}`, pane: fields.pane, sessionId: null, startedAt: new Date(now()).toISOString(), children: [] };
    state.orchestrators = [...state.orchestrators, o];
    changed();
    return o;
  }

  const retiredOwnerOf = (sessionId) => state.retiredOrchestrators?.find((r) => r.children?.some((c) => c.sessionId === sessionId)) ?? null;

  function report(sessionId, text) {
    const o = ownerOf(sessionId) ?? retiredOwnerOf(sessionId);
    if (!o || o.isDetected) throw refusal('not_child', 'only a session an orchestrator started may report');
    const body = typeof text === 'string' ? text.trim() : '';
    if (!body || body.length > REPORT_CHARS) throw refusal('report', `a report is 1 to ${REPORT_CHARS} characters`);
    const row = childRows(o).find((r) => r.sessionId === sessionId);
    const title = (row && titleOf(row)) || o.history?.find((h) => h.sessionId === sessionId)?.title || sessionId;
    const child = o.children.find((c) => c.sessionId === sessionId);
    child.reportedAt ??= new Date(now()).toISOString();
    const id = newId('r', now());
    const others = (o.reports ?? []).filter((x) => x.sessionId !== sessionId || x.isDelivered);
    o.reports = [...others, { id, sessionId, title, ...(child.isFlow && { isFlow: true }), at: new Date(now()).toISOString(), text: body, isSettled: false, isDelivered: false }].slice(-REPORTS_MAX);
    changed();
    return { id, since: child.reportedAt };
  }

  const hasReport = (sessionId) => !!ownerOf(sessionId)?.reports?.some((x) => x.sessionId === sessionId);

  const isOwned = (sessionId) => {
    const o = ownerOf(sessionId);
    return !!o && !o.isDetected;
  };

  // What a session was launched with, to bring it back with the same.
  const argsOf = (sessionId) => launchedOf(sessionId)?.args;

  // The record of a sub-session, kept after it is closed or its orchestrator removed.
  const launchedOf = (sessionId) => {
    for (const o of [...state.orchestrators.filter((x) => !x.isDetected), ...(state.retiredOrchestrators ?? [])]) {
      const record = o.children?.find((c) => c.sessionId === sessionId) ?? o.history?.find((h) => h.sessionId === sessionId);
      if (record) return record;
    }
    return null;
  };
  const isLaunched = (sessionId) => launchedOf(sessionId) !== null;

  // What a resume of this session must load again. One started before missions were recorded loads everything.
  const missionOf = (sessionId) => {
    const child = launchedOf(sessionId);
    return child?.mission ? { mission: child.mission, hasConnectors: child.hasConnectors === true } : { mission: 'full', hasConnectors: false };
  };

  // A report leaves for its orchestrator once the fate of its session is known.
  function reportSettled(sessionId, { isClosed, reason, hasLeftPane }) {
    for (const o of [...state.orchestrators, ...(state.retiredOrchestrators ?? [])]) {
      const pending = o.reports?.find((x) => x.sessionId === sessionId && !x.isSettled);
      if (!pending) continue;
      Object.assign(pending, { isSettled: true, isClosed, reason, hasLeftPane });
      if (isClosed && o.children) o.children = o.children.filter((c) => c.sessionId !== sessionId);
      changed();
    }
  }

  // Registered but its tab not listed yet: not to be shown as closed.
  const markStarting = (oid) => {
    // The pane held before the start (a session being replaced) is not the one awaited.
    starting.set(oid, { until: now() + STARTING_MS, stalePane: orchestratorOf(oid).pane });
    changed();
  };
  // Held until the check below, or the page would show it closed in between.
  const isStarting = (oid) => starting.has(oid);
  const endStarting = (oid) => { if (starting.delete(oid)) changed(); };

  function endListedStarts(current) {
    const listed = new Set(current.map((r) => r.pane).filter(Boolean));
    for (const o of state.orchestrators) if (listed.has(o.pane) && o.pane !== starting.get(o.id)?.stalePane) endStarting(o.id);
  }

  // Held on a startup dialog it has no row, yet its tab is open: only herdr tells.
  async function expireStarting() {
    for (const [oid, mark] of starting) {
      if (now() < mark.until) continue;
      const pane = state.orchestrators.find((o) => o.id === oid)?.pane;
      let isThere = false;
      if (pane && pane !== mark.stalePane) {
        try { isThere = await hasAgent(pane); } catch { continue; }
      }
      // Ended, set again or moved to another pane while herdr answered.
      if (starting.get(oid) !== mark || state.orchestrators.find((o) => o.id === oid)?.pane !== pane) continue;
      if (isThere) mark.until = now() + STARTING_MS;
      else endStarting(oid);
    }
  }

  // What keeps a session open: work in flight, unsaved changes, a half-typed prompt, a shared tab.
  async function assertCloseable(o, r) {
    const id = r.sessionId;
    if (!AT_REST.has(r.status)) throw refusal('busy', `session ${id} is still working or waiting`);
    if (hasBackgroundWork(r)) throw refusal('background_work', `session ${id} has background work running`);
    if (o.reports?.findLast((x) => x.sessionId === id)?.isClosed === false) throw refusal('left_open', `the report of session ${id} left it open`);
    const prove = (check, what) => check.catch(() => { throw refusal('unreadable', `cannot read ${what} of session ${id}`); });
    if (await prove(isUncommitted(isDirty, r.cwd), 'the changes')) throw refusal('uncommitted', `uncommitted changes in ${r.cwd}`);
    if (hasUnsentDraft(await prove(read(r.pane), 'the prompt'))) throw refusal('draft', `session ${id} has an unsent draft in its prompt`);
    if (!await prove(isAlone(r.pane), 'the tab')) throw refusal('shared_tab', `the tab of session ${id} holds other panes`);
  }

  // Rows alone cannot tell a closed tab from a herdr that answered late: herdr must list no Claude in the pane.
  // A sub-session that fails the closing checks stays open; all of them stay with the retired orchestrator,
  // so resuming it brings them back.
  async function closeAbandoned() {
    if (!rows().length) return;
    for (const o of [...state.orchestrators]) {
      if (o.isDetected || !o.pane || starting.has(o.id) || rows().some((r) => r.pane === o.pane)) continue;
      try { if (await hasAgent(o.pane)) continue; } catch { continue; }
      if (o.pane !== state.orchestrators.find((x) => x.id === o.id)?.pane) continue;
      const children = o.children.filter((c) => c.sessionId);
      forget(o.id);
      for (const c of children) {
        const r = rows().find((x) => x.sessionId === c.sessionId && x.pane);
        if (!r) continue;
        try {
          await assertCloseable(o, r);
          const code = await closeSession(c.sessionId);
          if (code) throw refusal(code, code);
        } catch (error) {
          warn(`claudar: sub-session ${c.sessionId} left open: ${error.message}`);
        }
      }
      const retired = state.retiredOrchestrators?.find((x) => x.sessionId === o.sessionId);
      if (retired) { retired.children = children; changed(); }
    }
  }

  // Forgetting an orchestrator leaves its sessions running; closing its tab closes them (closeAbandoned).
  function forget(oid) {
    const { sessionId, label, isDetected, memory, reports, children } = orchestratorOf(oid);
    // A pane without its session id is not kept: herdr may give the pane to a stranger meanwhile.
    const known = children.filter((c) => c.sessionId);
    if (sessionId && !isDetected) state.retiredOrchestrators = [...(state.retiredOrchestrators ?? []), { sessionId, label, memory, reports, children: known }].slice(-20);
    state.orchestrators = state.orchestrators.filter((o) => o.id !== oid);
    // The next orchestrator may take this id: none of these is news for it.
    for (const p of state.proposals.filter((x) => x.orchestratorId === oid)) {
      if (p.status === 'open') Object.assign(p, { status: 'dropped', resolvedAt: new Date(now()).toISOString() });
      p.isReported = true;
    }
    statusFiles?.forget(oid);
    starting.delete(oid);
    changed();
  }

  function promote(sessionId) {
    const o = state.orchestrators.find((x) => x.sessionId === sessionId && x.isDetected);
    if (!o) return null;
    delete o.isDetected;
    changed();
    return o;
  }

  function demote(oid) {
    orchestratorOf(oid).isDetected = true;
    changed();
  }

  // /clear gives a sub-session a new id: its place under the orchestrator follows it.
  function moveSession(from, to) {
    let hasMoved = false;
    const rename = (list) => {
      const kept = list.filter((x) => !(from.includes(x.sessionId) && list.some((y) => y.sessionId === to)));
      for (const x of kept) if (from.includes(x.sessionId)) { x.sessionId = to; hasMoved = true; }
      return kept;
    };
    for (const o of [...state.orchestrators, ...(state.retiredOrchestrators ?? [])]) {
      if (o.children) o.children = rename(o.children);
      if (o.history) o.history = rename(o.history);
      if (o.reports) o.reports = rename(o.reports);
    }
    if (hasMoved) changed();
    return hasMoved;
  }

  // The orchestrator a session belongs to, taken back if it was removed; null for any other session.
  function adopt(sessionId) {
    const known = state.orchestrators.find((o) => o.sessionId === sessionId && !o.isDetected);
    if (known) return known;
    const retired = state.retiredOrchestrators?.find((r) => r.sessionId === sessionId);
    if (!retired) return null;
    state.retiredOrchestrators = state.retiredOrchestrators.filter((r) => r !== retired);
    const o = register({ label: retired.label, pane: null });
    Object.assign(o, { sessionId, memory: retired.memory, reports: retired.reports, children: retired.children ?? [] });
    changed();
    return o;
  }

  // Out of the open list while it leaves: no card to click a second time.
  async function send(p, final) {
    p.status = 'sending';
    // One automatic try: after a failure the card is the developer's.
    delete p.isWaitingTurn;
    changed();
    const owner = state.orchestrators.find((o) => o.id === p.orchestratorId);
    try {
      const started = await startUnder(p.orchestratorId, { repo: p.repo, prompt: final, title: p.title, mission: p.mission, hasConnectors: p.hasConnectors, cwd: p.cwd });
      if (started?.isWaiting) p.isWaiting = true;
    } catch (error) {
      // With its orchestrator gone the card would reopen under whoever takes the id next.
      if (owner && !state.orchestrators.includes(owner)) Object.assign(p, { status: 'dropped', resolvedAt: new Date(now()).toISOString(), isReported: true });
      else p.status = 'open';
      changed();
      throw error;
    }
    p.status = final === p.text ? 'sent' : 'edited';
    p.sentText = final;
    p.resolvedAt = new Date(now()).toISOString();
    p.isReported = !state.orchestrators.includes(owner);
    changed();
  }

  // the developer's answer to a waiting start: send it as is, send their edit, or drop it.
  async function resolve(id, { action, text }) {
    const p = state.proposals.find((x) => x.id === id);
    if (!p || p.status !== 'open') throw Object.assign(new Error('not open'), { code: 'not_open', status: 400 });
    if (p.kind === 'trust' || p.kind === 'gate') {
      flow.resolveCard(p, action);
      // Already reported: a card is no proposal of the orchestrator's.
      Object.assign(p, { status: action === 'drop' ? 'dropped' : 'sent', resolvedAt: new Date(now()).toISOString(), isReported: true });
      changed();
      return p;
    }
    if (action === 'drop') p.status = 'dropped';
    else if (action === 'send') {
      await send(p, typeof text === 'string' && text.trim() ? text : p.text);
      return p;
    } else throw Object.assign(new Error('action'), { code: 'action' });
    p.resolvedAt = new Date(now()).toISOString();
    p.isReported = false;
    changed();
    return p;
  }

  // Panes become session ids once Claude Code writes its transcript.
  function attach(current) {
    let isChanged = false;
    const idOfPane = new Map(current.filter((r) => r.pane && r.sessionId).map((r) => [r.pane, r.sessionId]));
    for (const o of state.orchestrators) {
      const own = o.sessionId && current.find((r) => r.pane && r.sessionId === o.sessionId);
      // herdr reuses pane ids: a new session id in the pane is followed only while it stayed open (/clear).
      if (!current.some((r) => r.pane && r.pane === o.pane)) seenLive.delete(o.id);
      if (own) {
        if (o.pane !== own.pane) { o.pane = own.pane; isChanged = true; }
        seenLive.add(o.id);
      } else if (idOfPane.has(o.pane)) {
        if (!o.sessionId || seenLive.has(o.id)) { o.sessionId = idOfPane.get(o.pane); seenLive.add(o.id); }
        else o.pane = null;
        isChanged = true;
      }
      for (const c of o.children) if (!c.sessionId && idOfPane.has(c.pane)) { c.sessionId = idOfPane.get(c.pane); isChanged = true; }
    }
    if (keepHistory(current)) isChanged = true;
    if (isChanged) changed();
  }

  // What each orchestrator ran, kept after a session is closed: its spend still counts.
  function keepHistory(current) {
    if (!current.length) return false;
    let isChanged = false;
    const live = new Map(current.filter((r) => r.pane && r.sessionId).map((r) => [r.sessionId, r]));
    for (const o of state.orchestrators) {
      o.history ??= [];
      for (const c of o.children) {
        if (!c.sessionId || o.history.some((h) => h.sessionId === c.sessionId)) continue;
        const row = live.get(c.sessionId);
        o.history = [...o.history, { sessionId: c.sessionId, repo: c.repo ?? basename(row?.cwd ?? ''), title: row ? titleOf(row) : null, startedAt: c.startedAt ?? new Date(now()).toISOString(), closedAt: null, ...(c.mission && { mission: c.mission, hasConnectors: c.hasConnectors === true }), ...(c.args && { args: c.args }) }].slice(-HISTORY_MAX);
        isChanged = true;
      }
      for (const h of o.history) {
        const row = live.get(h.sessionId);
        if (row && (h.closedAt || h.title !== titleOf(row))) { h.title = titleOf(row); h.closedAt = null; isChanged = true; }
        else if (!row && !h.closedAt) { h.closedAt = new Date(now()).toISOString(); isChanged = true; }
      }
    }
    return isChanged;
  }

  // A session that starts others with its own rules is their orchestrator on screen only: it gets
  // no tools, no news and no proposals.
  function detect(current) {
    const masters = new Set(state.orchestrators.filter((o) => !o.isDetected).map((o) => o.pane));
    let isChanged = false;
    for (const parent of current) {
      if (!parent.pane || !parent.sessionId || masters.has(parent.pane)) continue;
      const launches = launchesOf(parent.sessionId);
      if (!launches.length) continue;
      let o = state.orchestrators.find((x) => x.sessionId === parent.sessionId);
      const taken = new Set(state.orchestrators.flatMap((x) => [x.sessionId, ...x.children.map((c) => c.sessionId), ...(x.history ?? []).map((h) => h.sessionId)]));
      const candidates = current.filter((r) => r.pane && r.sessionId && r.sessionId !== parent.sessionId && !taken.has(r.sessionId) && !masters.has(r.pane));
      const found = childrenOf(launches, candidates, bornAt);
      if (!found.length) continue;
      if (!o) {
        o = register({ label: titleOf(parent), pane: parent.pane });
        Object.assign(o, { sessionId: parent.sessionId, isDetected: true });
      }
      o.children = [...o.children, ...found.map((r) => ({ pane: r.pane, sessionId: r.sessionId, repo: basename(r.cwd ?? ''), startedAt: new Date(now()).toISOString() }))];
      isChanged = true;
    }
    if (isChanged) changed();
  }

  const isChild = (sessionId) => state.orchestrators.some((o) => [...o.children, ...(o.history ?? [])].some((c) => c.sessionId === sessionId));

  // A sub-session at work, or one being opened: its orchestrator is not reopened under it.
  const hasWorkingChild = (sessionId) => {
    const o = state.orchestrators.find((x) => x.sessionId === sessionId && !x.isDetected);
    return Boolean(o) && (childRows(o).some((r) => r.status === 'working') || state.proposals.some((p) => p.orchestratorId === o.id && p.status === 'sending'));
  };

  // The sessions whose spend counts with this one: what an orchestrator ran.
  const familyOf = (sessionId) => (state.orchestrators.find((o) => o.sessionId && o.sessionId === sessionId)?.history ?? []).map((h) => h.sessionId);

  // Status transitions from the hub's rows: news for each orchestrator about its own sessions. The
  // last status and the news are kept in the state: a turn that ends while Claudar is down still counts.
  function observe(current) {
    attach(current);
    detect(current);
    endListedStarts(current);
    if (!current.length) return;
    const byId = byIdOf(current);
    let isChanged = false;
    for (const o of state.orchestrators) {
      if (o.isDetected) continue;
      const seen = {};
      const asked = {};
      const lines = [];
      for (const { sessionId, isFlow } of o.children) {
        if (!sessionId) continue;
        const r = byId.get(sessionId);
        const before = o.seen?.[sessionId];
        const status = r && !isPassing(r.status) ? r.status : before;
        // A closed tab keeps no status: its resume must not read as the end of a turn it left in the middle.
        if (status && r?.pane) seen[sessionId] = status;
        if (o.asked?.[sessionId]) asked[sessionId] = o.asked[sessionId];
        if (!r) continue;
        const question = r.status === 'blocked' ? pendingQuestionOf(entriesOf(sessionId)) : null;
        if (isFlow && !question && asked[sessionId]) flow?.questionAnswered(r.pane, 'developer');
        // A second question can follow without the session ever leaving `blocked`.
        const isNewQuestion = !!question && asked[sessionId] !== question.toolUseId;
        if (!isNewQuestion && (question || !before || before === status)) continue;
        if (isNewQuestion) {
          asked[sessionId] = question.toolUseId;
          if (isFlow) flow?.questionAsked(r.pane, { text: question.questions.map((q) => q.text).join(' / ') });
          lines.push({ text: questionNews(titleOf(r), sessionId, question), sessionId, toolUseId: question.toolUseId });
        } else if (before === 'working' && AT_REST.has(status)) {
          // Claudar follows a flow's sessions itself: a finished turn needs nothing from the orchestrator.
          if (isFlow) {
            if (!hasBackgroundWork(r)) flow?.turnEnded(r.pane);
            continue;
          }
          // Its report is the news of this turn.
          if (o.reports?.some((x) => x.sessionId === sessionId && !x.isSettled)) continue;
          const reply = entriesOf(sessionId).filter((e) => e.kind === 'reply').at(-1)?.text;
          lines.push({ text: `${oneLine(titleOf(r))} a fini son tour${reply ? ` : « ${clip(oneLine(reply), NEWS_CHARS)} »` : '.'}` });
        } else if (status === 'blocked') lines.push({ text: `${oneLine(titleOf(r))} t'attend sur une permission ou un dialogue : c'est au développeur de répondre.`, sessionId, isPermission: true });
      }
      for (const [key, next] of [['seen', seen], ['asked', asked]]) {
        if (JSON.stringify(next) !== JSON.stringify(o[key] ?? {})) { o[key] = next; isChanged = true; }
      }
      if (lines.length) {
        const all = [...(o.news ?? []), ...lines];
        // Never shortened under a delivery, which counts them from the start.
        o.news = flushing.has(o.id) ? all : trimmed(all);
        isChanged = true;
      }
      if (statusFiles?.sync(o, statusesOf(o, byId))) isChanged = true;
    }
    if (isChanged) save();
  }

  const byIdOf = (current) => new Map(current.filter((r) => r.sessionId).map((r) => [r.sessionId, r]));

  const statusesOf = (o, byId) => o.children.filter((c) => c.sessionId).map((c) => {
    const r = byId.get(c.sessionId);
    const isOpen = Boolean(r?.pane);
    const title = isOpen ? titleOf(r) : o.history?.find((h) => h.sessionId === c.sessionId)?.title;
    const closedAt = isOpen ? null : o.history?.find((h) => h.sessionId === c.sessionId)?.closedAt;
    return { sessionId: c.sessionId, title, repo: c.repo ?? basename(r?.cwd ?? ''), status: isOpen ? r.status : 'closed', closedAt };
  });

  // A launch reads the files at once: written before it, not at the next poll.
  const syncStatuses = (o) => {
    if (statusFiles?.sync(o, statusesOf(o, byIdOf(rows())))) save();
  };

  // An open question is told once: dropped, it would never come back.
  const trimmed = (all) => {
    const isKept = (entry) => !!entry.toolUseId || !!entry.isKept;
    const others = new Set(all.filter((entry) => !isKept(entry)).slice(-NEWS_MAX));
    return all.filter((entry) => isKept(entry) || others.has(entry));
  };

  async function startWaiting() {
    for (const p of state.proposals.filter((x) => x.isWaitingTurn)) {
      // A closed orchestrator starts nothing; no row of it also means herdr may not be read yet.
      const pane = state.orchestrators.find((o) => o.id === p.orchestratorId)?.pane;
      if (p.status !== 'open' || !rows().some((r) => r.pane && r.pane === pane) || isHeld(p.folderName)) continue;
      const owner = state.orchestrators.find((o) => o.id === p.orchestratorId);
      try {
        // A removed worktree would let the start fall back to a checkout nobody checked.
        if (!folderOf(p.repo)) {
          delete p.isWaitingTurn;
          changed();
          throw new Error('dossier introuvable');
        }
        await send(p, p.text);
        p.isReported = true;
        changed();
      } catch (error) {
        if (!state.orchestrators.includes(owner)) continue;
        owner.news = [...(owner.news ?? []), { text: `Le démarrage en attente dans ${p.repo} a échoué : ${clip(oneLine(error.message), NEWS_CHARS)}. Sa carte reste au développeur.` }];
        changed();
      }
    }
  }

  // A question answered meanwhile, or a permission line that turned out to be a question.
  const isStale = (entry, index, queue) => {
    if (entry.toolUseId) return pendingQuestionOf(entriesOf(entry.sessionId))?.toolUseId !== entry.toolUseId;
    return !!entry.isPermission && queue.slice(index + 1).some((later) => later.toolUseId && later.sessionId === entry.sessionId);
  };

  // Whole items, in order, until one does not fit.
  function compose(queue, reports, outcomes) {
    let text = NEWS_HEADER;
    let isFull = false;
    const add = (line) => {
      // A first item over the cap still leaves, or it would hold the others for good.
      isFull ||= text !== NEWS_HEADER && text.length + 1 + line.length > MESSAGE_CHARS;
      if (!isFull) text += `\n${line}`;
      return !isFull;
    };
    let count = 0;
    for (const [index, entry] of queue.entries()) {
      if (!isStale(entry, index, queue) && !add(`- ${entry.text}`)) break;
      count++;
    }
    const sentReports = reports.filter((r) => add(`- ${reportNews(r)}`));
    const sentOutcomes = outcomes.filter((p) => add(`- Ta proposition « ${clip(p.text, 80)} » : ${OUTCOME[p.status]}${p.status === 'edited' ? ` (« ${clip(p.sentText, 120)} »)` : ''}.`));
    return { text: text === NEWS_HEADER ? null : text, count, sentReports, sentOutcomes };
  }

  // One message per orchestrator every 20 s at most, with its news and the developer's answers since the last.
  async function tick() {
    if (starting.size) await expireStarting();
    await startWaiting();
    await closeAbandoned();
    // Not awaited: a launch takes long, and the news must not wait for it.
    flow?.advance().catch((error) => warn(`claudar: flows not advanced: ${error.message}`));
    for (const o of state.orchestrators) {
      // A resumed orchestrator has no pane until the launcher opens it.
      if (!o.pane || flushing.has(o.id) || now() - (lastFlush.get(o.id) ?? createdAt) < BATCH_MS) continue;
      const outcomes = state.proposals.filter((p) => p.orchestratorId === o.id && OUTCOME[p.status] && p.isReported === false);
      const reports = (o.reports ?? []).filter((x) => x.isSettled && !x.isDelivered && !(x.isFlow && x.isClosed));
      const queue = o.news ?? [];
      const { text, count, sentReports, sentOutcomes } = compose(queue, reports, outcomes);
      if (!text) {
        if (count) { o.news = o.news.slice(count); save(); }
        continue;
      }
      flushing.add(o.id);
      let delivered;
      try {
        delivered = await deliver(o, text);
      } catch (error) {
        const message = String(error?.message ?? error);
        if (!deliveryErrors.has(message)) warn(`claudar: orchestrator news not delivered: ${message}`);
        deliveryErrors.add(message);
        delivered = false;
      } finally {
        flushing.delete(o.id);
      }
      if (delivered === false) continue;
      // Lines that arrived while this one was being delivered wait for the next message.
      o.news = (o.news ?? []).slice(count);
      for (const p of sentOutcomes) p.isReported = true;
      for (const r of sentReports) r.isDelivered = true;
      lastFlush.set(o.id, now());
      changed();
    }
  }

  // The orchestrator's pane may hold another session: news go to its own, or to any while it is unknown.
  // Nothing while it holds prompts: held in the outbox, batches would pile up and go stale there.
  const deliveryTarget = (o, current) => {
    const target = current.find((r) => r.pane && r.pane === o.pane && r.sessionId && (!o.sessionId || r.sessionId === o.sessionId));
    // Still starting (`unknown`), the news would be typed into its shell.
    return target && target.status !== 'unknown' && !holdsPrompt(target.status) && !isBusy(target.sessionId) ? target : null;
  };

  async function call(name, args, oid) {
    const tool = tools[name];
    if (!tool) throw Object.assign(new Error(`unknown tool ${name}`), { code: 'unknown_tool' });
    return tool(orchestratorOf(oid), args ?? {});
  }

  return {
    call, resolve, observe, tick, deliveryTarget, report, reportSettled, isOwned, isLaunched, moveSession, argsOf, missionOf, register, forget, adopt, promote, demote, familyOf, isChild, hasWorkingChild, syncStatuses, markStarting, isStarting, endStarting,
    list: () => state.orchestrators,
    proposals: () => state.proposals,
    onChange: (fn) => listeners.add(fn),
    startUnder, addCard: add, dropCard, tell, release, nameOf, rows, folderOf, hasReport, hasAgent,
    // An orchestrator writes nothing: it does not hold the folder a flow session opens in.
    isHeld: (folder) => isHeld(folder, new Set(state.orchestrators.filter((o) => !o.isDetected).map((o) => o.pane))),
    setFlow: (engine) => { flow = engine; },
  };
}
