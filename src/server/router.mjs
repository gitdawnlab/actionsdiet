import fs from 'node:fs';
import path from 'node:path';

import {
  DEFAULT_RUNNER_RATES,
  parseBillingCsv,
  parseRunsJson,
} from '../engine/billing-analyzer.mjs';
import { DEFAULT_SIMULATOR_PARAMS } from '../engine/runner-simulator.mjs';
import { validateRepoSlug, fetchGitHubRepoData } from '../engine/github-fetcher.mjs';
import {
  generateMarkdownAuditReport,
  generateJobsCsv,
  generateCombinedPatchBundle,
  generateCiGateYaml,
  generateSarifReport,
} from '../engine/report-exporter.mjs';

export const APP_NAME = 'ActionsDiet';
export const APP_VERSION = '1.1.0';
export const MAX_BODY_BYTES = 15 * 1024 * 1024; // 15 MB hard ceiling

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.patch': 'text/x-diff; charset=utf-8',
  '.sarif': 'application/sarif+json; charset=utf-8',
  '.woff2': 'font/woff2',
};

const FALLBACK_FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="14" fill="#1D4ED8"/>
  <path d="M18 44L30 18h4l12 26h-6.2l-2.6-6H26.8l-2.6 6H18zm11.2-11.5h5.6L32 25.6l-2.8 6.9z" fill="#FFFFFF"/>
  <circle cx="48" cy="18" r="6" fill="#10B981"/>
</svg>`;

function round2(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function sendBuffer(req, res, statusCode, body, headers = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body ?? ''), 'utf8');
  const finalHeaders = {
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': String(buf.length),
    ...headers,
  };
  res.writeHead(statusCode, finalHeaders);
  if (req.method === 'HEAD') {
    res.end();
  } else {
    res.end(buf);
  }
}

function sendJson(req, res, statusCode, payload, extraHeaders = {}) {
  const text = JSON.stringify(payload);
  sendBuffer(req, res, statusCode, text, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
}

function sendEmpty(res, statusCode, headers = {}) {
  res.writeHead(statusCode, {
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end();
}

function sanitizeErrorMessage(message, secret) {
  let msg = String(message || 'Internal Server Error');
  if (secret && typeof secret === 'string' && secret.length >= 4) {
    msg = msg.split(secret).join('[REDACTED]');
  }
  // Also redact GitHub PAT patterns defensively
  msg = msg.replace(/\b(ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]+\b/g, '[REDACTED]');
  return msg;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const contentLengthHeader = req.headers['content-length'];
    if (contentLengthHeader !== undefined) {
      const declared = Number(contentLengthHeader);
      if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
        const err = new Error(`Request body exceeds ${MAX_BODY_BYTES} bytes limit`);
        err.statusCode = 413;
        req.resume();
        reject(err);
        return;
      }
    }

    const chunks = [];
    let total = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        settled = true;
        const err = new Error(`Request body exceeds ${MAX_BODY_BYTES} bytes limit`);
        err.statusCode = 413;
        req.destroy();
        reject(err);
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        const err = new Error('Invalid JSON request body');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function extractParsedJobs(parsed) {
  if (Array.isArray(parsed)) {
    return { jobs: parsed, rowCount: parsed.length };
  }
  if (parsed && typeof parsed === 'object') {
    const jobs = Array.isArray(parsed.jobs)
      ? parsed.jobs
      : Array.isArray(parsed.items)
        ? parsed.items
        : Array.isArray(parsed.runs)
          ? parsed.runs
          : [];
    const rowCount = Number.isFinite(Number(parsed.rowCount)) ? Number(parsed.rowCount) : jobs.length;
    return { jobs, rowCount };
  }
  return { jobs: [], rowCount: 0 };
}

function timestampSlug() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
}

function maybeSaveExport(exportDir, baseFilename, content, saveFlag) {
  if (!saveFlag) return null;
  fs.mkdirSync(exportDir, { recursive: true });
  const ext = path.extname(baseFilename);
  const stem = path.basename(baseFilename, ext);
  const finalName = `${stem}-${timestampSlug()}${ext}`;
  const fullPath = path.resolve(exportDir, finalName);
  fs.writeFileSync(fullPath, content, 'utf8');
  return fullPath;
}

function hasUnsafePathSequence(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return false;
  if (rawPath.includes('\0') || rawPath.includes('\\')) return true;
  if (/(^|\/)\.\.(\/|$)/.test(rawPath)) return true;
  if (/%00|%5c|%2e%2e|%2e\.|\.%2e/i.test(rawPath)) return true;
  return false;
}

function safeDecodePath(rawPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return { errorStatus: 400, decoded: null };
  }
  if (hasUnsafePathSequence(decoded)) {
    return { errorStatus: 403, decoded: null };
  }
  // Check a second decode pass to defeat double-encoded traversal like %252e%252e
  try {
    const twice = decodeURIComponent(decoded);
    if (hasUnsafePathSequence(twice)) {
      return { errorStatus: 403, decoded: null };
    }
  } catch {
    // Non-URI % literal after first decode is fine
  }
  return { errorStatus: null, decoded };
}

function readSampleWorkflows(samplesDir, preset) {
  const workflowsRoot = path.join(samplesDir, 'workflows');
  if (!fs.existsSync(workflowsRoot)) return [];

  const presetDir = path.join(workflowsRoot, preset);
  const targetDir = fs.existsSync(presetDir) && fs.statSync(presetDir).isDirectory() ? presetDir : workflowsRoot;

  const entries = fs.readdirSync(targetDir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!/\.ya?ml$/i.test(entry.name)) continue;
    const full = path.join(targetDir, entry.name);
    const content = fs.readFileSync(full, 'utf8');
    files.push({
      path: `.github/workflows/${entry.name}`,
      filename: entry.name,
      content,
    });
  }
  return files;
}

function buildFallbackDemoData(preset) {
  const isMonorepo = preset === 'monorepo';
  const repoName = isMonorepo ? 'acme-org/cloud-monorepo' : 'acme-saas/web-platform';

  const workflows = isMonorepo
    ? [
        {
          path: '.github/workflows/monorepo-ci.yml',
          filename: 'monorepo-ci.yml',
          content: `name: Monorepo CI
on: [push, pull_request]
jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v3
        with:
          node-version: 20
      - run: npm install
      - run: npm run lint
  typecheck:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - run: npm run typecheck
  format-check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - run: npm run format:check
  matrix-tests:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        node: [18, 20, 22]
        pkg: [web, api, worker]
    steps:
      - uses: actions/checkout@v3
      - run: npm test --workspace=\${{ matrix.pkg }}
`,
        },
        {
          path: '.github/workflows/docker-build.yml',
          filename: 'docker-build.yml',
          content: `name: Docker Build
on: [push, pull_request]
jobs:
  build-image:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: thirdparty/custom-scanner@main
      - run: docker build -t acme/api:latest .
`,
        },
        {
          path: '.github/workflows/cross-platform.yml',
          filename: 'cross-platform.yml',
          content: `name: Cross Platform Check
on:
  schedule:
    - cron: '*/15 * * * *'
  push:
jobs:
  macos-script:
    runs-on: macos-latest
    steps:
      - uses: actions/checkout@v4
      - run: node scripts/check-health.mjs
  windows-script:
    runs-on: windows-latest
    steps:
      - uses: actions/checkout@v4
      - run: node scripts/check-health.mjs
`,
        },
      ]
    : [
        {
          path: '.github/workflows/ci.yml',
          filename: 'ci.yml',
          content: `name: SaaS Web CI
on: [push, pull_request]
jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
        with:
          node-version: 20
      - run: npm install
      - run: npm run lint
  typecheck:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - run: npx tsc --noEmit
  unit-test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
        with:
          node-version: 20
      - run: npm install
      - run: npm test
`,
        },
        {
          path: '.github/workflows/e2e-macos.yml',
          filename: 'e2e-macos.yml',
          content: `name: E2E Suite
on:
  push:
  pull_request:
jobs:
  e2e-web:
    runs-on: macos-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: actions/setup-python@v4
        with:
          python-version: '3.12'
      - run: pytest tests/e2e
`,
        },
        {
          path: '.github/workflows/nightly-heartbeat.yml',
          filename: 'nightly-heartbeat.yml',
          content: `name: Heartbeat Monitor
on:
  schedule:
    - cron: '*/15 * * * *'
jobs:
  ping:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: acme/ping-action@master
      - run: curl -fsS https://example.com/health
`,
        },
      ];

  // Deterministic PRNG for repeatable 30-day job telemetry (220+ jobs)
  let seed = isMonorepo ? 48271 : 16807;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const templates = isMonorepo
    ? [
        { workflow: 'Monorepo CI', job: 'lint', tier: 'linux_2core', os: 'linux', minSec: 18, maxSec: 46, flakyRate: 0.04 },
        { workflow: 'Monorepo CI', job: 'typecheck', tier: 'linux_2core', os: 'linux', minSec: 25, maxSec: 52, flakyRate: 0.03 },
        { workflow: 'Monorepo CI', job: 'format-check', tier: 'linux_2core', os: 'linux', minSec: 11, maxSec: 29, flakyRate: 0.02 },
        { workflow: 'Monorepo CI', job: 'matrix-tests (web)', tier: 'linux_4core', os: 'linux', minSec: 130, maxSec: 265, flakyRate: 0.14 },
        { workflow: 'Monorepo CI', job: 'matrix-tests (api)', tier: 'linux_4core', os: 'linux', minSec: 195, maxSec: 380, flakyRate: 0.16 },
        { workflow: 'Docker Build', job: 'build-image', tier: 'linux_8core', os: 'linux', minSec: 250, maxSec: 510, flakyRate: 0.08 },
        { workflow: 'Cross Platform Check', job: 'macos-script', tier: 'macos_3core', os: 'macos', minSec: 24, maxSec: 55, flakyRate: 0.06 },
        { workflow: 'Cross Platform Check', job: 'windows-script', tier: 'windows_2core', os: 'windows', minSec: 35, maxSec: 88, flakyRate: 0.07 },
      ]
    : [
        { workflow: 'SaaS Web CI', job: 'lint', tier: 'linux_2core', os: 'linux', minSec: 16, maxSec: 44, flakyRate: 0.03 },
        { workflow: 'SaaS Web CI', job: 'typecheck', tier: 'linux_2core', os: 'linux', minSec: 22, maxSec: 51, flakyRate: 0.04 },
        { workflow: 'SaaS Web CI', job: 'unit-test', tier: 'linux_2core', os: 'linux', minSec: 95, maxSec: 235, flakyRate: 0.11 },
        { workflow: 'E2E Suite', job: 'e2e-web', tier: 'macos_3core', os: 'macos', minSec: 145, maxSec: 320, flakyRate: 0.22 },
        { workflow: 'Heartbeat Monitor', job: 'ping', tier: 'linux_2core', os: 'linux', minSec: 9, maxSec: 23, flakyRate: 0.02 },
        { workflow: 'Release Check', job: 'windows-smoke', tier: 'windows_2core', os: 'windows', minSec: 38, maxSec: 92, flakyRate: 0.08 },
      ];

  const jobs = [];
  const baseTime = Date.now();
  const totalDays = 30;
  const jobsPerDay = isMonorepo ? 8 : 7;

  for (let dayOffset = totalDays - 1; dayOffset >= 0; dayOffset -= 1) {
    for (let idx = 0; idx < jobsPerDay; idx += 1) {
      const tpl = templates[(dayOffset * jobsPerDay + idx) % templates.length];
      const startMs = baseTime - dayOffset * 86400_000 - (jobsPerDay - idx) * 3100_000;
      const sec = Math.round(tpl.minSec + rand() * (tpl.maxSec - tpl.minSec));
      const commitSha = `${preset.slice(0, 3)}${String(dayOffset * 100 + idx).padStart(7, '0')}`;
      const isFlaky = rand() < tpl.flakyRate;

      if (isFlaky) {
        const failSec = Math.max(15, Math.round(sec * 0.8));
        jobs.push({
          repoName,
          workflowName: tpl.workflow,
          jobName: tpl.job,
          runnerOs: tpl.os,
          runnerTier: tpl.tier,
          status: 'completed',
          conclusion: 'failure',
          runAttempt: 1,
          commitSha,
          startedAt: new Date(startMs).toISOString(),
          completedAt: new Date(startMs + failSec * 1000).toISOString(),
          durationSeconds: failSec,
          isFlakyRetry: true,
        });
        const retryStart = startMs + (failSec + 45) * 1000;
        jobs.push({
          repoName,
          workflowName: tpl.workflow,
          jobName: tpl.job,
          runnerOs: tpl.os,
          runnerTier: tpl.tier,
          status: 'completed',
          conclusion: 'success',
          runAttempt: 2,
          commitSha,
          startedAt: new Date(retryStart).toISOString(),
          completedAt: new Date(retryStart + sec * 1000).toISOString(),
          durationSeconds: sec,
          isFlakyRetry: true,
        });
      } else {
        jobs.push({
          repoName,
          workflowName: tpl.workflow,
          jobName: tpl.job,
          runnerOs: tpl.os,
          runnerTier: tpl.tier,
          status: 'completed',
          conclusion: 'success',
          runAttempt: 1,
          commitSha,
          startedAt: new Date(startMs).toISOString(),
          completedAt: new Date(startMs + sec * 1000).toISOString(),
          durationSeconds: sec,
          isFlakyRetry: false,
        });
      }
    }
  }

  return { repoName, workflows, jobs };
}

function loadDemoPreset(db, samplesDir, preset) {
  const normalizedPreset = preset === 'monorepo' ? 'monorepo' : preset === 'saas-team' ? 'saas-team' : null;
  if (!normalizedPreset) {
    const err = new Error('Invalid demo preset: expected "saas-team" or "monorepo"');
    err.statusCode = 400;
    throw err;
  }

  const fallback = buildFallbackDemoData(normalizedPreset);
  const { rates } = db.getSettings();

  // Prefer real sample workflow files when present
  let workflowFiles = readSampleWorkflows(samplesDir, normalizedPreset);
  if (workflowFiles.length === 0) {
    workflowFiles = fallback.workflows;
  }

  // Prefer real sample job runs / billing CSV when present
  let jobs = [];
  let sourceType = 'demo_fallback';
  let filename = `${normalizedPreset}-demo`;

  if (normalizedPreset === 'saas-team') {
    const jsonPath = path.join(samplesDir, 'saas-team-runs.json');
    if (fs.existsSync(jsonPath)) {
      const rawText = fs.readFileSync(jsonPath, 'utf8');
      const parsed = extractParsedJobs(parseRunsJson(rawText, { filename: 'saas-team-runs.json', repoName: fallback.repoName, rates }));
      if (parsed.jobs.length > 0) {
        jobs = parsed.jobs;
        sourceType = 'demo_runs_json';
        filename = 'saas-team-runs.json';
      }
    }
  } else if (normalizedPreset === 'monorepo') {
    const csvPath = path.join(samplesDir, 'monorepo-billing.csv');
    const jsonPath = path.join(samplesDir, 'monorepo-runs.json');
    if (fs.existsSync(csvPath)) {
      const rawText = fs.readFileSync(csvPath, 'utf8');
      const parsed = extractParsedJobs(parseBillingCsv(rawText, { filename: 'monorepo-billing.csv', repoName: fallback.repoName, rates }));
      if (parsed.jobs.length > 0) {
        jobs = parsed.jobs;
        sourceType = 'demo_billing_csv';
        filename = 'monorepo-billing.csv';
      }
    } else if (fs.existsSync(jsonPath)) {
      const rawText = fs.readFileSync(jsonPath, 'utf8');
      const parsed = extractParsedJobs(parseRunsJson(rawText, { filename: 'monorepo-runs.json', repoName: fallback.repoName, rates }));
      if (parsed.jobs.length > 0) {
        jobs = parsed.jobs;
        sourceType = 'demo_runs_json';
        filename = 'monorepo-runs.json';
      }
    }
  }

  if (jobs.length === 0) {
    jobs = fallback.jobs;
  }

  const repoName = String(jobs[0]?.repoName || jobs[0]?.repo_name || fallback.repoName);

  return db.runInTransaction(() => {
    db.resetAll();
    const audited = db.upsertWorkflowAudits(repoName, workflowFiles);
    const batch = db.importJobsBatch({
      sourceType,
      filename,
      repoName,
      jobs,
      rowCount: jobs.length,
    });
    return {
      ok: true,
      preset: normalizedPreset,
      workflowsLoaded: audited.length,
      jobsInserted: batch.insertedCount,
    };
  });
}

function parseQueryParams(searchParams) {
  const out = {};
  for (const [k, v] of searchParams.entries()) {
    out[k] = v;
  }
  return out;
}

function assertValidRepoSlug(repoInput) {
  const trimmed = String(repoInput || '').trim();
  if (!trimmed) {
    const err = new Error('Repository slug is required (expected "owner/repo")');
    err.statusCode = 400;
    throw err;
  }
  let res;
  try {
    res = validateRepoSlug(trimmed);
  } catch (e) {
    e.statusCode = 400;
    throw e;
  }
  if (!res || res === false || res?.valid === false || res?.ok === false) {
    const err = new Error(
      res?.error || res?.message || `Invalid GitHub repository slug "${trimmed}" (expected "owner/repo")`
    );
    err.statusCode = 400;
    throw err;
  }
  if (typeof res === 'string') return res;
  if (res.fullName) return String(res.fullName);
  if (res.slug) return String(res.slug);
  if (res.owner && res.repo) return `${res.owner}/${res.repo}`;
  return trimmed;
}

function enrichWorkflowsForExport(workflows) {
  return (workflows || []).map((w) => ({
    ...w,
    repoName: w.repo_name,
    rawYaml: w.raw_yaml,
    patchedYaml: w.patched_yaml,
    unifiedDiff: w.unified_diff,
    estMonthlySavingsUsd: w.est_monthly_savings_usd,
    updatedAt: w.updated_at,
  }));
}

export function createRouter({ db, webDir, samplesDir, exportDir, fetchImpl = globalThis.fetch }) {
  const resolvedWebDir = path.resolve(webDir);
  const resolvedSamplesDir = path.resolve(samplesDir);
  const resolvedExportDir = path.resolve(exportDir);

  function serveStaticAsset(req, res, rawPathname) {
    if (hasUnsafePathSequence(rawPathname)) {
      sendJson(req, res, 403, { ok: false, error: 'Forbidden path' });
      return;
    }

    const { errorStatus, decoded } = safeDecodePath(rawPathname);
    if (errorStatus) {
      sendJson(req, res, errorStatus, { ok: false, error: errorStatus === 403 ? 'Forbidden path' : 'Invalid URL encoding' });
      return;
    }

    const normalized = decoded === '/' ? '/index.html' : decoded;
    const candidate = path.resolve(resolvedWebDir, `.${normalized}`);
    const rel = path.relative(resolvedWebDir, candidate);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      sendJson(req, res, 403, { ok: false, error: 'Forbidden path' });
      return;
    }

    if (!fs.existsSync(candidate)) {
      sendJson(req, res, 404, { ok: false, error: 'Not Found' });
      return;
    }

    const stat = fs.statSync(candidate);
    if (!stat.isFile()) {
      sendJson(req, res, 404, { ok: false, error: 'Not Found' });
      return;
    }

    // Prevent symlink escape outside webDir
    const realRoot = fs.realpathSync(resolvedWebDir);
    const realTarget = fs.realpathSync(candidate);
    const realRel = path.relative(realRoot, realTarget);
    if (realRel.startsWith('..') || path.isAbsolute(realRel)) {
      sendJson(req, res, 403, { ok: false, error: 'Forbidden path' });
      return;
    }

    const ext = path.extname(realTarget).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const data = fs.readFileSync(realTarget);
    sendBuffer(req, res, 200, data, {
      'Content-Type': contentType,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    });
  }

  return async function handleRequest(req, res) {
    const method = (req.method || 'GET').toUpperCase();
    const rawUrl = req.url || '/';
    const rawPathOnly = rawUrl.split('?')[0];

    // Early block on raw path traversal attempts before URL parsing normalizes `..`
    if (hasUnsafePathSequence(rawPathOnly)) {
      sendJson(req, res, 403, { ok: false, error: 'Forbidden path' });
      return;
    }

    let url;
    try {
      url = new URL(rawUrl, 'http://localhost');
    } catch {
      sendJson(req, res, 400, { ok: false, error: 'Malformed request URL' });
      return;
    }

    const pathname = url.pathname;
    const isRead = method === 'GET' || method === 'HEAD';

    try {
      // Favicon routes (zero 404)
      if (isRead && (pathname === '/favicon.ico' || pathname === '/favicon.svg')) {
        const svgPath = path.join(resolvedWebDir, 'favicon.svg');
        if (fs.existsSync(svgPath) && fs.statSync(svgPath).isFile()) {
          const data = fs.readFileSync(svgPath);
          sendBuffer(req, res, 200, data, {
            'Content-Type': 'image/svg+xml',
            'Cache-Control': 'public, max-age=3600',
          });
          return;
        }
        if (pathname === '/favicon.ico') {
          const icoPath = path.join(resolvedWebDir, 'favicon.ico');
          if (fs.existsSync(icoPath) && fs.statSync(icoPath).isFile()) {
            const data = fs.readFileSync(icoPath);
            sendBuffer(req, res, 200, data, {
              'Content-Type': 'image/x-icon',
              'Cache-Control': 'public, max-age=3600',
            });
            return;
          }
          sendEmpty(res, 204);
          return;
        }
        sendBuffer(req, res, 200, FALLBACK_FAVICON_SVG, {
          'Content-Type': 'image/svg+xml',
          'Cache-Control': 'public, max-age=3600',
        });
        return;
      }

      // API Routes
      if (pathname.startsWith('/api/')) {
        // GET /api/health
        if (isRead && pathname === '/api/health') {
          sendJson(req, res, 200, {
            ok: true,
            name: APP_NAME,
            version: APP_VERSION,
            dbPath: db.dbPath,
            counts: db.getHealthCounts(),
          });
          return;
        }

        // GET /api/dashboard
        if (isRead && pathname === '/api/dashboard') {
          sendJson(req, res, 200, db.getDashboard());
          return;
        }

        // GET /api/workflows
        if (isRead && pathname === '/api/workflows') {
          sendJson(req, res, 200, { items: db.listWorkflows() });
          return;
        }

        // POST /api/workflows/audit
        if (method === 'POST' && pathname === '/api/workflows/audit') {
          const body = await readJsonBody(req);
          const repoName = String(body.repoName || body.repo_name || 'local/workspace').trim() || 'local/workspace';
          let files = Array.isArray(body.files) ? body.files : null;
          if (!files && typeof body.content === 'string') {
            files = [{ path: body.path || body.filename || '.github/workflows/ci.yml', content: body.content }];
          }
          if (!files || files.length === 0) {
            sendJson(req, res, 400, { ok: false, error: 'Request body must include non-empty "files" array' });
            return;
          }
          const items = db.upsertWorkflowAudits(repoName, files);
          const totalFindings = items.reduce((sum, item) => sum + (Array.isArray(item.findings) ? item.findings.length : 0), 0);
          const estimatedMonthlySavingsUsd = round2(
            items.reduce((sum, item) => sum + Number(item.est_monthly_savings_usd || 0), 0)
          );
          sendJson(req, res, 200, {
            ok: true,
            items,
            totalFindings,
            estimatedMonthlySavingsUsd,
          });
          return;
        }

        // DELETE /api/workflows/:id
        const wfDeleteMatch = method === 'DELETE' ? pathname.match(/^\/api\/workflows\/(\d+)$/) : null;
        if (wfDeleteMatch) {
          const id = Number(wfDeleteMatch[1]);
          const result = db.deleteWorkflow(id);
          if (!result.deleted) {
            sendJson(req, res, 404, { ok: false, error: `Workflow #${id} not found` });
            return;
          }
          sendJson(req, res, 200, { ok: true });
          return;
        }

        // POST /api/import/billing-csv
        if (method === 'POST' && pathname === '/api/import/billing-csv') {
          const body = await readJsonBody(req);
          const csvText = typeof body.csvText === 'string' ? body.csvText : typeof body.csv === 'string' ? body.csv : '';
          if (!csvText.trim()) {
            sendJson(req, res, 400, { ok: false, error: 'Missing non-empty "csvText" field' });
            return;
          }
          const filename = String(body.filename || 'billing.csv');
          const repoName = String(body.repoName || body.repo_name || '');
          const { rates } = db.getSettings();
          let parsed;
          try {
            parsed = extractParsedJobs(parseBillingCsv(csvText, { filename, repoName, rates }));
          } catch (parseErr) {
            parseErr.statusCode = parseErr.statusCode || 400;
            throw parseErr;
          }
          const result = db.importJobsBatch({
            sourceType: 'billing_csv',
            filename,
            repoName,
            jobs: parsed.jobs,
            rowCount: parsed.rowCount,
          });
          sendJson(req, res, 200, { ok: true, ...result });
          return;
        }

        // POST /api/import/runs-json
        if (method === 'POST' && pathname === '/api/import/runs-json') {
          const body = await readJsonBody(req);
          const rawInput = body.runsJson ?? body.json ?? body.data ?? (Array.isArray(body) ? body : null);
          if (rawInput === null || rawInput === undefined || (typeof rawInput === 'string' && !rawInput.trim())) {
            sendJson(req, res, 400, { ok: false, error: 'Missing "runsJson" payload' });
            return;
          }
          const filename = String(body.filename || 'runs.json');
          const repoName = String(body.repoName || body.repo_name || '');
          const { rates } = db.getSettings();
          let parsed;
          try {
            parsed = extractParsedJobs(parseRunsJson(rawInput, { filename, repoName, rates }));
          } catch (parseErr) {
            parseErr.statusCode = parseErr.statusCode || 400;
            throw parseErr;
          }
          const result = db.importJobsBatch({
            sourceType: 'runs_json',
            filename,
            repoName,
            jobs: parsed.jobs,
            rowCount: parsed.rowCount,
          });
          sendJson(req, res, 200, { ok: true, ...result });
          return;
        }

        // POST /api/import/backup
        if (method === 'POST' && pathname === '/api/import/backup') {
          const body = await readJsonBody(req);
          let payload = body;
          if (typeof body.backupJson === 'string') {
            try {
              payload = JSON.parse(body.backupJson);
            } catch {
              sendJson(req, res, 400, { ok: false, error: 'Invalid JSON in "backupJson"' });
              return;
            }
          } else if (body.backup && typeof body.backup === 'object') {
            payload = body.backup;
          }
          const restored = db.restoreFromBackup(payload);
          sendJson(req, res, 200, { ok: true, restored });
          return;
        }

        // POST /api/github/fetch (token strictly in-memory only, never persisted or logged)
        if (method === 'POST' && pathname === '/api/github/fetch') {
          const body = await readJsonBody(req);
          const repoInput = String(body.repo || '').trim();
          const token = typeof body.token === 'string' && body.token.trim() ? body.token.trim() : undefined;
          const maxRuns = Math.max(1, Math.min(100, Math.floor(Number(body.maxRuns) || 40)));

          let normalizedRepo;
          try {
            normalizedRepo = assertValidRepoSlug(repoInput);
          } catch (err) {
            sendJson(req, res, 400, { ok: false, error: sanitizeErrorMessage(err.message, token) });
            return;
          }

          try {
            const fetched = await fetchGitHubRepoData({
              repo: normalizedRepo,
              token,
              maxRuns,
              fetchImpl,
              timeoutMs: 25000,
            });

            const fetchedWorkflows = Array.isArray(fetched?.workflows) ? fetched.workflows : [];
            const fetchedJobs = Array.isArray(fetched?.jobs) ? fetched.jobs : [];
            const resolvedRepo = String(fetched?.repo || normalizedRepo);

            let workflowsImported = 0;
            if (fetchedWorkflows.length > 0) {
              const audited = db.upsertWorkflowAudits(resolvedRepo, fetchedWorkflows);
              workflowsImported = audited.length;
            }

            let jobsInserted = 0;
            let skippedDuplicates = 0;
            if (fetchedJobs.length > 0) {
              const batch = db.importJobsBatch({
                sourceType: 'github_api',
                filename: `${resolvedRepo}@github`,
                repoName: resolvedRepo,
                jobs: fetchedJobs,
                rowCount: fetchedJobs.length,
              });
              jobsInserted = batch.insertedCount;
              skippedDuplicates = batch.skippedDuplicates;
            }

            db.upsertRepository(resolvedRepo, {
              defaultBranch: fetched?.defaultBranch || 'main',
              sourceType: 'github_api',
            });

            sendJson(req, res, 200, {
              ok: true,
              repo: resolvedRepo,
              workflowsImported,
              jobsInserted,
              skippedDuplicates,
              rateLimited: Boolean(fetched?.rateLimited),
              warnings: Array.isArray(fetched?.warnings) ? fetched.warnings : [],
            });
          } catch (err) {
            const status = Number.isInteger(err?.statusCode) ? err.statusCode : Number.isInteger(err?.status) ? err.status : 502;
            sendJson(req, res, status >= 400 && status < 600 ? status : 502, {
              ok: false,
              error: sanitizeErrorMessage(err?.message || 'Failed to fetch data from GitHub API', token),
            });
          }
          return;
        }

        // GET /api/jobs
        if (isRead && pathname === '/api/jobs') {
          const qp = parseQueryParams(url.searchParams);
          const result = db.listJobs({
            q: qp.q || '',
            repo: qp.repo || '',
            runner: qp.runner || '',
            flakyOnly: qp.flakyOnly || '',
            limit: qp.limit ? Number(qp.limit) : 200,
          });
          sendJson(req, res, 200, result);
          return;
        }

        // POST /api/demo/load
        if (method === 'POST' && pathname === '/api/demo/load') {
          const body = await readJsonBody(req);
          const preset = String(body.preset || 'saas-team').trim();
          const result = loadDemoPreset(db, resolvedSamplesDir, preset);
          sendJson(req, res, 200, result);
          return;
        }

        // POST /api/demo/reset
        if (method === 'POST' && pathname === '/api/demo/reset') {
          db.resetAll();
          sendJson(req, res, 200, { ok: true });
          return;
        }

        // GET /api/simulator & POST /api/simulator
        if (isRead && pathname === '/api/simulator') {
          const qp = parseQueryParams(url.searchParams);
          sendJson(req, res, 200, db.getSimulation(qp));
          return;
        }
        if (method === 'POST' && pathname === '/api/simulator') {
          const body = await readJsonBody(req);
          sendJson(req, res, 200, db.getSimulation(body));
          return;
        }

        // GET /api/settings & PATCH/PUT /api/settings
        if (isRead && pathname === '/api/settings') {
          const settings = db.getSettings();
          sendJson(req, res, 200, {
            ...settings,
            defaults: {
              rates: DEFAULT_RUNNER_RATES,
              simulator: DEFAULT_SIMULATOR_PARAMS,
            },
          });
          return;
        }
        if ((method === 'PATCH' || method === 'PUT') && pathname === '/api/settings') {
          const body = await readJsonBody(req);
          const updated = db.updateSettings(body);
          sendJson(req, res, 200, { ok: true, ...updated });
          return;
        }

        // Export endpoints (all support ?save=1 with URL-encoded X-Saved-Path)
        const saveFlag = url.searchParams.get('save') === '1' || url.searchParams.get('save') === 'true';

        if (isRead && pathname === '/api/export/report.md') {
          const dashboard = db.getDashboard();
          const workflows = enrichWorkflowsForExport(db.listWorkflows());
          const simulation = db.getSimulation();
          const md = String(
            generateMarkdownAuditReport({ ...dashboard, dashboard, workflows, simulation }, workflows, simulation) || ''
          );
          const savedPath = maybeSaveExport(resolvedExportDir, 'actionsdiet-report.md', md, saveFlag);
          const headers = {
            'Content-Type': 'text/markdown; charset=utf-8',
            'Content-Disposition': 'attachment; filename="actionsdiet-report.md"',
            'Cache-Control': 'no-store',
          };
          if (savedPath) {
            headers['X-Saved-Path'] = encodeURIComponent(savedPath);
            headers['Access-Control-Expose-Headers'] = 'X-Saved-Path, Content-Disposition';
          }
          sendBuffer(req, res, 200, md, headers);
          return;
        }

        if (isRead && pathname === '/api/export/jobs.csv') {
          const jobs = db.getAllJobsForExport();
          let csv = String(generateJobsCsv(jobs) || '');
          if (csv && !csv.startsWith('\uFEFF')) {
            csv = `\uFEFF${csv}`;
          }
          const savedPath = maybeSaveExport(resolvedExportDir, 'actionsdiet-jobs.csv', csv, saveFlag);
          const headers = {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="actionsdiet-jobs.csv"',
            'Cache-Control': 'no-store',
          };
          if (savedPath) {
            headers['X-Saved-Path'] = encodeURIComponent(savedPath);
            headers['Access-Control-Expose-Headers'] = 'X-Saved-Path, Content-Disposition';
          }
          sendBuffer(req, res, 200, csv, headers);
          return;
        }

        if (isRead && pathname === '/api/export/patches.patch') {
          const workflows = enrichWorkflowsForExport(db.listWorkflows());
          const patchBundle = String(generateCombinedPatchBundle(workflows) || '');
          const savedPath = maybeSaveExport(resolvedExportDir, 'actionsdiet-patches.patch', patchBundle, saveFlag);
          const headers = {
            'Content-Type': 'text/x-diff; charset=utf-8',
            'Content-Disposition': 'attachment; filename="actionsdiet-patches.patch"',
            'Cache-Control': 'no-store',
          };
          if (savedPath) {
            headers['X-Saved-Path'] = encodeURIComponent(savedPath);
            headers['Access-Control-Expose-Headers'] = 'X-Saved-Path, Content-Disposition';
          }
          sendBuffer(req, res, 200, patchBundle, headers);
          return;
        }

        if (isRead && pathname === '/api/export/backup.json') {
          const backup = db.exportFullBackup();
          const text = JSON.stringify(backup, null, 2);
          const savedPath = maybeSaveExport(resolvedExportDir, 'actionsdiet-backup.json', text, saveFlag);
          const headers = {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Disposition': 'attachment; filename="actionsdiet-backup.json"',
            'Cache-Control': 'no-store',
          };
          if (savedPath) {
            headers['X-Saved-Path'] = encodeURIComponent(savedPath);
            headers['Access-Control-Expose-Headers'] = 'X-Saved-Path, Content-Disposition';
          }
          sendBuffer(req, res, 200, text, headers);
          return;
        }

        if (isRead && pathname === '/api/export/ci-gate.yml') {
          const yaml = String(generateCiGateYaml() || '');
          const savedPath = maybeSaveExport(resolvedExportDir, 'actionsdiet-ci-gate.yml', yaml, saveFlag);
          const headers = {
            'Content-Type': 'text/yaml; charset=utf-8',
            'Content-Disposition': 'attachment; filename="actionsdiet-ci-gate.yml"',
            'Cache-Control': 'no-store',
          };
          if (savedPath) {
            headers['X-Saved-Path'] = encodeURIComponent(savedPath);
            headers['Access-Control-Expose-Headers'] = 'X-Saved-Path, Content-Disposition';
          }
          sendBuffer(req, res, 200, yaml, headers);
          return;
        }

        if (isRead && pathname === '/api/export/results.sarif') {
          const workflows = enrichWorkflowsForExport(db.listWorkflows());
          const sarif = String(generateSarifReport(workflows) || '');
          const savedPath = maybeSaveExport(resolvedExportDir, 'actionsdiet-results.sarif', sarif, saveFlag);
          const headers = {
            'Content-Type': 'application/sarif+json; charset=utf-8',
            'Content-Disposition': 'attachment; filename="actionsdiet-results.sarif"',
            'Cache-Control': 'no-store',
          };
          if (savedPath) {
            headers['X-Saved-Path'] = encodeURIComponent(savedPath);
            headers['Access-Control-Expose-Headers'] = 'X-Saved-Path, Content-Disposition';
          }
          sendBuffer(req, res, 200, sarif, headers);
          return;
        }

        sendJson(req, res, 404, { ok: false, error: `Unknown API route: ${method} ${pathname}` });
        return;
      }

      // Static web frontend
      if (isRead) {
        serveStaticAsset(req, res, rawPathOnly);
        return;
      }

      sendJson(req, res, 405, { ok: false, error: `Method ${method} Not Allowed` });
    } catch (err) {
      const status = Number.isInteger(err?.statusCode) ? err.statusCode : 500;
      sendJson(req, res, status, {
        ok: false,
        error: sanitizeErrorMessage(err?.message || 'Internal Server Error'),
      });
    }
  };
}

export default createRouter;
