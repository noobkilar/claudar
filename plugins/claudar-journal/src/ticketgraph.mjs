// A ticket's history in one repository, across every branch, laid out like a git client's graph:
// its commits, the branch commits its merges brought in, the cherry-picks of them, and who holds each.
import { execFileSync } from 'node:child_process';

const FIELD = '\x1f';
const RECORD = '\x1e';
const FORMAT = ['%H', '%h', '%P', '%aI', '%ct', '%an', '%D', '%s', '%b'].join('%x1f') + '%x1e';
const PICKED = /\(cherry picked from commit ([0-9a-f]{7,40})\)/;
const MAX_COMMITS = 300;

function git(repo, args) {
  try {
    return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 32 * 1024 * 1024 });
  } catch {
    return '';
  }
}

function parseLog(out) {
  return out.split(RECORD).map((r) => r.replace(/^\n/, '')).filter(Boolean).map((r) => {
    const [sha, short, parents, at, ct, author, refs, subject, body] = r.split(FIELD);
    return { sha, short, parents: parents ? parents.split(' ') : [], at, ct: Number(ct), author, refs: refs ? refs.split(', ').filter((x) => x && !x.startsWith('HEAD')) : [], subject, body: body ?? '' };
  });
}

// Columns and links for rows given newest first: a child is always above its parents.
export function layout(rows) {
  const index = new Map(rows.map((r, i) => [r.sha, i]));
  const lanes = [];
  let width = 0;
  const placed = rows.map((r) => {
    let col = lanes.indexOf(r.sha);
    if (col < 0) {
      col = lanes.indexOf(null);
      if (col < 0) col = lanes.push(null) - 1;
    }
    lanes.forEach((sha, k) => { if (k !== col && sha === r.sha) lanes[k] = null; });
    const [first, ...others] = r.parents;
    lanes[col] = first && index.has(first) ? first : null;
    for (const p of others) {
      if (!index.has(p) || lanes.includes(p)) continue;
      let slot = lanes.indexOf(null);
      if (slot < 0) slot = lanes.push(null) - 1;
      lanes[slot] = p;
    }
    width = Math.max(width, lanes.length, col + 1);
    return { ...r, col };
  });
  for (const r of placed) {
    r.edges = r.parents.map((p) => (index.has(p) ? { toRow: index.get(p), toCol: placed[index.get(p)].col } : { toRow: null, toCol: r.col }));
  }
  return { rows: placed, width };
}

// A cherry-pick names its original with -x; without it, the same whole message on an older commit is
// the original. The subject alone is not enough: '[BUGFIX] #ABC-1234' is the subject of many commits.
export function markCherryPicks(rows) {
  const out = rows.map((r) => ({ ...r }));
  const bySha = (sha) => out.find((r) => r.sha === sha || r.sha.startsWith(sha) || sha.startsWith(r.sha));
  const link = (pick, original) => {
    pick.pickOf = original.sha;
    original.pickedTo = [...new Set([...(original.pickedTo ?? []), pick.sha])];
  };
  for (const r of out) {
    const marker = PICKED.exec(r.body);
    if (!marker) continue;
    const original = bySha(marker[1]);
    if (original && original !== r) link(r, original);
    else r.pickOf = marker[1];
  }
  const message = (r) => `${r.subject}\n${r.body.replace(PICKED, '')}`.trim();
  const bySubject = new Map();
  for (const r of out) if (r.parents.length < 2) bySubject.set(message(r), [...(bySubject.get(message(r)) ?? []), r]);
  for (const same of bySubject.values()) {
    // A commit its marker already names a pick is never the original; on a tie, the lower one in
    // the list (rows come newest first) is the older.
    const candidates = same.filter((r) => !r.pickOf);
    if (same.length < 2 || !candidates.length) continue;
    const original = candidates.reduce((a, b) => (b.at <= a.at ? b : a));
    for (const r of same) if (r !== original && !r.pickOf) link(r, original);
  }
  return out;
}

// Children before parents, the newest first among those ready: commit times tie within a second.
function newestFirst(rows) {
  const shas = new Set(rows.map((r) => r.sha));
  const children = new Map(rows.map((r) => [r.sha, 0]));
  for (const r of rows) for (const p of r.parents) if (shas.has(p)) children.set(p, children.get(p) + 1);
  const ready = rows.filter((r) => children.get(r.sha) === 0);
  const out = [];
  while (ready.length) {
    ready.sort((a, b) => b.ct - a.ct || (a.at < b.at ? 1 : -1));
    const r = ready.shift();
    out.push(r);
    for (const p of r.parents) {
      if (!shas.has(p)) continue;
      children.set(p, children.get(p) - 1);
      if (children.get(p) === 0) ready.push(rows.find((x) => x.sha === p));
    }
  }
  return out;
}

const branchName = (ref) => ref.replace(/[~^].*$/, '').replace(/^remotes\//, '').replace(/^origin\//, 'origin/');

export function ticketGraph(repo, ticket) {
  const refs = git(repo, ['for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes']).split('\n').filter((r) => r && !r.endsWith('/HEAD'));
  const main = refs.find((r) => r === 'refs/remotes/origin/main') ?? refs.find((r) => r === 'refs/heads/main');
  const ticketRefs = refs.filter((r) => r.toLowerCase().includes(ticket.toLowerCase()));
  const found = new Map();
  const add = (rows) => rows.forEach((r) => found.set(r.sha, r));
  const key = ticket.toLowerCase();
  const own = (r) => r.subject.toLowerCase().includes(key);
  add(parseLog(git(repo, ['log', '--all', '-i', '-F', `--grep=${ticket}`, `--max-count=${MAX_COMMITS}`, `--format=${FORMAT}`])).filter(own));
  // A merge of the ticket's own branch brings in commits whose message may not carry the key. A merge
  // of main into that branch is not the ticket's work: it is left out, and so is what it brought.
  const merged = (m) => /^Merge (?:remote-tracking )?branch '([^']+)'/.exec(m.subject)?.[1] ?? (/^Merge [A-Z][A-Z0-9]+-\d+/.test(m.subject) ? ticket : null);
  for (const m of [...found.values()].filter((r) => r.parents.length > 1)) {
    const branch = merged(m);
    if (!branch || !branch.toLowerCase().includes(key)) {
      found.delete(m.sha);
      continue;
    }
    const brought = parseLog(git(repo, ['log', `${m.parents[0]}..${m.parents[1]}`, '--no-merges', '--max-count=60', `--format=${FORMAT}`]));
    if (brought.length < 60) add(brought);
  }
  for (const ref of ticketRefs) add(parseLog(git(repo, ['log', ref, ...(main ? ['--not', main] : []), `--max-count=${MAX_COMMITS}`, `--format=${FORMAT}`])));
  const rows = markCherryPicks(newestFirst([...found.values()]).slice(0, MAX_COMMITS));
  if (rows.length) {
    // The branch shown on a commit is the ticket's own, else main, else a release.
    const named = [...ticketRefs, ...refs.filter((r) => /\/(main|releases\/[^/]+\/root)$/.test(r))];
    const names = named.length ? git(repo, ['name-rev', '--name-only', ...named.map((r) => `--refs=${r}`), ...rows.map((r) => r.sha)]).split('\n') : [];
    rows.forEach((r, i) => { if (names[i] && names[i] !== 'undefined') r.branch = branchName(names[i]); });
  }
  for (const r of rows.filter((x) => x.pickOf)) {
    // Where a pick landed that matters: main and the release branches, each named once.
    const holding = git(repo, ['branch', '-a', '--contains', r.sha, '--format=%(refname:short)']).split('\n').map((b) => b.replace(/^origin\//, '')).filter((b) => b === 'main' || b.startsWith('releases/'));
    r.branches = [...new Set(holding)];
  }
  const { rows: placed, width } = layout(rows);
  return { repo, rows: placed.map(({ body, ct, ...r }) => r), width };
}
