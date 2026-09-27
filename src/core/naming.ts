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

/** Bump when description/name extraction changes generated metadata. */
export const EXTRACTION_VERSION = '1.1.0';

function stripInline(s: string): string {
  return s
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ') // images
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // links → text
    .replace(/<[^>]+>/g, ' ') // inline html
    .replace(/[*_`~]/g, '');
}

/** Headline-only / boilerplate descriptions that say nothing about the workflow. */
const PLACEHOLDER = [
  /^(detailed |complete |full )?(n8n )?workflow (description|documentation|overview)\b/i,
  /^setting up (an? )?(n8n )?workflow$/i,
  /^(description|overview|introduction|summary|about|how it works)$/i,
  // generated boilerplate added by an upstream aggregator (Zie619): "Automated workflow: <name>. This workflow processes data and performs automated tasks."
  /^(automated workflow: .*\. )?this workflow processes data and performs automated tasks\.?$/i,
];
const isPlaceholder = (t: string) => PLACEHOLDER.some((r) => r.test(t));
const words = (t: string) => t.split(/\s+/).filter(Boolean).length;
const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

type Block = { text: string; list: boolean };

/** Markdown → prose blocks. Headings, images, rules, code, quotes/notes and link-only lines are dropped. */
function proseBlocks(md: string, name?: string): Block[] {
  const out: Block[] = [];
  const unfenced = md
    .replace(/```(?:markdown|md)[^\n]*\n([\s\S]*?)```/gi, '\n\n$1\n\n') // prose wrapped in a markdown fence
    .replace(/```[\s\S]*?```/g, '\n\n'); // real code
  for (const raw of unfenced.split(/\n\s*\n/)) {
    const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean)
      .filter((l) => !/^#{1,6}\s/.test(l) && !/^([-*_=]\s*){3,}$/.test(l) && !/^>/.test(l) && !/^!\[/.test(l) && !/^\|/.test(l))
      // short label lines ("Workflow Overview", "Description") and a repeated title are not content
      .filter((l) => { const t = clean(stripInline(l)); return !(words(t) <= 6 && isPlaceholder(t)) && !(name && norm(t) === norm(name)); });
    if (!lines.length) continue;
    const list = lines.every((l) => /^([-*+•]|\d+[.)])\s/.test(l));
    const text = clean(stripInline(lines.map((l) => l.replace(/^([-*+•]|\d+[.)])\s+/, '')).join(list ? '; ' : ' ')));
    if (!text || /^note:/i.test(text) || isPlaceholder(text)) continue;
    out.push({ text, list });
  }
  return out;
}

/**
 * First substantive prose (≥ 8 words) from markdown, continuing into following paragraphs until ~200 chars.
 * Falls back to a short plain line (≥ 3 words) only when no substantive paragraph exists. Never returns
 * a heading, a placeholder, or text equal to the workflow name. Capped at 400 chars.
 */
export function extractDescription(md: string, name?: string): string | null {
  const blocks = proseBlocks(md, name);
  const paragraphs = blocks.filter((b) => !b.list);
  const start = paragraphs.findIndex((b) => words(b.text) >= 8);
  let out: string | null = null;
  if (start !== -1) {
    const parts: string[] = [];
    for (const b of paragraphs.slice(start)) {
      if (words(b.text) < 8) break;
      parts.push(b.text);
      if (parts.join(' ').length >= 200) break;
    }
    out = parts.join(' ');
  } else {
    const list = blocks.find((b) => b.list && words(b.text) >= 8);
    const short = blocks.find((b) => !b.list && words(b.text) >= 3);
    out = (short ?? list)?.text ?? null;
  }
  if (!out || (name && norm(out) === norm(name))) return null;
  return out.length > 400 ? out.slice(0, 399).trimEnd() + '…' : out;
}

/** The README's description section: after "## Description" until the generated "Nodes Used"/"Import" footer. */
export function sidecarDescriptionSection(sidecar: string): string | null {
  const i = sidecar.search(/^##\s+Description\s*$/im);
  if (i === -1) return null;
  const body = sidecar.slice(i).replace(/^##\s+Description\s*$/gim, '');
  const end = body.search(/^##\s+(🔗\s*)?Nodes Used\b|^##\s+(📥\s*)?Import\b/im);
  return end === -1 ? body : body.slice(0, end);
}

/** workflow.description / meta.description → sidecar description section. */
export function deriveDescription(wf: any, sidecar: string | null, name?: string): string | null {
  const direct = typeof wf?.description === 'string' ? wf.description : typeof wf?.meta?.description === 'string' ? wf.meta.description : null;
  const fromDirect = direct ? extractDescription(direct, name) : null;
  if (fromDirect) return fromDirect;
  const section = sidecar ? sidecarDescriptionSection(sidecar) : null;
  return section ? extractDescription(section, name) : null;
}
