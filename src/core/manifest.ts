import { readdirSync, readFileSync, writeFileSync, existsSync, appendFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { ROOT } from './registry.js';
import type { ValidationStatus } from './validate.js';

/** One record per discovered source file — the SOURCE WORKFLOW layer. */
export interface ManifestRecord {
  source_id: string;
  path: string; // relative to the source root, POSIX separators
  filename: string;
  commit: string | null;
  bytes: number;
  raw_sha256: string;
  status: ValidationStatus;
  reason?: string;
  content_hash?: string; // valid files only
  logic_hash?: string; // valid files only
  ingested_at: string; // first time this exact file content was seen at this path
}

export const MANIFEST_DIR = `${ROOT}/sources/manifests`;
export const RAW_DIR = `${ROOT}/workflows/raw`;

export const manifestPath = (id: string) => join(MANIFEST_DIR, `${id}.jsonl`);

export function readManifest(id: string): ManifestRecord[] {
  const p = manifestPath(id);
  if (!existsSync(p)) return [];
  return readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

export function writeManifest(id: string, records: ManifestRecord[]): void {
  mkdirSync(MANIFEST_DIR, { recursive: true });
  const sorted = [...records].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  writeFileSync(manifestPath(id), sorted.map((r) => JSON.stringify(r)).join('\n') + (sorted.length ? '\n' : ''));
}

export function logRun(entry: Record<string, unknown>): void {
  mkdirSync(MANIFEST_DIR, { recursive: true });
  appendFileSync(join(MANIFEST_DIR, '_runs.jsonl'), JSON.stringify(entry) + '\n');
}

/** Iterative, sorted directory walk yielding POSIX paths relative to root. Skips .git. */
export function* walk(root: string): Generator<string> {
  const stack: string[] = [''];
  while (stack.length) {
    const rel = stack.pop()!;
    const entries = readdirSync(join(root, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? 1 : -1));
    for (const e of entries) {
      if (e.name === '.git' || e.name === 'node_modules') continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) stack.push(r);
      else if (e.isFile()) yield r;
    }
  }
}

export function readSidecar(root: string, rel: string, name: string): string | null {
  const p = join(root, dirname(rel), name);
  return existsSync(p) ? readFileSync(p, 'utf8') : null;
}
