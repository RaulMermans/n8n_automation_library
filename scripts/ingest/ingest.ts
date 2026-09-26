/**
 * npm run ingest -- --all
 * npm run ingest -- --source-id zie619
 * npm run ingest -- --source ./my-dump --source-id my-dump     (manual dump; source must be in registry.yaml)
 *
 * discover → validate → hash, per source. Writes sources/manifests/<id>.jsonl.
 * Dedup, classification and catalog generation happen in `npm run build`.
 */
import { readFileSync, existsSync, cpSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { loadRegistry, fileMatcher, type Source } from '../../src/core/registry.js';
import { readManifest, writeManifest, logRun, walk, RAW_DIR, type ManifestRecord } from '../../src/core/manifest.js';
import { validateWorkflowText } from '../../src/core/validate.js';
import { contentHash, logicHash, sha256 } from '../../src/core/hash.js';

const { values } = parseArgs({
  options: { all: { type: 'boolean' }, 'source-id': { type: 'string' }, source: { type: 'string' } },
});

const registry = loadRegistry();
let targets: Source[];
if (values.all) targets = registry.filter((s) => s.enabled);
else if (values['source-id']) {
  const s = registry.find((x) => x.id === values['source-id']);
  if (!s) {
    console.error(`Unknown source id "${values['source-id']}". Add it to sources/registry.yaml first, e.g.:\n
  - id: ${values['source-id']}
    kind: local
    enabled: true
    priority: 100
    include: ["**/*.json"]
    exclude: []
    license: { spdx: null, status: unknown, redistribute: false, notes: "Describe origin and license" }\n`);
    process.exit(1);
  }
  targets = [s];
} else {
  console.error('Usage: npm run ingest -- --all | --source-id <id> [--source <dir>]');
  process.exit(1);
}

if (values.source) {
  if (targets.length !== 1) throw new Error('--source requires --source-id');
  const from = resolve(values.source);
  const to = join(RAW_DIR, targets[0].id);
  mkdirSync(to, { recursive: true });
  cpSync(from, to, { recursive: true, filter: (p) => !p.includes('/.git') });
  console.log(`Copied ${from} → ${to}`);
}

for (const src of targets) {
  if (!src.enabled) console.warn(`! ${src.id} is disabled in the registry; ingesting anyway (build will skip it).`);
  const root = join(RAW_DIR, src.id);
  if (!existsSync(root)) {
    console.error(`✗ ${src.id}: ${root} missing. Run \`npm run fetch-sources\` (git) or pass --source <dir> (local).`);
    process.exitCode = 1;
    continue;
  }
  let commit: string | null = null;
  if (src.kind === 'git') {
    try {
      commit = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    } catch { /* not a git checkout */ }
    if (src.commit && commit !== src.commit) console.warn(`! ${src.id}: checkout is ${commit}, registry pins ${src.commit}`);
  }

  const prev = new Map(readManifest(src.id).map((r) => [r.path, r]));
  const now = new Date().toISOString();
  const matches = fileMatcher(src);
  const out: ManifestRecord[] = [];
  const counts: Record<string, number> = {};
  const t0 = Date.now();

  for (const rel of walk(root)) {
    if (!matches(rel)) continue;
    const buf = readFileSync(join(root, rel));
    const raw = sha256(buf);
    const old = prev.get(rel);
    let rec: ManifestRecord;
    if (old && old.raw_sha256 === raw && old.commit === commit) {
      rec = old; // unchanged file: keep original ingestion record verbatim
    } else {
      const v = validateWorkflowText(buf.toString('utf8'));
      rec = {
        source_id: src.id,
        path: rel,
        filename: rel.split('/').pop()!,
        commit,
        bytes: buf.length,
        raw_sha256: raw,
        status: v.status,
        ...(v.reason ? { reason: v.reason } : {}),
        ...(v.workflow ? { content_hash: contentHash(v.workflow), logic_hash: logicHash(v.workflow) } : {}),
        ingested_at: old && old.raw_sha256 === raw ? old.ingested_at : now,
      };
    }
    out.push(rec);
    counts[rec.status] = (counts[rec.status] ?? 0) + 1;
    if (out.length % 2000 === 0) process.stdout.write(`  ${src.id}: ${out.length} files (${((Date.now() - t0) / 1000).toFixed(0)}s)\n`);
  }

  writeManifest(src.id, out);
  logRun({ at: now, source_id: src.id, commit, files: out.length, counts });
  console.log(`✓ ${src.id}: ${out.length} files — ${JSON.stringify(counts)} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
