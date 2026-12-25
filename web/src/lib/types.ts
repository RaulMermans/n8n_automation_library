/**
 * Types are imported (type-only) from the pipeline so the UI never re-declares the data model.
 * Nothing here contains classification or scoring logic.
 */
export type { CatalogEntry } from '../../../src/core/catalog';
export type { SearchRecord } from '../../../src/discovery/search-index';
export type { QueueFile } from '../../../src/discovery/queues';
import type { curatedList } from '../../../src/discovery/calibration';
/** catalog/curated.json — human-curated workflows only (never machine-ranked). */
export type CuratedFile = ReturnType<typeof curatedList>;
export type CuratedWorkflow = CuratedFile['workflows'][number];

export interface ManifestSource {
  source_id: string;
  repository: string | null;
  url: string | null;
  commit: string | null;
  license: string | null;
  license_status: string;
  redistribute: boolean;
  license_file: string | null;
  file_url_template: string | null;
}

export interface Manifest {
  schema_version: string;
  classifier_version: string;
  discovery_version: string;
  extraction_version?: string;
  search_index_version: string;
  counts: { workflows: number; redistributable: number; catalog_only: number; synthetic: number; near_duplicate_groups: number };
  files: { search_index: string; stats: string; queues: string[]; shards: { path_template: string } };
  sources: ManifestSource[];
  vocabularies: {
    categories: { id: string; label: string }[];
    complexity: string[];
    triggers: string[];
    architecture: string[];
    discovery_signals: { id: string; weight: number }[];
    discovery_cautions: { id: string; penalty: number }[];
  };
}

export interface Stats {
  totals: Record<string, number>;
  /** default browse view: non-synthetic, one per duplicate group */
  browse: { distinct_workflows: number; by_primary_category: Record<string, number>; by_importability: Record<string, number> };
  by_primary_category: Record<string, number>;
  by_integration: Record<string, number>;
  by_source: Record<string, { repository: string | null; commit: string | null; license: string | null; files_discovered: number; canonical_representative: number; in_library: number }>;
}
