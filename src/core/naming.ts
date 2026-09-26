/** Display name / description derivation. Reads source material; never modifies it. */

const GENERIC_NAMES = /^(my workflow( \d+)?|workflow|untitled( workflow)?|new workflow|test)$/i;
const GENERIC_FILES = /^(workflow|index|template|export|main)$/i;

export type NameOrigin = 'workflow' | 'sidecar' | 'filename';

function clean(s: string): string {
  return s
    .replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function fromPath(path: string): string {
  const parts = path.split('/');
  let stem = parts.pop()!.replace(/\.json$/i, '');
  if (GENERIC_FILES.test(stem) && parts.length) stem = parts.pop()!;
  stem = stem.replace(/^\d+[-_ ]+/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return stem ? stem.charAt(0).toUpperCase() + stem.slice(1) : path;
}

export function deriveName(wf: any, path: string, sidecar: string | null): { value: string; origin: NameOrigin } {
  if (typeof wf?.name === 'string' && clean(wf.name) && !GENERIC_NAMES.test(clean(wf.name))) return { value: clean(wf.name).slice(0, 200), origin: 'workflow' };
  const h1 = sidecar?.match(/^#\s+(.+)$/m)?.[1];
  if (h1 && clean(h1)) return { value: clean(h1).slice(0, 200), origin: 'sidecar' };
  return { value: fromPath(path).slice(0, 200), origin: 'filename' };
}

function stripMarkdown(s: string): string {
  return s
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[#>\-*\s]+/gm, '')
    .replace(/[*_`]/g, '');
}

/** First meaningful description: workflow.description → sidecar "## Description" section. Capped at 400 chars. */
export function deriveDescription(wf: any, sidecar: string | null): string | null {
  const direct = typeof wf?.description === 'string' ? wf.description : typeof wf?.meta?.description === 'string' ? wf.meta.description : null;
  if (direct && clean(direct)) return clean(stripMarkdown(direct)).slice(0, 400);
  if (sidecar) {
    const i = sidecar.search(/^##\s+Description\s*$/im);
    if (i !== -1) {
      const body = sidecar.slice(i).replace(/^##\s+Description\s*$/gim, '').split(/^##\s+/m)[0];
      const text = clean(stripMarkdown(body).replace(/^\s*Note:.*$/gim, ''));
      if (text) return text.slice(0, 400);
    }
  }
  return null;
}
