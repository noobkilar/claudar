import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MASTER_AGENT, MASTER_DENIED_TOOLS, masterArgs, writeMasterFiles } from '../server/master.mjs';

test('the orchestrator decides for its sessions without asking', () => {
  for (const word of ['SendMessage', 'ListAgents', 'AskUserQuestion', 'Next: <step> <folder path>', 'start_session', 'close_session', 'answer_question', 'remember', 'recall', '`claudar-plan`', '[STOP]', 'Report to:', '[INFO] stopped']) assert.ok(MASTER_AGENT.includes(word), word);
  assert.match(MASTER_AGENT, /never\s+close\s+that\s+session\s+yourself,\s+and\s+if\s+it\s+stayed\s+open\s+tell\s+the\s+developer/);
  assert.match(MASTER_AGENT, /On\s+that\s+report,\s+unless\s+the\s+step\s+is\s+`none`,\s+call\s+`start_session`/);
  assert.match(MASTER_AGENT, /once\s+that\s+folder\s+is\s+free/);
  assert.match(MASTER_AGENT, /`Next:`\s+received\s+by\s+`SendMessage`\s+counts\s+the\s+same[^.]+`close_session`\s+it/);
  assert.match(MASTER_AGENT, /refused\s+`busy`\s+is\s+retried/);
  assert.match(MASTER_AGENT, /or\s+the\s+plan's\s+files,\s+settles\s+it/);
  assert.match(MASTER_AGENT, /descriptions\s+as\s+the\s+message\s+gives\s+them/);
  assert.match(MASTER_AGENT, /no\s+`name`\s+or\s+`isNameShared`/);
  assert.match(MASTER_AGENT, /every\s+question\s+and\s+`Next:`/);
  assert.doesNotMatch(MASTER_AGENT, /once\s+you\s+close|send\s+or\s+drop/);
  assert.doesNotMatch(MASTER_AGENT, /send\s+only\s+on\s+their\s+yes/);
  assert.match(MASTER_AGENT, /without\s+asking\s+the\s+developer/);
  assert.match(MASTER_AGENT, /never\s+answers?\s+a\s+permission/i);
  assert.match(MASTER_AGENT, /only\s+when\s+you\s+are\s+sure/i);
  assert.match(MASTER_AGENT, /merge[^.]+delete[^.]+never\s+sure/is);
  assert.match(MASTER_AGENT, /other\s+refusal[^.]+which\s+session\s+waits/i);
  assert.match(MASTER_AGENT, /`start_session`\s+answers\s+with\s+a\s+`flow`\s+note/);
  assert.ok(MASTER_AGENT.trim().length <= 6500, `${MASTER_AGENT.trim().length} characters`);
  assert.match(MASTER_AGENT, /folder\s+name\s+of\s+the\s+worktree\s+that\s+holds\s+the\s+plan/);
  for (const tool of ['SendMessage', 'ListAgents', 'AskUserQuestion']) assert.ok(!MASTER_DENIED_TOOLS.includes(tool), tool);
});

test('the orchestrator coordinates only, and the sessions started under it are its own', () => {
  assert.match(MASTER_AGENT, /Your\s+sessions\s+are\s+those\s+started\s+under\s+you\./);
  assert.match(MASTER_AGENT, /plan\s+files\s+included\.\s+Run\s+only\s+`claudar-\*`\s+commands\./);
  assert.match(MASTER_AGENT, /while\s+a\s+session\s+is\s+open\s+in\s+that\s+step's\s+folder/);
});

test('every piece of work handed to the orchestrator goes through the step flow', () => {
  assert.match(MASTER_AGENT, /Every request that changes code, config or docs goes through a plan/);
  assert.match(MASTER_AGENT, /never send it as free work to an open session/);
  assert.match(MASTER_AGENT, /A question or read-only research needs no plan/);
});

test('a flow replaces the plan, and its sessions leave no `Next:` to handle', () => {
  assert.match(MASTER_AGENT, /`start_work`,\s+not\s+a\s+plan,\s+when\s+the\s+developer\s+asks\s+for\s+a\s+flow\s+or/);
  assert.doesNotMatch(MASTER_AGENT, /the\s+repo\s+has\s+one/);
  assert.match(MASTER_AGENT, /Claudar\s+opens\s+its\s+sessions,\s+no\s+`Next:`\s+to\s+handle/);
});

test('the orchestrator asks which repos have a flow before it plans', () => {
  assert.match(MASTER_AGENT, /`repo_flow`/);
  assert.match(MASTER_AGENT, /before\s+a\s+plan/i);
});

test('after a compaction the orchestrator calls recall first and leaves its transcript alone', () => {
  assert.match(MASTER_AGENT, /After\s+your\s+context\s+was\s+compacted,\s+your\s+first\s+action\s+is\s+`recall`,\s+before\s+you\s+answer\s+anything\s+about\s+an\s+earlier\s+session/);
  assert.match(MASTER_AGENT, /Never\s+read\s+the\s+transcript\s+the\s+summary\s+points\s+to/);
  assert.match(MASTER_AGENT, /call\s+`recall`\s+at\s+no\s+other\s+time/);
});

test('the orchestrator loads only the tools it uses and keeps its slash commands', () => {
  const args = masterArgs({ mcpPath: '/run/mcp.json', settingsPath: '/run/settings.json' });
  assert.equal(args[args.indexOf('--tools') + 1], 'Read,Bash,AskUserQuestion,SendMessage,ListAgents,ToolSearch');
  assert.ok(!MASTER_DENIED_TOOLS.includes('Bash'), 'it has a shell');
  assert.ok(['Edit', 'Write'].every((tool) => MASTER_DENIED_TOOLS.includes(tool)), 'it still edits nothing');
  const allowed = args.slice(args.indexOf('--allowedTools') + 1, args.indexOf('--disallowedTools'));
  assert.deepEqual(allowed, ["'mcp__claudar__*'", "'Bash(claudar-backlog:*)'", "'Bash(claudar-relaunch:*)'"], 'only the two Claudar commands run unasked');
  assert.ok(!args.includes('--disable-slash-commands'), 'autocompact types /compact into it');
  assert.deepEqual(args.slice(args.indexOf('--disallowedTools') + 1), MASTER_DENIED_TOOLS);
});

test('the typed line stays short, and the shell reads the whole agent back from its file', (t) => {
  const runtime = mkdtempSync(join(tmpdir(), "master's "));
  t.after(() => rmSync(runtime, { recursive: true, force: true }));
  const args = masterArgs(writeMasterFiles({ port: 3020, mcpSecret: 's', orchestratorId: 'o1', runtime }));
  assert.ok(args.join(' ').length < 1500, `${args.join(' ').length} characters`);
  const read = execFileSync('bash', ['-c', `printf %s ${args[args.indexOf('--agents') + 1]}`], { encoding: 'utf8' });
  assert.equal(JSON.parse(read)['claudar-orchestrator'].prompt, MASTER_AGENT.trim());
});

test('the orchestrator writes to sessions in the developer\'s language and may write to sessions that are not its own', () => {
  assert.match(MASTER_AGENT, /Write\s+to\s+sessions\s+in\s+the\s+developer's\s+language/);
  assert.match(MASTER_AGENT, /Not\s+yours:\s+`\[INFO\]`,\s+and\s+`\[CHANGE\]`\s+or\s+`\[STOP\]`\s+only\s+on\s+their\s+word/);
  assert.doesNotMatch(MASTER_AGENT, /leave\s+them\s+alone/);
});
