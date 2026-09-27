# Discovery score, signals, near-duplicates & review queues

Discovery version **1.1.0** (`src/discovery/`). Everything here is deterministic, local and machine-generated.

## Four separate concepts

| Concept | Question | Where | Who writes it |
|---|---|---|---|
| Classification | What is this workflow and how does it work? | `classification.*` | classifier |
| Complexity | How technically complex is it? | `classification.complexity*` | classifier |
| **Discovery** | **How promising is it to inspect first?** | `discovery.*` | this module |
| Curation | Is it actually worth recommending / featuring? | `curation.*` | **humans only** (`curation/curation.json`) |

The discovery score is **not** a quality score and never touches `curation.*`. A high score means the workflow has
characteristics that tend to correlate with reusable, sophisticated automation. A human still has to look.

## Formula

```text
discovery_score = clamp(0, 100,  COMPLEXITY_BAND[complexity]
                                + Σ SIGNAL_WEIGHTS[signal]   for each signal present
                                − Σ CAUTION_PENALTIES[c]     for each caution present )

COMPLEXITY_BAND = beginner 0 · intermediate 6 · advanced 12 · expert 10
```

The expert band is deliberately *lower* than advanced: extra complexity beyond "advanced" is not rewarded. Node count
never contributes directly, so a compact 5-node RAG agent outranks a 70-node linear chain of Set nodes (tested).
Every point of the score is explained by the published labels; `npm run validate` recomputes each score from its labels.

### Signals (positive)

| Signal | Weight | Rule |
|---|---|---|
| `agentic` | 10 | architecture `ai-agent` |
| `rag-system` | 10 | architecture `rag` |
| `mcp-enabled` | 8 | architecture `mcp` |
| `human-in-the-loop` | 7 | architecture `human-in-the-loop` |
| `tool-rich` | 6 | ≥ 3 tool nodes |
| `tool-calling` | 3 | architecture `tool-calling` with < 3 tool nodes |
| `memory-enabled` | 5 | architecture `memory` |
| `reusable-pattern` | 5 | callable/reusable entry: `executeWorkflowTrigger`, `mcpTrigger`, `toolWorkflow`, or `webhook` + `respondToWebhook` |
| `multi-stage` | 5 | ≥ 10 nodes and (≥ 2 branches or a sub-workflow or a loop) |
| `integration-rich` | 6 | ≥ 4 distinct non-HTTP integrations |
| `multi-integration` | 3 | 2–3 distinct non-HTTP integrations |
| `database-backed` | 3 | architecture `database` |
| `advanced-api-orchestration` | 4 | ≥ 3 HTTP nodes |
| `error-handling` | 4 | `stopAndError` / `errorTrigger` node, or any node with an error output branch (`onError: continueErrorOutput`) |
| `content-pipeline` | 4 | `content-generation` + category content-media / social-media / marketing |
| `sales-pipeline` | 4 | category sales-lead-generation or crm + ≥ 2 non-HTTP integrations |
| `research-pipeline` | 4 | category research or rag-knowledge + `llm` + (search service, scraping or rag) |
| `monitoring-system` | 4 | category monitoring-alerts + schedule/event trigger + a messaging/email destination |
| `multi-channel` | 3 | ≥ 2 messaging/email services |
| `multimodal` | 3 | architecture `multimodal` |
| `documented` | 5 | at least one sticky note |
| `described` | 3 | has a description |

### Cautions (negative)

| Caution | Penalty | Rule |
|---|---|---|
| `mostly-unconnected` | 30 | ≥ 10 nodes and connections < 25 % of nodes, **or** ≥ 3 nodes and no connections at all (1.1.0): node showcases / stripped exports whose "architecture" is not real |
| `synthetic` | 25 | upstream documents the file as machine-generated |
| `very-small` | 20 | ≤ 2 functional nodes |
| `near-duplicate` | 10 | in a near-duplicate group but not its representative |
| `generic-name` | 8 | e.g. "Set Workflow", "My workflow 3", "A workflow with the X node", or a path-derived name ending in a number |
| `unusually-large` | 8 | ≥ 60 nodes with none of agent/rag/mcp/memory/tool-calling/human-in-the-loop/sub-workflows |
| `sparse-metadata` | 5 | no description, no sticky notes and a name derived from the file path |
| `catalog-only` | 3 | licence does not allow redistributing the JSON (still inspectable upstream) |

## Near-duplicates

Workflows with the same `logic_hash` (same executable logic; differ only in export metadata, positions, sticky notes or
name) form a group `nd_<first 12 hex of logic_hash>`. **They are never merged.** Every member records
`near_duplicate = { group_id, count, representative_id, is_representative, variant_ids }`.

Representative selection (first difference wins):

1. non-synthetic before synthetic
2. redistributable before catalog-only
3. richer metadata: +1 description, +1 sticky notes, +1 name not derived from the file path
4. clearer name: without the `generic-name` caution
5. stronger architecture: more discovery signals, then higher discovery score
6. lower id

Non-representatives receive the `near-duplicate` caution and are excluded from review queues. They stay fully
browsable, and the representative's record lists them in `variant_ids`.

## Review queues (`curation/queues/*.json`)

Candidates **for human review only**. Nothing in a queue is featured, recommended or rated.

Eligibility: near-duplicate representative or singleton · not already curated (`status`, `featured` or `quality_score`
set) · discovery score > 0. Order: discovery score ↓, complexity score ↓, id ↑.

| Queue | Size | Filter |
|---|---|---|
| `top-overall` | 250 | everything eligible |
| `ai-agents` | 200 | category ai-agents or architecture ai-agent |
| `rag` | 150 | category rag-knowledge or architecture rag |
| `mcp` | 100 | architecture mcp |
| `content-media` | 150 | category content-media or social-media |
| `sales-lead-generation` | 150 | category sales-lead-generation, crm or marketing |
| `research` | 150 | category research or scraping-extraction |
| `data-analytics` | 150 | category data-analytics |
| `engineering-devops` | 150 | category engineering, devops or monitoring-alerts |
| `human-in-the-loop` | 100 | architecture human-in-the-loop |
| `advanced-expert` | 150 | complexity advanced or expert |

"Category" means primary or secondary. Once you curate a workflow it leaves every queue at the next build, and the
next candidate moves up.

## Curation workflow

```bash
npm run curate -- --next ai-agents                 # show the next uncurated candidate of a queue
npm run curate -- wf_3cd3d3c529196535              # inspect any workflow
npm run curate -- wf_3cd3d3c529196535 --status recommended --quality 8 --why "Clean modular RAG reference"
npm run curate -- wf_3cd3d3c529196535 --featured   # or --no-featured, --notes "...", --status none, --clear
npm run build                                      # propagate into shards, search index and queues
```

`scripts/curate/curate.ts` is the only code that writes `curation/curation.json`, and only on explicit flags. It
stores only non-default fields, with ids sorted. The build copies curation into entries verbatim, and `npm run validate`
fails if any entry's curation differs from the file.

## Changing the rules

Edit `src/discovery/score.ts`, bump `DISCOVERY_VERSION`, run `npm test && npm run build && npm run validate`, and review
`catalog/stats.json → discovery` and the queue diffs.
