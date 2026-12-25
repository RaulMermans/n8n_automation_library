# n8n Automation Library

A structured, deduplicated and deterministically classified library of n8n workflows collected from open-source repositories.

Every workflow keeps its **original JSON** (untouched, except for hard-coded credentials, which are redacted), its **full provenance** (repository, commit, path, license), and a
layer of **machine-generated metadata**: category, complexity, integrations, triggers, architecture patterns, tags and
structural metrics. Human curation lives in a separate layer that the pipeline never writes to.

## Current stage: workflow integrity, importability and metric truth (Sprint 5)

| | |
|---|---|
| Source files discovered | **60,435** from 8 repositories |
| Valid n8n workflows | **60,427** (8 malformed JSON) |
| Unique canonical workflows | **37,346** after exact deduplication (23,081 duplicates consolidated) |
| Distinct real workflows (default browse view) | **14,162**: generated files left out, copies folded together |
| Classified `other` | **3,117** (8.3 %) |
| JSON redistributed in `workflows/library/` | **14,619** (license declared) |
| Cataloged only, linked upstream | **22,727** (license unclear, see [Licensing](#licensing)) |
| Distinct integrations detected | **697** |
| Near-duplicate groups (never merged) | **9,905** covering 24,345 workflows |
| Human-review queues | **11** (top 100–250 candidates each) |
| Structural health (all canonical) | **32,852** likely importable · **317** minor issues · **4,154** structurally broken · **23** reference showcases |
| Downloadable, non-synthetic, likely importable | **1,734** of 5,875: 4,114 Zie619/Ker102 files have connections rewritten or removed upstream ([`docs/WORKFLOW_HEALTH.md`](docs/WORKFLOW_HEALTH.md)) |

Full numbers are in [`catalog/stats.json`](catalog/stats.json).

## What's in the repo

```text
catalog/manifest.json      entry point: versions, counts, path templates, sources, vocabularies
catalog/search-index.json  compact browse/filter/search record per workflow (36 MB raw · 4.3 MB gzip)
catalog/workflows/xx.json  FULL metadata, 256 shards keyed by id prefix (largest ≈ 590 KB)
catalog/stats.json         aggregate statistics
workflows/library/         canonical workflow JSON, byte-identical to upstream except redacted credentials (redistributable sources only)
curation/queues/           machine-ranked candidates for human review
reports/                   analyses: connection/source integrity, workflow-health index, other-analysis, graph quality, calibration
sources/registry.yaml      where workflows come from: pinned commits, globs, license policy
sources/manifests/         one record per upstream file (provenance, validity, hashes)
sources/licenses/          upstream license texts
curation/curation.json     human curation (featured / recommended / reference / experimental / archived) — edited via `npm run curate`
schemas/                   JSON Schema for a catalog entry
src/ scripts/ tests/       the local TypeScript pipeline
docs/                      TAXONOMY · DISCOVERY · WORKFLOW_HEALTH · GRAPH · FRONTEND_DATA_CONTRACT · INGESTION · ARCHITECTURE
web/                       static Next.js library (see web/README.md)
```

## Quick start

```bash
npm install
npm run fetch-sources      # clone sources at pinned commits into workflows/raw/ (gitignored)
npm run ingest -- --all    # discover → validate → hash
npm run build              # deduplicate → classify → library + catalog
npm run validate           # schema + integrity checks (incl. re-deriving workflow health from every library file)
npm run compare -- <ref>   # compare the current catalog with a committed one (complexity, discovery, queues, pack)
npm test

npm run web:install && npm run web:build && npm run web:serve  # static site on http://localhost:4173

npm run curate -- --pack                                      # review session over the 100-workflow calibration pack
npm run curate -- wf_… --status recommended --quality 8 --why "…"   # record a human decision
```

Add your own dump:

```bash
# 1. add a `kind: local` entry to sources/registry.yaml (see docs/INGESTION.md)
npm run ingest -- --source ./my-workflows --source-id my-workflows
npm run build
```

No database, no cloud, no API keys, no LLM. The pipeline takes about a minute on the full corpus and is deterministic:
running it twice gives byte-identical output.

## Five separate judgements

| | Question | Field | Written by |
|---|---|---|---|
| Classification | What is it, how does it work? | `classification` | deterministic classifier |
| Complexity | How technically complex is it? | `classification.complexity*` | deterministic classifier |
| Structure | Does the JSON hold together as an n8n workflow? | `workflow_health`, `importability_status` | static analysis, **never an execution test** |
| Discovery | How promising is it to inspect first? | `discovery` | deterministic score, **not quality** |
| Curation | Is it worth recommending? | `curation` | **humans only** |

A full entry (`catalog/workflows/<xx>.json`) holds source and licence provenance, classification, discovery
(score + signals + cautions), integrations, triggers, metrics, exact- and near-duplicate information, and curation.
Formal definition: [`schemas/workflow-metadata.schema.json`](schemas/workflow-metadata.schema.json). Consuming it from a
static site: [`docs/FRONTEND_DATA_CONTRACT.md`](docs/FRONTEND_DATA_CONTRACT.md). Scoring rules: [`docs/DISCOVERY.md`](docs/DISCOVERY.md).

## Classification in one paragraph

Integrations are derived from node types by a generic rule, so new and community nodes are picked up automatically.
Triggers fall into 13 classes. 18 architecture flags (`ai-agent`, `rag`, `mcp`, `human-in-the-loop`, `scraping`, …) come
from explicit node and connection rules. Each of 20 categories is scored from independent evidence (service groups,
architecture, node types, triggers, capped keyword matches), yielding one primary and up to three secondary categories.
Complexity is a 0–100 score over structural, integration, logic and architecture dimensions, mapped to
beginner / intermediate / advanced / expert. Every rule and weight is documented in [`docs/TAXONOMY.md`](docs/TAXONOMY.md).

## Licensing

Workflows are third-party material. This repository redistributes workflow JSON **only** where the source declares a license
that covers the files, and records that license on every entry. See [`NOTICE.md`](NOTICE.md) for attribution and the
per-source analysis. In short:

| Source | License | In library? |
|---|---|---|
| Zie619/n8n-workflows | MIT | yes |
| enescingoz/awesome-n8n-templates | CC-BY-4.0 (attribution required) | yes |
| Ker102/n8n-workflows-36k (most subsets) | Apache-2.0 + documented upstream MIT/Apache | yes |
| felix-sattler-easybits/n8n-workflows | MIT | yes |
| YuriCrystal/n8n-marketing-flows | MIT | yes |
| infranodus/n8n-infranodus-workflow-templates | MIT | yes |
| zengfr/n8n-workflow-all-templates | Apache-2.0 repo, but templates belong to their n8n.io creators | catalog only |
| Ker102 `workflows/external/` | unclear (re-processed third-party dataset, no license shipped) | catalog only |
| ScraperNode/awesome-n8n-templates | MIT repo, but templates stated to belong to their creators | catalog only |

The license for this repository's own tooling has not been chosen yet.

## Long-term direction

```text
Curated workflow corpus          ← Sprint 1
        ↓
Discovery index + curation       ← Sprint 2
        ↓
Interactive web library          ← Sprint 3 (static, read-only)
        ↓
Visual explorer + calibration    ← Sprint 4
        ↓
Workflow integrity & metric truth ← Sprint 5 (health, importability, graph-derived metrics)
        ↓
Advanced search                  (not implemented)
        ↓
Workflow similarity              (not implemented; logic_hash is the first hook)
        ↓
Automation intelligence          (not implemented)
```

Only the first three layers exist today. There is no backend, database, embeddings, semantic search, automated source monitoring,
or LLM-based classification.
