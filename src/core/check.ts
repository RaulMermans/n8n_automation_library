import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import Ajv from 'ajv';
import { ROOT, CODE_ROOT } from './registry.js';
import { contentHash, workflowId } from './hash.js';
import { loadRedactions } from './redactions.js';
import { readShards, shardKey, ALL_SHARD_KEYS } from './shards.js';
import { emptyCuration, type CatalogEntry } from './catalog.js';
import { discoveryScore } from '../discovery/score.js';
import { canonicalize } from './hash.js';
import { assessHealth, importabilityOf, statusFromMetrics } from '../graph/health.js';
import { parseGraph } from '../graph/parse.js';
import { graphSummary } from '../graph/summary.js';

const STRUCTURAL_CAUTION: Record<string, string | null> = {
  'structurally-broken': 'structurally-broken', 'reference-showcase': 'disconnected', 'structurally-degraded': 'structurally-degraded', 'likely-importable': null, unknown: null,
};

/** Reassembles all shards (sorted by id). Use for validation/tools — clients should read shards individually. */
export function loadCatalog(): { workflows: CatalogEntry[]; shardOf: Map<string, string[]> } {
  const shardOf = new Map<string, string[]>();
  const workflows: CatalogEntry[] = [];
  for (const s of readShards()) {
    for (const [id, e] of Object.entries(s.workflows)) {
      shardOf.set(id, [...(shardOf.get(id) ?? []), s.shard]);
      workflows.push(e);
    }
  }
  workflows.sort((a, b) => (a.id < b.id ? -1 : 1));
  return { workflows, shardOf };
}

export function loadCurationFile(): Record<string, Partial<CatalogEntry['curation']>> {
  const p = join(ROOT, 'curation/curation.json');
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')).workflows ?? {} : {};
}

const validators = new Map<string, ReturnType<Ajv['compile']>>();
export function schemaValidator(file: string) {
  if (!validators.has(file)) {
    const ajv = new Ajv({ allErrors: true, strict: false, validateFormats: false });
    validators.set(file, ajv.compile(JSON.parse(readFileSync(join(CODE_ROOT, 'schemas', file), 'utf8'))));
  }
  return validators.get(file)!;
}
export const entryValidator = () => schemaValidator('workflow-metadata.schema.json');

/** Schema + invariant checks over full entries. Returns human-readable problems (empty = valid). */
export function validateEntries(workflows: CatalogEntry[], opts: { checkLibraryFiles?: boolean; curation?: Record<string, Partial<CatalogEntry['curation']>> } = {}): string[] {
  const validate = entryValidator();
  const errors: string[] = [];
  const redactions = opts.checkLibraryFiles ? loadRedactions() : {};
  const byId = new Map(workflows.map((w) => [w.id, w]));
  if (byId.size !== workflows.length) errors.push('duplicate workflow ids');
  for (const w of workflows) {
    if (!validate(w)) errors.push(`${w.id}: ${validate.errors!.map((e) => `${e.instancePath} ${e.message}`).join('; ')}`);
    if (w.id !== workflowId(w.provenance?.content_hash ?? '')) errors.push(`${w.id}: id does not derive from content_hash`);
    if (w.provenance?.duplicate_count !== w.provenance?.duplicate_sources?.length) errors.push(`${w.id}: duplicate_count mismatch`);
    if (w.source?.redistributable !== (w.library_path !== null)) errors.push(`${w.id}: redistributable ↔ library_path mismatch`);
    if (!w.source?.redistributable && w.library_path) errors.push(`${w.id}: catalog-only workflow claims a library_path`);
    // discovery score must be exactly reproducible from its labels
    if (w.discovery && w.discovery.score !== discoveryScore(w.discovery.signals, w.discovery.cautions, w.classification.complexity)) errors.push(`${w.id}: discovery score not reproducible from labels`);
    // workflow health: metrics agree, status/importability follow the documented rules, cautions reflect them
    const h = w.workflow_health, hm = h?.metrics, m = w.metrics;
    if (h && hm && m) {
      if (hm.raw_connections !== hm.resolved_connections + hm.unresolved_connections + hm.repeated_connections) errors.push(`${w.id}: raw ≠ resolved + unresolved + repeated`);
      if (m.connections !== hm.resolved_connections || m.raw_connections !== hm.raw_connections || m.unresolved_connections !== hm.unresolved_connections || m.branches !== hm.branches || m.nodes !== hm.nodes) errors.push(`${w.id}: metrics disagree with workflow_health (graph parser)`);
      if (h.status !== statusFromMetrics(hm)) errors.push(`${w.id}: health status does not follow the rules`);
      if (w.importability_status !== importabilityOf(h)) errors.push(`${w.id}: importability does not follow the rules`);
      if (h.status === 'healthy' && (hm.unresolved_connections > 0 || hm.ambiguous_connections > 0)) errors.push(`${w.id}: healthy with unresolved connections`);
      if (hm.duplicate_node_names > 0 && !h.issues.some((i) => i.code === 'ambiguous-node-names' || i.code === 'duplicate-node-names')) errors.push(`${w.id}: duplicate names not reported`);
      if (h.basis !== (w.source.redistributable ? 'library-file' : 'upstream-snapshot')) errors.push(`${w.id}: health basis mismatch`);
      const want = STRUCTURAL_CAUTION[w.importability_status];
      const have = w.discovery.cautions.filter((c) => ['structurally-broken', 'disconnected', 'structurally-degraded'].includes(c));
      if (have.join() !== (want ?? '')) errors.push(`${w.id}: structural caution does not match importability`);
      if (w.discovery.cautions.includes('ambiguous-node-names') !== hm.ambiguous_connections > 0) errors.push(`${w.id}: ambiguous-node-names caution inconsistent`);
    }
    // near-duplicate integrity
    const nd = w.near_duplicate;
    if (nd) {
      const rep = byId.get(nd.representative_id);
      if (!rep) errors.push(`${w.id}: representative ${nd.representative_id} missing`);
      else if (rep.near_duplicate?.group_id !== nd.group_id || !rep.near_duplicate.is_representative) errors.push(`${w.id}: representative does not claim group ${nd.group_id}`);
      if (nd.is_representative !== (nd.representative_id === w.id)) errors.push(`${w.id}: is_representative inconsistent`);
      if (nd.variant_ids.length !== nd.count - 1) errors.push(`${w.id}: variant count mismatch`);
      for (const v of nd.variant_ids) if (byId.get(v)?.near_duplicate?.group_id !== nd.group_id) errors.push(`${w.id}: variant ${v} not in group`);
      if (nd.is_representative === w.discovery?.cautions.includes('near-duplicate')) errors.push(`${w.id}: near-duplicate caution inconsistent`);
    } else if (w.discovery?.cautions.includes('near-duplicate')) errors.push(`${w.id}: near-duplicate caution without group`);
    // curation must be exactly the human file (or defaults) — never machine-altered
    if (opts.curation) {
      const expected = { ...emptyCuration(), ...(opts.curation[w.id] ?? {}) };
      if (canonicalize(w.curation) !== canonicalize(expected)) errors.push(`${w.id}: curation differs from curation/curation.json`);
    }
    if (opts.checkLibraryFiles && w.library_path) {
      try {
        const text = readFileSync(join(ROOT, w.library_path), 'utf8').replace(/^﻿/, '');
        const wf = JSON.parse(text);
        if (contentHash(wf) !== (redactions[w.id] ?? w.provenance.content_hash)) errors.push(`${w.id}: library file hash mismatch`);
        // the stored health must be exactly what the graph parser derives from the library file
        else if (canonicalize(assessHealth(wf, 'library-file')) !== canonicalize(w.workflow_health)) errors.push(`${w.id}: workflow_health differs from analysis of the library file`);
        else {
          // graph summaries (site + CLI) describe the same resolved structure as the metadata
          const s = graphSummary({ ...parseGraph(wf), layout: 'computed', width: 0, height: 0 });
          if (s.connections !== w.metrics.connections || s.branches !== w.metrics.branches || s.unconnected !== w.workflow_health.metrics.disconnected_nodes) errors.push(`${w.id}: graph summary disagrees with resolved metrics`);
        }
      } catch (e) {
        errors.push(`${w.id}: library file unreadable (${(e as Error).message})`);
      }
    }
  }
  if (opts.curation) for (const id of Object.keys(opts.curation)) if (!byId.has(id)) errors.push(`curation.json references unknown id ${id}`);
  return errors;
}

/** Shard-level integrity: every id in exactly one shard, in the right shard, counts match, all 256 files present. */
export function validateShardLayout(shardOf: Map<string, string[]>): string[] {
  const errors: string[] = [];
  const shards = readShards();
  const keys = shards.map((s) => s.shard);
  if (keys.join() !== ALL_SHARD_KEYS.join()) errors.push('shard set is not exactly 00..ff');
  for (const s of shards) if (s.count !== Object.keys(s.workflows).length) errors.push(`shard ${s.shard}: count mismatch`);
  for (const [id, where] of shardOf) {
    if (where.length !== 1) errors.push(`${id}: present in ${where.length} shards`);
    else if (where[0] !== shardKey(id)) errors.push(`${id}: in shard ${where[0]}, expected ${shardKey(id)}`);
  }
  return errors;
}
