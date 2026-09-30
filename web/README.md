# Web: static workflow library

A read-only, fully static interface over the pipeline's generated artifacts. Next.js (App Router), React and
TypeScript, built with `output: 'export'`. There is no server runtime, API or database.

```bash
# from the repository root, after the pipeline has run (npm run build)
npm run web:install     # once
npm run web:build       # sync data + static export → web/out/
npm run web:serve       # serve web/out/ on http://localhost:4173 (any static host works)
npm run web:test
```

**GitHub Pages:** `.github/workflows/pages.yml` builds and deploys on every push to `main` that touches the site or its data (or manually via *Run workflow*). One-time setup: Settings → Pages → Source: **GitHub Actions**. The site is served at `https://<owner>.github.io/<repo>/`.

`web/out/` can be uploaded as-is to any static host (GitHub Pages, Netlify, S3, nginx). For a sub-path deployment set
`NEXT_PUBLIC_BASE_PATH=/repo-name` at build time. Serve `.json` with gzip or brotli; most hosts do this automatically.

## Data flow

```
pipeline (repo root)                       web/
catalog/manifest.json      ─┐
catalog/search-index.json   │  scripts/sync-data.mjs     public/data/…  ──►  fetched at runtime
catalog/stats.json          ├─ (plain copy, no          (gitignored,
catalog/workflows/*.json    │   transformation)          regenerated
curation/queues/*.json      │                            every build)
workflows/library/**       ─┘
```

The UI imports the pipeline's TypeScript **types** only (`src/core/catalog.ts`, `src/discovery/*`). All classification,
scoring and curation come from the generated files. The frontend holds no workflow data of its own and no business logic.
The contract is described in [`docs/FRONTEND_DATA_CONTRACT.md`](../docs/FRONTEND_DATA_CONTRACT.md).

## Routes

| Route | What |
|---|---|
| `/` | search entry, corpus counts, machine-ranked sections from the review queues (labelled as such), categories |
| `/library/` | search · facets (incl. Structure) · sort · results; all state lives in the URL (`?q=…&category=…&structure=…&hide_issues=1`) |
| `/workflow/?id=wf_…&view=overview\|graph\|json` | detail page (from its metadata shard): Overview has "How it works" and "Workflow structure" (health, static analysis). Graph draws resolved connections only, with diagnostics. JSON keeps downloads available, with structural warnings. React Flow is lazy-loaded. |
| `/about/` | how the data is built; discovery ≠ quality; licensing; variants; synthetic |

## Structure

```
web/
├── app/                 layout, pages, global CSS (design tokens, light + dark)
├── src/lib/             data access · search/filter/facets · URL state · JSON actions · labels (presentation only)
├── src/components/      HomeView · LibraryView · FilterPanel · WorkflowCard · WorkflowView · JsonPanel · Chips · States · SiteNav
├── scripts/             sync-data.mjs (artifact copy) · serve-static.mjs (verification server)
└── tests/               vitest + Testing Library (jsdom)
```
