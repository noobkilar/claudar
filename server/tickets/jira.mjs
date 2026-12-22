import { readFileSync, existsSync } from 'node:fs';

// The developer's open Jira tickets. The credentials are their Atlassian API token, read
// from an env file at call time and sent only to their Jira site.
const JQL = 'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC';
const JQL_ALL = 'assignee = currentUser() ORDER BY updated DESC';
// customfield_10020 is the Sprint field on a Jira Cloud site.
const SPRINT_FIELD = 'customfield_10020';
const FIELDS = ['summary', 'status', 'issuetype', 'updated', SPRINT_FIELD];

export function readEnvFile(path) {
  if (!path || !existsSync(path)) return {};
  const env = {};
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = /^\s*(?:export\s+)?([A-Z0-9_]+)=(.*)$/.exec(line);
    if (m) env[m[1]] = m[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return env;
}

function sprintOf(sprints) {
  const active = (Array.isArray(sprints) ? sprints : []).find((x) => x?.state === 'active');
  return { isInSprint: Boolean(active), sprint: active?.name ?? null };
}

export function ticketsOf(json, site = '') {
  return (json?.issues ?? []).map((i) => ({
    id: `jira:${i.key}`,
    source: 'jira',
    key: i.key,
    label: i.key,
    repo: null,
    title: i.fields?.summary ?? '',
    type: i.fields?.issuetype?.name ?? '',
    status: i.fields?.status?.name ?? '',
    statusCategory: i.fields?.status?.statusCategory?.key ?? null,
    isStarted: i.fields?.status?.statusCategory?.key === 'indeterminate',
    isMine: true,
    ...sprintOf(i.fields?.[SPRINT_FIELD]),
    updatedAt: i.fields?.updated ? new Date(i.fields.updated).toISOString() : null,
    url: `${site}/browse/${i.key}`,
  }));
}

export function createJiraSource({ envFile = null, env = null, site = null, fetch = globalThis.fetch } = {}) {
  return {
    id: 'jira',
    async list({ isAll = false } = {}) {
      const { ATLASSIAN_EMAIL: email, ATLASSIAN_TOKEN: token } = env ?? readEnvFile(envFile);
      if (!email || !token) return { tickets: [], why: 'no_credentials' };
      const res = await fetch(`${site}/rest/api/3/search/jql`, {
        method: 'POST',
        headers: { authorization: `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ jql: isAll ? JQL_ALL : JQL, fields: FIELDS, maxResults: 100 }),
      }).catch(() => null);
      if (!res?.ok) return { tickets: [], why: res ? `http_${res.status}` : 'network' };
      return { tickets: ticketsOf(await res.json(), site), why: null };
    },
  };
}
