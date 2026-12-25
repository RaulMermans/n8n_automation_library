# Discovery score, signals, near-duplicates & review queues

Discovery version **1.2.0** (`src/discovery/`). Everything here is deterministic, local and machine-generated.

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
discovery_score = clamp(0, 100,  min( COMPLEXITY_BAND[complexity]
                                     + Σ SIGNAL_WEIGHTS[signal]   for each signal present
                                     − Σ CAUTION_PENALTIES[c]     for each caution present,
                                     STRUCTURAL_SCORE_CAP[c]      for each structural caution present ))

STRUCTURAL_SCORE_CAP = structurally-broken 15 · disconnected 25      (1.3.0)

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
| `structurally-broken` | 35 · cap 15 | importability `structurally-broken`: ≥ 50 % of connection entries do not resolve, or a batch-rewritten file with no connections (1.3.0; docs/WORKFLOW_HEALTH.md) |
| `disconnected` | 30 · cap 25 | importability `reference-showcase`: fewer than half of the nodes are wired: a node sheet whose "architecture" is not real (1.3.0) |
| `structurally-degraded` | 8 | importability `structurally-degraded`: some unresolved or ambiguous connections, or orphans above threshold (1.3.0) |
| `ambiguous-node-names` | 4 | a connection points to a name used by several nodes (1.3.0) |
| `synthetic` | 25 | upstream documents the file as machine-generated |
| `very-small` | 20 | ≤ 2 functional nodes |
| `near-duplicate` | 10 | in a near-duplicate group but not its representative |
| `generic-name` | 8 | e.g. "Set Workflow", "My workflow 3", "A workflow with the X node", or a path-derived name ending in a number |
| `unusually-large` | 8 | ≥ 60 nodes with none of agent/rag/mcp/memory/tool-calling/human-in-the-loop/sub-workflows |
| `sparse-metadata` | 5 | no description, no sticky notes and a name derived from the file path |
| `catalog-only` | 3 | licence does not allow redistributing the JSON (still inspectable upstream) |

## Near-duplicates

Two workflows belong to the same group when either

* they have the same `logic_hash` (same executable logic; differ only in export metadata, positions, sticky notes or name), or
* they are **structural copies** (`src/discovery/fingerprint.ts`): exactly the same set of node types, and at least 90 %
  (Jaccard) of the words in their node parameters in common, with at least 8 such words. Node names, connections, versions
  and upstream-injected `error-handler-*` nodes are ignored, so copies damaged by an upstream collection are recognised.

Groups are the transitive closure of both rules, named `nd_<first 12 hex of the group's lowest logic_hash>`.
**They are never merged.** Every member records
`near_duplicate = { group_id, count, representative_id, is_representative, variant_ids }`.

Representative selection (first difference wins):

1. non-synthetic before synthetic
2. intact structure before minor issues before structurally broken
3. redistributable before catalog-only
4. richer metadata: +1 description, +1 sticky notes, +1 name not derived from the file path
5. clearer name: without the `generic-name` caution
6. stronger architecture: more discovery signals, then higher discovery score
7. lower id

Non-representatives receive the `near-duplicate` caution and are excluded from review queues. They stay fully
browsable, and the representative's record lists them in `variant_ids`.

## Review queues (`curation/queues/*.json`)

Candidates **for human review only**. Nothing in a queue is featured, recommended or rated.

Eligibility: near-duplicate representative or singleton · not already curated (`status`, `featured` or `quality_score`
set) · discovery score > 0 · importability not `structurally-broken` or `reference-showcase` (Sprint 5: machine-ranked
lists, including the homepage sections built from them, only surface structurally usable workflows). Order: discovery
score ↓, complexity score ↓, id ↑.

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

Human decisions live only in `curation/curation.json`, and `npm run curate` is the only code that writes it.

### Review sessions

```bash
npm run curate -- --pack                 # the 100-workflow calibration pack (curation/review-pack.json)
npm run curate -- --queue ai-agents      # any queue in curation/queues/
    [--all] include already-decided   [--from <n>] start position
```

Each workflow is shown as a review card:

* name, description, category, complexity and discovery (signals, cautions)
* integrations, architecture, triggers, nodes and connections, near-duplicate count
* for downloadable workflows: the graph summary (flow or longest path, broken-connection warnings)
* source, source URL, licence and availability, synthetic flag, and current human curation

| Command | Effect |
|---|---|
| `f` · `r` · `e` · `x` · `a` | featured · recommended · reference · experimental · archived — saved immediately, then the next workflow |
| `score <0-10>` · `why <text>` · `note <text>` · `clear` | annotate the current workflow (saved; stays on it) |
| `s` / `n` / Enter · `p` · `g <n>` | skip / next · previous · go to position |
| `o` | print the local JSON path, `jq` command, source URL, n8n template and local site URL |
| `?` · `q` | help · quit |

A session resumes at the first undecided workflow. `featured` sets `status: featured` **and** `featured: true`; any other
status clears the featured flag. Run `npm run build` afterwards to update shards, index, queues, `catalog/curated.json`
and the calibration report.

### Review pack (`curation/review-pack.json`)

A deterministic, diverse sample of 100 for calibration, not simply the global top 100:

* **Eligible (1.1.0):** queue-eligible, non-synthetic, importability `likely-importable` or `structurally-degraded`,
  resolved connections ≥ max(2, nodes/2), and none of the cautions synthetic, structurally-broken, disconnected,
  very-small, generic-name or unusually-large.
* **Preference:** within each theme every likely-importable candidate, under every constraint relaxation, is tried
  before any structurally-degraded one. The Sprint 5 pack is 100 % likely-importable, and 97 of 100 are the same as in
  Sprint 4 (`reports/migration-sprint5.json`).
* **Themes:** 10 themes × 10 slots (AI agents, RAG, MCP, content, sales, research, data, engineering, productivity,
  operations), filled round-robin so consecutive reviews alternate themes.
* **Per theme:** best remaining by discovery, with ≤ 6 catalog-only while downloadable candidates remain, ≤ 15 per primary
  category across the pack, and no repeated names.

### Calibration report (`reports/curation-calibration.json`)

Aggregates only, regenerated every build:

* reviewed count and status distribution
* discovery score, complexity, synthetic, source, category and availability per human status
* the signals most common among featured/recommended, and the cautions most common among archived

It never changes curation or discovery weights. It is evidence for a future manual adjustment.

### Featured ≠ High signal

| Term | Meaning | Source |
|---|---|---|
| Featured | explicitly selected by a human curator | `curation.featured` / `status: featured` |
| Recommended / reference / experimental | explicit human judgement | `curation.status` |
| High signal | machine discovery ranking | `discovery.score`, queues |
| Complexity | technical complexity | `classification.complexity_score` |

The site shows human picks from `catalog/curated.json` in their own "Featured" / "Curator recommendations" sections,
styled and labelled separately from the machine-ranked "High signal" rows.

## Changing the rules

Edit `src/discovery/score.ts`, bump `DISCOVERY_VERSION`, run `npm test && npm run build && npm run validate`, and review
`catalog/stats.json → discovery` and the queue diffs.
