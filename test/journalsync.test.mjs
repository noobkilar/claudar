import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { calendarArgs, createCalendarList, createCalendarSync } from '../server/journalsync.mjs';
import { readConfig, writeSettings } from '../plugins/claudar-journal/src/config.mjs';

const root = mkdtempSync(join(tmpdir(), 'jsync-'));
process.env.CLAUDAR_JOURNAL_DIR = root;
process.env.CLAUDAR_JOURNAL_CONFIG = join(root, 'config.json');
const stored = (day) => JSON.parse(readFileSync(join(root, 'calendar', `${day}.json`), 'utf8'));
const event = { summary: 'Point', status: 'confirmed', start: { dateTime: '2026-11-09T10:00:00-05:00' }, end: { dateTime: '2026-11-09T10:30:00-05:00' } };
const answering = (result) => async () => JSON.stringify({ is_error: false, result });

test('the session may read the calendar and nothing else', () => {
  const args = calendarArgs('2026-11-09');
  assert.equal(args[args.indexOf('--tools') + 1], '');
  assert.equal(args[args.indexOf('--permission-mode') + 1], 'default');
  assert.equal(args[args.indexOf('--allowedTools') + 1], 'mcp__claude_ai_Google_Calendar__list_events');
  assert.match(args[args.indexOf('-p') + 1], /2026-11-09/);
});

test('the events of the day are written to the journal', async () => {
  const sync = createCalendarSync({ run: answering(`\`\`\`json\n${JSON.stringify([event])}\n\`\`\``) });
  assert.deepEqual(await sync('2026-11-09'), { events: 1 });
  assert.equal(stored('2026-11-09')[0].title, 'Point');
});

test('an answer that is not a list of events writes nothing', async () => {
  const sync = createCalendarSync({ run: answering('I could not reach the calendar.') });
  await assert.rejects(() => sync('2026-11-10'), /agenda/);
  assert.equal(existsSync(join(root, 'calendar', '2026-11-10.json')), false);
});

test('a day that is not a date never reaches the session', async () => {
  let ran = false;
  const sync = createCalendarSync({ run: async () => { ran = true; return '{}'; } });
  await assert.rejects(() => sync('today; rm -rf'), /day/);
  assert.equal(ran, false);
});

test('the calendars of the account are listed and saved for the settings', async () => {
  const list = createCalendarList({ run: async (args) => {
    assert.equal(args[args.indexOf('--allowedTools') + 1], 'mcp__claude_ai_Google_Calendar__list_calendars');
    return JSON.stringify({ result: JSON.stringify([{ id: 'me@example.com', summary: 'Moi' }, { id: 'bad id', summary: 'x' }]) });
  } });
  assert.deepEqual(await list(), { calendars: [{ id: 'me@example.com', name: 'Moi' }] });
  assert.deepEqual(readConfig().calendars, [{ id: 'me@example.com', name: 'Moi' }]);
});

test('the chosen calendars are read, and a meeting on two of them shows once', async () => {
  writeSettings({ calendars: [{ id: 'a@x.test', name: 'A' }, { id: 'b@x.test', name: 'B' }] });
  writeSettings({ calendarIds: ['a@x.test', 'b@x.test'] });
  let prompt;
  const sync = createCalendarSync({ run: async (args) => { prompt = args[args.indexOf('-p') + 1]; return JSON.stringify({ result: JSON.stringify([event, event]) }); } });
  assert.deepEqual(await sync('2026-11-09'), { events: 1 });
  assert.match(prompt, /a@x\.test/);
  assert.match(prompt, /b@x\.test/);
});
