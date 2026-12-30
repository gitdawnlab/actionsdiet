# Changelog

All notable changes to **ActionsDiet** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2026-12-30

### Added
- **100% Client-Side GitHub Pages Live Playground (`https://gitdawnlab.github.io/actionsdiet/`)**:
  - Added `src/web/browser-backend.mjs` to transparently intercept `/api/*` requests in static browser mode and run the real pure-ESM ActionsDiet engines locally with `localStorage` persistence (`actionsdiet_static_v1`), including public GitHub repo fetching via browser CORS.
  - Added zero-dependency static bundler `scripts/build-pages.mjs` (generating `dist-pages/` with `.nojekyll`, relative `./` asset paths, browser-safe engine verification, and sample workflow manifest) plus `.github/workflows/pages.yml` for automated GitHub Pages deployment.
  - Added subtle static-mode indicators in the Web UI and hid server-disk `Save to exports/` buttons when running client-side.
- **Browser-Safe Isomorphic SHA-256 (`src/engine/sha256.mjs`)**: Pure-JS zero-dependency SHA-256 producing byte-for-byte identical hashes to `node:crypto`, removing all `node:*` imports from browser-shared engines.
- **Reusable GitHub Action (`action.yml`)**: Drop-in 3-line composite Action (`uses: gitdawnlab/actionsdiet@v1`) with `path`, `fail-on`, `sarif-file`, `config`, and `step-summary` inputs plus `score`, `findings-count`, `critical-count`, `high-count`, and `sarif-file` outputs.
- **SARIF 2.1.0 & `.actionsdiet.json` Support**:
  - Added `generateSarifReport(workflows)` and `GET /api/export/results.sarif` (`application/sarif+json`) plus a **SARIF 2.1.0** export card in the Web workbench.
  - Added CLI flags `--sarif <file>`, `--config <path>` (auto-loading `.actionsdiet.json` for `ignoreRules`, `ignorePaths`, `estimatedMonthlyRuns`, and `rates`), and `--github-summary` (`$GITHUB_STEP_SUMMARY`).
- **Official GHCR Docker Publishing (`.github/workflows/docker-publish.yml`)**: Automatically builds and pushes `ghcr.io/gitdawnlab/actionsdiet:latest` and semantic version tags on releases, `v*` tags, and manual dispatch.
- **Enhanced CI Dogfooding (`.github/workflows/ci.yml`)**: Executes `uses: ./` with SARIF 2.1.0 validation and `node scripts/build-pages.mjs` bundle verification alongside Node `24`/`26` tests and live Docker `/api/health` probing, while keeping `ci.yml` at a **100/100** audit score.

### Changed
- **Calibrated KPI & Demo Math Coherence**: Upgraded `samples/saas-team-runs.json` to a realistic 12-engineer SaaS 30-day CI workload and calibrated `totalRecoverableMonthlyUsd` in `analyzeJobRuns()` against observed `totalMonthlyCostUsd` (preserving uncalibrated `staticYamlProjectionUsd` for YAML-only audits).

## [1.0.0] - 2026-12-30

Initial open-source release under the **MIT License** — 100% free, local-first, zero npm dependencies.

### Added
- **18-Rule GitHub Actions Workflow Linter (`AD001`–`AD018`)**:
  - Detects missing `timeout-minutes` (`AD001`), missing `concurrency: cancel-in-progress` (`AD002`), non-Apple 10x `macos-latest` usage (`AD003`), unnecessary `windows-latest` (`AD004`), uncached Node/Python/Go/Rust builds (`AD005`–`AD007`), `npm install` vs `npm ci` (`AD008`), oversized PR matrices (`AD009`), micro-job splitting rounding-tax traps (`AD010`), missing `paths-ignore` (`AD011`), unnecessary `fetch-depth: 0` (`AD012`), duplicate `push` + `pull_request` triggers (`AD013`), uncached `docker build` (`AD014`), missing `permissions:` (`AD015`), floating `@main`/`@master` third-party actions (`AD016`), outdated `v2`/`v3` official actions (`AD017`), and high-frequency cron schedules (`AD018`).
- **One-Click Auto-Patch Generator**: Produces mergeable Unified Diffs (`.patch`) and full optimized YAML files with estimated monthly minute and USD savings.
- **Whole-Minute Rounding Tax & Flaky Retry Cost Engine**:
  - Local ingestion for GitHub Actions Billing / Usage CSV, job-run duration JSON, and optional read-only GitHub REST API sync (tokens are never persisted to disk).
  - Computes exact second-level duration vs. whole-minute ceiling (`Math.ceil(seconds / 60)`), Top 10 rounding-tax offenders, same-SHA/retry flaky cost & developer wait-hours lost, and 30-day trends.
- **5-Option Runner Cost Simulator**: Compares baseline GitHub-hosted, YAML-optimized GitHub-hosted, per-second cloud runners, high-speed bare-metal runners, and self-hosted hardware — including an interactive stress-test toggle for a hypothetical `$0.002/min` self-hosted platform control-plane fee.
- **Zero-Dependency CLI (`actionsdiet`)**: Supports `lint` (with `--patch-out` and `--fail-on` CI gate), `analyze`, `simulate`, and `fetch`.
- **Bilingual Local Web Workbench (EN / 中文)**: Served on `127.0.0.1:8793` with zero external CDNs, custom SVG favicon, keyboard shortcuts, and 6 interactive FinOps views backed by Node built-in `node:sqlite`.
- **Exports & Transactional Backup**: One-click Markdown executive report, UTF-8 BOM job cost CSV, merged `.patch` bundle, full JSON backup, and atomic restore.
- **Docker & Community Templates**: Alpine non-root `Dockerfile`, loopback-bound `docker-compose.yml`, self-audited green GitHub Actions CI (`ci.yml`), realistic sample workflows and datasets, and structured issue templates.
