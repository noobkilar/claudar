// The repositories of the workspace that live on a forge, one per project.
export async function forgeRepos({ names, dirOf, forges, remoteOf }) {
  const found = await Promise.all(names.map(async (repo) => {
    const ref = forges.parseRemote(await remoteOf(dirOf(repo)).catch(() => ''));
    return ref && { repo, forge: ref.forge, host: ref.host ?? forges.defaultHost(ref.forge), project: ref.project };
  }));
  const byProject = new Map();
  for (const r of found.filter(Boolean)) {
    const key = `${r.host}/${r.project}`.toLowerCase();
    if (!byProject.has(key)) byProject.set(key, r);
  }
  return [...byProject.values()];
}
