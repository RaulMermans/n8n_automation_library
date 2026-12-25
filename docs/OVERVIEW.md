# Overview: numbers, data model, direction

Background moved out of the README. Current figures always live in [`catalog/stats.json`](../catalog/stats.json).

## Full numbers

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
| Downloadable, non-synthetic, likely importable | **1,734** of 5,875: 4,114 Zie619/Ker102 files have connections rewritten or removed upstream ([`docs/WORKFLOW_HEALTH.md`](WORKFLOW_HEALTH.md)) |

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
Formal definition: [`schemas/workflow-metadata.schema.json`](../schemas/workflow-metadata.schema.json). Consuming it from a
static site: [`docs/FRONTEND_DATA_CONTRACT.md`](FRONTEND_DATA_CONTRACT.md). Scoring rules: [`docs/DISCOVERY.md`](DISCOVERY.md).

## Classification in one paragraph

Integrations are derived from node types by a generic rule, so new and community nodes are picked up automatically.
Triggers fall into 13 classes. 18 architecture flags (`ai-agent`, `rag`, `mcp`, `human-in-the-loop`, `scraping`, …) come
from explicit node and connection rules. Each of 20 categories is scored from independent evidence (service groups,
architecture, node types, triggers, capped keyword matches), yielding one primary and up to three secondary categories.
Complexity is a 0–100 score over structural, integration, logic and architecture dimensions, mapped to
beginner / intermediate / advanced / expert. Every rule and weight is documented in [`docs/TAXONOMY.md`](TAXONOMY.md).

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

Layers marked with a sprint exist today; the rest do not. There is no backend, database, embeddings, semantic search, automated source monitoring,
or LLM-based classification.
