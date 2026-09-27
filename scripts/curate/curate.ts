/**
 * Human curation CLI. The ONLY code that writes curation/curation.json, and only on explicit human input.
 *
 *   npm run curate -- <wf_id>                                inspect one workflow
 *   npm run curate -- <wf_id> --status recommended …         record a decision non-interactively
 *       --status <featured|recommended|reference|experimental|archived|none>  --quality <0-10|none>
 *       --featured | --no-featured   --why "<text>"   --notes "<text>"   --clear
 *   npm run curate -- --pack                                 review session over curation/review-pack.json
 *   npm run curate -- --queue <name>                         review session over curation/queues/<name>.json
 *       [--all] include already-decided · [--from <n>] start position
 *   npm run curate -- --next <queue>                         show the next undecided candidate
 *
 * Run `npm run build` afterwards to propagate decisions into shards, index, queues and reports.
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline';
import { ROOT } from '../../src/core/registry.js';
import { readEntry, shardPath } from '../../src/core/shards.js';
import { type CurationStatus } from '../../src/core/catalog.js';
import { applyCurationEdit, type CurationEdit } from '../../src/core/curation.js';
import { runReviewSession } from '../../src/core/review-session.js';
import { renderCard, pathsText } from './card.js';

const CURATION_PATH = join(ROOT, 'curation/curation.json');
const STATUSES = ['featured', 'recommended', 'reference', 'experimental', 'archived'];

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    status: { type: 'string' }, quality: { type: 'string' }, featured: { type: 'boolean' }, 'no-featured': { type: 'boolean' },
    why: { type: 'string' }, notes: { type: 'string' }, clear: { type: 'boolean' }, next: { type: 'string' },
    queue: { type: 'string' }, pack: { type: 'boolean' }, all: { type: 'boolean' }, from: { type: 'string' },
  },
});

const HEADER = '$comment';
function loadFile(): { [HEADER]?: string; workflows: Record<string, any> } {
  return existsSync(CURATION_PATH) ? JSON.parse(readFileSync(CURATION_PATH, 'utf8')) : { workflows: {} };
}
function saveMap(map: Record<string, any>) {
  const file = loadFile();
  file.workflows = map;
  writeFileSync(CURATION_PATH, JSON.stringify(file, null, 2) + '\n');
}

// ---------- review sessions ----------
if (values.queue || values.pack) {
  const file = values.pack ? join(ROOT, 'curation/review-pack.json') : join(ROOT, 'curation/queues', `${values.queue}.json`);
  if (!existsSync(file)) {
    const available = existsSync(join(ROOT, 'curation/queues')) ? readdirSync(join(ROOT, 'curation/queues')).map((f) => f.replace(/\.json$/, '')).join(', ') : '';
    console.error(`No ${values.pack ? 'review pack' : `queue "${values.queue}"`}. ${available ? `Available queues: ${available}` : 'Run npm run build first.'}`);
    process.exit(1);
  }
  const ids: string[] = JSON.parse(readFileSync(file, 'utf8')).candidates.map((c: { id: string }) => c.id);
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
  const lines: string[] = [];
  const waiters: ((l: string | null) => void)[] = [];
  let closed = false;
  rl.on('line', (l) => (waiters.length ? waiters.shift()!(l) : lines.push(l)));
  rl.on('close', () => { closed = true; while (waiters.length) waiters.shift()!(null); });
  const from = values.from ? Number(values.from) - 1 : undefined;
  await runReviewSession({
    ids,
    title: values.pack ? 'review pack (curation/review-pack.json)' : `queue ${values.queue}`,
    load: readEntry,
    render: renderCard,
    paths: pathsText,
    read: () => loadFile().workflows ?? {},
    persist: saveMap,
    includeDecided: values.all,
    startAt: from !== undefined && Number.isInteger(from) && from >= 0 ? from : undefined,
    io: {
      print: (t) => console.log(t),
      prompt: (q) => {
        process.stdout.write(q);
        if (lines.length) { const l = lines.shift()!; if (!process.stdin.isTTY) process.stdout.write(l + '\n'); return Promise.resolve(l); }
        if (closed) return Promise.resolve(null);
        return new Promise((res) => waiters.push((l) => { if (l !== null && !process.stdin.isTTY) process.stdout.write(l + '\n'); res(l); }));
      },
    },
  });
  rl.close();
  process.exit(0);
}

// ---------- single workflow ----------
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
  console.error('Usage: npm run curate -- <wf_id> [--status s] [--quality n] [--featured|--no-featured] [--why t] [--notes t] [--clear]\n       npm run curate -- --pack | --queue <name> [--all] [--from n]\n       npm run curate -- --next <queue>');
  process.exit(1);
}
const e = readEntry(id);
if (!e) { console.error(`Unknown workflow ${id} (looked in ${shardPath(id)}).`); process.exit(1); }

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

let current = loadFile().workflows?.[id];
if (Object.keys(edit).length) {
  const map = applyCurationEdit(loadFile().workflows ?? {}, id, edit);
  saveMap(map);
  current = map[id];
  console.log('✓ curation/curation.json updated — run `npm run build` to propagate.\n');
}
console.log(renderCard(e, current));
console.log('\n' + pathsText(e));
