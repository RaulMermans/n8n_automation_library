'use client';
import { CLASS_LABEL, type WorkflowGraph } from '../../../../src/graph/parse';
import { sanitizeNode, REDACTED } from '../../../../src/graph/sanitize';

/** Read-only details for one node. Parameters go through sanitizeNode(); credentials show type keys only. */
export function NodeInspector({ graph, raw, nodeId, onSelect, onClose }: {
  graph: WorkflowGraph; raw: Record<string, unknown>[]; nodeId: string; onSelect: (id: string) => void; onClose: () => void;
}) {
  const idx = graph.nodes.findIndex((n) => n.id === nodeId);
  const node = graph.nodes[idx];
  if (!node) return null;
  const safe = sanitizeNode((raw[idx] ?? {}) as { parameters?: unknown; credentials?: unknown; notes?: unknown });
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const incoming = graph.edges.filter((e) => e.target === nodeId);
  const outgoing = graph.edges.filter((e) => e.source === nodeId);
  const conn = (label: string, list: typeof incoming, pick: 'source' | 'target') => (
    <>
      <dt>{label}</dt>
      <dd>
        {list.length ? (
          <ul className="list-plain">
            {list.map((e) => (
              <li key={e.id}>
                <button type="button" className="linklike" onClick={() => onSelect(e[pick])}>{byId.get(e[pick])?.name}</button>
                <span className="caption"> {e.kind === 'ai' ? e.connectionType.replace(/^ai_/, 'AI ') : e.sourceOutput ? `output ${e.sourceOutput + 1}` : ''}</span>
              </li>
            ))}
          </ul>
        ) : '—'}
      </dd>
    </>
  );
  return (
    <section className="panel inspector" aria-labelledby="inspector-h" aria-live="polite">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 8 }}>
        <div>
          <h2 id="inspector-h">Selected node</h2>
          <p className={`gnode-tag gnode-tag--${node.cls}`}>{CLASS_LABEL[node.cls]}{node.aiRole ? ` · ${node.aiRole}` : ''}</p>
          <h3 className="inspector__name">{node.name}</h3>
        </div>
        <button type="button" className="btn btn--small" onClick={onClose} aria-label="Close node details">Close</button>
      </div>
      <dl className="facts" style={{ marginTop: 10 }}>
        <dt>Role</dt><dd>{node.role}{node.disabled ? ' (disabled)' : ''}</dd>
        <dt>Node type</dt><dd className="mono" style={{ fontSize: 12 }}>{node.type}</dd>
        {node.integration && (<><dt>Integration</dt><dd>{node.integration}</dd></>)}
        {conn('Incoming', incoming, 'source')}
        {conn('Outgoing', outgoing, 'target')}
        {safe.credentialTypes.length > 0 && (<><dt>Credentials</dt><dd>Requires {safe.credentialTypes.join(', ')} <span className="caption">(values never shown)</span></dd></>)}
      </dl>
      <p className="eyebrow" style={{ margin: '14px 0 6px' }}>Parameters (sanitised)</p>
      {safe.params.length ? (
        <dl className="facts facts--params">
          {safe.params.map((p) => (
            <div key={p.key} style={{ display: 'contents' }}>
              <dt className="mono">{p.key}</dt>
              <dd className={p.value === REDACTED ? 'redacted' : undefined}>{p.value}</dd>
            </div>
          ))}
        </dl>
      ) : <p className="caption">No parameters set.</p>}
      {(safe.redacted > 0 || safe.omitted > 0) && (
        <p className="caption" style={{ marginTop: 8 }}>
          {safe.redacted > 0 && `${safe.redacted} secret-like value${safe.redacted > 1 ? 's' : ''} redacted. `}
          {safe.omitted > 0 && `${safe.omitted} more value${safe.omitted > 1 ? 's' : ''} not shown. `}
          Expressions are shown as text and never evaluated.
        </p>
      )}
    </section>
  );
}
