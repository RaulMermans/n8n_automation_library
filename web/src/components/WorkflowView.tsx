'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useRef, type KeyboardEvent } from 'react';
import { GraphPanel, HowItWorks } from './graph/GraphPanel';
import { loadEntries, loadEntry, loadManifest, ID_RE, DataError } from '@/lib/data';
import { useAsync } from '@/lib/use-async';
import { duplicateSourceUrl } from '@/lib/json-actions';
import { ARCH_LABEL, CAUTION_LABEL, SIGNAL_LABEL, SOURCE_LABEL, TRIGGER_LABEL, displayName, humanize, recordNo } from '@/lib/labels';
import type { CatalogEntry, Manifest } from '@/lib/types';
import { ArchChip, AvailabilityBadge, CategoryTag, CautionChip, ComplexityMeter, SignalChip, StructureBadge, SyntheticBadge, hueStyle } from './Chips';
import { Signature } from './Signature';
import { JsonPanel } from './JsonPanel';
import { StructureHealth } from './StructureHealth';
import { workflowHref } from './WorkflowCard';
import { ErrorState, LoadingGrid } from './States';
import { libraryHref } from '@/lib/url-state';

export function WorkflowView() {
  const params = useSearchParams();
  const id = params.get('id') ?? '';
  const rawView = params.get('view');
  const view: View = rawView === 'graph' || rawView === 'json' ? rawView : 'overview';
  const router = useRouter();
  const pathname = usePathname();
  const setView = useCallback((v: View) => router.replace(`${pathname}?id=${id}${v === 'overview' ? '' : `&view=${v}`}`, { scroll: false }), [router, pathname, id]);
  const data = useAsync(async () => {
    const [manifest, entry] = await Promise.all([loadManifest(), loadEntry(id)]);
    return { manifest, entry };
  }, id);

  if (!id || !ID_RE.test(id)) {
    return (
      <div className="container detail">
        <ErrorState title="No workflow selected" error={new Error(id ? `“${id}” is not a valid workflow id.` : 'This page needs a workflow id, e.g. /workflow/?id=wf_…')} />
      </div>
    );
  }
  if (data.error) {
    const notFound = data.error instanceof DataError && data.error.kind === 'not-found';
    return <div className="container detail"><ErrorState title={notFound ? 'Workflow not found' : 'This workflow could not be loaded'} error={data.error} onRetry={notFound ? undefined : data.retry} /></div>;
  }
  if (!data.data) return <div className="container detail"><LoadingGrid count={2} label="Loading workflow" /></div>;
  return <Detail entry={data.data.entry} manifest={data.data.manifest} view={view} setView={setView} />;
}

type View = 'overview' | 'graph' | 'json';
const VIEWS: { id: View; label: string }[] = [{ id: 'overview', label: 'Overview' }, { id: 'graph', label: 'Graph' }, { id: 'json', label: 'JSON' }];

function DetailTabs({ view, setView, local }: { view: View; setView: (v: View) => void; local: boolean }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = (i + d + VIEWS.length) % VIEWS.length;
    setView(VIEWS[n].id);
    refs.current[n]?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label="Workflow views">
      {VIEWS.map((v, i) => (
        <button key={v.id} ref={(el) => { refs.current[i] = el; }} type="button" role="tab" id={`tab-${v.id}`} aria-selected={view === v.id} aria-controls="view-panel"
          tabIndex={view === v.id ? 0 : -1} className="tab" onClick={() => setView(v.id)} onKeyDown={(e) => onKey(e, i)}>
          {v.label}{v.id !== 'overview' && !local && <span className="tab__note"> · source only</span>}
        </button>
      ))}
    </div>
  );
}

function Detail({ entry: e, manifest, view, setView }: { entry: CatalogEntry; manifest: Manifest; view: View; setView: (v: View) => void }) {
  const labels = Object.fromEntries(manifest.vocabularies.categories.map((c) => [c.id, c.label]));
  const src = manifest.sources.find((s) => s.source_id === e.source.source_id);
  const sourceLabel = SOURCE_LABEL[e.source.source_id] ?? e.source.repository ?? e.source.source_id;
  const c = e.classification, m = e.metrics, d = e.discovery;
  const curated = e.curation.status !== null || e.curation.featured || e.curation.quality_score !== null || !!e.curation.why_saved;
  const bd = c.complexity_breakdown;
  const title = displayName({ name: e.name, integrations: e.integrations, discovery_cautions: d.cautions });

  return (
    <article className="container detail" aria-labelledby="wf-title" style={hueStyle(c.primary_category)}>
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/library/">Archive</Link><span aria-hidden="true">/</span>
        <Link href={libraryHref({ category: [c.primary_category] })}>{labels[c.primary_category] ?? humanize(c.primary_category)}</Link>
      </nav>

      <header className="detail__head">
        <div className="chips" style={{ alignItems: 'center', gap: 10 }}>
          <span className="record-no"><span className="visually-hidden">Record </span>{recordNo(e.id)}</span>
          <CategoryTag id={c.primary_category} label={labels[c.primary_category]} />
          {c.secondary_categories.map((s) => <span key={s} className="chip">{labels[s] ?? humanize(s)}</span>)}
        </div>
        <h1 id="wf-title">{title}</h1>
        {title !== e.name && <p className="caption" style={{ marginTop: 0 }}>Original file title: “{e.name}”</p>}
        {e.description ? <p className="lead">{e.description}</p> : <p className="lead" style={{ color: 'var(--ink-3)' }}>The author left no description.</p>}
        <div className="chips" style={{ alignItems: 'center', gap: 8 }}>
          <ComplexityMeter level={c.complexity} score={c.complexity_score} />
          <AvailabilityBadge redistributable={e.source.redistributable} />
          <StructureBadge importability={e.importability_status} />
          {e.source.synthetic && <SyntheticBadge />}
          {e.curation.featured && <span className="badge badge--curated" title="Explicitly selected by a human curator">Featured · curator pick</span>}
          {!e.curation.featured && e.curation.status && e.curation.status !== 'archived' && <span className="badge badge--recommended" title="Human curation status">{humanize(e.curation.status)} · curator</span>}
        </div>
        <Signature id={e.id} className="signature--plate" />
      </header>

      <DetailTabs view={view} setView={setView} local={e.source.redistributable} />
      <div id="view-panel" role="tabpanel" aria-labelledby={`tab-${view}`}>
      {view === 'graph' ? <div style={{ paddingTop: 20 }}><GraphPanel entry={e} /></div> : (
      <div className="detail__layout">
        <div>
          {view === 'json' ? <JsonPanel entry={e} sourceLabel={sourceLabel} /> : (<>
          <HowItWorks entry={e} onOpenGraph={() => setView('graph')} />
          <StructureHealth entry={e} />
          <section className="panel" aria-labelledby="arch-h">
            <h2 id="arch-h">Architecture</h2>
            {c.architecture.length ? <div className="chips">{c.architecture.map((a) => <ArchChip key={a} id={a} />)}</div> : <p className="caption">No special architecture detected: a straightforward trigger → action workflow.</p>}
            <div className="metric-row" style={{ marginTop: 14 }}>
              <div className="metric"><b>{m.nodes}</b><span>nodes</span></div>
              <div className="metric" title={m.unresolved_connections ? `${m.unresolved_connections} more declared in the JSON do not resolve` : undefined}><b>{m.connections}</b><span>resolved connections</span></div>
              <div className="metric"><b>{m.integrations}</b><span>integrations</span></div>
              <div className="metric"><b>{m.branches}</b><span>branches</span></div>
              <div className="metric"><b>{m.ai_nodes}</b><span>AI nodes</span></div>
              <div className="metric"><b>{m.code_nodes}</b><span>code nodes</span></div>
            </div>
            <dl className="facts" style={{ marginTop: 14 }}>
              <dt>Triggers</dt><dd>{e.triggers.length ? e.triggers.map((t) => TRIGGER_LABEL[t] ?? humanize(t)).join(', ') : '—'}</dd>
              <dt>Complexity</dt><dd>{humanize(c.complexity)} · {c.complexity_score}/100</dd>
            </dl>
            <div className="breakdown" aria-label="Complexity breakdown">
              {([['Structure', bd.structural, 25], ['Integrations', bd.integration, 25], ['Logic', bd.logic, 20], ['Architecture', bd.architecture, 30]] as const).map(([label, v, max]) => (
                <div key={label} className="breakdown__row">
                  <span>{label}</span>
                  <span className="breakdown__bar" role="img" aria-label={`${label}: ${v} of ${max}`}><i style={{ width: `${(v / max) * 100}%` }} /></span>
                  <span className="v">{v}/{max}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="panel" aria-labelledby="int-h">
            <h2 id="int-h">Integrations ({e.integrations.length})</h2>
            {e.integrations.length ? (
              <div className="chips">
                {e.integrations.map((i) => <Link key={i} className="chip" href={libraryHref({ integration: [i] })} style={{ textDecoration: 'none' }}>{i}</Link>)}
              </div>
            ) : <p className="caption">Uses only built-in n8n nodes.</p>}
          </section>

          <Variants entry={e} labels={labels} />
          </>)}
        </div>

        <aside className="detail__aside" aria-label="Workflow facts">
          <section className="panel" aria-labelledby="disc-h" id="discovery">
            <h2 id="disc-h">Ranking score</h2>
            <div className="discovery-score"><b>{d.score}</b><span>/ 100</span></div>
            <p className="caption">Set by software from documented rules: <strong>not a quality rating</strong>. <Link href="/about/#discovery">How it is computed</Link></p>
            {d.signals.length > 0 && <div className="chips" style={{ marginTop: 10 }}>{d.signals.map((s) => <SignalChip key={s} id={s} />)}</div>}
            {d.cautions.length > 0 && (
              <>
                <p className="eyebrow" style={{ marginTop: 12, marginBottom: 6 }}>Cautions</p>
                <ul className="list-plain">{d.cautions.map((k) => <li key={k}><CautionChip id={k} /> <span className="caption">{CAUTION_LABEL[k]?.hint}</span></li>)}</ul>
              </>
            )}
          </section>

          <section className="panel" aria-labelledby="src-h">
            <h2 id="src-h">Source</h2>
            <dl className="facts">
              <dt>Repository</dt>
              <dd>{e.source.repository ? <a href={`https://github.com/${e.source.repository}`} target="_blank" rel="noopener noreferrer">{e.source.repository}</a> : sourceLabel}</dd>
              <dt>File</dt>
              <dd>{e.source.url ? <a href={e.source.url} target="_blank" rel="noopener noreferrer" className="mono" style={{ fontSize: 12 }}>{e.source.path}</a> : <span className="mono" style={{ fontSize: 12 }}>{e.source.path}</span>}</dd>
              {e.source.n8n_template_url && (<><dt>Template</dt><dd><a href={e.source.n8n_template_url} target="_blank" rel="noopener noreferrer">n8n.io template ↗</a></dd></>)}
              <dt>Licence</dt><dd>{e.source.license ?? 'unknown'} · {e.source.license_status}{e.source.upstream_license ? <><br /><span className="caption">Upstream: {e.source.upstream_license}</span></> : null}</dd>
              <dt>Synthetic</dt><dd>{e.source.synthetic ? 'Yes: machine-generated upstream' : 'No'}</dd>
              <dt>Commit</dt><dd className="mono" style={{ fontSize: 12 }}>{e.source.commit?.slice(0, 10) ?? '—'}</dd>
              <dt>Workflow id</dt><dd className="mono" style={{ fontSize: 12 }}>{e.id}</dd>
            </dl>
            {e.provenance.duplicate_count > 0 && (
              <details style={{ marginTop: 12 }}>
                <summary className="caption" style={{ cursor: 'pointer' }}>Identical copy found in {e.provenance.duplicate_count} other file{e.provenance.duplicate_count > 1 ? 's' : ''}</summary>
                <ul className="list-plain" style={{ marginTop: 8 }}>
                  {e.provenance.duplicate_sources.slice(0, 20).map((ds) => {
                    const t = manifest.sources.find((s) => s.source_id === ds.source_id)?.file_url_template;
                    const url = duplicateSourceUrl(t, ds.path);
                    return <li key={`${ds.source_id}:${ds.path}`} className="mono" style={{ fontSize: 12 }}>{url ? <a href={url} target="_blank" rel="noopener noreferrer">{ds.source_id}: {ds.path}</a> : `${ds.source_id}: ${ds.path}`}</li>;
                  })}
                </ul>
              </details>
            )}
            {src?.license_status === 'declared' && e.source.license === 'CC-BY-4.0' && <p className="caption">CC BY 4.0: credit the source repository when reusing.</p>}
          </section>

          {curated && (
            <section className="panel" aria-labelledby="cur-h">
              <h2 id="cur-h">Human curation</h2>
              <dl className="facts">
                {e.curation.status && (<><dt>Status</dt><dd>{humanize(e.curation.status)}</dd></>)}
                <dt>Featured</dt><dd>{e.curation.featured ? 'Yes' : 'No'}</dd>
                {e.curation.quality_score !== null && (<><dt>Curator score</dt><dd>{e.curation.quality_score}/10</dd></>)}
                {e.curation.why_saved && (<><dt>Why saved</dt><dd>{e.curation.why_saved}</dd></>)}
                {e.curation.notes && (<><dt>Notes</dt><dd>{e.curation.notes}</dd></>)}
              </dl>
              <p className="caption">Human judgement, recorded in curation/curation.json.</p>
            </section>
          )}
        </aside>
      </div>
      )}
      </div>
    </article>
  );
}

function Variants({ entry, labels }: { entry: CatalogEntry; labels: Record<string, string> }) {
  const nd = entry.near_duplicate;
  const ids = nd ? nd.variant_ids : [];
  const data = useAsync(() => loadEntries(ids), ids.join(','));
  if (!nd) return null;
  return (
    <section className="panel" aria-labelledby="var-h" style={{ marginTop: 16 }}>
      <h2 id="var-h">Copies of this workflow ({nd.count - 1})</h2>
      <p className="caption" style={{ marginTop: -4, marginBottom: 12 }}>
        These use the same nodes with the same, or nearly the same, settings. Names, connections, source or licence may differ.
        {nd.is_representative ? ' This is the copy shown when browsing.' : ' Browsing shows the main copy instead.'}
      </p>
      {data.loading && <p className="caption" role="status">Loading copies…</p>}
      {data.error && <p className="caption" role="alert">Copies could not be loaded.</p>}
      {data.data && (
        <ul className="variant-list">
          {data.data.found.map((v) => (
            <li key={v.id} className="variant">
              <Link href={workflowHref(v.id)}>{v.name}</Link>
              <div className="chips" style={{ alignItems: 'center' }}>
                {v.id === nd.representative_id && <span className="chip chip--accent">Main copy</span>}
                <span className="chip">{SOURCE_LABEL[v.source.source_id] ?? v.source.source_id}</span>
                <AvailabilityBadge redistributable={v.source.redistributable} />
                <StructureBadge importability={v.importability_status} />
                {v.source.synthetic && <SyntheticBadge />}
                <span className="caption">{labels[v.classification.primary_category] ?? v.classification.primary_category} · {v.integrations.slice(0, 4).join(', ') || 'built-in nodes'}</span>
              </div>
            </li>
          ))}
          {data.data.missing.map((m) => <li key={m} className="variant caption">Copy {m} is not available.</li>)}
        </ul>
      )}
    </section>
  );
}

export { ARCH_LABEL, SIGNAL_LABEL };
