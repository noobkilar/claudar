import { execFile } from 'node:child_process';

const run = (file, args) => new Promise((resolve, reject) => {
  execFile(file, args, { timeout: 30_000, maxBuffer: 4 << 20 }, (err, stdout, stderr) => (err ? reject(Object.assign(err, { stderr })) : resolve(stdout)));
});

const STATES = { OPEN: 'open', OPENED: 'open', MERGED: 'merged', CLOSED: 'closed', LOCKED: 'open' };

// Only a URL that is exactly a pull request of the work's own repository, on a declared host.
export function pullRefOf(url, forges, remote) {
  if (typeof url !== 'string' || /\s/.test(url)) return null;
  const parsed = forges.parseUrl(url);
  if (!parsed || url !== forges.webLink(parsed)) return null;
  const host = parsed.host ?? forges.defaultHost(parsed.forge);
  if (parsed.project !== remote?.project) return null;
  if (remote.host && forges.knownHost(parsed.forge, remote.host) !== host) return null;
  return { forge: parsed.forge, host, project: parsed.project, iid: parsed.iid };
}

const urlOf = ({ host, project, iid, forge }) => (forge === 'github'
  ? `https://${host}/${project}/pull/${iid}`
  : `https://${host}/${project}/-/merge_requests/${iid}`);
const glabTarget = (ref) => [String(ref.iid), '--repo', `${ref.host}/${ref.project}`];

function failure(err) {
  const first = String(err?.stderr || err?.message || 'forge command failed').split('\n').find((l) => l.trim()) ?? 'forge command failed';
  return new Error(first.trim().slice(0, 300));
}

// Never a squash, an admin override or an auto-merge: the forge merges this commit or nothing.
export function createMerger({ exec = run } = {}) {
  const call = (file, args) => exec(file, args).catch((err) => { throw failure(err); });
  return {
    async view(ref) {
      const isGithub = ref.forge === 'github';
      const out = isGithub
        ? await call('gh', ['pr', 'view', urlOf(ref), '--json', 'state,headRefOid'])
        : await call('glab', ['mr', 'view', ...glabTarget(ref), '--output', 'json']);
      let data;
      try { data = JSON.parse(out); } catch { throw failure(new Error('the forge CLI answered with something that is not JSON')); }
      return { state: STATES[String(data?.state).toUpperCase()] ?? 'closed', headSha: (isGithub ? data?.headRefOid : data?.sha) ?? '' };
    },
    async merge(ref, sha) {
      if (typeof sha !== 'string' || !/^[0-9a-f]{40}$/.test(sha)) throw new Error('not a full commit sha');
      if (ref.forge === 'github') await call('gh', ['pr', 'merge', urlOf(ref), '--merge', '--match-head-commit', sha]);
      else await call('glab', ['mr', 'merge', ...glabTarget(ref), '--sha', sha, '--auto-merge=false', '--yes']);
    },
  };
}
