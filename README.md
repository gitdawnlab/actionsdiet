<div align="center">

# ActionsDiet

**Zero-dependency, local-first GitHub Actions billing auditor, whole-minute rounding tax analyzer, 18-rule YAML workflow linter, auto-patch generator, reusable GitHub Action, and runner cost simulator.**

[![CI](https://github.com/gitdawnlab/actionsdiet/actions/workflows/ci.yml/badge.svg)](https://github.com/gitdawnlab/actionsdiet/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-059669.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-24%2B-1D4ED8.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/npm%20dependencies-0-0F172A.svg)](./package.json)

### **[Try Live in Browser (100% Client-Side, Zero Upload) →](https://gitdawnlab.github.io/actionsdiet/)**

**English** | [简体中文](./README_zh.md)

</div>

![ActionsDiet Local FinOps Workbench](./assets/dashboard-en.png)

---

## Why ActionsDiet?

GitHub Actions bills every job by **rounding duration up to the next whole minute** (`Math.ceil(seconds / 60)`). A 14-second `lint`, `format`, or notification micro-job still costs a full billed minute. Combine micro-job splitting with missing `concurrency: cancel-in-progress`, missing `timeout-minutes` (defaulting to 6 hours), duplicate `on: [push, pull_request]` triggers, uncached installs, flaky test retries, and accidental 10x `macos-latest` (`$0.062/min` vs. Linux `$0.006/min`), and teams quietly overpay **30%–70%** every month.

Existing CI observability tools are cloud SaaS platforms requiring broad OAuth access to your private repositories. **ActionsDiet** runs **100% locally** (in your browser via GitHub Pages, on Node.js `24+` / `22.5+`, in Docker, or directly inside your GitHub Actions CI) with **zero npm dependencies**, **zero telemetry**, and a permissive **MIT License** — 100% free for personal, open-source, and commercial engineering teams alike.

## Core Capabilities

- **Live Client-Side Browser Playground**: Open **[gitdawnlab.github.io/actionsdiet](https://gitdawnlab.github.io/actionsdiet/)** to run the real ESM analysis engines locally inside your browser with `localStorage` persistence — zero installation and zero data uploaded to any backend.
- **Drop-In Reusable GitHub Action (`gitdawnlab/actionsdiet@v1`)**: Audit `.github/workflows` on every pull request in 3 lines of YAML, publish PR Step Summaries (`$GITHUB_STEP_SUMMARY`), and export **SARIF 2.1.0** for GitHub Code Scanning.
- **18-Rule Workflow Linter (`AD001`–`AD018`) & One-Click `.patch` Generator**: Audit any `.github/workflows/*.yml` file via Web drag-and-drop, CLI directory scan, or optional read-only GitHub API fetch. Automatically generate mergeable Unified Diffs (`.patch`) and optimized YAML files with estimated monthly minute & USD savings, configurable via `.actionsdiet.json`.
- **Whole-Minute Rounding Tax & Flaky Retry Cost Engine**: Import GitHub Actions Billing/Usage CSVs, job-run duration JSON, or live read-only GitHub API runs. Quantifies exact second-level execution vs. whole-minute billed totals, Top 10 short-job rounding offenders, and flaky retry cost (dollars + engineer wait hours lost) with coherent spend-calibrated savings math.
- **5-Option Runner Cost Simulator**: Model your real second-level job distribution across:
  1. GitHub-Hosted baseline (whole-minute rounding)
  2. GitHub-Hosted after ActionsDiet YAML optimizations
  3. Per-second cloud runners (eliminating rounding tax)
  4. High-speed bare-metal runners (configurable speedup & rate)
  5. Self-hosted hardware (with an interactive stress-test toggle for a hypothetical `$0.002/min` self-hosted platform control-plane fee)
- **Bilingual Local Web Workbench (EN / 中文)**: Served on `127.0.0.1:8793` using Node built-in `node:sqlite`, zero external CDNs, and one-click exports (Markdown executive report, UTF-8 BOM job CSV, merged `.patch` bundle, **SARIF 2.1.0**, and atomic JSON backup/restore).

---

## Quick Start

### Option 1: Try Live in Your Browser (Zero Install, 100% Client-Side)

Launch **[https://gitdawnlab.github.io/actionsdiet/](https://gitdawnlab.github.io/actionsdiet/)** directly in your browser. Load the bundled 12-engineer SaaS team or Monorepo demo, drag-and-drop your own `.github/workflows/*.yml` or Billing CSV, or fetch any public GitHub repo — every byte is processed locally in your browser.

### Option 2: Add the Reusable GitHub Action (3 Lines)

Drop ActionsDiet straight into `.github/workflows/actionsdiet-gate.yml` — zero `npm install`, instant PR Step Summary, and optional SARIF 2.1.0 upload to GitHub Code Scanning:

```yaml
- uses: actions/checkout@v4
- uses: gitdawnlab/actionsdiet@v1
  with:
    path: .github/workflows
    fail-on: critical
    sarif-file: actionsdiet.sarif
```

To upload findings to the GitHub Security tab:

```yaml
- uses: github/codeql-action/upload-sarif@v3
  if: always()
  with:
    sarif_file: actionsdiet.sarif
```

#### `.actionsdiet.json` Project Configuration

Place an optional `.actionsdiet.json` in your repository root (or pass `--config` / `config:`) to suppress expected rules, ignore paths, or customize run cadence and runner rates:

```json
{
  "ignoreRules": ["AD011", "AD012"],
  "ignorePaths": [".github/workflows/legacy-*.yml"],
  "estimatedMonthlyRuns": 180,
  "rates": {
    "linux_2c": 0.006,
    "macos_3c": 0.062
  }
}
```

### Option 3: One-Line Docker Run (Pre-Built GHCR Image)

Pull and run the official non-root Alpine image from GitHub Container Registry, bound strictly to loopback (`127.0.0.1:8793`):

```bash
docker run -p 127.0.0.1:8793:8793 ghcr.io/gitdawnlab/actionsdiet:latest
```

With persistent local SQLite database and exports folders:

```bash
docker run -d --name actionsdiet \
  -p 127.0.0.1:8793:8793 \
  -v "$(pwd)/data:/app/data" \
  -v "$(pwd)/exports:/app/exports" \
  ghcr.io/gitdawnlab/actionsdiet:latest
# Open http://127.0.0.1:8793
```

Or use `docker compose up -d` from a local clone.

### Option 4: Run Locally with Node.js (0 Dependencies)

Requires **Node.js `24+`** (`22.5+` compatible). No `npm install` needed!

```bash
git clone https://github.com/gitdawnlab/actionsdiet.git
cd actionsdiet

# Launch the local Web workbench at http://127.0.0.1:8793
npm start
```

Or run the CLI and tests immediately against the bundled demo workflows and 30-day SaaS team dataset:

```bash
npm run lint:demo      # Audit bundled sample workflows
npm run analyze:demo   # Analyze 30-day SaaS team job runs (rounding tax + flaky cost)
npm test               # Run native Node.js test suite
node scripts/build-pages.mjs  # Build static client-side bundle in dist-pages/
```

Background helper scripts are included under [`scripts/`](./scripts):

```bash
./scripts/start.sh       # Start in background on 127.0.0.1:8793 with health probe
./scripts/backup-db.sh   # Atomic hot SQLite backup to ./exports/
./scripts/stop.sh        # Cleanly stop the background server
```

---

## CLI Reference

Run via `node src/cli/actionsdiet-cli.mjs` or `npm run cli --`:

```bash
# 1. Lint workflows and generate mergeable .patch files
node src/cli/actionsdiet-cli.mjs lint .github/workflows --patch-out ./exports/patches

# 2. Enforce a CI cost gate with SARIF 2.1.0, .actionsdiet.json config, and GitHub Step Summary
node src/cli/actionsdiet-cli.mjs lint .github/workflows \
  --fail-on high \
  --config .actionsdiet.json \
  --sarif ./exports/actionsdiet.sarif \
  --github-summary

# 3. Analyze a GitHub Billing CSV or job-runs JSON and export Markdown report
node src/cli/actionsdiet-cli.mjs analyze samples/saas-team-runs.json --export-md ./exports/audit-report.md
node src/cli/actionsdiet-cli.mjs analyze samples/monorepo-billing.csv

# 4. Run the 5-option Runner Cost Simulator from the terminal
node src/cli/actionsdiet-cli.mjs simulate samples/saas-team-runs.json

# 5. Fetch workflows & recent runs from a public (no token) or private repo (read-only ephemeral token)
node src/cli/actionsdiet-cli.mjs fetch owner/repo --save-db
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

> **Dogfooding**: ActionsDiet's own [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) scores **100/100** against these rules, runs `uses: ./` with SARIF 2.1.0 verification, builds the static Pages playground, tests Node `24` & `26`, and runs a live Docker `/api/health` probe.

---

## Bundled Sample Datasets (`samples/`)

Try every view immediately without uploading private data:

- [`samples/workflows/ci-bloated.yml`](./samples/workflows/ci-bloated.yml) — Bloated Node/TS monorepo CI (double trigger, micro-job splitting, uncached `npm install`, 6x matrix, legacy `@v3`, no timeouts/concurrency).
- [`samples/workflows/release-macos.yml`](./samples/workflows/release-macos.yml) — Non-Apple CLI/docs release burning 10x `macos-latest` minutes with uncached Python and floating `@main`/`@master` actions.
- [`samples/workflows/nightly-cron.yml`](./samples/workflows/nightly-cron.yml) — Runaway `*/15` cron job with `fetch-depth: 0`, uncached Go/Rust, and uncached `docker build`.
- [`samples/workflows/clean-reference.yml`](./samples/workflows/clean-reference.yml) — Clean reference workflow passing best practices (100/100).
- [`samples/saas-team-runs.json`](./samples/saas-team-runs.json) — Realistic 30-day dataset for a 12-engineer SaaS team featuring realistic runner tiers, whole-minute rounding tax, and flaky E2E retries.
- [`samples/monorepo-billing.csv`](./samples/monorepo-billing.csv) — Standard GitHub Actions Billing / Usage CSV sample (~100 rows) for zero-setup CSV import testing.

---

## Architecture & Privacy

- **System Architecture, Static Playground & SQLite Schema**: See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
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
