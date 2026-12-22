// Jira over REST, for the board: its server has no MCP connector, so it uses the developer's own
// token. Where Jira is, and where the token lives, come from Claudar's profile
// (~/.config/claudar/profile.json, CLAUDAR_PROFILE): `jira.site`, `jira.tokenFile`, and the first of
// `ticketPrefixes` for a bare number. No https site there: Jira is off.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { profilePath, readProfile } from './profile.mjs';
import { statusEntryFromJira } from './store.mjs';

export { profilePath };

const expandHome = (path) => (path.startsWith('~/') ? join(homedir(), path.slice(2)) : path);

export function jiraSettings(path = profilePath()) {
  const raw = readProfile(path);
  const site = typeof raw.jira?.site === 'string' && /^https:\/\/\S+$/.test(raw.jira.site) ? raw.jira.site.replace(/\/+$/, '') : null;
  if (!site) return { site: null, tokenFile: null, project: null };
  const tokenFile = typeof raw.jira.tokenFile === 'string' && raw.jira.tokenFile ? expandHome(raw.jira.tokenFile) : null;
  const first = Array.isArray(raw.ticketPrefixes) ? raw.ticketPrefixes[0] : null;
  const project = typeof first === 'string' && /^[A-Z][A-Z0-9]+$/.test(first) ? first : null;
  return { site, tokenFile, project };
}

// A bare number is a ticket of the default project, when there is one.
export function ticketKey(input, project = jiraSettings().project) {
  const value = String(input ?? '').trim().toUpperCase();
  if (/^\d+$/.test(value)) return project ? `${project}-${value}` : null;
  return /^[A-Z][A-Z0-9]+-\d+$/.test(value) ? value : null;
}

export function jiraCredentials(env = process.env, path = jiraSettings().tokenFile) {
  if (env.ATLASSIAN_EMAIL && env.ATLASSIAN_TOKEN) return { email: env.ATLASSIAN_EMAIL, token: env.ATLASSIAN_TOKEN };
  if (!path) return null;
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return null;
  }
  const vars = Object.fromEntries(
    text.split('\n').map((l) => /^\s*(?:export\s+)?([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(l)).filter(Boolean).map(([, k, v]) => [k, v.replace(/^(['"])(.*)\1$/, '$2')]),
  );
  return vars.ATLASSIAN_EMAIL && vars.ATLASSIAN_TOKEN ? { email: vars.ATLASSIAN_EMAIL, token: vars.ATLASSIAN_TOKEN } : null;
}

// The same entry the skill stores from the connector: title, assignee, status changes, current status.
export async function fetchIssue(key, { creds, site = jiraSettings().site, fetchImpl = fetch }) {
  const res = await fetchImpl(`${site}/rest/api/3/issue/${encodeURIComponent(key)}?fields=summary,status,assignee&expand=changelog`, {
    headers: { authorization: `Basic ${Buffer.from(`${creds.email}:${creds.token}`).toString('base64')}`, accept: 'application/json' },
    signal: AbortSignal.timeout(10000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Jira answered ${res.status}`);
  return statusEntryFromJira(await res.json());
}

const SEARCH_CHUNK = 100;

// Titles only, a hundred keys per request. A key Jira does not return (deleted, or never existed)
// maps to null, so it is not asked again.
export async function searchTitles(keys, { creds, site = jiraSettings().site, fetchImpl = fetch }) {
  const titles = {};
  for (let i = 0; i < keys.length; i += SEARCH_CHUNK) {
    const chunk = keys.slice(i, i + SEARCH_CHUNK);
    const jql = encodeURIComponent(`key in (${chunk.join(', ')})`);
    const res = await fetchImpl(`${site}/rest/api/3/search/jql?jql=${jql}&fields=summary&maxResults=${SEARCH_CHUNK}`, {
      headers: { authorization: `Basic ${Buffer.from(`${creds.email}:${creds.token}`).toString('base64')}`, accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`Jira answered ${res.status}`);
    const found = Object.fromEntries(((await res.json()).issues ?? []).map((issue) => [issue.key, issue.fields?.summary ?? null]));
    for (const key of chunk) titles[key] = found[key] ?? null;
  }
  return titles;
}
