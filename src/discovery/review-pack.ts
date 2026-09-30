/**
 * Calibration review pack: ~100 high-signal, diverse candidates for HUMAN review (never auto-curated).
 *
 * Deterministic selection:
 *  1. eligible = queue-eligible (near-duplicate representative, uncurated, score > 0, not structurally broken, not a
 *     reference showcase), non-synthetic, importability likely-importable or structurally-degraded, meaningfully
 *     connected (RESOLVED connections ≥ max(2, nodes/2)), and none of the cautions below
 *  2. ten themes × 10 slots, filled round-robin (theme order fixed) so reviewing in order alternates themes
 *  3. each theme takes its best remaining candidate (likely-importable before structurally-degraded, then
 *     discovery ↓, complexity ↓, id ↑) subject to:
 *     - not already in the pack, no repeated (normalised) name
 *     - ≤ 6 catalog-only per theme while downloadable candidates remain (so most graphs can be inspected)
 *     - ≤ 15 per primary category across the pack while alternatives remain
 *  4. slots a theme cannot fill are filled from the overall ranking
 */
import type { CatalogEntry } from '../core/catalog.js';
import { isQueueEligible, rankCompare } from './queues.js';

export const REVIEW_PACK_VERSION = '1.1.0';
export const PACK_SIZE = 100;
const PER_THEME = 10;
const MAX_CATALOG_ONLY_PER_THEME = 6;
const MAX_PER_CATEGORY = 15;
const EXCLUDED_CAUTIONS = ['synthetic', 'structurally-broken', 'disconnected', 'very-small', 'generic-name', 'unusually-large'];
const PACK_IMPORTABILITY = ['likely-importable', 'structurally-degraded'];

const cats = (e: CatalogEntry) => [e.classification.primary_category, ...e.classification.secondary_categories];
const has = (e: CatalogEntry, ...c: string[]) => cats(e).some((x) => c.includes(x));
const arch = (e: CatalogEntry, a: string) => e.classification.architecture.includes(a);

export const THEMES: { id: string; rule: string; test: (e: CatalogEntry) => boolean }[] = [
  { id: 'ai-agents', rule: 'architecture ai-agent', test: (e) => arch(e, 'ai-agent') },
  { id: 'rag', rule: 'architecture rag', test: (e) => arch(e, 'rag') },
  { id: 'mcp', rule: 'architecture mcp', test: (e) => arch(e, 'mcp') },
  { id: 'content', rule: 'category content-media or social-media', test: (e) => has(e, 'content-media', 'social-media') },
  { id: 'sales', rule: 'category sales-lead-generation, crm, marketing or ecommerce', test: (e) => has(e, 'sales-lead-generation', 'crm', 'marketing', 'ecommerce') },
  { id: 'research', rule: 'category research or scraping-extraction', test: (e) => has(e, 'research', 'scraping-extraction') },
  { id: 'data', rule: 'category data-analytics, finance or documents-files', test: (e) => has(e, 'data-analytics', 'finance', 'documents-files') },
  { id: 'engineering', rule: 'category engineering, devops or monitoring-alerts', test: (e) => has(e, 'engineering', 'devops', 'monitoring-alerts') },
  { id: 'productivity', rule: 'category productivity, communication or customer-support', test: (e) => has(e, 'productivity', 'communication', 'customer-support') },
  { id: 'operations', rule: 'category operations or architecture human-in-the-loop', test: (e) => has(e, 'operations') || arch(e, 'human-in-the-loop') },
];

export function packEligible(e: CatalogEntry): boolean {
  const m = e.metrics;
  return isQueueEligible(e) && !e.source.synthetic && PACK_IMPORTABILITY.includes(e.importability_status) && m.connections >= Math.max(2, m.nodes / 2)
    && !e.discovery.cautions.some((c) => EXCLUDED_CAUTIONS.includes(c));
}

const normName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export interface PackEntry {
  position: number; theme: string; id: string; name: string; discovery_score: number; primary_category: string; complexity: string; importability: string;
  source_id: string; redistributable: boolean; near_duplicate_count: number;
}

export function buildReviewPack(entries: CatalogEntry[], size = PACK_SIZE) {
  // strong preference: every likely-importable candidate ranks before any structurally-degraded one
  const importRank = (e: CatalogEntry) => (e.importability_status === 'likely-importable' ? 0 : 1);
  const pool = entries.filter(packEligible).sort((a, b) => importRank(a) - importRank(b) || rankCompare(a, b));
  const byTheme = THEMES.map((t) => ({ theme: t, list: pool.filter(t.test), taken: 0, catalogOnly: 0 }));
  const picked: { e: CatalogEntry; theme: string }[] = [];
  const ids = new Set<string>();
  const names = new Set<string>();
  const perCat = new Map<string, number>();

  const ok = (e: CatalogEntry, strict: { catOnly: boolean; cat: boolean }, t?: (typeof byTheme)[number]) => {
    if (ids.has(e.id) || names.has(normName(e.name))) return false;
    if (strict.catOnly && t && !e.source.redistributable && t.catalogOnly >= MAX_CATALOG_ONLY_PER_THEME) return false;
    if (strict.cat && (perCat.get(e.classification.primary_category) ?? 0) >= MAX_PER_CATEGORY) return false;
    return true;
  };
  const take = (e: CatalogEntry, theme: string, t?: (typeof byTheme)[number]) => {
    picked.push({ e, theme });
    ids.add(e.id);
    names.add(normName(e.name));
    perCat.set(e.classification.primary_category, (perCat.get(e.classification.primary_category) ?? 0) + 1);
    if (t) { t.taken++; if (!e.source.redistributable) t.catalogOnly++; }
  };

  let progress = true;
  while (picked.length < size && progress) {
    progress = false;
    for (const t of byTheme) {
      if (picked.length >= size || t.taken >= PER_THEME) continue;
      // likely-importable candidates exhaust every relaxation before a structurally-degraded one is considered
      let choice: CatalogEntry | undefined;
      for (const tier of [0, 1]) {
        const l = t.list.filter((e) => importRank(e) === tier);
        choice = l.find((e) => ok(e, { catOnly: true, cat: true }, t)) ?? l.find((e) => ok(e, { catOnly: false, cat: true }, t)) ?? l.find((e) => ok(e, { catOnly: false, cat: false }, t));
        if (choice) break;
      }
      if (choice) { take(choice, t.theme.id, t); progress = true; }
    }
  }
  for (const e of pool) { // fill
    if (picked.length >= size) break;
    if (ok(e, { catOnly: false, cat: true })) take(e, 'fill');
  }

  const tally = (xs: string[]) => Object.fromEntries(Object.entries(xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {})).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
  const list: PackEntry[] = picked.map(({ e, theme }, i) => ({
    position: i + 1, theme, id: e.id, name: e.name, discovery_score: e.discovery.score, primary_category: e.classification.primary_category,
    complexity: e.classification.complexity, importability: e.importability_status, source_id: e.source.source_id, redistributable: e.source.redistributable, near_duplicate_count: e.near_duplicate?.count ?? 0,
  }));
  return {
    pack: 'calibration-2',
    version: REVIEW_PACK_VERSION,
    purpose: 'Diverse high-signal sample for HUMAN calibration review. Nothing here is curated, featured or rated.',
    rules: {
      eligibility: `queue-eligible, non-synthetic, importability ${PACK_IMPORTABILITY.join(' or ')}, resolved connections ≥ max(2, nodes/2), no cautions: ${EXCLUDED_CAUTIONS.join(', ')}`,
      themes: THEMES.map((t) => ({ id: t.id, slots: PER_THEME, rule: t.rule })),
      constraints: [`≤ ${MAX_CATALOG_ONLY_PER_THEME} catalog-only per theme while downloadable candidates remain`, `≤ ${MAX_PER_CATEGORY} per primary category while alternatives remain`, 'no repeated normalised names', 'unfilled slots come from the overall ranking'],
      ordering: 'round-robin across themes; within a theme: likely-importable first, then discovery score desc, complexity score desc, id asc',
    },
    eligible_pool: pool.length,
    size: list.length,
    composition: {
      by_theme: tally(list.map((x) => x.theme)),
      by_primary_category: tally(list.map((x) => x.primary_category)),
      by_source: tally(list.map((x) => x.source_id)),
      by_complexity: tally(list.map((x) => x.complexity)),
      by_importability: tally(list.map((x) => x.importability)),
      downloadable: list.filter((x) => x.redistributable).length,
      catalog_only: list.filter((x) => !x.redistributable).length,
      discovery_score: list.length ? { min: Math.min(...list.map((x) => x.discovery_score)), max: Math.max(...list.map((x) => x.discovery_score)) } : null,
    },
    candidates: list,
  };
}
