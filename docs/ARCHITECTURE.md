# ActionsDiet Architecture

ActionsDiet is built as a **zero-dependency, local-first FinOps engine** running on standard Node.js (`24+`, compatible with `22.5+`) and built-in SQLite (`node:sqlite`).

## High-Level Component Layout

```text
actionsdiet/
├── src/
│   ├── engine/       # Pure ESM analysis core (YAML parser, AD001-AD018 linter,
│   │                 # unified diff patcher, billing CSV/JSON parsers, rounding-tax
│   │                 # & flaky calculators, 5-option runner cost simulator)
│   ├── server/       # Zero-dependency node:http REST API + SQLite repository layer
│   ├── cli/          # Terminal entrypoint (`actionsdiet` bin) for local & CI gate use
│   └── web/          # Self-contained bilingual SPA (HTML/CSS/JS, 0 external CDNs)
├── samples/          # Realistic bloated/clean workflows, 30-day job runs JSON, billing CSV
├── scripts/          # Local start/stop/hot-backup helper scripts
├── data/             # Local SQLite database directory (git-ignored)
├── exports/          # Local report/CSV/patch/backup output directory (git-ignored)
└── tests/            # Native `node:test` unit, engine, CLI, and HTTP integration tests
```

## Runtime & Storage Decisions

- **Pure Node.js Built-ins (0 npm packages)**: Eliminates supply-chain bloat, lockfile churn, and native build toolchains (`node-gyp`). Everything relies on standard `node:http`, `node:sqlite`, `node:fs`, `node:path`, `node:crypto`, and `node:test`.
- **SQLite with SMB/Network-Share-Safe Journaling**:
  - Uses `DatabaseSync` from `node:sqlite`.
  - Initializes with `PRAGMA journal_mode = DELETE; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;` so the database remains safe across local SSDs, Docker bind mounts, and network file shares (SMB/NFS) without leaving unportable `-wal`/`-shm` sidecar locks.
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

### 1. Workflow Audit & Auto-Patch Pipeline (`AD001`–`AD018`)
1. Reads `.yml` / `.yaml` text locally (CLI file/directory scan, Web drag-and-drop/paste, or read-only GitHub API fetch).
2. Parses workflow triggers, `permissions`, `concurrency`, jobs, `runs-on`, `timeout-minutes`, `strategy.matrix`, and step actions/commands.
3. Evaluates 18 deterministic rules across **Billing Bombs**, **Rounding-Tax Anti-Patterns**, **Caching & Speed**, and **Supply-Chain Hygiene**.
4. Generates an optimized YAML version (injecting safe fixes like `concurrency`, `timeout-minutes`, `paths-ignore`, `cache`, `npm ci`, and `permissions`) alongside a standard Unified Diff (`.patch`) ready for `git apply`.

### 2. Rounding Tax & Flaky Retry Cost Pipeline
- **Whole-Minute Ceiling**: GitHub Actions rounds each job duration up to the next full minute (`billed_minutes = Math.max(1, Math.ceil(duration_seconds / 60))`). ActionsDiet computes `rounding_waste_seconds = billed_minutes * 60 - duration_seconds` and attributes dollar waste per runner tier.
- **Flaky Detection**: Flags jobs with `run_attempt > 1` or failed runs followed by a passing run on the same `(repo_name, workflow_name, job_name, commit_sha)` tuple, quantifying both runner cost and lost engineer wait hours.

### 3. 5-Option Runner Cost Simulator
Projects monthly and annual CI spend from your exact second-level duration distribution across:
1. **GitHub-Hosted Baseline** (current whole-minute billing).
2. **GitHub-Hosted + ActionsDiet YAML Patches** (applies estimated workflow reduction).
3. **Per-Second Cloud Runners** (eliminates the whole-minute rounding tax).
4. **High-Speed Bare-Metal Runners** (applies configurable speedup factor + rate).
5. **Self-Hosted Hardware** (fixed monthly hardware budget + toggleable `$0.002/min` platform control-plane fee stress test).

## HTTP API Surface

All endpoints are served under `/api/*` on `127.0.0.1:8793` by default:
- Health & Dashboard: `GET /api/health`, `GET /api/dashboard`
- Workflows: `GET /api/workflows`, `POST /api/workflows/audit`, `DELETE /api/workflows/:id`
- Ingestion & Sync: `POST /api/import/billing-csv`, `POST /api/import/runs-json`, `POST /api/github/fetch`
- Jobs & Demo: `GET /api/jobs`, `POST /api/demo/load`, `POST /api/demo/reset`
- Simulator & Settings: `GET|POST /api/simulator`, `GET|PATCH /api/settings`
- Exports & Recovery: `GET /api/export/{report.md,jobs.csv,patches.patch,backup.json,ci-gate.yml}`, `POST /api/import/backup`
