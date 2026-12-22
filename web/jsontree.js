import { el } from './api.js';
import { uiPager } from './ui.js';

// A JSON value as a foldable tree: the first levels open, the rest folded behind a preview.
const JT_MAX_PREVIEW = 120;
const JT_MAX_CHILDREN = 500;

const jtKindOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'object' ? 'object' : typeof v);
const jtChildPath = (path, key, isIndex) => (isIndex ? `${path}[${key}]` : /^[A-Za-z_$][\w$]*$/.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`);

function jtPreview(kind, v) {
  if (kind === 'array') return `[${v.length}]`;
  if (kind === 'object') return `{${Object.keys(v).length}}`;
  const text = kind === 'string' ? JSON.stringify(v) : String(v);
  return text.length > JT_MAX_PREVIEW ? `${text.slice(0, JT_MAX_PREVIEW - 1)}…` : text;
}

export function jsonTreeModel(value, { depthOpen = 2, key = null, path = '$', depth = 0 } = {}) {
  const kind = jtKindOf(value);
  const node = { key, path, kind, preview: jtPreview(kind, value), isOpen: depth < depthOpen, children: [], hidden: 0 };
  if (kind === 'array' || kind === 'object') {
    const entries = kind === 'array' ? value.map((v, i) => [i, v]) : Object.entries(value);
    node.children = entries.slice(0, JT_MAX_CHILDREN).map(([k, v]) => jsonTreeModel(v, { depthOpen, key: k, path: jtChildPath(path, k, kind === 'array'), depth: depth + 1 }));
    node.hidden = Math.max(0, entries.length - JT_MAX_CHILDREN);
  }
  return node;
}

function jtNode(n, treeKey) {
  const label = n.key === null ? '' : el('span', { class: 'jt-key' }, typeof n.key === 'number' ? String(n.key) : `"${n.key}"`, ': ');
  if (!n.children.length && !n.hidden) {
    const empty = n.kind === 'array' ? '[]' : n.kind === 'object' ? '{}' : n.preview;
    return el('div', { class: 'jt-leaf', title: n.path }, label, el('span', { class: `jt-v jt-${n.kind}` }, empty));
  }
  return el('details', { class: 'jt-branch', open: n.isOpen || null },
    el('summary', { title: n.path }, label, el('span', { class: 'jt-count' }, n.preview)),
    el('div', { class: 'jt-children' }, ...uiPager(n.children, { key: `json:${treeKey}:${n.path}`, render: (child) => jtNode(child, treeKey) }), n.hidden ? el('div', { class: 'jt-more muted' }, `… ${n.hidden} de plus`) : ''));
}

export function jsonTree(value, options) {
  return el('div', { class: 'jt' }, jtNode(jsonTreeModel(value, options), options?.key ?? ''));
}
