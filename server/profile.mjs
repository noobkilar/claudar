// Everything that belongs to one workstation rather than to Claudar: where the repos live,
// the ticket keys, and the integrations. Read once from ~/.config/claudar/profile.json
// (CLAUDAR_PROFILE overrides the path); an integration absent from it is off.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const DEFAULT_PROFILE = Object.freeze({
  workspace: '~/projects',
  rootSpace: 'root',
  worktreeRoots: null,
  worktreesDir: null,
  startRepo: null,
  ticketPrefixes: null,
  ticketStartSteps: null,
  ticketSources: null,
  handoffDir: '~/.local/state/claudar/handoffs',
  jira: null,
  slack: null,
  gitlab: null,
  github: null,
  slots: null,
  e2eLockDir: null,
  apis: null,
  browser: null,
  modNoticeEndings: null,
  addons: null,
  missions: null,
  autoCompactWindow: 1_000_000,
  orchestratorModel: 'sonnet',
  screenshot: null,
  flows: null,
});

export const profilePath = () => process.env.CLAUDAR_PROFILE || join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'claudar', 'profile.json');

export const expandHome = (path) => (typeof path === 'string' ? path.replace(/^~(?=\/|$)/, homedir()) : path);

function expandAll(value) {
  if (typeof value === 'string') return expandHome(value);
  if (Array.isArray(value)) return value.map(expandAll);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, expandAll(v)]));
  return value;
}

export function parseProfile(text) {
  const raw = text ? JSON.parse(text) : {};
  const known = Object.fromEntries(Object.keys(DEFAULT_PROFILE).filter((k) => k in raw).map((k) => [k, raw[k]]));
  const merged = expandAll({ ...DEFAULT_PROFILE, ...known });
  // A setting of an older Claudar: the page names the addon that replaced it.
  const hasOldLayerUpdate = Boolean(raw.layerUpdate?.composeDir);
  return { ...merged, hasOldLayerUpdate, worktreeRoots: merged.worktreeRoots ?? [merged.workspace], apis: withQa(merged.apis, merged.workspace) };
}

// `<qa>` names the qa checkout inside the workspace, or beside it, for commands an API's identities run.
function withQa(apis, workspace) {
  if (!apis) return apis;
  const qa = [join(workspace, 'qa'), join(dirname(workspace), 'qa')].find((d) => existsSync(d));
  if (!qa) return apis;
  const swap = (v) => (typeof v === 'string' ? v.replaceAll('<qa>', qa) : Array.isArray(v) ? v.map(swap) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)])) : v);
  return swap(apis);
}

// One API of the profile by name, or its default one.
export function apiOf(name, p = profile()) {
  const wanted = name || p.apis?.default;
  const conf = wanted ? p.apis?.list?.[wanted] : null;
  if (!conf) {
    const err = new Error(wanted ? `no API named « ${wanted} » in the profile's apis.list` : 'no API given and no apis.default in the profile');
    err.code = 'no_api';
    throw err;
  }
  return { name: wanted, ...conf };
}

let cached = null;
export function profile() {
  if (cached) return cached;
  let text = '';
  try { text = readFileSync(profilePath(), 'utf8'); } catch {}
  try { cached = parseProfile(text); } catch (err) {
    process.emitWarning(`claudar profile ${profilePath()} unreadable (${err.message}); using defaults`);
    cached = parseProfile('');
  }
  return cached;
}

// The next profile() reads the file again.
export const forgetProfile = () => { cached = null; };

// Tests swap the profile; nothing else should.
export function useProfile(value) { cached = value ? parseProfile(JSON.stringify(value)) : null; }

export const TICKET_SOURCES = ['github', 'gitlab', 'jira'];
const FORGE_KEY_PREFIXES = { github: 'GH', gitlab: 'GL' };

export function ticketSourcesOf(p = profile()) {
  if (p.ticketSources == null) return p.jira?.site ? ['jira'] : [];
  return TICKET_SOURCES.filter((source) => [p.ticketSources].flat().includes(source));
}

// A ticket key: one of the profile's project prefixes, or any Jira-shaped key when none is set.
export function ticketSource(p = profile()) {
  const prefixes = (p.ticketPrefixes ?? []).filter((x) => /^[A-Z][A-Z0-9]*$/.test(x));
  const forges = ticketSourcesOf(p).map((source) => FORGE_KEY_PREFIXES[source]).filter(Boolean);
  return `(?:${prefixes.length ? [...new Set([...prefixes, ...forges])].join('|') : '[A-Z][A-Z0-9]{1,9}'})-\\d+`;
}

// What the page needs to know, without paths it has no use for.
export function publicProfile(p = profile()) {
  return {
    startRepo: p.startRepo,
    ticketSource: ticketSource(p),
    workspace: p.workspace,
    rootSpace: p.rootSpace || 'root',
    worktreeRoots: p.worktreeRoots,
    jiraSite: p.jira?.site ?? null,
    ticketSources: ticketSourcesOf(p),
    slackTeamId: p.slack?.teamId ?? null,
    gitlab: p.gitlab ?? null,
    github: p.github ?? null,
    has: {
      tickets: ticketSourcesOf(p).length > 0,
      oldLayerUpdate: p.hasOldLayerUpdate,
      slots: Boolean(p.slots),
    },
  };
}
