// Open GitLab issues of the workspace's projects, through `glab`.
import { gather, runCli } from './cli.mjs';

function ticketOf(issue, { host, repo, project, isMine }) {
  return {
    id: `gitlab:${host}/${project}#${issue.iid}`,
    source: 'gitlab',
    key: `GL-${issue.iid}`,
    label: `${repo}#${issue.iid}`,
    repo,
    title: issue.title ?? '',
    type: 'Issue',
    status: issue.state === 'closed' ? 'Fermée' : 'Ouverte',
    statusCategory: issue.state === 'closed' ? 'done' : 'new',
    isStarted: false,
    isMine,
    sprint: null,
    isInSprint: false,
    updatedAt: issue.updated_at ? new Date(issue.updated_at).toISOString() : null,
    url: issue.web_url,
  };
}

export function createGitlabSource({ repos, exec = runCli }) {
  const api = async (host, path) => JSON.parse(await exec('glab', ['api', '--hostname', host, path]));

  const readHost = async (host, asked, isAll) => {
    const { username } = await api(host, 'user');
    return gather(asked.flatMap(({ repo, project }) => {
      const list = `projects/${encodeURIComponent(project)}/issues?state=${isAll ? 'all' : 'opened'}&order_by=updated_at&per_page=100`;
      const read = async (path, isMine) => (await api(host, path)).map((i) => ticketOf(i, { host, repo, project, isMine }));
      // The assigned ones are asked for apart, so the limit never drops them.
      return [() => read(list, false), () => read(`${list}&scope=all&assignee_username=${encodeURIComponent(username)}`, true)];
    }));
  };

  return {
    id: 'gitlab',
    async list({ isAll = false } = {}) {
      const mine = (await repos()).filter((r) => r.forge === 'gitlab');
      if (!mine.length) return { tickets: [], why: 'no_repos' };
      const byHost = Map.groupBy(mine, (r) => r.host);
      return gather([...byHost].map(([host, asked]) => () => readHost(host, asked, isAll)));
    },
  };
}
