import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { sha256Hex } from '../src/engine/sha256.mjs';
import {
  RULES,
  parseWorkflowYaml,
  auditWorkflowYaml,
  hasBareNpmInstall,
} from '../src/engine/workflow-auditor.mjs';
import {
  createUnifiedDiff,
  generateWorkflowPatch,
} from '../src/engine/patch-generator.mjs';
import {
  GITHUB_API_ORIGIN,
  validateRepoSlug,
  fetchGitHubRepoData,
} from '../src/engine/github-fetcher.mjs';
import {
  generateMarkdownAuditReport,
  generateJobsCsv,
  generateCombinedPatchBundle,
  generateCiGateYaml,
  generateSarifReport,
} from '../src/engine/report-exporter.mjs';
import {
  DEFAULT_RUNNER_RATES,
  sanitizeRunnerRates,
  classifyRunnerTier,
  buildJobFingerprint,
  parseBillingCsv,
  parseRunsJson,
  analyzeJobRuns,
} from '../src/engine/billing-analyzer.mjs';
import {
  DEFAULT_SIMULATOR_PARAMS,
  sanitizeSimulatorParams,
  simulateRunnerCosts,
} from '../src/engine/runner-simulator.mjs';

const TESTS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SAMPLES_DIR = path.resolve(TESTS_DIR, '../samples');
const ENGINE_DIR = path.resolve(TESTS_DIR, '../src/engine');
const ACTION_YML_PATH = path.resolve(TESTS_DIR, '../action.yml');

/**
 * Helper: run a real `git apply --check` and `git apply` inside a reusable or
 * disposable git workspace strictly within TESTS_DIR.
 */
function verifyRealGitApply(filesMap, unifiedDiff, expectedMap, sharedGitDir = null) {
  const ownsDir = !sharedGitDir;
  const tmpDir = sharedGitDir || fs.mkdtempSync(path.join(TESTS_DIR, '.tmp-git-apply-'));
  try {
    if (ownsDir) {
      execFileSync('git', ['init', '-q'], { cwd: tmpDir, stdio: 'pipe' });
    }
    for (const [relPath, originalText] of Object.entries(filesMap)) {
      const fullTarget = path.join(tmpDir, relPath);
      fs.mkdirSync(path.dirname(fullTarget), { recursive: true });
      fs.writeFileSync(fullTarget, originalText, 'utf8');
    }

    const patchFile = path.join(tmpDir, 'fix.patch');
    fs.writeFileSync(patchFile, unifiedDiff, 'utf8');

    execFileSync('git', ['apply', '--check', patchFile], { cwd: tmpDir, stdio: 'pipe' });
    execFileSync('git', ['apply', patchFile], { cwd: tmpDir, stdio: 'pipe' });

    for (const [relPath, expectedText] of Object.entries(expectedMap)) {
      const actual = fs.readFileSync(path.join(tmpDir, relPath), 'utf8');
      assert.equal(actual, expectedText);
    }
  } finally {
    if (ownsDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } else {
      for (const relPath of Object.keys(filesMap)) {
        fs.rmSync(path.join(tmpDir, relPath), { force: true });
      }
      fs.rmSync(path.join(tmpDir, 'fix.patch'), { force: true });
    }
  }
}

function ruleIdsOf(auditResult) {
  return auditResult.findings.map((f) => f.ruleId);
}

// ===========================================================================
// 1. Workflow Auditor (AD001 - AD018, False-Positive Guards, Parser Edge Cases)
// ===========================================================================

describe('workflow-auditor: RULES catalog & contract', () => {
  it('exports exactly 18 frozen rules AD001..AD018 with valid metadata', () => {
    assert.equal(RULES.length, 18);
    assert.ok(Object.isFrozen(RULES));

    const expectedIds = Array.from({ length: 18 }, (_, i) => `AD${String(i + 1).padStart(3, '0')}`);
    assert.deepEqual(
      RULES.map((r) => r.id),
      expectedIds
    );

    const validSeverities = new Set(['critical', 'high', 'medium', 'low']);
    const validCategories = new Set(['cost', 'speed', 'safety']);

    for (const rule of RULES) {
      assert.ok(validSeverities.has(rule.severity), `invalid severity on ${rule.id}`);
      assert.ok(validCategories.has(rule.category), `invalid category on ${rule.id}`);
      assert.ok(typeof rule.titleEn === 'string' && rule.titleEn.length > 5);
      assert.ok(typeof rule.titleZh === 'string' && rule.titleZh.length > 3);
    }
  });
});

describe('workflow-auditor: AD001 - AD008 rules & false-positive guards', () => {
  it('AD001: flags jobs missing timeout-minutes and skips jobs with timeout or reusable workflow callers', () => {
    const yaml = `
name: Timeout Test
on:
  push:
    branches: [main]
    paths-ignore: ['**/*.md']
permissions:
  contents: read
concurrency:
  group: ci-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  no_timeout:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: echo ok
  with_timeout:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - run: echo ok
  reusable_call:
    uses: org/repo/.github/workflows/deploy.yml@v1
`;
    const res = auditWorkflowYaml(yaml);
    const ad001 = res.findings.filter((f) => f.ruleId === 'AD001');
    assert.equal(ad001.length, 1);
    assert.equal(ad001[0].jobId, 'no_timeout');
    assert.equal(ad001[0].severity, 'critical');
    assert.equal(ad001[0].autoFixable, true);
    assert.ok(ad001[0].estMonthlySavingsUsd > 0);
  });

  it('AD002: flags missing concurrency or cancel-in-progress: false, passes when enabled', () => {
    const missingYaml = `
name: No Concurrency
on:
  pull_request:
    paths-ignore: ['**/*.md']
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - run: echo hi
`;
    const res1 = auditWorkflowYaml(missingYaml);
    assert.ok(ruleIdsOf(res1).includes('AD002'));

    const disabledYaml = `
name: Concurrency Without Cancel
on:
  pull_request:
    paths-ignore: ['**/*.md']
permissions:
  contents: read
concurrency:
  group: ci-\${{ github.ref }}
  cancel-in-progress: false
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - run: echo hi
`;
    const res2 = auditWorkflowYaml(disabledYaml);
    assert.ok(ruleIdsOf(res2).includes('AD002'));

    const okYaml = disabledYaml.replace('cancel-in-progress: false', 'cancel-in-progress: true');
    const res3 = auditWorkflowYaml(okYaml);
    assert.ok(!ruleIdsOf(res3).includes('AD002'));
  });

  it('AD003: flags non-Apple macOS job and guards legitimate Xcode/Swift/iOS macOS jobs', () => {
    const wastefulMacYaml = `
name: Wasteful macOS
on:
  push:
    branches: [main]
    paths-ignore: ['**/*.md']
permissions:
  contents: read
concurrency:
  group: mac-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  web_test:
    runs-on: macos-14
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: 'npm'
      - run: npm ci && npm test
`;
    const wasteful = auditWorkflowYaml(wastefulMacYaml);
    const ad003 = wasteful.findings.filter((f) => f.ruleId === 'AD003');
    assert.equal(ad003.length, 1);
    assert.equal(ad003[0].jobId, 'web_test');
    assert.ok(ad003[0].estMonthlySavingsUsd > 0);

    const appleXcodeYaml = `
name: iOS Build
on:
  push:
    branches: [main]
    paths-ignore: ['**/*.md']
permissions:
  contents: read
concurrency:
  group: ios-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  ios_archive:
    runs-on: macos-14
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v4
      - run: pod install && xcodebuild -workspace App.xcworkspace -scheme App test
`;
    const apple = auditWorkflowYaml(appleXcodeYaml);
    assert.ok(!ruleIdsOf(apple).includes('AD003'));
  });

  it('AD004: flags cross-platform job on Windows runner and guards legitimate Windows/MSBuild/PowerShell jobs', () => {
    const wastefulWinYaml = `
name: Wasteful Windows
on:
  push:
    branches: [main]
    paths-ignore: ['**/*.md']
permissions:
  contents: read
concurrency:
  group: win-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  lint:
    runs-on: windows-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: 'npm'
      - run: npm ci && npm run lint
`;
    const wasteful = auditWorkflowYaml(wastefulWinYaml);
    assert.ok(ruleIdsOf(wasteful).includes('AD004'));

    const legitimateDotnetYaml = `
name: Windows Native
on:
  push:
    branches: [main]
    paths-ignore: ['**/*.md']
permissions:
  contents: read
concurrency:
  group: win-native-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  build_win:
    runs-on: windows-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
      - run: msbuild MyApp.sln /p:Configuration=Release
`;
    const legit1 = auditWorkflowYaml(legitimateDotnetYaml);
    assert.ok(!ruleIdsOf(legit1).includes('AD004'));

    const legitimatePsYaml = `
name: PowerShell Check
on:
  push:
    branches: [main]
    paths-ignore: ['**/*.md']
permissions:
  contents: read
concurrency:
  group: ps-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  ps_job:
    runs-on: windows-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          cache: 'npm'
      - shell: powershell
        run: Write-Host "Running on Windows"
`;
    const legit2 = auditWorkflowYaml(legitimatePsYaml);
    assert.ok(!ruleIdsOf(legit2).includes('AD004'));
  });

  it('AD005 & AD006: detect missing cache on setup-node and setup-python, respect built-in or manual cache', () => {
    const missingCacheYaml = `
name: Node and Python
on:
  push:
    branches: [main]
    paths-ignore: ['**/*.md']
permissions:
  contents: read
concurrency:
  group: np-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  web_and_ml:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
      - uses: actions/setup-python@v5
        with:
          python-version: '3.12'
      - run: npm ci && pytest
`;
    const res = auditWorkflowYaml(missingCacheYaml);
    assert.ok(ruleIdsOf(res).includes('AD005'));
    assert.ok(ruleIdsOf(res).includes('AD006'));

    const cachedYaml = `
name: Cached Node and Python
on:
  push:
    branches: [main]
    paths-ignore: ['**/*.md']
permissions:
  contents: read
concurrency:
  group: np-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  web_and_ml:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'npm'
      - uses: actions/setup-python@v5
        with:
          python-version: '3.12'
          cache: 'pip'
      - run: npm ci && pytest
`;
    const cached = auditWorkflowYaml(cachedYaml);
    assert.ok(!ruleIdsOf(cached).includes('AD005'));
    assert.ok(!ruleIdsOf(cached).includes('AD006'));
  });

  it('AD007: detects Go and Rust builds missing dependency cache and passes when cached', () => {
    const uncachedGoRust = `
name: Go and Rust
on:
  push:
    branches: [main]
    paths-ignore: ['**/*.md']
permissions:
  contents: read
concurrency:
  group: gr-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  go_job:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-go@v5
        with:
          go-version: '1.23'
      - run: go test ./...
      - run: go vet ./...
  rust_job:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
      - uses: dtolnay/rust-toolchain@stable
      - run: cargo test --workspace
      - run: cargo clippy
`;
    const res = auditWorkflowYaml(uncachedGoRust);
    const ad007 = res.findings.filter((f) => f.ruleId === 'AD007');
    assert.equal(ad007.length, 2);
    assert.deepEqual(
      ad007.map((f) => f.jobId).sort(),
      ['go_job', 'rust_job']
    );

    const cachedGoRust = `
name: Go and Rust Cached
on:
  push:
    branches: [main]
    paths-ignore: ['**/*.md']
permissions:
  contents: read
concurrency:
  group: gr-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  go_job:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-go@v5
        with:
          go-version: '1.23'
          cache: true
      - run: go test ./...
      - run: go vet ./...
  rust_job:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
      - uses: dtolnay/rust-toolchain@stable
      - uses: Swatinem/rust-cache@v2
      - run: cargo test --workspace
`;
    const res2 = auditWorkflowYaml(cachedGoRust);
    assert.ok(!ruleIdsOf(res2).includes('AD007'));
  });

  it('AD008 & hasBareNpmInstall: detects bare npm install/i and guards global, package-specific, echo, and comments', () => {
    assert.equal(hasBareNpmInstall('npm install'), true);
    assert.equal(hasBareNpmInstall('npm i --no-audit'), true);
    assert.equal(hasBareNpmInstall('CI=true npm install --prefix apps/web'), true);
    assert.equal(hasBareNpmInstall('cd web && npm install && npm test'), true);

    assert.equal(hasBareNpmInstall('npm ci'), false);
    assert.equal(hasBareNpmInstall('npm install -g typescript'), false);
    assert.equal(hasBareNpmInstall('npm install --save-dev vitest'), false);
    assert.equal(hasBareNpmInstall('npm install lodash'), false);
    assert.equal(hasBareNpmInstall('echo "npm install"'), false);
    assert.equal(hasBareNpmInstall('# npm install'), false);

    const yaml = `
name: NPM Install
on:
  push:
    branches: [main]
    paths-ignore: ['**/*.md']
permissions:
  contents: read
concurrency:
  group: npm-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  build:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          cache: 'npm'
      - run: |
          # npm install comment ignored
          npm install -g vercel
          npm install
          npm test
`;
    const res = auditWorkflowYaml(yaml);
    const ad008 = res.findings.filter((f) => f.ruleId === 'AD008');
    assert.equal(ad008.length, 1);
    assert.equal(ad008[0].autoFixable, true);
  });
});

describe('workflow-auditor: AD009 - AD018 rules & false-positive guards', () => {
  it('AD009: flags large unbounded strategy.matrix (>= 6 combos) and respects exclude/small/guarded matrices', () => {
    const bigMatrix = `
name: Big Matrix
on:
  pull_request:
    paths-ignore: ['**/*.md']
permissions:
  contents: read
concurrency:
  group: mx-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  test:
    runs-on: \${{ matrix.os }}
    timeout-minutes: 15
    strategy:
      fail-fast: false
      matrix:
        os: [ubuntu-latest, ubuntu-22.04]
        node: [18, 20, 22]
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: \${{ matrix.node }}
          cache: 'npm'
      - run: npm ci && npm test
`;
    const res = auditWorkflowYaml(bigMatrix);
    assert.equal(res.jobs[0].matrixSize, 6);
    assert.ok(ruleIdsOf(res).includes('AD009'));

    const guardedMatrix = `
name: Guarded Matrix
on:
  push:
    branches: [main]
    paths-ignore: ['**/*.md']
permissions:
  contents: read
concurrency:
  group: mx-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  test:
    if: github.event_name != 'pull_request'
    runs-on: ubuntu-latest
    timeout-minutes: 15
    strategy:
      max-parallel: 2
      matrix:
        node: [18, 20, 22]
        db: [pg15, pg16]
    steps:
      - uses: actions/checkout@v4
      - run: echo ok
`;
    const res2 = auditWorkflowYaml(guardedMatrix);
    assert.ok(!ruleIdsOf(res2).includes('AD009'));
  });

  it('AD010: flags micro-job split anti-pattern (>= 2 jobs with <= 3 steps on same runner) and passes when consolidated', () => {
    const microYaml = `
name: Micro Jobs
on:
  push:
    branches: [main]
    paths-ignore: ['**/*.md']
permissions:
  contents: read
concurrency:
  group: micro-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  lint:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v4
      - run: npm run lint
  typecheck:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v4
      - run: npm run typecheck
  format:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v4
      - run: npm run format:check
`;
    const res = auditWorkflowYaml(microYaml);
    const ad010 = res.findings.filter((f) => f.ruleId === 'AD010');
    assert.equal(ad010.length, 1);
    assert.ok(ad010[0].estMonthlySavingsUsd > 0);

    const mergedYaml = `
name: Merged Checks
on:
  push:
    branches: [main]
    paths-ignore: ['**/*.md']
permissions:
  contents: read
concurrency:
  group: micro-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  checks:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v4
      - run: npm run lint
      - run: npm run typecheck
      - run: npm run format:check
`;
    const res2 = auditWorkflowYaml(mergedYaml);
    assert.ok(!ruleIdsOf(res2).includes('AD010'));
  });

  it('AD011: flags missing paths-ignore on push/pull_request and skips docs-only workflows', () => {
    const noIgnore = `
name: CI
on:
  pull_request:
permissions:
  contents: read
concurrency:
  group: ci-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - run: echo test
`;
    const res1 = auditWorkflowYaml(noIgnore, { filename: 'ci.yml' });
    assert.ok(ruleIdsOf(res1).includes('AD011'));

    const docsWorkflow = auditWorkflowYaml(noIgnore, { filename: 'docs-lint.yml' });
    assert.ok(!ruleIdsOf(docsWorkflow).includes('AD011'));
  });

  it('AD012: flags fetch-depth: 0 on normal CI and guards release/changelog/sonar/git-log workflows', () => {
    const normalCi = `
name: Normal CI
on:
  pull_request:
    paths-ignore: ['**/*.md']
permissions:
  contents: read
concurrency:
  group: ci-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - run: npm test
`;
    const res1 = auditWorkflowYaml(normalCi, { filename: 'ci.yml' });
    assert.ok(ruleIdsOf(res1).includes('AD012'));

    const releaseCi = auditWorkflowYaml(normalCi, { filename: 'release.yml' });
    assert.ok(!ruleIdsOf(releaseCi).includes('AD012'));

    const sonarCi = normalCi.replace('npm test', 'sonar-scanner && git log -n 5');
    const res3 = auditWorkflowYaml(sonarCi, { filename: 'ci.yml' });
    assert.ok(!ruleIdsOf(res3).includes('AD012'));
  });

  it('AD013: flags duplicate unbounded push + pull_request and passes when push is branch-restricted', () => {
    const dupArray = `
name: Duplicate Triggers
on: [push, pull_request]
permissions:
  contents: read
concurrency:
  group: ci-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - run: echo ok
`;
    const res1 = auditWorkflowYaml(dupArray);
    assert.ok(ruleIdsOf(res1).includes('AD013'));
    assert.equal(res1.findings.find((f) => f.ruleId === 'AD013').severity, 'critical');

    const wildcardPush = `
name: Wildcard Push
on:
  push:
    branches: ['*']
  pull_request:
permissions:
  contents: read
concurrency:
  group: ci-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - run: echo ok
`;
    const res2 = auditWorkflowYaml(wildcardPush);
    assert.ok(ruleIdsOf(res2).includes('AD013'));

    const scopedPush = wildcardPush.replace("branches: ['*']", 'branches: [main]');
    const res3 = auditWorkflowYaml(scopedPush);
    assert.ok(!ruleIdsOf(res3).includes('AD013'));
  });

  it('AD014: flags docker/build-push-action and raw docker build without cache, passes with type=gha', () => {
    const uncachedDocker = `
name: Docker CI
on:
  push:
    branches: [main]
    paths-ignore: ['**/*.md']
permissions:
  contents: read
concurrency:
  group: dk-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  build_img:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
      - uses: docker/build-push-action@v6
        with:
          context: .
          push: false
      - run: docker build -t app:test .
`;
    const res = auditWorkflowYaml(uncachedDocker);
    const ad014 = res.findings.filter((f) => f.ruleId === 'AD014');
    assert.equal(ad014.length, 2);

    const cachedDocker = `
name: Docker Cached
on:
  push:
    branches: [main]
    paths-ignore: ['**/*.md']
permissions:
  contents: read
concurrency:
  group: dk-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  build_img:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
      - uses: docker/build-push-action@v6
        with:
          context: .
          push: false
          cache-from: type=gha
          cache-to: type=gha,mode=max
      - run: docker build --cache-from type=gha -t app:test .
`;
    const res2 = auditWorkflowYaml(cachedDocker);
    assert.ok(!ruleIdsOf(res2).includes('AD014'));
  });

  it('AD015, AD016, AD017: detect missing permissions, @main/@master refs, and legacy action majors', () => {
    const yaml = `
name: Security and Legacy
on:
  push:
    branches: [main]
    paths-ignore: ['**/*.md']
concurrency:
  group: sec-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  build:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
        with:
          node-version: 20
          cache: 'npm'
      - uses: actions/setup-python@v4
        with:
          python-version: '3.12'
          cache: 'pip'
      - uses: actions/cache@v3
        with:
          path: .cache
          key: k1
      - uses: thirdparty/lint-action@main
      - uses: ./local-action
      - uses: docker://alpine:3.20
`;
    const res = auditWorkflowYaml(yaml);
    assert.ok(ruleIdsOf(res).includes('AD015'));
    assert.equal(res.findings.filter((f) => f.ruleId === 'AD016').length, 1);
    assert.equal(res.findings.filter((f) => f.ruleId === 'AD017').length, 4);

    // Job-level permissions should satisfy AD015
    const jobPermYaml = yaml
      .replace('  build:\n', '  build:\n    permissions:\n      contents: read\n')
      .replace('thirdparty/lint-action@main', 'thirdparty/lint-action@v2');
    const res2 = auditWorkflowYaml(jobPermYaml);
    assert.ok(!ruleIdsOf(res2).includes('AD015'));
    assert.ok(!ruleIdsOf(res2).includes('AD016'));
  });

  it('AD018: flags high-frequency cron (<= 60 min / @hourly) and guards daily/weekly/6-hourly crons', () => {
    const highFreqYaml = `
name: Heartbeat
on:
  schedule:
    - cron: '*/5 * * * *'
    - cron: '@hourly'
permissions:
  contents: read
jobs:
  ping:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - run: echo ping
`;
    const res1 = auditWorkflowYaml(highFreqYaml);
    const ad018 = res1.findings.filter((f) => f.ruleId === 'AD018');
    assert.equal(ad018.length, 2);
    assert.ok(ad018.every((f) => f.estMonthlySavingsUsd > 0));

    const lowFreqYaml = `
name: Nightly
on:
  schedule:
    - cron: '0 3 * * *'
    - cron: '0 2 * * 1'
    - cron: '0 */6 * * *'
    - cron: '@daily'
permissions:
  contents: read
jobs:
  nightly:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - run: echo nightly
`;
    const res2 = auditWorkflowYaml(lowFreqYaml);
    assert.ok(!ruleIdsOf(res2).includes('AD018'));
  });
});

describe('workflow-auditor: resilience, CRLF+BOM, malformed YAML, and scoring', () => {
  it('never throws on empty, whitespace, non-string, or malformed YAML and returns clean zero-NaN output', () => {
    for (const bad of ['', '   \n# comment only\n', null, undefined, 42, ':::invalid\n\t\t[[[unclosed\n  ::']) {
      const parsed = parseWorkflowYaml(bad);
      assert.equal(typeof parsed.ok, 'boolean');
      const res = auditWorkflowYaml(bad);
      assert.equal(Number.isNaN(res.score), false);
      assert.equal(Number.isNaN(res.estMonthlySavingsUsd), false);
      assert.ok(res.score >= 0 && res.score <= 100);
      assert.ok(Array.isArray(res.findings));
    }
  });

  it('parses and audits CRLF + UTF-8 BOM workflows identically to LF workflows', () => {
    const lfYaml = [
      'name: BOM CI',
      'on: [push, pull_request]',
      'jobs:',
      '  test:',
      '    runs-on: ubuntu-latest',
      '    steps:',
      '      - uses: actions/checkout@v3',
      '      - uses: actions/setup-node@v3',
      '        with:',
      '          node-version: 20',
      '      - run: npm install && npm test',
      '',
    ].join('\n');
    const crlfBomYaml = '\uFEFF' + lfYaml.replace(/\n/g, '\r\n');

    const lfRes = auditWorkflowYaml(lfYaml);
    const bomRes = auditWorkflowYaml(crlfBomYaml);

    assert.equal(bomRes.workflowName, 'BOM CI');
    assert.deepEqual(ruleIdsOf(bomRes), ruleIdsOf(lfRes));
    assert.equal(bomRes.score, lfRes.score);
    assert.equal(bomRes.estMonthlySavingsUsd, lfRes.estMonthlySavingsUsd);
  });

  it('orders findings deterministically (severity -> line -> ruleId) and clamps score to [0, 100]', () => {
    const disasterYaml = `
name: Disaster CI
on: [push, pull_request]
jobs:
  j1:
    runs-on: macos-latest
    steps:
      - uses: actions/checkout@v2
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v2
      - run: npm install
  j2:
    runs-on: macos-latest
    steps:
      - uses: actions/checkout@v2
      - uses: actions/setup-python@v3
      - uses: someone/tool@master
  j3:
    runs-on: windows-latest
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
      - run: npm install
`;
    const res = auditWorkflowYaml(disasterYaml);
    const rank = { critical: 0, high: 1, medium: 2, low: 3 };
    for (let i = 1; i < res.findings.length; i += 1) {
      const prev = res.findings[i - 1];
      const cur = res.findings[i];
      const rDiff = rank[prev.severity] - rank[cur.severity];
      assert.ok(rDiff <= 0, 'findings must be sorted by severity');
      if (rDiff === 0) {
        assert.ok(prev.line <= cur.line, 'same-severity findings must be sorted by line');
      }
    }
    assert.equal(res.summary.total, res.findings.length);
    assert.equal(
      res.summary.critical + res.summary.high + res.summary.medium + res.summary.low,
      res.summary.total
    );
    assert.ok(res.score >= 0 && res.score <= 100);
    assert.equal(res.score, 0, 'extreme multi-violation workflow clamps score cleanly to 0');
  });
});

// ===========================================================================
// 2. Patch Generator & Unified Diff (createUnifiedDiff, Idempotency, git apply)
// ===========================================================================

describe('patch-generator: createUnifiedDiff & generateWorkflowPatch', () => {
  let sharedGitDir = null;

  before(() => {
    sharedGitDir = fs.mkdtempSync(path.join(TESTS_DIR, '.tmp-git-apply-'));
    execFileSync('git', ['init', '-q'], { cwd: sharedGitDir, stdio: 'pipe' });
  });

  after(() => {
    if (sharedGitDir) {
      fs.rmSync(sharedGitDir, { recursive: true, force: true });
      sharedGitDir = null;
    }
  });

  it('createUnifiedDiff returns empty string for identical inputs and valid unified hunks for edits', () => {
    assert.equal(createUnifiedDiff('a\nb\n', 'a\nb\n', 'ci.yml'), '');

    const oldText = 'line1\nline2\nline3\nline4\nline5\n';
    const newText = 'line1\nline2\nline3-edited\nline4\nline5\nline6\n';
    const diff = createUnifiedDiff(oldText, newText, '.github/workflows/ci.yml');

    assert.ok(diff.startsWith('--- a/.github/workflows/ci.yml\n+++ b/.github/workflows/ci.yml\n'));
    assert.ok(diff.includes('@@ -'));
    assert.ok(diff.includes('-line3\n+line3-edited\n'));
    assert.ok(diff.includes('+line6\n'));

    verifyRealGitApply(
      { '.github/workflows/ci.yml': oldText },
      diff,
      { '.github/workflows/ci.yml': newText },
      sharedGitDir
    );
  });

  it('createUnifiedDiff handles missing trailing newline markers accurately', () => {
    const oldText = 'alpha\nbeta';
    const newText = 'alpha\ngamma';
    const diff = createUnifiedDiff(oldText, newText, 'no-eol.yml');
    assert.ok(diff.includes('\\ No newline at end of file'));
    verifyRealGitApply(
      { 'no-eol.yml': oldText },
      diff,
      { 'no-eol.yml': newText },
      sharedGitDir
    );
  });

  it('generateWorkflowPatch fixes all 8 auto-fixable rules, stays idempotent, and applies cleanly via real git apply', () => {
    const messyYaml = [
      'name: Full Stack CI',
      'on: [push, pull_request]',
      '',
      'jobs:',
      '  web:',
      '    runs-on: ubuntu-latest',
      '    steps:',
      '      - uses: actions/checkout@v3',
      '      - uses: actions/setup-node@v3',
      '        with:',
      '          node-version: 20',
      '      - run: |',
      '          # comment: npm install',
      '          npm install',
      '          npm test',
      '  python:',
      '    runs-on: ubuntu-latest',
      '    steps:',
      '      - uses: actions/checkout@v2',
      '      - uses: actions/setup-python@v4',
      '        with:',
      '          python-version: "3.12"',
      '      - run: pytest',
      '',
    ].join('\n');

    const beforeAudit = auditWorkflowYaml(messyYaml, { path: '.github/workflows/ci.yml' });
    const patch1 = generateWorkflowPatch(messyYaml, beforeAudit, { path: '.github/workflows/ci.yml' });

    assert.equal(patch1.changed, true);
    assert.ok(patch1.unifiedDiff.length > 0);

    const fixedRules = new Set(patch1.appliedFixes.map((f) => f.ruleId));
    for (const expected of ['AD001', 'AD002', 'AD005', 'AD006', 'AD008', 'AD013', 'AD015', 'AD017']) {
      assert.ok(fixedRules.has(expected), `expected auto-fix for ${expected}`);
    }

    // Comment preserved, bare npm install replaced
    assert.ok(patch1.patchedYaml.includes('# comment: npm install'));
    assert.ok(patch1.patchedYaml.includes('npm ci'));
    assert.ok(patch1.patchedYaml.includes('actions/checkout@v4'));
    assert.ok(patch1.patchedYaml.includes('actions/setup-node@v4'));
    assert.ok(patch1.patchedYaml.includes('actions/setup-python@v5'));
    assert.ok(patch1.patchedYaml.includes("cache: 'npm'"));
    assert.ok(patch1.patchedYaml.includes("cache: 'pip'"));
    assert.ok(patch1.patchedYaml.includes('timeout-minutes:'));
    assert.ok(patch1.patchedYaml.includes('cancel-in-progress: true'));
    assert.ok(patch1.patchedYaml.includes('contents: read'));

    // Re-parse patched YAML cleanly with zero warnings
    const reparsed = parseWorkflowYaml(patch1.patchedYaml);
    assert.equal(reparsed.ok, true);
    assert.equal(reparsed.warnings.length, 0);
    assert.equal(reparsed.jobs.length, 2);

    // Re-audit must clear every auto-fixable rule and raise score
    const afterAudit = auditWorkflowYaml(patch1.patchedYaml, { path: '.github/workflows/ci.yml' });
    assert.ok(afterAudit.score > beforeAudit.score);
    for (const ruleId of ['AD001', 'AD002', 'AD005', 'AD006', 'AD008', 'AD011', 'AD013', 'AD015', 'AD017']) {
      assert.ok(!ruleIdsOf(afterAudit).includes(ruleId), `${ruleId} should be resolved after patch`);
    }

    // Strict idempotency on second run
    const patch2 = generateWorkflowPatch(patch1.patchedYaml, afterAudit, {
      path: '.github/workflows/ci.yml',
    });
    assert.equal(patch2.changed, false);
    assert.equal(patch2.unifiedDiff, '');
    assert.deepEqual(patch2.appliedFixes, []);
    assert.equal(patch2.patchedYaml, patch1.patchedYaml);

    // Real git apply verification
    verifyRealGitApply(
      { '.github/workflows/ci.yml': messyYaml },
      patch1.unifiedDiff,
      { '.github/workflows/ci.yml': patch1.patchedYaml },
      sharedGitDir
    );
  });

  it('generateWorkflowPatch detects pnpm/yarn, handles flow `with:` and existing `cache: false` / `concurrency`', () => {
    const edgeYaml = [
      'name: Edge Patch',
      'on:',
      '  push:',
      "    branches: ['*']",
      '  pull_request:',
      'concurrency:',
      '  group: edge-${{ github.ref }}',
      '  cancel-in-progress: false',
      'jobs:',
      '  pnpm_job:',
      '    runs-on: ubuntu-latest',
      '    steps:',
      '      - uses: actions/checkout@v4',
      '      - uses: pnpm/action-setup@v4',
      '      - uses: actions/setup-node@v4',
      '        with: { node-version: 20 }',
      '      - run: pnpm test',
      '  yarn_job:',
      '    runs-on: ubuntu-latest',
      '    steps:',
      '      - uses: actions/checkout@v4',
      '      - uses: actions/setup-node@v4',
      '        with:',
      '          node-version: 20',
      '          cache: false',
      '      - run: yarn test',
      '',
    ].join('\n');

    const audit1 = auditWorkflowYaml(edgeYaml);
    const patch1 = generateWorkflowPatch(edgeYaml, audit1, { path: '.github/workflows/edge.yml' });
    assert.equal(patch1.changed, true);
    assert.ok(patch1.patchedYaml.includes("cache: 'pnpm'"));
    assert.ok(patch1.patchedYaml.includes("cache: 'yarn'"));
    assert.ok(patch1.patchedYaml.includes('cancel-in-progress: true'));
    assert.ok(!patch1.patchedYaml.includes('cancel-in-progress: false'));
    assert.ok(patch1.patchedYaml.includes('branches: [main]'));

    const audit2 = auditWorkflowYaml(patch1.patchedYaml);
    const patch2 = generateWorkflowPatch(patch1.patchedYaml, audit2, {
      path: '.github/workflows/edge.yml',
    });
    assert.equal(patch2.changed, false);
    assert.equal(patch2.unifiedDiff, '');

    verifyRealGitApply(
      { '.github/workflows/edge.yml': edgeYaml },
      patch1.unifiedDiff,
      { '.github/workflows/edge.yml': patch1.patchedYaml },
      sharedGitDir
    );
  });

  it('generateWorkflowPatch preserves CRLF line endings & UTF-8 BOM and handles empty input gracefully', () => {
    const emptyPatch = generateWorkflowPatch('', null);
    assert.equal(emptyPatch.changed, false);
    assert.equal(emptyPatch.unifiedDiff, '');
    assert.deepEqual(emptyPatch.appliedFixes, []);

    const crlfBom =
      '\uFEFF' +
      [
        'name: Windows File',
        'on: [push, pull_request]',
        'jobs:',
        '  test:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - uses: actions/checkout@v3',
        '      - run: npm install',
        '',
      ].join('\r\n');

    const p1 = generateWorkflowPatch(crlfBom, null, { path: '.github/workflows/win.yml' });
    assert.equal(p1.changed, true);
    assert.ok(p1.patchedYaml.startsWith('\uFEFF'), 'BOM must be preserved');
    assert.ok(p1.patchedYaml.includes('\r\n'), 'CRLF must be preserved');
    assert.ok(!p1.patchedYaml.replace(/\r\n/g, '').includes('\n'), 'no mixed LF line endings');

    const p2 = generateWorkflowPatch(p1.patchedYaml, null, { path: '.github/workflows/win.yml' });
    assert.equal(p2.changed, false);
    assert.equal(p2.unifiedDiff, '');
  });

  it('generateCombinedPatchBundle joins multiple workflow diffs cleanly and applies via real git apply', () => {
    const wf1 = 'name: WF1\non: [push, pull_request]\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v3\n';
    const wf2 = 'name: WF2\non:\n  push:\n    branches: [main]\n    paths-ignore: ["**/*.md"]\njobs:\n  b:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/setup-node@v3\n      - run: npm install\n';

    const p1 = generateWorkflowPatch(wf1, null, { path: '.github/workflows/wf1.yml' });
    const p2 = generateWorkflowPatch(wf2, null, { path: '.github/workflows/wf2.yml' });

    const bundle = generateCombinedPatchBundle([
      { unified_diff: p1.unifiedDiff },
      { unified_diff: '   ' },
      { unifiedDiff: p2.unifiedDiff },
    ]);
    assert.ok(bundle.includes('--- a/.github/workflows/wf1.yml'));
    assert.ok(bundle.includes('--- a/.github/workflows/wf2.yml'));
    assert.ok(bundle.endsWith('\n'));
    assert.equal(generateCombinedPatchBundle([]), '');

    verifyRealGitApply(
      {
        '.github/workflows/wf1.yml': wf1,
        '.github/workflows/wf2.yml': wf2,
      },
      bundle,
      {
        '.github/workflows/wf1.yml': p1.patchedYaml,
        '.github/workflows/wf2.yml': p2.patchedYaml,
      },
      sharedGitDir
    );
  });
});

// ===========================================================================
// 3. GitHub Fetcher (Slug Validation, Strict api.github.com, Rate Limit, Redaction)
// ===========================================================================

function mockJsonResponse(status, body, headersObj = {}) {
  const headerMap = new Map(
    Object.entries(headersObj).map(([k, v]) => [k.toLowerCase(), String(v)])
  );
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        return headerMap.get(String(name).toLowerCase()) ?? null;
      },
    },
    async json() {
      return body;
    },
    async text() {
      return JSON.stringify(body);
    },
  };
}

describe('github-fetcher: slug validation, strict api.github.com fetch, rate-limit & token safety', () => {
  it('validateRepoSlug accepts valid slugs and rejects injection, traversal, URLs, and SSRF attempts', () => {
    for (const good of ['octocat/hello-world', 'gitdawnlab/actionsdiet', 'org_1/repo.v2']) {
      const r = validateRepoSlug(good);
      assert.equal(r.valid, true, `should accept ${good}`);
      assert.equal(r.ok, true);
      assert.equal(r.slug, good);
    }

    const malicious = [
      '',
      null,
      undefined,
      123,
      'onlyowner',
      'a/b/c',
      '../etc/passwd',
      'owner/..',
      'owner/repo..evil',
      './repo',
      'owner/.',
      '-bad/repo',
      '.bad/repo',
      'https://github.com/octocat/hello-world',
      'http://127.0.0.1:8080/owner/repo',
      'owner/repo?per_page=100',
      'owner/repo#fragment',
      'owner/repo@evil.example',
      'owner/repo\r\nX-Injected: 1',
      'owner/repo with space',
      `${'a'.repeat(101)}/repo`,
    ];
    for (const bad of malicious) {
      const r = validateRepoSlug(bad);
      assert.equal(r.valid, false, `must reject ${String(bad)}`);
      assert.equal(r.ok, false);
    }
  });

  it('fetchGitHubRepoData calls ONLY https://api.github.com, decodes Base64 workflows, caps /jobs at 15, and parses jobs', async () => {
    const calls = [];
    const sampleYaml = 'name: CI\non: [push]\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ok\n';
    const b64Yaml = Buffer.from(sampleYaml, 'utf8').toString('base64');
    // Insert line breaks like GitHub API Base64 responses
    const wrappedB64 = `${b64Yaml.slice(0, 20)}\n${b64Yaml.slice(20)}\n`;

    const twentyRuns = Array.from({ length: 20 }, (_, i) => ({
      id: 1000 + i,
      name: 'CI',
      run_attempt: i === 0 ? 2 : 1,
      head_sha: `sha${i}`,
    }));

    const mockFetch = async (url, init) => {
      calls.push({ url, init });
      const parsed = new URL(url);
      assert.equal(parsed.origin, GITHUB_API_ORIGIN);
      assert.equal(init.redirect, 'manual');
      assert.equal(init.headers.Authorization, 'Bearer ghp_MockReadOnlyToken123456');

      if (parsed.pathname === '/repos/acme/app') {
        return mockJsonResponse(
          200,
          { full_name: 'acme/app', default_branch: 'main' },
          { 'x-ratelimit-limit': '5000', 'x-ratelimit-remaining': '4990' }
        );
      }
      if (parsed.pathname === '/repos/acme/app/contents/.github/workflows') {
        return mockJsonResponse(200, [
          { name: 'ci.yml', type: 'file', sha: 'wfsha1' },
          { name: 'README.md', type: 'file', sha: 'ignore' },
          { name: 'subdir', type: 'dir', sha: 'ignore2' },
        ]);
      }
      if (parsed.pathname === '/repos/acme/app/contents/.github/workflows/ci.yml') {
        return mockJsonResponse(200, {
          name: 'ci.yml',
          encoding: 'base64',
          content: wrappedB64,
          sha: 'wfsha1',
        });
      }
      if (parsed.pathname === '/repos/acme/app/actions/runs') {
        return mockJsonResponse(200, { workflow_runs: twentyRuns });
      }
      if (/^\/repos\/acme\/app\/actions\/runs\/\d+\/jobs$/.test(parsed.pathname)) {
        const runId = Number(parsed.pathname.split('/')[6]);
        return mockJsonResponse(200, {
          jobs: [
            {
              id: runId * 10 + 1,
              run_id: runId,
              name: 'lint',
              status: 'completed',
              conclusion: 'success',
              run_attempt: runId === 1000 ? 2 : 1,
              head_sha: `sha_${runId}`,
              labels: ['ubuntu-latest'],
              started_at: '2026-01-10T10:00:00Z',
              completed_at: '2026-01-10T10:00:22Z',
            },
            {
              id: runId * 10 + 2,
              run_id: runId,
              name: 'skipped-job',
              status: 'completed',
              conclusion: 'skipped',
              run_attempt: 1,
              head_sha: `sha_${runId}`,
              labels: ['ubuntu-latest'],
              started_at: '2026-01-10T10:00:22Z',
              completed_at: '2026-01-10T10:00:22Z',
            },
          ],
        });
      }
      return mockJsonResponse(404, { message: 'Not Found' });
    };

    const res = await fetchGitHubRepoData({
      repo: 'acme/app',
      token: 'ghp_MockReadOnlyToken123456',
      maxRuns: 20,
      fetchImpl: mockFetch,
    });

    assert.equal(res.ok, true);
    assert.equal(res.repo, 'acme/app');
    assert.equal(res.defaultBranch, 'main');
    assert.equal(res.rateLimited, false);
    assert.equal(res.workflows.length, 1);
    assert.equal(res.workflows[0].filename, 'ci.yml');
    assert.equal(res.workflows[0].content, sampleYaml);
    assert.equal(res.totalRunsFound, 20);
    assert.equal(res.runsScanned, 15, 'must cap /jobs fetching at 15 runs');
    assert.equal(res.jobs.length, 30);

    const firstLint = res.jobs[0];
    assert.equal(firstLint.duration_seconds, 22);
    assert.equal(firstLint.billed_minutes, 1);
    assert.equal(firstLint.rounding_waste_seconds, 38);
    assert.equal(firstLint.is_flaky_retry, true);

    const firstSkipped = res.jobs[1];
    assert.equal(firstSkipped.billed_minutes, 0);

    // Token must never appear in serialized response
    assert.ok(!JSON.stringify(res).includes('ghp_MockReadOnlyToken123456'));
  });

  it('fetchGitHubRepoData degrades gracefully on HTTP 403/429 rate-limit and never leaks tokens in errors or warnings', async () => {
    const secretToken = 'ghp_SuperSecretTokenDoNotLeak999999';

    // 1. Rate-limit (403) on repo metadata
    const res403 = await fetchGitHubRepoData({
      repo: 'acme/app',
      token: secretToken,
      fetchImpl: async () =>
        mockJsonResponse(
          403,
          { message: `API rate limit exceeded for ${secretToken}` },
          { 'x-ratelimit-limit': '60', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1768000000' }
        ),
    });
    assert.equal(res403.ok, true);
    assert.equal(res403.rateLimited, true);
    assert.ok(res403.warnings.length >= 1);
    assert.ok(!JSON.stringify(res403).includes(secretToken));

    // 2. Rate-limit (429) midway during /jobs fetch returns partial workflows/jobs
    let jobCallCount = 0;
    const res429 = await fetchGitHubRepoData({
      repo: 'acme/app',
      fetchImpl: async (url) => {
        const p = new URL(url).pathname;
        if (p === '/repos/acme/app') return mockJsonResponse(200, { full_name: 'acme/app', default_branch: 'main' });
        if (p === '/repos/acme/app/contents/.github/workflows') return mockJsonResponse(404, {});
        if (p === '/repos/acme/app/actions/runs') {
          return mockJsonResponse(200, { workflow_runs: [{ id: 1 }, { id: 2 }] });
        }
        jobCallCount += 1;
        if (jobCallCount === 1) {
          return mockJsonResponse(200, {
            jobs: [{ id: 11, name: 'build', status: 'completed', conclusion: 'success', labels: ['ubuntu-latest'], started_at: '2026-01-01T00:00:00Z', completed_at: '2026-01-01T00:01:10Z' }],
          });
        }
        return mockJsonResponse(429, { message: 'Secondary rate limit' });
      },
    });
    assert.equal(res429.rateLimited, true);
    assert.equal(res429.runsScanned, 1);
    assert.equal(res429.jobs.length, 1);

    // 3. Network error echoing token must be redacted
    await assert.rejects(
      () =>
        fetchGitHubRepoData({
          repo: 'acme/app',
          token: secretToken,
          fetchImpl: async () => {
            throw new Error(`socket failed with Authorization: Bearer ${secretToken}`);
          },
        }),
      (err) => {
        assert.ok(!err.message.includes(secretToken), 'token must be redacted from error');
        assert.ok(err.message.includes('[REDACTED]'));
        return true;
      }
    );

    // 4. Cross-origin 3xx redirect rejected for token safety
    await assert.rejects(
      () =>
        fetchGitHubRepoData({
          repo: 'acme/app',
          token: secretToken,
          fetchImpl: async () => mockJsonResponse(302, {}),
        }),
      (err) => err.statusCode === 502 && !err.message.includes(secretToken)
    );
  });
});

// ===========================================================================
// 4. Report Exporter (Markdown, UTF-8 BOM CSV, Patch Bundle, CI Gate YAML)
// ===========================================================================

describe('report-exporter: Markdown, BOM-CRLF CSV, and self-auditing CI Gate YAML', () => {
  it('generateMarkdownAuditReport renders complete FinOps report with zero NaN and pure MIT wording', () => {
    const dashboard = {
      summary: {
        totalJobs: 120,
        totalRuns: 40,
        totalActualMinutes: 180.5,
        totalBilledMinutes: 250,
        totalMonthlyCostUsd: 420.5,
        roundingWasteMinutes: 69.5,
        roundingTaxUsd: 42.25,
        roundingTaxPct: 27.8,
        flakyRetryCount: 8,
        flakyWasteMinutes: 24,
        flakyWasteUsd: 18.6,
        flakyDevHoursLost: 2.4,
        workflowCount: 2,
        criticalFindings: 1,
        highFindings: 2,
        totalFindings: 3,
        estimatedYamlSavingsUsd: 110.0,
        totalRecoverableMonthlyUsd: 170.85,
        totalRecoverableAnnualUsd: 2050.2,
      },
      runnerBreakdown: [
        { label: 'Linux 2-core', os: 'linux', jobs: 100, actualMinutes: 150, billedMinutes: 210, costUsd: 120, sharePct: 28.5 },
        { label: 'macOS 3-core', os: 'macos', jobs: 20, actualMinutes: 30.5, billedMinutes: 40, costUsd: 300.5, sharePct: 71.5 },
      ],
      topRoundingOffenders: [
        { workflowName: 'CI | Main', jobName: 'lint', repoName: 'acme/app', runnerTier: 'linux_2core', runs: 40, avgSeconds: 18, avgBilledMinutes: 1, roundingWastePct: 70, monthlyRoundingTaxUsd: 12.5 },
      ],
      topFlakyJobs: [
        { workflowName: 'E2E', jobName: 'playwright', repoName: 'acme/app', flakyRetries: 5, totalRuns: 20, flakyRatePct: 25, wasteMinutes: 20, wasteUsd: 15.2, devHoursLost: 1.8 },
      ],
    };
    const workflows = [
      {
        path: '.github/workflows/ci.yml',
        repo_name: 'acme/app',
        score: 55,
        est_monthly_savings_usd: 110,
        findings: [
          { ruleId: 'AD001', severity: 'critical', line: 12, titleEn: 'Missing timeout', estMonthlySavingsUsd: 30 },
          { ruleId: 'AD003', severity: 'high', line: 8, titleEn: 'macOS overuse', estMonthlySavingsUsd: 80 },
        ],
      },
    ];
    const simulation = {
      baselineMonthlyUsd: 420.5,
      assumptions: { includeSelfHostedPlatformFee: true, selfHostedPlatformFeePerMin: 0.002 },
      options: [
        { id: 'github_current', name: 'GitHub Current', billingModel: 'Per-min', monthlyUsd: 420.5, savingsMonthlyUsd: 0, savingsPct: 0, recommended: false },
        { id: 'per_second_cloud', name: 'Per-Second Cloud', billingModel: 'Per-sec', monthlyUsd: 180.0, savingsMonthlyUsd: 240.5, savingsPct: 57.2, recommended: true },
      ],
    };

    const md = generateMarkdownAuditReport(dashboard, workflows, simulation);
    assert.ok(md.includes('# ActionsDiet'));
    assert.ok(md.includes('$420.50/mo'));
    assert.ok(md.includes('CI \\| Main / lint'), 'pipe characters in Markdown tables must be escaped');
    assert.ok(md.includes('ON ($0.002/min)'));
    assert.ok(md.includes('**Recommended**'));
    assert.ok(md.includes('MIT'));
    assert.ok(!/\bNaN\b|\bundefined\b/.test(md));

    // Graceful empty call
    const emptyMd = generateMarkdownAuditReport();
    assert.ok(emptyMd.includes('# ActionsDiet'));
    assert.ok(!/\bNaN\b/.test(emptyMd));
  });

  it('generateJobsCsv emits UTF-8 BOM, CRLF endings, exact 16 headers, and RFC 4180 escaping', () => {
    const csv = generateJobsCsv([
      {
        repo_name: 'acme/app',
        workflow_name: 'CI, "Main"\nBuild',
        job_name: 'test "unit"',
        runner_os: 'linux',
        runner_tier: 'linux_2c',
        status: 'completed',
        conclusion: 'success',
        run_attempt: 2,
        commit_sha: 'abc123',
        started_at: '2026-01-01T00:00:00Z',
        completed_at: '2026-01-01T00:00:19Z',
        duration_seconds: 19,
        billed_minutes: 1,
        rounding_waste_seconds: 41,
        estimated_cost_usd: 0.006,
        is_flaky_retry: 1,
      },
    ]);

    assert.ok(csv.startsWith('\uFEFF'), 'CSV must start with UTF-8 BOM');
    assert.ok(csv.endsWith('\r\n'), 'CSV must end with CRLF');

    const body = csv.slice(1);
    const firstLine = body.split('\r\n')[0];
    assert.equal(
      firstLine,
      'repo_name,workflow_name,job_name,runner_os,runner_tier,status,conclusion,run_attempt,commit_sha,started_at,completed_at,duration_seconds,billed_minutes,rounding_waste_seconds,estimated_cost_usd,is_flaky_retry'
    );
    assert.ok(body.includes('"CI, ""Main""\nBuild"'), 'must RFC 4180 quote commas, double quotes, and newlines');
    assert.ok(body.includes('"test ""unit"""'));
    assert.ok(body.includes(',true\r\n'));
  });

  it('generateCiGateYaml returns valid MIT open-source workflow that self-audits at 100/100 with zero findings', () => {
    const yaml = generateCiGateYaml();
    assert.ok(yaml.includes('gitdawnlab/actionsdiet'));
    assert.ok(yaml.includes('MIT'));

    const parsed = parseWorkflowYaml(yaml);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.warnings.length, 0);

    const audit = auditWorkflowYaml(yaml, {
      filename: 'actionsdiet-gate.yml',
      path: '.github/workflows/actionsdiet-gate.yml',
    });
    assert.equal(audit.score, 100, `CI gate YAML should score 100, got findings: ${JSON.stringify(audit.findings)}`);
    assert.equal(audit.findings.length, 0);
  });
});

// ===========================================================================
// 5. Billing Analyzer (2026 Rates, Tiers, Rounding Math, SHA-256 Fingerprints)
// ===========================================================================

describe('billing-analyzer: 2026 runner rates, tier classification, rounding & fingerprints', () => {
  it('exports frozen 2026 DEFAULT_RUNNER_RATES and sanitizes custom rates & aliases safely', () => {
    assert.ok(Object.isFrozen(DEFAULT_RUNNER_RATES));
    assert.deepEqual(DEFAULT_RUNNER_RATES, {
      linux_2c: 0.006,
      linux_4c: 0.012,
      linux_8c: 0.024,
      windows_2c: 0.01,
      macos_3c: 0.062,
      macos_xl: 0.124,
      self_hosted: 0,
    });

    const sanitized = sanitizeRunnerRates({
      linux_2core: 0.008,
      macos_12core: 0.15,
      windows_2c: -5,
      linux_4c: 'not-a-number',
      linux_8c: 999,
    });
    assert.equal(sanitized.linux_2c, 0.008);
    assert.equal(sanitized.macos_xl, 0.15);
    assert.equal(sanitized.windows_2c, DEFAULT_RUNNER_RATES.windows_2c, 'negative rate falls back to default');
    assert.equal(sanitized.linux_4c, DEFAULT_RUNNER_RATES.linux_4c, 'NaN rate falls back to default');
    assert.equal(sanitized.linux_8c, 100, 'rate clamped to max 100');

    assert.deepEqual(sanitizeRunnerRates(null), DEFAULT_RUNNER_RATES);
    assert.deepEqual(sanitizeRunnerRates([]), DEFAULT_RUNNER_RATES);
  });

  it('classifyRunnerTier maps labels, arrays, SKUs, and aliases accurately without misclassifying ubuntu-24.04', () => {
    assert.equal(classifyRunnerTier('ubuntu-latest').tier, 'linux_2c');
    assert.equal(classifyRunnerTier('ubuntu-24.04').tier, 'linux_2c');
    assert.equal(classifyRunnerTier('Actions Linux').tier, 'linux_2c');
    assert.equal(classifyRunnerTier('Actions Linux 4-core').tier, 'linux_4c');
    assert.equal(classifyRunnerTier('linux_4core').tier, 'linux_4c');
    assert.equal(classifyRunnerTier('Actions Linux 8-core').tier, 'linux_8c');
    assert.equal(classifyRunnerTier(['ubuntu-latest-16-cores']).tier, 'linux_8c');
    assert.equal(classifyRunnerTier('windows-latest').tier, 'windows_2c');
    assert.equal(classifyRunnerTier('Actions Windows').os, 'windows');
    assert.equal(classifyRunnerTier('macos-14').tier, 'macos_3c');
    assert.equal(classifyRunnerTier('macos_3core').tier, 'macos_3c');
    assert.equal(classifyRunnerTier('Actions macOS 12-core').tier, 'macos_xl');
    assert.equal(classifyRunnerTier('macos-14-xlarge').tier, 'macos_xl');

    const selfHosted = classifyRunnerTier(['self-hosted', 'linux', 'x64']);
    assert.equal(selfHosted.tier, 'self_hosted');
    assert.equal(selfHosted.os, 'linux');
  });

  it('enforces exact GitHub whole-minute rounding Math.ceil(sec / 60) across boundary durations', () => {
    const parsed = parseRunsJson([
      { job_name: 's1', duration_seconds: 1, runner_tier: 'linux_2c', started_at: '2026-01-01T00:00:00Z' },
      { job_name: 's18', duration_seconds: 18, runner_tier: 'linux_2c', started_at: '2026-01-01T00:01:00Z' },
      { job_name: 's60', duration_seconds: 60, runner_tier: 'linux_2c', started_at: '2026-01-01T00:02:00Z' },
      { job_name: 's61', duration_seconds: 61, runner_tier: 'linux_2c', started_at: '2026-01-01T00:03:00Z' },
      { job_name: 's125', duration_seconds: 125, runner_tier: 'macos_3c', started_at: '2026-01-01T00:04:00Z' },
      { job_name: 'skipped', duration_seconds: 0, conclusion: 'skipped', runner_tier: 'linux_2c', started_at: '2026-01-01T00:05:00Z' },
    ]);

    const byName = Object.fromEntries(parsed.jobs.map((j) => [j.jobName, j]));
    assert.equal(byName.s1.billedMinutes, 1);
    assert.equal(byName.s1.roundingWasteSeconds, 59);
    assert.equal(byName.s18.billedMinutes, 1);
    assert.equal(byName.s18.roundingWasteSeconds, 42);
    assert.equal(byName.s60.billedMinutes, 1);
    assert.equal(byName.s60.roundingWasteSeconds, 0);
    assert.equal(byName.s61.billedMinutes, 2);
    assert.equal(byName.s61.roundingWasteSeconds, 59);
    assert.equal(byName.s125.billedMinutes, 3);
    assert.equal(byName.s125.roundingWasteSeconds, 55);
    assert.equal(byName.s125.estimatedCostUsd, 0.186);
    assert.equal(byName.skipped.billedMinutes, 0);
    assert.equal(byName.skipped.roundingWasteSeconds, 0);

    // Null duration_seconds must fall back to completed_at - started_at (guard against Number(null) === 0)
    const nullDurParsed = parseRunsJson([
      {
        job_name: 'null-dur-fallback',
        duration_seconds: null,
        runner_tier: 'linux_2c',
        started_at: '2026-01-01T00:00:00Z',
        completed_at: '2026-01-01T00:02:05Z',
      },
    ]);
    assert.equal(nullDurParsed.jobs[0].durationSeconds, 125);
    assert.equal(nullDurParsed.jobs[0].billedMinutes, 3);
    assert.equal(nullDurParsed.jobs[0].estimatedCostUsd, 0.018);
  });

  it('buildJobFingerprint produces idempotent 64-hex SHA-256 hashes invariant to key casing', () => {
    const snake = {
      repo_name: 'acme/app',
      workflow_name: 'CI',
      job_name: 'lint',
      runner_tier: 'linux_2core',
      run_attempt: 1,
      commit_sha: 'deadbeef',
      started_at: '2026-01-02T10:00:00Z',
      completed_at: '2026-01-02T10:00:25Z',
      duration_seconds: 25,
      conclusion: 'success',
    };
    const camel = {
      repoName: 'acme/app',
      workflowName: 'CI',
      jobName: 'lint',
      runnerTier: 'linux_2c',
      runAttempt: 1,
      commitSha: 'deadbeef',
      startedAt: '2026-01-02T10:00:00Z',
      completedAt: '2026-01-02T10:00:25Z',
      durationSeconds: 25,
      conclusion: 'success',
    };

    const fp1 = buildJobFingerprint(snake);
    const fp2 = buildJobFingerprint(camel);
    assert.match(fp1, /^[0-9a-f]{64}$/);
    assert.equal(fp1, fp2, 'equivalent snake_case and camelCase records must hash identically');

    const fpDiff = buildJobFingerprint({ ...camel, runAttempt: 2 });
    assert.notEqual(fp1, fpDiff);
  });
});

// ===========================================================================
// 6. Billing Analyzer (CSV & JSON Parsers, Flaky Detection, Analytics, Zero-NaN)
// ===========================================================================

describe('billing-analyzer: CSV/JSON parsing, flaky detection, analytics & zero-NaN', () => {
  it('parseBillingCsv handles UTF-8 BOM, CRLF, RFC 4180 quotes, skips non-Actions rows, and rejects invalid headers', () => {
    const csv =
      '\uFEFF' +
      [
        'Date,Product,SKU,Quantity,Unit Type,Price Per Unit ($),Repository Slug,Actions Workflow,Notes',
        '2026-01-05,Actions,Actions Linux,12,Minutes,0.006,acme/web,".github/workflows/ci.yml","lint, ""fast"" job"',
        '2026-01-05,Packages,Storage,50,GB,0.008,acme/web,,ignore-me',
        '2026-01-06,Actions,Actions macOS 12-core,4,Minutes,0.124,acme/ios,.github/workflows/ios.yml,archive',
      ].join('\r\n') +
      '\r\n';

    const res = parseBillingCsv(csv);
    assert.equal(res.rowCount, 3);
    assert.equal(res.skippedRows, 1);
    assert.equal(res.jobs.length, 2);
    assert.equal(res.jobs[0].jobName, 'lint, "fast" job');
    assert.equal(res.jobs[0].runnerTier, 'linux_2c');
    assert.equal(res.jobs[0].billedMinutes, 12);
    assert.equal(res.jobs[1].runnerTier, 'macos_xl');
    assert.equal(res.jobs[1].estimatedCostUsd, 0.496);

    assert.deepEqual(parseBillingCsv('').jobs, []);
    assert.throws(() => parseBillingCsv('foo,bar\n1,2\n'), (err) => err.statusCode === 400);
    assert.throws(() => parseBillingCsv(12345), (err) => err.statusCode === 400);
  });

  it('parseBillingCsv parses samples/monorepo-billing.csv with 100 unique records across 6 tiers', () => {
    const csvText = fs.readFileSync(path.join(SAMPLES_DIR, 'monorepo-billing.csv'), 'utf8');
    const parsed = parseBillingCsv(csvText);
    assert.equal(parsed.jobs.length, 100);
    const uniqueFps = new Set(parsed.jobs.map((j) => j.fingerprint));
    assert.equal(uniqueFps.size, 100);

    const analysis = analyzeJobRuns(parsed.jobs, []);
    assert.equal(analysis.summary.totalJobs, 100);
    assert.equal(analysis.runnerBreakdown.length, 6);
    assert.ok(analysis.summary.totalBilledMinutes > 0);
    assert.ok(analysis.summary.totalMonthlyCostUsd > 0);
    assert.equal(Number.isNaN(analysis.summary.totalMonthlyCostUsd), false);
  });

  it('parseRunsJson parses nested GitHub workflow_runs, flat arrays, BOM strings, and rejects bad JSON', () => {
    const nestedPayload =
      '\uFEFF' +
      JSON.stringify({
        workflow_runs: [
          {
            id: 501,
            name: 'CI',
            head_sha: 'abc999',
            run_attempt: 2,
            repository: { full_name: 'acme/core' },
            jobs: [
              {
                name: 'unit-tests',
                labels: ['ubuntu-latest'],
                conclusion: 'success',
                started_at: '2026-01-10T08:00:00Z',
                completed_at: '2026-01-10T08:00:35Z',
              },
            ],
          },
        ],
      });

    const parsed = parseRunsJson(nestedPayload);
    assert.equal(parsed.jobs.length, 1);
    assert.equal(parsed.jobs[0].repoName, 'acme/core');
    assert.equal(parsed.jobs[0].runAttempt, 2);
    assert.equal(parsed.jobs[0].isFlakyRetry, true);
    assert.equal(parsed.jobs[0].durationSeconds, 35);
    assert.equal(parsed.jobs[0].billedMinutes, 1);
    assert.equal(parsed.jobs[0].roundingWasteSeconds, 25);

    assert.deepEqual(parseRunsJson('').jobs, []);
    assert.throws(() => parseRunsJson('{bad json'), (err) => err.statusCode === 400);
    assert.throws(() => parseRunsJson({ unexpected: true }), (err) => err.statusCode === 400);
  });

  it('parseRunsJson parses samples/saas-team-runs.json with 2588 unique jobs, coherent KPIs, rounding tax, and flaky retries', () => {
    const jsonText = fs.readFileSync(path.join(SAMPLES_DIR, 'saas-team-runs.json'), 'utf8');
    const parsed = parseRunsJson(jsonText);
    assert.equal(parsed.jobs.length, 2588);
    assert.equal(new Set(parsed.jobs.map((j) => j.fingerprint)).size, 2588);

    const analysis = analyzeJobRuns(parsed.jobs, []);
    assert.equal(analysis.summary.totalJobs, 2588);
    assert.ok(analysis.summary.totalMonthlyCostUsd > 0);
    assert.ok(analysis.summary.roundingTaxUsd > 0);
    assert.ok(analysis.summary.roundingTaxPct > 0);
    assert.ok(analysis.summary.flakyRetryCount > 0);
    assert.ok(analysis.summary.totalRecoverableMonthlyUsd <= analysis.summary.totalMonthlyCostUsd);
    assert.ok(analysis.topRoundingOffenders.length > 0);
    assert.ok(analysis.topFlakyJobs.length > 0);
  });

  it('detects both explicit run_attempt > 1 retries and same-commit fail-then-succeed flaky pairs without double counting', () => {
    const jobs = [
      // Pair A: same commit fails attempt 1, succeeds attempt 2 -> only failed attempt counted as wasted (1 flaky retry)
      {
        repo_name: 'acme/app',
        workflow_name: 'E2E',
        job_name: 'playwright',
        runner_tier: 'linux_4c',
        commit_sha: 'sha-pair-a',
        run_attempt: 1,
        conclusion: 'failure',
        started_at: '2026-01-10T01:00:00Z',
        completed_at: '2026-01-10T01:02:00Z',
      },
      {
        repo_name: 'acme/app',
        workflow_name: 'E2E',
        job_name: 'playwright',
        runner_tier: 'linux_4c',
        commit_sha: 'sha-pair-a',
        run_attempt: 2,
        conclusion: 'success',
        started_at: '2026-01-10T01:05:00Z',
        completed_at: '2026-01-10T01:07:00Z',
      },
      // Standalone retry without earlier failure record in dataset -> run_attempt 2 detected as flaky
      {
        repo_name: 'acme/app',
        workflow_name: 'E2E',
        job_name: 'cypress',
        runner_tier: 'linux_2c',
        commit_sha: 'sha-lone-b',
        run_attempt: 2,
        conclusion: 'success',
        started_at: '2026-01-10T02:00:00Z',
        completed_at: '2026-01-10T02:01:00Z',
      },
      // Clean non-flaky run
      {
        repo_name: 'acme/app',
        workflow_name: 'CI',
        job_name: 'unit',
        runner_tier: 'linux_2c',
        commit_sha: 'sha-clean-c',
        run_attempt: 1,
        conclusion: 'success',
        started_at: '2026-01-10T03:00:00Z',
        completed_at: '2026-01-10T03:01:00Z',
      },
    ];

    const res = analyzeJobRuns(jobs, []);
    assert.equal(res.summary.flakyRetryCount, 2);
    assert.equal(res.summary.flakyWasteMinutes, 3); // 2 min (linux_4c) + 1 min (linux_2c)
    assert.equal(res.summary.flakyWasteUsd, 0.03); // 2*0.012 + 1*0.006 = 0.03
    assert.ok(res.summary.flakyDevHoursLost > 0);
    assert.equal(res.topFlakyJobs.length, 2);
    assert.equal(res.topFlakyJobs[0].jobName, 'playwright');
    assert.equal(res.topFlakyJobs[0].flakyRetries, 1);
    assert.equal(res.topFlakyJobs[0].totalRuns, 2);
    assert.equal(res.topFlakyJobs[0].flakyRatePct, 50);
  });

  it('analyzeJobRuns supports both argument signatures, period scaling, and merges workflow findings accurately', () => {
    const jobs = [
      {
        repo_name: 'acme/app',
        workflow_name: 'CI',
        job_name: 'lint',
        runner_tier: 'linux_2c',
        duration_seconds: 15,
        started_at: '2026-01-02T10:00:00Z',
      },
      {
        repo_name: 'acme/app',
        workflow_name: 'CI',
        job_name: 'ios',
        runner_tier: 'macos_3c',
        duration_seconds: 70,
        started_at: '2026-01-01T10:00:00Z',
      },
    ];
    const workflows = [
      {
        id: 1,
        repo_name: 'acme/app',
        path: '.github/workflows/ci.yml',
        est_monthly_savings_usd: 25,
        findings: [
          { ruleId: 'AD001', severity: 'critical', line: 5, titleEn: 'Missing timeout', estMonthlySavingsUsd: 10 },
          { ruleId: 'AD003', severity: 'high', line: 9, titleEn: 'macOS runner', estMonthlySavingsUsd: 15 },
        ],
      },
    ];

    // Signature A: (jobs, workflows, { periodDays: 15 }) -> 2x monthly scaling
    const resA = analyzeJobRuns(jobs, workflows, { periodDays: 15 });
    // Signature B: (jobs, { workflows, periodDays: 15 })
    const resB = analyzeJobRuns(jobs, { workflows, periodDays: 15 });
    assert.deepEqual(resA, resB);

    // Raw cost = 1*0.006 + 2*0.062 = 0.13 -> scaled 2x = 0.26
    // Observed-spend calibration caps totalRecoverableMonthlyUsd <= round2(0.26 * 0.85) = 0.22
    assert.equal(resA.summary.totalMonthlyCostUsd, 0.26);
    assert.equal(resA.summary.workflowCount, 1);
    assert.equal(resA.summary.criticalFindings, 1);
    assert.equal(resA.summary.highFindings, 1);
    assert.equal(resA.summary.staticYamlProjectionUsd, 25);
    assert.equal(resA.summary.estimatedYamlSavingsUsd, 0.11);
    assert.equal(resA.summary.totalRecoverableMonthlyUsd, 0.22);
    assert.ok(resA.summary.totalRecoverableMonthlyUsd <= Math.round(resA.summary.totalMonthlyCostUsd * 0.85 * 100) / 100);
    assert.equal(resA.dailyTrend[0].date, '2026-01-01', 'dailyTrend must be sorted ascending');
    assert.equal(resA.dailyTrend[1].date, '2026-01-02');
    assert.equal(resA.runnerBreakdown[0].tier, 'macos_3c', 'runnerBreakdown sorted by cost desc');
    assert.equal(resA.topFindings[0].ruleId, 'AD001', 'topFindings sorted by severity desc');

    // When 0 job runs exist, full uncalibrated static YAML projection is surfaced
    const yamlOnly = analyzeJobRuns([], workflows);
    assert.equal(yamlOnly.summary.totalMonthlyCostUsd, 0);
    assert.equal(yamlOnly.summary.staticYamlProjectionUsd, 25);
    assert.equal(yamlOnly.summary.estimatedYamlSavingsUsd, 25);
    assert.equal(yamlOnly.summary.totalRecoverableMonthlyUsd, 25);
  });

  it('analyzeJobRuns guarantees zero NaN on empty, nullish, or zero-cost self-hosted datasets', () => {
    const empty = analyzeJobRuns([], []);
    assert.equal(empty.summary.totalJobs, 0);
    assert.equal(empty.summary.totalMonthlyCostUsd, 0);
    assert.equal(empty.summary.roundingTaxPct, 0);
    assert.deepEqual(empty.dailyTrend, []);
    assert.deepEqual(empty.runnerBreakdown, []);
    assert.ok(!JSON.stringify(empty).includes('NaN'));

    const selfHostedOnly = analyzeJobRuns([
      null,
      { job_name: 'sh-build', runner_tier: 'self_hosted', duration_seconds: 40, started_at: '2026-01-01T00:00:00Z' },
    ]);
    assert.equal(selfHostedOnly.summary.totalJobs, 1);
    assert.equal(selfHostedOnly.summary.totalMonthlyCostUsd, 0);
    assert.equal(selfHostedOnly.summary.roundingTaxUsd, 0);
    assert.equal(selfHostedOnly.runnerBreakdown[0].sharePct, 100);
    assert.ok(!JSON.stringify(selfHostedOnly).includes('NaN'));
  });
});

// ===========================================================================
// 7. Runner Cost Simulator (5 Options, $0.002/min Stress Test, Recommendation)
// ===========================================================================

describe('runner-simulator: 5-option comparison, $0.002/min stress-test toggle & recommendation', () => {
  it('exports frozen DEFAULT_SIMULATOR_PARAMS and sanitizes bounds, booleans, and aliases', () => {
    assert.ok(Object.isFrozen(DEFAULT_SIMULATOR_PARAMS));
    assert.equal(DEFAULT_SIMULATOR_PARAMS.selfHostedHardwareMonthly, 65);
    assert.equal(DEFAULT_SIMULATOR_PARAMS.includeSelfHostedPlatformFee, false);
    assert.equal(DEFAULT_SIMULATOR_PARAMS.selfHostedPlatformFeePerMin, 0.002);
    assert.equal(DEFAULT_SIMULATOR_PARAMS.perSecondRate, 0.0025);
    assert.equal(DEFAULT_SIMULATOR_PARAMS.bareMetalRate, 0.004);
    assert.equal(DEFAULT_SIMULATOR_PARAMS.bareMetalSpeedup, 1.7);
    assert.equal(DEFAULT_SIMULATOR_PARAMS.yamlSavingsPct, null);

    const safe = sanitizeSimulatorParams({
      selfHostedHardwareMonthly: -10,
      includeSelfHostedPlatformFee: 'true',
      selfHostedPlatformFeeRate: 0.003,
      bareMetalSpeedup: 99,
      yamlSavingsPct: 120,
    });
    assert.equal(safe.selfHostedHardwareMonthly, 0);
    assert.equal(safe.includeSelfHostedPlatformFee, true);
    assert.equal(safe.selfHostedPlatformFeePerMin, 0.003);
    assert.equal(safe.bareMetalSpeedup, 20);
    assert.equal(safe.yamlSavingsPct, 95);
  });

  it('simulateRunnerCosts returns all 5 options and recommends the single lowest-cost non-baseline option', () => {
    const analysis = {
      summary: {
        totalJobs: 1000,
        totalActualMinutes: 600,
        totalBilledMinutes: 1000,
        totalMonthlyCostUsd: 60,
        roundingTaxUsd: 24,
        flakyWasteUsd: 6,
        estimatedYamlSavingsUsd: 18,
      },
      runnerBreakdown: [
        { tier: 'linux_2c', jobs: 1000, actualMinutes: 600, billedMinutes: 1000, costUsd: 60 },
      ],
    };

    const sim = simulateRunnerCosts(analysis, { yamlSavingsPct: 30 });
    assert.equal(sim.options.length, 5);
    assert.deepEqual(
      sim.options.map((o) => o.id),
      ['github_current', 'github_patched', 'per_second_cloud', 'bare_metal_fast', 'self_hosted']
    );

    const byId = Object.fromEntries(sim.options.map((o) => [o.id, o]));
    assert.equal(byId.github_current.monthlyUsd, 60);
    assert.equal(byId.github_current.savingsMonthlyUsd, 0);
    assert.equal(byId.github_current.recommended, false);
    assert.equal(byId.github_patched.monthlyUsd, 42); // 60 * 0.7
    assert.equal(byId.per_second_cloud.monthlyUsd, 15); // weightedActual = 600 * 10 = 6000 -> wait: breakdown cost=60 vs 1000*0.006=6 (10x period scale) -> 6000 * 0.0025 = 15
    assert.equal(byId.bare_metal_fast.monthlyUsd, 14.12); // (6000 / 1.7) * 0.004 = 14.12
    assert.equal(byId.self_hosted.monthlyUsd, 65);

    const recommended = sim.options.filter((o) => o.recommended);
    assert.equal(recommended.length, 1);
    assert.equal(recommended[0].id, 'bare_metal_fast');
  });

  it('toggles the $0.002/min self-hosted platform fee stress test accurately and flips recommendation when threshold crossed', () => {
    // High-volume Linux workload: 50,000 actual min, 60,000 billed min -> $360/mo on GitHub
    // Per-second cloud = 50,000 * 0.0025 = $125/mo
    // Bare-metal fast = (50,000 / 1.7) * 0.004 = $117.65/mo
    // Self-hosted OFF = $65/mo (wins!)
    // Self-hosted ON (+60,000 * $0.002 = +$120/mo) = $185/mo (loses to bare_metal_fast!)
    const heavyAnalysis = {
      summary: {
        totalJobs: 30000,
        totalActualMinutes: 50000,
        totalBilledMinutes: 60000,
        totalMonthlyCostUsd: 360,
        roundingTaxUsd: 60,
        flakyWasteUsd: 10,
        estimatedYamlSavingsUsd: 90,
      },
      runnerBreakdown: [
        { tier: 'linux_2c', jobs: 30000, actualMinutes: 50000, billedMinutes: 60000, costUsd: 360 },
      ],
    };

    const simOff = simulateRunnerCosts(heavyAnalysis, {
      selfHostedHardwareMonthly: 65,
      includeSelfHostedPlatformFee: false,
      selfHostedPlatformFeePerMin: 0.002,
    });
    const shOff = simOff.options.find((o) => o.id === 'self_hosted');
    assert.equal(shOff.monthlyUsd, 65);
    assert.equal(simOff.assumptions.platformFeeMonthlyUsd, 0);
    assert.equal(shOff.recommended, true, 'self_hosted should be recommended when fee toggle is OFF');

    const simOn = simulateRunnerCosts(heavyAnalysis, {
      selfHostedHardwareMonthly: 65,
      includeSelfHostedPlatformFee: true,
      selfHostedPlatformFeePerMin: 0.002,
    });
    const shOn = simOn.options.find((o) => o.id === 'self_hosted');
    assert.equal(simOn.assumptions.platformFeeMonthlyUsd, 120);
    assert.equal(shOn.monthlyUsd, 185);
    assert.equal(shOn.recommended, false, 'self_hosted should lose recommendation once $0.002/min fee makes it pricier');
    assert.equal(simOn.options.find((o) => o.recommended).id, 'bare_metal_fast');
  });

  it('simulateRunnerCosts handles empty zero-workload input cleanly with zero NaN', () => {
    const emptySim = simulateRunnerCosts({}, { includeSelfHostedPlatformFee: true });
    assert.equal(emptySim.baselineMonthlyUsd, 0);
    assert.equal(emptySim.options.length, 5);
    for (const opt of emptySim.options) {
      assert.equal(opt.monthlyUsd, 0);
      assert.equal(opt.annualUsd, 0);
      assert.equal(opt.savingsMonthlyUsd, 0);
      assert.equal(opt.savingsPct, 0);
    }
    assert.ok(!JSON.stringify(emptySim).includes('NaN'));
  });
});

// ===========================================================================
// 8. v1.1.0 Upgrades: Isomorphic SHA-256, Coherent KPI Math, SARIF 2.1.0,
//    ignoreRules Config, Browser-Safe Engine Purity & Reusable action.yml
// ===========================================================================

describe('v1.1.0: sha256Hex, KPI coherence, SARIF 2.1.0, ignoreRules & action.yml', () => {
  it('sha256Hex produces byte-for-byte identical output to node:crypto across edge cases and UTF-8', () => {
    const vectors = [
      '',
      'abc',
      'ActionsDiet v1.1.0',
      'a'.repeat(55),
      'a'.repeat(56),
      'a'.repeat(63),
      'a'.repeat(64),
      'a'.repeat(65),
      'a'.repeat(128),
      '中文账单测试 · CI 账单瘦身审计台',
      'emoji 🚀🔥✂️ + accents café naïve résumé',
      'job-fingerprint|'.repeat(250),
    ];
    for (const input of vectors) {
      const expected = crypto.createHash('sha256').update(input, 'utf8').digest('hex');
      const actual = sha256Hex(input);
      assert.equal(actual, expected, `SHA-256 mismatch for input length ${input.length}`);
      assert.match(actual, /^[0-9a-f]{64}$/);
    }
  });

  it('keeps all 6 browser-safe ESM engine modules 100% free of node:* imports', () => {
    const browserSafeEngines = [
      'sha256.mjs',
      'workflow-auditor.mjs',
      'patch-generator.mjs',
      'billing-analyzer.mjs',
      'runner-simulator.mjs',
      'report-exporter.mjs',
    ];
    const nodeImportRe = /(?:from\s+['"]node:|import\s*\(\s*['"]node:|require\s*\(\s*['"]node:)/;
    for (const file of browserSafeEngines) {
      const fullPath = path.join(ENGINE_DIR, file);
      assert.ok(fs.existsSync(fullPath), `Missing engine module ${file}`);
      const content = fs.readFileSync(fullPath, 'utf8');
      assert.equal(nodeImportRe.test(content), false, `Engine ${file} must not import node:*`);
    }
  });

  it('maintains coherent KPI math on saas-team-runs.json + all 4 sample workflows (recoverable <= 85% of monthly spend)', () => {
    const runsRaw = fs.readFileSync(path.join(SAMPLES_DIR, 'saas-team-runs.json'), 'utf8');
    const parsed = parseRunsJson(runsRaw);
    const wfDir = path.join(SAMPLES_DIR, 'workflows');
    const workflows = fs
      .readdirSync(wfDir)
      .filter((name) => /\.ya?ml$/i.test(name))
      .sort()
      .map((name) => {
        const content = fs.readFileSync(path.join(wfDir, name), 'utf8');
        const audit = auditWorkflowYaml(content, { filename: name, path: `.github/workflows/${name}` });
        return {
          path: `.github/workflows/${name}`,
          filename: name,
          score: audit.score,
          findings: audit.findings,
          est_monthly_savings_usd: audit.estMonthlySavingsUsd,
        };
      });

    const analysis = analyzeJobRuns(parsed.jobs, workflows);
    const s = analysis.summary;
    assert.equal(s.totalJobs, 2588);
    assert.ok(s.totalMonthlyCostUsd > 300, `Expected realistic SaaS monthly spend > $300, got ${s.totalMonthlyCostUsd}`);
    assert.ok(s.roundingTaxUsd > 100, `Expected rounding tax > $100, got ${s.roundingTaxUsd}`);
    assert.ok(s.flakyWasteUsd > 40, `Expected flaky waste > $40, got ${s.flakyWasteUsd}`);
    assert.ok(s.staticYamlProjectionUsd > 0, 'staticYamlProjectionUsd should reflect raw YAML projection');
    assert.ok(
      s.totalRecoverableMonthlyUsd <= s.totalMonthlyCostUsd,
      `totalRecoverableMonthlyUsd (${s.totalRecoverableMonthlyUsd}) must not exceed totalMonthlyCostUsd (${s.totalMonthlyCostUsd})`
    );
    const cap85 = Math.round(s.totalMonthlyCostUsd * 0.85 * 100) / 100;
    assert.ok(
      s.totalRecoverableMonthlyUsd <= cap85,
      `totalRecoverableMonthlyUsd (${s.totalRecoverableMonthlyUsd}) must be <= 85% cap (${cap85})`
    );
    assert.ok(!JSON.stringify(analysis).includes('NaN'));
  });

  it('generateSarifReport outputs valid SARIF 2.1.0 with 18 RULES, severity levels, and file locations', () => {
    const bloatedYaml = fs.readFileSync(path.join(SAMPLES_DIR, 'workflows', 'ci-bloated.yml'), 'utf8');
    const audit = auditWorkflowYaml(bloatedYaml, {
      filename: 'ci-bloated.yml',
      path: '.github/workflows/ci-bloated.yml',
    });

    const sarifText = generateSarifReport([
      {
        path: '.github/workflows/ci-bloated.yml',
        findings: audit.findings,
      },
    ]);
    const sarif = JSON.parse(sarifText);
    assert.equal(sarif.version, '2.1.0');
    assert.ok(typeof sarif.$schema === 'string' && sarif.$schema.includes('sarif-2.1.0'));
    assert.equal(sarif.runs.length, 1);

    const driver = sarif.runs[0].tool.driver;
    assert.equal(driver.name, 'ActionsDiet');
    assert.equal(driver.rules.length, RULES.length);
    assert.equal(driver.rules.length, 18);

    const results = sarif.runs[0].results;
    assert.equal(results.length, audit.findings.length);
    assert.ok(results.length >= 10);
    for (const r of results) {
      assert.match(r.ruleId, /^AD\d{3}$/);
      assert.ok(['error', 'warning', 'note'].includes(r.level), `Unexpected SARIF level: ${r.level}`);
      assert.ok(typeof r.message?.text === 'string' && r.message.text.length > 0);
      const phys = r.locations?.[0]?.physicalLocation;
      assert.equal(phys?.artifactLocation?.uri, '.github/workflows/ci-bloated.yml');
      assert.ok(Number.isInteger(phys?.region?.startLine) && phys.region.startLine >= 1);
    }

    // Explicit severity -> SARIF level mapping check
    const syntheticSarif = JSON.parse(
      generateSarifReport([
        {
          path: './.github/workflows/map.yml',
          findings: [
            { ruleId: 'AD001', severity: 'critical', line: 4, messageEn: 'Crit' },
            { ruleId: 'AD003', severity: 'high', line: 8, messageEn: 'High' },
            { ruleId: 'AD011', severity: 'medium', line: 12, messageEn: 'Med' },
            { ruleId: 'AD017', severity: 'low', line: 16, messageEn: 'Low' },
          ],
        },
      ])
    );
    assert.deepEqual(
      syntheticSarif.runs[0].results.map((r) => r.level),
      ['error', 'error', 'warning', 'note']
    );
    assert.equal(
      syntheticSarif.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri,
      '.github/workflows/map.yml'
    );
  });

  it('generateSarifReport handles empty or clean workflows with 0 results cleanly', () => {
    const emptySarif = JSON.parse(generateSarifReport([]));
    assert.equal(emptySarif.version, '2.1.0');
    assert.equal(emptySarif.runs[0].tool.driver.rules.length, 18);
    assert.deepEqual(emptySarif.runs[0].results, []);
  });

  it('auditWorkflowYaml supports ignoreRules (case-insensitive) and recalculates score & savings', () => {
    const sampleYaml = `name: Ignore Rules Test
on:
  pull_request:
    paths-ignore: ['**.md']
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm install
      - run: npm test
`;
    const baseline = auditWorkflowYaml(sampleYaml, { filename: 'ignore-test.yml' });
    assert.ok(ruleIdsOf(baseline).includes('AD001'));
    assert.ok(ruleIdsOf(baseline).includes('AD002'));
    assert.ok(ruleIdsOf(baseline).includes('AD008'));
    assert.ok(baseline.score < 100);

    const filtered = auditWorkflowYaml(sampleYaml, {
      filename: 'ignore-test.yml',
      ignoreRules: ['ad001', 'AD002'],
    });
    assert.equal(ruleIdsOf(filtered).includes('AD001'), false);
    assert.equal(ruleIdsOf(filtered).includes('AD002'), false);
    assert.equal(ruleIdsOf(filtered).includes('AD008'), true);
    assert.ok(filtered.findings.length < baseline.findings.length);
    assert.ok(filtered.score > baseline.score, `Expected score > ${baseline.score}, got ${filtered.score}`);
    assert.ok(filtered.estMonthlySavingsUsd < baseline.estMonthlySavingsUsd);

    const allIgnored = auditWorkflowYaml(sampleYaml, {
      filename: 'ignore-test.yml',
      ignoreRules: ['AD001', 'AD002', 'AD008'],
    });
    assert.equal(allIgnored.findings.length, 0);
    assert.equal(allIgnored.score, 100);
    assert.equal(allIgnored.estMonthlySavingsUsd, 0);
  });

  it('action.yml is valid YAML and declares composite action inputs, outputs, and zero-npm-install execution', () => {
    assert.ok(fs.existsSync(ACTION_YML_PATH), `action.yml not found at ${ACTION_YML_PATH}`);
    const raw = fs.readFileSync(ACTION_YML_PATH, 'utf8');

    // Structural checks on composite manifest
    assert.match(raw, /^name:\s*['"]ActionsDiet/m);
    assert.match(raw, /^description:\s*.+/m);
    assert.match(raw, /^runs:\s*\n\s+using:\s*['"]?composite['"]?/m);
    for (const inputKey of ['path:', 'fail-on:', 'sarif-file:', 'config:', 'step-summary:']) {
      assert.ok(raw.includes(inputKey), `action.yml missing input ${inputKey}`);
    }
    for (const outputKey of ['score:', 'findings-count:', 'critical-count:', 'high-count:', 'sarif-file:']) {
      assert.ok(raw.includes(outputKey), `action.yml missing output ${outputKey}`);
    }
    assert.ok(raw.includes('actionsdiet-cli.mjs'), 'action.yml must invoke actionsdiet-cli.mjs directly');
    assert.equal(/npm\s+install/i.test(raw), false, 'action.yml must require zero npm install');

    // Strict YAML parser check via Ruby Psych when available on host (macOS & GitHub Ubuntu runners)
    try {
      const parsedJson = execFileSync(
        'ruby',
        ['-ryaml', '-rjson', '-e', 'puts JSON.generate(YAML.safe_load(File.read(ARGV[0])))', ACTION_YML_PATH],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
      );
      const doc = JSON.parse(parsedJson);
      assert.equal(doc.runs.using, 'composite');
      assert.equal(doc.branding.icon, 'scissors');
      assert.equal(doc.inputs.path.default, '.github/workflows');
      assert.equal(doc.inputs.config.default, '.actionsdiet.json');
      assert.equal(doc.inputs['step-summary'].default, 'true');
      assert.ok(doc.outputs.score && doc.outputs['findings-count'] && doc.outputs['sarif-file']);
    } catch (err) {
      if (err && err.code !== 'ENOENT') throw err;
    }
  });
});
