'use client';
import type { Outline, OutlineItem } from '../../../../src/graph/summary';

/** Accessible textual structure of the workflow — the graph supplements this, never replaces it. */
export function StructureOutline({ outline, onSelect }: { outline: Outline; onSelect?: (nodeId: string) => void }) {
  const Items = ({ items }: { items: OutlineItem[] }) => (
    <ol className="outline__list">
      {items.map((it) => it.kind === 'join' ? (
        <li key={`j${it.step}`} className="outline__join">continues at step {it.step} ({it.name})</li>
      ) : (
        <li key={it.value.nodeId} value={it.value.step}>
          {onSelect ? <button type="button" className="outline__node" onClick={() => onSelect(it.value.nodeId)}>{it.value.name}</button> : <span className="outline__node">{it.value.name}</span>}
          <span className="outline__role"> {it.value.role}</span>
          {it.value.uses.length > 0 && <span className="outline__uses"> · uses {it.value.uses.map((u) => u.role).join(', ')}</span>}
          {it.value.branches.length > 0 && (
            <ul className="outline__branches">
              {it.value.branches.map((b) => (
                <li key={b.label}><span className="outline__branch">{b.label}</span><Items items={b.items} /></li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
  return (
    <div className="outline">
      {outline.flows.length === 0 && <p className="caption">No connected steps: this file&rsquo;s nodes are not wired together.</p>}
      {outline.flows.map((f, i) => (
        <div key={i}>
          {outline.flows.length > 1 && <p className="eyebrow" style={{ margin: '10px 0 4px' }}>Entry point {i + 1}</p>}
          <Items items={f} />
        </div>
      ))}
      {outline.unconnected.length > 0 && (
        <>
          <p className="eyebrow" style={{ margin: '12px 0 4px' }}>Not connected ({outline.unconnected.length})</p>
          <ul className="outline__list outline__list--plain">
            {outline.unconnected.slice(0, 60).map((u, i) => <li key={`${u.name}-${i}`}><span className="outline__node">{u.name}</span><span className="outline__role"> {u.role}</span></li>)}
            {outline.unconnected.length > 60 && <li className="caption">… {outline.unconnected.length - 60} more</li>}
          </ul>
        </>
      )}
      {outline.truncated && <p className="caption">Outline truncated for very large workflows.</p>}
    </div>
  );
}
