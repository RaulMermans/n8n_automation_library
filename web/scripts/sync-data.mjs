/**
 * Copies the pipeline's generated artifacts into web/public/data/ so the static site can fetch them.
 * Pure copy — no transformation, no second database. Deterministic: the target is rebuilt from scratch.
 *   catalog/{manifest,search-index,stats}.json · catalog/workflows/*.json · curation/queues/*.json · workflows/library/**
 */
import { cpSync, rmSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = dirname(dirname(fileURLToPath(import.meta.url)));
const ROOT = dirname(WEB);
const OUT = join(WEB, 'public', 'data');

const items = [
  ['catalog/manifest.json', 'catalog/manifest.json'],
  ['catalog/search-index.json', 'catalog/search-index.json'],
  ['catalog/stats.json', 'catalog/stats.json'],
  ['catalog/curated.json', 'catalog/curated.json'],
  ['catalog/workflows', 'catalog/workflows'],
  ['curation/queues', 'curation/queues'],
  ['workflows/library', 'workflows/library'],
];

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
let files = 0;
for (const [from, to] of items) {
  const src = join(ROOT, from);
  if (!existsSync(src)) { console.error(`✗ missing ${from} — run the pipeline first (npm run build at the repo root)`); process.exit(1); }
  mkdirSync(dirname(join(OUT, to)), { recursive: true });
  cpSync(src, join(OUT, to), { recursive: true, filter: (p) => !p.endsWith('README.md') });
  const count = (p) => (statSync(p).isDirectory() ? readdirSync(p).reduce((a, f) => a + count(join(p, f)), 0) : 1);
  files += count(join(OUT, to));
}
console.log(`✓ synced ${files} data files → web/public/data/`);
