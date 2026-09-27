/** JSON availability, copy and download. The JSON is always the served library file, byte-for-byte. */
import type { CatalogEntry } from './types';

export type JsonAvailability =
  | { kind: 'local'; path: string }
  | { kind: 'upstream'; sourceUrl: string | null; templateUrl: string | null; licenseStatus: string };

export function jsonAvailability(e: Pick<CatalogEntry, 'library_path' | 'source'>): JsonAvailability {
  if (e.source.redistributable && e.library_path) return { kind: 'local', path: e.library_path };
  return { kind: 'upstream', sourceUrl: e.source.url, templateUrl: e.source.n8n_template_url, licenseStatus: e.source.license_status };
}

/** "YouTube competitor research!" → "youtube-competitor-research.json"; falls back to the id. */
export function downloadFilename(name: string, id: string): string {
  const slug = name
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 80).replace(/-+$/, '');
  return `${slug || id}.json`;
}

export async function copyText(text: string, clipboard: Pick<Clipboard, 'writeText'> | undefined = globalThis.navigator?.clipboard): Promise<void> {
  if (clipboard?.writeText) return clipboard.writeText(text);
  // Fallback for non-secure contexts
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  if (!ok) throw new Error('Copy is not available in this browser');
}

export function downloadText(text: string, filename: string, doc: Document = document): Blob {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = doc.createElement('a');
  a.href = url;
  a.download = filename;
  doc.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  return blob;
}

/** Exact-duplicate copies elsewhere → upstream URLs via the manifest's file_url_template. */
export function duplicateSourceUrl(template: string | null | undefined, path: string): string | null {
  return template ? template.replace('{path}', path.split('/').map(encodeURIComponent).join('/')) : null;
}
