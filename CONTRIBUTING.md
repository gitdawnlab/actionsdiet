# Contributing to ActionsDiet

Thank you for helping make GitHub Actions billing more transparent and CI workflows leaner! **ActionsDiet** is 100% open-source under the [MIT License](./LICENSE) with zero runtime npm dependencies.

## Engineering Principles

Before opening a PR, please keep our core architectural invariants in mind:

1. **Zero Runtime Dependencies**: ActionsDiet runs purely on Node.js built-ins (`node:http`, `node:sqlite`, `node:fs`, `node:path`, `node:crypto`, `node:test`). Do not introduce runtime packages into `package.json`.
2. **100% Local-First & Private**: Never add telemetry, analytics beacons, remote fonts/CDNs, or code that writes user tokens or workflow files outside local storage.
3. **Pure ESM (`.mjs`)**: Keep all source and test files standard ES modules targeting Node.js `24+` (`22.5+` compatible).
4. **Dogfooding**: Any workflow added under `.github/workflows/` must pass ActionsDiet's own linter cleanly.
5. **Actionable Patches Over Noisy Warnings**: New audit rules (`AD0xx`) should explain concrete minute/USD impact and, whenever safe, emit a valid unified `.patch`.

## Local Development Setup

```bash
git clone https://github.com/gitdawnlab/actionsdiet.git
cd actionsdiet

# Verify Node.js version (24+ recommended, 22.5+ supported)
node -v

# Run unit & integration tests
npm test

# Run CLI smoke checks against bundled samples
npm run lint:demo
npm run analyze:demo

# Start the local Web workbench on http://127.0.0.1:8793
npm run dev
```

## Proposing a New Audit Rule (`AD0xx`)

1. Open a [New Audit Rule Request](https://github.com/gitdawnlab/actionsdiet/issues/new?template=rule_request.yml) with a minimal before/after YAML example and clear cost rationale.
2. Add rule detection logic in `src/engine/`, include a patch generator if auto-remediation is deterministic and safe, and add positive + negative test fixtures in `tests/`.
3. Run `npm test` and `npm run lint:demo` to ensure zero regressions and no false positives against `samples/workflows/clean-reference.yml` or `.github/workflows/ci.yml`.

## Submitting a Pull Request

1. Fork the repository and create a descriptive branch (`feat/rule-ad019-gradle-cache`, `fix/csv-bom-header`).
2. Keep commits focused and run syntax checks + tests before pushing:
   ```bash
   find src tests -name '*.mjs' -print0 | xargs -0 -n 1 node --check
   npm test
   npm run lint:demo
   npm run analyze:demo
   ```
3. Open a pull request against `main` describing the problem, root cause, and verification steps.

## Community & Support

- Questions, FinOps benchmarks, and before/after savings stories: [GitHub Discussions](https://github.com/gitdawnlab/actionsdiet/discussions)
- Bug reports and rule ideas: [GitHub Issues](https://github.com/gitdawnlab/actionsdiet/issues)
