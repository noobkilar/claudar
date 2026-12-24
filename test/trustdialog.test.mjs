import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTrustDialog } from '../server/trustdialog.mjs';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

test('reads the folder a plain trust dialog names, and the key for Yes', () => {
  assert.deepEqual(parseTrustDialog(fixture('trust-dialog.txt')), {
    path: '/tmp/claude-1000/s/596238283049/scratchpad/g462/folder',
    yesKey: 'Down',
  });
});

test('a worktree dialog gives the repository that gets trusted, not the opened path', () => {
  assert.equal(parseTrustDialog(fixture('trust-dialog-worktree.txt')).path,
    '/tmp/claude-1000/s/596238283049/scratchpad/g462/repo');
});

test('a path cut by the screen width is joined back', () => {
  const text = [
    ' Trust this folder?', '', ' /home/x/projects/.worktrees/sample-GH-1/with-a-very-long-na', ' me/inside', '',
    ' Files here can run code without asking.', '', ' ❯ No, exit', '   Yes, I trust this folder', '',
    ' enter to confirm · esc to cancel',
  ].join('\n');
  assert.equal(parseTrustDialog(text).path, '/home/x/projects/.worktrees/sample-GH-1/with-a-very-long-name/inside');
});

test('a repository path cut by the screen width stops before "Opened from"', () => {
  const text = [
    ' Trust this repository?', '', ' │ /home/x/projects/a-very-long-re', ' │ po', ' │ Opened from /home/x/wt', '',
    ' ❯ No, exit', '   Yes, I trust this repository', '', ' enter to confirm · esc to cancel',
  ].join('\n');
  assert.equal(parseTrustDialog(text).path, '/home/x/projects/a-very-long-repo');
});

test('anything else is null', () => {
  assert.equal(parseTrustDialog(fixture('pane-permission.txt')), null);
  assert.equal(parseTrustDialog(' ❯ \n'), null);
  assert.equal(parseTrustDialog(''), null);
  assert.equal(parseTrustDialog(undefined), null);
});

test('the title alone is not enough', () => {
  assert.equal(parseTrustDialog(' Trust this folder?\n\n /tmp/x\n'), null);
});

test('null when the cursor is no longer on "No, exit"', () => {
  const moved = fixture('trust-dialog.txt')
    .replace('❯ No, exit', '  No, exit')
    .replace('  Yes, I trust this folder', '❯ Yes, I trust this folder');
  assert.notEqual(moved, fixture('trust-dialog.txt'));
  assert.equal(parseTrustDialog(moved), null);
});

test('chat text naming the title, with the dialog markers only before it, is null', () => {
  const text = ' ❯ No, exit\n enter to confirm\n\n The dialog says:\n Trust this folder?\n\n /tmp/x\n';
  assert.equal(parseTrustDialog(text), null);
});
