import { isPromptEmpty } from './suggestion.mjs';
import { holdsPrompt, opensPanel } from './outbox.mjs';
import { createServer as createHttpServer } from 'node:http';
import { timingSafeEqual, createHash, randomUUID } from 'node:crypto';
import { HerdrError } from './herdr.mjs';
import { subagentView } from './subagents.mjs';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { readLocal } from './localfile.mjs';
import { inlineScriptSources } from './csp.mjs';
import { accessPage } from './access.mjs';
import { proofOf } from './serverproof.mjs';
import { WEBAPP_FILES } from './webapp.mjs';
import { homedir } from 'node:os';

// Where a file Claude read may be shown from: the home and Claude Code's own temp directory.
const LOCAL_ROOTS = [homedir(), `/tmp/claude-${process.getuid?.() ?? 1000}`];
import { subagentsOf } from './transcripts.mjs';
import { setRemote } from './remote.mjs';
import { modStatusLines } from './modstatus.mjs';
import { createClaudeVersions } from './claudeversion.mjs';
import { draftOf, suggestionOf } from './suggestion.mjs';
import { resolveDraft } from './draft.mjs';
import { profile, publicProfile } from './profile.mjs';
import { webFile } from './installed.mjs';
import { sessionBuilds } from './outdated.mjs';
import { cleanTheme } from './theme.mjs';

export class BadRequest extends Error {
  constructor(message) {
    super(message);
    this.code = 'bad_request';
  }
}

const MAX_BODY_BYTES = 1 << 20;
// A pasted screenshot or an attached file, base64: 10 MB.
const MAX_IMAGE_BODY_BYTES = 14 << 20;
const PANE = /^[\w:.-]{1,64}$/;

function sameSecret(given, secret) {
  if (typeof given !== 'string') return false;
  const [left, right] = [Buffer.from(given), Buffer.from(secret)];
  return left.length === right.length && timingSafeEqual(left, right);
}

function readBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new BadRequest('body too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        const body = JSON.parse(raw);
        // Every route reads fields off the body.
        if (body === null) throw new SyntaxError('null body');
        resolve(body);
      } catch {
        reject(new BadRequest('invalid json'));
      }
    });
    req.on('error', reject);
  });
}

async function readForm(req, limit = 1024) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > limit) throw new BadRequest('body too large');
  }
  return new URLSearchParams(raw);
}

export const requirePane = (pane) => {
  if (typeof pane !== 'string' || !PANE.test(pane)) throw new BadRequest('pane');
  return pane;
};

// A file from the disk opened as a document of its own runs nothing and has no origin.
const LOCAL_FILE_POLICY = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-ancestors 'self'";

function send(res, { status = 200, json, text, type, raw }) {
  if (raw !== undefined) {
    res.writeHead(status, { 'content-type': type, 'cache-control': 'private, max-age=86400' });
    res.end(raw);
  } else if (json !== undefined) {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(json));
  } else if (text !== undefined) {
    res.writeHead(status, { 'content-type': type ?? 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
    res.end(text);
  } else {
    res.writeHead(status);
    res.end();
  }
}

const DISPLAY_MODES = new Set(['open', 'folded', 'hidden']);
const LAYOUT_PLACES = new Set(['outer', 'left', 'right', 'top', 'bottom', 'float', 'hidden']);
const ADDON_KEY = /^[a-z][a-z0-9_-]{0,30}$/;
const INSTALLED_PATH = /^\/x\/([a-z][a-z0-9-]{1,30})\/(.*)$/;
const CODE_TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const pick = (obj, keep) => Object.fromEntries(Object.entries(obj && typeof obj === 'object' ? obj : {}).filter(([k, v]) => ADDON_KEY.test(k) && keep(v)).slice(0, 80));

// The page sends the whole layout; only known shapes are kept.
function cleanLayout(raw) {
  const l = raw && typeof raw === 'object' ? raw : {};
  return {
    places: Object.fromEntries(Object.entries(pick(l.places, (p) => p && LAYOUT_PLACES.has(p.dock))).map(([k, p]) => [k, { dock: p.dock, order: Number(p.order) || 0, ...(p.isAtEnd === true && { isAtEnd: true }) }])),
    sizes: pick(l.sizes, Number.isFinite),
    floats: Object.fromEntries(Object.entries(pick(l.floats, (f) => f && [f.x, f.y, f.w, f.h].every(Number.isFinite))).map(([k, f]) => [k, { x: f.x, y: f.y, w: f.w, h: f.h }])),
    active: pick(l.active, (v) => typeof v === 'string' && ADDON_KEY.test(v)),
    second: pick(l.second, (v) => typeof v === 'string' && ADDON_KEY.test(v)),
    split: pick(l.split, (v) => Number.isFinite(v) && v > 0 && v < 1),
    collapsed: pick(l.collapsed, (v) => v === true),
  };
}

const SCREEN_KEYS = new Set(['Up', 'Down', 'Left', 'Right', 'Enter', 'Escape', 'Tab', 'Shift+Tab', 'Space', 'Backspace', 'PageUp', 'PageDown', 'Home', 'End']);

export function createServer({ hub, herdr, state, saveState, pageHtml, extensionId, routes = {}, onSelect = () => {}, images = null, files = null, outbox = null, skillsOf = () => [], catalog = null, installed = () => [], access = null, shareAppearance = () => {}, journal = null, loopWatch = null, staleSessions = async () => null, localRoots = LOCAL_ROOTS }) {
  const clients = new Set();
  let server;
  const claudeVersions = createClaudeVersions({ herdr });

  // A build id is the page's own hash: a page whose id is no longer current reloads itself.
  // The server is part of the build: a reinstall builds the page before it restarts Claudar.
  const bootId = randomUUID();
  const buildOf = (html) => createHash('sha256').update(bootId).update(html).digest('hex').slice(0, 12);
  const broadcast = (event, data) => {
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of clients) res.write(frame);
  };
  const present = (rows) => (hub.present ? hub.present(rows) : rows);
  hub.on('rows', (rows) => broadcast('rows', present(rows)));
  outbox?.events.on('outbox', (o) => broadcast('outbox', o));
  outbox?.events.on('sent', (s) => broadcast('outbox-sent', s));
  outbox?.events.on('unseen', (u) => broadcast('unseen', u));
  hub.on('entries', (e) => broadcast('entries', e));
  hub.on('reading', (r) => broadcast('reading', r));
  server = { broadcast };
  const typePrompt = (row, text, draft) => {
    const type = () => herdr.prompt(row.pane, text);
    return outbox ? outbox.deliver(row.sessionId, [{ text, draft: draft && typeof draft === 'object' ? draft : undefined }], type) : type();
  };

  const liveRowOf = (sessionId) => { const rows = hub.rows(); return [...rows.attended, ...rows.unattended].find((r) => r.sessionId === String(sessionId ?? '') && r.pane) ?? null; };
  const rowOfPane = (pane) => { const rows = hub.rows(); return [...rows.attended, ...rows.unattended].find((r) => r.pane === pane) ?? null; };
  const builtIn = {
    'POST /select': async ({ body }) => {
      const session = hub.session(String(body.sessionId ?? ''));
      if (!session) throw new BadRequest('unknown session');
      state.selected = session.sessionId;
      saveState(state);
      if (body.focus !== false && session.pane) await herdr.focus(session.pane).catch(() => {});
      onSelect(session, body);
      return { status: 204 };
    },
    'GET /session': async ({ url }) => {
      const session = hub.session(url.searchParams.get('sessionId') ?? '');
      return session ? { json: session } : { status: 404, json: { code: 'unknown_session' } };
    },
    'GET /subagent': async ({ url }) => {
      const id = url.searchParams.get('sessionId') ?? '';
      // A closed session is read from its transcript alone.
      const path = hub.session(id)?.path ?? hub.pathOf?.(id);
      const agent = path ? subagentsOf(path).find((a) => a.id === url.searchParams.get('agentId') || (url.searchParams.has('toolUseId') && a.meta?.toolUseId === url.searchParams.get('toolUseId'))) : null;
      if (!agent) return { status: 404, json: { code: 'unknown_subagent' } };
      return { json: subagentView(path, agent.id) };
    },
    'POST /prompt': async ({ body }) => {
      const text = String(body.text ?? '');
      if (!text.trim()) throw new BadRequest('empty prompt');
      const pane = requirePane(body.pane);
      const rows = hub.rows();
      const row = [...rows.attended, ...rows.unattended].find((r) => r.sessionId === body.sessionId);
      // Forced: typed into the session now, even mid-turn, past what Claudar holds. A question dialog
      // would swallow it, so a blocked session still refuses.
      if (body.isForced === true) {
        if (!row?.pane) return { status: 409, json: { code: 'not_live' } };
        if (row.status === 'blocked') return { status: 409, json: { code: 'agent_blocked' } };
        await typePrompt(row, text, body.draft);
        return { status: 204 };
      }
      // A panel command jumps the queue: it opens over a working session and starts no turn.
      const isPanel = opensPanel(text, row ? skillsOf(row.sessionId) : []);
      const isPanelNow = Boolean(row?.pane) && isPanel && row.status !== 'blocked' && !hub.isBusy?.(row.sessionId);
      // A question dialog would swallow it, and Claudar's own compaction turns must not take it.
      if (outbox && row && !isPanelNow && (holdsPrompt(row.status) || hub.isBusy?.(row.sessionId))) {
        const draft = body.draft && typeof body.draft === 'object' ? body.draft : { value: text, attached: [] };
        return { status: 202, json: { held: outbox.hold(row.sessionId, { text, draft }) } };
      }
      // Messages still held go first, and this one joins them in the same prompt.
      if (outbox && row?.pane && !isPanelNow && (outbox.list()[row.sessionId] ?? []).some((item) => !item.error)) {
        const draft = body.draft && typeof body.draft === 'object' ? body.draft : { value: text, attached: [] };
        const held = outbox.hold(row.sessionId, { text, draft });
        await outbox.flush([...rows.attended, ...rows.unattended]);
        return { status: 202, json: { held, isHeld: (outbox.list()[row.sessionId] ?? []).includes(held) } };
      }
      // Only a live session's own pane: a page's pane id may have been reused by a shell since.
      if (!row?.pane) return { status: 409, json: { code: 'not_live' } };
      // Its cache went cold on a large context: compact first, the message follows.
      if (outbox && !isPanelNow && await hub.compactIfCold?.(row).catch(() => false)) {
        const draft = body.draft && typeof body.draft === 'object' ? body.draft : { value: text, attached: [] };
        return { status: 202, json: { held: outbox.hold(row.sessionId, { text, draft }), reason: 'cold_cache' } };
      }
      try {
        await typePrompt(row, text, body.draft);
      } catch (err) {
        if (err?.code !== 'terminal_draft' || !outbox) throw err;
        // the developer left text in the terminal: the message waits for it to be sent or cleared.
        const draft = body.draft && typeof body.draft === 'object' ? body.draft : { value: text, attached: [] };
        return { status: 202, json: { held: outbox.hold(row.sessionId, { text, draft }), reason: 'terminal_draft' } };
      }
      return isPanel ? { json: { isPanel } } : { status: 204 };
    },
    // The terminal as Claude Code draws it, for the dialogs a slash command opens (/mcp, /context,
    // /config…) that never reach the transcript.
    'GET /screen': async ({ url }) => {
      const row = liveRowOf(url.searchParams.get('sessionId'));
      if (!row) return { status: 409, json: { code: 'not_live' } };
      const ansi = await herdr.read(row.pane, { source: 'visible', format: 'ansi' });
      return { json: { ansi, isPromptFree: isPromptEmpty(ansi), draft: draftOf(ansi), status: row.status } };
    },
    'POST /draft': async ({ body }) => {
      const row = liveRowOf(body.sessionId);
      if (!row) return { status: 409, json: { code: 'not_live' } };
      // Enter would answer a dialog and Escape would cut a turn: only a session at rest.
      if (!['idle', 'done'].includes(row.status)) return { status: 409, json: { code: 'not_at_rest' } };
      if (!['send', 'clear'].includes(body.action)) throw new BadRequest('unknown action');
      const result = await resolveDraft({ herdr, pane: row.pane, action: body.action, expected: String(body.draft ?? '') });
      if (result !== 'done') return { status: 409, json: { code: `draft_${result}` } };
      // Not after « send »: the session is about to work, and held messages wait for its next rest.
      if (body.action === 'clear') await outbox?.flush([...hub.rows().attended, ...hub.rows().unattended]);
      return { status: 204 };
    },
    'POST /keys': async ({ body }) => {
      const row = liveRowOf(body.sessionId);
      if (!row) return { status: 409, json: { code: 'not_live' } };
      const keys = Array.isArray(body.keys) ? body.keys.map(String).filter((k) => SCREEN_KEYS.has(k) || /^[\x20-\x7e]$/.test(k)) : [];
      if (keys.length) await herdr.sendKeys(row.pane, keys.slice(0, 20));
      if (typeof body.text === 'string' && body.text) await herdr.sendInput(row.pane, { text: body.text.slice(0, 500) });
      return { status: 204 };
    },
    // One held message typed into the session now, mid-turn included; it stays held when it cannot go.
    'POST /outbox/force': async ({ body }) => {
      const sessionId = String(body.sessionId ?? '');
      const item = (outbox?.list()[sessionId] ?? []).find((x) => x.id === String(body.id ?? ''));
      if (!item) return { status: 404, json: { code: 'unknown_message' } };
      const rows = hub.rows();
      const row = [...rows.attended, ...rows.unattended].find((r) => r.sessionId === sessionId);
      if (!row?.pane) return { status: 409, json: { code: 'not_live' } };
      if (row.status === 'blocked') return { status: 409, json: { code: 'agent_blocked' } };
      await typePrompt(row, item.text, item.draft);
      outbox.take(sessionId, item.id);
      outbox.events.emit('sent', { sessionId, item, isPanel: false });
      return { status: 204 };
    },
    'POST /outbox/take': async ({ body }) => {
      const item = outbox?.take(String(body.sessionId ?? ''), String(body.id ?? ''));
      return item ? { json: item } : { status: 404, json: { code: 'unknown_message' } };
    },
    'POST /unseen/forget': async ({ body }) => (outbox?.forget(String(body.sessionId ?? ''), String(body.id ?? '')) ? { status: 204 } : { status: 404, json: { code: 'unknown_message' } }),
    'GET /suggestion': async ({ url }) => ({ json: { text: suggestionOf(await herdr.read(requirePane(url.searchParams.get('pane')), { source: 'visible', format: 'ansi' })) } }),
    'GET /claude-version': async ({ url }) => ({ json: await claudeVersions.of(requirePane(url.searchParams.get('pane'))) }),
    // Each followed session's layer build and Claude Code, for « Relancer tout ».
    'GET /sessions/builds': async () => {
      const json = await sessionBuilds({
        rows: hub.rows().attended,
        staleByHook: await staleSessions(),
        claudeOf: (pane) => claudeVersions.of(pane).catch(() => null),
      });
      return { json };
    },
    'GET /modstatus': async ({ url }) => ({ json: { lines: modStatusLines(await herdr.read(requirePane(url.searchParams.get('pane')), { source: 'visible' })) } }),
    'POST /remote': async ({ body }) => {
      const row = rowOfPane(requirePane(body.pane));
      const isOn = body.on === true;
      if (row?.isRemoteReachable === isOn) return { status: 204 };
      // Typed into a working session the command is queued and the Escape that closes an unread
      // panel would cut the turn: only a session at rest is switched.
      if (!row || !['idle', 'done'].includes(row.status)) return { status: 409, json: { code: 'not_at_rest' } };
      await setRemote(herdr, row.pane, isOn);
      return { status: 204 };
    },
    'POST /interrupt': async ({ body }) => {
      const row = rowOfPane(requirePane(body.pane));
      // Escape on a session that just opened a dialog would answer it: only a working one is interrupted.
      if (row && row.status !== 'working') return { status: 409, json: { code: 'not_working' } };
      await herdr.sendKeys(row?.pane ?? body.pane, ['Escape']);
      return { status: 204 };
    },
    'POST /layout': async ({ body }) => {
      state.layout = cleanLayout(body.layout);
      saveState(state);
      return { status: 204 };
    },
    'POST /display': async ({ body }) => {
      const entries = Object.entries(body.display && typeof body.display === 'object' ? body.display : {});
      state.display = Object.fromEntries(entries.filter(([k, v]) => /^[a-z_]{1,20}$/.test(k) && DISPLAY_MODES.has(v)).slice(0, 40));
      saveState(state);
      return { status: 204 };
    },
    'POST /theme': async ({ body }) => {
      state.theme = cleanTheme(body.theme);
      saveState(state);
      shareAppearance();
      return { status: 204 };
    },
    'POST /image': async ({ body }) => {
      if (!images) return { status: 404, json: { code: 'not_found' } };
      const buffer = Buffer.from(String(body.data ?? ''), 'base64');
      if (!buffer.length) throw new BadRequest('empty image');
      return { json: images.save(buffer, String(body.type ?? '')) };
    },
    'POST /file': async ({ body }) => {
      if (!files) return { status: 404, json: { code: 'not_found' } };
      const buffer = Buffer.from(String(body.data ?? ''), 'base64');
      if (!buffer.length) throw new BadRequest('empty file');
      return { json: files.save(buffer, String(body.name ?? '')) };
    },
    'GET /image': async ({ url }) => {
      const image = images?.read(url.searchParams.get('name') ?? '');
      if (!image) return { status: 404, json: { code: 'unknown_image' } };
      return { raw: image.buffer, type: image.type };
    },
    'GET /local': async ({ url, res }) => {
      res.setHeader('content-security-policy', LOCAL_FILE_POLICY);
      const file = readLocal(url.searchParams.get('path'), { roots: localRoots });
      if (file.refused) return { status: file.refused === 'missing' ? 404 : 403, json: { code: file.refused } };
      return file.buffer ? { raw: file.buffer, type: file.type } : { json: file };
    },
    'GET /state': async () => ({ json: { selected: state.selected, addons: state.addons, display: state.display ?? {}, notices: state.notices ?? {}, theme: cleanTheme(state.theme), layout: state.layout ?? null, outbox: outbox?.list() ?? {}, unseen: outbox?.unseen() ?? {}, rows: present(hub.rows()), profile: publicProfile() } }),
  };
  const addonRoutes = !catalog ? {} : {
    'GET /addons/catalog': async () => ({ json: catalog.list() }),
    'POST /addons/switch': async ({ body }) => {
      const result = catalog.switch(String(body.id ?? ''), body.isOn === true);
      if (result === 'builtin') throw new BadRequest('a built-in addon stays on');
      return result === 'unknown' ? { status: 404, json: { code: 'unknown_addon' } } : { status: 204 };
    },
  };
  const table = { ...builtIn, ...addonRoutes, ...routes };

  const http = createHttpServer(async (req, res) => {
    const port = http.address()?.port;
    const host = req.headers.host ?? '';
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(res, { status: 403, text: 'host' });
    res.setHeader('content-security-policy', `frame-ancestors 'self' chrome-extension://${extensionId}; frame-src http://127.0.0.1:* http://localhost:*`);
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    const url = new URL(req.url, `http://${host}`);
    const key = `${req.method} ${url.pathname}`;
    if (loopWatch && key !== 'GET /events') res.on('close', loopWatch.track(key));

    if (key === 'GET /api/ping') return send(res, { json: { proof: proofOf(state.secret, url.searchParams.get('nonce') ?? '') } });

    if (access && key === 'POST /') {
      const form = await readForm(req).catch(() => null);
      if (!access.isCode(form?.get('code'))) return send(res, { status: 401, text: accessPage({ isWrong: true }), type: 'text/html; charset=utf-8' });
      res.writeHead(303, { location: `${url.pathname}${url.search}`, 'set-cookie': access.setCookie(), 'cache-control': 'no-store' });
      return res.end();
    }
    if (key === 'GET /') {
      if (access && !access.hasCookie(req.headers.cookie)) return send(res, { status: 401, text: accessPage(), type: 'text/html; charset=utf-8' });
      if (access) res.setHeader('set-cookie', access.setCookie());
      const html = pageHtml();
      const served = html.replaceAll('__CLAUDAR_SECRET__', state.secret).replaceAll('__CLAUDAR_BUILD__', buildOf(html));
      res.setHeader('content-security-policy', `script-src 'self' ${inlineScriptSources(served).join(' ')}; ${res.getHeader('content-security-policy')}`);
      return send(res, { text: served, type: 'text/html; charset=utf-8' });
    }
    if (journal && (url.pathname === '/journal' || url.pathname.startsWith('/journal/'))) {
      // A frame and a tab send no secret: the journal is gated like the page itself.
      if (access && !access.hasCookie(req.headers.cookie)) return send(res, { status: 401, text: accessPage(), type: 'text/html; charset=utf-8' });
      if (req.method !== 'GET' && req.headers.origin !== `http://127.0.0.1:${port}` && req.headers.origin !== `http://localhost:${port}`) return send(res, { status: 403, text: 'origin' });
      if (catalog && !catalog.isOn('journal')) return send(res, { status: 404, json: { code: 'addon_off' } });
      return Promise.resolve(journal.handle(req, res)).catch((err) => send(res, { status: 500, json: { code: 'internal', message: String(err?.message ?? err) } }));
    }
    if (req.method === 'GET' && Object.hasOwn(WEBAPP_FILES, url.pathname)) return send(res, WEBAPP_FILES[url.pathname]);
    if (url.pathname === '/web/can-ticket') return send(res, { status: 404 });
    const [, addonId, addonPath] = INSTALLED_PATH.exec(url.pathname) ?? [];
    const addon = addonId ? installed().find((a) => a.id === addonId) : null;
    const isDictionary = req.method === 'GET' && addon?.manifest?.i18n && addonPath === addon.manifest.i18n;
    if (addonId && !isDictionary && (!addon || !catalog?.isOn(addonId))) return send(res, { status: 404, json: { code: addon ? 'addon_off' : 'not_found' } });
    // Code only: the page imports it, and an import carries no header.
    const code = addon && req.method === 'GET' ? webFile(addon, addonPath) : null;
    if (code) return send(res, { text: readFileSync(code.path), type: `${CODE_TYPES[extname(code.path)] ?? 'application/octet-stream'}; charset=utf-8` });

    const given = url.pathname === '/events' || (key === 'GET /image' || key === 'GET /local') ? url.searchParams.get('secret') : (req.headers['x-claudar-secret'] ?? req.headers['x-cockpit-secret']);  // the old name: scripts and sessions started before the rename
    const isMcp = key === 'POST /mcp';
    // The side panel extension reports an open board's tab title; it holds no secret, its pinned id is its gate,
    // and the route only renames a board already listed and not renamed by hand.
    const isExtensionTitle = key === 'POST /boards/title' && req.headers.origin === `chrome-extension://${extensionId}`;
    if (isExtensionTitle) {
      try { return send(res, (await table[key]({ req, body: await readBody(req, MAX_BODY_BYTES), url })) ?? { status: 204 }); } catch { return send(res, { status: 400, json: { code: 'bad_request' } }); }
    }
    if (!sameSecret(given, isMcp && state.mcpSecret ? state.mcpSecret : state.secret)) return send(res, { status: 403, text: 'secret' });
    // /mcp is called by the master session's claude, not by a page: the secret is its only gate.
    if (req.method !== 'GET' && key !== 'POST /mcp') {
      const origin = req.headers.origin;
      if (origin !== `http://127.0.0.1:${port}` && origin !== `http://localhost:${port}`) return send(res, { status: 403, text: 'origin' });
    }

    if (key === 'GET /events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(`event: build\ndata: ${JSON.stringify({ build: buildOf(pageHtml()) })}\n\n`);
      res.write(`event: rows\ndata: ${JSON.stringify(present(hub.rows()))}\n\n`);
      clients.add(res);
      const beat = setInterval(() => res.write(': beat\n\n'), 15_000);
      req.on('close', () => {
        clearInterval(beat);
        clients.delete(res);
      });
      return;
    }

    await addon?.starting;
    const ownKey = `${req.method} /${addonPath}`;
    const handler = addon ? (Object.hasOwn(addon.routes, ownKey) ? addon.routes[ownKey] : null) : table[key];
    if (!handler) return send(res, { status: 404, json: { code: 'not_found' } });
    try {
      const body = req.method === 'GET' ? {} : await readBody(req, key === 'POST /image' || key === 'POST /file' ? MAX_IMAGE_BODY_BYTES : MAX_BODY_BYTES);
      send(res, (await handler({ req, res, body, url })) ?? { status: 204 });
    } catch (err) {
      if (err instanceof BadRequest) return send(res, { status: 400, json: { code: err.code, message: err.message } });
      if (err instanceof HerdrError) return send(res, { status: err.code === 'unavailable' ? 503 : 409, json: { code: err.code, message: err.message } });
      if (err?.status) return send(res, { status: err.status, json: { code: err.code, message: err.message } });
      send(res, { status: 500, json: { code: 'internal', message: String(err?.message ?? err) } });
    }
  });
  http.broadcast = broadcast;
  http.announceBuild = () => broadcast('build', { build: buildOf(pageHtml()) });
  return http;
}
