/** Systematic breakdown of workflows classified `other` → reports/other-analysis.json. */
import type { CatalogEntry } from '../core/catalog.js';

const STOP = new Set('a an the and or to of for in on with from by via using into your my n8n workflow workflows automation automate automated auto new get send create data'.split(' '));

const tally = (xs: string[], top = 25) => {
  const m: Record<string, number> = {};
  for (const x of xs) m[x] = (m[x] ?? 0) + 1;
  return Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, top));
};

export function sourceFolder(e: CatalogEntry): string {
  const p = e.source.subset ?? e.source.upstream_category ?? e.source.path.split('/').slice(0, -1).slice(0, 2).join('/');
  return `${e.source.source_id}:${p || '(root)'}`;
}

export function otherAnalysis(entries: CatalogEntry[], raw: Map<string, Partial<Record<string, number>>>) {
  const o = entries.filter((e) => e.classification.primary_category === 'other');
  const nearMiss = o.map((e) => {
    const best = Object.entries(raw.get(e.id) ?? {}).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0) || a[0].localeCompare(b[0]))[0];
    return best ? `${best[0]} (${(best[1] ?? 0) >= 2 ? '2–2.4' : '<2'})` : '(no evidence)';
  });
  const terms = o.flatMap((e) => [...new Set(e.name.toLowerCase().split(/[^a-z0-9]+/))].filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w)));
  return {
    total_other: o.length,
    share_of_catalog: Math.round((o.length / entries.length) * 10000) / 100,
    by_synthetic: tally(o.map((e) => (e.source.synthetic ? 'synthetic' : 'non-synthetic'))),
    by_distribution: tally(o.map((e) => (e.source.redistributable ? 'redistributable' : 'catalog-only'))),
    by_source_folder: tally(o.map(sourceFolder), 30),
    by_integration_count: tally(o.map((e) => (e.metrics.integrations >= 4 ? '4+' : String(e.metrics.integrations)))),
    by_integration: tally(o.flatMap((e) => e.integrations), 30),
    by_architecture: tally(o.flatMap((e) => e.classification.architecture)),
    by_trigger: tally(o.flatMap((e) => e.triggers)),
    by_complexity: tally(o.map((e) => e.classification.complexity)),
    by_name_origin: tally(o.map((e) => e.name_origin)),
    by_caution: tally(o.flatMap((e) => e.discovery.cautions)),
    by_tag: tally(o.flatMap((e) => e.classification.tags), 30),
    nearest_category_below_threshold: tally(nearMiss, 30),
    common_name_terms: tally(terms, 60),
  };
}
