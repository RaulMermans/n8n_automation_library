/**
 * Sequential human review session (pure logic + injectable I/O, so it is testable without a terminal).
 * Only explicit human commands change curation; the session writes through `persist` after every decision.
 */
import { applyCurationEdit, type CurationEdit } from './curation.js';
import type { CatalogEntry } from './catalog.js';

type CurationMap = Record<string, Partial<CatalogEntry['curation']>>;

export type Command =
  | { kind: 'decide'; edit: CurationEdit; label: string }
  | { kind: 'annotate'; edit: CurationEdit; label: string }
  | { kind: 'move'; delta: number; label: string }
  | { kind: 'goto'; index: number }
  | { kind: 'open' } | { kind: 'help' } | { kind: 'quit' }
  | { kind: 'invalid'; message: string };

export const SESSION_HELP = [
  'Decide (saves, then moves on):  f featured · r recommended · e reference · x experimental · a archive',
  'Annotate (saves, stays):        score <0-10> · why <text> · note <text> · clear',
  'Navigate:                       s skip · n next · p previous · g <n> go to · o open paths · ? help · q quit',
].join('\n');

const DECISIONS: Record<string, { edit: CurationEdit; label: string }> = {
  f: { edit: { status: 'featured', featured: true }, label: 'featured' },
  featured: { edit: { status: 'featured', featured: true }, label: 'featured' },
  r: { edit: { status: 'recommended', featured: false }, label: 'recommended' },
  recommended: { edit: { status: 'recommended', featured: false }, label: 'recommended' },
  e: { edit: { status: 'reference', featured: false }, label: 'reference' },
  reference: { edit: { status: 'reference', featured: false }, label: 'reference' },
  x: { edit: { status: 'experimental', featured: false }, label: 'experimental' },
  experimental: { edit: { status: 'experimental', featured: false }, label: 'experimental' },
  a: { edit: { status: 'archived', featured: false }, label: 'archived' },
  archive: { edit: { status: 'archived', featured: false }, label: 'archived' },
};

export function parseCommand(line: string): Command {
  const raw = line.trim();
  const [head, ...rest] = raw.split(/\s+/);
  const cmd = (head ?? '').toLowerCase();
  const arg = raw.slice(head?.length ?? 0).trim();
  if (DECISIONS[cmd] && !arg) return { kind: 'decide', ...DECISIONS[cmd] };
  switch (cmd) {
    case '': case 'n': case 'next': return { kind: 'move', delta: 1, label: 'next' };
    case 's': case 'skip': return { kind: 'move', delta: 1, label: 'skipped' };
    case 'p': case 'prev': case 'previous': return { kind: 'move', delta: -1, label: 'previous' };
    case 'q': case 'quit': case 'exit': return { kind: 'quit' };
    case 'o': case 'open': return { kind: 'open' };
    case '?': case 'h': case 'help': return { kind: 'help' };
    case 'clear': return { kind: 'annotate', edit: { clear: true }, label: 'cleared' };
    case 'g': case 'goto': {
      const n = Number(rest[0]);
      return Number.isInteger(n) && n > 0 ? { kind: 'goto', index: n - 1 } : { kind: 'invalid', message: 'Usage: g <position>' };
    }
    case 'score': case 'quality': {
      if (arg === 'none') return { kind: 'annotate', edit: { quality_score: null }, label: 'score cleared' };
      const n = Number(arg);
      return Number.isFinite(n) && n >= 0 && n <= 10 && arg !== '' ? { kind: 'annotate', edit: { quality_score: n }, label: `score ${n}` } : { kind: 'invalid', message: 'Usage: score <0-10> | score none' };
    }
    case 'why': return arg ? { kind: 'annotate', edit: { why_saved: arg.slice(0, 500) }, label: 'why saved' } : { kind: 'invalid', message: 'Usage: why <text>' };
    case 'note': case 'notes': return arg ? { kind: 'annotate', edit: { notes: arg.slice(0, 1000) }, label: 'note' } : { kind: 'invalid', message: 'Usage: note <text>' };
    default: return { kind: 'invalid', message: `Unknown command "${cmd}". Type ? for help.` };
  }
}

export interface SessionIO {
  /** returns null at end of input */
  prompt(question: string): Promise<string | null>;
  print(text: string): void;
}

export interface SessionOptions {
  ids: string[];
  title: string;
  load(id: string): CatalogEntry | null;
  render(entry: CatalogEntry, curation: Partial<CatalogEntry['curation']> | undefined, position: number, total: number): string;
  paths(entry: CatalogEntry): string;
  read(): CurationMap;
  persist(map: CurationMap): void;
  io: SessionIO;
  startAt?: number;
  includeDecided?: boolean;
}

export interface SessionResult { decisions: number; annotations: number; visited: number; quitAt: number }

export async function runReviewSession(o: SessionOptions): Promise<SessionResult> {
  const total = o.ids.length;
  const decided = (id: string) => !!o.read()[id];
  let i = o.startAt ?? (o.includeDecided ? 0 : Math.max(0, o.ids.findIndex((id) => !decided(id))));
  if (!o.includeDecided && o.startAt === undefined && o.ids.every(decided)) {
    o.io.print(`All ${total} workflows in ${o.title} already have a human decision. Use --all to revisit.`);
    return { decisions: 0, annotations: 0, visited: 0, quitAt: 0 };
  }
  const res: SessionResult = { decisions: 0, annotations: 0, visited: 0, quitAt: i };
  let shown = -1;
  o.io.print(`Review session: ${o.title} · ${total} workflows · ${o.ids.filter(decided).length} already decided\n${SESSION_HELP}`);

  while (i >= 0 && i < total) {
    const id = o.ids[i];
    const entry = o.load(id);
    if (!entry) { o.io.print(`(${i + 1}/${total}) ${id} is no longer in the catalog — skipping`); i++; continue; }
    if (shown !== i) { o.io.print('\n' + o.render(entry, o.read()[id], i + 1, total)); shown = i; res.visited++; }
    const line = await o.io.prompt(`[${i + 1}/${total}] decision> `);
    if (line === null) break;
    const cmd = parseCommand(line);
    switch (cmd.kind) {
      case 'decide':
      case 'annotate': {
        const next = applyCurationEdit(o.read(), id, cmd.edit);
        o.persist(next);
        o.io.print(`✓ ${cmd.label} saved to curation/curation.json`);
        if (cmd.kind === 'decide') { res.decisions++; i++; } else res.annotations++;
        break;
      }
      case 'move': if (cmd.label === 'skipped') o.io.print('↷ skipped'); i = Math.max(0, i + cmd.delta); if (cmd.delta < 0) shown = -1; break;
      case 'goto': if (cmd.index < total) { i = cmd.index; shown = -1; } else o.io.print(`Position must be 1–${total}`); break;
      case 'open': o.io.print(o.paths(entry)); break;
      case 'help': o.io.print(SESSION_HELP); break;
      case 'invalid': o.io.print(cmd.message); break;
      case 'quit': res.quitAt = i; o.io.print(`Stopped at ${i + 1}/${total}. ${res.decisions} decision(s) this session.`); return res;
    }
  }
  res.quitAt = i;
  o.io.print(`\nEnd of ${o.title}. ${res.decisions} decision(s) and ${res.annotations} annotation(s) this session. Run \`npm run build\` to propagate.`);
  return res;
}
