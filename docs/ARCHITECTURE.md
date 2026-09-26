# Architecture

## Three concepts, never collapsed

```text
SOURCE WORKFLOW        one file in one upstream at one commit            sources/manifests/<id>.jsonl
      │                (path, raw bytes hash, validity, ingested_at)     workflows/raw/<id>/… (gitignored)
      ▼
CANONICAL WORKFLOW     one entry per distinct content_hash               workflows/library/<xx>/<id>.json
      │                byte-identical copy of a representative file      (redistributable sources only)
      ▼
CLASSIFICATION         our metadata about the canonical workflow         catalog/workflows.json
                       (+ a separate human CURATION layer)               curation/curation.json
```

## Layout

```text
sources/
  registry.yaml            declares sources, pinned commits, globs, license policy (per source and per subset)
  licenses/                verbatim upstream LICENSE files (+ ker102-upstream/ for its imported subsets)
  manifests/<id>.jsonl     SOURCE WORKFLOW records, sorted by path (+ _runs.jsonl run log)
workflows/
  raw/                     upstream checkouts / manual dumps (gitignored, reproducible from registry)
  library/<xx>/<id>.json   canonical workflow JSON, byte-identical to the chosen source file
catalog/
  workflows.json           all canonical workflows + classification + provenance + curation
  stats.json               aggregate statistics
curation/curation.json     human-only fields, keyed by workflow id
schemas/workflow-metadata.schema.json   JSON Schema for one catalog entry
src/core/                  hashing, validation, registry, manifests, naming, catalog checks
src/classifier/            vocabulary → features → taxonomy (pure functions)
scripts/ingest|classify|validate/   CLI entry points
tests/                     fixtures + vitest suites
```

## Key decisions

**Source JSON is never modified.** Validation parses without mutating; library files are `copyFileSync` copies. All metadata
lives in the catalog.

**Hashing** (`src/core/hash.ts`)

* `raw_sha256`: sha256 of the file bytes (manifest only). Detects any change to a source file.
* `content_hash`: sha256 of canonical JSON (recursively sorted keys, no whitespace; array order preserved). This is the
  **exact-duplicate key**, so only formatting and key order are ignored.
* `logic_hash`: sha256 of the executable logic only (sticky notes dropped; node ids/positions/credentials/webhookIds dropped;
  nodes sorted by name; top-level export metadata such as `id`, `meta`, `pinData`, `versionId`, `name` dropped).
  It is recorded but **not** used to merge anything. It is the extension point for near-duplicate/similarity work.
  Currently 8,366 canonical workflows share a logic hash with at least one other (3,310 groups), mostly because one
  upstream (Ker102) rewrote the `meta` block of the files it imported.

**Workflow id** = `wf_` + first 16 hex chars of `content_hash`: stable, content-addressed, and independent of which source is
ingested first. The build aborts on a (so far theoretical) id collision.

**Representative selection** for a duplicate group, deterministic: redistributable copies first → registry `priority`
(lower wins) → source id → path. So a workflow present in both an unclear-license and a clear-license source is
published from the clear one.

**Licensing is policy, not code.** `registry.yaml` declares, per source and per path-prefix subset, `license_status`
(`declared` / `unclear` / `unknown`) and `redistribute`. Non-redistributable workflows are fully classified and cataloged with
upstream URLs, but their JSON is never copied into `workflows/library/`.

**Determinism.** The catalog contains no build timestamps; entries are sorted by id; integrations/tags/triggers are
sorted; `ingested_at` comes from the manifest and only changes when a file's bytes change. Re-running the pipeline yields
byte-identical `catalog/` and `workflows/library/`.

**Machine vs human.** `classification.*` is always regenerated. `curation.*` is only ever copied from
`curation/curation.json` (defaults: nulls / `featured: false`), and `npm run validate` rejects curation for unknown ids.

## Extension points

| Future capability | Hook |
|---|---|
| Near-duplicate / semantic similarity | `provenance.logic_hash` today; add an embeddings stage after `build` that writes a separate `catalog/similarity.*` file |
| New sources | registry entry + `ingest` (git or local) |
| Classifier improvements | `src/classifier/*`, bump `CLASSIFIER_VERSION` |
| Web UI / search | consume `catalog/workflows.json` (stable, schema-versioned) and `workflows/library/` |
| Human curation | edit `curation/curation.json`, rebuild |

## Known limits

* `catalog/workflows.json` is ~56 MB (minified): above GitHub's 50 MB warning, below its 100 MB limit. A UI should not load
  it directly; next sprint should emit a compact search index and/or shard by category (see README).
* Category rules are heuristic. ~15 % of non-synthetic workflows land in `other`, mostly generically named files with
  a single integration (e.g. "Set Workflow", "Stickynote Workflow" in Zie619).
