/**
 * Integration tests against the generated catalog (committed in catalog/).
 * Full-catalog validation also runs via `npm run validate`.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, loadRegistry, policyFor } from '../src/core/registry.js';
import { entryValidator, validateCatalog } from '../src/core/check.js';

const catalogPath = join(ROOT, 'catalog/workflows.json');
const has = existsSync(catalogPath);

describe.skipIf(!has)('generated catalog', () => {
  const catalog = has ? JSON.parse(readFileSync(catalogPath, 'utf8')) : { workflows: [] };

  it('every entry matches the metadata schema and invariants', () => {
    expect(validateCatalog(catalog)).toEqual([]);
  });

  it('entries are sorted by id and every canonical workflow has category + complexity', () => {
    const ids = catalog.workflows.map((w: any) => w.id);
    expect(ids).toEqual([...ids].sort());
    for (const w of catalog.workflows) {
      expect(w.classification.primary_category).toBeTruthy();
      expect(w.classification.complexity).toBeTruthy();
      expect(w.source.commit ?? w.source.source_id).toBeTruthy();
    }
  });

  it('curation fields are never machine-generated', () => {
    const touched = catalog.workflows.filter((w: any) => w.curation.status !== null || w.curation.featured || w.curation.quality_score !== null);
    const curated = JSON.parse(readFileSync(join(ROOT, 'curation/curation.json'), 'utf8')).workflows ?? {};
    for (const w of touched) expect(curated[w.id]).toBeDefined();
  });

  it('non-redistributable sources never reach the library', () => {
    for (const w of catalog.workflows) if (!w.source.redistributable) expect(w.library_path).toBeNull();
  });
});

describe.skipIf(!has)('schema', () => {
  it('rejects an entry with an invented curation status or bad category', () => {
    const v = entryValidator();
    const base = JSON.parse(readFileSync(catalogPath, 'utf8')).workflows[0];
    expect(v(base)).toBe(true);
    expect(v({ ...base, curation: { ...base.curation, status: 'gold' } })).toBe(false);
    expect(v({ ...base, classification: { ...base.classification, primary_category: 'misc' } })).toBe(false);
    expect(v({ ...base, id: 'nope' })).toBe(false);
  });
});

describe('registry', () => {
  it('loads with unique ids and subset license overrides', () => {
    const reg = loadRegistry();
    expect(new Set(reg.map((s) => s.id)).size).toBe(reg.length);
    const ker = reg.find((s) => s.id === 'ker102')!;
    expect(policyFor(ker, 'workflows/external/a.json')).toMatchObject({ license_status: 'unclear', redistributable: false });
    expect(policyFor(ker, 'workflows/synthetic/a.json')).toMatchObject({ synthetic: true, redistributable: true });
    const scr = reg.find((s) => s.id === 'scrapernode')!;
    expect(policyFor(scr, 'templates/x/1-y/workflow.json').redistributable).toBe(false);
  });
});
