import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const skill = () => readFileSync(new URL('../skills/claudar-flow/SKILL.md', import.meta.url), 'utf8');
const flat = () => skill().replace(/\s+/g, ' ');

test('front matter names the skill and its three uses', () => {
  const text = skill();
  assert.match(text, /^---\nname: claudar-flow\ndescription: Use when the developer asks to set up, change or improve a delivery flow.+\n---\n/);
  const description = text.match(/\ndescription: (.+)\n/)[1];
  for (const use of [/set up/, /change/, /improve/]) assert.match(description, use);
});

test('the body has three sections and names the real commands and layers', () => {
  const text = skill();
  for (const heading of ['## Set up', '## Change', '## After a work']) assert.ok(text.includes(heading), heading);
  for (const word of ['claudar-gate check', 'claudar-gate effective', 'claudar-gate ledger', 'git add -f', '.claudar/flow.json', '~/.config/claudar/flow.json', 'flows', 'merge: "auto"', 'null', 'package.json', 'Makefile', 'CONTRIBUTING.md']) assert.ok(text.includes(word), word);
});

test('it writes nothing before the developer says yes and never edits a rule or an INSIGHTS entry unasked', () => {
  assert.match(flat(), /writes nothing before the developer's yes and never edits a rule or an `INSIGHTS\/` entry unasked/);
});

test('it says where a gate\'s shape comes from', () => {
  assert.match(flat(), /`flows\/default\.json`/);
  for (const field of ['by', 'run', 'in', 'needs', 'isBlocking']) assert.ok(skill().includes(`\`${field}\``), field);
});

test('no long dash, and the size cap holds', () => {
  assert.doesNotMatch(skill(), /[–—]/);
  assert.ok(skill().length < 4500, String(skill().length));
});

test('no rule file loads it everywhere', () => {
  for (const file of readdirSync(new URL('../rules/', import.meta.url))) {
    assert.doesNotMatch(readFileSync(new URL(`../rules/${file}`, import.meta.url), 'utf8'), /claudar-flow\b/, file);
  }
  assert.equal(existsSync(new URL('../rules/claudar-flow.md', import.meta.url)), false);
});
