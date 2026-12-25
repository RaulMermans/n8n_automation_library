/**
 * Structural integrity reports (Sprint 5). Deterministic aggregates over the catalog's workflow health:
 *   reports/connection-integrity.json   corpus-wide health / importability, breakdowns, unresolved causes
 *   reports/source-integrity.json       per-source statistics + demonstrable forensic patterns, inherited vs native
 *   reports/workflow-health-index.json  drill-down: ids per importability status (non-likely-importable only)
 *
 * Only facts computed from the files are reported. Nothing is inferred about how or why upstream files changed.
 */
import type { CatalogEntry } from '../core/catalog.js';
import { HEALTH_ORDER, IMPORTABILITY_ORDER, HEALTH_VERSION, type Importability } from '../graph/health';
import { UNRESOLVED_CAUSES } from '../graph/connectivity';

/** Per-workflow forensic facts gathered by the build while it reads each representative file. */
export interface Forensics {
  /** unresolved targets whose name starts with "error-handler-" */
  errorHandlerTargets: number;
  /** connection source keys that equal a node id rather than a node name */
  idKeyedSources: number;
  /** "noted type → actual type" for nodes whose notes state another type */
  mismatchPairs: string[];
}

const tally = (xs: string[]) => Object.fromEntries(Object.entries(xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {})).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
const ordered = <T extends string>(order: T[], xs: T[]) => Object.fromEntries(order.map((k) => [k, xs.filter((x) => x === k).length]));
const band = (n: number) => { const lo = Math.min(90, Math.floor(n / 10) * 10); return `${String(lo).padStart(2, '0')}-${lo === 90 ? 100 : lo + 9}`; };
const sourceKey = (e: CatalogEntry) => (e.source.subset ? `${e.source.source_id}:${e.source.subset.replace(/\/$/, '')}` : e.source.source_id);

function breakdown(entries: CatalogEntry[], key: (e: CatalogEntry) => string) {
  const groups = new Map<string, CatalogEntry[]>();
  for (const e of entries) { const k = key(e); (groups.get(k) ?? groups.set(k, []).get(k)!).push(e); }
  return Object.fromEntries([...groups].sort((a, b) => a[0].localeCompare(b[0])).map(([k, es]) => [k, { total: es.length, ...ordered(IMPORTABILITY_ORDER, es.map((e) => e.importability_status)) }]));
}

export function connectionIntegrityReport(entries: CatalogEntry[]) {
  const scope = (label: string, es: CatalogEntry[]) => {
    const m = es.map((e) => e.workflow_health.metrics);
    const raw = m.reduce((a, x) => a + x.raw_connections, 0);
    const resolved = m.reduce((a, x) => a + x.resolved_connections, 0);
    const unresolved = m.reduce((a, x) => a + x.unresolved_connections, 0);
    const repeated = m.reduce((a, x) => a + x.repeated_connections, 0);
    const byCause = Object.fromEntries(UNRESOLVED_CAUSES.map((c) => [c, m.reduce((a, x) => a + (x.unresolved_by_cause[c] ?? 0), 0)]));
    const wfByCause = Object.fromEntries(UNRESOLVED_CAUSES.map((c) => [c, m.filter((x) => (x.unresolved_by_cause[c] ?? 0) > 0).length]));
    return {
      scope: label,
      workflows: es.length,
      by_health: ordered(HEALTH_ORDER, es.map((e) => e.workflow_health.status)),
      by_importability: ordered(IMPORTABILITY_ORDER, es.map((e) => e.importability_status)),
      connections: { raw, resolved, unresolved, repeated_identical: repeated, note: 'raw = resolved + unresolved + repeated_identical' },
      workflows_with_unresolved_connections: m.filter((x) => x.unresolved_connections > 0).length,
      workflows_with_empty_connections: es.filter((e) => e.workflow_health.issues.some((i) => i.code === 'empty-connections')).length,
      workflows_with_duplicate_node_names: m.filter((x) => x.duplicate_node_names > 0).length,
      workflows_with_ambiguous_connections: m.filter((x) => x.ambiguous_connections > 0).length,
      workflows_with_orphan_nodes: m.filter((x) => x.disconnected_nodes > 0 && x.nodes >= 2 && x.raw_connections > 0).length,
      workflows_with_node_type_mismatch: m.filter((x) => x.node_type_mismatches > 0).length,
      unresolved_connections_by_cause: byCause,
      workflows_by_unresolved_cause: wfByCause,
      by_issue: tally(es.flatMap((e) => e.workflow_health.issues.map((i) => i.code))),
    };
  };
  const dl = entries.filter((e) => e.source.redistributable);
  return {
    health_version: HEALTH_VERSION,
    method: 'Static analysis of each canonical workflow JSON. Connections resolve by node name only (n8n semantics). Nothing is executed, repaired or reconnected. See docs/WORKFLOW_HEALTH.md.',
    downloadable: {
      ...scope('downloadable workflows (JSON stored in workflows/library/, analysed from that file)', dl),
      by_source: breakdown(dl, sourceKey),
      by_primary_category: breakdown(dl, (e) => e.classification.primary_category),
      by_complexity: breakdown(dl, (e) => e.classification.complexity),
      by_synthetic: breakdown(dl, (e) => (e.source.synthetic ? 'synthetic' : 'real')),
      by_discovery_band: breakdown(dl, (e) => band(e.discovery.score)),
    },
    catalog_only: {
      ...scope('catalog-only workflows (analysed from the upstream file at the pinned commit; JSON not stored here)', entries.filter((e) => !e.source.redistributable)),
      by_source: breakdown(entries.filter((e) => !e.source.redistributable), sourceKey),
    },
    all: { workflows: entries.length, by_health: ordered(HEALTH_ORDER, entries.map((e) => e.workflow_health.status)), by_importability: ordered(IMPORTABILITY_ORDER, entries.map((e) => e.importability_status)) },
  };
}

/**
 * Per source (canonical representatives and, separately, every source file via exact-duplicate provenance).
 * Inherited vs native: a canonical workflow's structural problem is INHERITED when another canonical workflow in the
 * same near-duplicate group comes from a higher-priority source and has the same importability.
 * Independent failures are counted once per logic group.
 */
export function sourceIntegrityReport(entries: CatalogEntry[], forensics: Map<string, Forensics>, sourcePriority: Map<string, number>) {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const problem = (s: Importability) => s !== 'likely-importable' && s !== 'unknown';
  const origin = (e: CatalogEntry): string | null => {
    if (!e.near_duplicate) return null;
    let best: CatalogEntry | null = null;
    for (const id of e.near_duplicate.variant_ids) {
      const o = byId.get(id)!;
      if (o.source.source_id === e.source.source_id || o.importability_status !== e.importability_status) continue;
      if ((sourcePriority.get(o.source.source_id) ?? 99) >= (sourcePriority.get(e.source.source_id) ?? 99)) continue;
      if (!best || (sourcePriority.get(o.source.source_id)! < sourcePriority.get(best.source.source_id)!)) best = o;
    }
    return best ? sourceKey(best) : null;
  };

  const keys = [...new Set(entries.map(sourceKey))].sort();
  const perSource: Record<string, unknown> = {};
  for (const k of keys) {
    const es = entries.filter((e) => sourceKey(e) === k);
    const bad = es.filter((e) => problem(e.importability_status));
    const inherited = bad.map((e) => origin(e)).filter((x): x is string => !!x);
    const f = es.map((e) => forensics.get(e.id)!);
    const withIssue = (code: string) => es.filter((e) => e.workflow_health.issues.some((i) => i.code === code)).length;
    perSource[k] = {
      canonical_workflows: es.length,
      redistributable: es.filter((e) => e.source.redistributable).length,
      by_health: ordered(HEALTH_ORDER, es.map((e) => e.workflow_health.status)),
      by_importability: ordered(IMPORTABILITY_ORDER, es.map((e) => e.importability_status)),
      with_structural_problem: bad.length,
      inherited_from: tally(inherited),
      native: bad.length - inherited.length,
      distinct_logic_groups_with_problem: new Set(bad.map((e) => e.provenance.logic_hash)).size,
      patterns: {
        batch_rewrite_signature: withIssue('batch-rewritten-export'),
        empty_connections: withIssue('empty-connections'),
        workflows_with_id_keyed_sources: f.filter((x) => x.idKeyedSources > 0).length,
        id_keyed_source_keys: f.reduce((a, x) => a + x.idKeyedSources, 0),
        workflows_with_error_handler_targets: f.filter((x) => x.errorHandlerTargets > 0).length,
        error_handler_targets: f.reduce((a, x) => a + x.errorHandlerTargets, 0),
        workflows_with_node_type_mismatch: f.filter((x) => x.mismatchPairs.length > 0).length,
        node_type_mismatches: f.reduce((a, x) => a + x.mismatchPairs.length, 0),
        top_node_type_mismatches: Object.fromEntries(Object.entries(tally(f.flatMap((x) => x.mismatchPairs))).slice(0, 12)),
        duplicate_node_names: es.filter((e) => e.workflow_health.metrics.duplicate_node_names > 0).length,
      },
    };
  }

  // every source FILE, attributed through exact-duplicate provenance (identical canonical content ⇒ identical analysis)
  const files: Record<string, Record<string, number>> = {};
  for (const e of entries) {
    for (const s of [e.source.source_id, ...e.provenance.duplicate_sources.map((d) => d.source_id)]) {
      const t = (files[s] ??= { files: 0, ...Object.fromEntries(IMPORTABILITY_ORDER.map((x) => [x, 0])) });
      t.files++;
      t[e.importability_status]++;
    }
  }

  const bad = entries.filter((e) => problem(e.importability_status));
  const groups = new Map<string, CatalogEntry[]>();
  for (const e of bad) (groups.get(e.provenance.logic_hash) ?? groups.set(e.provenance.logic_hash, []).get(e.provenance.logic_hash)!).push(e);
  return {
    health_version: HEALTH_VERSION,
    method: 'Counts come from the files themselves. "patterns" are exact, checkable conditions (see docs/WORKFLOW_HEALTH.md § Source findings); nothing here states why a file looks the way it does.',
    inheritance_rule: 'A canonical workflow\'s structural problem is inherited when a workflow in the same near-duplicate group (same logic, or same nodes and settings) from a higher-priority source has the same importability status. Independent failures are counted per logic group.',
    per_source: perSource,
    per_source_files: Object.fromEntries(Object.entries(files).sort((a, b) => a[0].localeCompare(b[0]))),
    independent_failures: {
      canonical_workflows_with_problem: bad.length,
      distinct_logic_groups: groups.size,
      logic_groups_spanning_sources: [...groups.values()].filter((g) => new Set(g.map((e) => e.source.source_id)).size > 1).length,
      by_originating_source: tally([...groups.values()].map((g) => [...g].sort((a, b) => (sourcePriority.get(a.source.source_id) ?? 99) - (sourcePriority.get(b.source.source_id) ?? 99) || (a.id < b.id ? -1 : 1))[0]).map(sourceKey)),
    },
  };
}

/** Drill-down: ids by importability for everything that is not likely-importable (sorted). */
export function healthIndex(entries: CatalogEntry[]) {
  const out: Record<string, string[]> = {};
  for (const s of IMPORTABILITY_ORDER) if (s !== 'likely-importable') out[s] = entries.filter((e) => e.importability_status === s).map((e) => e.id).sort();
  return { health_version: HEALTH_VERSION, note: 'Workflow ids per importability status; likely-importable omitted. Full detail per id: catalog/workflows/<id[3..5]>.json → workflow_health.', ...out };
}
