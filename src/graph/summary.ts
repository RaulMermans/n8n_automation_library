/**
 * Deterministic structural summaries (no natural-language generation):
 *  - graphSummary: counts, highlights from a controlled vocabulary, and a path when it is unambiguous
 *  - structureOutline: accessible textual structure (steps, branches, sub-nodes, joins, unconnected)
 */
import type { GraphNode, WorkflowGraph } from './parse';

export interface GraphSummary {
  nodes: number;
  connections: number;
  triggers: string[];
  integrations: string[];
  branches: number;
  byClass: Record<string, number>;
  highlights: string[];
  /** 'linear' = the only route through the flow; 'longest' = the longest route from the first trigger */
  path: { kind: 'linear' | 'longest'; steps: string[] } | null;
  unconnected: number;
}

const HIGHLIGHTS: [string, (g: WorkflowGraph) => boolean][] = [
  ['AI agent', (g) => g.nodes.some((n) => n.aiRole === 'agent')],
  ['memory', (g) => g.nodes.some((n) => n.aiRole === 'memory')],
  ['vector retrieval', (g) => g.nodes.some((n) => n.aiRole === 'vector store')],
  ['tool calling', (g) => g.edges.some((e) => e.connectionType === 'ai_tool')],
  ['MCP', (g) => g.nodes.some((n) => n.aiRole === 'MCP')],
  ['sub-workflow', (g) => g.nodes.some((n) => n.cls === 'subworkflow' || n.trigger === 'workflow')],
  ['code', (g) => g.nodes.some((n) => n.cls === 'code')],
  ['error handling', (g) => g.nodes.some((n) => /stopAndError|errorTrigger/.test(n.type))],
];

const mainOut = (g: WorkflowGraph) => {
  const m = new Map<string, { target: string; output: number }[]>();
  for (const e of g.edges) if (e.kind === 'main') (m.get(e.source) ?? m.set(e.source, []).get(e.source)!).push({ target: e.target, output: e.sourceOutput });
  for (const list of m.values()) list.sort((a, b) => a.output - b.output || (a.target < b.target ? -1 : 1));
  return m;
};

export const firstTrigger = (g: WorkflowGraph) =>
  g.nodes.filter((n) => n.cls === 'trigger').sort((a, b) => a.x - b.x || a.y - b.y || (a.id < b.id ? -1 : 1))[0] ?? null;

function collapse(steps: string[]): string[] {
  const out: string[] = [];
  let run = 1;
  steps.forEach((s, i) => {
    if (steps[i + 1] === s) { run++; return; }
    out.push(run > 1 ? `${s} ×${run}` : s);
    run = 1;
  });
  return out;
}

export function graphSummary(g: WorkflowGraph): GraphSummary {
  const out = mainOut(g);
  const byClass: Record<string, number> = {};
  for (const n of g.nodes) byClass[n.cls] = (byClass[n.cls] ?? 0) + 1;
  let branches = 0;
  // same rule as connectivityMetrics().branches (self-loops are not branches)
  for (const [src, list] of out) { const t = new Set(list.map((x) => x.target).filter((x) => x !== src)).size; if (t > 1) branches += t - 1; }
  const connected = new Set(g.edges.flatMap((e) => [e.source, e.target]));
  const byId = new Map(g.nodes.map((n) => [n.id, n]));

  let path: GraphSummary['path'] = null;
  const start = firstTrigger(g);
  if (start) {
    // longest simple path from the first trigger (DFS, capped); linear if no node on it branches
    const best: string[] = [];
    let budget = 20000;
    const dfs = (id: string, trail: string[], seen: Set<string>) => {
      if (--budget < 0) return;
      trail.push(id);
      seen.add(id);
      const next = (out.get(id) ?? []).map((x) => x.target).filter((t) => !seen.has(t));
      if (!next.length && trail.length > best.length) best.splice(0, best.length, ...trail);
      for (const t of [...new Set(next)]) dfs(t, trail, seen);
      trail.pop();
      seen.delete(id);
    };
    dfs(start.id, [], new Set());
    if (best.length >= 2) {
      const linear = best.every((id) => new Set((out.get(id) ?? []).map((x) => x.target)).size <= 1);
      const steps = collapse(best.map((id) => byId.get(id)!.role));
      path = { kind: linear ? 'linear' : 'longest', steps: steps.length > 10 ? [...steps.slice(0, 9), `… ${steps.length - 9} more`] : steps };
    }
  }
  return {
    nodes: g.nodes.length,
    connections: g.edges.length,
    triggers: g.nodes.filter((n) => n.cls === 'trigger').map((n) => n.role),
    integrations: [...new Set(g.nodes.map((n) => n.integration).filter((x): x is string => !!x && x !== 'HTTP/API'))].sort(),
    branches,
    byClass,
    highlights: HIGHLIGHTS.filter(([, test]) => test(g)).map(([h]) => h),
    path,
    unconnected: g.nodes.filter((n) => !connected.has(n.id)).length,
  };
}

/** One-line summary for CLI / cards: "34 nodes · 5 integrations · 1 trigger · 3 branches · AI agent + memory". */
export function summaryLine(s: GraphSummary): string {
  const parts = [`${s.nodes} node${s.nodes === 1 ? '' : 's'}`, `${s.integrations.length} integration${s.integrations.length === 1 ? '' : 's'}`,
    `${s.triggers.length} trigger${s.triggers.length === 1 ? '' : 's'}`, `${s.branches} branch${s.branches === 1 ? '' : 'es'}`];
  if (s.highlights.length) parts.push(s.highlights.join(' + '));
  return parts.join(' · ');
}

// ---------------- accessible outline ----------------

export interface OutlineStep {
  step: number;
  nodeId: string;
  name: string;
  role: string;
  cls: GraphNode['cls'];
  uses: { name: string; role: string }[]; // AI sub-nodes feeding this step
  branches: { label: string; items: OutlineItem[] }[];
}
export type OutlineItem = { kind: 'step'; value: OutlineStep } | { kind: 'join'; step: number; name: string };

export interface Outline {
  flows: OutlineItem[][]; // one per entry point
  unconnected: { name: string; role: string }[];
  truncated: boolean;
}

const MAX_OUTLINE_STEPS = 400;

export function structureOutline(g: WorkflowGraph): Outline {
  const out = mainOut(g);
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const supplies = new Map<string, GraphNode[]>();
  for (const e of g.edges) if (e.kind === 'ai' && byId.get(e.source)?.subNode) (supplies.get(e.target) ?? supplies.set(e.target, []).get(e.target)!).push(byId.get(e.source)!);
  const indeg = new Map<string, number>();
  for (const list of out.values()) for (const x of list) indeg.set(x.target, (indeg.get(x.target) ?? 0) + 1);
  const inFlow = new Set(g.edges.filter((e) => e.kind === 'main').flatMap((e) => [e.source, e.target]));
  const stepOf = new Map<string, number>();
  let counter = 0;
  let truncated = false;

  const branchLabel = (src: GraphNode, output: number, outputs: number, idx: number) => {
    if (/\.if$/.test(src.type) && outputs > 1) return output === 0 ? 'If true' : 'If false';
    if ((/\.switch$/.test(src.type) || /\.filter$/.test(src.type)) && outputs > 1) return `Output ${output + 1}`;
    if (outputs > 1) return `Output ${output + 1}`;
    return `Parallel path ${idx + 1}`;
  };

  const walk = (startId: string): OutlineItem[] => {
    const items: OutlineItem[] = [];
    let id: string | null = startId;
    while (id) {
      const node: GraphNode = byId.get(id)!;
      if (stepOf.has(id)) { items.push({ kind: 'join', step: stepOf.get(id)!, name: node.name }); break; }
      if (counter >= MAX_OUTLINE_STEPS) { truncated = true; break; }
      const step: OutlineStep = {
        step: ++counter, nodeId: id, name: node.name, role: node.role, cls: node.cls,
        uses: [...new Set(supplies.get(id) ?? [])].sort((a, b) => (a.name < b.name ? -1 : 1)).map((s) => ({ name: s.name, role: s.role })),
        branches: [],
      };
      stepOf.set(id, step.step);
      items.push({ kind: 'step', value: step });
      const next: { target: string; output: number }[] = out.get(id) ?? [];
      const targets: { target: string; output: number }[] = [...new Map(next.map((x) => [x.target, x])).values()];
      if (targets.length === 1) { id = targets[0].target; continue; }
      const outputs = new Set(next.map((x) => x.output)).size;
      const seenLabels = new Map<string, number>();
      step.branches = targets.map((t, i) => {
        let label = branchLabel(node, t.output, outputs, i);
        const n = (seenLabels.get(label) ?? 0) + 1;
        seenLabels.set(label, n);
        if (n > 1) label = `${label} (${n})`;
        return { label, items: walk(t.target) };
      });
      id = null;
    }
    return items;
  };

  const entries = g.nodes.filter((n) => inFlow.has(n.id) && (n.cls === 'trigger' || !indeg.get(n.id)))
    .sort((a, b) => Number(b.cls === 'trigger') - Number(a.cls === 'trigger') || a.x - b.x || a.y - b.y || (a.id < b.id ? -1 : 1));
  const flows: OutlineItem[][] = [];
  for (const e of entries) if (!stepOf.has(e.id)) flows.push(walk(e.id));
  // cycles with no entry point
  for (const n of g.nodes) if (inFlow.has(n.id) && !stepOf.has(n.id) && !truncated) flows.push(walk(n.id));
  const listed = new Set([...stepOf.keys(), ...[...supplies.values()].flat().map((n) => n.id)]);
  const unconnected = g.nodes.filter((n) => !listed.has(n.id) && !inFlow.has(n.id)).map((n) => ({ name: n.name, role: n.role }));
  return { flows, unconnected, truncated };
}

/** Node ids of the connected component containing the first trigger (or the first node), breadth-first and optionally
 *  limited to the first `limit` nodes: the initial viewport focus. */
export function focusComponent(g: WorkflowGraph, limit = Infinity): string[] {
  const start = firstTrigger(g) ?? [...g.nodes].sort((a, b) => a.x - b.x || a.y - b.y)[0];
  if (!start) return [];
  const adj = new Map<string, string[]>();
  for (const e of g.edges) {
    (adj.get(e.source) ?? adj.set(e.source, []).get(e.source)!).push(e.target);
    (adj.get(e.target) ?? adj.set(e.target, []).get(e.target)!).push(e.source);
  }
  const seen = new Set([start.id]);
  const queue = [start.id];
  while (queue.length && seen.size < limit) for (const n of adj.get(queue.shift()!) ?? []) if (!seen.has(n) && seen.size < limit) { seen.add(n); queue.push(n); }
  return g.nodes.filter((n) => seen.has(n.id)).map((n) => n.id);
}
