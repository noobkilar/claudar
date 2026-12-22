import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLaunchTracker, childrenOf } from '../server/spawned.mjs';

const at = (s) => new Date(Date.parse('2026-12-14T10:00:00Z') + s * 1000).toISOString();
const bash = (command, s = 0, id = 't1') => ({ type: 'assistant', timestamp: at(s), message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } });
const result = (text, s = 2, id = 't1') => ({ type: 'user', timestamp: at(s), message: { content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text }] }] } });
const track = (...lines) => { const t = createLaunchTracker(); lines.forEach((l) => t.push(l)); return t.launches; };
const born = (map) => (id) => (map[id] == null ? null : Date.parse(at(map[id])));
const rows = [{ sessionId: 'a', pane: 'w1:p2' }, { sessionId: 'b', pane: 'w1:p3' }];
const ids = (found) => found.map((r) => r.sessionId);

test('only a herdr command that runs claude is a launch', () => {
  assert.equal(track(bash('herdr pane run w1:p2 claude')).length, 1);
  assert.equal(track(bash('herdr agent start api --kind claude --pane "$P"')).length, 1);
  assert.equal(track(bash('herdr pane run w1:p2 npm test'), bash('claude -p hi'), bash('herdr pane list | grep claude')).length, 0);
});

test('a child is the pane the command or its answer names', () => {
  const launches = track(bash('herdr pane run "$P" claude'), result('{"pane_id":"w1:p3"}'));
  assert.deepEqual(ids(childrenOf(launches, rows, born({ a: 3, b: 4 }))), ['b']);
});

test('a pane reused since by an older session is not a child', () => {
  assert.deepEqual(childrenOf(track(bash('herdr pane run w1:p2 claude', 100)), rows, born({ a: 3 })), []);
});

test('with no pane named, the only session born right after is the child', () => {
  const launches = track(bash('herdr agent start api --kind claude --pane "$P"'), result('ok'));
  assert.deepEqual(ids(childrenOf(launches, rows, born({ a: -600, b: 10 }))), ['b']);
  assert.deepEqual(childrenOf(launches, rows, born({ a: 8, b: 10 })), []);
  assert.deepEqual(childrenOf(launches, rows, born({ b: 500 })), []);
});

test('a command that only writes about herdr is not a launch', () => {
  assert.equal(track(
    bash("cat > notes.md <<'EOF'\nherdr pane run w1:p2 claude\nEOF"),
    bash('gh issue create --title "Tools: herdr agent start and claude" --body x'),
    bash("git commit -m 'x; herdr pane run w1:p2 claude'"),
    bash('# herdr pane run w1:p2 claude\nls'),
  ).length, 0);
});

test('a launch is found after other commands, substitutions and heredocs', () => {
  const seen = (command) => track(bash(command)).length;
  assert.equal(seen('herdr tab close w1:t2 >/dev/null; P=$(herdr tab create) && herdr pane run "$P" "claude --model haiku"'), 1);
  assert.equal(seen("cat > task.md <<EOF\ndon't stop\nEOF\nherdr agent start api --kind claude --pane w1:p2"), 1);
  assert.equal(seen('out="$(herdr agent start api --kind claude --pane "$P")"'), 1);
  assert.equal(seen('# don\'t wait\ncd x\nHERDR_X=1 timeout 60 herdr pane run w1:p2 claude'), 1);
  assert.equal(seen('if true; then herdr pane send-text w1:p2 claude; fi'), 1);
  assert.equal(seen("echo it\\'s; herdr pane run w1:p2 claude; echo 'ok'"), 1);
  assert.equal(seen('n=$((1<<2)); herdr pane run w1:p2 claude'), 1);
});
