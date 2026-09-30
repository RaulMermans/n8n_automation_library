/**
 * Human-review candidate queues. Deterministic top-N lists of CANDIDATES — nothing here marks a workflow
 * as featured/recommended or assigns a quality score. Humans decide via curation/curation.json.
 *
 * Eligibility (all queues): near-duplicate representatives or singletons only; not already curated
 * (curation.status set or featured = true); discovery score > 0; not structurally broken and not a
 * disconnected reference/showcase (Sprint 5: machine-ranked lists only surface structurally usable workflows).
 * Order: discovery score ↓, complexity score ↓, id ↑.
 */
import type { CatalogEntry } from '../core/catalog.js';

export interface QueueDef {
  id: string;
  title: string;
  limit: number;
  filter: (e: CatalogEntry) => boolean;
  rule: string; // human-readable filter description
}

const cats = (e: CatalogEntry) => [e.classification.primary_category, ...e.classification.secondary_categories];
const inCats = (e: CatalogEntry, ...c: string[]) => cats(e).some((x) => c.includes(x));
const arch = (e: CatalogEntry, a: string) => e.classification.architecture.includes(a);

export const QUEUES: QueueDef[] = [
  { id: 'top-overall', title: 'Top overall', limit: 250, filter: () => true, rule: 'all eligible workflows' },
  { id: 'ai-agents', title: 'AI agents', limit: 200, filter: (e) => inCats(e, 'ai-agents') || arch(e, 'ai-agent'), rule: 'category ai-agents (primary/secondary) or architecture ai-agent' },
  { id: 'rag', title: 'RAG & knowledge', limit: 150, filter: (e) => inCats(e, 'rag-knowledge') || arch(e, 'rag'), rule: 'category rag-knowledge or architecture rag' },
  { id: 'mcp', title: 'MCP', limit: 100, filter: (e) => arch(e, 'mcp'), rule: 'architecture mcp' },
  { id: 'content-media', title: 'Content, media & social', limit: 150, filter: (e) => inCats(e, 'content-media', 'social-media'), rule: 'category content-media or social-media' },
  { id: 'sales-lead-generation', title: 'Sales, lead generation & CRM', limit: 150, filter: (e) => inCats(e, 'sales-lead-generation', 'crm', 'marketing'), rule: 'category sales-lead-generation, crm or marketing' },
  { id: 'research', title: 'Research & scraping', limit: 150, filter: (e) => inCats(e, 'research', 'scraping-extraction'), rule: 'category research or scraping-extraction' },
  { id: 'data-analytics', title: 'Data & analytics', limit: 150, filter: (e) => inCats(e, 'data-analytics'), rule: 'category data-analytics' },
  { id: 'engineering-devops', title: 'Engineering, DevOps & monitoring', limit: 150, filter: (e) => inCats(e, 'engineering', 'devops', 'monitoring-alerts'), rule: 'category engineering, devops or monitoring-alerts' },
  { id: 'human-in-the-loop', title: 'Human in the loop', limit: 100, filter: (e) => arch(e, 'human-in-the-loop'), rule: 'architecture human-in-the-loop' },
  { id: 'advanced-expert', title: 'Advanced & expert', limit: 150, filter: (e) => e.classification.complexity === 'advanced' || e.classification.complexity === 'expert', rule: 'complexity advanced or expert' },
];

export function isCurated(e: CatalogEntry): boolean {
  return e.curation.status !== null || e.curation.featured || e.curation.quality_score !== null;
}

export function isQueueEligible(e: CatalogEntry): boolean {
  return (!e.near_duplicate || e.near_duplicate.is_representative) && !isCurated(e) && e.discovery.score > 0
    && e.importability_status !== 'structurally-broken' && e.importability_status !== 'reference-showcase';
}

export const rankCompare = (a: CatalogEntry, b: CatalogEntry) =>
  b.discovery.score - a.discovery.score ||
  b.classification.complexity_score - a.classification.complexity_score ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export interface QueueFile {
  queue: string;
  title: string;
  purpose: string;
  rule: string;
  eligibility: string;
  ordering: string;
  limit: number;
  eligible_total: number;
  suppressed_near_duplicates: number;
  candidates: {
    rank: number; id: string; name: string; discovery_score: number; primary_category: string; complexity: string;
    signals: string[]; cautions: string[]; importability: string; near_duplicate_count: number; source_id: string; synthetic: boolean; redistributable: boolean;
  }[];
}

export function buildQueue(def: QueueDef, entries: CatalogEntry[]): QueueFile {
  const matching = entries.filter(def.filter);
  const eligible = matching.filter(isQueueEligible).sort(rankCompare);
  return {
    queue: def.id,
    title: def.title,
    purpose: 'Candidates for HUMAN review only. Not featured, not recommended, not rated.',
    rule: def.rule,
    eligibility: 'near-duplicate representatives or singletons; not already curated; discovery score > 0; importability not structurally-broken or reference-showcase',
    ordering: 'discovery score desc, complexity score desc, id asc',
    limit: def.limit,
    eligible_total: eligible.length,
    suppressed_near_duplicates: matching.filter((e) => e.near_duplicate && !e.near_duplicate.is_representative).length,
    candidates: eligible.slice(0, def.limit).map((e, i) => ({
      rank: i + 1,
      id: e.id,
      name: e.name,
      discovery_score: e.discovery.score,
      primary_category: e.classification.primary_category,
      complexity: e.classification.complexity,
      signals: e.discovery.signals,
      cautions: e.discovery.cautions,
      importability: e.importability_status,
      near_duplicate_count: e.near_duplicate?.count ?? 0,
      source_id: e.source.source_id,
      synthetic: e.source.synthetic,
      redistributable: e.source.redistributable,
    })),
  };
}
