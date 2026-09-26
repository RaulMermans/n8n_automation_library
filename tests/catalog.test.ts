/**
 * Integration checks against the committed production catalog (shards). Full validation of every
 * library file also runs via `npm run validate`.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CODE_ROOT, loadRegistry, policyFor } from '../src/core/registry.js';
import { entryValidator } from '../src/core/check.js';

const shard = (k: string) => JSON.parse(readFileSync(join(CODE_ROOT, 'catalog/workflows', `${k}.json`), 'utf8'));
const has = existsSync(join(CODE_ROOT, 'catalog/workflows/00.json'));

describe.skipIf(!has)('production catalog', () => {
  it('manifest, stats and search index agree on the count', () => {
    const manifest = JSON.parse(readFileSync(join(CODE_ROOT, 'catalog/manifest.json'), 'utf8'));
    const stats = JSON.parse(readFileSync(join(CODE_ROOT, 'catalog/stats.json'), 'utf8'));
    const idx = JSON.parse(readFileSync(join(CODE_ROOT, 'catalog/search-index.json'), 'utf8'));
    expect(manifest.counts.workflows).toBe(stats.totals.unique_workflows);
    expect(idx.count).toBe(stats.totals.unique_workflows);
    expect(stats.artifacts.shards).toBe(256);
  });

  it('a sample shard is schema-valid and correctly keyed', () => {
    const v = entryValidator();
    for (const k of ['00', '7f', 'ff']) {
      const s = shard(k);
      for (const [id, e] of Object.entries<any>(s.workflows)) {
        expect(id.slice(3, 5)).toBe(k);
        expect(v(e)).toBe(true);
        if (!e.source.redistributable) expect(e.library_path).toBeNull();
      }
    }
  });

  it('the schema rejects invented curation values and unknown categories', () => {
    const v = entryValidator();
    const base: any = Object.values(shard('00').workflows)[0];
    expect(v({ ...base, curation: { ...base.curation, status: 'gold' } })).toBe(false);
    expect(v({ ...base, classification: { ...base.classification, primary_category: 'misc' } })).toBe(false);
    expect(v({ ...base, discovery: { ...base.discovery, signals: ['awesome'] } })).toBe(false);
  });

  it('the monolithic catalog is gone', () => expect(existsSync(join(CODE_ROOT, 'catalog/workflows.json'))).toBe(false));
});

describe('registry', () => {
  it('loads with unique ids and subset license overrides', () => {
    const reg = loadRegistry(join(CODE_ROOT, 'sources/registry.yaml'));
    expect(new Set(reg.map((s) => s.id)).size).toBe(reg.length);
    const ker = reg.find((s) => s.id === 'ker102')!;
    expect(policyFor(ker, 'workflows/external/a.json')).toMatchObject({ license_status: 'unclear', redistributable: false });
    expect(policyFor(ker, 'workflows/synthetic/a.json')).toMatchObject({ synthetic: true, redistributable: true });
    expect(policyFor(reg.find((s) => s.id === 'scrapernode')!, 'templates/x/1-y/workflow.json').redistributable).toBe(false);
  });
});
