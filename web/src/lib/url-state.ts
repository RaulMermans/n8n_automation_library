/**
 * Shareable URL state for the library, e.g.
 *   /library/?q=slack&category=ai-agents&complexity=advanced&integration=Slack&integration=OpenAI
 * Unknown/malformed values are dropped and reported (never crash, never dead-end).
 */
import { DEFAULT_FILTERS, type Filters, type SortKey, type SyntheticMode } from './search';

export interface Vocab {
  categories: string[];
  complexity: string[];
  architecture: string[];
  integrations: string[];
  sources: string[];
  structure: string[];
}

const LIST_KEYS = ['category', 'complexity', 'architecture', 'integration', 'source', 'structure'] as const;
const SORTS: SortKey[] = ['relevance', 'discovery', 'complexity', 'name'];
const SYNTH: SyntheticMode[] = ['hide', 'show', 'only'];
const BOOL = new Set(['1', 'true', 'yes']);

export function parseFilters(params: URLSearchParams, vocab: Vocab): { filters: Filters; invalid: string[] } {
  const invalid: string[] = [];
  const allowed: Record<(typeof LIST_KEYS)[number], Set<string>> = {
    category: new Set(vocab.categories), complexity: new Set(vocab.complexity), architecture: new Set(vocab.architecture),
    integration: new Set(vocab.integrations), source: new Set(vocab.sources), structure: new Set(vocab.structure),
  };
  const f: Filters = { ...DEFAULT_FILTERS, category: [], complexity: [], architecture: [], integration: [], source: [], structure: [] };
  f.q = (params.get('q') ?? '').slice(0, 200);
  for (const key of LIST_KEYS) {
    const values = params.getAll(key).flatMap((v) => (key === 'integration' ? [v] : v.split(','))).map((v) => v.trim()).filter(Boolean);
    for (const v of values) {
      if (allowed[key].has(v)) { if (!f[key].includes(v)) f[key].push(v); }
      else invalid.push(`${key}=${v}`);
    }
  }
  const sort = params.get('sort');
  if (sort) { if (SORTS.includes(sort as SortKey)) f.sort = sort as SortKey; else invalid.push(`sort=${sort}`); }
  else if (f.q) f.sort = 'relevance';
  const syn = params.get('synthetic');
  if (syn) { if (SYNTH.includes(syn as SyntheticMode)) f.synthetic = syn as SyntheticMode; else invalid.push(`synthetic=${syn}`); }
  for (const key of ['downloadable', 'curated', 'variants'] as const) {
    const v = params.get(key);
    if (v !== null) f[key] = BOOL.has(v.toLowerCase());
  }
  const hide = params.get('hide_issues');
  if (hide !== null) f.hideIssues = BOOL.has(hide.toLowerCase());
  return { filters: f, invalid };
}

/** Stable, minimal query string (defaults omitted, lists sorted). */
export function serializeFilters(f: Filters): string {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set('q', f.q.trim());
  for (const key of LIST_KEYS) {
    const values = [...f[key]].sort();
    if (!values.length) continue;
    if (key === 'integration') values.forEach((v) => p.append(key, v));
    else p.set(key, values.join(','));
  }
  const defaultSort = f.q.trim() ? 'relevance' : DEFAULT_FILTERS.sort;
  if (f.sort !== defaultSort) p.set('sort', f.sort);
  if (f.synthetic !== DEFAULT_FILTERS.synthetic) p.set('synthetic', f.synthetic);
  if (f.downloadable) p.set('downloadable', '1');
  if (f.curated) p.set('curated', '1');
  if (f.variants) p.set('variants', '1');
  if (f.hideIssues) p.set('hide_issues', '1');
  return p.toString();
}

export const libraryHref = (partial: Partial<Filters>) => {
  const qs = serializeFilters({ ...DEFAULT_FILTERS, ...partial });
  return `/library/${qs ? `?${qs}` : ''}`;
};
