import type { CatalogEntry } from '@/lib/types';
import { IMPORTABILITY_LABEL, ISSUE_LABEL } from '@/lib/labels';

export const STATIC_DISCLAIMER = 'This assessment is based on static analysis of the workflow JSON and does not guarantee successful execution in n8n.';

const HEADLINE: Record<string, string> = {
  'likely-importable': 'Likely importable',
  'structurally-degraded': 'Minor structural issues detected',
  'structurally-broken': 'Structural issues detected',
  'reference-showcase': 'Reference workflow',
  unknown: 'Structure not assessed',
};

/** "Workflow structure" section: structural health from the catalog entry (machine, static analysis only). */
export function StructureHealth({ entry }: { entry: CatalogEntry }) {
  const h = entry.workflow_health;
  const m = h.metrics;
  const imp = entry.importability_status;
  const tone = imp === 'likely-importable' ? 'ok' : imp === 'structurally-broken' ? 'issue' : imp === 'unknown' ? 'neutral' : 'minor';
  const issues = h.issues.filter((i) => i.severity !== 'info');
  const notes = h.issues.filter((i) => i.severity === 'info');
  return (
    <section className="panel structure" aria-labelledby="structure-health-h">
      <h2 id="structure-health-h">Workflow structure</h2>
      <p className={`structure__status structure__status--${tone}`}>
        <span className="eyebrow">Status</span>
        <strong>{HEADLINE[imp] ?? imp}</strong>
      </p>
      <p className="caption">{IMPORTABILITY_LABEL[imp]?.hint}</p>
      <dl className="facts structure__facts">
        <dt>Resolved connections</dt><dd>{m.resolved_connections}</dd>
        {m.unresolved_connections > 0 && (<><dt>Unresolved connections</dt><dd>{m.unresolved_connections} <span className="caption">of {m.raw_connections} declared</span></dd></>)}
        <dt>Nodes not wired</dt><dd>{m.disconnected_nodes} <span className="caption">of {m.nodes}</span></dd>
        {m.connected_components > 1 && (<><dt>Separate flows</dt><dd>{m.connected_components}</dd></>)}
        {m.duplicate_node_names > 0 && (<><dt>Duplicate node names</dt><dd>{m.duplicate_node_names}</dd></>)}
      </dl>
      {issues.length > 0 && (
        <ul className="list-plain structure__issues">
          {issues.map((i) => (
            <li key={i.code}>
              <span className={`chip chip--${i.severity === 'critical' ? 'caution' : 'minor'}`}>{ISSUE_LABEL[i.code] ?? i.code}</span>
              {i.count > 0 && <span className="caption"> {i.count}</span>}
              {i.names && i.names.length > 0 && <span className="caption"> · {i.names.map((n) => `“${n}”`).join(', ')}</span>}
            </li>
          ))}
        </ul>
      )}
      {notes.length > 0 && (
        <p className="caption">Notes: {notes.map((i) => `${ISSUE_LABEL[i.code] ?? i.code}${i.count ? ` (${i.count})` : ''}${i.names?.length ? ` · ${i.names.map((n) => `“${n}”`).join(', ')}` : ''}`).join(' · ')}</p>
      )}
      <p className="caption structure__basis">
        {h.basis === 'library-file'
          ? 'Analysed from the JSON file stored in this library.'
          : 'Analysed from the upstream file at the pinned commit when it was catalogued. That file is not stored here, so this is catalog metadata, not a locally validated file.'}
        {' '}{STATIC_DISCLAIMER}
      </p>
    </section>
  );
}

/** Warning shown with the JSON actions of downloadable workflows that have structural problems (null otherwise). */
export function downloadWarning(entry: CatalogEntry): { level: 'minor' | 'issue' | 'reference'; text: string } | null {
  const m = entry.workflow_health.metrics;
  switch (entry.importability_status) {
    case 'structurally-degraded':
      return { level: 'minor', text: m.unresolved_connections > 0
        ? `This workflow contains ${m.unresolved_connections} unresolved connection${m.unresolved_connections === 1 ? '' : 's'} and may require repair before importing into n8n.`
        : 'Some nodes in this workflow are not wired or have ambiguous names; check it after importing into n8n.' };
    case 'structurally-broken':
      return { level: 'issue', text: m.raw_connections === 0
        ? 'This file has no connections: n8n will import its nodes unconnected. It needs to be rewired before it can run.'
        : `${m.unresolved_connections} of ${m.raw_connections} connections in this file do not resolve to nodes. n8n will likely import its steps unconnected; it needs repair before it can run.` };
    case 'reference-showcase':
      return { level: 'reference', text: 'Most nodes in this file are not wired together. It is useful as a reference, not as a runnable workflow.' };
    default:
      return null;
  }
}
