// A reference to read from a forge. A host the profile does not declare gives none, so it
// reaches no CLI; a default host is left unsaid.
export function reviewRefOf(forges, { forge, project, iid, host }) {
  const known = host ? forges.knownHost(forge, host) : forges.defaultHost(forge);
  return known ? { forge, project, iid, ...(known === forges.defaultHost(forge) ? {} : { host: known }) } : null;
}

// An effect's object key, `mr:[github:][@<host>|]<project>!<iid>`.
export function liveRefOf(forges, object) {
  const [, github, host, project, iid] = /^mr:(github:)?(?:@([^|]+)\|)?(.+)!(\d+)$/.exec(object) ?? [];
  return project ? reviewRefOf(forges, { forge: github ? 'github' : 'gitlab', project, iid: Number(iid), host }) : null;
}
