/**
 * npm run build
 * manifests → exact-dedup (content_hash) → pick representative → classify → library copies → catalog + stats.
 * Output is fully deterministic: no timestamps or run-dependent values are written to catalog/.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { loadRegistry, policyFor, sourceUrl, n8nTemplateUrl, upstreamCategory, ROOT, type Source } from '../../src/core/registry.js';
import { readManifest, readSidecar, RAW_DIR, type ManifestRecord } from '../../src/core/manifest.js';
import { workflowId } from '../../src/core/hash.js';
import { classifyWorkflow, CLASSIFIER_VERSION, CATEGORIES } from '../../src/classifier/index.js';
import { deriveName, deriveDescription } from '../../src/core/naming.js';
import { SCHEMA_VERSION, emptyCuration, type CatalogEntry } from '../../src/core/catalog.js';

const LIBRARY_DIR = join(ROOT, 'workflows/library');
const CATALOG_DIR = join(ROOT, 'catalog');
const CURATION_PATH = join(ROOT, 'curation/curation.json');

const sources = loadRegistry().filter((s) => s.enabled);
const byId = new Map(sources.map((s) => [s.id, s]));

// ---------- load manifests ----------
const allRecords: ManifestRecord[] = [];
for (const s of sources) {
  const recs = readManifest(s.id);
  if (!recs.length) console.warn(`! ${s.id}: no manifest — run \`npm run ingest -- --source-id ${s.id}\``);
  allRecords.push(...recs);
}
const valid = allRecords.filter((r) => r.status === 'valid');

// ---------- exact dedup ----------
const groups = new Map<string, ManifestRecord[]>();
for (const r of valid) {
  const g = groups.get(r.content_hash!);
  if (g) g.push(r); else groups.set(r.content_hash!, [r]);
}
const rank = (r: ManifestRecord) => {
  const s = byId.get(r.source_id)!;
  return [policyFor(s, r.path).redistributable ? 0 : 1, s.priority, r.source_id, r.path] as const;
};
const cmp = (a: ManifestRecord, b: ManifestRecord) => {
  const x = rank(a), y = rank(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
};

// ---------- curation (human layer, never generated) ----------
const curation: Record<string, Partial<CatalogEntry['curation']>> = existsSync(CURATION_PATH)
  ? JSON.parse(readFileSync(CURATION_PATH, 'utf8')).workflows ?? {}
  : {};

// ---------- classify ----------
const hashes = [...groups.keys()].sort();
const ids = new Set<string>();
const entries: CatalogEntry[] = [];
const libraryFiles = new Set<string>();
const t0 = Date.now();

for (const [i, hash] of hashes.entries()) {
  const members = groups.get(hash)!.sort(cmp);
  const rep = members[0];
  const src = byId.get(rep.source_id)!;
  const pol = policyFor(src, rep.path);
  const id = workflowId(hash);
  if (ids.has(id)) throw new Error(`Workflow id collision: ${id}`);
  ids.add(id);

  const absPath = join(RAW_DIR, src.id, rep.path);
  const workflow = JSON.parse(readFileSync(absPath, 'utf8').replace(/^﻿/, ''));
  const sidecar = src.sidecar_description ? readSidecar(join(RAW_DIR, src.id), rep.path, src.sidecar_description) : null;
  const name = deriveName(workflow, rep.path, sidecar);
  const description = deriveDescription(workflow, sidecar);
  const { features, classification } = classifyWorkflow({ workflow, name: name.value, description, synthetic: pol.synthetic });

  let library_path: string | null = null;
  if (pol.redistributable) {
    library_path = `workflows/library/${id.slice(3, 5)}/${id}.json`;
    const dest = join(ROOT, library_path);
    libraryFiles.add(dest);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(absPath, dest); // byte-identical copy of the original source file
  }

  const ref = (r: ManifestRecord) => ({ source_id: r.source_id, path: r.path });

  entries.push({
    id,
    name: name.value,
    name_origin: name.origin,
    description,
    source: {
      source_id: src.id,
      repository: src.repository ?? null,
      path: rep.path,
      filename: rep.filename,
      url: sourceUrl(src, rep.path),
      n8n_template_url: n8nTemplateUrl(src, rep.path),
      commit: rep.commit,
      license: pol.license,
      license_status: pol.license_status,
      upstream_license: pol.upstream_license,
      redistributable: pol.redistributable,
      synthetic: pol.synthetic,
      subset: pol.subset,
      upstream_category: upstreamCategory(src, rep.path),
      ingested_at: rep.ingested_at,
    },
    library_path,
    classification,
    integrations: features.integrations.map((x) => x.name),
    triggers: features.triggers,
    metrics: features.metrics,
    provenance: {
      content_hash: hash,
      logic_hash: rep.logic_hash!,
      duplicate_count: members.length - 1,
      duplicate_sources: members.slice(1).map(ref),
    },
    curation: { ...emptyCuration(), ...(curation[id] ?? {}) },
  });
  if ((i + 1) % 2500 === 0) console.log(`  classified ${i + 1}/${hashes.length} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
}

// remove library files that are no longer canonical/redistributable
if (existsSync(LIBRARY_DIR)) {
  for (const d of readdirSync(LIBRARY_DIR)) {
    const dir = join(LIBRARY_DIR, d);
    if (d === 'README.md') continue;
    for (const f of readdirSync(dir)) if (!libraryFiles.has(join(dir, f))) rmSync(join(dir, f));
    if (!readdirSync(dir).length) rmSync(dir, { recursive: true });
  }
}

entries.sort((a, b) => (a.id < b.id ? -1 : 1));
mkdirSync(CATALOG_DIR, { recursive: true });
const generated_from = sources.map((s) => ({ source_id: s.id, repository: s.repository ?? null, commit: readManifest(s.id)[0]?.commit ?? null }));
writeFileSync(join(CATALOG_DIR, 'workflows.json'), JSON.stringify({
  schema_version: SCHEMA_VERSION,
  classifier_version: CLASSIFIER_VERSION,
  generated_from,
  count: entries.length,
  workflows: entries,
}) + '\n');

// ---------- stats ----------
const count = <T extends string>(xs: T[]) => {
  const m: Record<string, number> = {};
  for (const x of xs) m[x] = (m[x] ?? 0) + 1;
  return Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
};
const logicCounts = count(entries.map((e) => e.provenance.logic_hash));
const bySource: Record<string, any> = {};
for (const s of sources) {
  const recs = allRecords.filter((r) => r.source_id === s.id);
  const v = recs.filter((r) => r.status === 'valid');
  bySource[s.id] = {
    repository: s.repository ?? null,
    commit: recs[0]?.commit ?? null,
    license: s.license.spdx,
    files_discovered: recs.length,
    valid: v.length,
    invalid: recs.length - v.length,
    unique_within_source: new Set(v.map((r) => r.content_hash)).size,
    canonical_representative: entries.filter((e) => e.source.source_id === s.id).length,
    in_library: entries.filter((e) => e.source.source_id === s.id && e.library_path).length,
  };
}
const cat = Object.fromEntries(CATEGORIES.map((c) => [c.id, 0]));
for (const e of entries) cat[e.classification.primary_category]++;
const stats = {
  schema_version: SCHEMA_VERSION,
  classifier_version: CLASSIFIER_VERSION,
  totals: {
    files_discovered: allRecords.length,
    valid_workflows: valid.length,
    invalid_files: allRecords.length - valid.length,
    exact_duplicates: valid.length - entries.length,
    unique_workflows: entries.length,
    duplicate_groups: entries.filter((e) => e.provenance.duplicate_count > 0).length,
    cross_source_duplicate_groups: entries.filter((e) => new Set([e.source.source_id, ...e.provenance.duplicate_sources.map((d) => d.source_id)]).size > 1).length,
    near_duplicate_logic_groups: Object.values(logicCounts).filter((n) => n > 1).length,
    workflows_in_near_duplicate_groups: Object.values(logicCounts).filter((n) => n > 1).reduce((a, b) => a + b, 0),
    in_library: entries.filter((e) => e.library_path).length,
    catalog_only: entries.filter((e) => !e.library_path).length,
    synthetic: entries.filter((e) => e.source.synthetic).length,
  },
  invalid_by_reason: count(allRecords.filter((r) => r.status !== 'valid').map((r) => r.status)),
  by_source: bySource,
  by_license_status: count(entries.map((e) => e.source.license_status)),
  by_primary_category: cat,
  by_category_including_secondary: count(entries.flatMap((e) => [e.classification.primary_category, ...e.classification.secondary_categories])),
  by_complexity: { beginner: 0, intermediate: 0, advanced: 0, expert: 0, ...count(entries.map((e) => e.classification.complexity)) },
  by_trigger: count(entries.flatMap((e) => e.triggers)),
  by_architecture: count(entries.flatMap((e) => e.classification.architecture)),
  by_integration: count(entries.flatMap((e) => e.integrations)),
  top_tags: Object.fromEntries(Object.entries(count(entries.flatMap((e) => e.classification.tags))).slice(0, 100)),
};
writeFileSync(join(CATALOG_DIR, 'stats.json'), JSON.stringify(stats, null, 2) + '\n');
console.log(`✓ ${entries.length} canonical workflows (${stats.totals.exact_duplicates} exact duplicates) — library ${stats.totals.in_library}, catalog-only ${stats.totals.catalog_only} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
