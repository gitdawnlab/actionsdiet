<div align="center">

# ActionsDiet

**Zero-dependency, local-first GitHub Actions billing auditor, whole-minute rounding tax analyzer, 18-rule YAML workflow linter, auto-patch generator, and runner cost simulator.**

[![CI](https://github.com/gitdawnlab/actionsdiet/actions/workflows/ci.yml/badge.svg)](https://github.com/gitdawnlab/actionsdiet/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-059669.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-24%2B-1D4ED8.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/npm%20dependencies-0-0F172A.svg)](./package.json)

**English** | [简体中文](./README_zh.md)

</div>

![ActionsDiet Local FinOps Workbench](./assets/dashboard-en.png)

---

## Why ActionsDiet?

GitHub Actions bills every job by **rounding duration up to the next whole minute** (`Math.ceil(seconds / 60)`). A 14-second `lint`, `format`, or notification micro-job still costs a full billed minute. Combine micro-job splitting with missing `concurrency: cancel-in-progress`, missing `timeout-minutes` (defaulting to 6 hours), duplicate `on: [push, pull_request]` triggers, uncached installs, flaky test retries, and accidental 10x `macos-latest` (`$0.062/min` vs. Linux `$0.006/min`), and teams quietly overpay **30%–70%** every month.

Existing CI observability tools are cloud SaaS platforms requiring broad OAuth access to your private repositories. **ActionsDiet** runs **100% locally** on standard Node.js (`24+`, `22.5+` compatible) with **zero npm dependencies**, **zero telemetry**, and a permissive **MIT License** — free for personal, open-source, and commercial engineering teams alike.

## Core Capabilities

- **18-Rule Workflow Linter (`AD001`–`AD018`) & One-Click `.patch` Generator**: Audit any `.github/workflows/*.yml` file via Web drag-and-drop, CLI directory scan, or optional read-only GitHub API fetch. Automatically generate mergeable Unified Diffs (`.patch`) and optimized YAML files with estimated monthly minute & USD savings.
- **Whole-Minute Rounding Tax & Flaky Retry Cost Engine**: Import GitHub Actions Billing/Usage CSVs, job-run duration JSON, or live read-only GitHub API runs. Quantifies exact second-level execution vs. whole-minute billed totals, Top 10 short-job rounding offenders, and flaky retry cost (dollars + engineer wait hours lost).
- **5-Option Runner Cost Simulator**: Model your real second-level job distribution across:
  1. GitHub-Hosted baseline (whole-minute rounding)
  2. GitHub-Hosted after ActionsDiet YAML optimizations
  3. Per-second cloud runners (eliminating rounding tax)
  4. High-speed bare-metal runners (configurable speedup & rate)
  5. Self-hosted hardware (with an interactive stress-test toggle for a hypothetical `$0.002/min` self-hosted platform control-plane fee)
- **Zero-Dependency CLI for CI Gates**: Drop `actionsdiet lint .github/workflows --fail-on critical` straight into pull request checks.
- **Bilingual Local Web Workbench (EN / 中文)**: Served on `127.0.0.1:8793` using Node built-in `node:sqlite`, zero external CDNs, and one-click exports (Markdown executive report, UTF-8 BOM job CSV, merged `.patch` bundle, and atomic JSON backup/restore).

---

## Quick Start

### Option 1: Run Locally with Node.js (Recommended, 0 Dependencies)

Requires **Node.js `24+`** (`22.5+` compatible). No `npm install` needed!

```bash
git clone https://github.com/gitdawnlab/actionsdiet.git
cd actionsdiet

# Launch the local Web workbench at http://127.0.0.1:8793
npm start
```

Or run the CLI immediately against the bundled realistic demo workflows and 30-day SaaS team dataset:

```bash
# Audit the bundled sample workflows (bloated + clean reference)
npm run lint:demo

# Analyze the bundled 30-day SaaS team job runs (rounding tax + flaky cost)
npm run analyze:demo

# Run the native Node test suite
npm test
```

Background helper scripts are also included under [`scripts/`](./scripts):

```bash
./scripts/start.sh       # Start in background on 127.0.0.1:8793 with health probe
./scripts/backup-db.sh   # Atomic hot SQLite backup to ./exports/
./scripts/stop.sh        # Cleanly stop the background server
```

### Option 2: Run with Docker Compose

`docker-compose.yml` runs a non-root `node:24-alpine` container bound strictly to loopback (`127.0.0.1:8793:8793`) with persistent `./data` and `./exports` volumes:

```bash
docker compose up -d
# Open http://127.0.0.1:8793
```

Or build and run directly with Docker:

```bash
docker build -t actionsdiet:1.0.0 .
docker run -d --name actionsdiet \
  -p 127.0.0.1:8793:8793 \
  -v "$(pwd)/data:/app/data" \
  -v "$(pwd)/exports:/app/exports" \
  actionsdiet:1.0.0
```

---

## CLI Reference

You can run the CLI via `node src/cli/actionsdiet-cli.mjs` or `npm run cli --`:

```bash
# 1. Lint workflows and generate mergeable .patch files
node src/cli/actionsdiet-cli.mjs lint .github/workflows --patch-out ./exports/patches

# 2. Enforce a CI cost gate (fail PR on Critical or High findings)
node src/cli/actionsdiet-cli.mjs lint .github/workflows --fail-on high

# 3. Analyze a GitHub Billing CSV or job-runs JSON and export Markdown report
node src/cli/actionsdiet-cli.mjs analyze samples/saas-team-runs.json --export-md ./exports/audit-report.md
node src/cli/actionsdiet-cli.mjs analyze samples/monorepo-billing.csv

# 4. Run the 5-option Runner Cost Simulator from the terminal
node src/cli/actionsdiet-cli.mjs simulate samples/saas-team-runs.json

# 5. Fetch workflows & recent runs from a public (no token) or private repo (read-only ephemeral token)
node src/cli/actionsdiet-cli.mjs fetch owner/repo --save-db
```

### Embedding ActionsDiet in Your Own GitHub Actions CI

```yaml
- name: Audit workflow cost hygiene with ActionsDiet
  run: |
    git clone --depth 1 https://github.com/gitdawnlab/actionsdiet.git /tmp/actionsdiet
    node /tmp/actionsdiet/src/cli/actionsdiet-cli.mjs lint .github/workflows --fail-on critical
```

---

## The 18 Workflow Audit Rules (`AD001`–`AD018`)

| Rule ID | Severity | What It Catches | Why It Costs You |
| :--- | :--- | :--- | :--- |
| `AD001` | Critical | Job missing `timeout-minutes` | Hung tests default to 360 minutes (6 hours) of billing |
| `AD002` | High | Missing `concurrency: cancel-in-progress: true` | Rapid pushes run redundant full pipelines in parallel |
| `AD003` | High | Non-Apple/Xcode jobs using `macos-latest` | 10x cost multiplier (`$0.062/min` vs. Linux `$0.006/min`) |
| `AD004` | Medium | Cross-platform tasks unnecessarily on `windows-latest` | Higher runner rate (`$0.010/min`) and slower startup |
| `AD005` | High | `actions/setup-node` without `cache` | Re-downloads full dependency trees on every run |
| `AD006` | High | `actions/setup-python` without `cache` | Repeats `pip`/`poetry` wheel downloads and builds |
| `AD007` | Medium | Go / Rust jobs without build/module cache | Recompiles dependencies from scratch each run |
| `AD008` | Medium | Using `npm install` instead of `npm ci` | Slower installs and non-deterministic lockfile resolution |
| `AD009` | High | Oversized `strategy.matrix` (`>= 6` combos) on every PR | Multiplies runner minutes linearly on every draft push |
| `AD010` | High | Micro-job splitting (`<= 3` step tiny parallel jobs) | Triggers severe whole-minute ceiling rounding tax |
| `AD011` | Medium | Missing `paths-ignore` on `push`/`pull_request` | README/docs edits trigger full test & build suites |
| `AD012` | Low | Unnecessary `fetch-depth: 0` full git history clone | Slows checkout and burns extra minutes on large repos |
| `AD013` | Critical | `on: [push, pull_request]` without `push.branches` | Every PR commit triggers two identical CI runs (2x cost) |
| `AD014` | Medium | `docker build` without Buildx GHA layer cache | Rebuilds unchanged container layers every single run |
| `AD015` | Medium | Missing minimal `permissions:` declaration | Over-privileged `GITHUB_TOKEN` by default |
| `AD016` | Medium | Third-party Action pinned to `@main` or `@master` | Floating upstream supply-chain & breakage risk |
| `AD017` | Low | Legacy `actions/checkout@v2\|v3` or `setup-node@v2\|v3` | Outdated Node runtime deprecation and slower actions |
| `AD018` | High | High-frequency `schedule` cron (`*/5`, `*/15`, hourly) | Runs thousands of idle monthly invocations 24/7 |

> **Dogfooding**: ActionsDiet's own [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) is audited against these rules and verifies both Node `24` & `26` matrices plus a live Docker container `/api/health` smoke check.

---

## Bundled Sample Datasets (`samples/`)

Try every view immediately without uploading private data:

- [`samples/workflows/ci-bloated.yml`](./samples/workflows/ci-bloated.yml) — Bloated Node/TS monorepo CI (double trigger, micro-job splitting, uncached `npm install`, 6x matrix, legacy `@v3`, no timeouts/concurrency).
- [`samples/workflows/release-macos.yml`](./samples/workflows/release-macos.yml) — Non-Apple CLI/docs release burning 10x `macos-latest` minutes with uncached Python and floating `@main`/`@master` actions.
- [`samples/workflows/nightly-cron.yml`](./samples/workflows/nightly-cron.yml) — Runaway `*/15` cron job with `fetch-depth: 0`, uncached Go/Rust, and uncached `docker build`.
- [`samples/workflows/clean-reference.yml`](./samples/workflows/clean-reference.yml) — Clean reference workflow passing best practices.
- [`samples/saas-team-runs.json`](./samples/saas-team-runs.json) — 30-day realistic dataset (~220 jobs) for a 12-person SaaS team featuring heavy 12–28s micro-job rounding tax, flaky E2E retries, and `macos-latest` cost spikes.
- [`samples/monorepo-billing.csv`](./samples/monorepo-billing.csv) — Standard GitHub Actions Billing / Usage CSV sample (~100 rows) for zero-setup CSV import testing.

---

## Architecture & Privacy

- **System Architecture & SQLite Schema**: See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
- **Privacy & Zero-Telemetry Guarantees**: See [docs/PRIVACY.md](./docs/PRIVACY.md)
- **Security Policy**: See [SECURITY.md](./SECURITY.md)
- **Changelog**: See [CHANGELOG.md](./CHANGELOG.md)

## Contributing & Community

Contributions of new audit rules (`AD0xx`), CSV format adapters, runner pricing updates, and bug fixes are warmly welcome!

- Read [CONTRIBUTING.md](./CONTRIBUTING.md) to get started.
- Report bugs or propose rules via [GitHub Issues](https://github.com/gitdawnlab/actionsdiet/issues).
- Share your CI bill reductions or ask questions in [GitHub Discussions](https://github.com/gitdawnlab/actionsdiet/discussions).

## License

Released under the [MIT License](./LICENSE) — 100% free and open-source for personal and commercial use.
