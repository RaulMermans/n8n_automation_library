/**
 * Deterministic layout. Original n8n positions are used when usable; otherwise a layered left→right layout.
 * No randomness: same workflow → same coordinates.
 */
import { parseGraph, NODE_H, NODE_W, type GraphNode, type GraphEdge, type WorkflowGraph } from './parse';

const GAP_X = 250;
const GAP_Y = 96;
const SUB_DY = 120;

/** Original positions are usable when every node has one and few boxes overlap. */
export function originalPositionsUsable(pos: ([number, number] | null)[]): boolean {
  if (!pos.length) return false;
  if (pos.some((p) => p === null)) return false;
  if (pos.length === 1) return true;
  if (pos.length > 600) return false; // skip O(n²) check; computed layout is cheaper to trust
  let overlapping = 0;
  for (let i = 0; i < pos.length; i++) {
    const [ax, ay] = pos[i]!;
    for (let j = 0; j < pos.length; j++) {
      if (i === j) continue;
      const [bx, by] = pos[j]!;
      if (Math.abs(ax - bx) < NODE_W * 0.8 && Math.abs(ay - by) < NODE_H * 0.8) { overlapping++; break; }
    }
  }
  return overlapping / pos.length <= 0.15;
}

const cmpName = (a: GraphNode, b: GraphNode) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1);

/** Layered layout over main edges; AI sub-nodes under the node they feed; unconnected nodes in a grid below. */
export function computeLayout(nodes: GraphNode[], edges: GraphEdge[]): void {
  const main = edges.filter((e) => e.kind === 'main');
  const out = new Map<string, string[]>();
  const indeg = new Map<string, number>(nodes.map((n) => [n.id, 0]));
  for (const e of main) {
    (out.get(e.source) ?? out.set(e.source, []).get(e.source)!).push(e.target);
    indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1);
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const inFlow = new Set(main.flatMap((e) => [e.source, e.target]));
  const flow = nodes.filter((n) => inFlow.has(n.id));
  const roots = flow.filter((n) => n.cls === 'trigger' || !indeg.get(n.id)).sort((a, b) => Number(b.cls === 'trigger') - Number(a.cls === 'trigger') || cmpName(a, b));

  // DFS to drop back edges (loops), then longest-path layering on the resulting DAG
  const state = new Map<string, 0 | 1 | 2>();
  const dag = new Map<string, string[]>();
  const order: string[] = [];
  const visit = (start: string) => {
    const stack: [string, number][] = [[start, 0]];
    state.set(start, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const [id, i] = top;
      const children = [...new Set(out.get(id) ?? [])];
      if (i < children.length) {
        top[1]++;
        const c = children[i];
        const s = state.get(c) ?? 0;
        if (s === 1) continue; // back edge
        (dag.get(id) ?? dag.set(id, []).get(id)!).push(c);
        if (s === 0) { state.set(c, 1); stack.push([c, 0]); }
      } else {
        state.set(id, 2);
        order.push(id);
        stack.pop();
      }
    }
  };
  for (const r of roots) if (!state.get(r.id)) visit(r.id);
  for (const n of [...flow].sort(cmpName)) if (!state.get(n.id)) visit(n.id);

  const layer = new Map<string, number>();
  for (const id of order.reverse()) { // topological order
    const l = layer.get(id) ?? 0;
    layer.set(id, l);
    for (const c of dag.get(id) ?? []) layer.set(c, Math.max(layer.get(c) ?? 0, l + 1));
  }
  const layers: GraphNode[][] = [];
  for (const n of flow) (layers[layer.get(n.id) ?? 0] ??= []).push(n);
  const rank = new Map<string, number>();
  const preds = new Map<string, string[]>();
  for (const [s, cs] of dag) for (const c of cs) (preds.get(c) ?? preds.set(c, []).get(c)!).push(s);
  layers.forEach((ns, li) => {
    const bary = (n: GraphNode) => { const p = (preds.get(n.id) ?? []).map((x) => rank.get(x) ?? 0); return p.length ? p.reduce((a, b) => a + b, 0) / p.length : 0; };
    ns.sort((a, b) => (li ? bary(a) - bary(b) : 0) || cmpName(a, b));
    ns.forEach((n, i) => { rank.set(n.id, i); n.x = li * GAP_X; n.y = i * (GAP_Y + NODE_H); });
  });

  // AI sub-nodes below their consumer
  const subsOf = new Map<string, GraphNode[]>();
  for (const e of edges) if (e.kind === 'ai') { const s = byId.get(e.source)!; if (s.subNode) (subsOf.get(e.target) ?? subsOf.set(e.target, []).get(e.target)!).push(s); }
  const placed = new Set<string>();
  const place = (parent: GraphNode) => {
    const subs = [...new Set(subsOf.get(parent.id) ?? [])].filter((s) => !placed.has(s.id)).sort(cmpName);
    subs.forEach((s, i) => {
      placed.add(s.id);
      s.x = parent.x + (i - (subs.length - 1) / 2) * (NODE_W + 24);
      s.y = parent.y + SUB_DY;
      place(s);
    });
  };
  // push flow layers apart vertically so sub-node rows fit
  if (subsOf.size) for (const n of flow) n.y *= 2;
  for (const n of [...flow].sort(cmpName)) place(n);

  // everything else (orphans, AI nodes feeding orphans) in a grid below
  const rest = nodes.filter((n) => !inFlow.has(n.id) && !placed.has(n.id)).sort(cmpName);
  const maxY = Math.max(0, ...nodes.filter((n) => inFlow.has(n.id) || placed.has(n.id)).map((n) => n.y)) + (inFlow.size ? NODE_H + 140 : 0);
  const cols = Math.max(1, Math.min(6, Math.ceil(Math.sqrt(rest.length))));
  rest.forEach((n, i) => {
    n.x = (i % cols) * (NODE_W + 40);
    n.y = maxY + Math.floor(i / cols) * (NODE_H + 40);
    place(n);
  });
}

/** Full pipeline: parse → layout → normalise to origin. */
export function buildGraph(wf: unknown): WorkflowGraph {
  const { positions, ...g } = parseGraph(wf);
  let layout: WorkflowGraph['layout'] = 'computed';
  if (originalPositionsUsable(positions)) {
    layout = 'original';
    g.nodes.forEach((n, i) => { n.x = positions[i]![0]; n.y = positions[i]![1]; });
  } else computeLayout(g.nodes, g.edges);
  const offX = g.nodes.length ? Math.min(...g.nodes.map((n) => n.x)) : 0;
  const offY = g.nodes.length ? Math.min(...g.nodes.map((n) => n.y)) : 0;
  for (const n of g.nodes) { n.x = Math.round(n.x - offX); n.y = Math.round(n.y - offY); }
  const width = g.nodes.length ? Math.max(...g.nodes.map((n) => n.x)) + NODE_W : 0;
  const height = g.nodes.length ? Math.max(...g.nodes.map((n) => n.y)) + NODE_H : 0;
  return { ...g, layout, width, height };
}
