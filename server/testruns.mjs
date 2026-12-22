// The tests a session ran, read from its transcript, and the live output of the ones still running.

// A runner invoked as a command, not a word inside a heredoc, a quoted string or a commit message.
// Every kind of test suite: JS runners, node's own, PHP, Python, Go, Rust, Ruby, shell test scripts.
const RUNNER = new RegExp('^(?:' + [
  'vitest', 'playwright\\s+test', 'phpunit', 'pest', 'jest', 'mocha', 'test-storybook', 'bats', 'rspec', 'pytest',
  'node\\s+(?:--[\\w-]+(?:=\\S+)?\\s+)*--test(?:\\s|$)', 'node\\s+--run\\s+test',
  '(?:bun|deno|go|cargo)\\s+test', 'cargo\\s+nextest', 'python3?\\s+-m\\s+(?:pytest|unittest)',
  '(?:php\\s+)?artisan\\s+test', 'make\\s+(?:test|check)\\b', 'composer\\s+test\\b',
  '(?:bash|sh)\\s+(?:\\S*\\/)?(?:tests?\\/\\S+|test[-_]\\S+|\\S+[-_.]test)\\.sh',
  '(?:bun|npm|pnpm|yarn)\\s+(?:run\\s+)?(?:test|e2e|storybook:test)(?::[\\w:-]+)?(?:\\s|$)',
].join('|') + ')');
const WRAPPER = /^(?:(?:\w+=\S*\s+)+|rtk\s+|timeout\s+\d+[smh]?\s+|bunx\s+|npx\s+|bun\s+x\s+|(?:\S*\/)?node_modules\/\.bin\/|(?:\S*\/)?vendor\/bin\/|bundle\s+exec\s+|(?:uv|poetry)\s+run\s+|exec\s+|time\s+)/;
// The runner part of a command line: what the Tests addon shows as the run's name.
export function runnerOf(command) {
  const quoted = [];
  const text = String(command ?? '')
    .replace(/<<-?\s*(['"]?)(\w+)\1[\s\S]*?\n\s*\2\b/g, ' ')
    .replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, (q) => `\u0000${quoted.push(q) - 1}\u0000`);
  const restore = (t) => t.replace(/\u0000(\d+)\u0000/g, (_, i) => quoted[Number(i)]);
  for (const segment of text.split(/;|&&|\|\||\||\n|\bdo\b|\bthen\b|\$\(|`/)) {
    let s = segment.trim();
    for (let i = 0; i < 6 && WRAPPER.test(s); i++) s = s.replace(WRAPPER, '');
    if (RUNNER.test(s)) return restore(segment.trim().replace(/\s+/g, ' ')).slice(0, 160);
  }
  return null;
}
export const isTestCommand = (command) => runnerOf(command) != null;


const lastNumber = (text, re) => { let n = null; for (const m of text.matchAll(re)) n = Number(m[1]); return n; };
const sumOf = (text, re) => { let n = null; for (const m of text.matchAll(re)) n = (n ?? 0) + Number(m[1]); return n; };

// The pass/fail counts a runner prints last: vitest, playwright, node --test, phpunit, pytest, cargo.
// node --test and cargo print one report per file or crate: a loop over files adds them up.
export function testSummaryOf(text) {
  const t = String(text ?? '');
  const vitest = [...t.matchAll(/^\s*Tests\s+(?:(\d+) failed \| )?(?:\d+ \w+ \| )*(\d+) passed/gm)].at(-1);
  if (vitest) return { passed: Number(vitest[2]), failed: Number(vitest[1] ?? 0) };
  const nodePass = sumOf(t, /^(?:ℹ|#) pass (\d+)/gm);
  if (nodePass != null) return { passed: nodePass, failed: sumOf(t, /^(?:ℹ|#) fail (\d+)/gm) ?? 0 };
  const cargoPass = sumOf(t, /^test result: \w+\. (\d+) passed/gm);
  if (cargoPass != null) return { passed: cargoPass, failed: sumOf(t, /^test result: .*?(\d+) failed/gm) ?? 0 };
  const pytest = [...t.matchAll(/^=+ (.*\bin [\d.]+s\b.*?) =+\s*$/gm)].at(-1)?.[1];
  if (pytest && /\d+ (?:passed|failed)/.test(pytest)) return { passed: Number(/(\d+) passed/.exec(pytest)?.[1] ?? 0), failed: Number(/(\d+) failed/.exec(pytest)?.[1] ?? 0) };
  // rtk shortens a report to one line of its own.
  const short = /^PASS \((\d+)\) FAIL \((\d+)\)/m.exec(t) ?? /^(?:Pytest|cargo test): (\d+) passed(?:, (\d+) failed)?/m.exec(t);
  if (short) return { passed: Number(short[1]), failed: Number(short[2] ?? 0) };
  const phpOk = /OK \((\d+) tests?/.exec(t);
  if (phpOk) return { passed: Number(phpOk[1]), failed: 0 };
  const phpFail = /Tests: (\d+),.*?Failures: (\d+)/s.exec(t);
  if (phpFail) return { passed: Number(phpFail[1]) - Number(phpFail[2]), failed: Number(phpFail[2]) };
  const passed = lastNumber(t, /^\s*(\d+) passed\b/gm);
  if (passed == null) return null;
  return { passed, failed: lastNumber(t, /^\s*(\d+) failed\b/gm) ?? 0 };
}

// A run whose counts were cut off (piped through tail) still shows its failures.
const FAILURE_LINES = /^✖ failing tests:|^not ok \d|ERR_ASSERTION|AssertionError|^\s*FAIL\b|^FAILURES!|^Tests:.*Failures: [1-9]/m;
export const hasFailureLines = (text) => FAILURE_LINES.test(String(text ?? ''));

const countsOf = (line) => {
  const n = (word) => Number(new RegExp(`(\\d+) ${word}`).exec(line ?? '')?.[1] ?? 0);
  return { passed: n('passed'), failed: n('failed'), skipped: n('skipped') };
};

// vitest's own closing lines: test files, tests, duration, and the tests that failed.
export function vitestRecapOf(text) {
  const t = String(text ?? '').replace(/\x1b\[[0-9;]*m/g, '');
  const files = [...t.matchAll(/^\s*Test Files\s+(.*)$/gm)].at(-1)?.[1];
  const tests = [...t.matchAll(/^\s*Tests\s+(.*)$/gm)].at(-1)?.[1];
  if (!files && !tests) return null;
  const failures = [...new Set([...t.matchAll(/^\s*(?:FAIL|×|✗)\s+(\S+\.(?:spec|test)\.\w+\s+>.*?)(?:\s+\d+ms)?\s*$/gm)].map((m) => m[1].trim()))].slice(0, 30);
  const { passed: fp, failed: ff } = countsOf(files);
  return { files: { passed: fp, failed: ff }, tests: countsOf(tests), duration: /^\s*Duration\s+(\S+)/m.exec(t)?.[1] ?? null, failures };
}

export function taskOfOutputPath(path) {
  const m = /\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/tasks\/([a-z0-9]+)\.output$/.exec(String(path ?? ''));
  return m ? { sessionId: m[1], task: m[2] } : null;
}

const resultText = (c) => (typeof c?.content === 'string' ? c.content : (c?.content ?? []).map((p) => p?.text ?? '').join('\n'));

export function testRunsOf(lines, limit = 20) {
  const runs = new Map();
  for (const line of lines) {
    const content = Array.isArray(line?.message?.content) ? line.message.content : [];
    for (const c of content) {
      if (c?.type === 'tool_use' && c.name === 'Bash' && isTestCommand(c.input?.command)) {
        runs.set(c.id, { id: c.id, at: line.timestamp ?? null, command: c.input.command, runner: runnerOf(c.input.command), isVitest: /vitest|test:unit|test:ci/.test(runnerOf(c.input.command) ?? ''), description: c.input.description ?? null, isBackground: Boolean(c.input.run_in_background), state: 'running', endedAt: null, summary: null, output: null });
      } else if (c?.type === 'tool_result' && runs.has(c.tool_use_id)) {
        const run = runs.get(c.tool_use_id);
        const text = resultText(c);
        const background = run.isBackground ? /with ID: ([a-z0-9]+)/.exec(text) : null;
        if (background) { run.task = background[1]; continue; }
        run.endedAt = line.timestamp ?? null;
        run.output = text.slice(-20_000);
        run.summary = testSummaryOf(text);
        run.recap = vitestRecapOf(text);
        run.state = c.is_error || run.summary?.failed || (!run.summary && hasFailureLines(text)) ? 'failed' : run.summary ? 'passed' : 'ended';
      }
    }
  }
  return [...runs.values()].reverse().slice(0, limit);
}
