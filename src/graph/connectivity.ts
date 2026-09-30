/**
 * CONNECTION RESOLUTION — the single authoritative reading of a workflow's `connections` object.
 *
 * n8n stores connections as `connections[<source node NAME>][<type>][<output index>][] = { node: <target node NAME>, … }`
 * and resolves both ends by node name. This module follows exactly that rule and nothing else:
 *
 *   resolved     source key and target both match exactly one functional node by name
 *   unresolved   anything else, with one cause per connection entry (see UnresolvedCause)
 *
 * It never guesses: an entry that would only match a node id, or a name shared by several nodes, is unresolved.
 * Every metric, the graph, the health model and the classifier's connection-derived metrics read this output.
 * No Node or DOM dependencies (shared by the build, the CLI and the static site).
 */
import { analyzeNodeType } from '../classifier/vocabulary';

export type UnresolvedCause =
  | 'missing-source' // source key matches no node name (nor id)
  | 'missing-target' // target matches no node name (nor id)
  | 'id-reference' // source or target matches a node *id*, not a name (n8n resolves by name)
  | 'ambiguous-name' // source or target name is shared by several nodes
  | 'malformed'; // entry is not an object with a string `node`

export const UNRESOLVED_CAUSES: UnresolvedCause[] = ['missing-target', 'missing-source', 'id-reference', 'ambiguous-name', 'malformed'];

export interface FunctionalNode {
  index: number; // position among functional nodes (sticky notes and malformed nodes excluded)
  name: string;
  type: string;
  id: string | null;
  trigger: boolean;
  disabled: boolean;
}

export interface ResolvedConnection {
  source: number; // FunctionalNode.index
  target: number;
  type: string; // main, ai_tool, ai_languageModel, …
  output: number;
}

export interface UnresolvedConnection {
  source: string; // raw source key
  target: string | null; // raw target (null when malformed)
  type: string;
  output: number;
  cause: UnresolvedCause;
}

export interface Connectivity {
  nodes: FunctionalNode[];
  stickyNotes: number;
  malformedNodes: number;
  /** every entry found in connection slot arrays (the old, pre-Sprint-5 `connections` count) */
  raw: number;
  /** distinct resolved connections (source, target, type, output) */
  resolved: ResolvedConnection[];
  /** raw entries that repeat an already-resolved connection exactly */
  repeated: number;
  unresolved: UnresolvedConnection[];
  /** output groups that are not arrays of arrays (counted once each) */
  malformedGroups: number;
  /** node names used by more than one functional node (sorted) */
  duplicateNames: string[];
}

type RawNode = { name?: unknown; type?: unknown; id?: unknown; disabled?: unknown };

export function resolveConnections(wf: unknown): Connectivity {
  const w = (wf && typeof wf === 'object' ? wf : {}) as { nodes?: unknown; connections?: unknown };
  const rawNodes: RawNode[] = Array.isArray(w.nodes) ? (w.nodes as RawNode[]) : [];
  const nodes: FunctionalNode[] = [];
  let stickyNotes = 0;
  let malformedNodes = 0;
  const nameCount = new Map<string, number>();
  for (const [i, n] of rawNodes.entries()) {
    if (!n || typeof n !== 'object' || typeof n.type !== 'string') { malformedNodes++; continue; }
    const info = analyzeNodeType(n.type);
    if (info.isSticky) { stickyNotes++; continue; }
    const name = typeof n.name === 'string' && n.name.trim() ? n.name : `Node ${i + 1}`;
    nameCount.set(name, (nameCount.get(name) ?? 0) + 1);
    nodes.push({ index: nodes.length, name, type: n.type, id: typeof n.id === 'string' ? n.id : null, trigger: info.isTrigger, disabled: n.disabled === true });
  }
  const byName = new Map<string, number>();
  for (const n of nodes) if (nameCount.get(n.name) === 1) byName.set(n.name, n.index);
  const ids = new Set(nodes.map((n) => n.id).filter((x): x is string => x !== null));
  const duplicateNames = [...nameCount].filter(([, c]) => c > 1).map(([n]) => n).sort();

  /** resolves one end; returns the node index or the reason it does not resolve */
  const end = (ref: string, missing: UnresolvedCause): number | UnresolvedCause => {
    const i = byName.get(ref);
    if (i !== undefined) return i;
    if ((nameCount.get(ref) ?? 0) > 1) return 'ambiguous-name';
    if (ids.has(ref)) return 'id-reference';
    return missing;
  };

  const resolved: ResolvedConnection[] = [];
  const unresolved: UnresolvedConnection[] = [];
  const seen = new Set<string>();
  let raw = 0;
  let repeated = 0;
  let malformedGroups = 0;
  const conns = w.connections && typeof w.connections === 'object' && !Array.isArray(w.connections) ? (w.connections as Record<string, unknown>) : {};
  for (const srcKey of Object.keys(conns).sort()) {
    const outputs = conns[srcKey];
    if (!outputs || typeof outputs !== 'object' || Array.isArray(outputs)) { malformedGroups++; continue; }
    for (const type of Object.keys(outputs).sort()) {
      const slots = (outputs as Record<string, unknown>)[type];
      if (!Array.isArray(slots)) { malformedGroups++; continue; }
      slots.forEach((slot, output) => {
        if (slot === null || (Array.isArray(slot) && slot.length === 0)) return; // n8n writes empty/null for unused outputs
        if (!Array.isArray(slot)) { malformedGroups++; return; }
        for (const e of slot) {
          raw++;
          const t = e && typeof e === 'object' ? (e as { node?: unknown }).node : undefined;
          if (typeof t !== 'string') { unresolved.push({ source: srcKey, target: null, type, output, cause: 'malformed' }); continue; }
          const s = end(srcKey, 'missing-source');
          const d = end(t, 'missing-target');
          if (typeof s !== 'number' || typeof d !== 'number') {
            // a missing/ambiguous source outranks the target's reason; ambiguity outranks id-reference
            const cause = typeof s !== 'number' ? s : (d as UnresolvedCause);
            unresolved.push({ source: srcKey, target: t, type, output, cause });
            continue;
          }
          const key = `${s}|${d}|${type}|${output}`;
          if (seen.has(key)) { repeated++; continue; }
          seen.add(key);
          resolved.push({ source: s, target: d, type, output });
        }
      });
    }
  }
  return { nodes, stickyNotes, malformedNodes, raw, resolved, repeated, unresolved, malformedGroups, duplicateNames };
}

/** Graph-derived structural metrics (all counts over functional nodes; sticky notes excluded). */
export interface ConnectivityMetrics {
  nodes: number;
  raw_connections: number;
  resolved_connections: number;
  unresolved_connections: number;
  repeated_connections: number;
  unresolved_by_cause: Partial<Record<UnresolvedCause, number>>;
  /** Σ over nodes of (distinct resolved `main` targets − 1) when a node feeds more than one node */
  branches: number;
  connected_nodes: number; // nodes touching ≥ 1 resolved connection
  disconnected_nodes: number; // nodes touching none (orphans)
  connected_components: number; // weakly connected components among connected nodes
  largest_component: number;
  trigger_connected_nodes: number; // nodes in a component that contains a trigger
  triggers: number;
  duplicate_node_names: number; // distinct names used by more than one node
  ambiguous_connections: number; // unresolved because a name is shared
  malformed: number; // malformed nodes + malformed connection entries/groups
}

export function connectivityMetrics(c: Connectivity): ConnectivityMetrics {
  const n = c.nodes.length;
  const parent = c.nodes.map((x) => x.index);
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const touched = new Set<number>();
  const mainTargets = new Map<number, Set<number>>();
  for (const e of c.resolved) {
    touched.add(e.source); touched.add(e.target);
    const a = find(e.source), b = find(e.target);
    if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
    if (e.type === 'main' && e.source !== e.target) (mainTargets.get(e.source) ?? mainTargets.set(e.source, new Set()).get(e.source)!).add(e.target);
  }
  const size = new Map<number, number>();
  const withTrigger = new Set<number>();
  for (const i of touched) {
    const r = find(i);
    size.set(r, (size.get(r) ?? 0) + 1);
    if (c.nodes[i].trigger) withTrigger.add(r);
  }
  let branches = 0;
  for (const t of mainTargets.values()) if (t.size > 1) branches += t.size - 1;
  const byCause: Partial<Record<UnresolvedCause, number>> = {};
  for (const cause of UNRESOLVED_CAUSES) {
    const k = c.unresolved.filter((u) => u.cause === cause).length;
    if (k) byCause[cause] = k;
  }
  return {
    nodes: n,
    raw_connections: c.raw,
    resolved_connections: c.resolved.length,
    unresolved_connections: c.unresolved.length,
    repeated_connections: c.repeated,
    unresolved_by_cause: byCause,
    branches,
    connected_nodes: touched.size,
    disconnected_nodes: n - touched.size,
    connected_components: size.size,
    largest_component: Math.max(0, ...size.values()),
    trigger_connected_nodes: [...touched].filter((i) => withTrigger.has(find(i))).length,
    triggers: c.nodes.filter((x) => x.trigger).length,
    duplicate_node_names: c.duplicateNames.length,
    ambiguous_connections: byCause['ambiguous-name'] ?? 0,
    malformed: c.malformedNodes + (byCause.malformed ?? 0) + c.malformedGroups,
  };
}
