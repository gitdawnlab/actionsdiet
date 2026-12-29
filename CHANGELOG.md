# Changelog

All notable changes to **ActionsDiet** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
