'use client';
import Link from 'next/link';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { loadIndex, loadManifest } from '@/lib/data';
import { useAsync } from '@/lib/use-async';
import { useSearchShortcut } from '@/lib/use-search-shortcut';
import { DEFAULT_FILTERS, activeFilterCount, facetCounts, prepare, runQuery, type Filters, type SortKey } from '@/lib/search';
import { parseFilters, serializeFilters, type Vocab } from '@/lib/url-state';
import { ARCH_LABEL, COMPLEXITY_LABEL, SOURCE_LABEL, IMPORTABILITY_LABEL, STRUCTURE_FILTER_VALUES } from '@/lib/labels';
import { FilterPanel } from './FilterPanel';
import { WorkflowCard } from './WorkflowCard';
import { EmptyState, ErrorState, LoadingGrid } from './States';

const PAGE = 48;
type ListKey = 'category' | 'complexity' | 'architecture' | 'integration' | 'source' | 'structure';

export function LibraryView() {
  const data = useAsync(async () => {
    const [manifest, index] = await Promise.all([loadManifest(), loadIndex()]);
    const t0 = performance.now();
    const prepared = prepare(index.records);
    const prepareMs = Math.round(performance.now() - t0);
    if (typeof window !== 'undefined') (window as any).__libraryPerf = { ...index.timings, prepareMs, records: index.records.length };
    return { manifest, prepared, records: index.records };
  }, 'library');

  if (data.error) return <div className="container" style={{ paddingTop: 32 }}><ErrorState title="The workflow index could not be loaded" error={data.error} onRetry={data.retry} /></div>;
  if (!data.data) return <div className="container" style={{ paddingTop: 32 }}><LoadingGrid count={9} label="Loading the archive" /></div>;
  return <Library {...data.data} />;
}

function Library({ manifest, prepared, records }: { manifest: Awaited<ReturnType<typeof loadManifest>>; prepared: ReturnType<typeof prepare>; records: { integrations: string[]; source_id: string }[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const vocab: Vocab = useMemo(() => ({
    categories: manifest.vocabularies.categories.map((c) => c.id),
    complexity: manifest.vocabularies.complexity,
    architecture: manifest.vocabularies.architecture,
    integrations: [...new Set(records.flatMap((r) => r.integrations))],
    sources: manifest.sources.map((s) => s.source_id),
    structure: STRUCTURE_FILTER_VALUES,
  }), [manifest, records]);
  const categoryLabels = useMemo(() => Object.fromEntries(manifest.vocabularies.categories.map((c) => [c.id, c.label])), [manifest]);

  const { filters, invalid } = useMemo(() => parseFilters(new URLSearchParams(params.toString()), vocab), [params, vocab]);
  // keep the input in sync when the URL query changes (back/forward, pills) — adjusted during render, not in an effect
  const [draftQ, setDraftQ] = useState(filters.q);
  const [syncedQ, setSyncedQ] = useState(filters.q);
  if (syncedQ !== filters.q) { setSyncedQ(filters.q); setDraftQ(filters.q); }

  const update = useCallback((patch: Partial<Filters>) => {
    const next = { ...filters, ...patch };
    if ('q' in patch && patch.q && !('sort' in patch) && filters.sort === DEFAULT_FILTERS.sort) next.sort = 'relevance';
    if ('q' in patch && !patch.q && next.sort === 'relevance') next.sort = DEFAULT_FILTERS.sort;
    const qs = serializeFilters(next);
    router.replace(`${pathname}${qs ? `?${qs}` : ''}`, { scroll: false });
  }, [filters, pathname, router]);

  // debounce typing into the URL
  useEffect(() => {
    if (draftQ === filters.q) return;
    const t = setTimeout(() => update({ q: draftQ }), 180);
    return () => clearTimeout(t);
  }, [draftQ, filters.q, update]);

  const toggle = useCallback((key: ListKey, value: string) => {
    const cur = filters[key];
    update({ [key]: cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value] } as Partial<Filters>);
  }, [filters, update]);

  const deferred = useDeferredValue(filters);
  const result = useMemo(() => runQuery(prepared, deferred), [prepared, deferred]);
  const counts = useMemo(() => facetCounts(prepared, deferred), [prepared, deferred]);

  // pagination resets whenever the effective filters change
  const filterKey = serializeFilters(deferred);
  const [page, setPage] = useState({ key: filterKey, limit: PAGE });
  const limit = page.key === filterKey ? page.limit : PAGE;
  const setLimit = (fn: (l: number) => number) => setPage({ key: filterKey, limit: fn(limit) });

  const [layout, setLayout] = useState<'cards' | 'list'>('cards');
  const gridRef = useRef<HTMLDivElement>(null);
  // after "Show more", continue keyboard/screen-reader navigation at the first new record
  const focusFrom = useRef<number | null>(null);
  useEffect(() => {
    if (focusFrom.current === null) return;
    gridRef.current?.children[focusFrom.current]?.querySelector('a')?.focus();
    focusFrom.current = null;
  }, [limit]);
  useSearchShortcut('library-search');

  const dialogRef = useRef<HTMLDialogElement>(null);
  const nActive = activeFilterCount(filters);
  const hidden: string[] = [];
  if (filters.synthetic === 'hide') hidden.push('generated files hidden');
  if (!filters.variants) hidden.push('copies folded together');

  const panel = (
    <FilterPanel filters={filters} counts={counts} categoryLabels={categoryLabels}
      vocab={{ categories: vocab.categories, complexity: vocab.complexity, architecture: vocab.architecture, sources: vocab.sources }}
      onToggle={toggle} onChange={update} />
  );

  const pills: { label: string; clear: () => void }[] = [
    ...filters.category.map((v) => ({ label: categoryLabels[v] ?? v, clear: () => toggle('category', v) })),
    ...filters.complexity.map((v) => ({ label: COMPLEXITY_LABEL[v] ?? v, clear: () => toggle('complexity', v) })),
    ...filters.architecture.map((v) => ({ label: ARCH_LABEL[v] ?? v, clear: () => toggle('architecture', v) })),
    ...filters.integration.map((v) => ({ label: v, clear: () => toggle('integration', v) })),
    ...filters.source.map((v) => ({ label: SOURCE_LABEL[v] ?? v, clear: () => toggle('source', v) })),
    ...filters.structure.map((v) => ({ label: IMPORTABILITY_LABEL[v]?.label ?? v, clear: () => toggle('structure', v) })),
    ...(filters.hideIssues ? [{ label: 'Broken hidden', clear: () => update({ hideIssues: false }) }] : []),
    ...(filters.downloadable ? [{ label: 'Can be downloaded', clear: () => update({ downloadable: false }) }] : []),
    ...(filters.curated ? [{ label: 'Picked by a person', clear: () => update({ curated: false }) }] : []),
    ...(filters.synthetic === 'only' ? [{ label: 'Generated only', clear: () => update({ synthetic: 'hide' }) }] : []),
  ];

  return (
    <div className="container library">
      <aside className="filters" aria-label="Filters">{panel}</aside>

      <dialog ref={dialogRef} className="filters-dialog" aria-label="Filters" onClick={(e) => { if (e.target === dialogRef.current) dialogRef.current?.close(); }}>
        <div className="filters-dialog__head">
          <h2 style={{ fontSize: 17 }}>Filters</h2>
          <button type="button" className="btn btn--small" onClick={() => dialogRef.current?.close()}>Close</button>
        </div>
        <div className="filters-dialog__body">{panel}</div>
        <div className="filters-dialog__foot">
          <button type="button" className="btn" onClick={() => update({ ...DEFAULT_FILTERS, q: filters.q, sort: filters.sort })}>Reset</button>
          <button type="button" className="btn btn--primary" style={{ flex: 1, justifyContent: 'center' }} onClick={() => dialogRef.current?.close()}>
            Show {result.total.toLocaleString('en')} workflows
          </button>
        </div>
      </dialog>

      <section aria-labelledby="library-title">
        <h1 id="library-title">{filters.category.length === 1 ? categoryLabels[filters.category[0]] : 'The archive'}</h1>
        <form className="searchbar" role="search" onSubmit={(e) => { e.preventDefault(); update({ q: draftQ }); }}>
          <label htmlFor="library-search" className="visually-hidden">Search the archive</label>
          <input id="library-search" className="input" type="search" value={draftQ} onChange={(e) => setDraftQ(e.target.value)}
            placeholder="Search by name, app or purpose" autoComplete="off" aria-keyshortcuts="/" />
          <button type="button" className="btn filters-button" onClick={() => dialogRef.current?.showModal()} aria-haspopup="dialog">
            Filters{nActive ? ` (${nActive})` : ''}
          </button>
        </form>

        {invalid.length > 0 && (
          <div className="notice" role="status" style={{ marginTop: 12 }}>
            <span>Some filters in this link were not recognised and were ignored: <code>{invalid.join(', ')}</code></span>
          </div>
        )}

        <div className="toolbar">
          <p className="result-count" aria-live="polite">
            <b>{result.total.toLocaleString('en')}</b> {result.total === 1 ? 'workflow' : 'workflows'}
            {hidden.length > 0 && <span style={{ color: 'var(--ink-3)' }}> · {hidden.join(', ')}</span>}
          </p>
          <div className="toolbar__controls">
          <fieldset className="segmented">
            <legend className="visually-hidden">Layout</legend>
            {(['cards', 'list'] as const).map((l) => <label key={l}><input type="radio" name="layout" checked={layout === l} onChange={() => setLayout(l)} />{l === 'cards' ? 'Cards' : 'List'}</label>)}
          </fieldset>
          <label className="sort">
            Sort by
            <select className="select" value={result.sort} onChange={(e) => update({ sort: e.target.value as SortKey })}>
              {filters.q.trim() && <option value="relevance">Best match</option>}
              <option value="discovery">Most interesting</option>
              <option value="complexity">Most complex</option>
              <option value="name">Name (A–Z)</option>
            </select>
          </label>
          </div>
        </div>

        {pills.length > 0 && (
          <div className="active-filters" aria-label="Active filters">
            {pills.map((p) => (
              <button key={p.label} type="button" className="filter-pill" onClick={p.clear} aria-label={`Remove filter ${p.label}`}>
                {p.label} <span aria-hidden="true">×</span>
              </button>
            ))}
            <button type="button" className="btn btn--ghost btn--small" onClick={() => update({ ...DEFAULT_FILTERS })}>Clear all</button>
          </div>
        )}

        {result.total === 0 ? (
          <EmptyState title="No workflows match"
            action={<button type="button" className="btn" onClick={() => update({ ...DEFAULT_FILTERS })}>Clear search and filters</button>}>
            {filters.synthetic === 'hide' || !filters.variants
              ? 'Try fewer filters or a broader search. Generated files are hidden and copies are folded together.'
              : 'Try fewer filters or a broader search.'}
          </EmptyState>
        ) : (
          <>
            <h2 className="visually-hidden">Results</h2>
            <div ref={gridRef} className={layout === 'list' ? 'grid grid--list' : 'grid'}>
              {result.results.slice(0, limit).map((r) => <WorkflowCard key={r.id} r={r} categoryLabel={categoryLabels[r.primary_category]} />)}
            </div>
            {result.total > limit && (
              <div className="load-more">
                <button type="button" className="btn" onClick={() => { focusFrom.current = limit; setLimit((l) => l + PAGE); }}>
                  Show more ({(result.total - limit).toLocaleString('en')} remaining)
                </button>
              </div>
            )}
          </>
        )}
        <p className="caption" style={{ marginTop: 18 }}>
          “Most interesting” is a ranking made by software, not a quality rating. <Link href="/about/#discovery">How it works</Link>
        </p>
      </section>
    </div>
  );
}
