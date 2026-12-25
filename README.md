<p align="center">
  <a href="https://raulmermans.github.io/n8n_automation_library/"><img src="docs/images/banner.png" alt="Automation Archive: 14,162 open-source n8n workflows. Searchable, de-duplicated, traced to their source." width="100%"></a>
</p>

<p align="center">
  <a href="https://raulmermans.github.io/n8n_automation_library/"><b>Enter the archive</b></a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#run-it-yourself">Run it yourself</a> ·
  <a href="docs/">Docs</a>
</p>

<p align="center">
  <a href="https://github.com/RaulMermans/n8n_automation_library/actions/workflows/pages.yml"><img alt="Site deployment status" src="https://github.com/RaulMermans/n8n_automation_library/actions/workflows/pages.yml/badge.svg"></a>
  <img alt="Status: active development" src="https://img.shields.io/badge/status-active_development-f6e91e?labelColor=0a0c11">
  <img alt="No LLM, no database" src="https://img.shields.io/badge/runs_on-no_LLM,_no_database-22d3ee?labelColor=0a0c11">
</p>

Thousands of free n8n workflows are scattered across GitHub. The big collections copy each other, rename things, and sometimes
break the files on the way. This project pulls eight of them into one place, folds the copies together, checks whether each
file still holds together, and records exactly where it came from.

![The AI Agents sector: filters on the left, workflow records on the right](docs/images/archive.png)

## The haul

| | |
|---:|:---|
| **60,435** | files collected from 8 repositories |
| **37,346** | left after removing exact duplicates |
| **14,162** | distinct real workflows, once near-copies are folded and machine-generated files set aside |
| **697** | different apps and services detected |
| **14,619** | files you can download here; the rest link to their source |

## Inside

| | |
|---|---|
| ![A workflow drawn as a node graph](docs/images/graph.png) | ![A workflow record with structure check, ranking score and source](docs/images/record.png) |
| **See the wiring.** Downloadable workflows open as an interactive graph, before you import anything. | **Know what you are getting.** Every record shows its structure check, apps, difficulty, copies, source and licence. |
| ![The home page in the day theme](docs/images/day.png) | **Easy on the eyes.** Night and day themes, three text sizes, effects you can switch off, cards or list. Press <kbd>/</kbd> to search. |

## How it works

```mermaid
%%{init: {'theme':'base','themeVariables':{'primaryColor':'#12161e','primaryTextColor':'#f1f4f5','primaryBorderColor':'#f6e91e','lineColor':'#8794a0','fontFamily':'monospace'}}}%%
flowchart LR
  A[8 GitHub repos<br/>pinned commits] --> B[Ingest<br/>validate + hash]
  B --> C[De-duplicate<br/>exact copies]
  C --> D[Classify + check<br/>structure]
  D --> E[Fold<br/>near-copies]
  E --> F[(Catalog<br/>JSON files)]
  F --> G[Static site<br/>GitHub Pages]
  H[Human picks] --> F
  classDef hot fill:#f6e91e,stroke:#f6e91e,color:#0a0c11
  class G hot
```

| Decision | Why |
|---|---|
| **Rules, not an LLM** | The same input gives the same catalog, and every score can be explained. |
| **Fold copies, never delete them** | Two workflows are copies when they use the same nodes with at least 90 % matching settings, even if an upstream collection renamed or rewired them. Every copy stays listed, and an intact one represents the group. |
| **Check structure, do not repair it** | Damaged files are marked, not silently changed. |
| **Licence decides what is copied** | A file is stored here only when its source declares a licence that covers it. Otherwise you get a link. |
| **Ranking is not rating** | Software suggests what to open first. Only people can recommend, and the pipeline never writes to their picks. |

## Checked

| Check | Result | Command |
|---|---|---|
| Pipeline tests | 144 passing | `npm test` |
| Site tests | 63 passing | `npm run web:test` |
| Catalog integrity | 37,346 records and 14,619 files verified | `npm run validate` |
| Accessibility | No axe-core WCAG A/AA violations on 6 page views, in both themes | run by hand, not in CI |

## Run it yourself

Needs Node 20 or newer. The catalog is already in the repo, so the site alone is quick:

```bash
npm install
npm run web:install && npm run web:build && npm run web:serve   # http://localhost:4173
```

Rebuild the whole catalog from its sources:

```bash
npm run fetch-sources      # clone the sources at their pinned commits
npm run ingest -- --all    # validate and hash every file
npm run build              # de-duplicate, classify, write the catalog
npm run validate           # check all of it
```

<details>
<summary><b>Add your own workflows</b></summary>

Add a `kind: local` entry to `sources/registry.yaml` (see [`docs/INGESTION.md`](docs/INGESTION.md)), then:

```bash
npm run ingest -- --source ./my-workflows --source-id my-workflows
npm run build
```

</details>

<details>
<summary><b>Recommend a workflow</b></summary>

```bash
npm run curate -- --pack                                            # review a prepared set of 100
npm run curate -- wf_… --status recommended --quality 8 --why "…"   # record a decision
```

</details>

<details>
<summary><b>Map of the repo</b></summary>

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

</details>

**Built with** TypeScript, Next.js 16 (static export), React 19, React Flow and Vitest.

## Know the limits

- **Nothing is executed.** "Likely importable" means the file is wired correctly, not that it runs. Read a workflow before you use it.
- **Many downloads are damaged.** Of the 5,875 real downloadable files, 1,734 are likely importable. Most of the others had their
  connections rewritten or removed upstream ([details](docs/WORKFLOW_HEALTH.md)). Tick *Hide broken workflows* to skip them.
- **Credentials were removed** from 78 files that arrived with keys or tokens inside. Look for `REDACTED_CREDENTIAL`.
- **No human picks yet.** Everything on the home page is ranked by software.

## Sources and licences

The workflows belong to their authors. [`NOTICE.md`](NOTICE.md) has the full attribution.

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

This repository's own code has no licence yet. Not affiliated with n8n GmbH.

<p align="center"><sub>
<a href="docs/OVERVIEW.md">Overview</a> · <a href="docs/ARCHITECTURE.md">Architecture</a> · <a href="docs/TAXONOMY.md">Taxonomy</a> · <a href="docs/DISCOVERY.md">Ranking and copies</a> · <a href="docs/WORKFLOW_HEALTH.md">Workflow health</a> · <a href="docs/GRAPH.md">Graph</a> · <a href="docs/INGESTION.md">Ingestion</a> · <a href="docs/FRONTEND_DATA_CONTRACT.md">Data contract</a>
</sub></p>
