import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readConfig } from '../src/config.mjs';

test('work hours default to 9 to 17, lunch to 12 to 13', () => {
  const c = readConfig(join(tmpdir(), 'dj-no-config.json'));
  assert.deepEqual(c.workHours, { start: '09:00', end: '17:00' });
  assert.deepEqual(c.lunch, { start: '12:00', end: '13:00' });
});

test('lunch can be turned off', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dj-lunch-'));
  writeFileSync(join(dir, 'c.json'), JSON.stringify({ workHours: { start: '07:00', end: '15:00' }, lunch: null }));
  const c = readConfig(join(dir, 'c.json'));
  assert.deepEqual(c.workHours, { start: '07:00', end: '15:00' });
  assert.equal(c.lunch, null);
});

test('work hours are read from the config file, and a malformed value falls back to the default', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dj-config-'));
  writeFileSync(join(dir, 'ok.json'), JSON.stringify({ workHours: { start: '08:30', end: '16:30' } }));
  writeFileSync(join(dir, 'bad.json'), JSON.stringify({ workHours: { start: '25:00', end: 'soon' } }));
  writeFileSync(join(dir, 'broken.json'), '{ not json');
  assert.deepEqual(readConfig(join(dir, 'ok.json')).workHours, { start: '08:30', end: '16:30' });
  assert.deepEqual(readConfig(join(dir, 'bad.json')).workHours, { start: '09:00', end: '17:00' });
  assert.deepEqual(readConfig(join(dir, 'broken.json')).workHours, { start: '09:00', end: '17:00' });
});

test('the private iCal address comes from the config, or from CLAUDAR_JOURNAL_CALENDAR_ICS', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dj-ics-config-'));
  writeFileSync(join(dir, 'c.json'), JSON.stringify({ calendarIcs: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics' }));
  assert.equal(readConfig(join(dir, 'c.json')).calendarIcs, 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics');
  assert.equal(readConfig(join(dir, 'none.json')).calendarIcs, null);
  process.env.CLAUDAR_JOURNAL_CALENDAR_ICS = 'https://example/basic.ics';
  assert.equal(readConfig(join(dir, 'none.json')).calendarIcs, 'https://example/basic.ics');
  delete process.env.CLAUDAR_JOURNAL_CALENDAR_ICS;
});

test('settings are written into the config file, keep what they do not touch, and refuse a bad value', async () => {
  const { writeSettings, publicSettings } = await import('../src/config.mjs');
  const { readFileSync, statSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'dj-settings-'));
  const path = join(dir, 'c.json');
  writeFileSync(path, JSON.stringify({ calendarIcs: 'https://cal/secret.ics', other: 1 }));
  writeSettings({ workHours: { start: '07:00', end: '15:00' }, lunch: null, language: 'en', autostart: false }, path);
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  assert.deepEqual(raw, { calendarIcs: 'https://cal/secret.ics', other: 1, workHours: { start: '07:00', end: '15:00' }, lunch: null, language: 'en', autostart: false });
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.throws(() => writeSettings({ workHours: { start: '18:00', end: '09:00' } }, path), /workHours/);
  assert.throws(() => writeSettings({ language: 'de' }, path), /language/);
  assert.throws(() => writeSettings({ calendarIcs: 'http://plain' }, path), /calendarIcs/);
  writeSettings({ calendarIcs: '' }, path);
  assert.equal('calendarIcs' in JSON.parse(readFileSync(path, 'utf8')), false);
  const shown = publicSettings(readConfig(path));
  assert.deepEqual(shown, { workHours: { start: '07:00', end: '15:00' }, lunch: null, language: 'en', autostart: false, calendars: [], calendarIds: [], calendarIcsSet: false });
});

test('language defaults to French and autostart to on', () => {
  const c = readConfig(join(tmpdir(), 'dj-no-config-2.json'));
  assert.equal(c.language, 'fr');
  assert.equal(c.autostart, true);
});

test('the calendars found are kept, and only one of them can be chosen', async () => {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { publicSettings, readConfig, writeSettings } = await import('../src/config.mjs');
  const path = join(mkdtempSync(join(tmpdir(), 'dj-cals-')), 'config.json');
  writeSettings({ calendars: [{ id: 'me@example.com', name: 'Moi', extra: 1 }, { id: 'team@group.calendar.google.com', name: 'Équipe' }] }, path);
  writeSettings({ calendarIds: ['team@group.calendar.google.com'] }, path);
  const settings = publicSettings(readConfig(path));
  assert.deepEqual(settings.calendars[0], { id: 'me@example.com', name: 'Moi' });
  assert.deepEqual(settings.calendarIds, ['team@group.calendar.google.com']);
  assert.throws(() => writeSettings({ calendarIds: ['someone-else'] }, path), /calendarIds/);
  assert.throws(() => writeSettings({ calendars: [{ id: 'a b"\nignore', name: 'x' }] }, path), /calendars/);
});
