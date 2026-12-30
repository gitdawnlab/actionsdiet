# ActionsDiet Architecture

ActionsDiet is built as a **zero-dependency, local-first FinOps engine** that runs identically across **standard Node.js (`24+`, compatible with `22.5+`) with built-in SQLite (`node:sqlite`)**, **100% client-side web browsers (GitHub Pages)**, **Docker containers (GHCR)**, and a **reusable composite GitHub Action**.

## High-Level Component Layout

```text
actionsdiet/
├── action.yml        # Reusable composite GitHub Action (uses: gitdawnlab/actionsdiet@v1)
├── src/
│   ├── engine/       # Pure isomorphic ESM analysis core (zero node:* imports in shared modules):
│   │                 # sha256, workflow-auditor (AD001-AD018), patch-generator,
│   │                 # billing-analyzer, runner-simulator, report-exporter (MD/CSV/Patch/SARIF)
│   ├── server/       # Zero-dependency node:http REST API + node:sqlite repository layer
│   ├── cli/          # Terminal entrypoint (`actionsdiet` bin) supporting --sarif, --config,
│   │                 # --github-summary, lint, analyze, simulate, and fetch
│   └── web/          # Self-contained bilingual SPA (HTML/CSS/JS, 0 external CDNs)
│                     # + browser-backend.mjs for 100% client-side GitHub Pages execution
├── samples/          # Realistic bloated/clean workflows, 30-day job runs JSON, billing CSV
├── scripts/          # build-pages.mjs (static Pages bundler) + start/stop/backup-db scripts
├── .github/workflows/# ci.yml (dogfood + SARIF + Pages + Docker), pages.yml, docker-publish.yml
├── data/             # Local SQLite database directory (git-ignored)
├── exports/          # Local report/CSV/patch/SARIF/backup output directory (git-ignored)
└── tests/            # Native `node:test` unit, engine, CLI, and HTTP integration tests
```

## Runtime & Storage Decisions

- **Pure Standard ESM & Node.js Built-ins (0 npm packages)**: Eliminates supply-chain bloat, lockfile churn, and native build toolchains (`node-gyp`). Server and CLI rely exclusively on `node:http`, `node:sqlite`, `node:fs`, `node:path`, and `node:test`.
- **Isomorphic Browser-Safe Core (`src/engine/`)**:
  - `sha256.mjs`, `workflow-auditor.mjs`, `patch-generator.mjs`, `billing-analyzer.mjs`, `runner-simulator.mjs`, and `report-exporter.mjs` contain **zero `node:*` imports**.
  - `sha256.mjs` implements pure-JS SHA-256 producing byte-for-byte identical digests to `node:crypto`, allowing identical job deduplication fingerprints in Node.js and in browsers.
- **Dual Persistence Backends (Same `/api/*` Contract)**:
  1. **Local Server Mode (`node:sqlite`)**: Uses `DatabaseSync` initialized with `PRAGMA journal_mode = DELETE; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;` so the database remains portable and safe across local SSDs, Docker bind mounts, and network file shares (SMB/NFS) without unportable `-wal`/`-shm` sidecar locks.
  2. **100% Client-Side Browser Mode (`dist-pages/` on GitHub Pages)**: `scripts/build-pages.mjs` copies `src/web/*`, the 6 browser-safe engines, and `samples/*` into `dist-pages/` and injects `window.__ACTIONSDIET_STATIC__ = true` + `./browser-backend.mjs` before `./app.mjs`. `browser-backend.mjs` wraps `window.fetch` so every `/api/*` call runs locally inside the browser against `localStorage` (`actionsdiet_static_v1`), with identical backup JSON compatibility with SQLite.
- **Deterministic Deduplication**:
  - Imported job runs compute a stable content `fingerprint` (`UNIQUE`), allowing repeated CSV/JSON imports or GitHub API syncs without inflating costs or double-counting runs.

## SQLite Data Model (6 Tables)

| Table | Purpose |
| :--- | :--- |
| `repositories` | Tracks audited repositories (`full_name`, default branch, source type). |
| `workflow_files` | Stores raw YAML, `AD001`–`AD018` findings JSON, patched YAML, unified diff, health score, and estimated monthly savings. |
| `job_runs` | Stores job execution rows with exact `duration_seconds`, whole-minute `billed_minutes` (`ceil(sec / 60)`), `rounding_waste_seconds`, `estimated_cost_usd`, and `is_flaky_retry` flags. |
| `import_batches` | Audit log of every CSV, JSON, demo preset, or GitHub API import batch (row count, inserted, deduplicated). |
| `app_settings` | Key-value store for customizable 2026 runner per-minute rates and simulator parameters (e.g., self-hosted hardware cost, `$0.002/min` platform-fee stress-test flag). |
| `audit_snapshots` | Historical point-in-time FinOps snapshots for before/after optimization tracking. |

## Core Analysis Pipelines

### 1. Workflow Audit, Auto-Patch & SARIF 2.1.0 Pipeline (`AD001`–`AD018`)
1. Reads `.yml` / `.yaml` text locally (CLI file/directory scan, reusable GitHub Action, Web drag-and-drop/paste, or read-only GitHub API fetch) and optionally loads `.actionsdiet.json` (`ignoreRules`, `ignorePaths`, `estimatedMonthlyRuns`, `rates`).
2. Parses workflow triggers, `permissions`, `concurrency`, jobs, `runs-on`, `timeout-minutes`, `strategy.matrix`, and step actions/commands.
3. Evaluates 18 deterministic rules across **Billing Bombs**, **Rounding-Tax Anti-Patterns**, **Caching & Speed**, and **Supply-Chain Hygiene**.
4. Generates an optimized YAML version alongside a standard Unified Diff (`.patch`) ready for `git apply`, plus optional **SARIF 2.1.0** (`results.sarif`) for GitHub Code Scanning and Markdown PR Step Summaries (`$GITHUB_STEP_SUMMARY`).

### 2. Rounding Tax, Flaky Retry & Spend-Calibrated Savings Pipeline
- **Whole-Minute Ceiling**: GitHub Actions rounds each job duration up to the next full minute (`billed_minutes = Math.max(1, Math.ceil(duration_seconds / 60))`). ActionsDiet computes `rounding_waste_seconds = billed_minutes * 60 - duration_seconds` and attributes dollar waste per runner tier.
- **Flaky Detection**: Flags jobs with `run_attempt > 1` or failed runs followed by a passing run on the same `(repo_name, workflow_name, job_name, commit_sha)` tuple, quantifying both runner cost and lost engineer wait hours.
- **Spend-Calibrated Savings**: When real job runs are present (`totalMonthlyCostUsd > 0`), `totalRecoverableMonthlyUsd` is calibrated against observed spend (never exceeding `85%` of real monthly spend), while preserving `staticYamlProjectionUsd` for YAML-only audits.

### 3. 5-Option Runner Cost Simulator
Projects monthly and annual CI spend from your exact second-level duration distribution across:
1. **GitHub-Hosted Baseline** (current whole-minute billing).
2. **GitHub-Hosted + ActionsDiet YAML Patches** (applies estimated workflow reduction).
3. **Per-Second Cloud Runners** (eliminates the whole-minute rounding tax).
4. **High-Speed Bare-Metal Runners** (applies configurable speedup factor + rate).
5. **Self-Hosted Hardware** (fixed monthly hardware budget + toggleable `$0.002/min` platform control-plane fee stress test).

## HTTP API Surface (Server & Static Browser Parity)

All endpoints are served under `/api/*` on `127.0.0.1:8793` in Node mode and intercepted identically by `browser-backend.mjs` in GitHub Pages static mode:
- Health & Dashboard: `GET /api/health`, `GET /api/dashboard`
- Workflows: `GET /api/workflows`, `POST /api/workflows/audit`, `DELETE /api/workflows/:id`
- Ingestion & Sync: `POST /api/import/billing-csv`, `POST /api/import/runs-json`, `POST /api/github/fetch`
- Jobs & Demo: `GET /api/jobs`, `POST /api/demo/load`, `POST /api/demo/reset`
- Simulator & Settings: `GET|POST /api/simulator`, `GET|PATCH /api/settings`
- Exports & Recovery: `GET /api/export/{report.md,jobs.csv,patches.patch,results.sarif,backup.json,ci-gate.yml}`, `POST /api/import/backup`
