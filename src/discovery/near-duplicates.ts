/**
 * Near-duplicate groups: canonical workflows that share a logic_hash (same executable logic, different export metadata /
 * cosmetics) or are structural copies (same nodes, ≥ 90 % identical settings; see fingerprint.ts). They are NEVER merged. Each group gets one deterministic representative
 * used by discovery queues; every variant stays addressable.
 *
 * Representative order (first difference wins):
 *   1. non-synthetic before synthetic
 *   2. intact structure before minor issues before structurally broken
 *   3. redistributable before catalog-only
 *   4. richer metadata: +1 description, +1 sticky notes, +1 name not derived from the file path
 *   5. clearer name: a name without the `generic-name` caution first
 *   6. stronger architecture: more discovery signals, then higher discovery score
 *   7. lower id (lexicographic)
 */
import type { CatalogEntry } from '../core/catalog.js';
import { isStructuralCopy, type Fingerprint } from './fingerprint.js';

export interface NearDuplicateInfo {
  group_id: string; // nd_ + first 12 hex of the group's lowest logic_hash
  count: number; // workflows in the group, including this one
  representative_id: string;
  is_representative: boolean;
  variant_ids: string[]; // the other members, sorted
}

type Candidate = Pick<CatalogEntry, 'id' | 'description' | 'name_origin' | 'metrics'> & {
  source: Pick<CatalogEntry['source'], 'synthetic' | 'redistributable'>;
  provenance: Pick<CatalogEntry['provenance'], 'logic_hash'>;
  importability_status?: CatalogEntry['importability_status'];
  discovery?: { score: number; signals: readonly string[]; cautions: readonly string[] };
};

export const richness = (e: Candidate) => (e.description ? 1 : 0) + (e.metrics.sticky_notes > 0 ? 1 : 0) + (e.name_origin !== 'filename' ? 1 : 0);

const STRUCTURE_RANK: Record<string, number> = { 'likely-importable': 0, unknown: 0, 'structurally-degraded': 1, 'reference-showcase': 2, 'structurally-broken': 3 };
const structureRank = (e: Candidate) => STRUCTURE_RANK[e.importability_status ?? 'unknown'] ?? 0;

export function compareRepresentative(a: Candidate, b: Candidate): number {
  return (
    Number(a.source.synthetic) - Number(b.source.synthetic) ||
    structureRank(a) - structureRank(b) ||
    Number(b.source.redistributable) - Number(a.source.redistributable) ||
    richness(b) - richness(a) ||
    Number(a.discovery?.cautions.includes('generic-name') ?? false) - Number(b.discovery?.cautions.includes('generic-name') ?? false) ||
    (b.discovery?.signals.length ?? 0) - (a.discovery?.signals.length ?? 0) ||
    (b.discovery?.score ?? 0) - (a.discovery?.score ?? 0) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

/** Returns info only for workflows that belong to a group of ≥ 2. Without fingerprints only the logic_hash is used. */
export function nearDuplicateGroups<T extends Candidate>(entries: T[], fingerprints?: Map<string, Fingerprint>): Map<string, NearDuplicateInfo> {
  const parent = new Map(entries.map((e) => [e.id, e.id]));
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    parent.set(x, r);
    return r;
  };
  const union = (a: string, b: string) => { parent.set(find(a), find(b)); };

  const byLogic = new Map<string, string>();
  for (const e of entries) {
    const first = byLogic.get(e.provenance.logic_hash);
    if (first) union(e.id, first); else byLogic.set(e.provenance.logic_hash, e.id);
  }
  if (fingerprints) {
    const blocks = new Map<string, string[]>();
    for (const e of entries) {
      const f = fingerprints.get(e.id);
      if (!f) continue;
      const b = blocks.get(f.types);
      if (b) b.push(e.id); else blocks.set(f.types, [e.id]);
    }
    for (const ids of blocks.values()) for (let i = 1; i < ids.length; i++) for (let j = 0; j < i; j++) {
      if (find(ids[i]) !== find(ids[j]) && isStructuralCopy(fingerprints.get(ids[i])!, fingerprints.get(ids[j])!)) union(ids[i], ids[j]);
    }
  }

  const groups = new Map<string, T[]>();
  for (const e of entries) {
    const root = find(e.id);
    const g = groups.get(root);
    if (g) g.push(e); else groups.set(root, [e]);
  }
  const out = new Map<string, NearDuplicateInfo>();
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const logic = members.map((m) => m.provenance.logic_hash).sort()[0];
    const sorted = [...members].sort(compareRepresentative);
    const rep = sorted[0].id;
    const ids = members.map((m) => m.id).sort();
    for (const m of members) {
      out.set(m.id, {
        group_id: 'nd_' + logic.slice(0, 12),
        count: members.length,
        representative_id: rep,
        is_representative: m.id === rep,
        variant_ids: ids.filter((x) => x !== m.id),
      });
    }
  }
  return out;
}
