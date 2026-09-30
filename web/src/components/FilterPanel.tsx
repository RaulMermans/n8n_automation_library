'use client';
import { useId, useMemo, useState } from 'react';
import type { FacetCounts, Filters, SyntheticMode } from '@/lib/search';
import { ARCH_LABEL, COMPLEXITY_LABEL, IMPORTABILITY_LABEL, SOURCE_LABEL, STRUCTURE_FILTER_VALUES, humanize } from '@/lib/labels';

type ListKey = 'category' | 'complexity' | 'architecture' | 'integration' | 'source' | 'structure';

interface Props {
  filters: Filters;
  counts: FacetCounts;
  categoryLabels: Record<string, string>;
  vocab: { categories: string[]; complexity: string[]; architecture: string[]; sources: string[] };
  onToggle: (key: ListKey, value: string) => void;
  onChange: (patch: Partial<Filters>) => void;
}

function FacetGroup({ title, values, selected, counts, label, onToggle, hint, collapseAfter }: {
  title: string; values: string[]; selected: string[]; counts: Map<string, number>; label: (v: string) => string;
  onToggle: (v: string) => void; hint?: string; collapseAfter?: number;
}) {
  const [open, setOpen] = useState(false);
  const shown = !collapseAfter || open ? values : values.filter((v, i) => i < collapseAfter || selected.includes(v));
  return (
    <fieldset className="facet">
      <legend className="eyebrow">{title}</legend>
      {hint && <p className="caption" style={{ marginTop: -4, marginBottom: 6 }}>{hint}</p>}
      <div className="facet__list">
        {shown.map((v) => {
          const n = counts.get(v) ?? 0;
          const checked = selected.includes(v);
          return (
            <label key={v} className={`facet__row${!n && !checked ? ' facet__row--zero' : ''}`}>
              <input type="checkbox" checked={checked} onChange={() => onToggle(v)} />
              <span>{label(v)}</span>
              <span className="n" aria-label={`${n} workflows`}>{n.toLocaleString('en')}</span>
            </label>
          );
        })}
      </div>
      {collapseAfter && values.length > collapseAfter && (
        <button type="button" className="btn btn--ghost btn--small facet__more" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? 'Show fewer' : `Show all ${values.length}`}
        </button>
      )}
    </fieldset>
  );
}

function IntegrationFacet({ selected, counts, onToggle }: { selected: string[]; counts: Map<string, number>; onToggle: (v: string) => void }) {
  const [query, setQuery] = useState('');
  const id = useId();
  const all = useMemo(() => [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])), [counts]);
  const q = query.trim().toLowerCase();
  const matches = q ? all.filter(([name]) => name.toLowerCase().includes(q)) : all;
  const top = matches.slice(0, q ? 30 : 12).filter(([name]) => !selected.includes(name));
  return (
    <fieldset className="facet">
      <legend className="eyebrow">Integrations</legend>
      <p className="caption" style={{ marginTop: -4, marginBottom: 6 }}>Workflows using all selected</p>
      <label htmlFor={id} className="visually-hidden">Find an integration</label>
      <input id={id} className="input input--small" type="search" placeholder={`Find among ${all.length} integrations…`} value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="facet__list" style={{ marginTop: 6 }}>
        {selected.map((name) => (
          <label key={name} className="facet__row">
            <input type="checkbox" checked onChange={() => onToggle(name)} />
            <span>{name}</span>
            <span className="n">{(counts.get(name) ?? 0).toLocaleString('en')}</span>
          </label>
        ))}
        {top.map(([name, n]) => (
          <label key={name} className="facet__row">
            <input type="checkbox" checked={false} onChange={() => onToggle(name)} />
            <span>{name}</span>
            <span className="n">{n.toLocaleString('en')}</span>
          </label>
        ))}
        {q && !matches.length && <p className="caption">No integration matches “{query}”.</p>}
      </div>
    </fieldset>
  );
}

export function FilterPanel({ filters, counts, categoryLabels, vocab, onToggle, onChange }: Props) {
  const synthName = useId();
  const byCount = (m: Map<string, number>, values: string[]) => [...values].sort((a, b) => (m.get(b) ?? 0) - (m.get(a) ?? 0) || a.localeCompare(b));
  return (
    <>
      <fieldset className="facet">
        <legend className="eyebrow">Availability</legend>
        <label className="toggle"><input type="checkbox" checked={filters.downloadable} onChange={(e) => onChange({ downloadable: e.target.checked })} /> Downloadable JSON only</label>
        <label className="toggle"><input type="checkbox" checked={filters.curated} onChange={(e) => onChange({ curated: e.target.checked })} /> Human-curated only</label>
        <label className="toggle"><input type="checkbox" checked={filters.variants} onChange={(e) => onChange({ variants: e.target.checked })} /> Show all near-duplicate variants</label>
        <label className="toggle"><input type="checkbox" checked={filters.hideIssues} onChange={(e) => onChange({ hideIssues: e.target.checked })} /> Hide workflows with structural issues</label>
      </fieldset>
      <FacetGroup title="Structure" hint="Static analysis of the JSON, not an execution test" values={STRUCTURE_FILTER_VALUES} selected={filters.structure} counts={counts.structure}
        label={(v) => IMPORTABILITY_LABEL[v]?.label ?? humanize(v)} onToggle={(v) => onToggle('structure', v)} />
      <fieldset className="facet">
        <legend className="eyebrow">Synthetic workflows</legend>
        <div className="segmented">
          {(['hide', 'show', 'only'] as SyntheticMode[]).map((m) => (
            <label key={m}><input type="radio" name={synthName} value={m} checked={filters.synthetic === m} onChange={() => onChange({ synthetic: m })} />{m === 'hide' ? 'Hide' : m === 'show' ? 'Include' : 'Only'}</label>
          ))}
        </div>
      </fieldset>
      <FacetGroup title="Category" values={byCount(counts.category, vocab.categories)} selected={filters.category} counts={counts.category}
        label={(v) => categoryLabels[v] ?? humanize(v)} onToggle={(v) => onToggle('category', v)} collapseAfter={10} />
      <FacetGroup title="Complexity" values={vocab.complexity} selected={filters.complexity} counts={counts.complexity}
        label={(v) => COMPLEXITY_LABEL[v] ?? humanize(v)} onToggle={(v) => onToggle('complexity', v)} />
      <FacetGroup title="Architecture" hint="Workflows with all selected" values={byCount(counts.architecture, vocab.architecture)} selected={filters.architecture}
        counts={counts.architecture} label={(v) => ARCH_LABEL[v] ?? humanize(v)} onToggle={(v) => onToggle('architecture', v)} collapseAfter={10} />
      <IntegrationFacet selected={filters.integration} counts={counts.integration} onToggle={(v) => onToggle('integration', v)} />
      <FacetGroup title="Source" values={vocab.sources} selected={filters.source} counts={counts.source}
        label={(v) => SOURCE_LABEL[v] ?? v} onToggle={(v) => onToggle('source', v)} />
    </>
  );
}
