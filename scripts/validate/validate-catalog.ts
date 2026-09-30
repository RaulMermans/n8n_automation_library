/**
 * npm run validate
 * Schema + integrity checks over shards, search index, queues, library files and human curation.
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { loadCatalog, loadCurationFile, validateEntries, validateShardLayout, schemaValidator } from '../../src/core/check.js';
import { ROOT } from '../../src/core/registry.js';
import { QUEUES, isQueueEligible } from '../../src/discovery/queues.js';

const errors: string[] = [];
const { workflows, shardOf } = loadCatalog();
const byId = new Map(workflows.map((w) => [w.id, w]));

errors.push(...validateShardLayout(shardOf));
errors.push(...validateEntries(workflows, { checkLibraryFiles: true, curation: loadCurationFile() }));

// search index ↔ shards
const index = JSON.parse(readFileSync(join(ROOT, 'catalog/search-index.json'), 'utf8'));
const vIndex = schemaValidator('search-index.schema.json');
if (!vIndex(index)) errors.push(`search-index schema: ${vIndex.errors!.slice(0, 5).map((e) => `${e.instancePath} ${e.message}`).join('; ')}`);
const indexIds = new Set<string>();
for (const r of index.workflows) {
  if (indexIds.has(r.id)) errors.push(`search index: duplicate ${r.id}`);
  indexIds.add(r.id);
  const e = byId.get(r.id);
  if (!e) { errors.push(`search index: ${r.id} does not resolve to a shard entry`); continue; }
  if (r.discovery_score !== e.discovery.score || r.redistributable !== e.source.redistributable || r.curation_status !== e.curation.status || r.featured !== e.curation.featured
    || r.health !== e.workflow_health.status || r.importability !== e.importability_status) {
    errors.push(`search index: ${r.id} disagrees with its full record`);
  }
}
if (indexIds.size !== byId.size) errors.push(`search index has ${indexIds.size} records, shards have ${byId.size}`);

// queues
for (const q of QUEUES) {
  const p = join(ROOT, 'curation/queues', `${q.id}.json`);
  if (!existsSync(p)) { errors.push(`missing queue ${q.id}`); continue; }
  const file = JSON.parse(readFileSync(p, 'utf8'));
  for (const c of file.candidates) {
    const e = byId.get(c.id);
    if (!e) errors.push(`queue ${q.id}: unknown ${c.id}`);
    else if (!isQueueEligible(e) || !q.filter(e)) errors.push(`queue ${q.id}: ${c.id} is not eligible`);
  }
}

// review pack: never structurally broken / reference showcases
const packFile = join(ROOT, 'curation/review-pack.json');
if (existsSync(packFile)) for (const c of JSON.parse(readFileSync(packFile, 'utf8')).candidates) {
  const e = byId.get(c.id);
  if (!e) errors.push(`review pack: unknown ${c.id}`);
  else if (e.importability_status === 'structurally-broken' || e.importability_status === 'reference-showcase' || e.source.synthetic) errors.push(`review pack: ${c.id} is ${e.importability_status}${e.source.synthetic ? ' / synthetic' : ''}`);
}

// no orphan library files
const libDir = join(ROOT, 'workflows/library');
const expected = new Set(workflows.filter((w) => w.library_path).map((w) => join(ROOT, w.library_path!)));
if (existsSync(libDir)) for (const d of readdirSync(libDir)) {
  if (d === 'README.md') continue;
  for (const f of readdirSync(join(libDir, d))) if (!expected.has(join(libDir, d, f))) errors.push(`orphan library file ${d}/${f}`);
}

if (errors.length) {
  console.error(`✗ ${errors.length} problem(s):\n` + errors.slice(0, 50).map((e) => '  - ' + e).join('\n'));
  process.exit(1);
}
console.log(`✓ valid: ${workflows.length} workflows in 256 shards · ${index.workflows.length} index records · ${QUEUES.length} queues · ${expected.size} library files verified · curation intact`);
