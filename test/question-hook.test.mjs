import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeQuestionHook, QUESTION_HOOK } from '../server/question-hook.mjs';

const settingsWith = (content) => {
  const path = join(mkdtempSync(join(tmpdir(), 'question-hook-')), 'settings.json');
  if (content !== undefined) writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content), { mode: 0o600 });
  return path;
};
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));

const guard = { matcher: 'Bash', hooks: [{ type: 'command', command: 'guard.sh' }] };
const theirs = { matcher: 'AskUserQuestion', hooks: [{ type: 'command', command: 'team.sh' }] };

test('the hook an earlier install added goes, the other settings stay, and the file stays private', () => {
  const path = settingsWith({ model: 'opus', hooks: { PreToolUse: [guard, QUESTION_HOOK, theirs] } });
  assert.equal(removeQuestionHook(path), 'removed');
  assert.deepEqual(read(path), { model: 'opus', hooks: { PreToolUse: [guard, theirs] } });
  assert.equal(statSync(path).mode & 0o777, 0o600);
});

test('a hook sharing the entry is kept, and nothing empty is left behind', () => {
  const shared = settingsWith({ hooks: { PreToolUse: [{ ...theirs, hooks: [...theirs.hooks, ...QUESTION_HOOK.hooks] }] } });
  assert.equal(removeQuestionHook(shared), 'removed');
  assert.deepEqual(read(shared), { hooks: { PreToolUse: [theirs] } });
  const alone = settingsWith({ hooks: { PreToolUse: [QUESTION_HOOK] } });
  removeQuestionHook(alone);
  assert.deepEqual(read(alone), {});
});

test('a file without it is left as it is, and no file is created', () => {
  for (const content of [{ model: 'opus' }, { hooks: { PreToolUse: [theirs] } }, { hooks: { PreToolUse: [{ ...QUESTION_HOOK, matcher: 'Bash' }] } }]) {
    const path = settingsWith(JSON.stringify(content));
    assert.equal(removeQuestionHook(path), 'absent');
    assert.equal(readFileSync(path, 'utf8'), JSON.stringify(content));
  }
  const missing = settingsWith();
  assert.equal(removeQuestionHook(missing), 'absent');
  assert.equal(existsSync(missing), false);
});

test('settings it cannot read or does not understand are left alone', () => {
  for (const content of ['{ broken', '[]', '{"hooks":[]}', '{"hooks":{"PreToolUse":{}}}']) {
    const path = settingsWith(content);
    assert.equal(removeQuestionHook(path), 'unreadable', content);
    assert.equal(readFileSync(path, 'utf8'), content);
  }
});

test('a settings file kept as a link stays a link', () => {
  const target = settingsWith({ model: 'opus', hooks: { PreToolUse: [QUESTION_HOOK] } });
  const link = join(mkdtempSync(join(tmpdir(), 'question-hook-')), 'settings.json');
  symlinkSync(target, link);
  assert.equal(removeQuestionHook(link), 'removed');
  assert.equal(lstatSync(link).isSymbolicLink(), true);
  assert.deepEqual(read(target), { model: 'opus' });
});
