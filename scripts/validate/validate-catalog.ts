/**
 * npm run validate
 * Checks catalog/workflows.json against the JSON Schema plus cross-file invariants:
 * unique ids, id ↔ content_hash, library files exist and hash back to their content_hash,
 * no orphan library files, stats totals consistent, curation file references known ids.
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { validateCatalog, loadCatalog } from '../../src/core/check.js';
import { ROOT } from '../../src/core/registry.js';

const catalog = loadCatalog();
const errors = validateCatalog(catalog, { checkLibraryFiles: true });

const stats = JSON.parse(readFileSync(join(ROOT, 'catalog/stats.json'), 'utf8'));
if (stats.totals.unique_workflows !== catalog.workflows.length) errors.push('stats.unique_workflows ≠ catalog count');
if (stats.totals.valid_workflows - stats.totals.exact_duplicates !== catalog.workflows.length) errors.push('stats valid − duplicates ≠ unique');

const libDir = join(ROOT, 'workflows/library');
const expected = new Set(catalog.workflows.filter((w: any) => w.library_path).map((w: any) => join(ROOT, w.library_path)));
if (existsSync(libDir)) {
  for (const d of readdirSync(libDir)) {
    if (d === 'README.md') continue;
    for (const f of readdirSync(join(libDir, d))) if (!expected.has(join(libDir, d, f))) errors.push(`orphan library file ${d}/${f}`);
  }
}

const curationPath = join(ROOT, 'curation/curation.json');
if (existsSync(curationPath)) {
  const ids = new Set(catalog.workflows.map((w: any) => w.id));
  for (const id of Object.keys(JSON.parse(readFileSync(curationPath, 'utf8')).workflows ?? {})) {
    if (!ids.has(id)) errors.push(`curation.json references unknown id ${id}`);
  }
}

if (errors.length) {
  console.error(`✗ ${errors.length} problem(s):\n` + errors.slice(0, 50).map((e) => '  - ' + e).join('\n'));
  process.exit(1);
}
console.log(`✓ catalog valid: ${catalog.workflows.length} workflows, ${expected.size} library files verified`);
