/**
 * Full-metadata shards: catalog/workflows/<xx>.json where <xx> = the two hex chars after "wf_".
 * 256 shards, stable mapping, each workflow in exactly one shard, entries keyed and sorted by id.
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { CatalogEntry } from './catalog.js';
import { ROOT } from './registry.js';

export const SHARD_DIR = () => join(ROOT, 'catalog/workflows');
export const shardKey = (id: string) => id.slice(3, 5);
export const shardPath = (id: string) => `catalog/workflows/${shardKey(id)}.json`;
export const ALL_SHARD_KEYS = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

export interface ShardFile {
  schema_version: string;
  shard: string;
  count: number;
  workflows: Record<string, CatalogEntry>;
}

/** Groups entries by shard key; every one of the 256 keys gets a file (possibly empty) so paths never 404. */
export function toShards(entries: CatalogEntry[], schemaVersion: string): Map<string, ShardFile> {
  const out = new Map<string, ShardFile>(ALL_SHARD_KEYS.map((k) => [k, { schema_version: schemaVersion, shard: k, count: 0, workflows: {} }]));
  for (const e of [...entries].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const s = out.get(shardKey(e.id));
    if (!s) throw new Error(`id outside shard space: ${e.id}`);
    s.workflows[e.id] = e;
    s.count++;
  }
  return out;
}

export function writeShards(shards: Map<string, ShardFile>): void {
  const dir = SHARD_DIR();
  if (existsSync(dir)) for (const f of readdirSync(dir)) if (!shards.has(f.replace(/\.json$/, ''))) rmSync(join(dir, f));
  mkdirSync(dir, { recursive: true });
  for (const [k, s] of shards) writeFileSync(join(dir, `${k}.json`), JSON.stringify(s) + '\n');
}

export function readShards(): ShardFile[] {
  const dir = SHARD_DIR();
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
}

export function readEntry(id: string): CatalogEntry | null {
  const p = join(ROOT, shardPath(id));
  if (!existsSync(p)) return null;
  return (JSON.parse(readFileSync(p, 'utf8')) as ShardFile).workflows[id] ?? null;
}
