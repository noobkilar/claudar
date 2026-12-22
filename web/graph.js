// Simple flowcharts from dot and mermaid fences, drawn as an inline SVG. Anything else stays a code block.
const GRAPH_MAX_NODES = 40;
const GRAPH_LANGS = /^(dot|gv|graphviz|mermaid)$/i;
const graphEscape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const isGraphLang = (lang) => GRAPH_LANGS.test(lang ?? '');

function graphBuilder() {
  const nodes = new Map();
  const edges = [];
  const node = (id, label, shape) => {
    const known = nodes.get(id) ?? { id, label: id, shape: 'rect' };
    if (label !== undefined && label !== '') known.label = label;
    if (shape) known.shape = shape;
    nodes.set(id, known);
    return known;
  };
  return { nodes, edges, node };
}

const unquote = (s) => {
  const text = s.startsWith('"') ? s.slice(1, -1).replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c)) : s;
  return text.replace(/<br\s*\/?>/gi, '\n');
};

const DOT_TOKEN = /\s*(?:("(?:[^"\\]|\\.)*"|[\w.]+)|(->|--)|\[([^\]]*)\]|(=)|(;))/y;
const DOT_ATTR = /(\w+)\s*=\s*("(?:[^"\\]|\\.)*"|[\w.]+)/g;

function dotStatements(body) {
  const out = [];
  let current = '';
  let inQuote = false;
  let depth = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '"' && body[i - 1] !== '\\') inQuote = !inQuote;
    if (!inQuote && c === '[') depth++;
    if (!inQuote && c === ']') depth--;
    if (!inQuote && depth === 0 && (c === ';' || c === '\n')) { out.push(current); current = ''; continue; }
    current += c;
  }
  out.push(current);
  return out.map((s) => s.trim()).filter(Boolean);
}

function dotAttrs(text) {
  const attrs = {};
  for (const m of text.matchAll(DOT_ATTR)) attrs[m[1]] = unquote(m[2]);
  return attrs;
}

function parseDot(source) {
  const clean = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\n)\s*(\/\/|#)[^\n]*/g, '$1');
  const head = /^\s*(?:strict\s+)?(di)?graph\s*(?:"[^"]*"|[\w.]+)?\s*\{([\s\S]*)\}\s*$/.exec(clean);
  if (!head || /\bsubgraph\b|[{}]/.test(head[2])) return null;
  const { nodes, edges, node } = graphBuilder();
  let dir = 'TD';
  for (const statement of dotStatements(head[2])) {
    const graphAttr = /^rankdir\s*=\s*"?(\w+)"?$/.exec(statement);
    if (graphAttr) { dir = graphAttr[1].toUpperCase() === 'TB' ? 'TD' : graphAttr[1].toUpperCase(); continue; }
    if (/^(graph|node|edge)\s*\[/.test(statement) || /^\w+\s*=/.test(statement)) continue;
    const chain = [];
    let attrs = {};
    DOT_TOKEN.lastIndex = 0;
    let end = 0;
    let isAfterId = false;
    while (end < statement.length) {
      DOT_TOKEN.lastIndex = end;
      const m = DOT_TOKEN.exec(statement);
      if (!m) return null;
      end = DOT_TOKEN.lastIndex;
      if (m[1] !== undefined) { if (isAfterId) return null; chain.push(unquote(m[1])); isAfterId = true; } else if (m[2]) isAfterId = false;
      else if (m[3] !== undefined) attrs = dotAttrs(m[3]);
      else if (m[4]) return null;
    }
    if (!chain.length) return null;
    if (chain.length === 1) { node(chain[0], attrs.label, attrs.shape === 'diamond' ? 'diamond' : undefined); continue; }
    chain.forEach((id) => node(id));
    for (let i = 0; i < chain.length - 1; i++) edges.push({ from: chain[i], to: chain[i + 1], label: attrs.label ?? '' });
  }
  return { dir, nodes: [...nodes.values()], edges };
}

const MERMAID_SHAPES = [
  [/^\(\((.*?)\)\)/, 'round'], [/^\(\[(.*?)\]\)/, 'round'], [/^\[\[(.*?)\]\]/, 'rect'],
  [/^\[(.*?)\]/, 'rect'], [/^\((.*?)\)/, 'round'], [/^\{(.*?)\}/, 'diamond'], [/^>(.*?)\]/, 'rect'],
];
const MERMAID_ARROW = /^\s*(?:(?:-->|---|-\.->|==>|--[ox])(?:\|([^|]*)\|)?|--\s+([^-][^\n]*?)\s+(?:-->|---)|-\.\s+([^\n]*?)\s+\.->)\s*/;

function mermaidNode(text, pos, graph) {
  const idMatch = /^\s*([A-Za-z_][\w]*)/.exec(text.slice(pos));
  if (!idMatch) return null;
  let at = pos + idMatch[0].length;
  let label;
  let shape;
  for (const [pattern, kind] of MERMAID_SHAPES) {
    const m = pattern.exec(text.slice(at));
    if (m) { label = unquote(m[1].trim()); shape = kind; at += m[0].length; break; }
  }
  graph.node(idMatch[1], label, shape);
  return { id: idMatch[1], at };
}

function parseMermaid(source) {
  const lines = source.split('\n').map((l) => l.replace(/%%.*$/, '').trim()).filter(Boolean);
  const head = /^(?:graph|flowchart)\s*(TD|TB|BT|LR|RL)?\s*;?$/i.exec(lines[0] ?? '');
  if (!head) return null;
  const graph = graphBuilder();
  for (const line of lines.slice(1).flatMap((l) => l.split(/;\s*/)).filter(Boolean)) {
    if (/^(classDef|class|style|linkStyle|click|direction)\b/.test(line)) continue;
    if (/^(subgraph|end)\b/.test(line)) return null;
    let current = mermaidNode(line, 0, graph);
    if (!current) return null;
    let pos = current.at;
    while (pos < line.length) {
      const arrow = MERMAID_ARROW.exec(line.slice(pos));
      if (!arrow) return null;
      const next = mermaidNode(line, pos + arrow[0].length, graph);
      if (!next) return null;
      graph.edges.push({ from: current.id, to: next.id, label: unquote((arrow[1] ?? arrow[2] ?? arrow[3] ?? '').trim()) });
      current = next;
      pos = next.at;
    }
  }
  const dir = (head[1] ?? 'TD').toUpperCase();
  return { dir: dir === 'TB' ? 'TD' : dir, nodes: [...graph.nodes.values()], edges: graph.edges };
}

export function parseGraph(source, lang) {
  const graph = /^mermaid$/i.test(lang) ? parseMermaid(String(source)) : parseDot(String(source));
  if (!graph || !graph.nodes.length || graph.nodes.length > GRAPH_MAX_NODES) return null;
  return graph;
}

const NODE_H = 34;
const RANK_GAP = 54;
const NODE_GAP = 26;
const PAD = 16;
const CHAR_W = 7.4;
const BEND_ROOM = 30;

function ranksOf(graph) {
  const out = new Map(graph.nodes.map((n) => [n.id, []]));
  for (const e of graph.edges) if (e.from !== e.to) out.get(e.from)?.push(e.to);
  const state = new Map();
  const forward = [];
  const visit = (id) => {
    state.set(id, 1);
    for (const to of out.get(id)) {
      if (state.get(to) === 1) continue;
      forward.push([id, to]);
      if (!state.has(to)) visit(to);
    }
    state.set(id, 2);
  };
  for (const n of graph.nodes) if (!state.has(n.id)) visit(n.id);
  const rank = new Map(graph.nodes.map((n) => [n.id, 0]));
  for (let pass = 0; pass < graph.nodes.length; pass++) {
    let isChanged = false;
    for (const [from, to] of forward) if (rank.get(to) < rank.get(from) + 1) { rank.set(to, rank.get(from) + 1); isChanged = true; }
    if (!isChanged) break;
  }
  return rank;
}

export function layoutGraph(graph) {
  const rank = ranksOf(graph);
  const isSideways = graph.dir === 'LR' || graph.dir === 'RL';
  const size = new Map(graph.nodes.map((n) => {
    const lines = n.label.split('\n');
    const w = Math.max(56, Math.max(...lines.map((l) => l.length)) * CHAR_W + 28);
    const h = NODE_H + (lines.length - 1) * 16;
    return [n.id, isSideways ? { w: h, h: w } : { w, h }];
  }));
  const rows = [];
  for (const n of graph.nodes) (rows[rank.get(n.id)] ??= []).push(n.id);
  const order = new Map();
  rows.forEach((row) => row.forEach((id, i) => order.set(id, i)));
  for (let sweep = 0; sweep < 2; sweep++) {
    rows.forEach((row, r) => {
      if (!r) return;
      const centre = (id) => {
        const near = graph.edges.filter((e) => e.to === id && rank.get(e.from) === r - 1).map((e) => order.get(e.from));
        return near.length ? near.reduce((a, b) => a + b, 0) / near.length : order.get(id);
      };
      row.sort((a, b) => centre(a) - centre(b));
      row.forEach((id, i) => order.set(id, i));
    });
  }
  const rowWidth = rows.map((row) => row.reduce((sum, id) => sum + size.get(id).w, 0) + (row.length - 1) * NODE_GAP);
  const widest = Math.max(...rowWidth);
  const placed = new Map();
  let y = PAD;
  rows.forEach((row, r) => {
    let x = PAD + (widest - rowWidth[r]) / 2;
    const rowHeight = Math.max(...row.map((id) => size.get(id).h));
    for (const id of row) {
      const { w, h } = size.get(id);
      placed.set(id, { cx: x + w / 2, cy: y + rowHeight / 2, w, h });
      x += w + NODE_GAP;
    }
    y += rowHeight + RANK_GAP;
  });
  const total = { w: widest + PAD * 2, h: y - RANK_GAP + PAD };
  const turn = ({ cx, cy, w, h }) => {
    if (graph.dir === 'BT') return { x: cx, y: total.h - cy, w, h };
    if (graph.dir === 'LR') return { x: cy, y: cx, w: h, h: w };
    if (graph.dir === 'RL') return { x: total.h - cy, y: cx, w: h, h: w };
    return { x: cx, y: cy, w, h };
  };
  const nodes = graph.nodes.map((n) => ({ ...n, ...turn(placed.get(n.id)) }));
  return { nodes, edges: graph.edges, width: isSideways ? total.h : total.w, height: isSideways ? total.w : total.h };
}

function borderPoint(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (!dx && !dy) return { x: from.x, y: from.y };
  const scale = Math.min(from.w / 2 / Math.abs(dx || 1e-9), from.h / 2 / Math.abs(dy || 1e-9));
  return { x: from.x + dx * scale, y: from.y + dy * scale };
}

function bendOf(a, b, nodes) {
  const isBlocked = (n) => n !== a && n !== b && Array.from({ length: 11 }, (_, i) => (i + 1) / 12).some((t) => {
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    return Math.abs(x - n.x) < n.w / 2 + 4 && Math.abs(y - n.y) < n.h / 2 + 4;
  });
  if (!nodes.some(isBlocked)) return null;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  return { x: (a.x + b.x) / 2 - (dy / length) * 46, y: (a.y + b.y) / 2 + (dx / length) * 46 };
}

function shapeSvg(n) {
  const x = n.x - n.w / 2;
  const y = n.y - n.h / 2;
  if (n.shape === 'diamond') return `<polygon class="gx-node" points="${n.x},${y - 4} ${x + n.w + 10},${n.y} ${n.x},${y + n.h + 4} ${x - 10},${n.y}"/>`;
  const radius = n.shape === 'round' ? n.h / 2 : 6;
  return `<rect class="gx-node" x="${x}" y="${y}" width="${n.w}" height="${n.h}" rx="${radius}"/>`;
}

function labelSvg(n) {
  const lines = n.label.split('\n');
  const first = n.y - ((lines.length - 1) * 16) / 2;
  return lines.map((line, i) => `<text class="gx-text" x="${n.x}" y="${first + i * 16}" text-anchor="middle" dominant-baseline="central">${graphEscape(line)}</text>`).join('');
}

export function graphSvg(source, lang) {
  const graph = parseGraph(source, lang);
  if (!graph) return null;
  const laid = layoutGraph(graph);
  const byId = new Map(laid.nodes.map((n) => [n.id, n]));
  const edges = laid.edges.filter((e) => e.from !== e.to).map((e) => {
    const a = byId.get(e.from);
    const b = byId.get(e.to);
    const bend = bendOf(a, b, laid.nodes);
    const p = borderPoint(a, bend ?? b);
    const q = borderPoint(b, bend ?? a);
    const path = bend
      ? `<path class="gx-edge" fill="none" d="M${p.x} ${p.y}Q${bend.x} ${bend.y} ${q.x} ${q.y}" marker-end="url(#gx-arrow)"/>`
      : `<line class="gx-edge" x1="${p.x}" y1="${p.y}" x2="${q.x}" y2="${q.y}" marker-end="url(#gx-arrow)"/>`;
    if (!e.label) return path;
    const mx = bend ? (p.x + 2 * bend.x + q.x) / 4 : (p.x + q.x) / 2;
    const my = bend ? (p.y + 2 * bend.y + q.y) / 4 : (p.y + q.y) / 2;
    const w = e.label.length * 6.4 + 10;
    return `${path}<rect class="gx-label-bg" x="${mx - w / 2}" y="${my - 9}" width="${w}" height="18" rx="4"/><text class="gx-label" x="${mx}" y="${my}" text-anchor="middle" dominant-baseline="central">${graphEscape(e.label)}</text>`;
  });
  const w = Math.round(laid.width);
  const h = Math.round(laid.height);
  return `<svg viewBox="-${BEND_ROOM} -${BEND_ROOM} ${w + BEND_ROOM * 2} ${h + BEND_ROOM * 2}" width="${w + BEND_ROOM * 2}" height="${h + BEND_ROOM * 2}" role="img" xmlns="http://www.w3.org/2000/svg"><defs><marker id="gx-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="gx-head" d="M0 0 10 5 0 10z"/></marker></defs>${edges.join('')}${laid.nodes.map((n) => shapeSvg(n) + labelSvg(n)).join('')}</svg>`;
}
