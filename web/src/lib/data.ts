/**
 * Static data access. Every path comes from the pipeline's artifacts (synced into public/data/);
 * see docs/FRONTEND_DATA_CONTRACT.md. No API, no database.
 */
import type { CatalogEntry, CuratedFile, Manifest, QueueFile, SearchRecord, Stats } from './types';

export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
export const dataUrl = (path: string) => `${BASE_PATH}/data/${path.replace(/^\/+/, '')}`;

export const ID_RE = /^wf_[0-9a-f]{16}$/;
export const shardOf = (id: string) => id.slice(3, 5);
export const shardUrl = (id: string) => dataUrl(`catalog/workflows/${shardOf(id)}.json`);

export type DataErrorKind = 'invalid-id' | 'not-found' | 'network' | 'malformed';
export class DataError extends Error {
  constructor(public kind: DataErrorKind, message: string) {
    super(message);
  }
}

type Fetcher = (url: string) => Promise<Response>;
const defaultFetch: Fetcher = (u) => fetch(u);

async function getJson<T>(url: string, f: Fetcher): Promise<T> {
  let res: Response;
  try {
    res = await f(url);
  } catch {
    throw new DataError('network', `Could not reach ${url}`);
  }
  if (res.status === 404) throw new DataError('not-found', `${url} not found`);
  if (!res.ok) throw new DataError('network', `${url} responded ${res.status}`);
  try {
    return (await res.json()) as T;
  } catch {
    throw new DataError('malformed', `${url} is not valid JSON`);
  }
}

// ---------- search index (cached for the session) ----------
export interface IndexLoad {
  records: SearchRecord[];
  timings: { fetchMs: number; parseMs: number };
}
let indexPromise: Promise<IndexLoad> | null = null;

export function loadIndex(f: Fetcher = defaultFetch): Promise<IndexLoad> {
  if (!indexPromise) {
    indexPromise = (async () => {
      const t0 = performance.now();
      let res: Response;
      try {
        res = await f(dataUrl('catalog/search-index.json'));
      } catch {
        throw new DataError('network', 'Could not load the search index');
      }
      if (!res.ok) throw new DataError(res.status === 404 ? 'not-found' : 'network', `search index responded ${res.status}`);
      const text = await res.text();
      const t1 = performance.now();
      let parsed: { workflows?: SearchRecord[] };
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new DataError('malformed', 'The search index is not valid JSON');
      }
      if (!Array.isArray(parsed.workflows)) throw new DataError('malformed', 'The search index has no workflows array');
      const t2 = performance.now();
      return { records: parsed.workflows, timings: { fetchMs: Math.round(t1 - t0), parseMs: Math.round(t2 - t1) } };
    })();
    indexPromise.catch(() => { indexPromise = null; }); // allow retry after a failure
  }
  return indexPromise;
}
export const resetIndexCache = () => { indexPromise = null; };

// ---------- small artifacts ----------
let manifestPromise: Promise<Manifest> | null = null;
export function loadManifest(f: Fetcher = defaultFetch): Promise<Manifest> {
  manifestPromise ??= getJson<Manifest>(dataUrl('catalog/manifest.json'), f);
  manifestPromise.catch(() => { manifestPromise = null; });
  return manifestPromise;
}
export const loadStats = (f: Fetcher = defaultFetch) => getJson<Stats>(dataUrl('catalog/stats.json'), f);
export const loadCurated = (f: Fetcher = defaultFetch) => getJson<CuratedFile>(dataUrl('catalog/curated.json'), f);
export const loadQueue = (queue: string, f: Fetcher = defaultFetch) => getJson<QueueFile>(dataUrl(`curation/queues/${queue}.json`), f);

// ---------- full records ----------
const shardCache = new Map<string, Promise<Record<string, CatalogEntry>>>();

export async function loadEntry(id: string, f: Fetcher = defaultFetch): Promise<CatalogEntry> {
  if (!ID_RE.test(id)) throw new DataError('invalid-id', `"${id}" is not a workflow id`);
  const key = shardOf(id);
  if (!shardCache.has(key)) {
    const p = getJson<{ workflows: Record<string, CatalogEntry> }>(shardUrl(id), f).then((s) => s.workflows ?? {});
    p.catch(() => shardCache.delete(key));
    shardCache.set(key, p);
  }
  const entry = (await shardCache.get(key)!)[id];
  if (!entry) throw new DataError('not-found', `Workflow ${id} is not in the catalog`);
  return entry;
}
export const resetShardCache = () => shardCache.clear();

/** Resolve many ids (e.g. near-duplicate variants); missing ones are reported, not thrown. */
export async function loadEntries(ids: string[], f: Fetcher = defaultFetch): Promise<{ found: CatalogEntry[]; missing: string[] }> {
  const settled = await Promise.allSettled(ids.map((id) => loadEntry(id, f)));
  const found: CatalogEntry[] = [];
  const missing: string[] = [];
  settled.forEach((s, i) => (s.status === 'fulfilled' ? found.push(s.value) : missing.push(ids[i])));
  return { found, missing };
}

/** The original workflow JSON as served (byte-identical text except redacted credentials), only for redistributable workflows. */
export async function loadWorkflowJson(entry: Pick<CatalogEntry, 'library_path' | 'source'>, f: Fetcher = defaultFetch): Promise<string> {
  if (!entry.library_path || !entry.source.redistributable) throw new DataError('not-found', 'This workflow is catalog-only; its JSON is not redistributed here');
  let res: Response;
  try {
    res = await f(dataUrl(entry.library_path));
  } catch {
    throw new DataError('network', 'Could not load the workflow JSON');
  }
  if (!res.ok) throw new DataError(res.status === 404 ? 'not-found' : 'network', `workflow JSON responded ${res.status}`);
  return res.text();
}
