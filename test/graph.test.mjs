import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGraph, layoutGraph, graphSvg } from '../web/graph.js';
import { markdown } from '../web/format.js';

const ids = (g) => g.nodes.map((n) => n.id);

test('a dot digraph gives its nodes, labels, edges and direction', () => {
  const g = parseGraph('digraph G { rankdir=LR; a -> b -> c; a [label="Start"]; b -> d [label="yes"]; }', 'dot');
  assert.equal(g.dir, 'LR');
  assert.deepEqual(ids(g), ['a', 'b', 'c', 'd']);
  assert.equal(g.nodes[0].label, 'Start');
  assert.deepEqual(g.edges.map((e) => [e.from, e.to, e.label]), [['a', 'b', ''], ['b', 'c', ''], ['b', 'd', 'yes']]);
});

test('an undirected dot graph has edges too', () => {
  const g = parseGraph('graph { x -- y }', 'gv');
  assert.deepEqual(g.edges.map((e) => [e.from, e.to]), [['x', 'y']]);
});

test('a mermaid flowchart gives nodes with shapes, edges and labels', () => {
  const g = parseGraph('graph TD\n  A[Start] --> B{Ok?}\n  B -->|yes| C(Go)\n  B -- no --> D', 'mermaid');
  assert.equal(g.dir, 'TD');
  assert.deepEqual(g.nodes.map((n) => [n.id, n.label, n.shape]), [['A', 'Start', 'rect'], ['B', 'Ok?', 'diamond'], ['C', 'Go', 'round'], ['D', 'D', 'rect']]);
  assert.deepEqual(g.edges.map((e) => [e.from, e.to, e.label]), [['A', 'B', ''], ['B', 'C', 'yes'], ['B', 'D', 'no']]);
});

test('anything beyond a simple flowchart is left alone', () => {
  assert.equal(parseGraph('sequenceDiagram\n A->>B: hi', 'mermaid'), null);
  assert.equal(parseGraph('digraph { subgraph cluster_0 { a } }', 'dot'), null);
  assert.equal(parseGraph('graph TD\n subgraph one\n A --> B\n end', 'mermaid'), null);
  assert.equal(parseGraph('not a graph', 'dot'), null);
  assert.equal(parseGraph(`digraph { ${Array.from({ length: 60 }, (_, i) => `n${i} -> n${i + 1}`).join(';')} }`, 'dot'), null);
});

test('the layout puts a target one rank below its source and survives a cycle', () => {
  const g = parseGraph('digraph { a -> b -> c -> a }', 'dot');
  const laid = layoutGraph(g);
  const y = Object.fromEntries(laid.nodes.map((n) => [n.id, n.y]));
  assert.ok(y.a < y.b && y.b < y.c);
  assert.ok(laid.width > 0 && laid.height > 0);
});

test('a left to right layout runs along x', () => {
  const laid = layoutGraph(parseGraph('digraph { rankdir=LR; a -> b }', 'dot'));
  const x = Object.fromEntries(laid.nodes.map((n) => [n.id, n.x]));
  assert.ok(x.a < x.b);
});

test('the svg carries escaped labels', () => {
  const svg = graphSvg('digraph { a [label="<b>&"]; a -> b }', 'dot');
  assert.match(svg, /^<svg /);
  assert.match(svg, /&lt;b&gt;&amp;/);
  assert.doesNotMatch(svg, /<b>/);
});

test('a dot fence renders as a graph and an unsupported one stays code', () => {
  assert.match(markdown('```dot\ndigraph { a -> b }\n```'), /<figure class="graph-block"[^>]*><svg /);
  assert.match(markdown('```mermaid\nsequenceDiagram\n A->>B: hi\n```'), /class="code-block"/);
});

test('an edge that would cross a node is drawn as a curve', () => {
  assert.match(graphSvg('digraph { a -> b -> c; a -> c }', 'dot'), /<path class="gx-edge"/);
  assert.doesNotMatch(graphSvg('digraph { a -> b }', 'dot'), /<path class="gx-edge"/);
});
