/**
 * npm run compare -- <git-ref> [--out reports/<file>.json]
 *
 * Compares the working-tree catalog with the catalog committed at <git-ref> (default HEAD): complexity, discovery,
 * connection metrics, queue membership and the review pack. Read-only except for the optional --out file.
 * Used to document the effect of rule changes (e.g. Sprint 5's graph-derived metrics). Deterministic for a given ref.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../src/core/registry.js';
import { loadCatalog } from '../../src/core/check.js';
import { ALL_SHARD_KEYS } from '../../src/core/shards.js';
import { QUEUES } from '../../src/discovery/queues.js';
import type { CatalogEntry } from '../../src/core/catalog.js';

const args = process.argv.slice(2);
const ref = args.find((a) => !a.startsWith('--')) ?? 'HEAD';
const outIdx = args.indexOf('--out');
const out = outIdx >= 0 ? args[outIdx + 1] : null;

const git = (path: string) => execFileSync('git', ['show', `${ref}:${path}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 30 });
const before = new Map<string, CatalogEntry>();
for (const k of ALL_SHARD_KEYS) for (const [id, e] of Object.entries(JSON.parse(git(`catalog/workflows/${k}.json`)).workflows as Record<string, CatalogEntry>)) before.set(id, e);
const after = new Map(loadCatalog().workflows.map((e) => [e.id, e]));
const sha = execFileSync('git', ['rev-parse', '--short', ref], { cwd: ROOT, encoding: 'utf8' }).trim();

const tally = (xs: string[]) => Object.fromEntries(Object.entries(xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {})).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
const srcKey = (e: CatalogEntry) => (e.source.subset ? `${e.source.source_id}:${e.source.subset.replace(/\/$/, '')}` : e.source.source_id);
const LEVELS = ['beginner', 'intermediate', 'advanced', 'expert'];
const ids = [...after.keys()].filter((id) => before.has(id)).sort();
const pairs = ids.map((id) => ({ a: after.get(id)!, b: before.get(id)! }));
const dist = (key: (e: CatalogEntry) => string, which: 'a' | 'b') => Object.fromEntries(LEVELS.map((l) => [l, pairs.filter((p) => key(p[which]) === l).length]));

const cxScore = pairs.filter((p) => p.a.classification.complexity_score !== p.b.classification.complexity_score);
const cxLevel = pairs.filter((p) => p.a.classification.complexity !== p.b.classification.complexity);
const disc = pairs.filter((p) => p.a.discovery.score !== p.b.discovery.score);
const deltas = disc.map((p) => p.a.discovery.score - p.b.discovery.score);
const band = (d: number) => (d <= -20 ? '≤ -20' : d <= -10 ? '-19…-10' : d < 0 ? '-9…-1' : d < 10 ? '+1…+9' : '≥ +10');

const queueDiff = QUEUES.map((q) => {
  const prev = new Set<string>(JSON.parse(git(`curation/queues/${q.id}.json`)).candidates.map((c: { id: string }) => c.id));
  const now: { id: string }[] = JSON.parse(readFileSync(join(ROOT, 'curation/queues', `${q.id}.json`), 'utf8')).candidates;
  const nowIds = new Set(now.map((c) => c.id));
  const removed = [...prev].filter((id) => !nowIds.has(id));
  return {
    queue: q.id, before: prev.size, after: nowIds.size, entered: [...nowIds].filter((id) => !prev.has(id)).length, left: removed.length,
    left_by_importability: tally(removed.map((id) => after.get(id)?.importability_status ?? 'missing')),
    top10_before_now_broken: [...prev].slice(0, 10).filter((id) => after.get(id)?.importability_status === 'structurally-broken').length,
  };
});

const packB = JSON.parse(git('curation/review-pack.json'));
const packA = JSON.parse(readFileSync(join(ROOT, 'curation/review-pack.json'), 'utf8'));
const packComp = (p: { candidates: { id: string }[]; composition: Record<string, unknown>; eligible_pool: number }) => ({
  eligible_pool: p.eligible_pool, ...p.composition,
  by_importability_now: tally(p.candidates.map((c) => after.get(c.id)?.importability_status ?? 'missing')),
});

const report = {
  compared: { before: sha, after: 'working tree' },
  workflows: { before: before.size, after: after.size, compared: pairs.length },
  metrics: {
    connections_changed: pairs.filter((p) => p.a.metrics.connections !== p.b.metrics.connections).length,
    branches_changed: pairs.filter((p) => p.a.metrics.branches !== p.b.metrics.branches).length,
    connections_before_total: pairs.reduce((s, p) => s + p.b.metrics.connections, 0),
    connections_after_total_resolved: pairs.reduce((s, p) => s + p.a.metrics.connections, 0),
    branches_before_total: pairs.reduce((s, p) => s + p.b.metrics.branches, 0),
    branches_after_total: pairs.reduce((s, p) => s + p.a.metrics.branches, 0),
    branches_changed_by_source: tally(pairs.filter((p) => p.a.metrics.branches !== p.b.metrics.branches).map((p) => srcKey(p.a))),
  },
  architecture_changed: { workflows: pairs.filter((p) => p.a.classification.architecture.join() !== p.b.classification.architecture.join()).length },
  complexity: {
    score_changed: cxScore.length,
    class_changed: cxLevel.length,
    distribution_before: dist((e) => e.classification.complexity, 'b'),
    distribution_after: dist((e) => e.classification.complexity, 'a'),
    class_transitions: tally(cxLevel.map((p) => `${p.b.classification.complexity} → ${p.a.classification.complexity}`)),
    score_changed_by_source: tally(cxScore.map((p) => srcKey(p.a))),
    class_changed_by_source: tally(cxLevel.map((p) => srcKey(p.a))),
    mean_score_delta_when_changed: cxScore.length ? Math.round((cxScore.reduce((s, p) => s + p.a.classification.complexity_score - p.b.classification.complexity_score, 0) / cxScore.length) * 10) / 10 : 0,
  },
  discovery: {
    score_changed: disc.length,
    delta_bands: tally(deltas.map(band)),
    changed_by_importability: tally(disc.map((p) => p.a.importability_status)),
    changed_by_source: tally(disc.map((p) => srcKey(p.a))),
    mean_score_before: Math.round((pairs.reduce((s, p) => s + p.b.discovery.score, 0) / pairs.length) * 10) / 10,
    mean_score_after: Math.round((pairs.reduce((s, p) => s + p.a.discovery.score, 0) / pairs.length) * 10) / 10,
    mean_score_after_by_importability: Object.fromEntries(Object.entries(tally(pairs.map((p) => p.a.importability_status))).map(([k]) => {
      const xs = pairs.filter((p) => p.a.importability_status === k);
      return [k, { workflows: xs.length, before: Math.round((xs.reduce((s, p) => s + p.b.discovery.score, 0) / xs.length) * 10) / 10, after: Math.round((xs.reduce((s, p) => s + p.a.discovery.score, 0) / xs.length) * 10) / 10 }];
    })),
  },
  queues: queueDiff,
  review_pack: { before: packComp(packB), after: packComp(packA), overlap: packA.candidates.filter((c: { id: string }) => packB.candidates.some((d: { id: string }) => d.id === c.id)).length },
};

const text = JSON.stringify(report, null, 2) + '\n';
if (out) { writeFileSync(join(ROOT, out), text); console.log(`✓ wrote ${out}`); } else process.stdout.write(text);
