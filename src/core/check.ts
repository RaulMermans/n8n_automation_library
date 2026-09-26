import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import Ajv from 'ajv';
import { ROOT, CODE_ROOT } from './registry.js';
import { contentHash, workflowId } from './hash.js';
import { readShards, shardKey, ALL_SHARD_KEYS } from './shards.js';
import { emptyCuration, type CatalogEntry } from './catalog.js';
import { discoveryScore } from '../discovery/score.js';
import { canonicalize } from './hash.js';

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
        if (contentHash(JSON.parse(text)) !== w.provenance.content_hash) errors.push(`${w.id}: library file hash mismatch`);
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
