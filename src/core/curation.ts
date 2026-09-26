import { emptyCuration, type CatalogEntry, type CurationStatus } from './catalog.js';

type Curation = CatalogEntry['curation'];

export interface CurationEdit {
  status?: CurationStatus | null;
  quality_score?: number | null;
  featured?: boolean;
  why_saved?: string | null;
  notes?: string | null;
  clear?: boolean;
}

/**
 * Pure: returns a new curation map with one workflow's human decision applied. Only fields that differ from
 * the defaults are stored, and keys are sorted so the file diff stays minimal and deterministic.
 */
export function applyCurationEdit(map: Record<string, Partial<Curation>>, id: string, edit: CurationEdit): Record<string, Partial<Curation>> {
  const base: Curation = edit.clear ? emptyCuration() : { ...emptyCuration(), ...(map[id] ?? {}) };
  const { clear: _clear, ...fields } = edit;
  const next: Curation = { ...base, ...fields };
  const defaults = emptyCuration();
  const stored = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== (defaults as any)[k])) as Partial<Curation>;
  const out = { ...map };
  if (Object.keys(stored).length) out[id] = stored;
  else delete out[id];
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
}
