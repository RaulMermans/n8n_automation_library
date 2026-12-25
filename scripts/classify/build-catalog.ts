/**
 * npm run build
 *
 * Phase 1 (per workflow): manifests → exact dedup → representative source file → classify → discovery (pre-group)
 *                          → byte-identical library copy (redistributable only)
 * Phase 2 (corpus-wide):   near-duplicate groups → near-duplicate caution → shards, search index, manifest,
 *                          stats, candidate queues, Other analysis
 *
 * Fully deterministic: no timestamps or run-dependent values are written. Human curation is only ever
 * COPIED from curation/curation.json into entries; nothing here writes that file.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { gzipSync } from 'node:zlib';
import { loadRegistry, policyFor, sourceUrl, n8nTemplateUrl, upstreamCategory, ROOT } from '../../src/core/registry.js';
import { readManifest, readSidecar, RAW_DIR, type ManifestRecord } from '../../src/core/manifest.js';
import { workflowId } from '../../src/core/hash.js';
import { classifyWorkflow, CLASSIFIER_VERSION, CATEGORIES } from '../../src/classifier/index.js';
import { ARCH_ORDER } from '../../src/classifier/features.js';
import { TRIGGER_TAGS } from '../../src/classifier/taxonomy.js';
import { deriveName, deriveDescription, EXTRACTION_VERSION } from '../../src/core/naming.js';
import { SCHEMA_VERSION, emptyCuration, type CatalogEntry } from '../../src/core/catalog.js';
import { loadCurationFile } from '../../src/core/check.js';
import { toShards, writeShards } from '../../src/core/shards.js';
import { computeDiscovery, withCaution, DISCOVERY_VERSION, SIGNAL_WEIGHTS, CAUTION_PENALTIES, COMPLEXITY_BAND, STRUCTURAL_SCORE_CAP } from '../../src/discovery/score.js';
import { nearDuplicateGroups } from '../../src/discovery/near-duplicates.js';
import { fingerprint, type Fingerprint } from '../../src/discovery/fingerprint.js';
import { QUEUES, buildQueue } from '../../src/discovery/queues.js';
import { loadRedactions } from '../../src/core/redactions.js';
import { toSearchRecord, SEARCH_INDEX_VERSION } from '../../src/discovery/search-index.js';
import { otherAnalysis } from '../../src/discovery/other-analysis.js';
import { buildReviewPack } from '../../src/discovery/review-pack.js';
import { calibrationReport, curatedList } from '../../src/discovery/calibration.js';
import { buildGraph, MAX_INTERACTIVE_NODES, GRAPH_VERSION } from '../../src/graph/index.js';
import { resolveConnections } from '../../src/graph/connectivity.js';
import { assessHealth, importabilityOf, nodeTypeMismatchPairs, HEALTH_VERSION, HEALTH_ORDER, IMPORTABILITY_ORDER } from '../../src/graph/health.js';
import { connectionIntegrityReport, sourceIntegrityReport, healthIndex, type Forensics } from '../../src/discovery/integrity.js';

const REDACTIONS = loadRedactions();
const LIBRARY_DIR = join(ROOT, 'workflows/library');
const CATALOG_DIR = join(ROOT, 'catalog');
const QUEUE_DIR = join(ROOT, 'curation/queues');
const REPORT_DIR = join(ROOT, 'reports');
const json = (v: unknown, pretty = false) => (pretty ? JSON.stringify(v, null, 2) : JSON.stringify(v)) + '\n';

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

// ---------- curation (human layer: read-only here) ----------
const curation = loadCurationFile();

// ---------- phase 1: classify ----------
const hashes = [...groups.keys()].sort();
const ids = new Set<string>();
const entries: CatalogEntry[] = [];
const rawScores = new Map<string, Partial<Record<string, number>>>();
const libraryFiles = new Set<string>();
const fingerprints = new Map<string, Fingerprint>();
const graphStats: { source: string; nodes: number; layout: string; unresolved: number; dup: number; unconnected: number }[] = [];
const forensics = new Map<string, Forensics>();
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
  fingerprints.set(id, fingerprint(workflow));
  const sidecar = src.sidecar_description ? readSidecar(join(RAW_DIR, src.id), rep.path, src.sidecar_description) : null;
  const name = deriveName(workflow, rep.path, sidecar);
  const description = deriveDescription(workflow, sidecar, name.value);
  const connectivity = resolveConnections(workflow); // authoritative resolution, shared by metrics, health and graph
  const { features, classification, rawCategoryScores } = classifyWorkflow({ workflow, name: name.value, description, synthetic: pol.synthetic, connectivity });
  rawScores.set(id, rawCategoryScores);
  const workflow_health = assessHealth(workflow, pol.redistributable ? 'library-file' : 'upstream-snapshot', connectivity);
  const importability_status = importabilityOf(workflow_health);
  const discovery = computeDiscovery(features, classification, {
    name: name.value, nameOrigin: name.origin, hasDescription: !!description, synthetic: pol.synthetic, redistributable: pol.redistributable,
    importability: importability_status, ambiguousConnections: workflow_health.metrics.ambiguous_connections > 0,
  });
  forensics.set(id, {
    errorHandlerTargets: connectivity.unresolved.filter((u) => u.target?.startsWith('error-handler-')).length,
    idKeyedSources: new Set(connectivity.unresolved.filter((u) => u.cause === 'id-reference' && connectivity.nodes.some((n) => n.id === u.source)).map((u) => u.source)).size,
    mismatchPairs: nodeTypeMismatchPairs(workflow),
  });
  if (pol.redistributable) {
    const g = buildGraph(workflow);
    graphStats.push({ source: `${src.id}:${pol.subset ?? ''}`, nodes: g.nodes.length, layout: g.layout, unresolved: g.issues.unresolved, dup: g.issues.duplicateNames.length, unconnected: g.nodes.filter((n) => !g.edges.some((e) => e.source === n.id || e.target === n.id)).length });
  }

  let library_path: string | null = null;
  if (pol.redistributable) {
    library_path = `workflows/library/${id.slice(3, 5)}/${id}.json`;
    const dest = join(ROOT, library_path);
    libraryFiles.add(dest);
    mkdirSync(dirname(dest), { recursive: true });
    if (!REDACTIONS[id]) copyFileSync(absPath, dest); // byte-identical copy of the original source file
    // never restore upstream credentials: the committed redacted copy is canonical
    else if (!existsSync(dest)) throw new Error(`${id}: redacted library file is missing; restore it from git`);
  }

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
    discovery,
    integrations: features.integrations.map((x) => x.name),
    triggers: features.triggers,
    metrics: features.metrics,
    workflow_health,
    importability_status,
    provenance: {
      content_hash: hash,
      logic_hash: rep.logic_hash!,
      duplicate_count: members.length - 1,
      duplicate_sources: members.slice(1).map((r) => ({ source_id: r.source_id, path: r.path })),
    },
    near_duplicate: null,
    curation: { ...emptyCuration(), ...(curation[id] ?? {}) },
  });
  if ((i + 1) % 5000 === 0) console.log(`  classified ${i + 1}/${hashes.length} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
}

// remove library files that are no longer canonical/redistributable
if (existsSync(LIBRARY_DIR)) {
  for (const d of readdirSync(LIBRARY_DIR)) {
    if (d === 'README.md') continue;
    const dir = join(LIBRARY_DIR, d);
    for (const f of readdirSync(dir)) if (!libraryFiles.has(join(dir, f))) rmSync(join(dir, f));
    if (!readdirSync(dir).length) rmSync(dir, { recursive: true });
  }
}

// ---------- phase 2: near-duplicates → final discovery ----------
entries.sort((a, b) => (a.id < b.id ? -1 : 1));
const nd = nearDuplicateGroups(entries, fingerprints);
for (const e of entries) {
  const info = nd.get(e.id);
  if (!info) continue;
  e.near_duplicate = info;
  if (!info.is_representative) e.discovery = withCaution(e.discovery, 'near-duplicate', e.classification.complexity);
}

// ---------- outputs ----------
mkdirSync(CATALOG_DIR, { recursive: true });
if (existsSync(join(CATALOG_DIR, 'workflows.json'))) rmSync(join(CATALOG_DIR, 'workflows.json')); // superseded by shards (Sprint 2)
const shards = toShards(entries, SCHEMA_VERSION);
writeShards(shards);

const searchRecords = entries.map(toSearchRecord);
const searchText = json({ version: SEARCH_INDEX_VERSION, schema_version: SCHEMA_VERSION, count: searchRecords.length, workflows: searchRecords });
writeFileSync(join(CATALOG_DIR, 'search-index.json'), searchText);

// queues
mkdirSync(QUEUE_DIR, { recursive: true });
for (const f of readdirSync(QUEUE_DIR)) if (!QUEUES.some((q) => `${q.id}.json` === f)) rmSync(join(QUEUE_DIR, f));
const queues = QUEUES.map((q) => buildQueue(q, entries));
for (const q of queues) writeFileSync(join(QUEUE_DIR, `${q.queue}.json`), json(q, true));

// review pack, curated list, calibration + graph-quality reports
const pack = buildReviewPack(entries);
writeFileSync(join(ROOT, 'curation/review-pack.json'), json(pack, true));
writeFileSync(join(CATALOG_DIR, 'curated.json'), json(curatedList(entries), true));
mkdirSync(REPORT_DIR, { recursive: true });
writeFileSync(join(REPORT_DIR, 'curation-calibration.json'), json(calibrationReport(entries, pack.candidates.map((c) => c.id)), true));
{
  const t = (xs: string[]) => Object.fromEntries(Object.entries(xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {})).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
  const sizes = graphStats.map((g) => g.nodes).sort((a, b) => a - b);
  const broken = graphStats.filter((g) => g.unresolved);
  writeFileSync(join(REPORT_DIR, 'graph-quality.json'), json({
    graph_version: GRAPH_VERSION,
    scope: 'redistributable workflows (graphs are only rendered for these)',
    workflows: graphStats.length,
    layout: t(graphStats.map((g) => g.layout)),
    node_count: { p50: sizes[Math.floor(sizes.length * 0.5)] ?? 0, p90: sizes[Math.floor(sizes.length * 0.9)] ?? 0, p99: sizes[Math.floor(sizes.length * 0.99)] ?? 0, max: sizes[sizes.length - 1] ?? 0, above_interactive_limit: sizes.filter((n) => n > MAX_INTERACTIVE_NODES).length, interactive_limit: MAX_INTERACTIVE_NODES },
    unresolved_connections: { workflows: broken.length, by_source: t(broken.map((g) => g.source)), note: 'unresolved connections are never drawn; see reports/connection-integrity.json' },
    duplicate_node_names: graphStats.filter((g) => g.dup).length,
    fully_unconnected: { workflows: graphStats.filter((g) => g.nodes >= 2 && g.unconnected === g.nodes).length, by_source: t(graphStats.filter((g) => g.nodes >= 2 && g.unconnected === g.nodes).map((g) => g.source)) },
  }, true));
}

// structural integrity (Sprint 5)
writeFileSync(join(REPORT_DIR, 'connection-integrity.json'), json(connectionIntegrityReport(entries), true));
writeFileSync(join(REPORT_DIR, 'source-integrity.json'), json(sourceIntegrityReport(entries, forensics, new Map(sources.map((s) => [s.id, s.priority]))), true));
writeFileSync(join(REPORT_DIR, 'workflow-health-index.json'), json(healthIndex(entries), true));

writeFileSync(join(REPORT_DIR, 'other-analysis.json'), json({ classifier_version: CLASSIFIER_VERSION, ...otherAnalysis(entries, rawScores) }, true));

// ---------- stats ----------
const count = (xs: string[]) => {
  const m: Record<string, number> = {};
  for (const x of xs) m[x] = (m[x] ?? 0) + 1;
  return Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
};
const bySource: Record<string, unknown> = {};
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
const band = (n: number) => { const lo = Math.min(90, Math.floor(n / 10) * 10); return `${String(lo).padStart(2, '0')}-${lo === 90 ? 100 : lo + 9}`; };
const bands = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [band(i * 10), 0]));
for (const e of entries) bands[band(e.discovery.score)]++;
const sorted = entries.map((e) => e.discovery.score).sort((a, b) => a - b);
const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0;
const shardSizes = [...shards.values()].map((s) => ({ shard: s.shard, count: s.count, bytes: Buffer.byteLength(json(s)) }));
const largest = shardSizes.reduce((a, b) => (b.bytes > a.bytes ? b : a));
const ndGroups = new Set([...nd.values()].map((x) => x.group_id));

// what a visitor sees by default: real (non-synthetic) workflows, one per duplicate group
const browsable = entries.filter((e) => !e.source.synthetic && (nd.get(e.id)?.is_representative ?? true));

const stats = {
  schema_version: SCHEMA_VERSION,
  classifier_version: CLASSIFIER_VERSION,
  discovery_version: DISCOVERY_VERSION,
  extraction_version: EXTRACTION_VERSION,
  health_version: HEALTH_VERSION,
  totals: {
    files_discovered: allRecords.length,
    valid_workflows: valid.length,
    invalid_files: allRecords.length - valid.length,
    exact_duplicates: valid.length - entries.length,
    unique_workflows: entries.length,
    duplicate_groups: entries.filter((e) => e.provenance.duplicate_count > 0).length,
    cross_source_duplicate_groups: entries.filter((e) => new Set([e.source.source_id, ...e.provenance.duplicate_sources.map((d) => d.source_id)]).size > 1).length,
    near_duplicate_logic_groups: ndGroups.size,
    workflows_in_near_duplicate_groups: nd.size,
    near_duplicate_variants_suppressed: [...nd.values()].filter((x) => !x.is_representative).length,
    in_library: entries.filter((e) => e.library_path).length,
    catalog_only: entries.filter((e) => !e.library_path).length,
    synthetic: entries.filter((e) => e.source.synthetic).length,
    curated: entries.filter((e) => e.curation.status !== null || e.curation.featured || e.curation.quality_score !== null).length,
  },
  browse: {
    distinct_workflows: browsable.length,
    by_primary_category: count(browsable.map((e) => e.classification.primary_category)),
    by_importability: count(browsable.map((e) => e.importability_status)),
  },
  invalid_by_reason: count(allRecords.filter((r) => r.status !== 'valid').map((r) => r.status)),
  by_source: bySource,
  by_license_status: count(entries.map((e) => e.source.license_status)),
  by_primary_category: cat,
  by_category_including_secondary: count(entries.flatMap((e) => [e.classification.primary_category, ...e.classification.secondary_categories])),
  by_complexity: { beginner: 0, intermediate: 0, advanced: 0, expert: 0, ...count(entries.map((e) => e.classification.complexity)) },
  by_health: Object.fromEntries(HEALTH_ORDER.map((h) => [h, entries.filter((e) => e.workflow_health.status === h).length])),
  by_importability: Object.fromEntries(IMPORTABILITY_ORDER.map((h) => [h, entries.filter((e) => e.importability_status === h).length])),
  by_importability_downloadable: Object.fromEntries(IMPORTABILITY_ORDER.map((h) => [h, entries.filter((e) => e.library_path && e.importability_status === h).length])),
  by_trigger: count(entries.flatMap((e) => e.triggers)),
  by_architecture: count(entries.flatMap((e) => e.classification.architecture)),
  by_integration: count(entries.flatMap((e) => e.integrations)),
  top_tags: Object.fromEntries(Object.entries(count(entries.flatMap((e) => e.classification.tags))).slice(0, 100)),
  discovery: {
    score_bands: bands,
    percentiles: { p10: pct(10), p25: pct(25), p50: pct(50), p75: pct(75), p90: pct(90), p99: pct(99), max: sorted[sorted.length - 1] ?? 0 },
    median_non_synthetic: (() => { const x = entries.filter((e) => !e.source.synthetic).map((e) => e.discovery.score).sort((a, b) => a - b); return x[Math.floor(x.length / 2)] ?? 0; })(),
    median_synthetic: (() => { const x = entries.filter((e) => e.source.synthetic).map((e) => e.discovery.score).sort((a, b) => a - b); return x[Math.floor(x.length / 2)] ?? 0; })(),
    by_signal: count(entries.flatMap((e) => e.discovery.signals)),
    by_caution: count(entries.flatMap((e) => e.discovery.cautions)),
  },
  queues: Object.fromEntries(queues.map((q) => [q.queue, {
    size: q.candidates.length, eligible_total: q.eligible_total, suppressed_near_duplicates: q.suppressed_near_duplicates,
    synthetic_in_queue: q.candidates.filter((c) => c.synthetic).length, catalog_only_in_queue: q.candidates.filter((c) => !c.redistributable).length,
  }])),
  artifacts: {
    search_index_bytes: Buffer.byteLength(searchText),
    search_index_gzip_bytes: gzipSync(searchText, { level: 9 }).length,
    search_index_bytes_per_workflow: Math.round(Buffer.byteLength(searchText) / Math.max(1, entries.length)),
    shards: shards.size,
    shard_bytes_total: shardSizes.reduce((a, b) => a + b.bytes, 0),
    largest_shard: largest,
  },
};
writeFileSync(join(CATALOG_DIR, 'stats.json'), json(stats, true));

// ---------- manifest (entry point for static clients) ----------
const manifest = {
  schema_version: SCHEMA_VERSION,
  classifier_version: CLASSIFIER_VERSION,
  discovery_version: DISCOVERY_VERSION,
  extraction_version: EXTRACTION_VERSION,
  search_index_version: SEARCH_INDEX_VERSION,
  health_version: HEALTH_VERSION,
  counts: {
    workflows: entries.length,
    redistributable: stats.totals.in_library,
    catalog_only: stats.totals.catalog_only,
    synthetic: stats.totals.synthetic,
    near_duplicate_groups: ndGroups.size,
  },
  files: {
    search_index: 'catalog/search-index.json',
    stats: 'catalog/stats.json',
    shards: { path_template: 'catalog/workflows/{shard}.json', shard_rule: 'shard = id.slice(3, 5) (two hex chars after "wf_")', count: shards.size },
    workflow_json: { path_template: 'workflows/library/{shard}/{id}.json', rule: 'only when redistributable; equals the entry\'s library_path' },
    queues: QUEUES.map((q) => `curation/queues/${q.id}.json`),
    curated: 'catalog/curated.json',
    review_pack: 'curation/review-pack.json',
    reports: ['reports/other-analysis.json', 'reports/curation-calibration.json', 'reports/graph-quality.json', 'reports/connection-integrity.json', 'reports/source-integrity.json', 'reports/workflow-health-index.json'],
  },
  sources: sources.map((s) => ({
    source_id: s.id,
    repository: s.repository ?? null,
    url: s.url ?? null,
    commit: s.commit ?? null,
    license: s.license.spdx,
    license_status: s.license.status,
    redistribute: s.license.redistribute,
    license_file: s.license.file ?? null,
    file_url_template: s.url && s.commit ? `${s.url}/blob/${s.commit}/{path}` : null,
    subsets: (s.subsets ?? []).map((x) => ({ path: x.path, license_status: x.license_status ?? s.license.status, redistribute: x.redistribute ?? s.license.redistribute, synthetic: x.synthetic ?? false })),
  })),
  vocabularies: {
    categories: CATEGORIES.map((c) => ({ id: c.id, label: c.label })),
    complexity: ['beginner', 'intermediate', 'advanced', 'expert'],
    triggers: Object.keys(TRIGGER_TAGS),
    architecture: ARCH_ORDER,
    license_status: ['declared', 'unclear', 'unknown'],
    discovery_signals: Object.entries(SIGNAL_WEIGHTS).map(([id, weight]) => ({ id, weight })),
    discovery_cautions: Object.entries(CAUTION_PENALTIES).map(([id, penalty]) => ({ id, penalty })),
    discovery_complexity_band: COMPLEXITY_BAND,
    discovery_structural_score_cap: STRUCTURAL_SCORE_CAP,
    curation_status: ['featured', 'recommended', 'reference', 'experimental', 'archived'],
    health_status: HEALTH_ORDER,
    importability: IMPORTABILITY_ORDER,
  },
};
writeFileSync(join(CATALOG_DIR, 'manifest.json'), json(manifest, true));

console.log(`✓ ${entries.length} canonical workflows · ${shards.size} shards (largest ${largest.shard}: ${(largest.bytes / 1024).toFixed(0)} KB) · search index ${(stats.artifacts.search_index_bytes / 1e6).toFixed(2)} MB (${(stats.artifacts.search_index_gzip_bytes / 1e6).toFixed(2)} MB gz) · ${queues.length} queues · ${((Date.now() - t0) / 1000).toFixed(1)}s`);
