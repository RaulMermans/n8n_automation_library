/** Test helpers: build CatalogEntry objects from fixtures without running the full pipeline. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { classifyWorkflow } from '../src/classifier/index.js';
import { computeDiscovery, type DiscoveryContext } from '../src/discovery/score.js';
import { contentHash, logicHash, workflowId } from '../src/core/hash.js';
import { emptyCuration, type CatalogEntry } from '../src/core/catalog.js';
import { assessHealth, importabilityOf } from '../src/graph/health.js';

export const FIX = join(import.meta.dirname, 'fixtures');
export const fixture = (f: string) => JSON.parse(readFileSync(join(FIX, f), 'utf8'));

export interface MakeOpts {
  name?: string;
  synthetic?: boolean;
  redistributable?: boolean;
  description?: string | null;
  nameOrigin?: DiscoveryContext['nameOrigin'];
}

export function makeEntry(file: string | Record<string, any>, o: MakeOpts = {}): CatalogEntry {
  const wf = typeof file === 'string' ? fixture(file) : file;
  const name = o.name ?? wf.name ?? 'Untitled';
  const description = o.description === undefined ? 'A test workflow.' : o.description;
  const synthetic = o.synthetic ?? false;
  const redistributable = o.redistributable ?? true;
  const { features, classification } = classifyWorkflow({ workflow: wf, name, description, synthetic });
  const workflow_health = assessHealth(wf, redistributable ? 'library-file' : 'upstream-snapshot');
  const importability_status = importabilityOf(workflow_health);
  const hash = contentHash(wf);
  const id = workflowId(hash);
  return {
    id,
    name,
    name_origin: o.nameOrigin ?? 'workflow',
    description,
    source: {
      source_id: 'test', repository: null, path: typeof file === 'string' ? file : 'inline.json', filename: 'x.json', url: null,
      n8n_template_url: null, commit: null, license: 'MIT', license_status: redistributable ? 'declared' : 'unclear',
      upstream_license: null, redistributable, synthetic, subset: null, upstream_category: null, ingested_at: '2026-01-01T00:00:00.000Z',
    },
    library_path: redistributable ? `workflows/library/${id.slice(3, 5)}/${id}.json` : null,
    classification,
    discovery: computeDiscovery(features, classification, { name, nameOrigin: o.nameOrigin ?? 'workflow', hasDescription: !!description, synthetic, redistributable, importability: importability_status, ambiguousConnections: workflow_health.metrics.ambiguous_connections > 0 }),
    integrations: features.integrations.map((x) => x.name),
    triggers: features.triggers,
    metrics: features.metrics,
    workflow_health,
    importability_status,
    provenance: { content_hash: hash, logic_hash: logicHash(wf), duplicate_count: 0, duplicate_sources: [] },
    near_duplicate: null,
    curation: emptyCuration(),
  };
}

/** Variant with identical logic but a different content hash (export metadata changed). */
export function variantOf(file: string, tweak: string): Record<string, any> {
  const wf = fixture(file);
  return { ...wf, meta: { instanceId: tweak }, versionId: tweak };
}
