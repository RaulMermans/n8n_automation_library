# n8n Automation Library

A structured, deduplicated and deterministically classified library of n8n workflows collected from open-source repositories.

Every workflow keeps its **original JSON untouched**, its **full provenance** (repository, commit, path, license), and a
layer of **machine-generated metadata**: category, complexity, integrations, triggers, architecture patterns, tags and
structural metrics. Human curation lives in a separate layer that the pipeline never writes to.

## Current stage: dataset + classification infrastructure

| | |
|---|---|
| Source files discovered | **48,107** from 4 repositories |
| Valid n8n workflows | **48,099** (8 malformed JSON) |
| Unique canonical workflows | **25,018** after exact deduplication (23,081 duplicates consolidated) |
| JSON redistributed in `workflows/library/` | **14,482** (license declared) |
| Cataloged only, linked upstream | **10,536** (license unclear, see [Licensing](#licensing)) |
| Distinct integrations detected | **520** |

Full numbers are in [`catalog/stats.json`](catalog/stats.json).

## What's in the repo

```text
catalog/workflows.json     every canonical workflow + metadata (the dataset)
catalog/stats.json         aggregate statistics
workflows/library/         canonical workflow JSON, byte-identical to upstream (redistributable sources only)
sources/registry.yaml      where workflows come from: pinned commits, globs, license policy
sources/manifests/         one record per upstream file (provenance, validity, hashes)
sources/licenses/          upstream license texts
curation/curation.json     human curation (featured / recommended / reference / experimental / archived)
schemas/                   JSON Schema for a catalog entry
src/ scripts/ tests/       the local TypeScript pipeline
docs/                      TAXONOMY · INGESTION · ARCHITECTURE
```

## Quick start

```bash
npm install
npm run fetch-sources      # clone sources at pinned commits into workflows/raw/ (gitignored)
npm run ingest -- --all    # discover → validate → hash
npm run build              # deduplicate → classify → library + catalog
npm run validate           # schema + integrity checks
npm test
```

Add your own dump:

```bash
# 1. add a `kind: local` entry to sources/registry.yaml (see docs/INGESTION.md)
npm run ingest -- --source ./my-workflows --source-id my-workflows
npm run build
```

No database, no cloud, no API keys, no LLM. The pipeline takes about a minute on the full corpus and is deterministic:
running it twice gives byte-identical output.

## A catalog entry

```jsonc
{
  "id": "wf_3f9c…",                         // content-addressed, stable
  "name": "…", "name_origin": "workflow", "description": "…",
  "source": { "source_id": "zie619", "repository": "Zie619/n8n-workflows", "path": "…", "url": "…/blob/<commit>/…",
              "commit": "…", "license": "MIT", "license_status": "declared", "redistributable": true, "synthetic": false, … },
  "library_path": "workflows/library/3f/wf_3f9c….json",
  "classification": {
    "primary_category": "content-media", "secondary_categories": ["ai-agents"],
    "complexity": "advanced", "complexity_score": 47,
    "complexity_breakdown": { "structural": 12, "integration": 15, "logic": 3, "architecture": 17 },
    "architecture": ["ai-agent", "llm", "tool-calling", "scheduled-automation"],
    "tags": ["ai-agent", "openai", "scheduled", "youtube", …], "category_scores": { … }, "classifier_version": "1.0.0"
  },
  "integrations": ["OpenAI", "Slack", "YouTube"], "triggers": ["schedule"],
  "metrics": { "nodes": 31, "connections": 37, "branches": 2, "ai_nodes": 4, "code_nodes": 1, "http_nodes": 2, … },
  "provenance": { "content_hash": "…", "logic_hash": "…", "duplicate_count": 1, "duplicate_sources": [{ "source_id": "…", "path": "…" }] },
  "curation": { "status": null, "quality_score": null, "featured": false, "why_saved": null, "notes": null }
}
```

Formal definition: [`schemas/workflow-metadata.schema.json`](schemas/workflow-metadata.schema.json).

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
| Ker102 `workflows/external/` | unclear (re-processed third-party dataset, no license shipped) | catalog only |
| ScraperNode/awesome-n8n-templates | MIT repo, but templates stated to belong to their creators | catalog only |

The license for this repository's own tooling has not been chosen yet.

## Long-term direction

```text
Curated workflow corpus          ← this sprint
        ↓
Interactive web library          (not implemented)
        ↓
Advanced search                  (not implemented)
        ↓
Workflow similarity              (not implemented; logic_hash is the first hook)
        ↓
Automation intelligence          (not implemented)
```

Only the first layer exists today. There is no web UI, database, embeddings, semantic search, automated source monitoring,
or LLM-based classification.
