/**
 * Human curation vs machine discovery: aggregate, non-opinionated statistics (reports/curation-calibration.json).
 * Read-only over curation — it never changes curation or discovery weights. Evidence for future MANUAL tuning.
 */
import type { CatalogEntry } from '../core/catalog.js';

export const CALIBRATION_VERSION = '1.0.0';
export const STATUS_ORDER = ['featured', 'recommended', 'reference', 'experimental', 'archived', 'rated-only'] as const;

/** Human decision bucket: explicit status, featured flag without status → featured, quality score only → rated-only. */
export function humanStatus(e: CatalogEntry): string | null {
  const c = e.curation;
  if (c.status) return c.status;
  if (c.featured) return 'featured';
  if (c.quality_score !== null || c.why_saved || c.notes) return 'rated-only';
  return null;
}

const tally = (xs: string[], top?: number) => {
  const e = Object.entries(xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {}))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return Object.fromEntries(top ? e.slice(0, top) : e);
};
const stats = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  return { n: s.length, min: s[0], median: s[Math.floor(s.length / 2)], mean: Math.round(mean * 10) / 10, max: s[s.length - 1] };
};
const band = (n: number) => { const lo = Math.min(90, Math.floor(n / 10) * 10); return `${String(lo).padStart(2, '0')}-${lo === 90 ? 100 : lo + 9}`; };

export function calibrationReport(entries: CatalogEntry[], packIds: string[] = []) {
  const reviewed = entries.filter((e) => humanStatus(e) !== null).sort((a, b) => (a.id < b.id ? -1 : 1));
  const groups: Record<string, CatalogEntry[]> = {};
  for (const e of reviewed) (groups[humanStatus(e)!] ??= []).push(e);
  const positive = reviewed.filter((e) => ['featured', 'recommended'].includes(humanStatus(e)!));
  const negative = reviewed.filter((e) => humanStatus(e) === 'archived');
  const pack = new Set(packIds);

  return {
    version: CALIBRATION_VERSION,
    note: reviewed.length
      ? 'Aggregates only. Discovery weights are never changed automatically; use this as evidence for manual adjustments.'
      : 'No human curation recorded yet. Review workflows with `npm run curate -- --pack` and rebuild.',
    reviewed: reviewed.length,
    review_pack: { size: pack.size, reviewed: reviewed.filter((e) => pack.has(e.id)).length },
    by_status: Object.fromEntries(STATUS_ORDER.filter((s) => groups[s]).map((s) => [s, groups[s].length])),
    featured_flag: reviewed.filter((e) => e.curation.featured).length,
    quality_score: stats(reviewed.map((e) => e.curation.quality_score).filter((q): q is number => q !== null)),
    by_human_status: Object.fromEntries(STATUS_ORDER.filter((s) => groups[s]).map((s) => {
      const g = groups[s];
      return [s, {
        count: g.length,
        discovery_score: stats(g.map((e) => e.discovery.score)),
        discovery_bands: tally(g.map((e) => band(e.discovery.score))),
        complexity: tally(g.map((e) => e.classification.complexity)),
        complexity_score: stats(g.map((e) => e.classification.complexity_score)),
        synthetic: tally(g.map((e) => (e.source.synthetic ? 'synthetic' : 'non-synthetic'))),
        distribution: tally(g.map((e) => (e.source.redistributable ? 'downloadable' : 'catalog-only'))),
        by_source: tally(g.map((e) => e.source.source_id)),
        by_primary_category: tally(g.map((e) => e.classification.primary_category)),
      }];
    })),
    signals_among_featured_or_recommended: tally(positive.flatMap((e) => e.discovery.signals), 15),
    cautions_among_archived: tally(negative.flatMap((e) => e.discovery.cautions), 15),
  };
}

/** Human-curated workflows for the site's Featured / curated sections (catalog/curated.json). */
export function curatedList(entries: CatalogEntry[]) {
  const order = (e: CatalogEntry) => (e.curation.featured ? 0 : 1 + STATUS_ORDER.indexOf((humanStatus(e) ?? 'rated-only') as (typeof STATUS_ORDER)[number]));
  const list = entries.filter((e) => humanStatus(e) !== null && humanStatus(e) !== 'archived')
    .sort((a, b) => order(a) - order(b) || (b.curation.quality_score ?? -1) - (a.curation.quality_score ?? -1) || (a.id < b.id ? -1 : 1));
  return {
    version: CALIBRATION_VERSION,
    purpose: 'Workflows explicitly curated by a human (archived excluded). Distinct from machine discovery ranking.',
    count: list.length,
    workflows: list.map((e) => ({
      id: e.id, name: e.name, description: e.description && e.description.length > 160 ? e.description.slice(0, 159).trimEnd() + '…' : e.description,
      primary_category: e.classification.primary_category, complexity: e.classification.complexity, discovery_score: e.discovery.score,
      integrations: e.integrations.slice(0, 6), architecture: e.classification.architecture, source_id: e.source.source_id,
      redistributable: e.source.redistributable, synthetic: e.source.synthetic, importability: e.importability_status,
      curation: { status: e.curation.status, featured: e.curation.featured, quality_score: e.curation.quality_score, why_saved: e.curation.why_saved },
    })),
  };
}
