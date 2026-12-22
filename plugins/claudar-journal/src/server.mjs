// The board's server: 127.0.0.1 only, and a Host check so a page on another origin cannot reach it
// through DNS rebinding. Every request but the sign-in needs the secret or the access cookie: the
// machine's other accounts reach 127.0.0.1 too.
import { readAppearance } from './appearance.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { NoActivity, SESSION, TICKET, buildFor, conversationOf, findTicket, forgeIssue, ledgerFor, loggedDays, ticketsSince } from './build.mjs';
import { fetchIssue, jiraCredentials, jiraSettings, ticketKey } from './jira.mjs';
import { ticketGraphs } from './build.mjs';
import { forgeKey } from './issues.mjs';
import { publicSettings, readConfig, writeSettings } from './config.mjs';
import { appendAnswer, appendReport, readReports, writeStatus } from './store.mjs';
import { accessPage, isSame } from './access.mjs';

const PAGE = new URL('../page/out.html', import.meta.url).pathname;
const MAX_BODY = 64 * 1024;
// The board needs the Jira site for its links and the default project for a bare number.
function settingsView() {
  const { site, project } = jiraSettings();
  const settings = publicSettings(readConfig());
  return { ...settings, language: readAppearance().language ?? settings.language, jira: { site, project } };
}

export const ANSWER_KINDS = ['label', 'ticket', 'ignore'];

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > MAX_BODY) {
        reject(new Error('body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(data || '{}'));
      } catch (e) {
        reject(e);
      }
    });
  });
}

async function route(req, res, timeZone) {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && pathname === '/') {
    if (!existsSync(PAGE)) return send(res, 503, 'The board page is not built: run node build.mjs in the plugin.', 'text/plain');
    const { variant, css } = readAppearance();
    const appearance = JSON.stringify({ variant, css }).replace(/</g, '\\u003c');
    return send(res, 200, readFileSync(PAGE, 'utf8').replace('var appearance = null;', () => `var appearance = ${appearance};`), 'text/html');
  }
  if (req.method === 'GET' && pathname === '/api/days') return send(res, 200, { days: loggedDays() });
  if (req.method === 'GET' && pathname === '/api/settings') return send(res, 200, settingsView());
  if (req.method === 'POST' && pathname === '/api/settings') {
    try {
      writeSettings(await readBody(req));
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
    return send(res, 200, settingsView());
  }
  if (req.method === 'GET' && pathname === '/api/ticket-graph') {
    const params = new URL(req.url, 'http://localhost').searchParams;
    const ticket = params.get('ticket') ?? '';
    const repos = (params.get('repos') ?? '').split(',').filter(Boolean).slice(0, 6);
    if (!TICKET.test(ticket) || !repos.length || repos.some((r) => !r.startsWith('/') || r.split('/').includes('..'))) return send(res, 400, { error: 'ticket and absolute repository paths are required' });
    return send(res, 200, { ticket, repos: await ticketGraphs(ticket, repos) });
  }
  if (req.method === 'GET' && pathname === '/api/tickets') return send(res, 200, { tickets: await ticketsSince() });
  const jiraKey = /^\/api\/jira\/([^/]+)$/.exec(pathname)?.[1];
  if (req.method === 'GET' && jiraKey !== undefined) {
    const jira = jiraSettings();
    const key = ticketKey(decodeURIComponent(jiraKey), jira.project);
    if (!key) return send(res, 400, { error: 'a ticket key such as ABC-1234, or its number when the profile names a ticket prefix' });
    if (forgeKey(key)) {
      const entry = await forgeIssue(key, timeZone);
      return entry ? send(res, 200, { ticket: key, ...entry }) : send(res, 404, { error: `${key} could not be read from its forge` });
    }
    if (!jira.site) return send(res, 501, { error: 'Jira is off: no jira.site in the Claudar profile' });
    const creds = jiraCredentials(process.env, jira.tokenFile);
    if (!creds) return send(res, 501, { error: `no Atlassian token: ${jira.tokenFile ?? 'no jira.tokenFile in the Claudar profile'}` });
    const issue = await fetchIssue(key, { creds, site: jira.site });
    if (!issue) return send(res, 404, { error: `${key} does not exist in Jira` });
    writeStatus(key, issue);
    return send(res, 200, { ticket: key, ...issue });
  }
  if (req.method === 'GET' && pathname === '/api/conversation') {
    const params = new URL(req.url, 'http://localhost').searchParams;
    const [session, from, to] = [params.get('session') ?? '', Date.parse(params.get('from') ?? ''), Date.parse(params.get('to') ?? '')];
    if (!SESSION.test(session) || Number.isNaN(from) || Number.isNaN(to)) return send(res, 400, { error: 'session (a session id), from and to (ISO instants) are required' });
    return send(res, 200, await conversationOf(session, from, to));
  }
  if (req.method === 'GET' && pathname === '/api/find') {
    const ticket = new URL(req.url, 'http://localhost').searchParams.get('ticket') ?? '';
    if (!TICKET.test(ticket)) return send(res, 400, { error: 'ticket must look like ABC-1234' });
    return send(res, 200, await findTicket(ticket, timeZone));
  }
  const day = /^\/api\/day\/(\d{4}-\d{2}-\d{2})$/.exec(pathname)?.[1];
  if (req.method === 'GET' && day) return send(res, 200, await buildFor(day, timeZone));
  const ledgerDay = /^\/api\/ledger\/(\d{4}-\d{2}-\d{2})$/.exec(pathname)?.[1];
  if (req.method === 'GET' && ledgerDay) return send(res, 200, await ledgerFor(ledgerDay, timeZone));
  if (req.method === 'POST' && pathname === '/api/answer') {
    const answer = await readBody(req);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(answer.day ?? '') || typeof answer.target !== 'string' || !ANSWER_KINDS.includes(answer.kind)) return send(res, 400, { error: 'day, target and kind (label, ticket, ignore) are required' });
    appendAnswer(answer);
    return send(res, 200, { ok: true, day: await buildFor(answer.day, timeZone) });
  }
  if (req.method === 'GET' && pathname === '/api/reports') return send(res, 200, { reports: readReports() });
  if (req.method === 'POST' && pathname === '/api/report') {
    appendReport(await readBody(req));
    return send(res, 200, { ok: true });
  }
  return send(res, 404, { error: 'not found' });
}

async function signIn(req, res, access) {
  let body = '';
  for await (const chunk of req) if ((body += chunk).length > 1_000) return send(res, 413, { error: 'too large' });
  if (!access.isCode(new URLSearchParams(body).get('code'))) return send(res, 401, accessPage({ isWrong: true }), 'text/html');
  res.writeHead(303, { location: '/', 'set-cookie': access.setCookie(), 'cache-control': 'no-store' });
  res.end();
}

// `access` is what lets a browser in: none behind Claudar, whose proxy sends the secret.
export function startServer({ port, timeZone, secret, access = null }) {
  if (!secret) throw new Error('the journal is never served without a secret');
  const server = createServer(async (req, res) => {
    const bound = server.address().port;
    const own = [`127.0.0.1:${bound}`, `localhost:${bound}`];
    if (!own.includes(req.headers.host)) return send(res, 403, { error: 'forbidden host' });
    // Any page open in the browser can reach 127.0.0.1: refuse what another site sends.
    const origin = req.headers.origin;
    if (req.headers['sec-fetch-site'] === 'cross-site' || (origin && !own.some((h) => origin === `http://${h}`))) return send(res, 403, { error: 'forbidden origin' });
    const { pathname, searchParams } = new URL(req.url, 'http://localhost');
    if (access && req.method === 'GET' && pathname === '/api/ping') return send(res, 200, { proof: access.proofOf(searchParams.get('nonce') ?? '') });
    if (access && req.method === 'POST' && pathname === '/') return signIn(req, res, access).catch(() => res.destroy());
    if (!isSame(req.headers['x-claudar-secret'], secret) && !access?.hasCookie(req.headers.cookie)) {
      return access && req.method === 'GET' && pathname === '/' ? send(res, 401, accessPage(), 'text/html') : send(res, 403, { error: 'secret' });
    }
    // A JSON content type forces a CORS preflight, which a cross-site page cannot pass.
    if (req.method === 'POST' && !/^application\/json\b/.test(req.headers['content-type'] ?? '')) return send(res, 415, { error: 'application/json only' });
    try {
      await route(req, res, timeZone);
    } catch (e) {
      if (e instanceof NoActivity) return send(res, 404, { error: `no activity recorded for ${e.message}` });
      send(res, 400, { error: e.message });
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}
