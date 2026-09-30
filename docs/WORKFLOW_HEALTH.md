# Workflow health and importability

Sprint 5 makes the library's structural metadata truthful. Each catalog entry gets a deterministic **workflow health**
record and an **importability status**, both derived from the workflow JSON alone.

```
UNDERSTAND → VALIDATE → CLASSIFY → REPORT          (never GUESS → FIX)
```

Code: `src/graph/connectivity.ts` (connection resolution), `src/graph/health.ts` (health and importability),
`src/discovery/integrity.ts` (reports). Versions: `HEALTH_VERSION 1.0.0`, `GRAPH_VERSION 2.0.0`, `SCHEMA_VERSION 2.0.0`,
`CLASSIFIER_VERSION 1.2.0`, `DISCOVERY_VERSION 1.3.0`, `SEARCH_INDEX_VERSION 1.1.0`.

## What health means, and what it does not

Health is **structural validity only**: whether the file's connections resolve to nodes the way n8n reads them, and
whether the nodes are wired together.

It is **not**:

* a quality or usefulness judgement (see curation);
* a test that the workflow runs (nothing is executed, no n8n instance is involved, credentials and parameters are not checked);
* a statement about why a file looks the way it does.

It is independent of category, complexity, discovery score and human curation. Health never changes human curation.

## Connection resolution (the single authority)

n8n stores `connections[<source node NAME>][<type>][<output>][] = { node: <target node NAME>, … }` and resolves both ends
**by node name**. `resolveConnections()` applies exactly that rule and nothing else:

| Outcome | Rule |
|---|---|
| resolved | the source key and the target each match exactly one functional node by name |
| `missing-target` | the target matches no node name (and no node id) |
| `missing-source` | the source key matches no node name (and no node id) |
| `id-reference` | an end matches a node **id**, not a name. n8n does not resolve ids, so this is never accepted |
| `ambiguous-name` | an end names a node name used by several nodes. It is not attributed to either node |
| `malformed` | the entry is not an object with a string `node` |

Each unresolved entry gets exactly one cause. The source side is checked first, and ambiguity outranks an id match.
Sticky notes and malformed nodes are not functional nodes. Empty or `null` output slots (n8n writes them for unused
outputs) are not entries. Repeated identical entries collapse into one resolved connection and are counted as
`repeated_connections`.

Identity that always holds: **`raw = resolved + unresolved + repeated`**.

Every consumer reads this one resolution:

* classifier metrics (`metrics.connections` and `metrics.branches`), and through them complexity and discovery
* workflow health
* the graph on the site: unresolved entries are **never drawn**, and are listed as diagnostics instead
* the CLI review card and graph summaries

Validation re-derives health from every library file and checks that graph summaries agree with the metadata.

## Metric semantics (schema 2.0.0)

| Field | Meaning |
|---|---|
| `metrics.connections` | **resolved** connections: distinct entries, all types. It used to mean every raw entry. |
| `metrics.raw_connections` | every entry declared in the JSON `connections` object (the pre-2.0.0 `connections`) |
| `metrics.unresolved_connections` | declared entries that do not resolve (any cause) |
| `metrics.branches` | from resolved `main` connections only: Σ over nodes of (distinct targets − 1) when a node feeds more than one node. Self-loops are not branches. |
| `workflow_health.metrics.connected_nodes` / `disconnected_nodes` | nodes touching ≥ 1 resolved connection / none (orphans) |
| `workflow_health.metrics.connected_components` | weakly connected components among connected nodes (orphans are not components) |
| `workflow_health.metrics.largest_component` | size of the largest component |
| `workflow_health.metrics.trigger_connected_nodes` | nodes in a component that contains a trigger |
| `workflow_health.metrics.duplicate_node_names` | distinct names used by more than one node |
| `workflow_health.metrics.ambiguous_connections` | entries unresolved because of a shared name |
| `workflow_health.metrics.node_type_mismatches` | see `node-type-mismatch` below |
| `workflow_health.metrics.malformed` | malformed nodes + malformed entries + malformed output groups |

Before Sprint 5, `connections` and `branches` counted raw entries, including entries pointing at nodes that do not
exist. For the 4,114 batch-rewritten files below, each rewritten output slot pointed at a different non-existent node,
which inflated branches. `reports/migration-sprint5.json` records the effect: resolved connections total 195,330
against 250,672 raw, and branches total 20,688 against 63,375.

## Health status (evaluated in order; first match wins)

| Status | Rule |
|---|---|
| `unknown` | no functional nodes |
| `broken` | connections are declared and **≥ 50 %** of the entries do not resolve |
| `disconnected` | ≥ 2 nodes and **fewer than 50 %** of nodes touch a resolved connection (this includes "no connections at all") |
| `degraded` | anything else with: an unresolved entry, an ambiguous entry, a node-type mismatch, malformed structure, or orphans above threshold (**> 20 %** of nodes, or **≥ 3** orphans) |
| `healthy` | none of the above |

A single leftover orphan node does not make a workflow degraded. It is recorded as an `orphan-nodes` issue with severity
`info`. Multiple triggers and multiple independent flows are normal and never an issue.

`score` (0–100) = round(100 × resolved share × connected share × (1 − mismatched-type share)). It is a readable summary;
the status comes from the rules above, not from the score.

`basis` is `library-file` when the analysed JSON is our redistributed copy. It is `upstream-snapshot` when it is the
upstream file at the pinned commit, which is catalog-only: the site says "catalog metadata, not a locally validated file".

## Importability (static expectation; never an execution guarantee)

| Importability | From | UI label |
|---|---|---|
| `likely-importable` | healthy | Likely importable (no card indicator) |
| `structurally-degraded` | degraded | Minor structural issues |
| `structurally-broken` | broken, **or** disconnected + `batch-rewritten-export` | Structural issues |
| `reference-showcase` | disconnected otherwise | Reference workflow |
| `unknown` | unknown | Not assessed |

Why a batch-rewritten file without connections counts as broken and not as a showcase: the same rewrite demonstrably
replaced the connections of its 1,363 sibling files with references to non-existent nodes. There is no basis to treat
these files as intentional node sheets. Genuine node sheets (13 workflows, such as "Explore n8n nodes in a visual reference
library") remain `reference-showcase`.

## Issue codes

| Code | Severity | Meaning |
|---|---|---|
| `unresolved-connections` | critical when broken, else warning | entries that do not resolve (not ambiguity) |
| `empty-connections` | critical | ≥ 2 nodes and no connection entries at all |
| `mostly-disconnected` | critical | disconnected with some connections |
| `ambiguous-node-names` | warning | entries pointing to a shared name (`names` lists them) |
| `node-type-mismatch` | warning | a node's own `notes` say "This X node performs automated tasks…" but its type is not X |
| `malformed-structure` | warning | malformed nodes or connection entries or groups |
| `orphan-nodes` | warning above threshold, else info | nodes wired to nothing (healthy or degraded workflows only) |
| `duplicate-node-names` | info | shared names that no connection uses |
| `batch-rewritten-export` | info | `meta.owner = "n8n-user"`, `meta.instanceId = "workflow-<8 hex>"` and tag `production-ready`, all together |
| `no-trigger` | info | no trigger node (valid for sub-workflows and snippets) |

## Duplicate node names

n8n connections name their endpoints, so two nodes named `Function` make any connection to `Function` ambiguous. The
parser **does not pick one**. Such entries are unresolved (`ambiguous-name`), they are not drawn, and the names are
listed. Nodes are never renamed.

There are 6 downloadable workflows with duplicate names:

| Workflow | Duplicate | Ambiguous entries | Result |
|---|---|---|---|
| `wf_050c03b7e9e4e6a5` Signl4 scheduled alerts etl | `Function` ×2 | 2 (Webhook → Function, Function → Notion Update) | degraded |
| `wf_ba0e38d4146d0e73` Notion signl4 sync on interval | `Function` ×2 | 2 (same pattern) | degraded |
| `wf_292d70781262d1bf` Data sync github trigger conditional | `Github Trigger` ×2 | 1 (Github Trigger → Switch) | degraded |
| `wf_b495fab058f366ea` Filemaker data automation | `FileMaker` ×2 | 2 of the file's entries | broken (≥ 50 % unresolved) |
| `wf_3c07b50f63a01504` Production Workflow (Zie619) | `Function` ×2 | 0 (no connections) | broken (batch rewrite) |
| `wf_bbc056e7c493c909` its Ker102 copy | `Function` ×2 | 0 | broken (batch rewrite) |

Across the whole corpus, 22 workflows have duplicate names and 20 have ambiguous connections.

## Source findings (demonstrable only)

`reports/source-integrity.json` counts exact, checkable conditions per source. Nothing below is inferred.

**Zie619 (2,061 files).**

* **2,057 files carry the `batch-rewritten-export` signature.** Most of them (1,908) also have a generated workflow
  `description` ("Automated workflow: … follows best practices for error handling and security"), and all have tags
  such as `production-ready`.
  Only 4 files do not have the signature, and those 4 are healthy.
* **All 2,057 signed files fall into exactly one of two patterns:**
  * **694 have an empty `connections` object.**
  * **1,363 have every connection keyed by node *id* (6,210 source keys).** Every target, 27,525 in total, is a node
    named `error-handler-<source id>` or `error-handler-<source id>-<8 hex>`, and no such node exists in any of these
    files. None of these files has a connection keyed by a node name. The original targets cannot be recovered from the
    files.
* **768 files contain 3,950 nodes whose own `notes` name another type** than the one they have. The most common are
  `lmChatOpenAi → noOp` (632), `agent → noOp` (449), `openAi → noOp` (289), `chainLlm → noOp` (256) and
  `memoryBufferWindow → noOp` (218). AI and LangChain nodes appear as `noOp` in these files.

**Ker102 `initial_megapack` (2,057 files).**

* The same 2,057 workflows. 2,055 share their logic hash with a Zie619 file. Their `connections` are identical to the
  Zie619 counterpart, and they differ only in `meta` (plus node details in 22 files).
* All counts above repeat exactly.
* In `source-integrity.json` these are **inherited** (2,055 inherited from Zie619, 2 not matched). Analytical conclusions
  count them once: the 4,315 canonical workflows with a structural problem form **2,190 independent logic groups**, and
  2,035 of those originate in Zie619.

**Other sources.** Problems are sparse and varied:

* ScraperNode: 145 of 8,658 (catalog-only)
* Ker102 `external`: 30 of 1,878
* Ker102 `ai-automation-lab`: 19 of 1,250
* enescingoz: 7 of 359

None carries the batch-rewrite signature. Ker102 `synthetic` (8,744) is structurally healthy, which says nothing about
its realism.

**Effect on the library.** Of 5,738 **non-synthetic downloadable** workflows, **4,118 are structurally broken**
(4,114 batch-rewritten plus 4 others). 1,598 are likely importable, 21 are degraded and 1 is a reference showcase.

## Why nothing is repaired

The original targets of the rewritten connections are not in the files. Any "repair" would be a guess: reconnecting by
position, by name similarity, or with a model. It would also turn upstream files into something their authors never
published.

The library therefore keeps every file byte-identical and reports the problem. Affected workflows stay searchable and
downloadable, with warnings, as architecture references. Repairing workflows would be a separate project with its own
provenance rules.

## Effects elsewhere

* **Discovery 1.3.0** cautions replace `mostly-unconnected` and `broken-connections`:
  * `structurally-broken` −35 and a score ceiling of 15
  * `disconnected` −30 and a ceiling of 25
  * `structurally-degraded` −8
  * `ambiguous-node-names` −4

  The ceilings stop the architecture of unwired nodes (for example a 97-node sheet with agent, RAG and MCP nodes) from
  lifting a file into the top of the ranking. See `docs/DISCOVERY.md`.
* **Queues and homepage sections** exclude `structurally-broken` and `reference-showcase`. Human-curated workflows keep
  their curation whatever their structure, and the site shows both.
* **Review pack 1.1.0** takes only `likely-importable` or `structurally-degraded` workflows. It exhausts every
  likely-importable candidate before a degraded one, and keeps the diversity constraints.
* **Complexity:** the formula is unchanged, but its `branches` input is now resolved.
  * 2,013 workflows changed score and 578 changed class (484 intermediate → beginner, 91 advanced → intermediate,
    3 expert → advanced).
  * 572 of those class changes are in the batch-rewritten files.
* **Search index 1.1.0** gains `health` and `importability`. The library filters by structure and offers "Hide
  workflows with structural issues", which is off by default.

## Reports

| File | Content |
|---|---|
| `reports/connection-integrity.json` | health and importability totals; raw, resolved and unresolved connections; causes; breakdowns by source, category, complexity, synthetic status and discovery band. Downloadable and catalog-only are reported separately. |
| `reports/source-integrity.json` | per-source statistics, forensic patterns, inherited vs native, independent failures per logic group |
| `reports/workflow-health-index.json` | drill-down: workflow ids per importability status (all except likely-importable) |
| `reports/migration-sprint5.json` | one-time comparison against `c3bc050` (Sprint 4), from `npm run compare -- c3bc050`. It is not regenerated by `npm run build`. |
