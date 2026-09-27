'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { loadCurated, loadManifest, loadQueue, loadStats } from '@/lib/data';
import { useAsync } from '@/lib/use-async';
import { libraryHref } from '@/lib/url-state';
import type { Filters } from '@/lib/search';
import { CandidateCard, CuratedCard } from './WorkflowCard';
import { ErrorState, LoadingGrid } from './States';
import { hueStyle } from './Chips';
import { categoryIsNeutral } from '@/lib/labels';

const ROWS: { queue: string; title: string; blurb: string; browse: Partial<Filters> }[] = [
  { queue: 'top-overall', title: 'High-signal workflows', blurb: 'Across the whole library', browse: {} },
  { queue: 'ai-agents', title: 'AI agents', blurb: 'Agents with tools, memory and orchestration', browse: { architecture: ['ai-agent'] } },
  { queue: 'rag', title: 'RAG & knowledge', blurb: 'Retrieval over vector stores and documents', browse: { architecture: ['rag'] } },
  { queue: 'mcp', title: 'MCP', blurb: 'Model Context Protocol servers and clients', browse: { architecture: ['mcp'] } },
  { queue: 'content-media', title: 'Content & media', blurb: 'Generation and publishing pipelines', browse: { category: ['content-media'] } },
  { queue: 'sales-lead-generation', title: 'Sales & growth', blurb: 'Leads, enrichment, CRM and outreach', browse: { category: ['sales-lead-generation'] } },
  { queue: 'research', title: 'Research', blurb: 'Search, scraping and synthesis', browse: { category: ['research'] } },
];

export function HomeView() {
  const router = useRouter();
  const [q, setQ] = useState('');
  const meta = useAsync(async () => {
    const [manifest, stats] = await Promise.all([loadManifest(), loadStats()]);
    return { manifest, stats };
  }, 'home');
  const curatedData = useAsync(() => loadCurated().catch(() => null), 'curated');
  const queues = useAsync(async () => {
    const settled = await Promise.allSettled(ROWS.map((r) => loadQueue(r.queue)));
    return settled.map((s) => (s.status === 'fulfilled' ? s.value : null));
  }, 'queues');

  const labels = meta.data ? Object.fromEntries(meta.data.manifest.vocabularies.categories.map((c) => [c.id, c.label])) : {};
  const counts = meta.data?.manifest.counts;
  const curatedList = curatedData.data?.workflows ?? [];
  const featured = curatedList.filter((w) => w.curation.featured || w.curation.status === 'featured');
  const recommended = curatedList.filter((w) => !(w.curation.featured || w.curation.status === 'featured'));

  return (
    <>
      <section className="hero">
        <div className="container">
          <div className="hero__inner">
            <p className="eyebrow">Open-source n8n workflows · deduplicated · classified</p>
            <h1>Find an n8n workflow that <em>already does it.</em></h1>
            <p className="lead">
              A catalogue of {counts ? counts.workflows.toLocaleString('en') : '25,000'} workflows collected from open-source repositories,
              classified by what they do, how they are built and what they connect, with a clear record of where each one comes from.
            </p>
            <form className="hero__search" role="search" onSubmit={(e) => { e.preventDefault(); router.push(libraryHref({ q, sort: q.trim() ? 'relevance' : 'discovery' })); }}>
              <label htmlFor="home-search" className="visually-hidden">Search workflows</label>
              <input id="home-search" className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. youtube summarizer, slack ai agent, invoice ocr" />
              <button type="submit" className="btn btn--primary">Search</button>
            </form>
            {counts && (
              <div className="stat-strip">
                <div><b>{counts.workflows.toLocaleString('en')}</b><span>unique workflows</span></div>
                <div><b>{counts.redistributable.toLocaleString('en')}</b><span>with downloadable JSON</span></div>
                <div><b>{counts.catalog_only.toLocaleString('en')}</b><span>linked to their source</span></div>
                <div><b>{meta.data!.manifest.sources.length}</b><span>source repositories</span></div>
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="container">
        {meta.error && <div className="section"><ErrorState title="Library data could not be loaded" error={meta.error} onRetry={meta.retry} /></div>}

        {featured.length > 0 && (
          <section className="section--featured" aria-labelledby="featured-h">
            <div className="section__head"><div><h2 id="featured-h">Featured</h2><p>Explicitly selected by a human curator after reviewing the workflow.</p></div></div>
            <div className="grid">{featured.slice(0, 8).map((w) => <CuratedCard key={w.id} w={w} categoryLabel={labels[w.primary_category]} />)}</div>
          </section>
        )}
        {recommended.length > 0 && (
          <section className="section--featured" aria-labelledby="recommended-h">
            <div className="section__head"><div><h2 id="recommended-h">Curator recommendations</h2><p>Human judgement: recommended, reference and experimental picks.</p></div>
              <Link className="btn btn--small" href={libraryHref({ curated: true })}>All curated →</Link></div>
            <div className="grid">{recommended.slice(0, 8).map((w) => <CuratedCard key={w.id} w={w} categoryLabel={labels[w.primary_category]} />)}</div>
          </section>
        )}
        {curatedData.data && meta.data && (
          <div className="section">
            <div className="notice">
              <span>{curatedList.length === 0 ? <><strong>No human-featured workflows yet.</strong> </> : <><strong>Below: machine-ranked, not curated.</strong> </>}
                The sections below are ranked by a machine discovery signal: a starting point for inspection, not a verdict on quality.</span>
            </div>
          </div>
        )}

        {queues.loading && <div className="section"><LoadingGrid count={4} /></div>}
        {queues.data && ROWS.map((row, i) => {
          const qf = queues.data![i];
          if (!qf || !qf.candidates.length) return null;
          return (
            <section key={row.queue} className="section" aria-labelledby={`row-${row.queue}`}>
              <div className="section__head">
                <div>
                  <p className="machine-label">High signal · machine-ranked</p>
                  <h2 id={`row-${row.queue}`}>{row.title}</h2>
                  <p>{row.blurb}</p>
                </div>
                <Link className="btn btn--small" href={libraryHref({ ...row.browse, sort: 'discovery' })}>Browse all →</Link>
              </div>
              <div className="grid">
                {qf.candidates.slice(0, row.queue === 'top-overall' ? 8 : 4).map((c) => <CandidateCard key={c.id} c={c} categoryLabel={labels[c.primary_category]} />)}
              </div>
            </section>
          );
        })}

        {meta.data && (
          <section className="section" aria-labelledby="cats">
            <div className="section__head"><div><h2 id="cats">Browse by category</h2><p>Primary category assigned by the deterministic classifier.</p></div></div>
            <div className="cat-grid">
              {meta.data.manifest.vocabularies.categories
                .map((c) => ({ ...c, n: meta.data!.stats.by_primary_category[c.id] ?? 0 }))
                .sort((a, b) => (a.id === 'other' ? 1 : b.id === 'other' ? -1 : b.n - a.n))
                .map((c) => (
                  <Link key={c.id} className="cat-tile" href={libraryHref({ category: [c.id] })}>
                    <span className={`cat${categoryIsNeutral(c.id) ? ' cat--neutral' : ''}`} style={hueStyle(c.id)}>{c.label}</span>
                    <span className="count">{c.n.toLocaleString('en')}</span>
                  </Link>
                ))}
            </div>
          </section>
        )}
      </div>
    </>
  );
}
