import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLauncher, decodeStart } from '../server/launcher.mjs';

const UUID = '3037c141-fc5a-4123-899b-9b37430756b0';
const CLAUDE = 'CLAUDAR_SESSION=1 CLAUDE_CODE_AUTO_COMPACT_WINDOW=1000000 claude --remote-control';

function fakeHerdr({ statuses = ['unknown', 'idle'], dropped = 0 } = {}) {
  const calls = [];
  let poll = 0;
  let isTaken = false;
  let toDrop = dropped;
  return {
    calls,
    createTab: async (o) => { calls.push(['createTab', o]); return { root_pane: { pane_id: 'w9:p1' }, tab: { tab_id: 'w9:t1' } }; },
    sendInput: async (pane, input) => calls.push(['sendInput', pane, input]),
    // A dropped prompt is Claude Code still drawing its UI: herdr takes it, the agent stays idle.
    prompt: async (pane, text) => {
      calls.push(['prompt', pane, text]);
      if (toDrop > 0) toDrop -= 1;
      else isTaken = true;
    },
    snapshot: async () => {
      // 'idle?' is herdr reading a startup dialog as idle: Claude Code has given no session id yet.
      const status = isTaken ? 'working' : statuses[Math.min(poll++, statuses.length - 1)];
      const isStarted = status === 'idle' || status === 'done';
      return { agents: [{ pane_id: 'w9:p1', agent: 'claude', agent_status: status.replace('?', ''), ...(isStarted && { agent_session: { value: UUID } }) }] };
    },
  };
}

test('resume refuses a non-uuid id', async () => {
  const launcher = createLauncher({ herdr: fakeHerdr(), exists: () => true, sleep: async () => {} });
  await assert.rejects(launcher.resume({ sessionId: 'x; rm -rf ~', cwd: '/tmp' }), (e) => e.code === 'bad_request');
});

test('resume refuses a missing directory', async () => {
  const launcher = createLauncher({ herdr: fakeHerdr(), exists: () => false, sleep: async () => {} });
  await assert.rejects(launcher.resume({ sessionId: UUID, cwd: '/nope' }), (e) => e.code === 'bad_request');
});

test('resume types claude --resume in the new tab\'s pane', async () => {
  const herdr = fakeHerdr();
  const launcher = createLauncher({ herdr, exists: () => true, sleep: async () => {} });
  assert.deepEqual(await launcher.resume({ sessionId: UUID, cwd: '/home/x/api', label: 'Reprise' }), { pane: 'w9:p1' });
  assert.deepEqual(herdr.calls, [
    ['createTab', { cwd: '/home/x/api', label: 'Reprise', focus: true }],
    ['sendInput', 'w9:p1', { text: `${CLAUDE} --resume ${UUID}`, keys: ['Enter'] }],
  ]);
});

test('a replaced session gets its tab before the old one closes, in its own space', async () => {
  const herdr = fakeHerdr();
  const launcher = createLauncher({ herdr, exists: () => true, sleep: async () => {} });
  await launcher.resume({ sessionId: UUID, cwd: '/home/x/api', workspaceId: 'w3', focus: false, beforeStart: async () => { herdr.calls.push(['closeOld']); } });
  assert.deepEqual(herdr.calls.map((c) => c[0]), ['createTab', 'closeOld', 'sendInput']);
  assert.deepEqual([herdr.calls[0][1].workspaceId, herdr.calls[0][1].focus], ['w3', false]);
});

test('a replacement that is called off leaves no new pane behind', async () => {
  const herdr = fakeHerdr();
  herdr.closePane = async (pane) => herdr.calls.push(['closePane', pane]);
  const launcher = createLauncher({ herdr, exists: () => true, sleep: async () => {} });
  await assert.rejects(launcher.resume({ sessionId: UUID, cwd: '/home/x/api', beforeStart: async () => { throw new Error('busy'); } }), /busy/);
  assert.deepEqual(herdr.calls.map((c) => c[0]), ['createTab', 'closePane']);
});

test('start waits for the agent then sends the prompt verbatim', async () => {
  const herdr = fakeHerdr({ statuses: ['unknown', 'unknown', 'idle'] });
  const launcher = createLauncher({ herdr, exists: () => true, sleep: async () => {} });
  const prompt = "Fais l'étape 2\n`rm` $(x)";
  await launcher.start({ cwd: '/home/x/api', prompt, label: 'Backlog' });
  assert.deepEqual(herdr.calls.map((c) => c[0]), ['createTab', 'sendInput', 'prompt']);
  assert.deepEqual(herdr.calls[1], ['sendInput', 'w9:p1', { text: CLAUDE, keys: ['Enter'] }]);
  assert.deepEqual(herdr.calls[2], ['prompt', 'w9:p1', prompt]);
});

test('decodeStart reads a base64url JSON and rejects garbage', () => {
  const param = Buffer.from(JSON.stringify({ title: 'T', prompt: 'P', repo: 'api', todo: 'abc123' })).toString('base64url');
  assert.deepEqual(decodeStart(param), { title: 'T', prompt: 'P', repo: 'api', todo: 'abc123' });
  assert.equal(decodeStart('%%%'), null);
  assert.equal(decodeStart(Buffer.from('[1]').toString('base64url')), null);
});

test('a tab created without its root pane is found through the snapshot', async () => {
  const calls = [];
  const herdr = {
    createTab: async () => ({ tab_id: 'w9:t2' }),
    snapshot: async () => ({ agents: [], panes: [{ pane_id: 'w9:p7', tab_id: 'w9:t2' }] }),
    sendInput: async (...a) => calls.push(a),
  };
  const launcher = createLauncher({ herdr, exists: () => true, sleep: async () => {} });
  assert.deepEqual(await launcher.start({ cwd: '/home/x/api', label: 'X' }), { pane: 'w9:p7' });
  assert.deepEqual(calls[0], ['w9:p7', { text: CLAUDE, keys: ['Enter'] }]);
});

test('workspaceFor: no repo goes to the root space (created when missing), a repo to its own space when it has one', async () => {
  const { workspaceFor } = await import('../server/launcher.mjs');
  const spaces = [
    { workspace_id: 'w3', label: 'root' },
    { workspace_id: 'w4', label: 'compose', worktree: { repo_name: 'compose' } },
    { workspace_id: 'w2', label: 'Orchestrateur', worktree: { repo_name: 'acme-orchestrator' } },
  ];
  assert.deepEqual(workspaceFor({ repo: null, workspaces: spaces }), { workspaceId: 'w3' });
  assert.deepEqual(workspaceFor({ repo: '', workspaces: [{ workspace_id: 'w9', label: 'Root' }] }), { workspaceId: 'w9' }, 'the label matches whatever its case');
  assert.deepEqual(workspaceFor({ repo: null, workspaces: spaces.slice(1) }), { create: { label: 'root' } });
  assert.deepEqual(workspaceFor({ repo: 'acme-orchestrator', workspaces: spaces }), { workspaceId: 'w2' }, 'by the repo the space is on');
  assert.deepEqual(workspaceFor({ repo: 'compose', workspaces: spaces }), { workspaceId: 'w4' });
  assert.deepEqual(workspaceFor({ repo: 'api', workspaces: spaces }), {}, 'a repo with no space of its own keeps herdr’s focused one');
});

test('a name typed at start names the herdr tab only: claude gets no --name, so it keeps titling the session', async () => {
  const herdr = fakeHerdr({ statuses: ['idle'] });
  await createLauncher({ herdr, exists: () => true, sleep: async () => {} }).start({ cwd: '/home/x/api', label: 'bug support' });
  assert.equal(herdr.calls[1][2].text, CLAUDE);
});

test('resume passes the arguments the session was started with', async () => {
  const herdr = fakeHerdr();
  const launcher = createLauncher({ herdr, exists: () => true, sleep: async () => {} });
  await launcher.resume({ sessionId: UUID, cwd: '/home/x/api', args: ['--agent', 'claudar-orchestrator'] });
  assert.equal(herdr.calls.at(-1)[1], 'w9:p1');
  assert.equal(herdr.calls.at(-1)[2].text, `${CLAUDE} --resume ${UUID} --agent claudar-orchestrator`);
});

test('every launch adds Claudar\'s own plugin, ahead of the session arguments', async () => {
  const herdr = fakeHerdr({ statuses: ['idle'] });
  const layer = { pluginDir: '/home/a b/layer/plugin' };
  const launcher = createLauncher({ herdr, exists: () => true, sleep: async () => {}, layer });
  const flags = `--plugin-dir '/home/a b/layer/plugin'`;
  await launcher.start({ cwd: '/home/x/api', label: 'X', args: ['-n', 'Orchestrateur'] });
  assert.equal(herdr.calls.at(-1)[2].text, `${CLAUDE} ${flags} -n Orchestrateur`);
  await launcher.resume({ sessionId: UUID, cwd: '/home/x/api' });
  assert.equal(herdr.calls.at(-1)[2].text, `${CLAUDE} ${flags} --resume ${UUID}`);
});

test('a herdr with no workspace gets the root one before the tab, for a start and a resume', async () => {
  for (const launch of [(l) => l.start({ cwd: '/home/x', label: 'Orchestrateur' }), (l) => l.resume({ sessionId: UUID, cwd: '/home/x' })]) {
    const herdr = fakeHerdr();
    const bare = herdr.snapshot;
    herdr.snapshot = async () => ({ ...(await bare()), workspaces: [] });
    herdr.createWorkspace = async (o) => { herdr.calls.push(['createWorkspace', o]); return { workspace_id: 'w1' }; };
    await launch(createLauncher({ herdr, exists: () => true, sleep: async () => {} }));
    assert.deepEqual(herdr.calls[0], ['createWorkspace', { cwd: '/home/x', label: 'root' }]);
    assert.equal(herdr.calls[1][0], 'createTab');
    assert.equal(herdr.calls[1][1].workspaceId, 'w1');
  }
});

test('a command line the terminal would cut is refused before any tab opens', async () => {
  const herdr = fakeHerdr();
  const launcher = createLauncher({ herdr, exists: () => true, sleep: async () => {} });
  await assert.rejects(launcher.start({ cwd: '/home/x', args: ['x'.repeat(4096)] }), (e) => e.code === 'bad_request');
  assert.deepEqual(herdr.calls, []);
});

test('a session held on a startup dialog keeps its pane and gets its prompt once the dialog is answered', async () => {
  const herdr = fakeHerdr({ statuses: ['unknown', 'blocked', 'blocked', 'idle'] });
  const launcher = createLauncher({ herdr, exists: () => true, sleep: async () => {} });
  const started = await launcher.start({ cwd: '/home/x/new', prompt: 'go' });
  assert.equal(started.pane, 'w9:p1');
  assert.equal(started.isWaiting, true);
  await started.delivered;
  assert.deepEqual(herdr.calls.at(-1), ['prompt', 'w9:p1', 'go']);
});

test('a prompt whose dialog is answered hours later is still sent', async () => {
  const herdr = fakeHerdr({ statuses: [...Array(5000).fill('blocked'), 'idle'] });
  let waitedMs = 0;
  const launcher = createLauncher({ herdr, exists: () => true, sleep: async (ms) => { waitedMs += ms; } });
  await (await launcher.start({ cwd: '/home/x/new', prompt: 'go' })).delivered;
  assert.ok(waitedMs > 3 * 3_600_000);
  assert.deepEqual(herdr.calls.at(-1), ['prompt', 'w9:p1', 'go']);
});

test('a prompt whose tab was closed is dropped, never sent', async () => {
  const herdr = fakeHerdr({ statuses: ['blocked'] });
  const snapshot = herdr.snapshot;
  let reads = 0;
  herdr.snapshot = async () => (reads++ < 3 ? snapshot() : { agents: [] });
  const heldPrompts = {};
  const launcher = createLauncher({ herdr, exists: () => true, sleep: async () => {}, heldPrompts });
  await (await launcher.start({ cwd: '/home/x/new', prompt: 'go' })).delivered;
  assert.ok(!herdr.calls.some((c) => c[0] === 'prompt'));
  assert.deepEqual(heldPrompts, {});
});

test('a held prompt is saved until it is sent, and a restarted Claudar sends it once', async () => {
  const saved = [];
  const heldPrompts = {};
  const first = createLauncher({ herdr: fakeHerdr({ statuses: ['blocked'] }), exists: () => true, sleep: () => new Promise(() => {}), heldPrompts, save: () => saved.push(structuredClone(heldPrompts)) });
  await first.start({ cwd: '/home/x/new', prompt: 'go' });
  assert.deepEqual(saved, [{ 'w9:p1': { text: 'go', terminalId: null } }]);
  const herdr = fakeHerdr({ statuses: ['blocked', 'idle'] });
  const reloaded = structuredClone(saved[0]);
  const second = createLauncher({ herdr, exists: () => true, sleep: async () => {}, heldPrompts: reloaded });
  await second.resumeHeldPrompts();
  assert.deepEqual(herdr.calls, [['prompt', 'w9:p1', 'go']]);
  assert.deepEqual(reloaded, {});
});

test('a held prompt never goes to another terminal that took its pane id', async () => {
  const herdr = fakeHerdr({ statuses: ['idle'] });
  const heldPrompts = { 'w9:p1': { text: 'go', terminalId: 'term_old' } };
  await createLauncher({ herdr, exists: () => true, sleep: async () => {}, heldPrompts }).resumeHeldPrompts();
  assert.deepEqual(herdr.calls, []);
  assert.deepEqual(heldPrompts, {});
});

test('a herdr that does not answer for a while does not drop a held prompt', async () => {
  const herdr = fakeHerdr({ statuses: ['idle'] });
  const snapshot = herdr.snapshot;
  let reads = 0;
  herdr.snapshot = async () => { if (reads++ < 50) throw new Error('ECONNREFUSED'); return snapshot(); };
  await createLauncher({ herdr, exists: () => true, sleep: async () => {}, heldPrompts: { 'w9:p1': { text: 'go', terminalId: null } } }).resumeHeldPrompts();
  assert.deepEqual(herdr.calls, [['prompt', 'w9:p1', 'go']]);
});

test('a session waits for its folder to be settled before its tab opens', async () => {
  const herdr = fakeHerdr({ statuses: ['idle'] });
  const folderSettled = async (dir) => { herdr.calls.push(['settled', dir]); };
  await createLauncher({ herdr, exists: () => true, sleep: async () => {}, folderSettled }).start({ cwd: '/home/x/new' });
  assert.deepEqual(herdr.calls.map((c) => c[0]), ['settled', 'createTab', 'sendInput']);
});

test('nothing is typed while a dialog is read as idle, before and after it is seen as blocked', async () => {
  for (const statuses of [['idle?', 'idle?', 'idle?', 'blocked', 'idle?', 'idle?', 'idle'], ['blocked', 'blocked', 'idle?', 'idle?', 'idle']]) {
    const herdr = fakeHerdr({ statuses });
    let reads = 0;
    const snapshot = herdr.snapshot;
    herdr.snapshot = async () => { reads += 1; return snapshot(); };
    const prompt = herdr.prompt;
    let readsAtPrompt = 0;
    herdr.prompt = async (...args) => { readsAtPrompt = reads; return prompt(...args); };
    const launcher = createLauncher({ herdr, exists: () => true, sleep: async () => {} });
    await (await launcher.start({ cwd: '/home/x/new', prompt: 'go' })).delivered;
    assert.equal(readsAtPrompt, statuses.length, statuses.join());
  }
});

test('a prompt Claude Code dropped while drawing its UI after the dialog is sent again', async () => {
  const herdr = fakeHerdr({ statuses: ['blocked', 'idle'], dropped: 2 });
  const launcher = createLauncher({ herdr, exists: () => true, sleep: async () => {} });
  await (await launcher.start({ cwd: '/home/x/new', prompt: 'go' })).delivered;
  assert.equal(herdr.calls.filter((c) => c[0] === 'prompt').length, 3);
  assert.deepEqual(herdr.calls.at(-1), ['prompt', 'w9:p1', 'go']);
});

test('a prompt that was taken is not sent twice, and one never taken is given up after a few tries', async () => {
  const taken = fakeHerdr({ statuses: ['blocked', 'idle'] });
  await (await createLauncher({ herdr: taken, exists: () => true, sleep: async () => {} }).start({ cwd: '/home/x/new', prompt: 'go' })).delivered;
  assert.equal(taken.calls.filter((c) => c[0] === 'prompt').length, 1);
  const refusing = fakeHerdr({ statuses: ['blocked', 'idle'], dropped: 99 });
  const warnings = [];
  const launcher = createLauncher({ herdr: refusing, exists: () => true, sleep: async () => {}, warn: (m) => warnings.push(m) });
  await (await launcher.start({ cwd: '/home/x/new', prompt: 'go' })).delivered;
  assert.equal(refusing.calls.filter((c) => c[0] === 'prompt').length, 4);
  assert.equal(warnings.length, 1);
});

test('one snapshot without the agent does not drop a held prompt', async () => {
  const herdr = fakeHerdr({ statuses: ['blocked', 'blocked', 'idle'] });
  const snapshot = herdr.snapshot;
  let reads = 0;
  herdr.snapshot = async () => (++reads === 3 ? { agents: [] } : snapshot());
  const launcher = createLauncher({ herdr, exists: () => true, sleep: async () => {} });
  await (await launcher.start({ cwd: '/home/x/new', prompt: 'go' })).delivered;
  assert.deepEqual(herdr.calls.at(-1), ['prompt', 'w9:p1', 'go']);
});

test('a sub-session starts and resumes without Remote Control', async () => {
  const herdr = fakeHerdr();
  const launcher = createLauncher({ herdr, exists: () => true, sleep: async () => {} });
  await launcher.start({ cwd: '/home/x/api', label: 'Sous', isRemote: false });
  await launcher.resume({ sessionId: UUID, cwd: '/home/x/api', isRemote: false });
  const typed = herdr.calls.filter((c) => c[0] === 'sendInput').map((c) => c[2].text);
  const local = CLAUDE.replace(' --remote-control', '');
  assert.deepEqual(typed, [local, `${local} --resume ${UUID}`]);
});

test('workspaceFor: the root space follows the name the profile gives it', async () => {
  const { workspaceFor } = await import('../server/launcher.mjs');
  const spaces = [{ workspace_id: 'w1', label: 'root' }, { workspace_id: 'w2', label: 'Maison' }];
  assert.deepEqual(workspaceFor({ repo: null, workspaces: spaces, rootLabel: 'maison' }), { workspaceId: 'w2' });
  assert.deepEqual(workspaceFor({ repo: null, workspaces: spaces, rootLabel: 'Bureau' }), { create: { label: 'Bureau' } });
});
