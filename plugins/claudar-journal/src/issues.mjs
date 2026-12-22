// The GitHub and GitLab issues behind GH-<n> and GL-<n> tickets, stored like the Jira statuses.
import { execFileSync } from 'node:child_process';
import { basename } from 'node:path';
import { forgeOf, ghCli, glabApi } from './forge.mjs';

const TTL_MS = 5 * 60 * 1000;
const FORGES = { GH: 'github', GL: 'gitlab' };

export function forgeKey(key) {
  const m = /^(GH|GL)-([1-9]\d*)$/.exec(key ?? '');
  return m && { forge: FORGES[m[1]], number: Number(m[2]) };
}

function lookAt(cwd) {
  const git = (...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    return { repo: basename(git('rev-parse', '--show-toplevel')), remote: git('remote', 'get-url', 'origin') };
  } catch {
    return null;
  }
}

// An issue number means nothing without its repository: guessing between two would show a wrong title.
export function issueRef(places, forge, { look = lookAt, refOf }) {
  const seen = places.flatMap(({ repo, cwds }) => cwds.map((cwd) => {
    const at = look(cwd);
    const ref = at && refOf(at.remote);
    return ref?.forge === forge ? { ref, isOwn: at.repo === repo } : null;
  })).filter(Boolean);
  const own = seen.find((s) => s.isOwn);
  if (own) return own.ref;
  const projects = new Map(seen.map((s) => [`${s.ref.host}/${s.ref.project}`, s.ref]));
  return projects.size === 1 ? [...projects.values()][0] : null;
}

export async function readIssue(ref, number, { gh = ghCli, ...options } = {}) {
  try {
    const issue = ref.forge === 'github'
      ? JSON.parse(await gh(['issue', 'view', String(number), '--repo', `${ref.host}/${ref.project}`, '--json', 'title,state,closedAt,url,assignees']))
      : JSON.parse(await glabApi(ref, `issues/${number}`, options));
    const closedAt = issue.closedAt ?? issue.closed_at;
    const isOpen = /^open/i.test(issue.state);
    const url = issue.url && ref.forge === 'github' ? issue.url : issue.web_url;
    return {
      title: issue.title ?? null,
      assignee: issue.assignees?.[0]?.name || issue.assignees?.[0]?.login || null,
      current: isOpen ? 'Open' : 'Closed',
      transitions: !isOpen && closedAt ? [{ from: 'Open', to: 'Closed', at: new Date(closedAt).toISOString() }] : [],
      url: /^https?:\/\//.test(url ?? '') ? url : null,
      ref,
      fetchedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

// wanted: [{ ticket, places: [{ repo, cwds }] }]. A ticket that is not a forge issue is left alone.
export async function refreshIssues(wanted, { statuses, write, hosts = {}, env = process.env, now = Date.now(), ...clis }) {
  const looked = new Map();
  const look = (cwd) => {
    if (!looked.has(cwd)) looked.set(cwd, lookAt(cwd));
    return looked.get(cwd);
  };
  const read = await Promise.all(wanted.map(async ({ ticket, places }) => {
    const key = forgeKey(ticket);
    if (!key) return null;
    const known = statuses[ticket];
    const ref = issueRef(places, key.forge, { look, refOf: (remote) => forgeOf(remote, env, hosts) }) ?? known?.ref;
    if (!ref) return null;
    const isFresh = known?.ref?.host === ref.host && known.ref.project === ref.project && now - Date.parse(known.fetchedAt) < TTL_MS;
    const entry = isFresh ? null : await readIssue(ref, key.number, { hosts, env, ...clis });
    return entry && [ticket, entry];
  }));
  for (const found of read.filter(Boolean)) write(...found);
}
