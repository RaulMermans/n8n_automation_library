'use client';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CatalogEntry } from '@/lib/types';
import { CAUSE_LABEL } from '@/lib/labels';
import type { WorkflowGraph } from '../../../../src/graph/parse';
import { loadWorkflowJson } from '@/lib/data';
import { useAsync } from '@/lib/use-async';
import { buildGraph, functionalRawNodes, MAX_INTERACTIVE_NODES, CLASS_LABEL, type NodeClass } from '../../../../src/graph/index';
import { graphSummary, structureOutline, summaryLine } from '../../../../src/graph/summary';
import { StructureOutline } from './StructureOutline';
import { NodeInspector } from './NodeInspector';
import { GraphSummaryBlock } from './GraphSummaryBlock';

const GraphCanvas = dynamic(() => import('./GraphCanvas'), {
  ssr: false,
  loading: () => <div className="graph-canvas graph-canvas--loading" role="status">Loading graph viewer…</div>,
});

const LEGEND: NodeClass[] = ['trigger', 'ai', 'data', 'communication', 'content', 'api', 'logic', 'transform', 'code', 'subworkflow', 'output'];

/** Parses the workflow's own JSON (the redistributed library file) into a graph. Nothing is fetched for catalog-only. */
export function useWorkflowGraph(entry: CatalogEntry) {
  const local = entry.source.redistributable && !!entry.library_path;
  const data = useAsync(async () => {
    if (!local) return null;
    const text = await loadWorkflowJson(entry);
    const t0 = performance.now();
    const wf = JSON.parse(text);
    const graph = buildGraph(wf);
    const raw = functionalRawNodes(wf);
    const summary = graphSummary(graph);
    const outline = structureOutline(graph);
    return { graph, raw, summary, outline, parseMs: Math.round(performance.now() - t0) };
  }, `${entry.id}:${local}`);
  return { local, ...data };
}

export function CatalogOnlyGraph() {
  return (
    <div className="panel upstream" role="note">
      <h3>Visual graph unavailable</h3>
      <p>Visual graph unavailable because this workflow is referenced from its original source rather than redistributed in this library. Its classification, integrations and architecture are still shown in Overview.</p>
    </div>
  );
}

export function GraphPanel({ entry }: { entry: CatalogEntry }) {
  const g = useWorkflowGraph(entry);
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<{ mode: 'focus' | 'all'; n: number }>({ mode: 'focus', n: 0 });
  const [expanded, setExpanded] = useState(false);
  const [forceDraw, setForceDraw] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const classes = useMemo(() => (g.data ? LEGEND.filter((c) => g.data!.graph.nodes.some((n) => n.cls === c)) : []), [g.data]);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setExpanded(false); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [expanded]);

  if (!g.local) return <CatalogOnlyGraph />;
  if (g.error) return <div className="panel" role="alert"><h3>Graph could not be built</h3><p className="caption">{g.error.message}</p></div>;
  if (!g.data) return <div className="graph-canvas graph-canvas--loading" role="status">Loading workflow…</div>;
  const { graph, raw, summary, outline } = g.data;
  const tooBig = graph.nodes.length > MAX_INTERACTIVE_NODES && !forceDraw;

  return (
    <div className="graph-panel">
      <GraphSummaryBlock summary={summary} />
      <GraphDiagnostics graph={graph} entry={entry} unconnected={summary.unconnected} />

      <div className="graph-toolbar">
        <div className="legend" aria-label="Node types">
          {classes.map((c) => <span key={c} className={`gnode-tag gnode-tag--${c}`}>{CLASS_LABEL[c]}</span>)}
          {summary.unconnected > 0 && graph.nodes.length > 1 && <span className="gnode-tag gnode-tag--orphan">Not wired</span>}
        </div>
        <div className="json-actions">
          <button type="button" className="btn btn--small" onClick={() => setView((v) => ({ mode: 'all', n: v.n + 1 }))} disabled={tooBig}>Fit to view</button>
          <button type="button" className="btn btn--small" onClick={() => { setSelected(null); setView((v) => ({ mode: 'focus', n: v.n + 1 })); }} disabled={tooBig}>Reset view</button>
          <button type="button" className="btn btn--small" onClick={() => setExpanded((x) => !x)} aria-pressed={expanded} disabled={tooBig}>{expanded ? 'Exit full screen' : 'Full screen'}</button>
        </div>
      </div>

      <div className={`graph-layout${expanded ? ' graph-layout--expanded' : ''}`} ref={wrapRef} role={expanded ? 'dialog' : undefined} aria-modal={expanded || undefined} aria-label={expanded ? 'Workflow graph, full screen' : undefined}>
        {expanded && (
          <div className="graph-expanded-bar">
            <span className="caption">{summaryLine(summary)}</span>
            <button type="button" className="btn btn--small" onClick={() => setExpanded(false)}>Close full screen</button>
          </div>
        )}
        {tooBig ? (
          <div className="graph-canvas graph-canvas--loading">
            <p>This workflow has {graph.nodes.length} nodes; the interactive graph is not drawn by default above {MAX_INTERACTIVE_NODES}. The structure below lists every step.</p>
            <button type="button" className="btn" onClick={() => setForceDraw(true)}>Draw it anyway</button>
          </div>
        ) : (
          <div className="graph-canvas" aria-label={`Interactive graph with ${graph.nodes.length} nodes. A text version follows below.`} role="group">
            <GraphCanvas graph={graph} selectedId={selected} onSelect={setSelected} view={view}
              onRendered={(at) => { (window as unknown as { __graphPerf?: object }).__graphPerf = { nodes: graph.nodes.length, edges: graph.edges.length, parseMs: g.data!.parseMs, renderedAt: Math.round(at), layout: graph.layout }; }} />
          </div>
        )}
        {selected && <NodeInspector graph={graph} raw={raw} nodeId={selected} onSelect={setSelected} onClose={() => setSelected(null)} />}
      </div>
      <p className="caption">Layout: {graph.layout === 'original' ? 'original n8n positions' : 'computed (positions missing or overlapping)'} · opens on the first trigger&rsquo;s flow · drag to pan · pinch or use the +/− controls to zoom · Fit to view shows everything · select a node for details.</p>

      <section className="panel" aria-labelledby="structure-h" style={{ marginTop: 16 }}>
        <h2 id="structure-h">Workflow structure</h2>
        <StructureOutline outline={outline} onSelect={tooBig ? undefined : setSelected} />
      </section>
    </div>
  );
}

/** Overview block: structural summary for downloadable workflows; nothing fetched for catalog-only ones. */
export function HowItWorks({ entry, onOpenGraph }: { entry: CatalogEntry; onOpenGraph: () => void }) {
  const g = useWorkflowGraph(entry);
  if (!g.local) return null;
  return (
    <section className="panel" aria-labelledby="how-h">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'start' }}>
        <h2 id="how-h">How it works</h2>
        <button type="button" className="btn btn--small" onClick={onOpenGraph}>Open graph →</button>
      </div>
      {g.data ? <GraphSummaryBlock summary={g.data.summary} /> : g.error ? <p className="caption">Structure unavailable: {g.error.message}</p> : <p className="caption" role="status">Reading workflow…</p>}
      {g.data && g.data.graph.issues.unresolved > 0 && (
        <p className="caption" style={{ marginTop: 8 }}>{g.data.graph.issues.unresolved} connection{g.data.graph.issues.unresolved === 1 ? '' : 's'} in this file do not resolve to nodes and are not counted or drawn; see Workflow structure below and the Graph view.</p>
      )}
    </section>
  );
}

const DIAGNOSTIC_LIMIT = 25;

/**
 * Structural diagnostics next to the graph. Unresolved connections are never drawn (no fabricated edges); they are
 * counted and listed here. Duplicate names are surfaced as ambiguity, not resolved to either node.
 */
export function GraphDiagnostics({ graph, entry, unconnected }: { graph: WorkflowGraph; entry: CatalogEntry; unconnected: number }) {
  const { issues } = graph;
  const imp = entry.importability_status;
  const n = graph.nodes.length;
  const list = issues.unresolvedList;
  return (
    <>
      {issues.unresolved > issues.ambiguous && (
        <div className={`notice notice--${imp === 'structurally-broken' ? 'issue' : 'minor'}`} role="note">
          <div>
            <strong>{issues.unresolved - issues.ambiguous} of {issues.raw} connection{issues.raw === 1 ? '' : 's'} do not resolve</strong> to a node in this file and are not drawn.
            {' '}n8n connects nodes by name; these entries point to names that do not exist, to node ids, or are malformed.
            <details className="diagnostics">
              <summary>Show unresolved connections{list.length > DIAGNOSTIC_LIMIT ? ` (first ${DIAGNOSTIC_LIMIT} of ${list.length})` : ''}</summary>
              <ul className="list-plain mono">
                {list.slice(0, DIAGNOSTIC_LIMIT).map((u, i) => (
                  <li key={i}>{u.source} → {u.target ?? '(malformed)'} <span className="caption">· {CAUSE_LABEL[u.cause] ?? u.cause}</span></li>
                ))}
              </ul>
            </details>
          </div>
        </div>
      )}
      {issues.duplicateNames.length > 0 && (
        <div className="notice notice--minor" role="note"><div>
          <span><strong>Ambiguous node names.</strong> {issues.duplicateNames.slice(0, 5).map((x) => `“${x}”`).join(', ')} {issues.duplicateNames.length === 1 ? 'is' : 'are'} used by more than one node.
          {issues.ambiguous > 0 ? ` ${issues.ambiguous} connection${issues.ambiguous === 1 ? '' : 's'} to ${issues.duplicateNames.length === 1 ? 'this name' : 'these names'} cannot be attributed to a single node and ${issues.ambiguous === 1 ? 'is' : 'are'} not drawn.` : ' No connection is affected.'}</span>
          {issues.ambiguous > 0 && issues.unresolved === issues.ambiguous && (
            <details className="diagnostics">
              <summary>Show ambiguous connections</summary>
              <ul className="list-plain mono">{list.slice(0, DIAGNOSTIC_LIMIT).map((u, i) => <li key={i}>{u.source} → {u.target} <span className="caption">· {CAUSE_LABEL[u.cause] ?? u.cause}</span></li>)}</ul>
            </details>
          )}
        </div></div>
      )}
      {n >= 2 && issues.raw === 0 && (
        <p className="notice notice--issue" role="note"><span><strong>No connections.</strong> This file declares no connections at all, so every node is shown unwired.{imp === 'structurally-broken' ? ' Its metadata carries the signature of a batch export rewrite; see Overview → Workflow structure.' : ''}</span></p>
      )}
      {imp === 'reference-showcase' && issues.raw > 0 && (
        <p className="notice" role="note"><span><strong>Reference workflow.</strong> {unconnected} of {n} nodes are not wired together; this is a node reference sheet or partial export rather than a runnable flow.</span></p>
      )}
      {unconnected > 0 && n > 1 && imp !== 'reference-showcase' && issues.raw > 0 && unconnected < n && (
        <p className="caption">{unconnected} node{unconnected === 1 ? ' is' : 's are'} not wired to the rest of the workflow (dashed outline). The view opens on the first trigger&rsquo;s flow.</p>
      )}
    </>
  );
}
