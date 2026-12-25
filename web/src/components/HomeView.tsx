'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, type CSSProperties } from 'react';
import { loadCurated, loadManifest, loadQueue, loadStats } from '@/lib/data';
import { useAsync } from '@/lib/use-async';
import { useSearchShortcut } from '@/lib/use-search-shortcut';
import { libraryHref } from '@/lib/url-state';
import type { Filters } from '@/lib/search';
import { CandidateCard, CuratedCard } from './WorkflowCard';
import { ErrorState, LoadingGrid } from './States';
import { hueStyle } from './Chips';
import { LightPillars } from './LightPillars';
import { SOURCE_LABEL } from '@/lib/labels';

const ROWS: { queue: string; title: string; blurb: string; browse: Partial<Filters> }[] = [
  { queue: 'top-overall', title: 'Worth opening first', blurb: 'Well-documented workflows with the most going on inside.', browse: {} },
  { queue: 'ai-agents', title: 'AI agents', blurb: 'Agents that use tools, keep memory and work in steps.', browse: { architecture: ['ai-agent'] } },
  { queue: 'content-media', title: 'Content and media', blurb: 'Generate, edit and publish posts, images and video.', browse: { category: ['content-media'] } },
  { queue: 'sales-lead-generation', title: 'Sales and leads', blurb: 'Find leads, enrich them and follow up.', browse: { category: ['sales-lead-generation'] } },
];

/** Most-used apps among the distinct workflows; names match the index's integration vocabulary. */
const APPS = ['Gmail', 'Google Sheets', 'OpenAI', 'Slack', 'Telegram', 'Google Drive', 'Notion', 'Airtable', 'WhatsApp', 'WordPress'];

export function HomeView() {
  const router = useRouter();
  const [q, setQ] = useState('');
  useSearchShortcut('home-search');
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
  const distinct = meta.data?.stats.browse.distinct_workflows;
  const curatedList = curatedData.data?.workflows ?? [];
  const sectors = useMemo(() => (meta.data
    ? meta.data.manifest.vocabularies.categories
      .map((c) => ({ ...c, n: meta.data!.stats.browse.by_primary_category[c.id] ?? 0 }))
      .sort((a, b) => Number(a.id === 'other') - Number(b.id === 'other') || b.n - a.n)
    : []), [meta.data]);
  const sources = meta.data ? Object.entries(meta.data.stats.by_source).sort(([, a], [, b]) => b.canonical_representative - a.canonical_representative) : [];
  const largest = Math.max(1, ...sectors.map((s) => s.n));

  return (
    <>
      <section className="hero">
        <div className="container hero__inner">
          <h1>{distinct ? distinct.toLocaleString('en') : 'Thousands of'} automations, <em>on file.</em></h1>
          <p className="lead">
            The registry of open-source n8n workflows. Copies are folded together, and every record is traced to its source.
          </p>
          <form className="hero__search" role="search" onSubmit={(e) => { e.preventDefault(); router.push(libraryHref({ q, sort: q.trim() ? 'relevance' : 'discovery' })); }}>
            <label htmlFor="home-search">What do you want to automate?</label>
            <div className="hero__field">
              <input id="home-search" className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="invoice ocr, youtube summary, slack agent" autoComplete="off" aria-keyshortcuts="/" />
              <button type="submit" className="btn btn--primary">Search</button>
            </div>
          </form>
          <nav className="hero__apps" aria-label="Browse by app">
            <span aria-hidden="true">Or start with an app</span>
            <ul>{APPS.map((a) => <li key={a}><Link className="app-link" href={libraryHref({ integration: [a] })}>{a}</Link></li>)}</ul>
          </nav>
        </div>
        <LightPillars sectors={sectors} />
      </section>

      <div className="container">
        {meta.error && <div className="section"><ErrorState title="Archive data could not be loaded" error={meta.error} onRetry={meta.retry} /></div>}

        <section className="section" aria-labelledby="sectors-h">
          <div className="section__head"><div><h2 id="sectors-h">Sectors</h2><p>Every workflow is filed under its main purpose. The bar shows how full each sector is.</p></div>
            <Link className="btn btn--small" href="/library/">Open the whole archive</Link></div>
          {meta.loading && <div className="rack rack--loading" role="status"><span className="visually-hidden">Loading sectors…</span></div>}
          {meta.data && (
            <ul className="rack">
              {sectors.map((c) => (
                <li key={c.id}>
                  <Link className="drawer" href={libraryHref({ category: [c.id] })} style={{ ...hueStyle(c.id), '--full': Math.max(0.015, c.n / largest) } as CSSProperties}>
                    <span className="drawer__label">{c.label}</span>
                    <span className="drawer__count">{c.n.toLocaleString('en')}<span className="visually-hidden"> workflows</span></span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {sources.length > 0 && (
          <section className="section" aria-labelledby="sources-h">
            <div className="section__head"><div><h2 id="sources-h">Registered sources</h2><p>The repositories this archive reads from, each locked to one exact commit.</p></div></div>
            <div className="ledger" role="region" aria-label="Source table, scrolls sideways" tabIndex={0}>
              <table>
                <thead><tr><th scope="col">Repository</th><th scope="col">Commit</th><th scope="col">Licence</th><th scope="col" className="num">Files read</th><th scope="col" className="num">Unique records</th><th scope="col" className="num">Downloadable</th></tr></thead>
                <tbody>
                  {sources.map(([id, s]) => (
                    <tr key={id}>
                      <th scope="row">{s.repository ? <a href={`https://github.com/${s.repository}`} rel="noreferrer">{s.repository}</a> : SOURCE_LABEL[id] ?? id}</th>
                      <td><code>{s.commit ? s.commit.slice(0, 10) : 'local'}</code></td>
                      <td>{s.license ?? 'Not stated'}</td>
                      <td className="num">{s.files_discovered.toLocaleString('en')}</td>
                      <td className="num">{s.canonical_representative.toLocaleString('en')}</td>
                      <td className="num">{s.in_library ? s.in_library.toLocaleString('en') : 'Link only'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {curatedList.length > 0 && (
          <section className="section" aria-labelledby="featured-h">
            <div className="section__head"><div><h2 id="featured-h">Picked by a person</h2><p>Reviewed and chosen by a human curator.</p></div>
              <Link className="btn btn--small" href={libraryHref({ curated: true })}>See all picks</Link></div>
            <div className="grid">{curatedList.slice(0, 8).map((w) => <CuratedCard key={w.id} w={w} categoryLabel={labels[w.primary_category]} />)}</div>
          </section>
        )}

        {queues.loading && <div className="section"><LoadingGrid count={4} /></div>}
        {queues.data && ROWS.map((row, i) => {
          const qf = queues.data![i];
          if (!qf || !qf.candidates.length) return null;
          return (
            <section key={row.queue} className="section" aria-labelledby={`row-${row.queue}`}>
              <div className="section__head">
                <div>
                  <h2 id={`row-${row.queue}`}>{row.title}</h2>
                  <p>{row.blurb}{i === 0 && <> Ranked by software, not by people. <Link href="/about/#discovery">How ranking works</Link></>}</p>
                </div>
                <Link className="btn btn--small" href={libraryHref({ ...row.browse, sort: 'discovery' })} aria-label={`See all: ${row.title}`}>See all</Link>
              </div>
              <div className="grid">
                {qf.candidates.slice(0, 4).map((c) => <CandidateCard key={c.id} c={c} categoryLabel={labels[c.primary_category]} />)}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
