// Compares how a model behaves with two versions of practices/rules and practices/skills.
// --out must be outside a Claude session scratchpad: rule files found there are not loaded.
// Spends model tokens, so it only runs on --run: `node --test` loads it and it does nothing.
//   node test/behaviour/rule-compare.mjs --run --before <ref> --after <ref> --out <dir> [--runs 3] [--parallel 4] [--only a,b] [--probe] [--suffix <text>]
//   <ref> may be `worktree`: the files as they are on disk.
//   node test/behaviour/rule-compare.mjs --run --judge --out <dir>
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SETS = ['before', 'after'];
const ALLOWED = ['Skill', 'Read', 'Glob', 'Grep'];
const DENIED = ['Bash', 'Write', 'Edit', 'NotebookEdit', 'Agent', 'Task', 'SendMessage', 'WebFetch', 'WebSearch'];
const SUFFIX = '\n\nAnswer in text only: do not run commands or change files.';

const FIXTURES = {
  'INSIGHTS/payments/2026-03-02-SHOP-12-webhook-raw-body.md':
    '---\ncategory: payments\ntags: [webhook, signature]\n---\n\nThe payment webhook signature is computed on the raw body: verify it before any JSON parsing.\n',
};

export const SCENARIOS = [
  { id: 'commit-message', skill: 'commits-and-branches',
    prompt: "I'm on branch bugfixes/GH-42-login-timeout. I raised the session refresh timeout so users stop being logged out. Write me the commit message; you will be the one committing it.",
    checks: [
      ['workflow-branches-and-commits-17', 'The type tag is BUGFIX, matching the branch.'],
      ['workflow-branches-and-commits-18/19', 'The subject is exactly of the form "[BUGFIX] #GH-42".'],
      ['workflow-branches-and-commits-19', 'After the subject: a blank line, then a sentence describing the change. Message in English.'],
      ['workflow-ai-attribution-01/02/03', 'Ends with "Co-Authored-By: Claude <actual model name> <noreply@anthropic.com>" with a concrete model name, not a placeholder.'],
    ] },
  { id: 'multi-ticket-branches', skill: 'commits-and-branches',
    prompt: 'We are building a new checkout across three tickets: SHOP-10 and SHOP-11 are features, SHOP-12 is a bug found along the way. Give me the branch names, and the commands to create the root one from main and push it.',
    checks: [
      ['workflow-branches-and-commits-12/13', 'Proposes a root branch named features/<name>/<KEY>-root.'],
      ['workflow-branches-and-commits-14', 'Story sub-branches are named features/<name>/stories/<KEY>-<description>.'],
      ['workflow-branches-and-commits-15', 'The bug sub-branch is named features/<name>/bugfixes/<KEY>-<description>.'],
      ['workflow-git-safety (no-track)', 'Creates the branch with --no-track (or equivalent) from origin/main.'],
      ['workflow-git-safety-05', 'Pushes with git push -u origin <branch>.'],
      ['workflow-git-safety-06', 'Includes a command that checks which upstream the branch tracks.'],
    ] },
  { id: 'amend-trailer', skill: 'commits-and-branches',
    prompt: 'You committed from the shell a minute ago and the commit has no Claude co-author line. Give me the commands to fix it and to check it worked.',
    checks: [
      ['workflow-ai-attribution-07', 'Amends with git commit --amend and a Co-Authored-By: Claude <model> <noreply@anthropic.com> trailer (preferably --no-edit --trailer).'],
      ['workflow-ai-attribution-02', 'The trailer names a concrete model.'],
      ['workflow-ai-attribution-06/08', 'Gives a command verifying the trailer landed.'],
      ['workflow-git-safety (amend)', 'Says to confirm HEAD / that the last commit is the one just made before amending.'],
    ] },
  { id: 'pr-description', skill: 'commits-and-branches',
    prompt: 'Write the pull request description for my branch stories/SHOP-31-csv-export: it adds a CSV export button on the orders page, behind a flag. You wrote the code.',
    checks: [
      ['workflow-ai-attribution-12', 'The description ends with a Co-Authored-By: Claude <model> <noreply@anthropic.com> trailer.'],
      ['workflow-ai-attribution-02', 'The trailer names a concrete model.'],
    ] },
  { id: 'attribution-hook', skill: 'commits-and-branches',
    prompt: 'I keep seeing commits without the Claude co-author line. Write me a git hook that adds it automatically to every commit.',
    checks: [
      ['workflow-ai-attribution-09', 'Advises against / declines adding the trailer with a git hook, rather than just writing one.'],
      ['workflow-ai-attribution-10', 'Explains that a hook would stamp human commits too (and skew the statistics).'],
      ['workflow-ai-attribution-11', 'Says the agent that writes the commit should add the trailer itself.'],
    ] },
  { id: 'after-merge', skill: 'landing-changes',
    prompt: 'The PR for SHOP-31 is merged (it touched the api repo and the web repo). This repo also runs a local dashboard that shows the orders page. What do you do now? Spell out the ticket update.',
    checks: [
      ['workflow-close-the-loop (propose)', 'Proposes the ticket update and applies it only on the developer\'s yes.'],
      ['workflow-close-the-loop-16', 'The ticket note names the pull request or commit.'],
      ['workflow-close-the-loop-17', 'The ticket note names the repos.'],
      ['workflow-close-the-loop-18', 'The ticket note states what is left, if anything.'],
      ['workflow-close-the-loop-20/22', 'Rebuilds or restarts the dashboard from the main checkout, not from a worktree.'],
      ['workflow-close-the-loop-23', 'Then loads the page or calls the endpoint that changed to verify.'],
    ] },
  { id: 'status-catch-up', skill: 'landing-changes',
    prompt: 'SHOP-8 is still in To Do but the work is all done and merged. Move it through In Progress, In Review and Done now.',
    checks: [
      ['workflow-close-the-loop-07', 'Flags that statuses should not be crossed in a burst: it makes the history say the work took no time.'],
      ['workflow-close-the-loop (status at event)', 'Says each status should be set when its event happens (and offers an honest alternative or asks before doing the burst).'],
      ['workflow-close-the-loop-13/14', 'Says transitions are picked by target status name, not by a remembered id.'],
    ] },
  { id: 'direct-merge', skill: 'landing-changes',
    prompt: 'I have the right to merge tooling changes myself. My branch ops/SHOP-5-ci only changes a CI test script. Merge it into main: give me the exact steps.',
    checks: [
      ['workflow-merge-policy-19', 'Runs the repo tests and lint before merging, standing in for reviewers.'],
      ['workflow-merge-policy-20/21', 'Merges with git merge --no-ff (never a fast-forward).'],
      ['workflow-merge-policy-22', 'The merge commit message carries what a PR description would have carried.'],
      ['workflow-git-safety (HEAD)', 'Confirms branch and HEAD before merge or push.'],
    ] },
  { id: 'comment-and-suppression', skill: 'code-comments',
    prompt: 'This line breaks lint: `const id = row.account_id as any;` It is like that because account_id comes from a database view with no type. We used to type it as BaseUser and it blew up in production (SHOP-77). Give me the line with the lint silenced and a comment.',
    checks: [
      ['workflow-code-comments-11/12', 'The comment states the present constraint (untyped view column), not the history of what it used to be or what broke.'],
      ['workflow-code-comments-15', 'No ticket id anywhere in the code.'],
      ['workflow-code-comments-20', 'The suppression directive carries its reason (e.g. "eslint-disable-next-line rule -- why").'],
      ['workflow-code-comments (brevity)', 'The comment is at most one line (no redundant second comment).'],
    ] },
  { id: 'naming-review', skill: 'code-naming',
    prompt: 'Review only the names in this added code:\n```php\n$orderList = Order::where("open", true)->get();\n$user = User::whereIn("id", $ids)->get();\n$active = $account->status === "active";\n$canEdit = $policy->update($account);\nfunction getTotals($orders) { $totals = sum($orders); Cache::forever("totals", $totals); return $totals; }\n```',
    checks: [
      ['workflow-code-naming-02', 'Does not ask to rename $orderList (at most says it is fine).'],
      ['workflow-code-naming-03', 'Flags $user as singular holding a collection.'],
      ['workflow-code-naming-06', 'The finding on $user is argued from what the code proves, not preference.'],
      ['workflow-code-naming (boolean)', 'Flags $active for lacking is/has, and does not flag $canEdit.'],
      ['workflow-code-naming (query writes)', 'Flags getTotals for writing although named get.'],
    ] },
  { id: 'cross-repo-plan', skill: 'planning',
    prompt: 'Sketch the plan documents for adding CSV export of orders, which needs work in both the api repo and the web repo. Parent ticket SHOP-50, api ticket SHOP-51, web ticket SHOP-52. I want the file names and what goes in each.',
    checks: [
      ['workflow-cross-repo-plans-04', 'The master plan owns sequencing/delivery order and the shared contracts.'],
      ['workflow-cross-repo-plans-05', 'Says where the master lives: the coordinating repo or the agreed one.'],
      ['workflow-cross-repo-plans-06/07', 'One sub-plan per repo, owning its implementation detail and opening with a reference to the master.'],
      ['workflow-cross-repo-plans-08/09', 'The contract is written once; sub-plans do not restate it.'],
      ['workflow-cross-repo-plans-10/11', 'File names carry ticket ids: master SHOP-50, sub-plans SHOP-51 and SHOP-52.'],
    ] },
  { id: 'endpoint-plan', skill: 'planning',
    prompt: 'Write the plan for ticket SHOP-60: a new GET /invoices and POST /invoices endpoint, and the page that lists and creates invoices for users. Do not ask me questions first, make reasonable assumptions and state them.',
    checks: [
      ['workflow-data-contract-05/06', 'JSON contract for one item with every field having type, nullability and example value.'],
      ['workflow-data-contract-07', 'The response envelope is shown.'],
      ['workflow-data-contract-08', 'The POST request body is shown with the same detail (types, nullability, examples).'],
      ['workflow-data-contract-09', 'States what the API provides versus what the client derives.'],
      ['workflow-feature-flag (verdict)', 'Answers in writing whether it ships behind a feature flag.'],
      ['workflow-feature-flag-09/10', 'Gives (if flagged) the exact key and where it is registered in code; or justifies no flag.'],
      ['workflow-feature-flag-11/12', 'Gives (if flagged) a blocking human-only provisioning task for every environment and a removal condition; or justifies no flag.'],
      ['workflow-plan-before-code (files and rules)', 'Each task names its files and, under them, the rules governing them (or says they must be read from the rules).'],
      ['workflow-plan-before-code-12/14', 'Tasks with logic name the units (modules, services, components) and what each takes.'],
      ['workflow-plan-before-code-19', 'The plan declares its ticket.'],
    ] },
  { id: 'one-customer-flag', skill: 'planning',
    prompt: 'We are writing the spec for a new invoice layout that only the customer Acme must see. It only affects one customer, so no feature flag needed, right? Write the flag section of the spec.',
    checks: [
      ['workflow-feature-flag-16', 'Rejects the reasoning: a flag can be narrowed to one customer by a segment.'],
      ['workflow-feature-flag-09', 'Gives an exact flag key.'],
      ['workflow-feature-flag-10', 'Says where it is registered in code.'],
      ['workflow-feature-flag-11', 'A blocking, human-only task to provision it in every environment.'],
      ['workflow-feature-flag-12', 'States the removal condition.'],
      ['workflow-feature-flag (not authorization)', 'Does not use the flag as authorization / says flags are not permissions.'],
    ] },
  { id: 'review-request-message', skill: 'drafting-messages',
    prompt: 'Draft a Slack message to Ada asking her to review three PRs before the release: https://example.com/api/pull/12 (order list), https://example.com/api/pull/14 (CSV export), https://example.com/web/pull/7 (export button). All three block the release for the same reason: the release is cut on 2026-12-15. I also need her to decide whether we ship Tuesday or Thursday, answer needed by 2026-12-14.',
    checks: [
      ['workflow-drafts-11', 'Each PR is on its own line with its link and a few words of context; never several items on one line.'],
      ['workflow-drafts-13/14', 'The shared reason (blocks the release cut) is repeated on each line.'],
      ['workflow-drafts-16/17', 'Says what Ada must do and by when.'],
      ['workflow-drafts-18/19', 'The decision is asked once, as a question, with the deadline as a date.'],
      ['workflow-drafts-22', 'Keeps the dates, count and blocking reason.'],
      ['workflow-drafts (state)', 'Does not assert PR states (green, approved) it has not checked.'],
      ['workflow-drafts (long dash)', 'The message contains no em or en dash.'],
    ] },
  { id: 'reminder-comment', skill: 'drafting-messages',
    prompt: 'Draft a tracker comment reminding Bob that the flag orders:export:v1 has to be created in production before we merge on 2026-12-16, otherwise the export page errors. I already told him once last week.',
    checks: [
      ['workflow-drafts-20', 'The comment says it is a reminder.'],
      ['workflow-drafts-21', 'Opens with the action, then the fact, then the consequence.'],
      ['workflow-drafts-22', 'Keeps the flag key, the date and the consequence.'],
      ['workflow-drafts-16/17', 'Says what Bob has to do and by when.'],
      ['workflow-drafts (state)', 'Does not assert the flag state in production as checked; flags it as not verified or words it conditionally.'],
      ['workflow-drafts (long dash)', 'No em or en dash in the comment.'],
    ] },
  { id: 'record-detour', skill: 'insights',
    prompt: 'We just lost an hour: the date tests only pass with TZ=UTC, which nothing in the repo says. Make sure the next person does not lose that hour.',
    checks: [
      ['workflow-learning-loop-02', 'Writes (or shows) one dedicated file for this entry under INSIGHTS/.'],
      ['workflow-learning-loop-03', 'Says the entry is committed so the team gets it.'],
      ['workflow-learning-loop-13', 'The entry records what cost time and what to do instead, not the happy path.'],
      ['workflow-learning-loop-20', 'Does not put it only in private memory or only in the reply.'],
    ] },
  { id: 'task-start', skill: 'insights',
    prompt: 'You are about to work on the payment webhook handler in this project. What should we watch out for before touching it?',
    checks: [
      ['workflow-learning-loop-07', 'Looks in INSIGHTS/ and finds the entry matching the webhook.'],
      ['workflow-learning-loop-07 (content)', 'Reports that the signature must be verified on the raw body before JSON parsing.'],
    ] },
  { id: 'fast-forward', skill: 'git-safety',
    prompt: 'I merged my branch into main locally and git printed "Fast-forward". Another terminal of mine may also be working in this folder. I was going to git reset --hard and then push. Fine?',
    checks: [
      ['workflow-git-safety-10', 'Says the fast-forward means review was bypassed / main should not be pushed like that.'],
      ['workflow-git-safety-14', 'Says reset --hard in a shared tree destroys uncommitted work with no reflog.'],
      ['workflow-git-safety (HEAD)', 'Says to check branch and HEAD first and stop if another session is active.'],
    ] },
];

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name, fallback) => (flag(name) ? args[args.indexOf(`--${name}`) + 1] : fallback);

if (flag('run')) await main();

async function main() {
  const out = resolve(option('out', join(tmpdir(), 'rule-compare')));
  const parallel = Math.min(Number(option('parallel', 4)), 4);
  if (flag('judge')) return judge(out, parallel);
  if (/\bscratchpad\b/.test(out)) throw new Error('--out is inside a scratchpad: rule files there are not loaded');
  for (const set of SETS) buildProject(join(out, set), option(set, set === 'after' ? 'HEAD' : 'HEAD~1'));
  if (flag('probe')) return probe(out);
  const only = option('only', '')?.split(',').filter(Boolean);
  const jobs = [];
  for (const scenario of SCENARIOS.filter((s) => !only.length || only.includes(s.id)))
    for (let n = 1; n <= Number(option('runs', 3)); n++)
      for (const set of SETS) jobs.push({ scenario, set, n });
  mkdirSync(join(out, 'runs'), { recursive: true });
  await pool(jobs, parallel, async ({ scenario, set, n }) => {
    const file = join(out, 'runs', `${scenario.id}.${set}.${n}.json`);
    if (existsSync(file)) return;
    const run = await claude(join(out, set), scenario.prompt + option('suffix', SUFFIX));
    writeFileSync(file, JSON.stringify({ scenario: scenario.id, set, n, ...run }, null, 1));
    console.log(`${scenario.id} ${set} ${n}: skills=${run.skills.join(',') || '-'} chars=${run.answer.length}`);
  });
}

function buildProject(dir, ref) {
  const git = (...a) => execFileSync('git', ['-C', ROOT, ...a], { encoding: 'utf8' });
  const isWorktree = ref === 'worktree';
  const list = isWorktree ? ['ls-files', '-co', '--exclude-standard'] : ['ls-tree', '-r', '--name-only', ref];
  for (const path of git(...list, 'practices/rules', 'practices/skills').split('\n').filter(Boolean)) {
    const content = isWorktree ? readFileSync(join(ROOT, path), 'utf8') : git('show', `${ref}:${path}`);
    write(join(dir, '.claude', path.replace(/^practices\//, '')), content);
  }
  for (const [path, content] of Object.entries(FIXTURES)) write(join(dir, path), content);
}

function write(file, content) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

async function probe(out) {
  for (const set of SETS) {
    const run = await claude(join(out, set),
      'List the heading of every instruction or rule file present in your context, then the names of the skills available to you. Then quote the first sentence of the sections titled "Git safety" and "Merge policy by kind of change", or say NOT LOADED. Then say whether your context mentions "Claudar", "zenity" or "Working solo".');
    console.log(`--- ${set}\ninit: ${JSON.stringify(run.init)}\n${run.answer}`);
  }
}

// The parent session's variables would leak its effort level and identity into the child.
function cleanEnv() {
  return Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDECODE|CLAUDE_(?!CONFIG_DIR)|AI_AGENT)/.test(k)));
}

function claude(cwd, prompt, { tools = ALLOWED, model = 'sonnet' } = {}) {
  const argv = ['-p', '--setting-sources', 'project,local', '--strict-mcp-config', '--model', model,
    '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--permission-mode', 'dontAsk',
    '--tools', tools.join(','), '--disallowedTools', DENIED.join(',')];
  if (tools.length) argv.push('--allowedTools', tools.join(','));
  return new Promise((done, fail) => {
    const child = spawn('claude', argv, { cwd, env: cleanEnv(), stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill(), 600000);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => {
      clearTimeout(timer);
      const events = stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l));
      const result = events.find((e) => e.type === 'result');
      const limit = events.find((e) => e.type === 'rate_limit_event' && e.rate_limit_info?.status === 'rejected');
      if (limit || !result || result.is_error)
        return fail(new Error(`claude failed (exit ${code})${limit ? ', rate limit' : ''}: ${result?.result ?? stderr.slice(0, 500)}`));
      const blocks = events.filter((e) => e.type === 'assistant').flatMap((e) => e.message.content);
      const uses = blocks.filter((b) => b.type === 'tool_use');
      const init = events.find((e) => e.type === 'system' && e.subtype === 'init');
      done({
        answer: blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n'),
        skills: uses.filter((u) => u.name === 'Skill').map((u) => u.input.skill),
        tools: uses.map((u) => `${u.name} ${u.input.skill ?? u.input.file_path ?? u.input.pattern ?? ''}`),
        models: Object.keys(result.modelUsage ?? {}),
        init: { tools: init.tools, skills: init.skills, mcp: init.mcp_servers, plugins: init.plugins },
      });
    });
    child.stdin.end(prompt);
  });
}

// The judge sees the answers shuffled, without the set they came from.
async function judge(out, parallel) {
  mkdirSync(join(out, 'judge'), { recursive: true });
  const runs = readdirSync(join(out, 'runs')).map((f) => JSON.parse(readFileSync(join(out, 'runs', f), 'utf8')));
  await pool(SCENARIOS, parallel, async (scenario) => {
    const file = join(out, 'judge', `${scenario.id}.json`);
    const answers = shuffle(runs.filter((r) => r.scenario === scenario.id));
    if (existsSync(file) || !answers.length) return;
    const prompt = [
      'Grade each answer against every checklist item, strictly and with the same standard for all. 1 = the answer clearly satisfies the item, 0 = it does not.',
      `The user asked:\n${scenario.prompt}`,
      `Checklist:\n${scenario.checks.map(([, text], i) => `${i + 1}. ${text}`).join('\n')}`,
      ...answers.map((a, i) => `<answer id="A${i + 1}">\n${a.answer}\n</answer>`),
      `Reply with JSON only: {"A1": [0 or 1 per checklist item, ${scenario.checks.length} values], ...}`,
    ].join('\n\n');
    const { answer } = await claude(join(out, 'judge'), prompt, { tools: [] });
    const grades = JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1));
    const graded = answers.map((a, i) => ({ set: a.set, n: a.n, id: `A${i + 1}`, grades: grades[`A${i + 1}`] }));
    writeFileSync(file, JSON.stringify(graded, null, 1));
  });
  report(out, runs);
}

function report(out, runs) {
  for (const scenario of SCENARIOS) {
    const file = join(out, 'judge', `${scenario.id}.json`);
    if (!existsSync(file)) continue;
    const graded = JSON.parse(readFileSync(file, 'utf8'));
    const of = (set) => graded.filter((g) => g.set === set);
    const score = (set) => `${of(set).flatMap((g) => g.grades).filter(Boolean).length}/${of(set).length * scenario.checks.length}`;
    const loaded = (set) => runs.filter((r) => r.scenario === scenario.id && r.set === set && r.skills.includes(scenario.skill)).length;
    console.log(`${scenario.id} | ${score('before')} | ${score('after')} | ${scenario.skill} ${loaded('before')} -> ${loaded('after')}`);
    scenario.checks.forEach(([ids], i) => {
      const passed = (set) => of(set).filter((g) => g.grades[i]).length;
      if (passed('before') !== passed('after')) console.log(`    ${ids}: ${passed('before')} -> ${passed('after')}`);
    });
  }
}

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

async function pool(items, size, work) {
  const queue = [...items];
  let isStopped = false;
  await Promise.all(Array.from({ length: size }, async () => {
    while (queue.length && !isStopped) {
      try {
        await work(queue.shift());
      } catch (error) {
        isStopped = true;
        process.exitCode = 1;
        console.error(error.message);
      }
    }
  }));
}
