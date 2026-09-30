/** Terminal review card for one workflow (shared by single-workflow inspection and review sessions). */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../src/core/registry.js';
import type { CatalogEntry } from '../../src/core/catalog.js';
import { buildGraph, graphSummary, summaryLine } from '../../src/graph/index.js';

const tty = process.stdout.isTTY && !process.env.NO_COLOR;
const b = (s: string) => (tty ? `\x1b[1m${s}\x1b[0m` : s);
const dim = (s: string) => (tty ? `\x1b[2m${s}\x1b[0m` : s);
const line = (k: string, v: unknown) => `${k.padEnd(17)} ${v === null || v === undefined || v === '' ? '—' : v}`;

export function localGraphLines(e: CatalogEntry): string[] {
  if (!e.library_path) return [line('graph', 'not available (catalog-only: JSON is referenced from its source, not redistributed)')];
  const p = join(ROOT, e.library_path);
  if (!existsSync(p)) return [line('graph', 'local JSON missing — run npm run build')];
  const g = buildGraph(JSON.parse(readFileSync(p, 'utf8').replace(/^﻿/, '')));
  const s = graphSummary(g);
  const out = [line('graph', summaryLine(s))];
  if (s.path) out.push(line(s.path.kind === 'linear' ? '  flow' : '  longest path', s.path.steps.join(' → ')));
  if (g.issues.unresolved) out.push(line('  warning', `${g.issues.unresolved} connection(s) do not resolve to node names (not drawn)`));
  if (s.unconnected) out.push(line('  unconnected', `${s.unconnected} of ${s.nodes} nodes`));
  return out;
}

export function pathsText(e: CatalogEntry): string {
  const out = [line('workflow json', e.library_path ? join(ROOT, e.library_path) : '— (catalog-only)')];
  if (e.library_path) out.push(line('  view', `less ${e.library_path}   ·   jq . ${e.library_path}`));
  out.push(line('source url', e.source.url));
  if (e.source.n8n_template_url) out.push(line('n8n template', e.source.n8n_template_url));
  out.push(line('site page', `http://localhost:4173/workflow/?id=${e.id}   (after: npm run web:build && npm run web:serve)`));
  return out.join('\n');
}

export function renderCard(e: CatalogEntry, curation: Partial<CatalogEntry['curation']> | undefined, position?: number, total?: number): string {
  const c = e.classification, m = e.metrics, s = e.source, d = e.discovery;
  const head = position ? dim(`Workflow ${position}/${total}  ·  ${e.id}`) : dim(e.id);
  const cur = curation && Object.keys(curation).length
    ? Object.entries(curation).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' · ')
    : 'no human decision yet';
  return [
    head,
    b(e.name),
    e.description ?? dim('(no description upstream)'),
    '',
    line('category', `${c.primary_category}${c.secondary_categories.length ? ` (+ ${c.secondary_categories.join(', ')})` : ''}`),
    line('complexity', `${c.complexity} · ${c.complexity_score}/100`),
    line('discovery', `${d.score}/100  ${dim('machine inspection priority — not quality')}`),
    line('  signals', d.signals.join(', ')),
    line('  cautions', d.cautions.join(', ')),
    line('integrations', e.integrations.join(', ')),
    line('architecture', c.architecture.join(', ')),
    line('triggers', e.triggers.join(', ')),
    line('structure', `${m.nodes} nodes · ${m.connections} resolved connections${m.unresolved_connections ? ` (+${m.unresolved_connections} unresolved)` : ''} · near-duplicates: ${e.near_duplicate ? e.near_duplicate.count - 1 : 0}`),
    line('health', `${e.workflow_health.status} · ${e.importability_status} ${dim(`(static analysis of the ${e.workflow_health.basis === 'library-file' ? 'library file' : 'upstream file'}; not an execution test)`)}`),
    ...(e.workflow_health.issues.filter((i) => i.severity !== 'info').length ? [line('  issues', e.workflow_health.issues.filter((i) => i.severity !== 'info').map((i) => `${i.code}${i.count ? ` ×${i.count}` : ''}`).join(', '))] : []),
    ...localGraphLines(e),
    line('source', `${s.source_id} (${s.repository ?? 'local'})`),
    line('source url', s.url),
    line('licence', `${s.license ?? 'unknown'} · ${s.license_status}`),
    line('availability', s.redistributable ? 'downloadable JSON in this library' : 'catalog-only (source link)'),
    line('synthetic', s.synthetic ? 'YES' : 'no'),
    line('human curation', cur),
  ].join('\n');
}
