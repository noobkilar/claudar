import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { screenStateOf, promptTextOf, isListening } from '../server/voicescreen.mjs';

const RULE = '─'.repeat(120);
export const boxed = (text, footer = '  ⏵⏵ auto mode on (shift+tab to cycle)') => [' ▐▛███▛█   Claude Code v2.1.347', RULE, text, RULE, footer].join('\n');

test('a prompt box between two rules is a ready session', () => {
  assert.equal(screenStateOf(boxed('❯ Try "how do I log an error?"')), 'ready');
});

test('the trust dialog, whose choice also starts with the prompt mark, is not a ready session', () => {
  const screen = [RULE, ' Accessing workspace:', ' Quick safety check: Is this a project you created or one you trust?', ' ❯ No, exit', '   Yes, I trust this folder'].join('\n');
  assert.equal(screenStateOf(screen), 'untrusted');
});

test('the sign-in screens are told apart from a session still starting', () => {
  assert.equal(screenStateOf(' Select login method:\n ❯ 1. Claude account with subscription'), 'login');
  assert.equal(screenStateOf(''), 'starting');
});

test('the dictated text is the box content, wrapped lines joined, without the level bar', () => {
  assert.equal(promptTextOf(boxed('❯ Dans le fond, j\'aimerais▆')), 'Dans le fond, j\'aimerais');
  assert.equal(promptTextOf(boxed('❯ Dans le fond, j\'aimerais savoir si tu\n  peux m\'aider █')), 'Dans le fond, j\'aimerais savoir si tu peux m\'aider');
  assert.equal(promptTextOf(boxed('❯ ')), '');
});

test('the footer says when Claude Code is listening', () => {
  assert.equal(isListening(boxed('❯ ▁', '  ⏵⏵ auto mode on (shift+tab to cycle) listening…')), true);
  assert.equal(isListening(boxed('❯ listening…')), false);
});
