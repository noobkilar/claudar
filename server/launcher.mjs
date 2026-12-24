import { mkdirSync } from 'node:fs';
import { BadRequest } from './http.mjs';
import { shellQuote } from './master.mjs';
import { DEFAULT_PROFILE, profile } from './profile.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const START_TIMEOUT_MS = 30_000;
const START_POLL_MS = 500;
// A dialog can wait for hours: it is then read less often.
const QUICK_POLLS_MS = 10 * 60_000;
const SLOW_POLL_MS = 3000;
// herdr can lose sight of the agent for a moment as its screen changes: the tab is gone after this many.
const MISSES_GONE = 10;
const READY = new Set(['idle', 'done']);
// Claude Code can still be drawing its UI when it first reads idle: a prompt typed then is dropped, so it is checked and sent again.
const PROMPT_TRIES = 4;
const PROMPT_TAKEN_POLLS = 6;
// CLAUDAR_SESSION marks a session as Claudar's: autocompact acts on those only. Claudar decides
// when such a session compacts: with Claude Code's own window widened to 1M, its compaction is only the backstop.
// What a terminal keeps of one line typed before its shell is ready: the rest is dropped.
const LINE_MAX_BYTES = 4095;
export const windowOf = (value) => (Number.isInteger(value) && value > 0 ? value : DEFAULT_PROFILE.autoCompactWindow);
export const claudeCommand = (window, isRemote = true) => `CLAUDAR_SESSION=1 CLAUDE_CODE_AUTO_COMPACT_WINDOW=${windowOf(window)} claude${isRemote ? ' --remote-control' : ''}`;

// --remote-control takes an optional name: what follows it on the line must be a flag, never a value.
const layerArgs = (layer) => (layer?.pluginDir ? ['--plugin-dir', shellQuote(layer.pluginDir)] : []);

export function createLauncher({ herdr, exists, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), layer = null, autoCompactWindow = profile().autoCompactWindow, warn = console.warn, folderSettled = async () => {}, heldPrompts = {}, save = () => {} }) {
  const commandLine = (args, isRemote) => [claudeCommand(autoCompactWindow, isRemote), ...layerArgs(layer), ...args].join(' ');
  // herdr refuses a tab when it has no workspace at all.
  async function firstWorkspace(cwd) {
    if ((await herdr.snapshot()).workspaces?.length !== 0) return null;
    return (await herdr.createWorkspace({ cwd, label: profile().rootSpace || ROOT_SPACE }))?.workspace_id ?? null;
  }

  function checkedLine(args, isRemote) {
    const line = commandLine(args, isRemote);
    if (Buffer.byteLength(line) > LINE_MAX_BYTES) throw new BadRequest('command line too long for the terminal');
    return line;
  }

  async function openTab(cwd, label, workspaceId, focus = true) {
    if (typeof cwd !== 'string' || !cwd.startsWith('/') || !exists(cwd)) throw new BadRequest('directory not found');
    const space = workspaceId ?? await firstWorkspace(cwd);
    const created = await herdr.createTab({ cwd, label: label ? String(label).slice(0, 60) : undefined, focus, ...(space && { workspaceId: space }) });
    const tabId = created?.tab_id ?? created?.tab?.tab_id;
    // herdr answers tab.create with the tab alone on some versions: its pane is then in the snapshot.
    const pane = created?.root_pane?.pane_id ?? (tabId ? (await herdr.snapshot()).panes.find((p) => p.tab_id === tabId)?.pane_id : null);
    if (!pane) throw new BadRequest('the terminal gave no pane');
    return pane;
  }

  const agentIn = async (pane) => (await herdr.snapshot()).agents.find((a) => a.pane_id === pane && a.agent === 'claude');

  // Claude Code gives a session id only past its startup dialogs (trusting a new folder), and herdr
  // can read such a dialog as idle: a prompt typed then is lost in it.
  const isReady = (agent) => READY.has(agent?.agent_status) && Boolean(agent.agent_session?.value);

  async function waitForAgent(pane) {
    let agent;
    for (let waited = 0; waited <= START_TIMEOUT_MS; waited += START_POLL_MS) {
      agent = await agentIn(pane);
      if (isReady(agent)) return 'ready';
      if (agent?.agent_status === 'blocked') return 'held';
      await sleep(START_POLL_MS);
    }
    if (agent) return 'held';
    const err = new Error('Claude did not start within 30 s');
    err.code = 'start_timeout';
    err.status = 504;
    throw err;
  }

  // herdr takes the text whether or not Claude Code did: the agent leaving idle is what shows it did.
  async function isPromptTaken(pane) {
    for (let poll = 0; poll < PROMPT_TAKEN_POLLS; poll += 1) {
      await sleep(START_POLL_MS);
      if (!READY.has((await agentIn(pane))?.agent_status)) return true;
    }
    return false;
  }

  async function promptUntilTaken(pane, text, onSent = () => {}) {
    for (let attempt = 0; attempt < PROMPT_TRIES; attempt += 1) {
      await herdr.prompt(pane, text);
      onSent();
      if (await isPromptTaken(pane)) return;
    }
    warn(`claudar: the first prompt of ${pane} was not taken after ${PROMPT_TRIES} tries`);
  }

  function forgetHeld(pane) {
    delete heldPrompts[pane];
    save();
  }

  // The prompt stays on disk until it is sent: the developer may answer hours later, or after a restart of Claudar.
  async function promptOnceAnswered(pane) {
    const held = heldPrompts[pane];
    let misses = 0;
    for (let waited = 0; misses < MISSES_GONE;) {
      const pause = waited < QUICK_POLLS_MS ? START_POLL_MS : SLOW_POLL_MS;
      await sleep(pause);
      waited += pause;
      let isSent = false;
      try {
        const agent = await agentIn(pane);
        // herdr can give a closed pane's id to another one: its terminal tells them apart.
        const isSame = Boolean(agent) && (!held.terminalId || agent.terminal_id === held.terminalId);
        misses = isSame ? 0 : misses + 1;
        if (isSame && isReady(agent)) {
          return await promptUntilTaken(pane, held.text, () => {
            if (!isSent) forgetHeld(pane);
            isSent = true;
          });
        }
      } catch (err) {
        if (isSent) throw err;
      }
    }
    forgetHeld(pane);
  }

  const deliverHeld = (pane) => promptOnceAnswered(pane).catch((err) => warn(`claudar: the first prompt of ${pane} may not have been taken: ${err.message}`));

  async function holdPrompt(pane, text) {
    heldPrompts[pane] = { text, terminalId: (await agentIn(pane).catch(() => null))?.terminal_id ?? null };
    save();
  }

  return {
    resumeHeldPrompts: () => Promise.all(Object.keys(heldPrompts).map(deliverHeld)),
    // A bare CLI the developer looks at, to answer what Claudar never answers for them.
    async openClaude(cwd, label) {
      mkdirSync(cwd, { recursive: true });
      await herdr.sendInput(await openTab(cwd, label), { text: 'claude', keys: ['Enter'] });
    },
    // beforeStart runs once the new tab is open: closing the old one first would lose a space it was alone in.
    async resume({ sessionId, cwd, label, args = [], isRemote = true, workspaceId = null, focus = true, beforeStart = async () => {} }) {
      if (!UUID.test(String(sessionId))) throw new BadRequest('session id');
      const line = checkedLine(['--resume', sessionId, ...args], isRemote);
      const pane = await openTab(cwd, label, workspaceId, focus);
      try {
        await beforeStart();
      } catch (err) {
        await herdr.closePane(pane).catch(() => {});
        throw err;
      }
      await herdr.sendInput(pane, { text: line, keys: ['Enter'] });
      return { pane };
    },
    async start({ cwd, prompt, label, args = [], workspaceId = null, isRemote = true }) {
      const text = String(prompt ?? '');
      const line = checkedLine(args, isRemote);
      await folderSettled(cwd);
      const pane = await openTab(cwd, label, workspaceId);
      // No --name: the label names the herdr tab only, so Claude Code keeps titling the session from its context.
      await herdr.sendInput(pane, { text: line, keys: ['Enter'] });
      if (!text.trim()) return { pane };
      if (await waitForAgent(pane) === 'held') {
        await holdPrompt(pane, text);
        // Not enumerable: the routes send this answer to the page.
        return Object.defineProperty({ pane, isWaiting: true }, 'delivered', { value: deliverHeld(pane) });
      }
      await promptUntilTaken(pane, text);
      return { pane };
    },
  };
}

// Which herdr space a new session opens in. No repo: the root space, created when there is none.
// A repo: the space that sits on that repo, when one does; otherwise herdr's focused one ({}).
export const ROOT_SPACE = 'root';
export function workspaceFor({ repo, workspaces = [], rootLabel = profile().rootSpace || ROOT_SPACE }) {
  if (!repo) {
    const root = workspaces.find((w) => String(w.label ?? '').toLowerCase() === rootLabel.toLowerCase());
    return root ? { workspaceId: root.workspace_id } : { create: { label: rootLabel } };
  }
  const own = workspaces.find((w) => w.worktree?.repo_name === repo) ?? workspaces.find((w) => w.label === repo);
  return own ? { workspaceId: own.workspace_id } : {};
}

// The herdr space a session started in a repo goes to, the root one made when it is missing.
export async function spaceIdFor({ herdr, repo, projectsHome }) {
  const place = workspaceFor({ repo, workspaces: (await herdr.snapshot()).workspaces });
  if (!place.create) return place.workspaceId ?? null;
  return (await herdr.createWorkspace({ cwd: projectsHome, label: place.create.label }))?.workspace_id ?? null;
}

export function decodeStart(param) {
  try {
    const value = JSON.parse(Buffer.from(String(param), 'base64url').toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.prompt !== 'string') return null;
    const text = (v) => (typeof v === 'string' ? v : null);
    return { title: text(value.title), prompt: value.prompt, repo: text(value.repo), todo: text(value.todo) };
  } catch {
    return null;
  }
}
