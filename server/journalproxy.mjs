// The day journal under /journal/. Access is checked by the caller; only the page's own scripts run,
// since it now shares Claudar's origin. Its server, on a port of its own, answers this proxy only.
import { createHash, randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { Worker } from 'node:worker_threads';
import { createCalendarList, createCalendarSync } from './journalsync.mjs';

const policyOf = (html) => {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  return `default-src 'self'; script-src ${scripts.join(' ')}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'self'`;
};

const reply = (res, status, json) => res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(json));

async function calendarRequest(req, res, answer) {
  let body = '';
  for await (const chunk of req) if ((body += chunk).length > 1_000) return reply(res, 413, { error: 'too large' });
  try {
    reply(res, 200, await answer(JSON.parse(body || '{}')));
  } catch (err) {
    reply(res, 400, { error: err.message });
  }
}

export function createJournal({ sync = createCalendarSync(), list = createCalendarList() } = {}) {
  const own = { '/journal/sync': (body) => sync(body.day), '/journal/calendars': () => list() };
  const secret = randomBytes(32).toString('hex');
  let worker = null;
  let port = null;

  const start = () => port ??= new Promise((resolve, reject) => {
    worker = new Worker(new URL('./journal-worker.mjs', import.meta.url), { workerData: { secret } });
    worker.unref();
    const stopped = (err) => { port = null; reject(err instanceof Error ? err : new Error('the journal stopped')); };
    worker.once('message', resolve);
    worker.once('error', stopped);
    worker.once('exit', stopped);
  });

  async function handle(req, res) {
    if (req.url === '/journal') return res.writeHead(308, { location: '/journal/' }).end();
    if (req.method === 'POST' && Object.hasOwn(own, req.url)) return calendarRequest(req, res, own[req.url]);
    const target = await start();
    const headers = { host: `127.0.0.1:${target}`, 'x-claudar-secret': secret, 'content-type': req.headers['content-type'] ?? 'application/json' };
    const upstream = request({ host: '127.0.0.1', port: target, method: req.method, path: req.url.slice('/journal'.length), headers }, (answer) => {
      const type = answer.headers['content-type'] ?? '';
      if (!type.startsWith('text/html')) {
        res.writeHead(answer.statusCode, { 'content-type': type, 'cache-control': 'no-store' });
        return answer.pipe(res);
      }
      const chunks = [];
      answer.on('data', (c) => chunks.push(c));
      answer.on('end', () => {
        const html = Buffer.concat(chunks).toString('utf8');
        res.writeHead(answer.statusCode, { 'content-type': type, 'cache-control': 'no-store', 'content-security-policy': policyOf(html) });
        res.end(html);
      });
    });
    upstream.on('error', () => res.writeHead(502).end());
    req.pipe(upstream);
  }

  const close = async () => { const running = worker; worker = null; port = null; await running?.terminate(); };

  return { handle, close };
}
