import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { createAppServer } from '../src/server/index.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const SAMPLES_DIR = path.join(ROOT_DIR, 'samples');
const CLI_PATH = path.join(ROOT_DIR, 'src/cli/actionsdiet-cli.mjs');
const ACTION_YML_PATH = path.join(ROOT_DIR, 'action.yml');
const BUILD_PAGES_SCRIPT = path.join(ROOT_DIR, 'scripts/build-pages.mjs');
const DIST_PAGES_DIR = path.join(ROOT_DIR, 'dist-pages');
const TMP_DIR = path.join(__dirname, '_tmp_e2e');
const TMP_DB_PATH = path.join(TMP_DIR, 'actionsdiet-e2e.sqlite');
const TMP_EXPORT_DIR = path.join(TMP_DIR, 'exports');
const TMP_CLI_OUT_DIR = path.join(TMP_DIR, 'cli-out');

function assertNoNaN(value, trail = 'root') {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `Expected finite number at ${trail}, got ${value}`);
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      assertNoNaN(value[i], `${trail}[${i}]`);
    }
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      assertNoNaN(v, `${trail}.${k}`);
    }
  }
}

function rawHttpRequest({ host, port, method = 'GET', rawPath = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: host,
        port,
        method,
        path: rawPath,
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          resolve({
            status: res.statusCode,
            headers: res.headers,
            buffer: buf,
            text: buf.toString('utf8'),
          });
        });
      }
    );
    req.on('error', reject);
    if (body !== null) {
      req.write(body);
    }
    req.end();
  });
}

function runCliSubprocess(args, { cwd = ROOT_DIR, env = {} } = {}) {
  try {
    const stdout = execFileSync(process.execPath, [CLI_PATH, ...args], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NO_COLOR: '1', ...env },
    });
    return { status: 0, stdout, stderr: '' };
  } catch (err) {
    return {
      status: typeof err.status === 'number' ? err.status : 1,
      stdout: String(err.stdout || ''),
      stderr: String(err.stderr || ''),
    };
  }
}

function makeMockResponse(status, body, headers = {}) {
  const headerMap = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
  const jsonText = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name) => headerMap.get(String(name).toLowerCase()) ?? null,
    },
    async json() {
      return typeof body === 'string' ? JSON.parse(body) : body;
    },
    async text() {
      return jsonText;
    },
  };
}

describe('ActionsDiet v1.1.0 Full-Stack API & CLI E2E Suite', () => {
  let app;
  let baseUrl;
  let serverHost;
  let serverPort;
  let mockFetchMode = 'ok';
  const mockFetchCalls = [];

  const MOCK_SECRET_TOKEN = 'ghp_E2eSecretTokenNeverLeak9988776655';

  const mockWorkflowYaml = `name: Mock Remote CI
on: [push, pull_request]
jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - run: npm install
      - run: npm run lint
`;

  async function mockFetchImpl(url, options = {}) {
    mockFetchCalls.push({ url: String(url), headers: options.headers || {} });
    assert.ok(
      String(url).startsWith('https://api.github.com/'),
      `fetchImpl must ONLY target https://api.github.com/, got ${url}`
    );

    if (mockFetchMode === 'rate-limit') {
      return makeMockResponse(
        403,
        { message: `API rate limit exceeded for token ${MOCK_SECRET_TOKEN}` },
        { 'x-ratelimit-limit': '60', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1893456000' }
      );
    }

    const u = new URL(String(url));
    if (u.pathname === '/repos/mock-org/demo-repo') {
      return makeMockResponse(200, {
        full_name: 'mock-org/demo-repo',
        default_branch: 'main',
      });
    }
    if (u.pathname === '/repos/mock-org/demo-repo/contents/.github/workflows') {
      return makeMockResponse(200, [
        {
          type: 'file',
          name: 'remote-ci.yml',
          sha: 'abc111',
          encoding: 'base64',
          content: Buffer.from(mockWorkflowYaml, 'utf8').toString('base64'),
        },
        {
          type: 'file',
          name: 'README.txt',
          sha: 'ignore1',
        },
      ]);
    }
    if (u.pathname === '/repos/mock-org/demo-repo/actions/runs') {
      return makeMockResponse(200, {
        workflow_runs: [
          {
            id: 5001,
            name: 'Mock Remote CI',
            head_sha: 'deadbeef001',
            run_attempt: 1,
          },
          {
            id: 5002,
            name: 'Mock Remote CI',
            head_sha: 'deadbeef001',
            run_attempt: 2,
          },
        ],
      });
    }
    if (u.pathname === '/repos/mock-org/demo-repo/actions/runs/5001/jobs') {
      return makeMockResponse(200, {
        jobs: [
          {
            id: 7001,
            run_id: 5001,
            name: 'lint',
            status: 'completed',
            conclusion: 'failure',
            run_attempt: 1,
            head_sha: 'deadbeef001',
            labels: ['ubuntu-latest'],
            started_at: '2026-12-20T10:00:00.000Z',
            completed_at: '2026-12-20T10:00:18.000Z',
          },
        ],
      });
    }
    if (u.pathname === '/repos/mock-org/demo-repo/actions/runs/5002/jobs') {
      return makeMockResponse(200, {
        jobs: [
          {
            id: 7002,
            run_id: 5002,
            name: 'lint',
            status: 'completed',
            conclusion: 'success',
            run_attempt: 2,
            head_sha: 'deadbeef001',
            labels: ['macos-latest'],
            started_at: '2026-12-20T10:02:00.000Z',
            completed_at: '2026-12-20T10:03:05.000Z',
          },
        ],
      });
    }

    return makeMockResponse(404, { message: 'Not Found' });
  }

  before(async () => {
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
    fs.mkdirSync(TMP_DIR, { recursive: true });

    app = createAppServer({
      dbPath: TMP_DB_PATH,
      host: '127.0.0.1',
      port: 0,
      samplesDir: SAMPLES_DIR,
      exportDir: TMP_EXPORT_DIR,
      fetchImpl: mockFetchImpl,
    });
    const started = await app.start();
    baseUrl = started.url;
    serverHost = started.host;
    serverPort = started.port;
  });

  after(async () => {
    if (app) {
      await app.stop();
    }
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  });

  it('1. GET /api/health, static assets (/, /styles.css, /app.mjs, /favicon.svg, /favicon.ico), and HEAD /', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.name, 'ActionsDiet');
    assert.equal(health.version, '1.1.0');
    assert.equal(health.counts.workflows, 0);
    assert.equal(health.counts.jobRuns, 0);
    assertNoNaN(health);

    const staticChecks = [
      ['/', 'text/html', 'ActionsDiet'],
      ['/styles.css', 'text/css', '--sidebar-width'],
      ['/app.mjs', 'text/javascript', 'I18N'],
      ['/favicon.svg', 'image/svg+xml', '<svg'],
      ['/favicon.ico', 'image/svg+xml', '<svg'],
    ];

    for (const [assetPath, expectedMime, expectedSnippet] of staticChecks) {
      const res = await fetch(`${baseUrl}${assetPath}`);
      assert.equal(res.status, 200, `Expected 200 for ${assetPath}`);
      assert.ok(
        (res.headers.get('content-type') || '').includes(expectedMime),
        `Expected ${expectedMime} for ${assetPath}, got ${res.headers.get('content-type')}`
      );
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      const body = await res.text();
      assert.ok(body.includes(expectedSnippet), `Expected ${assetPath} to include ${expectedSnippet}`);
    }

    const headRes = await rawHttpRequest({ host: serverHost, port: serverPort, method: 'HEAD', rawPath: '/' });
    assert.equal(headRes.status, 200);
    assert.equal(headRes.buffer.length, 0);
    assert.ok(Number(headRes.headers['content-length']) > 100);
  });

  it('2. Blocks 5 path-traversal attack vectors (403/404) and rejects disallowed methods on static routes (405)', async () => {
    const traversalVectors = [
      '/../package.json',
      '/%2e%2e/server/db.mjs',
      '/%252e%252e/package.json',
      '/..\\server\\db.mjs',
      '/..%2f..%2fpackage.json',
      '/index.html%00.js',
    ];

    for (const rawPath of traversalVectors) {
      const res = await rawHttpRequest({
        host: serverHost,
        port: serverPort,
        method: 'GET',
        rawPath,
      });
      assert.ok(
        res.status === 403 || res.status === 404,
        `Traversal vector ${rawPath} must return 403 or 404, got ${res.status}`
      );
      assert.ok(!res.text.includes('"actionsdiet"'), `Traversal vector ${rawPath} leaked package.json`);
      assert.ok(!res.text.includes('DatabaseSync'), `Traversal vector ${rawPath} leaked db.mjs`);
    }

    const methodRes = await rawHttpRequest({
      host: serverHost,
      port: serverPort,
      method: 'PUT',
      rawPath: '/index.html',
    });
    assert.equal(methodRes.status, 405);
  });

  it('3. Empty DB GET /api/dashboard returns 200 with zero NaN and valid empty contract', async () => {
    const res = await fetch(`${baseUrl}/api/dashboard`);
    assert.equal(res.status, 200);
    const dash = await res.json();
    assertNoNaN(dash);

    assert.equal(dash.summary.totalJobs, 0);
    assert.equal(dash.summary.totalMonthlyCostUsd, 0);
    assert.equal(dash.summary.roundingTaxUsd, 0);
    assert.equal(dash.summary.roundingTaxPct, 0);
    assert.equal(dash.summary.flakyWasteUsd, 0);
    assert.equal(dash.summary.workflowCount, 0);
    assert.deepEqual(dash.dailyTrend, []);
    assert.deepEqual(dash.runnerBreakdown, []);
    assert.deepEqual(dash.topRoundingOffenders, []);
    assert.deepEqual(dash.topFlakyJobs, []);
    assert.deepEqual(dash.topFindings, []);
    assert.ok(typeof dash.ciGateYaml === 'string' && dash.ciGateYaml.includes('actionsdiet'));
  });

  it('4. POST /api/demo/load (saas-team) populates dashboard, workflows, rounding tax, flaky radar, and jobs', async () => {
    const loadRes = await fetch(`${baseUrl}/api/demo/load`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preset: 'saas-team' }),
    });
    assert.equal(loadRes.status, 200);
    const loaded = await loadRes.json();
    assert.equal(loaded.ok, true);
    assert.equal(loaded.preset, 'saas-team');
    assert.equal(loaded.workflowsLoaded, 4);
    assert.equal(loaded.jobsInserted, 2588);

    const [dashRes, wfRes, jobsRes] = await Promise.all([
      fetch(`${baseUrl}/api/dashboard`),
      fetch(`${baseUrl}/api/workflows`),
      fetch(`${baseUrl}/api/jobs?limit=3000`),
    ]);
    assert.equal(dashRes.status, 200);
    assert.equal(wfRes.status, 200);
    assert.equal(jobsRes.status, 200);

    const dash = await dashRes.json();
    const wfs = await wfRes.json();
    const jobs = await jobsRes.json();
    assertNoNaN(dash);

    assert.equal(dash.summary.totalJobs, 2588);
    assert.equal(dash.summary.workflowCount, 4);
    assert.ok(dash.summary.totalMonthlyCostUsd > 300);
    assert.ok(dash.summary.roundingTaxUsd > 100);
    assert.ok(dash.summary.roundingTaxPct > 0);
    assert.ok(dash.summary.flakyRetryCount > 0);
    assert.ok(dash.summary.flakyWasteUsd > 0);
    assert.ok(dash.summary.staticYamlProjectionUsd > 0);
    assert.ok(
      dash.summary.totalRecoverableMonthlyUsd <= dash.summary.totalMonthlyCostUsd,
      'Recoverable savings must never exceed observed monthly CI spend'
    );
    assert.ok(
      dash.summary.totalRecoverableMonthlyUsd <= Math.round(dash.summary.totalMonthlyCostUsd * 0.85 * 100) / 100,
      'Recoverable savings must respect 85% observed-spend coherence ceiling'
    );
    assert.ok(dash.summary.totalFindings >= 30);
    assert.ok(dash.dailyTrend.length >= 25);
    assert.ok(dash.runnerBreakdown.length >= 3);
    assert.ok(dash.topRoundingOffenders.length > 0);
    assert.ok(dash.topFlakyJobs.length > 0);
    assert.ok(dash.topFindings.length > 0);

    assert.equal(wfs.items.length, 4);
    const cleanWf = wfs.items.find((w) => w.filename === 'clean-reference.yml');
    const bloatedWf = wfs.items.find((w) => w.filename === 'ci-bloated.yml');
    assert.ok(cleanWf && cleanWf.score === 100 && cleanWf.findings.length === 0);
    assert.ok(bloatedWf && bloatedWf.score < 50 && bloatedWf.findings.length > 10);
    assert.ok(bloatedWf.unified_diff.includes('--- ') && bloatedWf.unified_diff.includes('+++ '));

    assert.equal(jobs.total, 2588);
    assert.equal(jobs.items.length, 2588);
    assert.ok(
      jobs.items.every((j) => typeof j.estimated_cost_usd === 'number' && j.estimated_cost_usd > 0),
      'Every hosted saas-team job must have positive estimated_cost_usd in SQLite'
    );
  });

  it('5. POST /api/demo/load (monorepo) loads billing CSV + workflows and rejects invalid preset with 400', async () => {
    const badRes = await fetch(`${baseUrl}/api/demo/load`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preset: 'unknown-preset' }),
    });
    assert.equal(badRes.status, 400);

    const loadRes = await fetch(`${baseUrl}/api/demo/load`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preset: 'monorepo' }),
    });
    assert.equal(loadRes.status, 200);
    const loaded = await loadRes.json();
    assert.equal(loaded.ok, true);
    assert.equal(loaded.preset, 'monorepo');
    assert.equal(loaded.workflowsLoaded, 4);
    assert.equal(loaded.jobsInserted, 100);

    const dash = await (await fetch(`${baseUrl}/api/dashboard`)).json();
    assertNoNaN(dash);
    assert.equal(dash.summary.totalJobs, 100);
    assert.ok(dash.summary.totalMonthlyCostUsd > 50);
    assert.ok(dash.runnerBreakdown.length >= 5);
  });

  it('6. POST /api/workflows/audit + DELETE /api/workflows/:id verifies patched_yaml and unified_diff', async () => {
    const sampleYaml = `name: Custom Audit Test
on: [push, pull_request]
jobs:
  build:
    runs-on: macos-latest
    steps:
      - uses: actions/checkout@v3
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v3
        with:
          node-version: 20
      - run: npm install
      - run: npm test
`;
    const auditRes = await fetch(`${baseUrl}/api/workflows/audit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoName: 'qa-org/custom-app',
        files: [{ path: '.github/workflows/custom-test.yml', content: sampleYaml }],
      }),
    });
    assert.equal(auditRes.status, 200);
    const audited = await auditRes.json();
    assert.equal(audited.ok, true);
    assert.equal(audited.items.length, 1);
    assert.ok(audited.totalFindings >= 5);
    assert.ok(audited.estimatedMonthlySavingsUsd > 0);

    const wf = audited.items[0];
    assert.equal(wf.repo_name, 'qa-org/custom-app');
    assert.equal(wf.path, '.github/workflows/custom-test.yml');
    assert.ok(wf.patched_yaml.includes('timeout-minutes:'));
    assert.ok(wf.patched_yaml.includes('concurrency:'));
    assert.ok(wf.patched_yaml.includes('npm ci'));
    assert.ok(wf.unified_diff.includes('@@ '));
    assert.ok(wf.unified_diff.includes('+'));
    assert.ok(wf.unified_diff.includes('-'));

    const delRes = await fetch(`${baseUrl}/api/workflows/${wf.id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    assert.deepEqual(await delRes.json(), { ok: true });

    const delAgain = await fetch(`${baseUrl}/api/workflows/${wf.id}`, { method: 'DELETE' });
    assert.equal(delAgain.status, 404);
  });

  it('7. POST /api/import/billing-csv imports rows and achieves 100% idempotent deduplication on re-import', async () => {
    await fetch(`${baseUrl}/api/demo/reset`, { method: 'POST', body: '{}' });

    const csvText = fs.readFileSync(path.join(SAMPLES_DIR, 'monorepo-billing.csv'), 'utf8');
    const firstRes = await fetch(`${baseUrl}/api/import/billing-csv`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csvText, filename: 'monorepo-billing.csv' }),
    });
    assert.equal(firstRes.status, 200);
    const first = await firstRes.json();
    assert.equal(first.ok, true);
    assert.equal(first.rowCount, 100);
    assert.equal(first.insertedCount, 100);
    assert.equal(first.skippedDuplicates, 0);

    const secondRes = await fetch(`${baseUrl}/api/import/billing-csv`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csvText, filename: 'monorepo-billing.csv' }),
    });
    assert.equal(secondRes.status, 200);
    const second = await secondRes.json();
    assert.equal(second.ok, true);
    assert.equal(second.insertedCount, 0);
    assert.equal(second.skippedDuplicates, 100);
  });

  it('8. POST /api/import/runs-json imports jobs, detects flaky retries, and deduplicates 100% idempotently', async () => {
    await fetch(`${baseUrl}/api/demo/reset`, { method: 'POST', body: '{}' });

    const runsText = fs.readFileSync(path.join(SAMPLES_DIR, 'saas-team-runs.json'), 'utf8');
    const runsJson = JSON.parse(runsText);

    const firstRes = await fetch(`${baseUrl}/api/import/runs-json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ runsJson, filename: 'saas-team-runs.json' }),
    });
    assert.equal(firstRes.status, 200);
    const first = await firstRes.json();
    assert.equal(first.ok, true);
    assert.equal(first.insertedCount, 2588);
    assert.equal(first.skippedDuplicates, 0);

    const secondRes = await fetch(`${baseUrl}/api/import/runs-json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ runsJson, filename: 'saas-team-runs.json' }),
    });
    assert.equal(secondRes.status, 200);
    const second = await secondRes.json();
    assert.equal(second.ok, true);
    assert.equal(second.insertedCount, 0);
    assert.equal(second.skippedDuplicates, 2588);
  });

  it('9. GET /api/jobs filters cleanly by q, repo, runner, flakyOnly, and limit', async () => {
    const flakyRes = await fetch(`${baseUrl}/api/jobs?flakyOnly=1&limit=50`);
    assert.equal(flakyRes.status, 200);
    const flakyData = await flakyRes.json();
    assert.ok(flakyData.total > 0);
    assert.ok(flakyData.items.every((j) => j.is_flaky_retry === 1));

    const macRes = await fetch(`${baseUrl}/api/jobs?runner=macos_3c&limit=50`);
    assert.equal(macRes.status, 200);
    const macData = await macRes.json();
    assert.ok(macData.total > 0);
    assert.ok(macData.items.every((j) => j.runner_tier === 'macos_3c'));

    const searchRes = await fetch(`${baseUrl}/api/jobs?q=smoke-ping&repo=acme-cloud/saas-platform&limit=5`);
    assert.equal(searchRes.status, 200);
    const searchData = await searchRes.json();
    assert.ok(searchData.total > 0);
    assert.ok(searchData.items.length <= 5);
    assert.ok(searchData.items.every((j) => j.job_name.includes('smoke-ping')));
  });

  it('10. POST /api/github/fetch ingests mocked repo workflows + jobs, rejects invalid slugs (400), and never leaks token', async () => {
    mockFetchMode = 'ok';
    mockFetchCalls.length = 0;

    // Invalid slugs rejected with 400 before hitting fetchImpl
    const badSlugs = ['../etc/passwd', 'https://evil.example/a/b', 'onlyowner', 'a/b/c', 'bad slug/repo'];
    for (const badRepo of badSlugs) {
      const res = await fetch(`${baseUrl}/api/github/fetch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repo: badRepo, token: MOCK_SECRET_TOKEN }),
      });
      assert.equal(res.status, 400, `Expected 400 for invalid slug "${badRepo}", got ${res.status}`);
      const text = await res.text();
      assert.ok(!text.includes(MOCK_SECRET_TOKEN), 'Token must never appear in 400 error responses');
    }
    assert.equal(mockFetchCalls.length, 0, 'Invalid slugs must never trigger outbound fetch');

    // Valid mocked fetch
    const okRes = await fetch(`${baseUrl}/api/github/fetch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repo: 'mock-org/demo-repo', token: MOCK_SECRET_TOKEN, maxRuns: 10 }),
    });
    assert.equal(okRes.status, 200);
    const okText = await okRes.text();
    assert.ok(!okText.includes(MOCK_SECRET_TOKEN), 'Token must never appear in success response');
    const fetched = JSON.parse(okText);
    assert.equal(fetched.ok, true);
    assert.equal(fetched.repo, 'mock-org/demo-repo');
    assert.equal(fetched.workflowsImported, 1);
    assert.equal(fetched.jobsInserted, 2);
    assert.equal(fetched.rateLimited, false);
    assert.ok(mockFetchCalls.length >= 4);
    assert.ok(
      mockFetchCalls.every((c) => c.headers.Authorization === `Bearer ${MOCK_SECRET_TOKEN}`),
      'Authorization header should be passed in-memory to api.github.com'
    );

    // Ensure token was NEVER persisted in SQLite DB or backup JSON
    const backupText = await (await fetch(`${baseUrl}/api/export/backup.json`)).text();
    assert.ok(!backupText.includes(MOCK_SECRET_TOKEN), 'Token must NEVER be stored in SQLite/backup');
    const rawDbBytes = fs.readFileSync(TMP_DB_PATH).toString('latin1');
    assert.ok(!rawDbBytes.includes(MOCK_SECRET_TOKEN), 'Token must NEVER appear in raw SQLite file bytes');
  });

  it('11. POST /api/github/fetch degrades gracefully on HTTP 403 rate limit without leaking token', async () => {
    mockFetchMode = 'rate-limit';
    const res = await fetch(`${baseUrl}/api/github/fetch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repo: 'mock-org/demo-repo', token: MOCK_SECRET_TOKEN }),
    });
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.ok(!text.includes(MOCK_SECRET_TOKEN), 'Token must be redacted on rate-limit warnings');
    const data = JSON.parse(text);
    assert.equal(data.ok, true);
    assert.equal(data.rateLimited, true);
    assert.ok(Array.isArray(data.warnings) && data.warnings.length > 0);
    mockFetchMode = 'ok';
  });

  it('12. GET & POST /api/simulator compares 5 runner options and toggles $0.002/min self-hosted fee accurately', async () => {
    // Load monorepo demo (2,933 billed min -> $0.002/min fee adds +$5.87/mo)
    await fetch(`${baseUrl}/api/demo/load`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preset: 'monorepo' }),
    });

    const getRes = await fetch(`${baseUrl}/api/simulator`);
    assert.equal(getRes.status, 200);
    const simOff = await getRes.json();
    assertNoNaN(simOff);
    assert.equal(simOff.options.length, 5);
    assert.equal(simOff.options.filter((o) => o.recommended).length, 1);

    const shOff = simOff.options.find((o) => o.id === 'self_hosted');
    assert.ok(shOff);
    assert.equal(simOff.assumptions.includeSelfHostedPlatformFee, false);
    assert.equal(shOff.monthlyUsd, 65);

    const postRes = await fetch(`${baseUrl}/api/simulator`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        selfHostedHardwareMonthly: 65,
        includeSelfHostedPlatformFee: true,
        selfHostedPlatformFeePerMin: 0.002,
      }),
    });
    assert.equal(postRes.status, 200);
    const simOn = await postRes.json();
    assertNoNaN(simOn);
    assert.equal(simOn.assumptions.includeSelfHostedPlatformFee, true);

    const shOn = simOn.options.find((o) => o.id === 'self_hosted');
    const expectedFee = Math.round(simOn.assumptions.totalBilledMinutes * 0.002 * 100) / 100;
    assert.ok(expectedFee > 0);
    assert.equal(shOn.monthlyUsd, Math.round((65 + expectedFee) * 100) / 100);
    assert.ok(shOn.monthlyUsd > shOff.monthlyUsd, 'Self-hosted cost must increase when $0.002/min fee is toggled ON');
  });

  it('13. GET & PATCH /api/settings persists custom rates & simulator defaults and recalculates job costs', async () => {
    const beforeSettings = await (await fetch(`${baseUrl}/api/settings`)).json();
    assert.equal(beforeSettings.rates.linux_2c, 0.006);
    assert.equal(beforeSettings.defaults.rates.macos_3c, 0.062);

    const beforeDash = await (await fetch(`${baseUrl}/api/dashboard`)).json();

    const patchRes = await fetch(`${baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rates: { linux_2c: 0.012, macos_3c: 0.08 },
        simulator: { selfHostedHardwareMonthly: 95, includeSelfHostedPlatformFee: true },
      }),
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.ok, true);
    assert.equal(patched.rates.linux_2c, 0.012);
    assert.equal(patched.rates.macos_3c, 0.08);
    assert.equal(patched.simulator.selfHostedHardwareMonthly, 95);
    assert.equal(patched.simulator.includeSelfHostedPlatformFee, true);

    const afterSettings = await (await fetch(`${baseUrl}/api/settings`)).json();
    assert.equal(afterSettings.rates.linux_2c, 0.012);
    assert.equal(afterSettings.simulator.selfHostedHardwareMonthly, 95);

    const afterDash = await (await fetch(`${baseUrl}/api/dashboard`)).json();
    assert.ok(
      afterDash.summary.totalMonthlyCostUsd > beforeDash.summary.totalMonthlyCostUsd,
      'Increasing runner rates must immediately increase dashboard totalMonthlyCostUsd'
    );

    // Restore default rates for subsequent tests
    await fetch(`${baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rates: beforeSettings.defaults.rates,
        simulator: { selfHostedHardwareMonthly: 65, includeSelfHostedPlatformFee: false },
      }),
    });
  });

  it('14. All 6 export endpoints (including results.sarif) succeed and persist files with ?save=1 and X-Saved-Path header', async () => {
    await fetch(`${baseUrl}/api/demo/load`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preset: 'saas-team' }),
    });

    const exportsToCheck = [
      {
        url: '/api/export/report.md?save=1',
        mime: 'text/markdown',
        verify: (text) => {
          assert.ok(text.includes('# ActionsDiet'));
          assert.ok(text.includes('Whole-Minute Rounding Tax'));
          assert.ok(text.includes('5-Option Runner Cost Comparison'));
        },
      },
      {
        url: '/api/export/jobs.csv?save=1',
        mime: 'text/csv',
        verify: (text, buf) => {
          assert.equal(buf[0], 0xef, 'jobs.csv must start with UTF-8 BOM byte 0xEF');
          assert.equal(buf[1], 0xbb, 'jobs.csv must start with UTF-8 BOM byte 0xBB');
          assert.equal(buf[2], 0xbf, 'jobs.csv must start with UTF-8 BOM byte 0xBF');
          assert.ok(text.includes('repo_name,workflow_name,job_name'));
          assert.ok(text.includes('\r\n'));
        },
      },
      {
        url: '/api/export/patches.patch?save=1',
        mime: 'text/x-diff',
        verify: (text) => {
          assert.ok(text.includes('--- '));
          assert.ok(text.includes('+++ '));
          assert.ok(text.includes('@@ '));
        },
      },
      {
        url: '/api/export/backup.json?save=1',
        mime: 'application/json',
        verify: (text) => {
          const parsed = JSON.parse(text);
          assert.equal(parsed.format, 'actionsdiet-backup');
          assert.equal(parsed.workflow_files.length, 4);
          assert.equal(parsed.job_runs.length, 2588);
        },
      },
      {
        url: '/api/export/ci-gate.yml?save=1',
        mime: 'text/yaml',
        verify: (text) => {
          assert.ok(text.includes('name: ActionsDiet CI Budget Gate'));
          assert.ok(text.includes('timeout-minutes:'));
          assert.ok(text.includes('gitdawnlab/actionsdiet'));
        },
      },
      {
        url: '/api/export/results.sarif?save=1',
        mime: 'application/sarif+json',
        verify: (text) => {
          const sarif = JSON.parse(text);
          assert.equal(sarif.version, '2.1.0');
          assert.equal(sarif.runs[0].tool.driver.rules.length, 18);
          assert.ok(sarif.runs[0].results.length >= 30);
        },
      },
    ];

    for (const exp of exportsToCheck) {
      const res = await fetch(`${baseUrl}${exp.url}`);
      assert.equal(res.status, 200, `Expected 200 for ${exp.url}`);
      assert.ok((res.headers.get('content-type') || '').includes(exp.mime));
      const savedHeader = res.headers.get('x-saved-path');
      assert.ok(savedHeader, `Expected X-Saved-Path header on ${exp.url}`);
      const savedPath = decodeURIComponent(savedHeader);
      assert.ok(savedPath.startsWith(TMP_EXPORT_DIR), `Saved file must be inside temp exportDir: ${savedPath}`);
      assert.ok(fs.existsSync(savedPath), `Saved export file must exist on disk: ${savedPath}`);

      const buf = Buffer.from(await res.arrayBuffer());
      const text = buf.toString('utf8');
      exp.verify(text, buf);
    }
  });

  it('15. POST /api/demo/reset clears workspace and POST /api/import/backup performs full atomic round-trip restore', async () => {
    const beforeHealth = await (await fetch(`${baseUrl}/api/health`)).json();
    assert.equal(beforeHealth.counts.workflows, 4);
    assert.equal(beforeHealth.counts.jobRuns, 2588);

    const backupObj = await (await fetch(`${baseUrl}/api/export/backup.json`)).json();
    assert.equal(backupObj.format, 'actionsdiet-backup');

    const resetRes = await fetch(`${baseUrl}/api/demo/reset`, { method: 'POST', body: '{}' });
    assert.equal(resetRes.status, 200);
    const emptyHealth = await (await fetch(`${baseUrl}/api/health`)).json();
    assert.equal(emptyHealth.counts.workflows, 0);
    assert.equal(emptyHealth.counts.jobRuns, 0);

    // Invalid backup rejected with 400
    const badRestore = await fetch(`${baseUrl}/api/import/backup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bogus: true }),
    });
    assert.equal(badRestore.status, 400);

    // Valid full round-trip restore
    const restoreRes = await fetch(`${baseUrl}/api/import/backup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ backup: backupObj }),
    });
    assert.equal(restoreRes.status, 200);
    const restored = await restoreRes.json();
    assert.equal(restored.ok, true);
    assert.equal(restored.restored.workflows, 4);
    assert.equal(restored.restored.jobRuns, 2588);

    const afterHealth = await (await fetch(`${baseUrl}/api/health`)).json();
    assert.equal(afterHealth.counts.workflows, 4);
    assert.equal(afterHealth.counts.jobRuns, 2588);
  });

  it('16. CLI end-to-end: lint samples, --fail-on critical (exit 2), analyze, simulate, and dogfood .github/workflows/ci.yml (score 100)', () => {
    // 16a. lint samples/workflows + --patch-out
    const patchOutDir = path.join(TMP_CLI_OUT_DIR, 'patches');
    const lintRes = runCliSubprocess([
      'lint',
      path.join(SAMPLES_DIR, 'workflows'),
      '--patch-out',
      patchOutDir,
      '--json',
    ]);
    assert.equal(lintRes.status, 0, `lint failed: ${lintRes.stderr}`);
    const lintJson = JSON.parse(lintRes.stdout);
    assert.equal(lintJson.ok, true);
    assert.equal(lintJson.summary.filesScanned, 4);
    assert.ok(lintJson.summary.bySeverity.critical > 0);
    assert.ok(fs.existsSync(path.join(patchOutDir, 'actionsdiet-all.patch')));

    // 16b. lint --fail-on critical exits with code 2
    const gateFailRes = runCliSubprocess([
      'lint',
      path.join(SAMPLES_DIR, 'workflows'),
      '--fail-on',
      'critical',
    ]);
    assert.equal(gateFailRes.status, 2, `Expected exit code 2 on critical findings, got ${gateFailRes.status}`);

    // 16c. analyze samples/saas-team-runs.json + --export-md
    const mdOutPath = path.join(TMP_CLI_OUT_DIR, 'cli-report.md');
    const analyzeRes = runCliSubprocess([
      'analyze',
      path.join(SAMPLES_DIR, 'saas-team-runs.json'),
      '--export-md',
      mdOutPath,
      '--json',
    ]);
    assert.equal(analyzeRes.status, 0, `analyze failed: ${analyzeRes.stderr}`);
    const analyzeJson = JSON.parse(analyzeRes.stdout);
    assert.equal(analyzeJson.ok, true);
    assert.equal(analyzeJson.summary.totalJobs, 2588);
    assert.ok(analyzeJson.summary.roundingTaxUsd > 0);
    assert.ok(analyzeJson.summary.totalRecoverableMonthlyUsd <= analyzeJson.summary.totalMonthlyCostUsd);
    assertNoNaN(analyzeJson);
    assert.ok(fs.existsSync(mdOutPath));
    assert.ok(fs.readFileSync(mdOutPath, 'utf8').includes('# ActionsDiet'));

    // 16d. simulate samples/monorepo-billing.csv with --self-hosted-fee
    const simOffRes = runCliSubprocess([
      'simulate',
      path.join(SAMPLES_DIR, 'monorepo-billing.csv'),
      '--json',
    ]);
    const simOnRes = runCliSubprocess([
      'simulate',
      path.join(SAMPLES_DIR, 'monorepo-billing.csv'),
      '--self-hosted-fee',
      '--json',
    ]);
    assert.equal(simOffRes.status, 0, `simulate OFF failed: ${simOffRes.stderr}`);
    assert.equal(simOnRes.status, 0, `simulate ON failed: ${simOnRes.stderr}`);
    const simOff = JSON.parse(simOffRes.stdout);
    const simOn = JSON.parse(simOnRes.stdout);
    assertNoNaN(simOff);
    assertNoNaN(simOn);
    const shOff = simOff.options.find((o) => o.id === 'self_hosted');
    const shOn = simOn.options.find((o) => o.id === 'self_hosted');
    assert.ok(shOn.monthlyUsd > shOff.monthlyUsd, 'CLI --self-hosted-fee must raise self-hosted monthly cost');

    // 16e. Dogfood own .github/workflows/ci.yml (or clean-reference.yml in NAS source mirror) -> must score 100/100!
    const ciYmlPath = path.join(ROOT_DIR, '.github/workflows/ci.yml');
    const dogfoodTarget = fs.existsSync(ciYmlPath)
      ? ciYmlPath
      : path.join(SAMPLES_DIR, 'workflows/clean-reference.yml');
    const dogfoodRes = runCliSubprocess(['lint', dogfoodTarget, '--fail-on', 'low', '--json']);
    assert.equal(dogfoodRes.status, 0, `Dogfood lint must exit 0, got ${dogfoodRes.status}: ${dogfoodRes.stdout}`);
    const dogfoodJson = JSON.parse(dogfoodRes.stdout);
    assert.equal(dogfoodJson.ok, true);
    assert.equal(dogfoodJson.summary.avgScore, 100);
    assert.equal(dogfoodJson.summary.totalFindings, 0);
  });

  it('17. GET /api/export/results.sarif returns valid SARIF 2.1.0 with populated and empty workspaces', async () => {
    const res = await fetch(`${baseUrl}/api/export/results.sarif`);
    assert.equal(res.status, 200);
    assert.ok((res.headers.get('content-type') || '').includes('application/sarif+json'));
    const sarif = await res.json();
    assert.equal(sarif.version, '2.1.0');
    assert.ok(sarif.$schema.includes('sarif-2.1.0'));
    assert.equal(sarif.runs[0].tool.driver.name, 'ActionsDiet');
    assert.equal(sarif.runs[0].tool.driver.rules.length, 18);
    assert.ok(sarif.runs[0].results.length >= 30);
    for (const r of sarif.runs[0].results) {
      assert.ok(['error', 'warning', 'note'].includes(r.level));
      assert.ok(r.locations[0].physicalLocation.artifactLocation.uri.endsWith('.yml'));
      assert.ok(r.locations[0].physicalLocation.region.startLine >= 1);
    }

    // Empty workspace returns 0 results with intact SARIF envelope
    await fetch(`${baseUrl}/api/demo/reset`, { method: 'POST', body: '{}' });
    const emptyRes = await fetch(`${baseUrl}/api/export/results.sarif`);
    assert.equal(emptyRes.status, 200);
    const emptySarif = await emptyRes.json();
    assert.equal(emptySarif.version, '2.1.0');
    assert.equal(emptySarif.runs[0].tool.driver.rules.length, 18);
    assert.deepEqual(emptySarif.runs[0].results, []);
  });

  it('18. CLI supports .actionsdiet.json (--config ignoreRules/ignorePaths), --sarif, and --github-summary output', () => {
    const cfgPath = path.join(TMP_CLI_OUT_DIR, '.actionsdiet.json');
    const sarifOutPath = path.join(TMP_CLI_OUT_DIR, 'actionsdiet-cli.sarif');
    const stepSummaryPath = path.join(TMP_CLI_OUT_DIR, 'github-step-summary.md');
    fs.mkdirSync(TMP_CLI_OUT_DIR, { recursive: true });
    fs.writeFileSync(
      cfgPath,
      JSON.stringify(
        {
          ignoreRules: ['AD001', 'AD003'],
          ignorePaths: ['nightly-cron.yml'],
          estimatedMonthlyRuns: 240,
        },
        null,
        2
      ),
      'utf8'
    );

    const res = runCliSubprocess(
      [
        'lint',
        path.join(SAMPLES_DIR, 'workflows'),
        '--config',
        cfgPath,
        '--sarif',
        sarifOutPath,
        '--github-summary',
        '--json',
      ],
      { env: { GITHUB_STEP_SUMMARY: stepSummaryPath } }
    );
    assert.equal(res.status, 0, `CLI lint with config/sarif/summary failed: ${res.stderr}`);
    const data = JSON.parse(res.stdout);
    assert.equal(data.ok, true);
    assert.equal(data.summary.filesScanned, 3, 'nightly-cron.yml must be excluded via ignorePaths');
    const allRuleIds = data.files.flatMap((f) => f.findings.map((item) => item.ruleId));
    assert.equal(allRuleIds.includes('AD001'), false, 'AD001 must be suppressed via ignoreRules');
    assert.equal(allRuleIds.includes('AD003'), false, 'AD003 must be suppressed via ignoreRules');
    assert.ok(allRuleIds.length > 0, 'Other rules must remain active');

    // Verify SARIF file written on disk
    assert.ok(fs.existsSync(sarifOutPath));
    const sarif = JSON.parse(fs.readFileSync(sarifOutPath, 'utf8'));
    assert.equal(sarif.version, '2.1.0');
    assert.equal(sarif.runs[0].results.some((r) => r.ruleId === 'AD001' || r.ruleId === 'AD003'), false);

    // Verify $GITHUB_STEP_SUMMARY Markdown table written cleanly
    assert.ok(fs.existsSync(stepSummaryPath));
    const md = fs.readFileSync(stepSummaryPath, 'utf8');
    assert.ok(md.includes('### ActionsDiet Workflow Audit Summary'));
    assert.ok(md.includes('| Workflow | Score | Critical | High | Medium | Low | Est. Save/mo |'));
    assert.ok(md.includes('ci-bloated.yml'));
    assert.equal(md.includes('nightly-cron.yml'), false);
    assert.ok(md.includes('SARIF 2.1.0 Report'));
  });

  it('19. action.yml manifest is valid composite YAML targeting src/cli/actionsdiet-cli.mjs with zero npm install', () => {
    assert.ok(fs.existsSync(ACTION_YML_PATH), `action.yml missing at ${ACTION_YML_PATH}`);
    const raw = fs.readFileSync(ACTION_YML_PATH, 'utf8');
    assert.ok(raw.includes("using: 'composite'") || raw.includes('using: composite'));
    assert.ok(raw.includes('--github-summary'));
    assert.ok(raw.includes('--sarif'));
    assert.ok(raw.includes('--config'));
    assert.ok(raw.includes('--fail-on'));
    assert.equal(/npm\s+install/i.test(raw), false);
  });

  it('20. scripts/build-pages.mjs builds self-contained dist-pages/ with zero broken ESM imports and cleans up', () => {
    assert.ok(fs.existsSync(BUILD_PAGES_SCRIPT), `build-pages.mjs missing at ${BUILD_PAGES_SCRIPT}`);
    try {
      const stdout = execFileSync(process.execPath, [BUILD_PAGES_SCRIPT], {
        cwd: ROOT_DIR,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      assert.ok(stdout.includes('[build-pages]'), `Unexpected build output: ${stdout}`);

      // Required top-level bundle assets
      for (const rel of [
        '.nojekyll',
        'index.html',
        'styles.css',
        'favicon.svg',
        'app.mjs',
        'browser-backend.mjs',
        'samples/manifest.json',
        'samples/saas-team-runs.json',
        'samples/monorepo-billing.csv',
        'engine/sha256.mjs',
        'engine/workflow-auditor.mjs',
        'engine/patch-generator.mjs',
        'engine/billing-analyzer.mjs',
        'engine/runner-simulator.mjs',
        'engine/report-exporter.mjs',
      ]) {
        assert.ok(fs.existsSync(path.join(DIST_PAGES_DIR, rel)), `Missing dist-pages/${rel}`);
      }

      // Verify static index.html bootstrap injection & relative paths
      const html = fs.readFileSync(path.join(DIST_PAGES_DIR, 'index.html'), 'utf8');
      assert.ok(html.includes('window.__ACTIONSDIET_STATIC__ = true;'));
      assert.ok(html.includes('src="./browser-backend.mjs"'));
      assert.ok(html.includes('src="./app.mjs"'));
      assert.ok(html.indexOf('./browser-backend.mjs') < html.indexOf('./app.mjs'));

      // Verify every built .mjs file passes node --check, has zero node:* imports, and zero broken relative imports
      const builtMjsFiles = [
        path.join(DIST_PAGES_DIR, 'app.mjs'),
        path.join(DIST_PAGES_DIR, 'browser-backend.mjs'),
        ...fs
          .readdirSync(path.join(DIST_PAGES_DIR, 'engine'))
          .filter((f) => f.endsWith('.mjs'))
          .map((f) => path.join(DIST_PAGES_DIR, 'engine', f)),
      ];
      const relImportRe = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"](\.\.?\/[^'"]+)['"]/g;
      const nodeImportRe = /(?:from\s+['"]node:|import\s*\(\s*['"]node:|require\s*\(\s*['"]node:)/;

      for (const filePath of builtMjsFiles) {
        execFileSync(process.execPath, ['--check', filePath], { stdio: 'pipe' });
        const src = fs.readFileSync(filePath, 'utf8');
        assert.equal(nodeImportRe.test(src), false, `dist-pages file contains node:* import: ${filePath}`);
        for (const match of src.matchAll(relImportRe)) {
          const target = path.resolve(path.dirname(filePath), match[1]);
          assert.ok(
            fs.existsSync(target) && target.startsWith(DIST_PAGES_DIR),
            `Broken relative import "${match[1]}" in ${path.relative(DIST_PAGES_DIR, filePath)}`
          );
        }
      }
    } finally {
      fs.rmSync(DIST_PAGES_DIR, { recursive: true, force: true });
    }
    assert.equal(fs.existsSync(DIST_PAGES_DIR), false, 'dist-pages/ must be cleaned up after build verification');
  });
});
