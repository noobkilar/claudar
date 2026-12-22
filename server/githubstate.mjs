import { execFile } from 'node:child_process';
import { createForges } from '../web/forge.js';
import { profile } from './profile.mjs';

const gh = (args) => new Promise((resolve, reject) => {
  execFile('gh', args, { timeout: 15_000, maxBuffer: 4 << 20 }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
});

const FIELDS = 'number,title,state,isDraft,mergeStateStatus,statusCheckRollup,latestReviews,author,url';
const FAILED = new Set(['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE']);
const UNFINISHED = new Set(['PENDING', 'EXPECTED', 'QUEUED', 'IN_PROGRESS', 'WAITING', 'REQUESTED']);
const STATES = { OPEN: 'opened', MERGED: 'merged', CLOSED: 'closed' };
const THREADS = 'query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){pullRequest(number:$number){reviewThreads(first:100){nodes{isResolved}}}}}';

// A check run carries status and conclusion, a commit status only a state.
function pipelineOf(checks = []) {
  if (!checks.length) return null;
  const results = checks.map((c) => c.conclusion || c.state || c.status);
  if (results.some((r) => FAILED.has(r))) return 'failed';
  return results.some((r) => UNFINISHED.has(r)) ? 'running' : 'success';
}

const summaryOf = (pr) => ({
  state: STATES[pr.state] ?? null, title: pr.title, isDraft: Boolean(pr.isDraft),
  mergeStatus: pr.mergeStateStatus?.toLowerCase() ?? null, pipeline: pipelineOf(pr.statusCheckRollup),
});

// The live state of a pull request, in the shape of a merge request's, read through gh, which
// carries its own authentication: Claudar holds no GitHub token.
export function createGithubState({ exec = gh, ttlMs = 60_000, now = Date.now, forges = () => createForges(profile()) } = {}) {
  const cache = new Map();
  const logins = new Map();
  const cached = async (key, read, fresh = false) => {
    const hit = cache.get(key);
    if (!fresh && hit && now() - hit.at < ttlMs) return hit.value;
    const value = await read().catch(() => null);
    cache.set(key, { at: now(), value });
    return value;
  };
  const hostOf = (ref) => ref.host ?? forges().defaultHost('github');
  const hostArgs = (ref) => (ref.host || hostOf(ref) !== 'github.com' ? ['--hostname', hostOf(ref)] : []);
  const repoOf = (ref) => (hostArgs(ref).length ? `${hostOf(ref)}/${ref.project}` : ref.project);
  const view = async (ref) => JSON.parse(await exec(['pr', 'view', String(ref.iid), '--repo', repoOf(ref), '--json', FIELDS]));
  const myLogin = (ref) => {
    const host = hostOf(ref);
    if (!logins.has(host)) logins.set(host, exec(['api', ...hostArgs(ref), 'user']).then((u) => JSON.parse(u).login ?? null).catch(() => { logins.delete(host); return null; }));
    return logins.get(host);
  };
  // gh pr view does not say whether a review thread is unresolved.
  const hasOpenThreads = async (ref) => {
    const [owner, name] = ref.project.split('/');
    const answer = JSON.parse(await exec(['api', 'graphql', ...hostArgs(ref), '-f', `query=${THREADS}`, '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `number=${ref.iid}`]));
    return answer.data.repository.pullRequest.reviewThreads.nodes.some((t) => !t.isResolved);
  };

  return {
    async ofBranch({ project, branch, host } = {}) {
      if (!project || !branch) return null;
      const on = host ? { host } : {};
      return cached(`branch:${hostOf(on)}|${project}:${branch}`, async () => {
        const [pr] = JSON.parse(await exec(['pr', 'list', '--repo', repoOf({ ...on, project }), '--head', branch, '--state', 'all', '--limit', '1', '--json', FIELDS]));
        return pr ? { forge: 'github', project, ...on, iid: pr.number, link: pr.url, ...summaryOf(pr) } : null;
      });
    },
    async of(ref) {
      if (!ref?.project || !ref?.iid) return null;
      return cached(`pr:${hostOf(ref)}|${ref.project}#${ref.iid}`, async () => summaryOf(await view(ref)));
    },
    async review(ref, { fresh = false } = {}) {
      if (!ref?.project || !ref?.iid) return null;
      return cached(`review:${hostOf(ref)}|${ref.project}#${ref.iid}`, async () => {
        const [pr, login, isOpen] = await Promise.all([view(ref), myLogin(ref), hasOpenThreads(ref).catch(() => false)]);
        const approvedBy = (pr.latestReviews ?? []).filter((r) => r.state === 'APPROVED').map((r) => r.author?.login).filter(Boolean);
        return {
          ...summaryOf(pr), author: pr.author?.login ?? null, link: pr.url ?? null,
          approvedBy, isApprovedByMe: Boolean(login && approvedBy.includes(login)), hasOpenThreads: isOpen,
        };
      }, fresh);
    },
  };
}
