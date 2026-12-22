// Reads Playwright's list reporter as it prints: one line per finished test, then the summary.
// Shared by the server (finished runs) and the page (runs still going).
const E2E_RESULT = /^\s*(✓|✔|ok|✘|✖|×|x|-|°)\s+\d+\s+(?:\[[^\]]+\]\s+›\s+)?(\S+?):(\d+)(?::\d+)?\s+›\s+(.+?)\s*$/;
const E2E_SUMMARY = /^\s*(\d+) (passed|failed|flaky|skipped)(?: \(([\d.]+m?s|[\d.]+m)\))?\s*$/;

export function e2eRecapOf(output) {
  const text = String(output ?? '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
  const total = Number(/Running (\d+) tests? using/.exec(text)?.[1] ?? 0) || null;
  const tests = new Map();
  const summary = {};
  let duration = null;
  for (const line of text.split('\n')) {
    const r = E2E_RESULT.exec(line);
    if (r) {
      const title = r[4].replace(/\s+\([\d.]+m?s\)$/, '').replace(/\s+\(retry #\d+\)$/, '');
      const key = `${r[2]}:${r[3]} ${title}`;
      const status = /[✓✔]|ok/.test(r[1]) ? 'passed' : /[-°]/.test(r[1]) ? 'skipped' : 'failed';
      const was = tests.get(key);
      tests.set(key, { title, where: `${r[2]}:${r[3]}`, status, hasFailed: Boolean(was?.hasFailed || status === 'failed') });
      continue;
    }
    const s = E2E_SUMMARY.exec(line);
    if (s) { summary[s[2]] = Number(s[1]); if (s[3]) duration = s[3]; }
  }
  if (!total && !tests.size) return null;
  const all = [...tests.values()];
  const count = (pred) => all.filter(pred).length;
  return {
    total,
    passed: summary.passed ?? count((t) => t.status === 'passed' && !t.hasFailed),
    failed: summary.failed ?? count((t) => t.status === 'failed'),
    skipped: summary.skipped ?? count((t) => t.status === 'skipped'),
    flaky: summary.flaky ?? count((t) => t.status === 'passed' && t.hasFailed),
    duration,
    failures: all.filter((t) => t.status === 'failed').map(({ title, where }) => ({ title, where })),
  };
}
