/**
 * npm run fetch-sources [-- --source-id <id>]
 * Materializes every enabled git source into workflows/raw/<id> at its pinned commit.
 * Raw checkouts are gitignored; manifests + registry pins make them reproducible.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { loadRegistry } from '../../src/core/registry.js';
import { RAW_DIR } from '../../src/core/manifest.js';

const { values } = parseArgs({ options: { 'source-id': { type: 'string' } } });
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'inherit' });

for (const s of loadRegistry()) {
  if (s.kind !== 'git' || !s.enabled) continue;
  if (values['source-id'] && s.id !== values['source-id']) continue;
  if (!s.url || !s.commit) throw new Error(`${s.id}: git source needs url and commit`);
  const dir = join(RAW_DIR, s.id);
  if (!existsSync(join(dir, '.git'))) {
    mkdirSync(dir, { recursive: true });
    git(dir, 'init', '-q');
    git(dir, 'remote', 'add', 'origin', s.url);
  }
  console.log(`→ ${s.id} @ ${s.commit.slice(0, 10)}`);
  git(dir, 'fetch', '-q', '--depth', '1', 'origin', s.commit);
  git(dir, 'checkout', '-q', '--force', 'FETCH_HEAD');
}
