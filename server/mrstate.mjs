import { execFile } from 'node:child_process';
import { createForges } from '../web/forge.js';
import { profile } from './profile.mjs';

const glab = (args) => new Promise((resolve, reject) => {
  execFile('glab', args, { timeout: 15_000, maxBuffer: 4 << 20 }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
});

// The live state of a merge request a session opened, read through glab, which carries its own
// authentication: Claudar holds no GitLab token.
export function createMrState({ exec = glab, ttlMs = 60_000, now = Date.now, forges = () => createForges(profile()) } = {}) {
  const cache = new Map();
  const branches = new Map();
  const reviews = new Map();
  const logins = new Map();
  // glab asks its own default host unless told: said for every other one. The path prefix is its config's.
  const hostOf = (ref) => ref.host ?? forges().defaultHost('gitlab');
  const read = (ref, path) => exec(['api', ...(ref.host || hostOf(ref) !== 'gitlab.com' ? ['--hostname', hostOf(ref).split('/')[0]] : []), path]);
  const myName = (ref) => {
    const host = hostOf(ref);
    if (!logins.has(host)) logins.set(host, read(ref, 'user').then((u) => JSON.parse(u).username ?? null).catch(() => null).then((name) => { if (!name) logins.delete(host); return name; }));
    return logins.get(host);
  };
  const api = {
    // The newest MR whose source is this branch, any state, with its detail.
    async ofBranch({ project, branch, host } = {}) {
      if (!project || !branch) return null;
      const on = host ? { host } : {};
      const key = `${hostOf(on)}|${project}:${branch}`;
      const hit = branches.get(key);
      if (hit && now() - hit.at < ttlMs) return hit.value;
      let value = null;
      try {
        const [found] = JSON.parse(await read(on, `projects/${encodeURIComponent(project)}/merge_requests?source_branch=${encodeURIComponent(branch)}&state=all&order_by=updated_at&per_page=1`));
        if (found?.iid) {
          const detail = await api.of({ project, iid: found.iid, ...on });
          value = { iid: found.iid, link: found.web_url ?? null, project, ...on, ...(detail ?? {}) };
        }
      } catch {
        value = null;
      }
      branches.set(key, { at: now(), value });
      return value;
    },
    async of(ref) {
      if (!ref?.project || !ref?.iid) return null;
      const key = `${hostOf(ref)}|${ref.project}!${ref.iid}`;
      const hit = cache.get(key);
      if (hit && now() - hit.at < ttlMs) return hit.value;
      let value = null;
      try {
        const mr = JSON.parse(await read(ref, `projects/${encodeURIComponent(ref.project)}/merge_requests/${ref.iid}`));
        value = { state: mr.state, title: mr.title, isDraft: Boolean(mr.draft), mergeStatus: mr.detailed_merge_status ?? null, pipeline: mr.head_pipeline?.status ?? null };
      } catch {
        value = null;
      }
      cache.set(key, { at: now(), value });
      return value;
    },
    // What a review card shows: the state, who approved, whether the developer did. `fresh` skips the cache.
    async review(ref, { fresh = false } = {}) {
      if (!ref?.project || !ref?.iid) return null;
      const key = `${hostOf(ref)}|${ref.project}!${ref.iid}`;
      const hit = reviews.get(key);
      if (!fresh && hit && now() - hit.at < ttlMs) return hit.value;
      let value = null;
      try {
        const base = `projects/${encodeURIComponent(ref.project)}/merge_requests/${ref.iid}`;
        const [mr, approvals, mine] = await Promise.all([
          read(ref, base).then(JSON.parse),
          read(ref, `${base}/approvals`).then(JSON.parse).catch(() => null),
          myName(ref),
        ]);
        const approvedBy = (approvals?.approved_by ?? []).map((a) => a.user?.username).filter(Boolean);
        value = {
          title: mr.title, state: mr.state, isDraft: Boolean(mr.draft), mergeStatus: mr.detailed_merge_status ?? null,
          pipeline: mr.head_pipeline?.status ?? null, author: mr.author?.username ?? null, link: mr.web_url ?? null,
          approvedBy, isApprovedByMe: Boolean(mine && approvedBy.includes(mine)), hasOpenThreads: mr.blocking_discussions_resolved === false,
        };
      } catch {
        value = null;
      }
      reviews.set(key, { at: now(), value });
      return value;
    },
  };
  return api;
}
