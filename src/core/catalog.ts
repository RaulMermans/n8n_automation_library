import type { Classification } from '../classifier/index.js';
import type { Metrics, TriggerType } from '../classifier/features.js';
import type { LicenseStatus } from './registry.js';
import type { Discovery } from '../discovery/score.js';
import type { NearDuplicateInfo } from '../discovery/near-duplicates.js';
import type { WorkflowHealth, Importability } from '../graph/health';

/** Bump on any breaking change to the catalog entry shape (see schemas/workflow-metadata.schema.json). */
export const SCHEMA_VERSION = '2.0.0';

export type CurationStatus = 'featured' | 'recommended' | 'reference' | 'experimental' | 'archived';

/** Another source file with byte-for-byte identical (canonicalized) content. URL = <repository>/blob/<commit>/<path>. */
export interface SourceRef {
  source_id: string;
  path: string;
}

/** CANONICAL WORKFLOW + CLASSIFICATION + DISCOVERY + CURATION — one entry in catalog/workflows/<xx>.json. */
export interface CatalogEntry {
  id: string;
  name: string;
  name_origin: 'workflow' | 'sidecar' | 'filename';
  description: string | null;
  source: {
    source_id: string;
    repository: string | null;
    path: string;
    filename: string;
    url: string | null;
    n8n_template_url: string | null;
    commit: string | null;
    license: string | null;
    license_status: LicenseStatus;
    upstream_license: string | null;
    redistributable: boolean;
    synthetic: boolean;
    subset: string | null;
    upstream_category: string | null;
    ingested_at: string;
  };
  library_path: string | null;
  classification: Classification;
  /** machine-generated inspection priority — NOT a quality judgement (see docs/DISCOVERY.md) */
  discovery: Discovery;
  integrations: string[];
  triggers: TriggerType[];
  /** 2.0.0: connections / branches are graph-derived (resolved); see docs/WORKFLOW_HEALTH.md */
  metrics: Metrics;
  /** structural validity only — not quality, not usefulness (docs/WORKFLOW_HEALTH.md) */
  workflow_health: WorkflowHealth;
  /** static structural expectation for importing into n8n; never an execution guarantee */
  importability_status: Importability;
  provenance: {
    content_hash: string;
    logic_hash: string;
    duplicate_count: number;
    duplicate_sources: SourceRef[];
  };
  /** null unless the workflow shares its logic_hash with other canonical workflows */
  near_duplicate: NearDuplicateInfo | null;
  curation: {
    status: CurationStatus | null;
    quality_score: number | null;
    featured: boolean;
    why_saved: string | null;
    notes: string | null;
  };
}

export const emptyCuration = (): CatalogEntry['curation'] => ({ status: null, quality_score: null, featured: false, why_saved: null, notes: null });
