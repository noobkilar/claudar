// The developer's own commits and merges of a day, in the repos the day's sessions worked in.
import { execFileSync } from 'node:child_process';
import { dayBounds } from './days.mjs';

const TICKET_KEY = /\b([A-Z][A-Z0-9]+-\d+)\b/;
// git filters on the committer date, a commit belongs to its author date: read wider, then keep the day.
const GIT_SLACK_MS = 3 * 86400000;

export function commitsOfDay(repoPaths, day, email, timeZone) {
  const [start, end] = dayBounds(day, timeZone);
  const rows = [];
  const seen = new Set();
  for (const repo of new Set(repoPaths)) {
    let out;
    try {
      // Worktrees of one repository share its history: read each repository once.
      const common = execFileSync('git', ['-C', repo, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (seen.has(common)) continue;
      seen.add(common);
      out = execFileSync(
        'git',
        ['-C', repo, 'log', '--all', `--author=${email}`, `--since=${new Date(start - GIT_SLACK_MS).toISOString()}`, `--until=${new Date(end + GIT_SLACK_MS).toISOString()}`, '--format=%h%x09%aI%x09%P%x09%s'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
      );
    } catch {
      continue;
    }
    for (const raw of out.split('\n').filter(Boolean)) {
      const [sha, at, parents, ...subject] = raw.split('\t');
      const text = subject.join('\t');
      if (Date.parse(at) < start || Date.parse(at) >= end) continue;
      rows.push({ repo, sha, at, subject: text, ticket: TICKET_KEY.exec(text)?.[1] ?? null, isMerge: parents.split(' ').length > 1 });
    }
  }
  return rows.sort((a, b) => (a.at < b.at ? -1 : 1));
}
