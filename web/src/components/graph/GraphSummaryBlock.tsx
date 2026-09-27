import type { GraphSummary } from '../../../../src/graph/summary';

/** Deterministic structural summary (counts, controlled highlights, a path only when meaningful). */
export function GraphSummaryBlock({ summary: s }: { summary: GraphSummary }) {
  return (
    <div className="graph-summary">
      <dl className="graph-summary__counts">
        <div><dt>nodes</dt><dd>{s.nodes}</dd></div>
        <div><dt>integrations</dt><dd>{s.integrations.length}</dd></div>
        <div><dt>triggers</dt><dd>{s.triggers.length}</dd></div>
        <div><dt>branches</dt><dd>{s.branches}</dd></div>
        <div><dt>connections</dt><dd>{s.connections}</dd></div>
      </dl>
      {s.highlights.length > 0 && <p className="graph-summary__highlights">{s.highlights.join(' + ')}</p>}
      {s.path && (
        <p className="graph-summary__path">
          <span className="eyebrow">{s.path.kind === 'linear' ? 'Flow' : 'Longest path'}</span>{' '}
          {s.path.steps.map((st, i) => <span key={i}>{i > 0 && <span aria-hidden="true" className="arrow"> → </span>}{i > 0 && <span className="visually-hidden">, then </span>}{st}</span>)}
        </p>
      )}
    </div>
  );
}
