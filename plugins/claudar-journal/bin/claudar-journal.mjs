#!/usr/bin/env node
// claudar-journal: build <day> | show <day> | status <ticket> <json|@file|-> | answer <day> <target> <kind> [value] | calendar <day> <json|@file|-> | find <ticket> | import [days] | reports | now [minutes] [--self <session>] | autostart | serve | open | code
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readConfig } from '../src/config.mjs';
import { NoActivity, TICKET, activityDir, buildFor, findTicket, nowFor, projectsDir, resolveDay, timeZoneOf } from '../src/build.mjs';
import { localHHMM } from '../src/days.mjs';
import { ANSWER_KINDS, startServer } from '../src/server.mjs';
import { importActivity } from '../src/import.mjs';
import { calendarEvents } from '../src/meetings.mjs';
import { appendAnswer, journalDir, readReports, statusEntryFromJira, writeCalendar, writeStatus } from '../src/store.mjs';
import { createAccess } from '../src/access.mjs';

const port = () => Number(process.env.CLAUDAR_JOURNAL_PORT || 3022);
const url = () => `http://localhost:${port()}/`;
// The probe names the address the server binds: Node may resolve localhost to ::1 first, and a
// refused ::1 would read as a free port and start a second server.
const probeUrl = (nonce) => `http://127.0.0.1:${port()}/api/ping?nonce=${nonce}`;
const access = () => createAccess(journalDir());

function fail(code, message) {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

const NO_ACTIVITY = "is written by this plugin's activity hook, from the sessions started after its install.";

async function built(spec) {
  const day = resolveDay(spec);
  if (!day && (spec ?? 'last') === 'last') fail(2, `No activity recorded before today. ${activityDir()} ${NO_ACTIVITY}`);
  if (!day) fail(1, `No day to build for "${spec}": give YYYY-MM-DD, yesterday, today or last.`);
  try {
    return await buildFor(day);
  } catch (e) {
    if (e instanceof NoActivity) fail(2, `No activity recorded for ${day}. ${activityDir()} ${NO_ACTIVITY}`);
    throw e;
  }
}

function readPayload(arg) {
  if (arg === '-') return readFileSync(0, 'utf8');
  if (arg?.startsWith('@')) return readFileSync(arg.slice(1), 'utf8');
  return arg;
}

function text(model) {
  const tz = timeZoneOf();
  const hm = (iso) => localHHMM(Date.parse(iso), tz);
  const out = [`${model.day}`];
  for (const lane of model.lanes) {
    out.push(`  session ${lane.session.slice(0, 8)} (${lane.repo})`);
    for (const b of lane.blocks) out.push(`    ${hm(b.start)}-${hm(b.end)}  ${String(b.activeMinutes).padStart(3)} min  ${b.ticket ?? 'no ticket'}${b.status ? `  [${b.status.name}]` : ''}${b.commits.length ? `  ${b.commits.length} commit(s)` : ''}`);
  }
  for (const h of model.holes) out.push(`  hole ${hm(h.start)}-${hm(h.end)}  ${h.answer ? h.answer.value ?? 'ignored' : h.suggestion ? `(${h.suggestion}?)` : '?'}`);
  for (const t of model.totals) out.push(`  total ${t.ticket ?? 'no ticket'}: ${t.activeMinutes} min`);
  return out.join('\n');
}

async function isOurs() {
  const nonce = randomBytes(16).toString('hex');
  try {
    const res = await fetch(probeUrl(nonce), { signal: AbortSignal.timeout(1000) });
    if (res.ok && (await res.json()).proof === access().proofOf(nonce)) return 'ours';
    return 'other';
  } catch (e) {
    return e.cause?.code === 'ECONNREFUSED' ? 'free' : 'other';
  }
}

function spawnServer() {
  spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve'], { detached: true, stdio: 'ignore', env: process.env }).unref();
}

// Claudar serves the journal itself once installed.
const hasCockpit = () => existsSync(join(process.env.CLAUDAR_STATE_DIR || join(homedir(), '.local', 'state', 'claudar'), 'state.json'));

// Run by the plugin's SessionStart hook: whatever it prints would reach the session's context, so
// it prints nothing, and it never fails a session start.
async function autostart() {
  if (process.env.CLAUDAR_JOURNAL_AUTOSTART === 'off' || !readConfig().autostart || hasCockpit()) return;
  if ((await isOurs()) === 'free') spawnServer();
}

async function open() {
  let state = await isOurs();
  if (state === 'other') fail(1, `Port ${port()} is held by something that is not your claudar-journal: another program, another account's journal, or one started before an update. Stop it, or set CLAUDAR_JOURNAL_PORT to another port.`);
  if (state === 'free') {
    spawnServer();
    for (let i = 0; i < 30 && state !== 'ours'; i++) {
      await new Promise((r) => setTimeout(r, 100));
      state = await isOurs();
    }
    if (state !== 'ours') fail(1, `The board did not start on port ${port()}.`);
  }
  process.stdout.write(`${url()}\n`);
  // The code itself stays out: a session runs this, and its output lands in a transcript.
  process.stderr.write(`The page asks once for the access code: node ${fileURLToPath(import.meta.url)} code\n`);
}

const [command, ...args] = process.argv.slice(2);
switch (command) {
  case 'import': {
    const days = Number(args[0] ?? 30);
    if (!Number.isInteger(days) || days < 1) fail(1, 'usage: claudar-journal import [days], 30 by default');
    const done = await importActivity({ projectsDir: projectsDir(), activityDir: activityDir(), timeZone: timeZoneOf(), days });
    process.stdout.write(`${done.lines} lines from ${done.sessions} session(s) over ${done.days.length} day(s)${done.days.length ? `: ${done.days[0]} to ${done.days.at(-1)}` : ''}\n`);
    break;
  }
  case 'build':
    process.stdout.write(`${JSON.stringify(await built(args[0]), null, 2)}\n`);
    break;
  case 'show':
    process.stdout.write(`${text(await built(args[0]))}\n`);
    break;
  case 'status': {
    if (!args[0] || !args[1]) fail(1, 'usage: claudar-journal status <ticket> <json|@file|->');
    writeStatus(args[0], statusEntryFromJira(JSON.parse(readPayload(args[1]))));
    break;
  }
  case 'calendar': {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args[0] ?? '') || !args[1]) fail(1, 'usage: claudar-journal calendar <YYYY-MM-DD> <json|@file|->');
    writeCalendar(args[0], calendarEvents(JSON.parse(readPayload(args[1]))));
    break;
  }
  case 'answer': {
    const [day, target, kind, value] = args;
    if (!day || !target || !ANSWER_KINDS.includes(kind)) fail(1, `usage: claudar-journal answer <day> <target> <${ANSWER_KINDS.join('|')}> [value]`);
    appendAnswer({ day, target, kind, value: value ?? null });
    break;
  }
  case 'find':
    if (!TICKET.test(args[0] ?? '')) fail(1, 'usage: claudar-journal find <ticket, such as ABC-1234>');
    process.stdout.write(`${JSON.stringify(await findTicket(args[0]), null, 2)}\n`);
    break;
  case 'reports':
    process.stdout.write(`${JSON.stringify(readReports(), null, 2)}\n`);
    break;
  case 'now': {
    const selfAt = args.indexOf('--self');
    const self = selfAt >= 0 ? args[selfAt + 1] : null;
    const minutes = Number(args.find((a, i) => /^\d+$/.test(a) && (selfAt < 0 || i !== selfAt + 1)) ?? 60);
    process.stdout.write(`${JSON.stringify(await nowFor({ windowMs: minutes * 60000, self }), null, 2)}\n`);
    break;
  }
  case 'serve': {
    const gate = access();
    await startServer({ port: port(), timeZone: timeZoneOf(), secret: gate.secret, access: gate });
    process.stdout.write(`${url()}\n`);
    break;
  }
  case 'code':
    process.stdout.write(`${access().code}\n`);
    break;
  case 'autostart':
    await autostart().catch(() => {});
    break;
  case 'open':
    await open();
    break;
  default:
    fail(1, 'usage: claudar-journal build|show <day> | status <ticket> <json|@file|-> | answer <day> <target> <kind> [value] | calendar <day> <json|@file|-> | find <ticket> | import [days] | reports | now [minutes] [--self <session>] | autostart | serve | open | code');
}
