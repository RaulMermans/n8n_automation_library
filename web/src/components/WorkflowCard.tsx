import Link from 'next/link';
import type { QueueFile, SearchRecord } from '@/lib/types';
import { CARD_ARCH, SIGNAL_LABEL, displayName, recordNo } from '@/lib/labels';
import { ArchChip, AvailabilityBadge, CategoryTag, ComplexityMeter, StructureBadge, SyntheticBadge, hueStyle } from './Chips';
import { categoryIsNeutral } from '@/lib/labels';
import { Signature } from './Signature';

export const workflowHref = (id: string) => `/workflow/?id=${id}`;

const RecordNo = ({ id }: { id: string }) => <span className="record-no"><span className="visually-hidden">Record </span>{recordNo(id)}<Signature id={id} /></span>;

const cardClass = (category: string) => `card${categoryIsNeutral(category) ? ' card--neutral' : ''}`;

/**
 * Answers, at a glance: what does it do (name + description) · how complex · what does it connect ·
 * why is it interesting (architecture + top discovery signal).
 */
export function WorkflowCard({ r, categoryLabel }: { r: SearchRecord; categoryLabel?: string }) {
  const arch = CARD_ARCH.filter((a) => r.architecture.includes(a)).slice(0, 3);
  const integrations = r.integrations.filter((i) => i !== 'HTTP/API');
  const shown = integrations.slice(0, 4);
  const why = r.discovery_signals.find((s) => !['documented', 'described', 'multi-integration'].includes(s));
  return (
    <article className={cardClass(r.primary_category)} style={hueStyle(r.primary_category)} aria-labelledby={`t-${r.id}`}>
      <div className="card__top">
        <CategoryTag id={r.primary_category} label={categoryLabel} />
        <RecordNo id={r.id} />
      </div>
      <h3 className="card__title" id={`t-${r.id}`}><Link href={workflowHref(r.id)}>{displayName(r)}</Link></h3>
      {r.description
        ? <p className="card__desc">{r.description}</p>
        : <p className="card__desc card__desc--missing">The author left no description.</p>}
      <div className="card__meta">
        <ComplexityMeter level={r.complexity} />
        {shown.length > 0 && (
          <span className="card__integrations" title={integrations.join(', ')}>
            <span className="visually-hidden">Integrations: </span>
            {shown.map((i) => <span key={i}>{i}</span>)}
            {integrations.length > shown.length && <span>+{integrations.length - shown.length}</span>}
          </span>
        )}
      </div>
      <div className="card__foot">
        {arch.map((a) => <ArchChip key={a} id={a} />)}
        {why && !arch.length && <span className="chip chip--signal">{SIGNAL_LABEL[why] ?? why}</span>}
        <AvailabilityBadge redistributable={r.redistributable} />
        <StructureBadge importability={r.importability} />
        {r.synthetic && <SyntheticBadge />}
        {r.near_duplicate_count > 1 && <span className="badge badge--variants" title="Copies of this workflow, folded into this record">+{r.near_duplicate_count - 1} {r.near_duplicate_count > 2 ? 'copies' : 'copy'}</span>}
        {r.featured && <span className="badge badge--curated" title="Explicitly selected by a human curator">★ Featured</span>}
        {!r.featured && r.curation_status && r.curation_status !== 'archived' && <span className="badge badge--recommended" title="Human curation status">{r.curation_status}</span>}
      </div>
    </article>
  );
}

type Candidate = QueueFile['candidates'][number];

/** Compact card for queue previews (queue files carry no description/integrations). */
export function CandidateCard({ c, categoryLabel }: { c: Candidate; categoryLabel?: string }) {
  const top = c.signals.filter((s) => !['documented', 'described'].includes(s)).slice(0, 3);
  return (
    <article className={cardClass(c.primary_category)} style={hueStyle(c.primary_category)} aria-labelledby={`q-${c.id}`}>
      <div className="card__top">
        <CategoryTag id={c.primary_category} label={categoryLabel} />
        <RecordNo id={c.id} />
      </div>
      <h3 className="card__title" id={`q-${c.id}`}><Link href={workflowHref(c.id)}>{c.name}</Link></h3>
      <div className="card__meta"><ComplexityMeter level={c.complexity} /></div>
      <div className="card__foot">
        {top.map((s) => <span key={s} className="chip chip--signal">{SIGNAL_LABEL[s] ?? s}</span>)}
        <AvailabilityBadge redistributable={c.redistributable} />
        <StructureBadge importability={c.importability} />
        {c.synthetic && <SyntheticBadge />}
      </div>
    </article>
  );
}

export { ArchChip };

/** Human-curated card: visually distinct from machine-ranked cards (no discovery score shown as the headline). */
export function CuratedCard({ w, categoryLabel }: { w: import('@/lib/types').CuratedWorkflow; categoryLabel?: string }) {
  const featured = w.curation.featured || w.curation.status === 'featured';
  return (
    <article className={`${cardClass(w.primary_category)}${featured ? ' card--featured' : ''}`} style={hueStyle(w.primary_category)} aria-labelledby={`c-${w.id}`}>
      <div className="card__top">
        <span className="curator-label">{featured ? 'Featured by a curator' : `${w.curation.status ?? 'Rated'} by a curator`}</span>
        <CategoryTag id={w.primary_category} label={categoryLabel} />
      </div>
      <h3 className="card__title" id={`c-${w.id}`}><Link href={workflowHref(w.id)}>{w.name}</Link></h3>
      {w.curation.why_saved ? <p className="curator-why">{w.curation.why_saved}</p> : w.description && <p className="card__desc">{w.description}</p>}
      <div className="card__meta">
        <ComplexityMeter level={w.complexity} />
        {w.integrations.length > 0 && <span className="card__integrations">{w.integrations.filter((i) => i !== 'HTTP/API').slice(0, 4).map((i) => <span key={i}>{i}</span>)}</span>}
      </div>
      <div className="card__foot">
        {w.curation.quality_score !== null && <span className="chip chip--accent" title="Score given by the human curator (0–10)">curator {w.curation.quality_score}/10</span>}
        <AvailabilityBadge redistributable={w.redistributable} />
        {/* human curation is never hidden by machine data: both truths are shown */}
        <StructureBadge importability={w.importability} />
        {w.synthetic && <SyntheticBadge />}
      </div>
    </article>
  );
}
