/**
 * Client-side keyword search, filtering, faceting and sorting over the compact index.
 * Deterministic, no embeddings. Tokenization mirrors normalizeText() in src/discovery/search-index.ts
 * (verified by a parity test).
 */
import type { SearchRecord } from './types';
import { displayName } from './labels';

export type SyntheticMode = 'hide' | 'show' | 'only';
export type SortKey = 'relevance' | 'discovery' | 'complexity' | 'name';

export interface Filters {
  q: string;
  category: string[];
  complexity: string[];
  architecture: string[];
  integration: string[];
  source: string[];
  /** importability values (OR); empty = all */
  structure: string[];
  /** show only workflows without structural issues (likely-importable, or not assessed) */
  hideIssues: boolean;
  synthetic: SyntheticMode;
  downloadable: boolean;
  curated: boolean;
  variants: boolean; // true = show every near-duplicate variant; false = one per group (see collapse)
  sort: SortKey;
}

export const DEFAULT_FILTERS: Filters = {
  q: '', category: [], complexity: [], architecture: [], integration: [], source: [], structure: [], hideIssues: false,
  synthetic: 'hide', downloadable: false, curated: false, variants: false, sort: 'discovery',
};

const STOP = new Set('a an and are as at be by for from how in into is it of on or the this to using via when with your you n8n'.split(' '));

export function tokenize(text: string): string[] {
  const seen = new Set<string>();
  const folded = text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
  for (const t of folded.split(/[^a-z0-9]+/)) if (t.length > 1 && !STOP.has(t)) seen.add(t);
  return [...seen];
}

const fold = (s: string) => ' ' + tokenize(s).join(' ');

export interface Prepared {
  r: SearchRecord;
  name: string;
  text: string;
  integrations: string;
  meta: string;
  description: string;
  lowerName: string;
  /** the group's representative, when this record is one of its copies */
  rep: SearchRecord | null;
}

/** One-time preprocessing of the index (≈ tens of ms for 25k records). */
export function prepare(records: SearchRecord[]): Prepared[] {
  const reps = new Map(records.filter((r) => r.near_duplicate_group_id && r.near_duplicate_representative).map((r) => [r.near_duplicate_group_id, r]));
  return records.map((r) => ({
    r,
    name: fold(r.name),
    text: ' ' + r.search_text,
    integrations: fold(r.integrations.join(' ')),
    meta: fold([...r.tags, ...r.architecture, ...r.discovery_signals, ...r.triggers].join(' ')),
    description: fold(r.description ?? ''),
    lowerName: displayName(r).toLowerCase(),
    rep: r.near_duplicate_group_id && !r.near_duplicate_representative ? reps.get(r.near_duplicate_group_id) ?? null : null,
  }));
}

const WEIGHTS: [keyof Prepared, number][] = [['name', 5], ['integrations', 3], ['text', 3], ['meta', 2], ['description', 1]];

/** Every query token must prefix-match a word in some field. Returns 0 when not matched. */
export function relevance(p: Prepared, tokens: string[]): number {
  let score = 0;
  for (const t of tokens) {
    let best = 0;
    for (const [field, w] of WEIGHTS) if (w > best && (p[field] as string).includes(' ' + t)) best = w;
    if (!best) return 0;
    score += best;
  }
  return score;
}

type FacetKey = 'category' | 'complexity' | 'architecture' | 'integration' | 'source' | 'structure';

/** Filters about the individual file. */
function available(r: SearchRecord, f: Filters, skip?: FacetKey): boolean {
  if (f.synthetic === 'hide' && r.synthetic) return false;
  if (f.synthetic === 'only' && !r.synthetic) return false;
  if (f.downloadable && !r.redistributable) return false;
  if (f.curated && !(r.curation_status || r.featured)) return false;
  if (f.hideIssues && r.importability !== 'likely-importable' && r.importability !== 'unknown') return false;
  if (skip !== 'source' && f.source.length && !f.source.includes(r.source_id)) return false;
  if (skip !== 'structure' && f.structure.length && !f.structure.includes(r.importability)) return false;
  return true;
}

/**
 * The record whose category, apps, … describe this result. In the collapsed view a group is filed once, under its
 * representative, as long as that representative is itself available under the current filters.
 */
const describedBy = (p: Prepared, f: Filters): SearchRecord => (!f.variants && p.rep && available(p.rep, f) ? p.rep : p.r);

function passes(p: Prepared, f: Filters, skip?: FacetKey): boolean {
  if (!available(p.r, f, skip)) return false;
  const r = describedBy(p, f);
  // single-valued facets: OR within the facet
  if (skip !== 'category' && f.category.length && !f.category.includes(r.primary_category)) return false;
  if (skip !== 'complexity' && f.complexity.length && !f.complexity.includes(r.complexity)) return false;
  // multi-valued facets: a workflow must have ALL selected values
  if (skip !== 'architecture' && f.architecture.some((a) => !r.architecture.includes(a))) return false;
  if (skip !== 'integration' && f.integration.some((i) => !r.integrations.includes(i))) return false;
  return true;
}

export interface QueryResult {
  results: SearchRecord[];
  total: number;
  sort: SortKey;
}

/**
 * One result per duplicate group: the representative when it matches the filters, otherwise the best-placed copy that
 * does. A group never disappears just because its representative is, say, not downloadable.
 */
function collapse(sorted: SearchRecord[]): SearchRecord[] {
  const represented = new Set(sorted.filter((r) => r.near_duplicate_representative).map((r) => r.near_duplicate_group_id));
  const seen = new Set<string>();
  return sorted.filter((r) => {
    const g = r.near_duplicate_group_id;
    if (!g || r.near_duplicate_representative) return true;
    if (represented.has(g) || seen.has(g)) return false;
    seen.add(g);
    return true;
  });
}

export function effectiveSort(f: Filters): SortKey {
  return f.sort === 'relevance' && !f.q.trim() ? 'discovery' : f.sort;
}

export function runQuery(prepared: Prepared[], f: Filters): QueryResult {
  const tokens = tokenize(f.q);
  const hits: { p: Prepared; rel: number }[] = [];
  for (const p of prepared) {
    if (!passes(p, f)) continue;
    const rel = tokens.length ? relevance(p, tokens) : 0;
    if (tokens.length && !rel) continue;
    hits.push({ p, rel });
  }
  const sort = effectiveSort(f);
  const byId = (a: Prepared, b: Prepared) => (a.r.id < b.r.id ? -1 : 1);
  hits.sort((a, b) => {
    const x = a.p.r, y = b.p.r;
    switch (sort) {
      case 'relevance': return b.rel - a.rel || y.discovery_score - x.discovery_score || byId(a.p, b.p);
      case 'complexity': return y.complexity_score - x.complexity_score || y.discovery_score - x.discovery_score || byId(a.p, b.p);
      case 'name': return a.p.lowerName.localeCompare(b.p.lowerName) || byId(a.p, b.p);
      default: return y.discovery_score - x.discovery_score || y.complexity_score - x.complexity_score || byId(a.p, b.p);
    }
  });
  const results = f.variants ? hits.map((h) => h.p.r) : collapse(hits.map((h) => h.p.r));
  return { results, total: results.length, sort };
}

export type FacetCounts = Record<FacetKey, Map<string, number>>;

/**
 * Counts per facet value. OR facets (category, complexity, source) ignore their own selection, so siblings show
 * what you would get by switching. AND facets (architecture, integration) honour it, so each count is the size of
 * the result if that value were added.
 */
export function facetCounts(prepared: Prepared[], f: Filters): FacetCounts {
  const tokens = tokenize(f.q);
  const out: FacetCounts = { category: new Map(), complexity: new Map(), architecture: new Map(), integration: new Map(), source: new Map(), structure: new Map() };
  // collapsed view: a duplicate group counts once per value
  const counted = new Map<Map<string, number>, Set<string>>(Object.values(out).map((m) => [m, new Set<string>()]));
  let group: string | null = null;
  const bump = (m: Map<string, number>, k: string) => {
    if (group) {
      const key = `${group}|${k}`, seen = counted.get(m)!;
      if (seen.has(key)) return;
      seen.add(key);
    }
    m.set(k, (m.get(k) ?? 0) + 1);
  };
  for (const p of prepared) {
    if (tokens.length && !relevance(p, tokens)) continue;
    const r = p.r;
    group = f.variants ? null : r.near_duplicate_group_id;
    const d = describedBy(p, f);
    if (passes(p, f, 'category')) bump(out.category, d.primary_category);
    if (passes(p, f, 'complexity')) bump(out.complexity, d.complexity);
    if (passes(p, f, 'source')) bump(out.source, r.source_id);
    if (passes(p, f, 'structure')) bump(out.structure, r.importability);
    if (passes(p, f)) {
      for (const a of d.architecture) bump(out.architecture, a);
      for (const i of d.integrations) bump(out.integration, i);
    }
  }
  return out;
}

export function activeFilterCount(f: Filters): number {
  return f.category.length + f.complexity.length + f.architecture.length + f.integration.length + f.source.length + f.structure.length + (f.hideIssues ? 1 : 0)
    + (f.synthetic !== DEFAULT_FILTERS.synthetic ? 1 : 0) + (f.downloadable ? 1 : 0) + (f.curated ? 1 : 0) + (f.variants ? 1 : 0);
}
