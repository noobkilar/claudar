// Open GitHub issues of the workspace's repositories, through `gh`.
import { gather, runCli } from './cli.mjs';

const FIELDS = 'number,title,url,updatedAt,assignees,repository,state';

function ticketOf(issue, { host, repos, isMine }) {
  const project = issue.repository.nameWithOwner;
  const repo = repos.find((r) => r.project.toLowerCase() === project.toLowerCase())?.repo ?? issue.repository.name;
  return {
    id: `github:${host}/${project}#${issue.number}`,
    source: 'github',
    key: `GH-${issue.number}`,
    label: `${repo}#${issue.number}`,
    repo,
    title: issue.title ?? '',
    type: 'Issue',
    status: issue.state === 'closed' ? 'Fermée' : 'Ouverte',
    statusCategory: issue.state === 'closed' ? 'done' : 'new',
    isStarted: false,
    isMine,
    sprint: null,
    isInSprint: false,
    updatedAt: issue.updatedAt ? new Date(issue.updatedAt).toISOString() : null,
    url: issue.url,
  };
}

export function createGithubSource({ repos, exec = runCli }) {
  // The assigned ones are asked for apart, so the limit never drops them.
  const search = (host, asked, isAll) => {
    const args = ['search', 'issues', ...asked.flatMap((r) => ['--repo', r.project]), '--state', isAll ? 'all' : 'open', '--sort', 'updated', '--limit', '100', '--json', FIELDS];
    const read = async (extra, isMine) => JSON.parse(await exec('gh', [...args, ...extra], { env: { GH_HOST: host } })).map((i) => ticketOf(i, { host, repos: asked, isMine }));
    return gather([() => read([], false), () => read(['--assignee', '@me'], true)]);
  };

  // One repository the account cannot see can fail the whole search: ask for each, to keep the others.
  const readHost = async (host, asked, isAll) => {
    const grouped = await search(host, asked, isAll);
    if (!grouped.why || asked.length === 1 || ['no_cli', 'not_signed_in'].includes(grouped.why)) return grouped;
    return gather(asked.map((r) => () => search(host, [r], isAll)));
  };

  return {
    id: 'github',
    async list({ isAll = false } = {}) {
      const mine = (await repos()).filter((r) => r.forge === 'github');
      if (!mine.length) return { tickets: [], why: 'no_repos' };
      const byHost = Map.groupBy(mine, (r) => r.host);
      return gather([...byHost].map(([host, asked]) => () => readHost(host, asked, isAll)));
    },
  };
}
