import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import picomatch from 'picomatch';

export type LicenseStatus = 'declared' | 'unclear' | 'unknown';

export interface Subset {
  path: string;
  license_status?: LicenseStatus;
  redistribute?: boolean;
  synthetic?: boolean;
  upstream_license?: string;
  notes?: string;
}

export interface Source {
  id: string;
  kind: 'git' | 'local';
  repository?: string;
  url?: string;
  commit?: string;
  enabled: boolean;
  priority: number;
  include: string[];
  exclude: string[];
  sidecar_description?: string;
  upstream_category_segment?: number;
  n8n_template_id_pattern?: string;
  license: { spdx: string | null; file?: string; status: LicenseStatus; redistribute: boolean; notes?: string };
  subsets?: Subset[];
}

/** License/flags that apply to one file after subset overrides. */
export interface FilePolicy {
  license: string | null;
  license_status: LicenseStatus;
  redistributable: boolean;
  synthetic: boolean;
  subset: string | null;
  upstream_license: string | null;
}

/** Repository root. N8N_LIBRARY_ROOT overrides it (used by end-to-end tests to run the pipeline in a temp dir). */
export const ROOT = (process.env.N8N_LIBRARY_ROOT ?? new URL('../../', import.meta.url).pathname).replace(/\/$/, '');
/** Where the code lives (schemas etc.), independent of the data root. */
export const CODE_ROOT = new URL('../../', import.meta.url).pathname.replace(/\/$/, '');
export const REGISTRY_PATH = `${ROOT}/sources/registry.yaml`;

export function loadRegistry(path = REGISTRY_PATH): Source[] {
  const doc = parse(readFileSync(path, 'utf8')) as { sources: Source[] };
  const ids = new Set<string>();
  for (const s of doc.sources) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(s.id)) throw new Error(`Invalid source id: ${s.id}`);
    if (ids.has(s.id)) throw new Error(`Duplicate source id: ${s.id}`);
    ids.add(s.id);
    s.include ??= ['**/*.json'];
    s.exclude ??= [];
    s.priority ??= 100;
  }
  return doc.sources;
}

export function fileMatcher(src: Source): (rel: string) => boolean {
  const inc = picomatch(src.include, { dot: false });
  const exc = src.exclude.length ? picomatch(src.exclude) : () => false;
  return (rel) => inc(rel) && !exc(rel) && !rel.split('/').includes('.git');
}

export function policyFor(src: Source, rel: string): FilePolicy {
  const subset = (src.subsets ?? []).find((s) => rel.startsWith(s.path));
  return {
    license: src.license.spdx,
    license_status: subset?.license_status ?? src.license.status,
    redistributable: subset?.redistribute ?? src.license.redistribute,
    synthetic: subset?.synthetic ?? false,
    subset: subset?.path ?? null,
    upstream_license: subset?.upstream_license ?? null,
  };
}

export function sourceUrl(src: Source, rel: string): string | null {
  if (src.kind !== 'git' || !src.url || !src.commit) return null;
  return `${src.url}/blob/${src.commit}/${rel.split('/').map(encodeURIComponent).join('/')}`;
}

export function n8nTemplateUrl(src: Source, rel: string): string | null {
  if (!src.n8n_template_id_pattern) return null;
  const m = new RegExp(src.n8n_template_id_pattern).exec(rel);
  return m ? `https://n8n.io/workflows/${m[1]}` : null;
}

export function upstreamCategory(src: Source, rel: string): string | null {
  const i = src.upstream_category_segment;
  if (i === undefined) return null;
  const parts = rel.split('/');
  return parts.length > i + 1 ? parts[i] : null; // must be a directory, not the file itself
}
