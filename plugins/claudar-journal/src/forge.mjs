// The pull or merge requests a commit belongs to: GitHub through gh, GitLab through glab, else with
// the developer's own GITLAB_TOKEN. The plugin is installed alone, so it shares no module with Claudar.
import { execFile } from 'node:child_process';

const CONCURRENCY = 6;
const MAX_COMMITS = 80;

const run = (bin) => (args, env = process.env) => new Promise((resolve, reject) => {
  execFile(bin, args, { env, timeout: 10_000, maxBuffer: 4 << 20 }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
});
export const ghCli = run('gh');
export const glabCli = run('glab');

const addressOf = (value) => String(value ?? '').trim().replace(/^[a-z]+:\/\//i, '').replace(/\/+$/, '');
const hostNameOf = (value) => addressOf(value).replace(/[/:].*$/, '').toLowerCase();

const PUBLIC_HOSTS = { github: 'github.com', gitlab: 'gitlab.com' };
const ENV_HOSTS = { github: 'GH_HOST', gitlab: 'GITLAB_HOST' };

// The environment wins over the profile: it is what gh and glab themselves obey.
const addressesOf = (forge, env, hosts) => [env[ENV_HOSTS[forge]], hosts[forge], PUBLIC_HOSTS[forge]].flat().filter(Boolean).map(addressOf);
const addressFor = ({ forge, host }, env, hosts) => addressesOf(forge, env, hosts).find((a) => hostNameOf(a) === host) ?? host;

export function forgeOf(remote, env = process.env, hosts = {}) {
  const text = String(remote ?? '').trim();
  const m = /^(?:https?|ssh|git):\/\/(?:[^/@]*@)?([^/:]+)(?::\d+)?\/(.+)$/.exec(text) ?? /^(?:[\w.-]+@)?([\w.-]{2,}):(?!\/)(.+)$/.exec(text);
  if (!m) return null;
  const host = m[1].toLowerCase();
  const forge = Object.keys(PUBLIC_HOSTS).find((f) => addressesOf(f, env, hosts).some((a) => hostNameOf(a) === host));
  if (!forge) return null;
  const [, ...prefix] = forge === 'gitlab' ? addressFor({ forge, host }, env, hosts).split('/') : [];
  const path = prefix.length && m[2].startsWith(`${prefix.join('/')}/`) && text.startsWith('http') ? m[2].slice(prefix.join('/').length + 1) : m[2];
  return { forge, project: path.replace(/\/+$/, '').replace(/\.git$/, ''), host };
}

// A token is for one host: it is never sent to another.
const tokenHost = (env, hosts) => hostNameOf(addressesOf('gitlab', env, hosts)[0]);

const GITLAB_TOKENS = ['GITLAB_TOKEN', 'GITLAB_ACCESS_TOKEN', 'OAUTH_TOKEN'];

export function glabApi(ref, path, { glab = glabCli, env = process.env, hosts = {} } = {}) {
  const own = Object.fromEntries(Object.entries(env).filter(([name]) => ref.host === tokenHost(env, hosts) || !GITLAB_TOKENS.includes(name)));
  const [authority] = addressFor(ref, env, hosts).split('/');
  return glab(['api', '--hostname', authority, `projects/${encodeURIComponent(ref.project)}/${path}`], own);
}

async function githubReader({ project, host }, { exec = ghCli }) {
  return async (sha) => {
    const pulls = JSON.parse(await exec(['api', '--hostname', host, `repos/${project}/commits/${sha}/pulls`]));
    return pulls.map((p) => ({ iid: p.number, state: p.merged_at ? 'merged' : p.state === 'open' ? 'opened' : p.state, url: p.html_url, title: p.title }));
  };
}

async function gitlabReader(ref, options) {
  const { env = process.env, hosts = {}, fetchImpl = fetch } = options;
  const token = ref.host === tokenHost(env, hosts) ? env.GITLAB_TOKEN : null;
  const withToken = async (path) => {
    const res = await fetchImpl(`https://${addressFor(ref, env, hosts)}/api/v4/projects/${encodeURIComponent(ref.project)}/${path}`, { headers: { 'PRIVATE-TOKEN': token }, signal: AbortSignal.timeout(10_000) });
    return res.ok ? res.json() : [];
  };
  return async (sha) => {
    const path = `repository/commits/${sha}/merge_requests`;
    let found;
    try {
      found = JSON.parse(await glabApi(ref, path, options));
    } catch (e) {
      if (!token) throw e;
      found = await withToken(path);
    }
    return found.map((m) => ({ iid: m.iid, state: m.state, url: m.web_url, title: m.title }));
  };
}
export async function commitRequests(ref, shas, options = {}) {
  const read = ref ? await (ref.forge === 'github' ? githubReader : gitlabReader)(ref, options) : null;
  if (!read) return {};
  const out = {};
  const queue = shas.slice(0, MAX_COMMITS);
  const worker = async () => {
    for (let sha = queue.shift(); sha; sha = queue.shift()) out[sha] = await read(sha).catch(() => []);
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return out;
}
