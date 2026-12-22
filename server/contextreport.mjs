// What /context writes into the transcript: a Markdown report, parsed into numbers.
export function parseTokens(text) {
  const m = String(text ?? '').replace(/[~,\s]/g, '').match(/^([\d.]+)([kKmM]?)$/);
  if (!m) return null;
  const n = Number(m[1]) * ({ k: 1e3, m: 1e6 }[m[2].toLowerCase()] ?? 1);
  return Math.round(n);
}

function tableAt(lines, start) {
  const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const head = cells(lines[start]);
  const rows = [];
  let rest = null;
  for (let i = start + 2; i < lines.length && lines[i].trim().startsWith('|'); i += 1) {
    const c = cells(lines[i]);
    const more = c[0].match(/^and (\d+) more$/);
    if (more) { rest = { count: Number(more[1]), tokens: parseTokens(c.at(-1)) }; continue; }
    rows.push(Object.fromEntries(head.map((h, j) => [h, c[j] ?? ''])));
  }
  return { head, rows, rest };
}

export function parseContextReport(text) {
  if (typeof text !== 'string' || !text.startsWith('## Context Usage')) return null;
  const lines = text.split('\n');
  const model = text.match(/\*\*Model:\*\*\s*(\S+)/)?.[1] ?? null;
  const head = text.match(/\*\*Tokens:\*\*\s*([\d.]+[kKmM]?)\s*\/\s*([\d.]+[kKmM]?)\s*\((\d+)%\)/);
  const tables = {};
  let categories = [];
  lines.forEach((line, i) => {
    const title = line.match(/^###\s+(.+?)\s*$/)?.[1];
    if (!title || !lines[i + 2]?.trim().startsWith('|')) return;
    const t = tableAt(lines, i + 2);
    if (/usage by category/i.test(title)) {
      categories = t.rows.map((r) => ({ name: r.Category, tokens: parseTokens(r.Tokens), percent: Number(String(r.Percentage).replace('%', '')), isDeferred: /\(deferred\)/i.test(r.Category) }));
    } else tables[title] = t;
  });
  return { model, used: parseTokens(head?.[1]), window: parseTokens(head?.[2]), percent: head ? Number(head[3]) : null, categories, tables };
}
