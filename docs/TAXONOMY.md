# Taxonomy & classification rules

Classifier version **1.1.0** (changelog at the end). Everything below is implemented in `src/classifier/` and is fully
deterministic: no LLM, no network, no randomness. Same workflow JSON + same name/description ⇒ identical output.

Inputs to the classifier:

| Input | Where it comes from |
|---|---|
| `nodes`, `connections` | the workflow JSON (never modified) |
| name | JSON `name` → sidecar README `# heading` → humanized file path (`src/core/naming.ts`) |
| description | JSON `description` / `meta.description` → sidecar README `## Description` section |
| sticky-note text | `parameters.content` of `n8n-nodes-base.stickyNote` nodes (first 4,000 chars) |

---

## 1. Node vocabulary and integrations (`vocabulary.ts`)

Each node `type` is split into package and base name (`@n8n/n8n-nodes-langchain` + `lmChatOpenAi`).

**Integration key derivation** is generic, so the vocabulary grows by itself as new node types appear:

1. **Core n8n nodes** (`set`, `if`, `switch`, `merge`, `code`, `wait`, `webhook`, `scheduleTrigger`, file/format helpers, …) are
   *not* integrations. The check runs on the raw base name and on its `…Tool`/`…Trigger`-stripped form, so `dateTimeTool` is still core.
   A few core nodes do represent an external system and map to one: `httpRequest`→`HTTP/API`, `emailSend`→`Email (SMTP)`,
   `emailReadImap`→`Email (IMAP)`, `rssFeedRead`→`RSS`, `postgres`, `mySql`, `redis`, `mongoDb`, `ssh`, `ftp`, `n8n`→`n8n API`, MQ nodes.
2. **n8n-nodes-base service nodes**: strip `Trigger`/`Tool` suffix → lowercase key (`googleSheetsTrigger` → `googlesheets`).
3. **LangChain nodes**: pure AI plumbing (agent, chains, parsers, splitters, loaders, buffer memory, in-memory vector store,
   code/calculator/think/workflow tools, MCP client, chat trigger) has no integration. Provider nodes strip their role prefix
   (`lmChat`, `lm`, `embeddings`, `vectorStore`, `memory`, `reranker`, `tool`, `retriever`, `document`) and `Chat` suffix:
   `lmChatOpenAi`→`openai`, `vectorStoreQdrant`→`qdrant`, `memoryPostgresChat`→`postgres`, `toolSerpApi`→`serpapi`.
4. **Community nodes**: base name minus `Trigger`/`Tool`/`Node`/`Api` suffix (`@apify/n8n-nodes-apify.apify` → `apify`).
   MCP-client community nodes are treated as architecture (`mcp`), not integrations.
5. **Aliases** collapse synonyms (`mistralcloud`→`mistral`, `sendinblue`→`brevo`, `s3`→`awss3`, …).
6. **Display names** come from a table where humanizing would be wrong (`openai`→`OpenAI`, `youtube`→`YouTube`), otherwise from
   the camelCase base (`microsoftOutlook`→`Microsoft Outlook`). Unknown keys are still valid integrations.

**Service groups** (used only by rules below — an integration can be in several):
`llm`, `vector_db`, `database`, `spreadsheet`, `messaging`, `email`, `email_marketing`, `crm`, `sales_enrichment`, `marketing`,
`social`, `cms`, `media_ai`, `ecommerce`, `finance`, `support`, `productivity`, `scheduling`, `code_hosting`, `devops`,
`monitoring`, `files`, `documents`, `scraping`, `search`, `analytics`, `forms`, `hr`, `infra_messaging` (1.1.0). Membership lists are in `vocabulary.ts`.

---

## 2. Structural metrics (`features.ts`)

| Metric | Definition |
|---|---|
| `nodes` | functional nodes — **sticky notes excluded** |
| `sticky_notes` | sticky-note count (documentation) |
| `connections` | **resolved** connections across all types (`main`, `ai_tool`, `ai_languageModel`, `ai_memory`, …): distinct entries whose two ends each match exactly one node by name (classifier 1.2.0 / schema 2.0.0; docs/WORKFLOW_HEALTH.md) |
| `raw_connections` | every entry declared in the JSON (the pre-1.2.0 meaning of `connections`) |
| `unresolved_connections` | declared entries that do not resolve (missing, id-keyed, ambiguous or malformed) |
| `triggers` | nodes whose base ends in `Trigger`, plus `webhook`, `cron`, `interval`, `start`, `emailReadImap` |
| `branches` | Σ over nodes of (distinct resolved `main` targets − 1) where a node fans out to ≥ 2 targets; self-loops excluded (1.2.0: unresolved targets no longer count) |
| `integrations` | distinct integration keys |
| `ai_nodes` | LangChain nodes (non-trigger) + nodes whose integration is in `llm`/`media_ai` + `aiTransform` |
| `code_nodes` | `code`, `function`, `functionItem`, LangChain `code`, `toolCode`, `executeCommand` |
| `http_nodes` | `httpRequest`, `httpRequestTool`, `toolHttpRequest`, `graphql` |
| `database_nodes` | nodes whose integration is in the `database` group |
| `vector_store_nodes` | LangChain `vectorStore*` nodes |
| `subworkflow_nodes` | `executeWorkflow`, `executeWorkflowTrigger`, `toolWorkflow`, `retrieverWorkflow` |
| `tool_nodes` | `…Tool` nodes and LangChain `tool*` nodes |
| `community_nodes` | nodes outside `n8n-nodes-base` and `@n8n/n8n-nodes-langchain` |
| `loop_nodes` | `splitInBatches` |
| `distinct_node_types` | distinct `type` strings |

## 3. Trigger classes (multi-valued)

Evaluated in this order for each trigger node:

| Class | Rule |
|---|---|
| `manual` | `manualTrigger`, `start` |
| `webhook` | `webhook` |
| `schedule` | `scheduleTrigger`, `cron`, `interval` |
| `chat` | LangChain `chatTrigger`, `manualChatTrigger` (n8n chat UI) |
| `mcp` | `mcpTrigger` (workflow exposed as an MCP server) |
| `workflow` | `executeWorkflowTrigger`, `errorTrigger`, `n8nTrigger`, `workflowTrigger` |
| `form` | `formTrigger`, or base matches form/survey/typeform/jotform/tally/wufoo |
| `email` | `emailReadImap`, or base matches gmail/outlook/imap/email/mail |
| `messaging` | base matches telegram/slack/discord/whatsapp/twilio/mattermost/teams/line/… |
| `database` | trigger's integration is in `database` or `spreadsheet` group |
| `file` | base matches drive/dropbox/box/onedrive/localFile/ftp/s3/nextcloud |
| `app-event` | any other service trigger (incl. RSS) |
| `other` | message-queue triggers and anything unmatched |

## 4. Architecture characteristics

| Flag | Rule |
|---|---|
| `ai-agent` | `agent`, `agentTool` or `openAiAssistant` node |
| `llm` | a node that **calls a language model**: LangChain chat/LLM models, chains, extractor/classifier/sentiment, provider nodes (OpenAI, Gemini, Anthropic, Ollama), non-LangChain nodes of an `llm`-group service, `aiTransform`. Embedding-only nodes do **not** count. |
| `vector-database` | a `vectorStore*` node, a `retriever*` / `toolVectorStore` node, or a `vector_db`-group integration |
| `embeddings` | a LangChain `embeddings*` node |
| `rag` | `vector-database` **and** (`llm` **or** `embeddings`) — covers retrieval-augmented answering and knowledge-base ingestion pipelines |
| `memory` | a LangChain `memory*` node |
| `tool-calling` | any resolved `ai_tool` connection, or any tool node |
| `mcp` | any node type containing `mcp` |
| `sub-workflows` | `subworkflow_nodes > 0` |
| `human-in-the-loop` | any node with `operation: sendAndWait`; `wait` resuming on webhook/form; n8n `form` page node; `chatHitlTool`; gotoHuman |
| `database` | an integration in the `database` group |
| `scraping` | a `scraping`-group integration, `htmlExtract` / HTML `extractHtmlContent`, or HTTP nodes + "scrape/crawl" in name/description |
| `api-orchestration` | ≥ 3 HTTP nodes **or** ≥ 4 distinct integrations |
| `scheduled-automation` | a `schedule` trigger |
| `event-driven` | a `webhook`, `email`, `form`, `chat`, `messaging`, `database`, `file`, `app-event` or `mcp` trigger |
| `content-generation` | `llm` **and** (a `cms`/`social`/`media_ai` integration **or** name/description/notes say generate/write/create/draft… + post/article/blog/script/caption/video/image/…) |
| `multimodal` | a `media_ai` integration, or an AI node with `resource` = image / audio / video |
| `code-execution` | `code_nodes > 0` |

---

## 5. Categories

Controlled vocabulary (id → label): `ai-agents` AI Agents · `rag-knowledge` RAG & Knowledge · `content-media` Content & Media ·
`social-media` Social Media · `marketing` Marketing · `sales-lead-generation` Sales & Lead Generation · `crm` CRM ·
`customer-support` Customer Support · `ecommerce` Ecommerce · `finance` Finance · `research` Research ·
`scraping-extraction` Scraping & Extraction · `data-analytics` Data & Analytics · `engineering` Engineering · `devops` DevOps ·
`monitoring-alerts` Monitoring & Alerts · `documents-files` Documents & Files · `productivity` Productivity ·
`operations` Operations · `communication` Communication · `other` Other.

### Scoring

Each category is scored from **independent kinds of evidence** (weights in `CATEGORY_RULES`, `taxonomy.ts`):

```text
score(category) =   Σ weight(service group present)        e.g. crm group → CRM +3.5
                  + Σ weight(architecture flag present)    e.g. rag → RAG & Knowledge +5
                  + Σ weight(specific node type present)   e.g. errorTrigger → Monitoring & Alerts +3.5
                  + Σ weight(trigger class present)        e.g. messaging trigger → Communication +1.5
                  + min(4, Σ keyword hits)                  name ×2 · description ×1.5 · sticky notes ×0.5
                  + data-store-only bonus (Data & Analytics only, 1.1.0): +1.5 when the workflow makes no HTTP
                    calls and every service it uses is a database or spreadsheet
```

* Each keyword pattern counts once, in the strongest field it appears in. A match directly preceded by
  *no / not / without / non* is ignored ("Support bot (no RAG)" does not score RAG).
* Text is capped at **4**, so words can never outweigh structure.
* A category **qualifies** at score ≥ **2.5**. One keyword in the name (2) cannot classify a workflow on its own.
* **Primary** = the qualifying category with the highest `score × primaryWeight`. `primaryWeight` < 1 discounts categories that
  usually describe *how* a workflow is built or *where* it delivers rather than *what it is for*:
  Communication 0.5 · Documents & Files 0.6 · Productivity 0.7 · AI Agents 0.8 · Data & Analytics 0.85 · all others 1.0.
  Ties → order of the category list above.
* **Secondary** = up to 3 other qualifying categories with raw score ≥ 50 % of the primary's raw score.
* No qualifying category → `other`.
* The qualifying scores are published in `classification.category_scores` for transparency.

---

## 6. Complexity

```text
complexity_score = structural + integration + logic + architecture        (0–100, rounded)

structural   (≤25) = min(15, 0.5 × nodes) + min(6, 1.5 × branches) + min(4, 2 × (triggers − 1))
integration  (≤25) = min(18, 3 × non-HTTP integrations) + min(7, 1.5 × http_nodes)
logic        (≤20) = min(9, 3 × code_nodes) + min(6, 2 × subworkflow_nodes) + min(3, 1.5 × loop_nodes)
                     + 2 if explicit error handling (stopAndError / errorTrigger)
architecture (≤30) = Σ points for flags present, capped at 30:
                     ai-agent 6 · rag 6 · mcp 5 · tool-calling 4 · llm 3 · memory 3 · human-in-the-loop 3 ·
                     multimodal 3 · vector-database 2 · database 2 · sub-workflows 2
```

| Level | Score |
|---|---|
| beginner | 0–19 |
| intermediate | 20–39 |
| advanced | 40–59 |
| expert | 60–100 |

Since classifier 1.2.0 the `branches` input is graph-derived (resolved connections only); the formula itself is
unchanged. The correction lowered 2,013 scores and moved 578 workflows down one class, 572 of them batch-rewritten
Zie619/Ker102 files whose unresolved targets had counted as branches (`reports/migration-sprint5.json`).
`tool-calling` likewise counts resolved `ai_tool` connections only.

Node count alone contributes at most 15 of 100 points. A 5-node RAG chat agent (≈ 30) outranks a 30-node linear
chain of Set nodes (≈ 15), which is the intended behaviour. The per-dimension values are published in
`classification.complexity_breakdown`.

---

## 7. Tags

Lowercase kebab-case, de-duplicated, sorted. Sources:

* one tag per integration (slug of display name; `HTTP/API` → `http-api`)
* every architecture flag
* one tag per trigger class: `manual-trigger`, `webhook`, `scheduled`, `email-trigger`, `form`, `chat-interface`,
  `messaging-trigger`, `database-trigger`, `file-trigger`, `app-event`, `sub-workflow-entry`, `mcp-server`, `other-trigger`
* controlled topic tags (`TOPIC_TAGS`): `lead-generation`, `competitor-research`, `seo`, `newsletter`, `summarization`,
  `translation`, `transcription`, `sentiment-analysis`, `chatbot`, `invoice-processing`, `resume-screening`,
  `image-generation`, `video-generation`, `text-to-speech`, `web-search`, `reporting`, `data-sync`, `backup`,
  `email-triage`, `meeting-notes`, `customer-feedback`, `knowledge-base`, `onboarding`, `price-tracking`,
  `social-posting`, `appointment-booking`. A topic tag needs a hit in the name, or ≥ 2 distinct pattern hits in name + description.
* `community-nodes` when community nodes are used; `synthetic` for machine-generated upstream files.

---

## 8. Changing the rules

1. Edit `vocabulary.ts` / `features.ts` / `taxonomy.ts`.
2. Bump `CLASSIFIER_VERSION` in `src/classifier/index.ts`.
3. `npm test && npm run build && npm run validate`, then review the diff of `catalog/stats.json`.

---

## Changelog

### 1.1.0 (Sprint 2)

Driven by `reports/other-analysis.json`; the goal was fewer *avoidable* `other` results without false categories.

| Change | Evidence |
|---|---|
| Data & Analytics: +1.5 when the only services are databases/spreadsheets and there are no HTTP calls | ~380 `other` workflows were pure Sheets/Airtable/DB data movement scoring just below the threshold |
| New group `infra_messaging` (MQTT, AMQP, Kafka, RabbitMQ, AWS SNS/SQS) → Engineering +3 | ~50 IoT / message-queue workflows had no category signal |
| `productivity` group += Clockify, Toggl, Harvest, Raindrop, Wekan, Beeminder | time-tracking / personal-tool workflows had no group |
| New feature `errorHandling` (stopAndError, errorTrigger, `onError: continueErrorOutput`) | used by the discovery score only; no category effect |

Rejected during evaluation: adding generic words ("sheets", "rows", "records", "csv") to Data & Analytics, and raising
the spreadsheet group weight. Both moved 1,400–2,300 workflows *out of correct categories* (Sheets used as a log inside
agent workflows), so they were reverted.

Result: 402 primary categories changed (332 out of `other`, 2,463 → 2,131). About 70 boundary moves between categories,
mostly into Data & Analytics.
