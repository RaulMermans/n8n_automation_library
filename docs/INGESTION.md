# Ingestion

The whole pipeline is local: Node ≥ 20, no database, no services, no API keys.

```bash
npm install
npm run fetch-sources        # clone every enabled git source at its pinned commit → workflows/raw/<id>/ (gitignored)
npm run ingest -- --all      # discover → validate → hash, per source → sources/manifests/<id>.jsonl
npm run build                # dedupe → classify → discovery → library, shards, search index, manifest, stats, queues, reports
npm run validate             # schema + invariants over the whole catalog and every library file
npm test
```

`npm run pipeline` runs ingest (all), build and validate in sequence.

## Stages

| Stage | Command | Reads | Writes |
|---|---|---|---|
| fetch | `fetch-sources` | `sources/registry.yaml` | `workflows/raw/<id>/` |
| discover | `ingest` | raw tree, registry `include`/`exclude` globs | — |
| validate | `ingest` | each file | `status` per file |
| hash | `ingest` | each valid file | `raw_sha256`, `content_hash`, `logic_hash` |
| deduplicate | `build` | manifests | canonical groups |
| classify | `build` | representative file per group (+ sidecar README) | classification |
| near-duplicates + discovery | `build` | all entries | `discovery`, `near_duplicate` |
| catalog | `build` | everything above | `workflows/library/`, `catalog/`, `curation/queues/`, `reports/` |

Ingestion is **incremental and idempotent**: a file whose bytes and commit are unchanged keeps its existing manifest record,
including its original `ingested_at`. Re-running ingest + build on the same inputs produces byte-identical outputs.
Each ingest run is appended to `sources/manifests/_runs.jsonl` (the only file that grows on every run).

## Validation statuses

| Status | Meaning |
|---|---|
| `valid` | JSON object with a `nodes` array (every node has a string `type`) and a `connections` object, ≥ 1 non-sticky node |
| `invalid_json` | does not parse |
| `not_n8n_workflow` | parses, but lacks the shape above |
| `empty_workflow` | only sticky notes |

Invalid files stay in the manifest (with a `reason`) so they are counted and never silently dropped.

## Adding a manual dump

1. Add an entry to `sources/registry.yaml` (copy the `example-local-dump` block):

   ```yaml
   - id: my-dump
     kind: local
     enabled: true
     priority: 100            # lower wins when choosing which copy of a duplicate represents it
     include: ["**/*.json"]
     exclude: []
     license:
       spdx: null             # e.g. MIT
       status: unknown        # declared | unclear | unknown
       redistribute: false    # only true once you've checked the license allows it
       notes: Where it came from
   ```

2. Ingest and rebuild:

   ```bash
   npm run ingest -- --source ./path/to/dump --source-id my-dump
   npm run build && npm run validate
   ```

   `--source` copies the dump into `workflows/raw/my-dump/` so every source is laid out the same way.
   An unknown `--source-id` fails with a ready-to-paste registry stub.

For a new **git** source, add a `kind: git` entry with `url` and a pinned `commit`, then
`npm run fetch-sources -- --source-id <id> && npm run ingest -- --source-id <id> && npm run build`.

To update a git source, change its pinned `commit`, fetch, ingest, build. Files that changed get a new `ingested_at`.

## Performance

Files are streamed one at a time; only compact manifest records (~500 B each) are held in memory. On the current corpus
(48,107 files, ~800 MB) ingest takes ~20 s cold / ~3 s warm and build takes ~25 s. Progress is printed every 2,000 files
(ingest) and 2,500 workflows (build).

## Description extraction

Version `EXTRACTION_VERSION` in `src/core/naming.ts` (current **1.1.0**, Sprint 3). Deterministic, never generated:

1. workflow JSON `description` / `meta.description`, then the sidecar README's `## Description` section, up to the
   generated "Nodes Used" / "Import" footer;
2. headings, images, rules, code, quotes/notes, table rows and link-only lines are dropped; a ```markdown fence is unwrapped;
3. placeholders are rejected: headline-only text such as "Detailed n8n Workflow Description", short label lines such as
   "Workflow Overview", text equal to the workflow name, and an aggregator's generated boilerplate
   ("Automated workflow: X. This workflow processes data and performs automated tasks.");
4. the first paragraph of ≥ 8 words is taken, continuing into following paragraphs up to about 200 chars (400 max). A
   shorter plain line is used only when nothing longer exists. Otherwise the description is left empty.

Regression fixtures: `tests/fixtures/readmes/`, `tests/descriptions.test.ts`.
