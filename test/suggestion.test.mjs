import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggestionOf } from '../server/suggestion.mjs';

const box = (promptLine) => ['some reply', '\u001b[38;2;80;80;80m────────────────────\u001b[0m', promptLine, '────────────────────', '  Opus 5.5 · medium'].join('\r\n');

test('suggestionOf reads the dimmed text Claude Code proposes in an empty prompt', () => {
  assert.equal(suggestionOf(box('❯ \u001b[0m\u001b[2mapplique les deux apprentissages\u001b[0m\r')), 'applique les deux apprentissages');
});

test('text the user typed in the terminal, an empty prompt or a menu is not a suggestion', () => {
  assert.equal(suggestionOf(box('❯ refais le build')), null);
  assert.equal(suggestionOf(box('❯ ')), null);
  assert.equal(suggestionOf('  \u001b[38;2;177;185;249m❯ \u001b[0m\u001b[38;2;153;153;153m1. Exit and stop tasks\u001b[0m'), null);
});

test('the rule above the prompt may carry the session name', () => {
  const screen = '\u001b[0m\u001b[38;2;136;136;136m──────────────────── devops-inbox 2026-12-07 16:58 ─\u001b[0m\r\n❯ \u001b[0m\u001b[2mapplique les deux apprentissages\u001b[0m';
  assert.equal(suggestionOf(screen), 'applique les deux apprentissages');
});

test('a prompt line opened by colour resets is still read: empty with Claude Code\'s own hint, not empty with typed text', async () => {
  const { isPromptEmpty, suggestionOf } = await import('../server/suggestion.mjs');
  const rule = '\u001b[0m\u001b[38;2;136;136;136m' + '─'.repeat(40) + '\u001b[0m\r';
  const hinted = [rule, '\u001b[0m\u001b[38;2;153;153;153m❯ \u001b[0m\u001b[2mPress up to edit queued messages\u001b[0m\r', rule].join('\n');
  assert.equal(isPromptEmpty(hinted), true);
  assert.equal(suggestionOf(hinted), null, 'the hint is not a suggestion');
  const typed = [rule, '\u001b[0m\u001b[38;2;153;153;153m❯ \u001b[0mbrouillon\r', rule].join('\n');
  assert.equal(isPromptEmpty(typed), false);
});
