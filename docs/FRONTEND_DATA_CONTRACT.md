# Frontend data contract

> Implemented by the static site in [`web/`](../web/README.md) (Sprint 3). Deviations from the suggestions below are noted inline.

How a future **static** frontend (any framework, no backend, no database) consumes this repository. Every path below is
relative to the repository root and can be served as-is, e.g. from GitHub Pages, a CDN, or `raw.githubusercontent.com`.

Contract version: `catalog/manifest.json → schema_version` (entries) and `search_index_version` (index). Additive
changes bump the minor version; renames or removals bump the major version.

## Files

| File | Size (current) | Load when | Purpose |
|---|---|---|---|
| `catalog/manifest.json` | ~10 KB | app start | versions, counts, path templates, sources, vocabularies/labels |
| `catalog/search-index.json` | ~22 MB raw · ~2.6 MB gzip | app start (or first search) | one compact record per workflow: browse, filter, sort, search |
| `catalog/workflows/{shard}.json` | ≤ ~300 KB each, 256 files | detail page | full metadata for ~100 workflows |
| `workflows/library/{shard}/{id}.json` | per workflow | JSON preview / copy / download | the original workflow JSON, byte-identical to upstream (redistributable only) |
| `catalog/stats.json` | ~20 KB | optional | facet counts, distributions |
| `catalog/curated.json` | small | home page | human-curated workflows only (Featured / recommendations). Never machine-ranked |
| `curation/queues/*.json` | ~50–120 KB | home "High signal" rows | machine-ranked review candidates |

Schemas: `schemas/search-index.schema.json`, `schemas/workflow-metadata.schema.json`.

## 1. Load the compact search index

```ts
const manifest = await (await fetch('catalog/manifest.json')).json();
const { workflows: index } = await (await fetch(manifest.files.search_index)).json();
```

Each record (see the schema for full types):

```jsonc
{
  "id": "wf_3cd3d3c529196535",
  "name": "…", "description": "… (≤160 chars)",
  "primary_category": "rag-knowledge", "secondary_categories": ["ai-agents"],
  "complexity": "expert", "complexity_score": 76,
  "discovery_score": 84, "discovery_signals": ["agentic", "rag-system"], "discovery_cautions": ["catalog-only"],
  "integrations": ["Anthropic", "Google Drive"], "architecture": ["ai-agent", "rag"], "triggers": ["chat"],
  "tags": ["knowledge-base"],                        // topic tags only
  "source_id": "scrapernode", "license_status": "unclear",
  "synthetic": false, "redistributable": false,
  "near_duplicate_group_id": null, "near_duplicate_count": 0, "near_duplicate_representative": true,
  "curation_status": null, "featured": false,
  "search_text": "build all source knowledge assistant … rag knowledge ai agents internal wiki",
  "health": "healthy",                              // index 1.1.0: healthy · degraded · disconnected · broken · unknown
  "importability": "likely-importable"              // likely-importable · structurally-degraded · structurally-broken · reference-showcase · unknown
}
```

Serve it with gzip/brotli (GitHub Pages and most CDNs do this automatically). If load time matters later, the index can
be fetched lazily or split by category without changing the record shape.

### Browse · filter · sort

All filters are plain field predicates:

| UI filter | Field(s) |
|---|---|
| category | `primary_category` (and optionally `secondary_categories`) |
| complexity | `complexity` / `complexity_score` |
| integration | `integrations` (display names; list + counts in `stats.json → by_integration`) |
| architecture | `architecture` |
| trigger | `triggers` |
| source | `source_id` (labels in `manifest.sources`) |
| synthetic | `synthetic` (**default suggestion: hide `true`**) |
| downloadable | `redistributable` |
| licence | `license_status` (`declared` · `unclear` · `unknown`) |
| collapse variants | `near_duplicate_representative === true` (**default suggestion: on**) |
| curated | `curation_status`, `featured` |
| structure | `importability` (labels: Likely importable · Minor structural issues · Structural issues · Reference workflow). Suggested: no default filter, plus an opt-in "hide workflows with structural issues" (`importability === 'likely-importable'`) |

Sorting: `discovery_score` (suggested default: "worth a look"), `complexity_score`, `name`. Label the discovery score as a
machine ranking, not a rating.

Category, trigger, architecture and signal labels come from `manifest.vocabularies`.

### Text search

Deterministic keyword search only (no embeddings). Suggested approach:

1. Tokenize the query exactly like `normalizeText` (`src/discovery/search-index.ts`): NFKD fold, lowercase, split on
   non-alphanumerics, drop 1-char tokens and stopwords.
2. Match each query token (prefix match) against, in priority order: `name` → `search_text` (folded name + category
   labels + upstream folder) → `integrations` → `tags`/`architecture` → `description`.
3. Rank by weighted field hits, then `discovery_score`.

   *Implemented in `web/src/lib/search.ts`: weights name 5 · integrations 3 · search_text 3 · tags/architecture/signals/triggers 2 · description 1. Every query token must match. A parity test keeps the tokenizer identical to the pipeline's.*

A client-side library (MiniSearch, FlexSearch, Fuse) can index these same fields directly from the loaded records.

## 2. Resolve a workflow to its full metadata

```ts
const shard = id.slice(3, 5);                                    // "wf_3cd3…" → "3c"
const path = manifest.files.shards.path_template.replace('{shard}', shard);
const entry = (await (await fetch(path)).json()).workflows[id];  // CatalogEntry, schemas/workflow-metadata.schema.json
```

Every id lives in exactly one shard, and all 256 shard files always exist (possibly empty). The mapping never changes,
because ids are content-addressed.

## 3. Locate the workflow JSON

```ts
if (entry.library_path) {
  const raw = await (await fetch(entry.library_path)).text();   // byte-identical to upstream
  // JSON preview: JSON.parse(raw) · Copy: navigator.clipboard.writeText(raw) · Download: Blob(raw) as `${entry.id}.json`
}
```

Serve the file bytes unmodified. Do not re-serialize them for Copy or Download.

## 4. Downloadable vs catalog-only

| `redistributable` | `library_path` | UI behaviour |
|---|---|---|
| `true` | `workflows/library/…` | preview, Copy JSON, Download JSON, plus attribution |
| `false` | `null` | **no** preview/copy/download. Show "View on source" linking `source.url` (and `source.n8n_template_url` when present), with the reason from `source.license_status` |

Catalog-only workflows are still fully browsable (metadata, classification, discovery).

## 5. Upstream links and attribution

Show on every detail page:

* **Source**: `source.repository` → `https://github.com/{repository}`, and the exact file `source.url` (pinned to `source.commit`)
* **Original template** (when known): `source.n8n_template_url`
* **Licence**: `source.license` + `source.license_status`, and `source.upstream_license` when present. The licence text
  path is `manifest.sources[i].license_file`.
* **Synthetic** badge when `source.synthetic`
* CC-BY sources (currently `enescingoz`) **require** visible attribution. See `NOTICE.md`.

Exact duplicates found elsewhere are in `provenance.duplicate_sources` (`{source_id, path}`). Build their URLs with
the matching `manifest.sources` item's `file_url_template.replace('{path}', path)`.

## 6. Near-duplicate variants

* The index marks `near_duplicate_group_id`, `near_duplicate_count` (0 = none) and `near_duplicate_representative`.
* List views should show one record per group by default. When a filter such as "downloadable" excludes the
  representative, show the best matching copy instead, so the group does not vanish.
* Detail page: `entry.near_duplicate.variant_ids` lists the other members. Each resolves like any other id (step 2).
  Variants share logic (or nodes and settings) but may differ in structure, name, source, licence or synthetic status.

## Guarantees

* Deterministic: an unchanged corpus gives byte-identical files (safe to cache by content hash).
* `id`s are stable across rebuilds and never reused for different content.
* Index ⇄ shard consistency, shard membership, library file hashes and curation integrity are checked by `npm run validate`.
* Machine fields (`classification`, `discovery`, `workflow_health`) never alter `curation`.
* `workflow_health` follows the documented rules, agrees with `metrics`, and (for library files) equals a fresh analysis of the file (validated).

## 7. Structural health (schema 2.0.0)

Each full record carries `workflow_health` and `importability_status` (docs/WORKFLOW_HEALTH.md):

```jsonc
"metrics": { "connections": 31, "raw_connections": 39, "unresolved_connections": 8, "branches": 2, … },   // connections = RESOLVED
"workflow_health": {
  "status": "degraded", "score": 79, "basis": "library-file",          // or "upstream-snapshot" for catalog-only
  "issues": [{ "code": "unresolved-connections", "severity": "warning", "count": 8 }],
  "metrics": { "nodes": 24, "raw_connections": 39, "resolved_connections": 31, "unresolved_connections": 8, "repeated_connections": 0,
               "unresolved_by_cause": { "missing-target": 8 }, "branches": 2, "connected_nodes": 21, "disconnected_nodes": 3,
               "connected_components": 1, "largest_component": 21, "trigger_connected_nodes": 21, "triggers": 1,
               "duplicate_node_names": 0, "ambiguous_connections": 0, "malformed": 0, "node_type_mismatches": 0 },
  "version": "1.0.0"
},
"importability_status": "structurally-degraded"
```

**Breaking change in 2.0.0:** `metrics.connections` now counts resolved connections, and `metrics.branches` is derived from
resolved `main` connections. The old raw count is `metrics.raw_connections`.

UI guidance:

* Always pair a status with "static analysis of the JSON; does not guarantee successful execution in n8n".
* For `basis: "upstream-snapshot"` (catalog-only), present it as catalog metadata, not a locally validated file.
* Keep downloads available and put the warning next to them. `curated.json` records carry `importability`, so
  featured workflows can show "Featured" alongside "Structural issues".

## 8. Workflow graphs

The Graph view and the "How it works" summary are built in the browser from the same `library_path` JSON used for
download, with the shared `src/graph/` module (see `docs/GRAPH.md`). Nothing extra is generated, and catalog-only workflows
are never fetched. The detail page state is `?id=<id>&view=overview|graph|json` (default: overview).
