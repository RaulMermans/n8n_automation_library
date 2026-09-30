/**
 * WORKFLOW HEALTH — deterministic STRUCTURAL validity of a workflow JSON (see docs/WORKFLOW_HEALTH.md).
 *
 * Separate from category, complexity, discovery and human curation. It says whether the file's structure
 * holds together as an n8n workflow (connections resolve, nodes are wired), never whether it is useful or good.
 * It is static analysis only: nothing is executed and no n8n instance is involved.
 *
 * Nothing here repairs, renames or reconnects anything.
 */
import { resolveConnections, connectivityMetrics, type Connectivity, type ConnectivityMetrics, type UnresolvedCause } from './connectivity';

export const HEALTH_VERSION = '1.0.0';

export type HealthStatus = 'healthy' | 'degraded' | 'disconnected' | 'broken' | 'unknown';
export type Importability = 'likely-importable' | 'structurally-degraded' | 'structurally-broken' | 'reference-showcase' | 'unknown';
/** where the analysed JSON lives: our redistributed copy, or the upstream file at the pinned commit (not stored here) */
export type HealthBasis = 'library-file' | 'upstream-snapshot';

export type IssueCode =
  | 'unresolved-connections'
  | 'ambiguous-node-names'
  | 'duplicate-node-names'
  | 'empty-connections'
  | 'mostly-disconnected'
  | 'orphan-nodes'
  | 'node-type-mismatch'
  | 'malformed-structure'
  | 'batch-rewritten-export'
  | 'no-trigger';

export type Severity = 'critical' | 'warning' | 'info';

export interface HealthIssue {
  code: IssueCode;
  severity: Severity;
  count: number;
  /** only for name-related issues: the names involved (at most 5, sorted) */
  names?: string[];
}

export interface WorkflowHealth {
  status: HealthStatus;
  /** 0–100 = resolved share × connected share × (1 − mismatched-type share), rounded */
  score: number;
  basis: HealthBasis;
  issues: HealthIssue[];
  metrics: ConnectivityMetrics & { node_type_mismatches: number };
  version: string;
}

// ---- thresholds (documented in docs/WORKFLOW_HEALTH.md; changing any of them bumps HEALTH_VERSION) ----
/** broken: at least this share of the declared connection entries do not resolve */
export const BROKEN_UNRESOLVED_SHARE = 0.5;
/** disconnected: fewer than this share of nodes touch a resolved connection (workflows with ≥ 2 nodes) */
export const DISCONNECTED_CONNECTED_SHARE = 0.5;
/** degraded by orphans: more than this share of nodes are orphans, or at least ORPHAN_COUNT of them */
export const ORPHAN_SHARE = 0.2;
export const ORPHAN_COUNT = 3;

const SEVERITY_ORDER: Severity[] = ['critical', 'warning', 'info'];
const ISSUE_ORDER: IssueCode[] = ['unresolved-connections', 'empty-connections', 'mostly-disconnected', 'ambiguous-node-names', 'node-type-mismatch', 'malformed-structure', 'orphan-nodes', 'duplicate-node-names', 'batch-rewritten-export', 'no-trigger'];

/**
 * Nodes whose own `notes` field states a different node type than the one they have, in the form written by a
 * batch export rewrite ("This lmChatOpenAi node performs automated tasks …" on a node typed `noOp`).
 * Only this exact, demonstrable pattern counts; nothing is inferred from names or positions.
 */
const TYPE_NOTE = /^This ([A-Za-z0-9]+) node performs automated tasks/;
export function nodeTypeMismatchPairs(wf: unknown): string[] {
  const nodes = (wf as { nodes?: unknown })?.nodes;
  if (!Array.isArray(nodes)) return [];
  const out: string[] = [];
  for (const n of nodes) {
    if (!n || typeof n !== 'object') continue;
    const { notes, type } = n as { notes?: unknown; type?: unknown };
    if (typeof notes !== 'string' || typeof type !== 'string') continue;
    const m = TYPE_NOTE.exec(notes);
    const actual = type.split('.').pop()!;
    if (m && m[1] !== actual) out.push(`${m[1]} → ${actual}`);
  }
  return out;
}
export const nodeTypeMismatches = (wf: unknown): number => nodeTypeMismatchPairs(wf).length;

/**
 * The signature a batch export rewrite leaves at workflow level (all three together):
 * meta.owner "n8n-user", meta.instanceId "workflow-<8 hex>", and the tag "production-ready".
 * Informational only; it changes the importability of a workflow without connections (see importabilityOf).
 */
export function hasBatchRewriteSignature(wf: unknown): boolean {
  const w = (wf ?? {}) as { meta?: { owner?: unknown; instanceId?: unknown }; tags?: unknown };
  return w.meta?.owner === 'n8n-user' && typeof w.meta.instanceId === 'string' && /^workflow-[0-9a-f]{8}$/.test(w.meta.instanceId)
    && Array.isArray(w.tags) && w.tags.includes('production-ready');
}

const orphansDegrade = (m: ConnectivityMetrics) => m.nodes >= 2 && m.disconnected_nodes > 0 && (m.disconnected_nodes / m.nodes > ORPHAN_SHARE || m.disconnected_nodes >= ORPHAN_COUNT);

/** The status rules, evaluated in order (first match wins). Pure function of the metrics (validation re-runs it). */
export function statusFromMetrics(m: WorkflowHealth['metrics']): HealthStatus {
  const n = m.nodes;
  if (n === 0) return 'unknown';
  if (m.raw_connections > 0 && m.unresolved_connections / m.raw_connections >= BROKEN_UNRESOLVED_SHARE) return 'broken';
  if (n >= 2 && m.connected_nodes / n < DISCONNECTED_CONNECTED_SHARE) return 'disconnected';
  if (m.unresolved_connections > 0 || m.ambiguous_connections > 0 || m.node_type_mismatches > 0 || m.malformed > 0 || orphansDegrade(m)) return 'degraded';
  return 'healthy';
}

export function assessHealth(wf: unknown, basis: HealthBasis, c: Connectivity = resolveConnections(wf)): WorkflowHealth {
  const m = connectivityMetrics(c);
  const mismatch = nodeTypeMismatches(wf);
  const n = m.nodes;
  const issues: HealthIssue[] = [];
  const add = (code: IssueCode, severity: Severity, count: number, names?: string[]) => issues.push(names ? { code, severity, count, names } : { code, severity, count });

  const connectedShare = n >= 2 ? m.connected_nodes / n : 1;
  const orphanDegrades = orphansDegrade(m);
  const status = statusFromMetrics({ ...m, node_type_mismatches: mismatch });

  const nonAmbiguous = m.unresolved_connections - m.ambiguous_connections;
  if (nonAmbiguous > 0) add('unresolved-connections', status === 'broken' ? 'critical' : 'warning', nonAmbiguous);
  if (n >= 2 && m.raw_connections === 0) add('empty-connections', 'critical', 0);
  else if (status === 'disconnected') add('mostly-disconnected', 'critical', m.disconnected_nodes);
  const ambiguousNames = c.duplicateNames.filter((name) => c.unresolved.some((u) => u.cause === 'ambiguous-name' && (u.source === name || u.target === name)));
  if (m.ambiguous_connections > 0) add('ambiguous-node-names', 'warning', m.ambiguous_connections, ambiguousNames.slice(0, 5));
  if (mismatch > 0) add('node-type-mismatch', 'warning', mismatch);
  if (m.malformed > 0) add('malformed-structure', 'warning', m.malformed);
  if ((status === 'healthy' || status === 'degraded') && n >= 2 && m.disconnected_nodes > 0) add('orphan-nodes', orphanDegrades ? 'warning' : 'info', m.disconnected_nodes);
  const otherDup = c.duplicateNames.filter((x) => !ambiguousNames.includes(x));
  if (otherDup.length) add('duplicate-node-names', 'info', otherDup.length, otherDup.slice(0, 5));
  if (hasBatchRewriteSignature(wf)) add('batch-rewritten-export', 'info', 0);
  if (n > 0 && m.triggers === 0) add('no-trigger', 'info', 0);
  issues.sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) || ISSUE_ORDER.indexOf(a.code) - ISSUE_ORDER.indexOf(b.code));

  const resolvedShare = m.raw_connections ? (m.raw_connections - m.unresolved_connections) / m.raw_connections : 1;
  const score = n === 0 ? 0 : Math.round(100 * resolvedShare * connectedShare * (1 - mismatch / n));
  return { status, score, basis, issues, metrics: { ...m, node_type_mismatches: mismatch }, version: HEALTH_VERSION };
}

/**
 * Importability = what a person can expect when importing the file into n8n, from static structure only.
 *   healthy                                   → likely-importable
 *   degraded                                  → structurally-degraded
 *   broken                                    → structurally-broken
 *   disconnected + batch-rewritten-export     → structurally-broken  (siblings of the same rewrite demonstrably lost
 *                                               their connections; not treated as intentional showcases)
 *   disconnected otherwise                    → reference-showcase
 *   unknown                                   → unknown
 */
export function importabilityOf(h: WorkflowHealth): Importability {
  switch (h.status) {
    case 'healthy': return 'likely-importable';
    case 'degraded': return 'structurally-degraded';
    case 'broken': return 'structurally-broken';
    case 'disconnected': return h.issues.some((i) => i.code === 'batch-rewritten-export') ? 'structurally-broken' : 'reference-showcase';
    default: return 'unknown';
  }
}

export const IMPORTABILITY_ORDER: Importability[] = ['likely-importable', 'structurally-degraded', 'reference-showcase', 'structurally-broken', 'unknown'];
export const HEALTH_ORDER: HealthStatus[] = ['healthy', 'degraded', 'disconnected', 'broken', 'unknown'];
export type { UnresolvedCause };
