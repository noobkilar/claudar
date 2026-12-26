const LOG_LINES = 400;

// One command at a time, its log kept, its sudo asked in the page through `askpass`. No shell.
export function createRun({ spawn, command, cwd, askpass, env = process.env, onChange = () => {} }) {
  const [file, ...args] = command;
  let lines = [];
  let total = 0;
  let run = { state: 'idle', startedAt: null, endedAt: null, exitCode: null, lastError: null };
  const push = (line) => {
    lines.push(line);
    total += 1;
    if (lines.length > LOG_LINES) lines = lines.slice(-LOG_LINES);
  };
  const reader = (stream, isError) => {
    let rest = '';
    stream?.setEncoding?.('utf8');
    stream?.on('data', (chunk) => {
      const parts = (rest + chunk).split('\n');
      rest = parts.pop();
      for (const line of parts) {
        push(line);
        if (isError && line.trim()) run.lastError = line.trim();
      }
    });
    stream?.on('end', () => { if (rest) { push(rest); if (isError && rest.trim()) run.lastError = rest.trim(); } rest = ''; });
  };
  return {
    state: () => ({ ...run, lineCount: total }),
    start() {
      if (run.state === 'running') return { ...run };
      lines = [];
      total = 0;
      run = { state: 'running', startedAt: new Date().toISOString(), endedAt: null, exitCode: null, lastError: null };
      let child;
      try {
        child = spawn(file, args, { cwd, env: { ...env, SUDO_ASKPASS: askpass }, stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (err) {
        run = { ...run, state: 'failed', endedAt: new Date().toISOString(), lastError: String(err?.message ?? err) };
        onChange();
        return { ...run };
      }
      reader(child.stdout, false);
      reader(child.stderr, true);
      child.on('error', (err) => { run = { ...run, state: 'failed', endedAt: new Date().toISOString(), lastError: String(err?.message ?? err) }; onChange(); });
      child.on('close', (code) => {
        if (run.state !== 'running') return;
        run = { ...run, state: code === 0 ? 'succeeded' : 'failed', endedAt: new Date().toISOString(), exitCode: code };
        onChange();
      });
      onChange();
      return { ...run };
    },
    log(after = 0) {
      const first = total - lines.length;
      const from = Math.max(Number(after) || 0, first);
      return { lines: lines.slice(from - first), next: total };
    },
  };
}
