/**
 * Compact search/filter index: one small record per canonical workflow, only fields used to
 * browse, filter, sort and match text. Full records live in catalog/workflows/<xx>.json.
 */
import type { CatalogEntry } from '../core/catalog.js';
import { CATEGORIES } from '../classifier/taxonomy.js';

export const SEARCH_INDEX_VERSION = '1.1.0';
export const INDEX_DESCRIPTION_CHARS = 160;

export interface SearchRecord {
  id: string;
  name: string;
  description: string | null;
  primary_category: string;
  secondary_categories: string[];
  complexity: string;
  complexity_score: number;
  discovery_score: number;
  integrations: string[];
  architecture: string[];
  triggers: string[];
  tags: string[]; // topic tags only — integration/architecture/trigger tags are already in their own fields
  discovery_signals: string[];
  discovery_cautions: string[];
  source_id: string;
  license_status: string;
  synthetic: boolean;
  redistributable: boolean;
  near_duplicate_group_id: string | null;
  near_duplicate_count: number; // group size; 0 when not in a group
  near_duplicate_representative: boolean; // true for singletons too → filter on this to collapse variants
  curation_status: string | null;
  featured: boolean;
  search_text: string;
  /** 1.1.0: structural health status and importability (static analysis; docs/WORKFLOW_HEALTH.md) */
  health: string;
  importability: string;
}

const LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label]));
const STOP = new Set('a an and are as at be by for from how in into is it of on or the this to using via when with your you n8n'.split(' '));

/** Lowercase ASCII-folded tokens, deduplicated in first-seen order, stopwords removed. */
export function normalizeText(...parts: (string | null | undefined)[]): string {
  const seen = new Set<string>();
  for (const p of parts) {
    if (!p) continue;
    const folded = p.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
    for (const t of folded.split(/[^a-z0-9]+/)) if (t.length > 1 && !STOP.has(t)) seen.add(t);
  }
  return [...seen].join(' ');
}

/** Tags that aren't already expressed by integrations/architecture/trigger fields. */
export function topicTags(e: CatalogEntry): string[] {
  const derived = new Set<string>([...e.classification.architecture]);
  for (const i of e.integrations) derived.add(i.toLowerCase().replace(/&/g, ' and ').replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''));
  derived.add('http-api');
  return e.classification.tags.filter((t) => !derived.has(t) && !/(^|-)trigger$|^(scheduled|webhook|form|chat-interface|app-event|sub-workflow-entry|mcp-server)$/.test(t));
}

export function toSearchRecord(e: CatalogEntry): SearchRecord {
  const d = e.description && e.description.length > INDEX_DESCRIPTION_CHARS ? e.description.slice(0, INDEX_DESCRIPTION_CHARS - 1).trimEnd() + '…' : e.description;
  const cats = [e.classification.primary_category, ...e.classification.secondary_categories];
  return {
    id: e.id,
    name: e.name,
    description: d,
    primary_category: e.classification.primary_category,
    secondary_categories: e.classification.secondary_categories,
    complexity: e.classification.complexity,
    complexity_score: e.classification.complexity_score,
    discovery_score: e.discovery.score,
    integrations: e.integrations,
    architecture: e.classification.architecture,
    triggers: e.triggers,
    tags: topicTags(e),
    discovery_signals: e.discovery.signals,
    discovery_cautions: e.discovery.cautions,
    source_id: e.source.source_id,
    license_status: e.source.license_status,
    synthetic: e.source.synthetic,
    redistributable: e.source.redistributable,
    near_duplicate_group_id: e.near_duplicate?.group_id ?? null,
    near_duplicate_count: e.near_duplicate?.count ?? 0,
    near_duplicate_representative: e.near_duplicate?.is_representative ?? true,
    curation_status: e.curation.status,
    featured: e.curation.featured,
    // ASCII-folded name tokens + category labels + upstream folder label. Integrations, architecture, tags and
    // description are separate fields; clients search them directly (see docs/FRONTEND_DATA_CONTRACT.md).
    search_text: normalizeText(e.name, ...cats.map((c) => LABEL[c]), e.source.upstream_category?.replace(/_/g, ' ')),
    health: e.workflow_health.status,
    importability: e.importability_status,
  };
}
