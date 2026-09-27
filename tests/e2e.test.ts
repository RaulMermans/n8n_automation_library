/**
 * End-to-end: runs the real CLI pipeline (ingest → build → validate) against the fixtures in a temporary
 * repository root, twice, and checks byte-identical outputs, shard integrity and curation persistence.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, cpSync, writeFileSync, readFileSync, readdirSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { FIX } from './helpers.js';

const CODE = join(import.meta.dirname, '..');
let root: string;

const run = (script: string, ...args: string[]) =>
  execFileSync(process.execPath, ['--import', 'tsx', join(CODE, script), ...args], { cwd: CODE, env: { ...process.env, N8N_LIBRARY_ROOT: root }, encoding: 'utf8', stdio: 'pipe' });
const runWithInput = (input: string, script: string, ...args: string[]) =>
  execFileSync(process.execPath, ['--import', 'tsx', join(CODE, script), ...args], { cwd: CODE, env: { ...process.env, N8N_LIBRARY_ROOT: root, NO_COLOR: '1' }, encoding: 'utf8', input });

/** sha256 of every generated file (catalog/, curation/queues/, reports/, workflows/library/). */
function snapshot(): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else out[relative(root, p)] = createHash('sha256').update(readFileSync(p)).digest('hex');
    }
  };
  for (const d of ['catalog', 'curation/queues', 'reports', 'workflows/library']) walk(join(root, d));
  return out;
}

const shardFor = (id: string) => JSON.parse(readFileSync(join(root, 'catalog/workflows', `${id.slice(3, 5)}.json`), 'utf8')).workflows[id];

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'n8nlib-e2e-'));
  mkdirSync(join(root, 'sources'), { recursive: true });
  mkdirSync(join(root, 'curation'), { recursive: true });
  writeFileSync(join(root, 'curation/curation.json'), JSON.stringify({ workflows: {} }, null, 2) + '\n');
  writeFileSync(join(root, 'sources/registry.yaml'), `sources:
  - id: fixtures
    kind: local
    enabled: true
    priority: 1
    include: ["**/*.json"]
    exclude: []
    license: { spdx: MIT, status: declared, redistribute: true }
    subsets:
      - path: synthetic/
        synthetic: true
      - path: unclear/
        license_status: unclear
        redistribute: false
`);
  // dump = fixtures + a synthetic near-duplicate + a catalog-only near-duplicate of rag.json
  const dump = join(root, 'dump');
  cpSync(FIX, dump, { recursive: true });
  const rag = JSON.parse(readFileSync(join(FIX, 'rag.json'), 'utf8'));
  mkdirSync(join(dump, 'synthetic'));
  mkdirSync(join(dump, 'unclear'));
  writeFileSync(join(dump, 'synthetic/rag-syn.json'), JSON.stringify({ ...rag, meta: { instanceId: 'syn' } }));
  writeFileSync(join(dump, 'unclear/rag-unclear.json'), JSON.stringify({ ...rag, meta: { instanceId: 'unclear' } }));
  run('scripts/ingest/ingest.ts', '--source', dump, '--source-id', 'fixtures');
}, 120_000);

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('end-to-end pipeline on fixtures', () => {
  it('two complete builds are byte-identical and validate', () => {
    run('scripts/classify/build-catalog.ts');
    const a = snapshot();
    run('scripts/ingest/ingest.ts', '--source-id', 'fixtures');
    run('scripts/classify/build-catalog.ts');
    expect(snapshot()).toEqual(a);
    expect(run('scripts/validate/validate-catalog.ts')).toMatch(/✓ valid/);
    expect(Object.keys(a).filter((f) => f.startsWith('catalog/workflows/'))).toHaveLength(256);
  }, 120_000);

  it('search index resolves to shards; catalog-only has no library JSON', () => {
    const idx = JSON.parse(readFileSync(join(root, 'catalog/search-index.json'), 'utf8')).workflows;
    const manifest = JSON.parse(readFileSync(join(root, 'catalog/manifest.json'), 'utf8'));
    expect(manifest.counts.workflows).toBe(idx.length);
    for (const r of idx) {
      const e = shardFor(r.id);
      expect(e.id).toBe(r.id);
      if (r.redistributable) expect(statSync(join(root, e.library_path)).isFile()).toBe(true);
      else expect(e.library_path).toBeNull();
    }
    // frontend contract: path templates resolve
    const one = idx.find((r: any) => r.redistributable);
    expect(manifest.files.shards.path_template.replace('{shard}', one.id.slice(3, 5))).toBe(`catalog/workflows/${one.id.slice(3, 5)}.json`);
    expect(shardFor(one.id).library_path).toBe(manifest.files.workflow_json.path_template.replace('{shard}', one.id.slice(3, 5)).replace('{id}', one.id));
  });

  it('near-duplicate group: real redistributable copy represents; variants suppressed from queues', () => {
    const idx = JSON.parse(readFileSync(join(root, 'catalog/search-index.json'), 'utf8')).workflows;
    const group = idx.filter((r: any) => r.near_duplicate_count >= 3 && r.name.startsWith('Chat with your docs'));
    expect(group.length).toBeGreaterThanOrEqual(3);
    const reps = group.filter((r: any) => r.near_duplicate_representative);
    expect(reps).toHaveLength(1);
    expect(reps[0].synthetic).toBe(false);
    expect(reps[0].redistributable).toBe(true);
    const top = JSON.parse(readFileSync(join(root, 'curation/queues/top-overall.json'), 'utf8'));
    const inQueue = top.candidates.filter((c: any) => group.some((g: any) => g.id === c.id));
    expect(inQueue.map((c: any) => c.id)).toEqual([reps[0].id]);
  });

  it('human curation survives rebuilds and is never rewritten by the build', () => {
    const idx = JSON.parse(readFileSync(join(root, 'catalog/search-index.json'), 'utf8')).workflows;
    const id = JSON.parse(readFileSync(join(root, 'curation/queues/top-overall.json'), 'utf8')).candidates[0].id;
    run('scripts/curate/curate.ts', id, '--status', 'recommended', '--quality', '8', '--featured', '--why', 'Strong RAG reference.');
    const curationFile = readFileSync(join(root, 'curation/curation.json'), 'utf8');
    run('scripts/classify/build-catalog.ts');
    run('scripts/classify/build-catalog.ts');
    expect(readFileSync(join(root, 'curation/curation.json'), 'utf8')).toBe(curationFile);
    expect(shardFor(id).curation).toEqual({ status: 'recommended', quality_score: 8, featured: true, why_saved: 'Strong RAG reference.', notes: null });
    const rec = JSON.parse(readFileSync(join(root, 'catalog/search-index.json'), 'utf8')).workflows.find((r: any) => r.id === id);
    expect(rec).toMatchObject({ curation_status: 'recommended', featured: true });
    const top = JSON.parse(readFileSync(join(root, 'curation/queues/top-overall.json'), 'utf8'));
    expect(top.candidates.some((c: any) => c.id === id)).toBe(false); // curated → leaves the review queue
    expect(idx.length).toBeGreaterThan(0);
    expect(run('scripts/validate/validate-catalog.ts')).toMatch(/curation intact/);
    // machine fields of the curated entry are unchanged by curation
    expect(shardFor(id).discovery.score).toBeGreaterThan(0);
  }, 120_000);

  it('review pack + interactive CLI session: decisions persist and survive rebuilds; reports reflect them', () => {
    run('scripts/classify/build-catalog.ts');
    const pack = JSON.parse(readFileSync(join(root, 'curation/review-pack.json'), 'utf8'));
    expect(pack.size).toBeGreaterThan(0);
    const before = JSON.parse(readFileSync(join(root, 'curation/curation.json'), 'utf8')).workflows;
    const out = runWithInput('why Solid pattern\nf\nq\n', 'scripts/curate/curate.ts', '--pack', '--all');
    expect(out).toMatch(/Workflow 1\//);
    expect(out).toMatch(/featured saved/);
    const first = pack.candidates[0].id;
    const after = JSON.parse(readFileSync(join(root, 'curation/curation.json'), 'utf8')).workflows;
    expect(after[first]).toEqual({ status: 'featured', featured: true, why_saved: 'Solid pattern' });
    for (const [id, v] of Object.entries(before)) if (id !== first) expect(after[id]).toEqual(v);
    run('scripts/classify/build-catalog.ts');
    expect(JSON.parse(readFileSync(join(root, 'curation/curation.json'), 'utf8')).workflows).toEqual(after);
    const curated = JSON.parse(readFileSync(join(root, 'catalog/curated.json'), 'utf8'));
    expect(curated.workflows.find((w: { id: string }) => w.id === first)).toMatchObject({ curation: { featured: true, why_saved: 'Solid pattern' } });
    expect(curated.workflows.every((w: { curation: { status: string | null } }) => w.curation.status !== 'archived')).toBe(true);
    const cal = JSON.parse(readFileSync(join(root, 'reports/curation-calibration.json'), 'utf8'));
    expect(cal.by_status.featured).toBeGreaterThanOrEqual(1);
    expect(run('scripts/validate/validate-catalog.ts')).toMatch(/curation intact/);
  }, 120_000);
});
