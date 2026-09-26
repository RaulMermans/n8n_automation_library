/**
 * Near-duplicate groups: canonical workflows sharing a logic_hash (same executable logic, different
 * export metadata / cosmetics). They are NEVER merged. Each group gets one deterministic representative
 * used by discovery queues; every variant stays addressable.
 *
 * Representative order (first difference wins):
 *   1. non-synthetic before synthetic
 *   2. redistributable before catalog-only
 *   3. richer metadata: +1 description, +1 sticky notes, +1 name not derived from the file path
 *   4. clearer name: a name without the `generic-name` caution first
 *   5. stronger architecture: more discovery signals, then higher discovery score
 *   6. lower id (lexicographic)
 */
import type { CatalogEntry } from '../core/catalog.js';

export interface NearDuplicateInfo {
  group_id: string; // nd_ + first 12 hex of logic_hash
  count: number; // workflows in the group, including this one
  representative_id: string;
  is_representative: boolean;
  variant_ids: string[]; // the other members, sorted
}

type Candidate = Pick<CatalogEntry, 'id' | 'description' | 'name_origin' | 'metrics'> & {
  source: Pick<CatalogEntry['source'], 'synthetic' | 'redistributable'>;
  provenance: Pick<CatalogEntry['provenance'], 'logic_hash'>;
  discovery?: { score: number; signals: readonly string[]; cautions: readonly string[] };
};

export const richness = (e: Candidate) => (e.description ? 1 : 0) + (e.metrics.sticky_notes > 0 ? 1 : 0) + (e.name_origin !== 'filename' ? 1 : 0);

export function compareRepresentative(a: Candidate, b: Candidate): number {
  return (
    Number(a.source.synthetic) - Number(b.source.synthetic) ||
    Number(b.source.redistributable) - Number(a.source.redistributable) ||
    richness(b) - richness(a) ||
    Number(a.discovery?.cautions.includes('generic-name') ?? false) - Number(b.discovery?.cautions.includes('generic-name') ?? false) ||
    (b.discovery?.signals.length ?? 0) - (a.discovery?.signals.length ?? 0) ||
    (b.discovery?.score ?? 0) - (a.discovery?.score ?? 0) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

/** Returns info only for workflows that belong to a group of ≥ 2. */
export function nearDuplicateGroups<T extends Candidate>(entries: T[]): Map<string, NearDuplicateInfo> {
  const byLogic = new Map<string, T[]>();
  for (const e of entries) {
    const g = byLogic.get(e.provenance.logic_hash);
    if (g) g.push(e); else byLogic.set(e.provenance.logic_hash, [e]);
  }
  const out = new Map<string, NearDuplicateInfo>();
  for (const [logic, members] of byLogic) {
    if (members.length < 2) continue;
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
