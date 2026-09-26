/**
 * npm run curate -- <wf_id>                              inspect a workflow
 * npm run curate -- <wf_id> --status recommended         set human curation (writes curation/curation.json only)
 *   --status <featured|recommended|reference|experimental|archived|none>
 *   --quality <0-10|none>   --featured | --no-featured   --why "<text>"   --notes "<text>"   --clear
 * npm run curate -- --next <queue>                       show the next uncurated candidate from a queue
 *
 * This is the ONLY code path that writes curation/curation.json, and only on explicit flags.
 * Run `npm run build` afterwards to propagate decisions into shards, index and queues.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { ROOT } from '../../src/core/registry.js';
import { readEntry, shardPath } from '../../src/core/shards.js';
import { emptyCuration, type CatalogEntry, type CurationStatus } from '../../src/core/catalog.js';
import { applyCurationEdit, type CurationEdit } from '../../src/core/curation.js';

const CURATION_PATH = join(ROOT, 'curation/curation.json');
const STATUSES = ['featured', 'recommended', 'reference', 'experimental', 'archived'];

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    status: { type: 'string' }, quality: { type: 'string' }, featured: { type: 'boolean' }, 'no-featured': { type: 'boolean' },
    why: { type: 'string' }, notes: { type: 'string' }, clear: { type: 'boolean' }, next: { type: 'string' },
  },
});

function loadFile() {
  return existsSync(CURATION_PATH) ? JSON.parse(readFileSync(CURATION_PATH, 'utf8')) : { workflows: {} };
}

if (values.next) {
  const qp = join(ROOT, 'curation/queues', `${values.next}.json`);
  if (!existsSync(qp)) { console.error(`No queue "${values.next}".`); process.exit(1); }
  const decided = loadFile().workflows ?? {};
  const next = JSON.parse(readFileSync(qp, 'utf8')).candidates.find((c: { id: string }) => !decided[c.id]);
  if (!next) { console.log('Queue exhausted (every candidate has a curation entry).'); process.exit(0); }
  positionals[0] = next.id;
  console.log(`Next in ${values.next}: rank ${next.rank}\n`);
}

const id = positionals[0];
if (!id || !/^wf_[0-9a-f]{16}$/.test(id)) {
  console.error('Usage: npm run curate -- <wf_id> [--status s] [--quality n] [--featured|--no-featured] [--why t] [--notes t] [--clear]\n       npm run curate -- --next <queue>');
  process.exit(1);
}
const e = readEntry(id);
if (!e) { console.error(`Unknown workflow ${id} (looked in ${shardPath(id)}).`); process.exit(1); }

// ---------- optional edit ----------
const edit: CurationEdit = {};
if (values.clear) edit.clear = true;
if (values.status !== undefined) {
  if (values.status !== 'none' && !STATUSES.includes(values.status)) { console.error(`--status must be one of ${STATUSES.join(', ')}, none`); process.exit(1); }
  edit.status = values.status === 'none' ? null : (values.status as CurationStatus);
}
if (values.quality !== undefined) {
  const q = values.quality === 'none' ? null : Number(values.quality);
  if (q !== null && !(Number.isFinite(q) && q >= 0 && q <= 10)) { console.error('--quality must be 0–10 or none'); process.exit(1); }
  edit.quality_score = q;
}
if (values.featured) edit.featured = true;
if (values['no-featured']) edit.featured = false;
if (values.why !== undefined) edit.why_saved = values.why || null;
if (values.notes !== undefined) edit.notes = values.notes || null;

let curation: CatalogEntry['curation'] = e.curation;
if (Object.keys(edit).length) {
  const file = loadFile();
  file.workflows = applyCurationEdit(file.workflows ?? {}, id, edit);
  writeFileSync(CURATION_PATH, JSON.stringify(file, null, 2) + '\n');
  curation = { ...emptyCuration(), ...(file.workflows[id] ?? {}) };
  console.log('✓ curation/curation.json updated — run `npm run build` to propagate.\n');
}

// ---------- display ----------
const c = e.classification, m = e.metrics, s = e.source, d = e.discovery, nd = e.near_duplicate;
const line = (k: string, v: unknown) => console.log(`${k.padEnd(18)} ${v === null || v === undefined || v === '' ? '—' : v}`);
console.log(`${e.name}\n${'─'.repeat(Math.min(80, e.name.length))}`);
if (e.description) console.log(e.description + '\n');
line('id', e.id);
line('category', `${c.primary_category}${c.secondary_categories.length ? ` (+ ${c.secondary_categories.join(', ')})` : ''}`);
line('complexity', `${c.complexity} · ${c.complexity_score}/100 (structural ${c.complexity_breakdown.structural}, integration ${c.complexity_breakdown.integration}, logic ${c.complexity_breakdown.logic}, architecture ${c.complexity_breakdown.architecture})`);
line('discovery', `${d.score}/100  (machine inspection priority — not a quality score)`);
line('  signals', d.signals.join(', '));
line('  cautions', d.cautions.join(', '));
line('integrations', e.integrations.join(', '));
line('architecture', c.architecture.join(', '));
line('triggers', e.triggers.join(', '));
line('metrics', `${m.nodes} nodes · ${m.connections} connections · ${m.branches} branches · ${m.triggers} triggers · ${m.ai_nodes} AI · ${m.code_nodes} code · ${m.http_nodes} HTTP · ${m.subworkflow_nodes} sub-workflow · ${m.sticky_notes} notes`);
line('tags', c.tags.join(', '));
line('source', `${s.source_id} (${s.repository ?? 'local'}) @ ${s.commit?.slice(0, 10) ?? '—'}`);
line('source path', s.path);
line('source url', s.url);
line('n8n template', s.n8n_template_url);
line('license', `${s.license ?? 'unknown'} · status ${s.license_status}${s.upstream_license ? ` · upstream ${s.upstream_license}` : ''}`);
line('synthetic', s.synthetic ? 'YES (machine-generated upstream)' : 'no');
line('redistributable', s.redistributable ? 'yes' : 'no — catalog only');
line('workflow json', e.library_path ?? '— (not redistributed; use source url)');
line('exact duplicates', e.provenance.duplicate_count ? `${e.provenance.duplicate_count}: ${e.provenance.duplicate_sources.map((x) => `${x.source_id}:${x.path}`).slice(0, 3).join('; ')}${e.provenance.duplicate_count > 3 ? ' …' : ''}` : 'none');
line('near-duplicates', nd ? `${nd.group_id} · ${nd.count} variants · ${nd.is_representative ? 'THIS is the representative' : `representative ${nd.representative_id}`} · others: ${nd.variant_ids.join(', ')}` : 'none');
console.log('\nHuman curation');
line('  status', curation.status);
line('  quality_score', curation.quality_score);
line('  featured', curation.featured);
line('  why_saved', curation.why_saved);
line('  notes', curation.notes);
