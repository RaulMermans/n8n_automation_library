'use client';
import Link from 'next/link';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { loadIndex, loadManifest } from '@/lib/data';
import { useAsync } from '@/lib/use-async';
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
  if (!data.data) return <div className="container" style={{ paddingTop: 32 }}><LoadingGrid count={9} label="Loading 25,000 workflows" /></div>;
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

  const dialogRef = useRef<HTMLDialogElement>(null);
  const nActive = activeFilterCount(filters);
  const hidden: string[] = [];
  if (filters.synthetic === 'hide') hidden.push('synthetic workflows hidden');
  if (!filters.variants) hidden.push('near-duplicate variants collapsed');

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
    ...(filters.hideIssues ? [{ label: 'No structural issues', clear: () => update({ hideIssues: false }) }] : []),
    ...(filters.downloadable ? [{ label: 'Downloadable only', clear: () => update({ downloadable: false }) }] : []),
    ...(filters.curated ? [{ label: 'Curated only', clear: () => update({ curated: false }) }] : []),
    ...(filters.synthetic === 'only' ? [{ label: 'Synthetic only', clear: () => update({ synthetic: 'hide' }) }] : []),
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
        <h1 id="library-title" className="visually-hidden">Workflow library</h1>
        <form className="searchbar" role="search" onSubmit={(e) => { e.preventDefault(); update({ q: draftQ }); }}>
          <label htmlFor="library-search" className="visually-hidden">Search workflows</label>
          <input id="library-search" className="input" type="search" value={draftQ} onChange={(e) => setDraftQ(e.target.value)}
            placeholder="Search by name, integration, pattern… e.g. “slack ai agent”" autoComplete="off" />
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
            <b>{result.total.toLocaleString('en')}</b> of {records.length.toLocaleString('en')} workflows
            {hidden.length > 0 && <span style={{ color: 'var(--ink-3)' }}> · {hidden.join(', ')}</span>}
          </p>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5 }}>
            Sort
            <select className="select" value={result.sort} onChange={(e) => update({ sort: e.target.value as SortKey })}>
              {filters.q.trim() && <option value="relevance">Best match</option>}
              <option value="discovery">Discovery signal</option>
              <option value="complexity">Complexity</option>
              <option value="name">Name (A–Z)</option>
            </select>
          </label>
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
              ? 'Try fewer filters or a broader search. Synthetic workflows and near-duplicate variants are currently hidden.'
              : 'Try fewer filters or a broader search.'}
          </EmptyState>
        ) : (
          <>
            <div className="grid">
              {result.results.slice(0, limit).map((r) => <WorkflowCard key={r.id} r={r} categoryLabel={categoryLabels[r.primary_category]} />)}
            </div>
            {result.total > limit && (
              <div className="load-more">
                <button type="button" className="btn" onClick={() => setLimit((l) => l + PAGE)}>
                  Show more ({(result.total - limit).toLocaleString('en')} remaining)
                </button>
              </div>
            )}
          </>
        )}
        <p className="caption" style={{ marginTop: 18 }}>
          The discovery signal is a machine-generated inspection priority, not a quality rating. <Link href="/about/#discovery">How it works</Link>
        </p>
      </section>
    </div>
  );
}
