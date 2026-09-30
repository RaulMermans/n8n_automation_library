# Workflow graphs

Read-only visual and textual views of a workflow's architecture, built from the **redistributed workflow JSON itself**
(`workflows/library/<xx>/<id>.json`). There is no second representation: the site fetches the same static file offered for
download and parses it in the browser. Catalog-only workflows are never fetched, and never get a graph.

Code: `src/graph/` (pure TypeScript, no Node or DOM dependencies). It is shared by the static site, the curation CLI
and the build.

## Transformation

```text
workflow JSON ──parseGraph──► nodes (sticky notes excluded) + resolved edges + issues
             ──layout─────► original n8n positions, or a deterministic computed layout
             ──summary────► counts · highlights · flow/longest path · accessible outline
             ──sanitize───► safe parameter view for one selected node
```

* **Nodes** get stable ids `n0…` in JSON order, a semantic class, a short role label ("Schedule", "Google Sheets",
  "AI Agent", "OpenAI model"), an AI role for LangChain nodes, and a `subNode` flag for AI supply nodes (model, memory,
  tool, vector store…) that only feed another node.
* **Edges** come from `resolveConnections()` (`src/graph/connectivity.ts`, the single authority, documented in
  docs/WORKFLOW_HEALTH.md). Both ends must resolve to exactly one node **by name** (n8n's rule). Entries that point to a
  missing name, to a node *id*, or to a name shared by several nodes are **never drawn** (GRAPH_VERSION 2.0.0; before, id
  matches were drawn and duplicates went to the first node). They are counted in `issues.byCause` and listed in
  `issues.unresolvedList`, which the Graph view shows as diagnostics. Repeated identical connections collapse into one.
* Untrusted input is tolerated: malformed nodes and connections are counted, never thrown.

## Node taxonomy (11 classes)

| Class | Examples |
|---|---|
| Trigger | schedule, webhook, form, chat, app/event triggers |
| AI | agent, chat model, embeddings, memory, vector store, AI tools, chains, MCP |
| Data | databases, spreadsheets, files/documents storage |
| Communication | Slack, Telegram, Discord, email, SMS |
| Content | social networks, CMS |
| API / service | HTTP request, GraphQL, any other external service |
| Logic | IF, Switch, Merge, Filter, loop, Wait, No-op, Stop and Error |
| Transform | Set, Aggregate, Split Out, date/format helpers |
| Code | Code, Function, Execute Command |
| Sub-workflow | Execute Workflow, workflow tool |
| Output | Respond to Webhook, form page |

Classes derive from the classifier's node vocabulary (`src/classifier/vocabulary.ts` service groups), so both agree. Each
class has one colour and one label. There are no per-integration icons and no external icon dependency.

## Layout (deterministic)

1. **Original positions** are used when every node has a finite `[x, y]` and ≤ 15 % of node boxes overlap (the check is
   skipped above 600 nodes). This is true for 13,832 of 14,482 downloadable workflows.
2. Otherwise a **computed layout**: DFS from triggers (then name order) to drop loop back-edges, then longest-path layering
   left→right, barycentre ordering within layers, AI sub-nodes placed under the node they feed, and unconnected nodes in a
   grid below.
3. Coordinates are normalised to the origin. There is no randomness, so the same JSON always gives the same layout.

The viewer opens on the **first trigger's connected flow** at a readable zoom (the first three steps on phones). *Fit to view*
shows everything, and *Reset view* returns to the focused flow. Graphs above 250 nodes are not drawn until requested (the
current maximum is 174), and the text structure is always shown.

## Sanitisation (untrusted content)

The node inspector never shows raw parameters:

* `credentials` → only the credential **type** keys (for example `httpHeaderAuth`). Ids and names are never shown.
* Keys resembling secrets (password, token, api key, authorization, secret, cookie, session, signature, private key, …)
  → `[redacted]`. This includes name/value pair lists such as headers, query/body parameters and Set assignments, judged by
  the pair's name. Auth *mode* labels (`authentication: "genericCredentialType"`) stay visible.
* Values resembling secrets (`sk-…`, `xox…`, `ghp_…`, `AKIA…`, `AIza…`, `Bearer …`, JWTs, PEM keys, long mixed
  alphanumeric tokens) → `[redacted]`.
* URLs lose userinfo and query/fragment (`https://api.x.com/v1/items?…`).
* Code and queries (`jsCode`, `pythonCode`, `query`, …) are summarised as "N lines of code (not shown; see JSON)".
* Expressions are shown as text ("expression: …") and never evaluated. Strings are truncated to 140 chars and at most 24
  entries are shown.
* Everything renders as escaped React text: no `dangerouslySetInnerHTML`, and URLs are never turned into links.

Nothing is executed and no embedded URL is followed.

## Summaries

* **Counts:** nodes, integrations, triggers, branches, connections.
* **Highlights** from a fixed vocabulary: AI agent, memory, vector retrieval, tool calling, MCP, sub-workflow, code, error
  handling.
* **Path:** from the first trigger, the longest simple route. It is labelled **Flow** when no step on it branches, and
  **Longest path** otherwise, so a branching workflow is never presented as a single flow. Repeated steps collapse ("Edit
  Fields ×69").
* **Accessible outline:** numbered steps with AI sub-nodes as "uses …", labelled branches ("If true", "Output 2",
  "Parallel path 1"), "continues at step N" for joins and loops, and a "Not connected" list.

## Performance (measured, headless Chromium, static build)

| | nodes | parse + layout | time to drawn canvas* |
|---|---|---|---|
| small | 6 | 5 ms | ~0.5 s |
| medium | 21 | 1 ms | ~1.2–1.9 s |
| large (97, mostly unconnected) | 97 | 5 ms | ~0.4 s |
| largest in library | 174 | 11 ms | ~0.5 s |

\*From navigation start, including the lazy graph chunk and the workflow JSON.

* React Flow is **lazy-loaded** (`next/dynamic`, 55 KB gzipped JS). It is not part of any page's initial scripts, and the
  library page never downloads it (verified).
* Initial JS (gzipped): library 182 KB, workflow page 200 KB, home 180 KB.
* Viewport culling is enabled above 80 nodes. The JS heap stayed about 47 MB in every case.

## Card previews: not kept

A structural chain on library cards ("Schedule → HTTP request → Google Sheets → Slack") was measured. It would add +605 KB
raw / +105 KB gzipped to the search index, but only **41 %** of workflows could have one: catalog-only workflows have no
JSON here, and broken exports have no resolvable path. Those make up most of the top of the discovery ranking, so cards
would be inconsistent exactly where people look first. Structural summaries stay on detail pages ("How it works").

## Data-quality findings (see `reports/graph-quality.json`)

* **4,114 downloadable files have no resolvable connections: 2,057 of 2,061 Zie619 workflows and all 2,057 of their Ker102 `initial_megapack` copies.**
  694 have empty `connections`. 1,363 (and their copies) have connections rewritten by the upstream aggregator: keyed by node
  id and pointing to nodes named `error-handler-<id>` that do not exist. Some also had AI nodes retyped to `noOp`. These
  files are very likely to import into n8n as disconnected nodes.
  * Superseded in Sprint 5 by workflow health (docs/WORKFLOW_HEALTH.md): all 4,114 files are `structurally-broken`
    (discovery caution −35, score ceiling 15). Their metrics were re-derived from resolved connections.
* 6 downloadable workflows have duplicate node names. Since Sprint 5, connections to a shared name are ambiguous and are
  not drawn; the Graph view names them (docs/WORKFLOW_HEALTH.md § Duplicate node names).

### Sprint 5: diagnostics in the Graph view

* **Unresolved connections:** a notice gives "N of M connections do not resolve", with an expandable list of the first
  25 (`source → target · cause`). Nothing is fabricated.
* **Duplicate names:** the names are listed, with how many connections are ambiguous. The nodes get a "duplicate name"
  label.
* **Orphans:** nodes wired to nothing have a dashed outline and "not wired" in their label, plus a legend entry. The
  view opens on the first trigger's flow, so the primary flow is what you see first. A reference showcase or a file
  without connections gets its own notice.
* Summaries (`graphSummary`) use the same resolved edges. `npm run validate` checks, for every library file, that
  summary connections, branches and unconnected counts equal the catalog metadata.
