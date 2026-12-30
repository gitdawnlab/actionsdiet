/**
 * ActionsDiet v1.1.0 — 100% Client-Side Browser Backend (GitHub Pages Static Mode)
 * Pure ESM, zero npm dependencies, MIT open source.
 *
 * When `window.__ACTIONSDIET_STATIC__ === true`, transparently wraps `window.fetch`
 * so every `/api/*` call executes locally inside the browser using the real
 * ActionsDiet analysis engines (`./engine/*.mjs`) + `localStorage` persistence.
 * Zero backend server required; zero data ever leaves the user's browser.
 */

import { auditWorkflowYaml, RULES } from './engine/workflow-auditor.mjs';
import { generateWorkflowPatch, createUnifiedDiff } from './engine/patch-generator.mjs';
import {
  DEFAULT_RUNNER_RATES,
  sanitizeRunnerRates,
  classifyRunnerTier,
  buildJobFingerprint,
  parseBillingCsv,
  parseRunsJson,
  analyzeJobRuns,
} from './engine/billing-analyzer.mjs';
import {
  DEFAULT_SIMULATOR_PARAMS,
  sanitizeSimulatorParams,
  simulateRunnerCosts,
} from './engine/runner-simulator.mjs';
import * as reportExporter from './engine/report-exporter.mjs';

export const APP_NAME = 'ActionsDiet';
export const APP_VERSION = '1.1.0';
export const STORAGE_KEY = 'actionsdiet_static_v1';

const GITHUB_API_ORIGIN = 'https://api.github.com';
const REPO_SLUG_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SAFE_RUN_ID_RE = /^\d+$/;
const YAML_EXT_RE = /\.ya?ml$/i;
const MAX_WORKFLOW_FILES = 50;
const MAX_JOB_FETCH_RUNS = 15;

const FALLBACK_SAMPLE_WORKFLOWS = [
  'ci-bloated.yml',
  'clean-reference.yml',
  'nightly-cron.yml',
  'release-macos.yml',
];

const SEVERITY_RANK = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

const FAILED_CONCLUSIONS = new Set([
  'failure',
  'timed_out',
  'cancelled',
  'canceled',
  'startup_failure',
  'action_required',
]);

const GITHUB_TOKEN_PATTERNS = [
  /\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]+\b/g,
  /\bBearer\s+[A-Za-z0-9_.-]{8,}\b/gi,
  /\btoken\s+[A-Za-z0-9_.-]{8,}\b/gi,
];

function round2(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function round4(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 10000) / 10000 : 0;
}

function nowIso() {
  return new Date().toISOString();
}

function basenamePosix(filePath) {
  const clean = String(filePath || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const idx = clean.lastIndexOf('/');
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

function redactSecret(text, token = '') {
  let out = String(text ?? '');
  if (typeof token === 'string') {
    const trimmed = token.trim();
    if (trimmed.length >= 4) out = out.split(trimmed).join('[REDACTED]');
    if (token.length >= 4 && token !== trimmed) out = out.split(token).join('[REDACTED]');
  }
  for (const pat of GITHUB_TOKEN_PATTERNS) {
    out = out.replace(pat, '[REDACTED]');
  }
  return out;
}

function decodeBase64Utf8(base64Str) {
  if (typeof base64Str !== 'string') return '';
  const cleaned = base64Str.replace(/\s+/g, '');
  if (!cleaned) return '';
  if (typeof atob === 'function') {
    const binary = atob(cleaned);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
  }
  return cleaned;
}

function validateRepoSlug(repo) {
  if (typeof repo !== 'string' || !repo || /[\s\u0000-\u001f\u007f]/.test(repo)) {
    return { valid: false, error: 'Repository slug must be a non-empty "owner/repo" string.' };
  }
  if (!REPO_SLUG_RE.test(repo)) {
    return { valid: false, error: 'Invalid GitHub repository slug. Expected "owner/repo".' };
  }
  const parts = repo.split('/');
  if (parts.length !== 2) {
    return { valid: false, error: 'Repository slug must contain exactly one "/" separator.' };
  }
  const [owner, name] = parts;
  if (
    owner.length > 100 ||
    name.length > 100 ||
    owner === '.' ||
    owner === '..' ||
    name === '.' ||
    name === '..' ||
    owner.includes('..') ||
    name.includes('..') ||
    owner.startsWith('.') ||
    owner.endsWith('.') ||
    owner.startsWith('-') ||
    owner.endsWith('-')
  ) {
    return { valid: false, error: 'Invalid GitHub repository slug.' };
  }
  return { valid: true, owner, repo: name, fullName: `${owner}/${name}` };
}

function rateForTier(tier, rates) {
  const safeRates = rates || DEFAULT_RUNNER_RATES;
  if (Number.isFinite(Number(safeRates[tier]))) return Number(safeRates[tier]);
  const s = String(tier || '').toLowerCase();
  if (s.includes('self')) return Number(safeRates.self_hosted ?? 0);
  if (s.includes('mac') && (s.includes('xl') || s.includes('large') || s.includes('12'))) {
    return Number(safeRates.macos_xl ?? DEFAULT_RUNNER_RATES.macos_xl);
  }
  if (s.includes('mac')) return Number(safeRates.macos_3c ?? DEFAULT_RUNNER_RATES.macos_3c);
  if (s.includes('win')) return Number(safeRates.windows_2c ?? DEFAULT_RUNNER_RATES.windows_2c);
  if (s.includes('8') || s.includes('16')) return Number(safeRates.linux_8c ?? DEFAULT_RUNNER_RATES.linux_8c);
  if (s.includes('4')) return Number(safeRates.linux_4c ?? DEFAULT_RUNNER_RATES.linux_4c);
  return Number(safeRates.linux_2c ?? DEFAULT_RUNNER_RATES.linux_2c);
}

function normalizeJobRow(raw, fallbackRepo, rates) {
  const repoName = String(raw.repoName ?? raw.repo_name ?? fallbackRepo ?? 'local/repo').trim() || 'local/repo';
  const workflowName = String(raw.workflowName ?? raw.workflow_name ?? 'CI').trim() || 'CI';
  const jobName = String(raw.jobName ?? raw.job_name ?? raw.name ?? 'job').trim() || 'job';
  const rawRunner =
    raw.runnerTier ??
    raw.runner_tier ??
    raw.labels ??
    raw.runnerLabel ??
    raw.runner_label ??
    raw.runner ??
    raw.runnerOs ??
    raw.runner_os ??
    'ubuntu-latest';
  const classified = classifyRunnerTier(rawRunner, raw.runnerOs ?? raw.runner_os ?? '');

  const status = String(raw.status ?? 'completed').trim().toLowerCase() || 'completed';
  const conclusion = String(raw.conclusion ?? 'success').trim().toLowerCase() || 'success';
  const runAttempt = Math.max(1, Math.floor(Number(raw.runAttempt ?? raw.run_attempt ?? 1) || 1));
  const commitSha = String(raw.commitSha ?? raw.commit_sha ?? raw.head_sha ?? '').trim();
  const startedAt = String(raw.startedAt ?? raw.started_at ?? '').trim();
  const completedAt = String(raw.completedAt ?? raw.completed_at ?? '').trim();

  let durationSeconds = Number(raw.durationSeconds ?? raw.duration_seconds);
  if (!Number.isFinite(durationSeconds) || durationSeconds < 0) {
    const startMs = Date.parse(startedAt);
    const endMs = Date.parse(completedAt);
    durationSeconds =
      Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs ? (endMs - startMs) / 1000 : 0;
  }
  durationSeconds = round2(Math.max(0, durationSeconds));

  let billedMinutes = Number(raw.billedMinutes ?? raw.billed_minutes);
  if (!Number.isFinite(billedMinutes) || billedMinutes < 0) {
    billedMinutes = durationSeconds > 0 ? Math.max(1, Math.ceil(durationSeconds / 60)) : 0;
  } else {
    billedMinutes = Math.ceil(billedMinutes);
  }
  if (durationSeconds === 0 && billedMinutes > 0) {
    durationSeconds = billedMinutes * 60;
  }

  let roundingWasteSeconds = Number(raw.roundingWasteSeconds ?? raw.rounding_waste_seconds);
  if (!Number.isFinite(roundingWasteSeconds) || roundingWasteSeconds < 0) {
    roundingWasteSeconds = Math.max(0, billedMinutes * 60 - durationSeconds);
  }
  roundingWasteSeconds = round2(roundingWasteSeconds);

  const rate = rateForTier(classified.tier, rates);
  let estimatedCostUsd = Number(raw.estimatedCostUsd ?? raw.estimated_cost_usd);
  if (!Number.isFinite(estimatedCostUsd) || estimatedCostUsd < 0) {
    estimatedCostUsd = round4(billedMinutes * rate);
  } else {
    estimatedCostUsd = round4(estimatedCostUsd);
  }

  const rawFlaky = raw.isFlakyRetry ?? raw.is_flaky_retry;
  const isFlakyRetry =
    rawFlaky === true || rawFlaky === 1 || rawFlaky === '1' || rawFlaky === 'true' || runAttempt > 1 ? 1 : 0;

  const camel = {
    repoName,
    workflowName,
    jobName,
    runnerOs: classified.os,
    runnerTier: classified.tier,
    status,
    conclusion,
    runAttempt,
    commitSha,
    startedAt,
    completedAt,
    durationSeconds,
    billedMinutes,
    roundingWasteSeconds,
    estimatedCostUsd,
    isFlakyRetry: Boolean(isFlakyRetry),
  };

  const fingerprint = String(raw.fingerprint || '').trim() || buildJobFingerprint(camel);

  return {
    fingerprint,
    repo_name: repoName,
    workflow_name: workflowName,
    job_name: jobName,
    runner_os: classified.os,
    runner_tier: classified.tier,
    status,
    conclusion,
    run_attempt: runAttempt,
    commit_sha: commitSha,
    started_at: startedAt,
    completed_at: completedAt,
    duration_seconds: durationSeconds,
    billed_minutes: billedMinutes,
    rounding_waste_seconds: roundingWasteSeconds,
    estimated_cost_usd: estimatedCostUsd,
    is_flaky_retry: isFlakyRetry,
  };
}

function toAnalysisJob(row) {
  return {
    id: row.id,
    fingerprint: row.fingerprint,
    repoName: row.repo_name,
    workflowName: row.workflow_name,
    jobName: row.job_name,
    runnerOs: row.runner_os,
    runnerTier: row.runner_tier,
    status: row.status,
    conclusion: row.conclusion,
    runAttempt: Number(row.run_attempt || 1),
    commitSha: row.commit_sha || '',
    startedAt: row.started_at || '',
    completedAt: row.completed_at || '',
    durationSeconds: Number(row.duration_seconds || 0),
    billedMinutes: Number(row.billed_minutes || 0),
    roundingWasteSeconds: Number(row.rounding_waste_seconds || 0),
    estimatedCostUsd: Number(row.estimated_cost_usd || 0),
    isFlakyRetry: Boolean(row.is_flaky_retry),
    sourceBatchId: row.source_batch_id ?? null,
    repo_name: row.repo_name,
    workflow_name: row.workflow_name,
    job_name: row.job_name,
    runner_os: row.runner_os,
    runner_tier: row.runner_tier,
    run_attempt: Number(row.run_attempt || 1),
    commit_sha: row.commit_sha || '',
    started_at: row.started_at || '',
    completed_at: row.completed_at || '',
    duration_seconds: Number(row.duration_seconds || 0),
    billed_minutes: Number(row.billed_minutes || 0),
    rounding_waste_seconds: Number(row.rounding_waste_seconds || 0),
    estimated_cost_usd: Number(row.estimated_cost_usd || 0),
    is_flaky_retry: Boolean(row.is_flaky_retry),
  };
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

function buildFallbackSarif(workflows) {
  const levelMap = { critical: 'error', high: 'error', medium: 'warning', low: 'note' };
  const rules = (RULES || []).map((r) => ({
    id: r.id,
    name: r.id,
    shortDescription: { text: r.titleEn || r.id },
    defaultConfiguration: { level: levelMap[r.severity] || 'warning' },
    properties: { severity: r.severity, category: r.category },
  }));
  const results = [];
  for (const wf of workflows || []) {
    const uri = String(wf.path || wf.filename || '.github/workflows/ci.yml').replace(/^\/+/, '');
    for (const f of Array.isArray(wf.findings) ? wf.findings : []) {
      results.push({
        ruleId: String(f.ruleId || 'AD000'),
        level: levelMap[String(f.severity || 'medium').toLowerCase()] || 'warning',
        message: { text: String(f.messageEn || f.message || f.titleEn || f.ruleId || 'Workflow finding') },
        locations: [
          {
            physicalLocation: {
              artifactLocation: { uri },
              region: { startLine: Math.max(1, Number(f.line || 1)) },
            },
          },
        ],
      });
    }
  }
  return JSON.stringify(
    {
      $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
      version: '2.1.0',
      runs: [
        {
          tool: {
            driver: {
              name: APP_NAME,
              version: APP_VERSION,
              informationUri: 'https://github.com/gitdawnlab/actionsdiet',
              rules,
            },
          },
          results,
        },
      ],
    },
    null,
    2
  );
}

function createEmptyStore() {
  return {
    version: 1,
    nextIds: { repo: 1, workflow: 1, batch: 1, job: 1, snapshot: 1 },
    settings: {
      rates: { ...DEFAULT_RUNNER_RATES },
      simulator: sanitizeSimulatorParams({}, DEFAULT_SIMULATOR_PARAMS),
    },
    repositories: [],
    workflow_files: [],
    import_batches: [],
    job_runs: [],
    audit_snapshots: [],
  };
}

function makeJsonResponse(status, payload, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function makeTextResponse(status, content, contentType, filename, saveFlag = false) {
  const headers = {
    'Content-Type': contentType,
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'no-store',
  };
  if (saveFlag) {
    headers['X-Saved-Path'] = encodeURIComponent(`Browser Download (${filename})`);
  }
  return new Response(content, { status, headers });
}

export function createBrowserBackend({ nativeFetch, storage = globalThis.localStorage, baseUrl = import.meta.url } = {}) {
  let store = loadStore();

  function loadStore() {
    const empty = createEmptyStore();
    if (!storage || typeof storage.getItem !== 'function') return empty;
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (!raw) return empty;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return empty;
      return {
        version: 1,
        nextIds: {
          repo: Math.max(1, Number(parsed.nextIds?.repo) || 1),
          workflow: Math.max(1, Number(parsed.nextIds?.workflow) || 1),
          batch: Math.max(1, Number(parsed.nextIds?.batch) || 1),
          job: Math.max(1, Number(parsed.nextIds?.job) || 1),
          snapshot: Math.max(1, Number(parsed.nextIds?.snapshot) || 1),
        },
        settings: {
          rates: sanitizeRunnerRates(parsed.settings?.rates || DEFAULT_RUNNER_RATES),
          simulator: sanitizeSimulatorParams(parsed.settings?.simulator || {}, DEFAULT_SIMULATOR_PARAMS),
        },
        repositories: Array.isArray(parsed.repositories) ? parsed.repositories : [],
        workflow_files: Array.isArray(parsed.workflow_files) ? parsed.workflow_files : [],
        import_batches: Array.isArray(parsed.import_batches) ? parsed.import_batches : [],
        job_runs: Array.isArray(parsed.job_runs) ? parsed.job_runs : [],
        audit_snapshots: Array.isArray(parsed.audit_snapshots) ? parsed.audit_snapshots : [],
      };
    } catch {
      return empty;
    }
  }

  function persistStore() {
    if (!storage || typeof storage.setItem !== 'function') return;
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch {
      // Gracefully keep in-memory state if localStorage is full or unavailable
    }
  }

  function upsertRepository(fullName, { defaultBranch = 'main', sourceType = 'manual' } = {}) {
    const clean = String(fullName || '').trim();
    if (!clean) return;
    const ts = nowIso();
    const existing = store.repositories.find((r) => r.full_name === clean);
    if (existing) {
      if (defaultBranch) existing.default_branch = String(defaultBranch);
      existing.source_type = String(sourceType || existing.source_type || 'manual');
      existing.updated_at = ts;
    } else {
      store.repositories.push({
        id: store.nextIds.repo++,
        full_name: clean,
        default_branch: String(defaultBranch || 'main'),
        source_type: String(sourceType || 'manual'),
        updated_at: ts,
      });
    }
  }

  function getHealthCounts() {
    let findings = 0;
    for (const wf of store.workflow_files) {
      if (Array.isArray(wf.findings)) findings += wf.findings.length;
    }
    return {
      workflows: store.workflow_files.length,
      jobRuns: store.job_runs.length,
      batches: store.import_batches.length,
      findings,
    };
  }

  function listWorkflows() {
    return [...store.workflow_files].sort((a, b) => {
      const cmp = String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
      return cmp !== 0 ? cmp : Number(b.id || 0) - Number(a.id || 0);
    });
  }

  function upsertWorkflowAudits(repoName, files = []) {
    if (!Array.isArray(files) || files.length === 0) {
      const err = new Error('Request body must include non-empty "files" array');
      err.statusCode = 400;
      throw err;
    }
    const cleanRepo = String(repoName || 'local/workspace').trim() || 'local/workspace';
    const ts = nowIso();
    upsertRepository(cleanRepo, { sourceType: 'workflow_audit' });

    const results = [];
    for (let idx = 0; idx < files.length; idx += 1) {
      const file = files[idx];
      if (!file || typeof file !== 'object') {
        const err = new Error(`Invalid files[${idx}]: expected an object with content`);
        err.statusCode = 400;
        throw err;
      }
      const rawCandidate = file.content ?? file.raw_yaml ?? file.rawYaml;
      if (typeof rawCandidate !== 'string') {
        const err = new Error(`Invalid files[${idx}]: "content" must be a string`);
        err.statusCode = 400;
        throw err;
      }
      const rawPath = String(file.path || file.filename || '.github/workflows/ci.yml').trim();
      const normalizedPath = rawPath.replace(/\\/g, '/').replace(/^\.\//, '');
      const filename = String(file.filename || basenamePosix(normalizedPath) || 'ci.yml');

      const audit =
        auditWorkflowYaml(rawCandidate, {
          filename,
          path: normalizedPath,
          estimatedMonthlyRuns: file.estimatedMonthlyRuns,
        }) || {};
      const findings = Array.isArray(audit.findings) ? audit.findings : [];
      const patch = generateWorkflowPatch(rawCandidate, audit, { path: normalizedPath }) || {};
      const patchedYaml = String(patch.patchedYaml ?? patch.patched_yaml ?? rawCandidate);
      let unifiedDiff = String(patch.unifiedDiff ?? patch.unified_diff ?? patch.diff ?? '');
      if (!unifiedDiff && patchedYaml !== rawCandidate) {
        unifiedDiff = String(createUnifiedDiff(rawCandidate, patchedYaml, normalizedPath) || '');
      }
      const score = Number.isFinite(Number(audit.score))
        ? Math.max(0, Math.min(100, Math.round(Number(audit.score))))
        : 100;
      const findingsSavings = findings.reduce(
        (sum, f) => sum + Number(f.estMonthlySavingsUsd ?? f.estimatedMonthlySavingsUsd ?? 0),
        0
      );
      const estSavings = round2(
        Number(
          audit.estMonthlySavingsUsd ??
            audit.estimatedMonthlySavingsUsd ??
            patch.estMonthlySavingsUsd ??
            findingsSavings
        ) || 0
      );

      const existing = store.workflow_files.find((w) => w.repo_name === cleanRepo && w.path === normalizedPath);
      if (existing) {
        existing.filename = filename;
        existing.raw_yaml = rawCandidate;
        existing.findings = findings;
        existing.patched_yaml = patchedYaml;
        existing.unified_diff = unifiedDiff;
        existing.score = score;
        existing.est_monthly_savings_usd = estSavings;
        existing.updated_at = ts;
        results.push(existing);
      } else {
        const record = {
          id: store.nextIds.workflow++,
          repo_name: cleanRepo,
          filename,
          path: normalizedPath,
          raw_yaml: rawCandidate,
          findings,
          patched_yaml: patchedYaml,
          unified_diff: unifiedDiff,
          score,
          est_monthly_savings_usd: estSavings,
          updated_at: ts,
        };
        store.workflow_files.push(record);
        results.push(record);
      }
    }

    persistStore();
    return results;
  }

  function deleteWorkflow(id) {
    const numId = Number(id);
    if (!Number.isInteger(numId) || numId <= 0) {
      const err = new Error('Invalid workflow id');
      err.statusCode = 400;
      throw err;
    }
    const idx = store.workflow_files.findIndex((w) => Number(w.id) === numId);
    if (idx < 0) return { deleted: false };
    store.workflow_files.splice(idx, 1);
    persistStore();
    return { deleted: true };
  }

  function tagCommitFlakyInStore() {
    const groups = new Map();
    for (const row of store.job_runs) {
      if (!row.commit_sha) continue;
      const key = `${row.repo_name}|${row.workflow_name}|${row.job_name}|${row.commit_sha}`;
      let list = groups.get(key);
      if (!list) {
        list = [];
        groups.set(key, list);
      }
      list.push(row);
    }
    for (const list of groups.values()) {
      const hasSuccess = list.some((r) => r.conclusion === 'success');
      if (!hasSuccess) continue;
      for (const r of list) {
        if (FAILED_CONCLUSIONS.has(r.conclusion)) {
          r.is_flaky_retry = 1;
        }
      }
    }
  }

  function importJobsBatch({ sourceType = 'manual', filename = '', repoName = '', jobs = [], rowCount } = {}) {
    if (!Array.isArray(jobs)) {
      const err = new Error('jobs must be an array');
      err.statusCode = 400;
      throw err;
    }
    const rates = store.settings.rates;
    const totalRows = Number.isFinite(Number(rowCount)) ? Number(rowCount) : jobs.length;
    const importedAt = nowIso();
    const batchId = store.nextIds.batch++;

    const existingFingerprints = new Set(store.job_runs.map((j) => j.fingerprint));
    let insertedCount = 0;
    let skippedDuplicates = 0;
    const seenRepos = new Set();
    if (repoName) seenRepos.add(String(repoName).trim());

    for (const rawJob of jobs) {
      if (!rawJob || typeof rawJob !== 'object') continue;
      const job = normalizeJobRow(rawJob, repoName || 'local/repo', rates);
      seenRepos.add(job.repo_name);
      if (existingFingerprints.has(job.fingerprint)) {
        skippedDuplicates += 1;
        continue;
      }
      existingFingerprints.add(job.fingerprint);
      store.job_runs.push({
        id: store.nextIds.job++,
        ...job,
        source_batch_id: batchId,
      });
      insertedCount += 1;
    }

    tagCommitFlakyInStore();

    store.import_batches.push({
      id: batchId,
      source_type: String(sourceType || 'manual'),
      filename: String(filename || ''),
      repo_name: String(repoName || ''),
      row_count: totalRows,
      inserted_count: insertedCount,
      skipped_duplicates: skippedDuplicates,
      imported_at: importedAt,
    });

    for (const repo of seenRepos) {
      if (repo) upsertRepository(repo, { sourceType: String(sourceType || 'manual') });
    }

    persistStore();
    return {
      batchId,
      rowCount: totalRows,
      insertedCount,
      skippedDuplicates,
    };
  }

  function listJobs({ q = '', repo = '', runner = '', flakyOnly = false, limit = 200 } = {}) {
    const queryText = String(q || '').trim().toLowerCase();
    const repoFilter = String(repo || '').trim();
    const runnerFilter = String(runner || '').trim();
    const runnerLower = runnerFilter.toLowerCase();
    const flakyFlag = flakyOnly === true || flakyOnly === '1' || flakyOnly === 'true' || flakyOnly === 1;
    const clampedLimit = Math.max(1, Math.min(5000, Math.floor(Number(limit) || 200)));

    const filtered = store.job_runs.filter((j) => {
      if (repoFilter && j.repo_name !== repoFilter) return false;
      if (runnerFilter && j.runner_tier !== runnerFilter && j.runner_os !== runnerLower) return false;
      if (flakyFlag && !j.is_flaky_retry) return false;
      if (queryText) {
        const hay = `${j.repo_name} ${j.workflow_name} ${j.job_name} ${j.commit_sha} ${j.runner_tier} ${j.runner_os} ${j.conclusion}`.toLowerCase();
        if (!hay.includes(queryText)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      const cmp = String(b.started_at || '').localeCompare(String(a.started_at || ''));
      return cmp !== 0 ? cmp : Number(b.id || 0) - Number(a.id || 0);
    });

    return {
      items: filtered.slice(0, clampedLimit),
      total: filtered.length,
    };
  }

  function getDashboard() {
    const rates = store.settings.rates;
    const workflows = listWorkflows();
    const sortedJobs = [...store.job_runs].sort((a, b) => {
      const cmp = String(a.started_at || '').localeCompare(String(b.started_at || ''));
      return cmp !== 0 ? cmp : Number(a.id || 0) - Number(b.id || 0);
    });
    const analysisJobs = sortedJobs.map(toAnalysisJob);
    const analysis = analyzeJobRuns(analysisJobs, { ...rates, rates, workflows }, workflows) || {};
    const baseSummary = analysis.summary || {};

    const allFindings = [];
    let criticalFindings = 0;
    let highFindings = 0;
    let rawYamlSavings = 0;
    for (const wf of workflows) {
      rawYamlSavings += Number(wf.est_monthly_savings_usd || 0);
      for (const f of Array.isArray(wf.findings) ? wf.findings : []) {
        const sev = String(f.severity || 'medium').toLowerCase();
        if (sev === 'critical') criticalFindings += 1;
        if (sev === 'high') highFindings += 1;
        allFindings.push({
          workflowId: wf.id,
          repoName: wf.repo_name,
          path: wf.path,
          ruleId: f.ruleId || f.rule_id || 'AD000',
          severity: sev,
          category: f.category || 'cost',
          line: Number(f.line || 1),
          jobId: f.jobId ?? null,
          title: f.title || f.titleEn || f.titleZh || f.ruleId || 'Workflow finding',
          titleEn: f.titleEn || f.title || '',
          titleZh: f.titleZh || f.title || '',
          message: f.message || f.messageEn || f.messageZh || '',
          messageEn: f.messageEn || f.message || '',
          messageZh: f.messageZh || f.message || '',
          fixHintEn: f.fixHintEn || '',
          fixHintZh: f.fixHintZh || '',
          autoFixable: Boolean(f.autoFixable),
          estMonthlySavingsUsd: round2(f.estMonthlySavingsUsd ?? f.estimatedMonthlySavingsUsd ?? 0),
        });
      }
    }

    allFindings.sort((a, b) => {
      const rankDiff = (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0);
      if (rankDiff !== 0) return rankDiff;
      return b.estMonthlySavingsUsd - a.estMonthlySavingsUsd;
    });

    const totalMonthlyCostUsd = round2(baseSummary.totalMonthlyCostUsd ?? 0);
    const roundingTaxUsd = round2(baseSummary.roundingTaxUsd ?? 0);
    const flakyWasteUsd = round2(baseSummary.flakyWasteUsd ?? 0);
    const staticYamlProjectionUsd = round2(baseSummary.staticYamlProjectionUsd ?? rawYamlSavings);
    const estimatedYamlSavingsUsd = round2(
      Number.isFinite(Number(baseSummary.estimatedYamlSavingsUsd))
        ? baseSummary.estimatedYamlSavingsUsd
        : rawYamlSavings
    );
    let totalRecoverableMonthlyUsd = round2(
      Number.isFinite(Number(baseSummary.totalRecoverableMonthlyUsd))
        ? baseSummary.totalRecoverableMonthlyUsd
        : roundingTaxUsd + flakyWasteUsd + estimatedYamlSavingsUsd
    );
    if (totalMonthlyCostUsd > 0 && totalRecoverableMonthlyUsd > round2(totalMonthlyCostUsd * 0.85)) {
      totalRecoverableMonthlyUsd = round2(totalMonthlyCostUsd * 0.85);
    }

    const summary = {
      totalJobs: Number(baseSummary.totalJobs ?? store.job_runs.length),
      totalRuns: Number(baseSummary.totalRuns ?? 0),
      totalActualMinutes: round2(baseSummary.totalActualMinutes ?? 0),
      totalBilledMinutes: round2(baseSummary.totalBilledMinutes ?? 0),
      totalMonthlyCostUsd,
      roundingWasteMinutes: round2(baseSummary.roundingWasteMinutes ?? 0),
      roundingTaxUsd,
      roundingTaxPct: round2(baseSummary.roundingTaxPct ?? 0),
      flakyRetryCount: Number(baseSummary.flakyRetryCount ?? 0),
      flakyWasteMinutes: round2(baseSummary.flakyWasteMinutes ?? 0),
      flakyWasteUsd,
      flakyDevHoursLost: round2(baseSummary.flakyDevHoursLost ?? 0),
      workflowCount: workflows.length,
      criticalFindings,
      highFindings,
      totalFindings: allFindings.length,
      estimatedYamlSavingsUsd,
      staticYamlProjectionUsd,
      totalRecoverableMonthlyUsd,
      totalRecoverableAnnualUsd: round2(totalRecoverableMonthlyUsd * 12),
    };

    const batches = [...store.import_batches]
      .sort((a, b) => String(b.imported_at || '').localeCompare(String(a.imported_at || '')) || b.id - a.id)
      .slice(0, 50);

    const ciGateYaml =
      typeof reportExporter.generateCiGateYaml === 'function' ? String(reportExporter.generateCiGateYaml() || '') : '';

    return {
      summary,
      dailyTrend: Array.isArray(analysis.dailyTrend) ? analysis.dailyTrend : [],
      runnerBreakdown: Array.isArray(analysis.runnerBreakdown) ? analysis.runnerBreakdown : [],
      topRoundingOffenders: Array.isArray(analysis.topRoundingOffenders) ? analysis.topRoundingOffenders : [],
      topFlakyJobs: Array.isArray(analysis.topFlakyJobs) ? analysis.topFlakyJobs : [],
      topFindings: Array.isArray(analysis.topFindings) && analysis.topFindings.length > 0 ? analysis.topFindings : allFindings.slice(0, 20),
      batches,
      ciGateYaml,
    };
  }

  function getSimulation(customParams = {}) {
    const dashboard = getDashboard();
    const mergedParams = sanitizeSimulatorParams(customParams, store.settings.simulator);
    return simulateRunnerCosts(dashboard, mergedParams, store.settings.rates);
  }

  function updateSettings(patch = {}) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      const err = new Error('Settings patch must be a JSON object');
      err.statusCode = 400;
      throw err;
    }
    const nextRates =
      patch.rates && typeof patch.rates === 'object'
        ? sanitizeRunnerRates({ ...store.settings.rates, ...patch.rates })
        : store.settings.rates;

    const simInput = {
      ...(patch.simulator && typeof patch.simulator === 'object' ? patch.simulator : {}),
    };
    for (const key of Object.keys(DEFAULT_SIMULATOR_PARAMS)) {
      if (patch[key] !== undefined && simInput[key] === undefined) {
        simInput[key] = patch[key];
      }
    }
    if (patch.selfHostedPlatformFeeRate !== undefined && simInput.selfHostedPlatformFeePerMin === undefined) {
      simInput.selfHostedPlatformFeePerMin = patch.selfHostedPlatformFeeRate;
    }
    const nextSimulator = sanitizeSimulatorParams(simInput, store.settings.simulator);

    store.settings = { rates: nextRates, simulator: nextSimulator };
    if (patch.rates && typeof patch.rates === 'object') {
      for (const job of store.job_runs) {
        job.estimated_cost_usd = round4(Number(job.billed_minutes || 0) * rateForTier(job.runner_tier, nextRates));
      }
    }
    persistStore();
    return { rates: nextRates, simulator: nextSimulator };
  }

  function resetAll() {
    store.repositories = [];
    store.workflow_files = [];
    store.import_batches = [];
    store.job_runs = [];
    store.audit_snapshots = [];
    persistStore();
    return { ok: true };
  }

  function exportFullBackup() {
    const ts = nowIso();
    return {
      format: 'actionsdiet-backup',
      schemaVersion: 1,
      appVersion: APP_VERSION,
      exportedAt: ts,
      settings: {
        rates: { ...store.settings.rates },
        simulator: { ...store.settings.simulator },
      },
      app_settings: [
        { key: 'rates', value: JSON.stringify(store.settings.rates), updated_at: ts },
        { key: 'simulator', value: JSON.stringify(store.settings.simulator), updated_at: ts },
      ],
      repositories: store.repositories,
      workflow_files: store.workflow_files.map((w) => ({
        ...w,
        findings_json: JSON.stringify(Array.isArray(w.findings) ? w.findings : []),
      })),
      import_batches: store.import_batches,
      job_runs: store.job_runs,
      audit_snapshots: store.audit_snapshots,
    };
  }

  function restoreFromBackup(backupObj) {
    if (!backupObj || typeof backupObj !== 'object' || Array.isArray(backupObj)) {
      const err = new Error('Invalid backup payload: expected a JSON object');
      err.statusCode = 400;
      throw err;
    }

    const arraySections = [
      'workflow_files',
      'job_runs',
      'import_batches',
      'app_settings',
      'repositories',
      'audit_snapshots',
    ];
    let hasKnownSection = backupObj.format === 'actionsdiet-backup' || Boolean(backupObj.settings);
    for (const key of arraySections) {
      if (backupObj[key] !== undefined) {
        if (!Array.isArray(backupObj[key])) {
          const err = new Error(`Invalid backup payload: "${key}" must be an array`);
          err.statusCode = 400;
          throw err;
        }
        hasKnownSection = true;
      }
    }
    if (!hasKnownSection) {
      const err = new Error('Invalid ActionsDiet backup payload: missing required sections');
      err.statusCode = 400;
      throw err;
    }

    const workflowsIn = backupObj.workflow_files || [];
    for (let i = 0; i < workflowsIn.length; i += 1) {
      const wf = workflowsIn[i];
      if (!wf || typeof wf !== 'object' || (typeof wf.raw_yaml !== 'string' && typeof wf.rawYaml !== 'string')) {
        const err = new Error(`Invalid workflow_files[${i}]: missing raw_yaml string`);
        err.statusCode = 400;
        throw err;
      }
    }

    const ts = nowIso();
    const nextStore = createEmptyStore();

    // Restore settings
    if (Array.isArray(backupObj.app_settings) && backupObj.app_settings.length > 0) {
      for (const row of backupObj.app_settings) {
        if (!row || !row.key) continue;
        try {
          const val = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
          if (row.key === 'rates') nextStore.settings.rates = sanitizeRunnerRates(val);
          if (row.key === 'simulator') nextStore.settings.simulator = sanitizeSimulatorParams(val, DEFAULT_SIMULATOR_PARAMS);
        } catch {
          // Ignore malformed individual setting
        }
      }
    } else if (backupObj.settings && typeof backupObj.settings === 'object') {
      if (backupObj.settings.rates) nextStore.settings.rates = sanitizeRunnerRates(backupObj.settings.rates);
      if (backupObj.settings.simulator) {
        nextStore.settings.simulator = sanitizeSimulatorParams(backupObj.settings.simulator, DEFAULT_SIMULATOR_PARAMS);
      }
    }

    const rates = nextStore.settings.rates;

    for (const r of backupObj.repositories || []) {
      if (!r || !r.full_name) continue;
      nextStore.repositories.push({
        id: nextStore.nextIds.repo++,
        full_name: String(r.full_name),
        default_branch: String(r.default_branch || 'main'),
        source_type: String(r.source_type || 'backup'),
        updated_at: String(r.updated_at || ts),
      });
    }

    for (const wf of workflowsIn) {
      const wfPath = String(wf.path || wf.filename || `.github/workflows/restored-${nextStore.nextIds.workflow}.yml`);
      let findings = [];
      if (Array.isArray(wf.findings)) {
        findings = wf.findings;
      } else if (typeof wf.findings_json === 'string') {
        try {
          findings = JSON.parse(wf.findings_json);
        } catch {
          findings = [];
        }
      }
      nextStore.workflow_files.push({
        id: nextStore.nextIds.workflow++,
        repo_name: String(wf.repo_name || wf.repoName || 'local/workspace'),
        filename: String(wf.filename || basenamePosix(wfPath)),
        path: wfPath,
        raw_yaml: String(wf.raw_yaml ?? wf.rawYaml ?? ''),
        findings: Array.isArray(findings) ? findings : [],
        patched_yaml: String(wf.patched_yaml ?? wf.patchedYaml ?? ''),
        unified_diff: String(wf.unified_diff ?? wf.unifiedDiff ?? ''),
        score: Number.isFinite(Number(wf.score)) ? Math.round(Number(wf.score)) : 100,
        est_monthly_savings_usd: round2(wf.est_monthly_savings_usd ?? wf.estMonthlySavingsUsd ?? 0),
        updated_at: String(wf.updated_at || ts),
      });
    }

    const validBatchIds = new Set();
    for (const b of backupObj.import_batches || []) {
      if (!b || typeof b !== 'object') continue;
      const explicitId = Number(b.id);
      const id =
        Number.isInteger(explicitId) && explicitId > 0 && !validBatchIds.has(explicitId)
          ? explicitId
          : nextStore.nextIds.batch++;
      nextStore.nextIds.batch = Math.max(nextStore.nextIds.batch, id + 1);
      validBatchIds.add(id);
      nextStore.import_batches.push({
        id,
        source_type: String(b.source_type || 'backup'),
        filename: String(b.filename || ''),
        repo_name: String(b.repo_name || ''),
        row_count: Number(b.row_count || 0),
        inserted_count: Number(b.inserted_count || 0),
        skipped_duplicates: Number(b.skipped_duplicates || 0),
        imported_at: String(b.imported_at || ts),
      });
    }

    const seenFp = new Set();
    for (const rawJob of backupObj.job_runs || []) {
      if (!rawJob || typeof rawJob !== 'object') continue;
      const job = normalizeJobRow(rawJob, rawJob.repo_name || rawJob.repoName || 'local/repo', rates);
      if (seenFp.has(job.fingerprint)) continue;
      seenFp.add(job.fingerprint);
      const rawBatchId = Number(rawJob.source_batch_id ?? rawJob.sourceBatchId);
      nextStore.job_runs.push({
        id: nextStore.nextIds.job++,
        ...job,
        source_batch_id: Number.isInteger(rawBatchId) && validBatchIds.has(rawBatchId) ? rawBatchId : null,
      });
    }

    store = nextStore;
    persistStore();
    return {
      workflows: store.workflow_files.length,
      jobRuns: store.job_runs.length,
      batches: store.import_batches.length,
    };
  }

  async function fetchSampleText(relativePath) {
    const url = new URL(relativePath, baseUrl).href;
    const res = await nativeFetch(url);
    if (!res.ok) {
      throw new Error(`Failed to load static sample ${relativePath} (HTTP ${res.status})`);
    }
    return res.text();
  }

  async function loadDemoPreset(preset) {
    const normalizedPreset = preset === 'monorepo' ? 'monorepo' : preset === 'saas-team' ? 'saas-team' : null;
    if (!normalizedPreset) {
      const err = new Error('Invalid demo preset: expected "saas-team" or "monorepo"');
      err.statusCode = 400;
      throw err;
    }

    let workflowNames = FALLBACK_SAMPLE_WORKFLOWS;
    try {
      const manifestRaw = await fetchSampleText('./samples/manifest.json');
      const manifest = JSON.parse(manifestRaw);
      if (Array.isArray(manifest?.workflows) && manifest.workflows.length > 0) {
        workflowNames = manifest.workflows;
      }
    } catch {
      // Fall back to default bundled workflow names
    }

    const workflowFiles = await Promise.all(
      workflowNames.map(async (name) => ({
        path: `.github/workflows/${name}`,
        filename: name,
        content: await fetchSampleText(`./samples/workflows/${name}`),
      }))
    );

    const rates = store.settings.rates;
    let jobs = [];
    let sourceType = 'demo_runs_json';
    let filename = 'saas-team-runs.json';
    let fallbackRepo = normalizedPreset === 'monorepo' ? 'acme-org/cloud-monorepo' : 'acme-saas/web-platform';

    if (normalizedPreset === 'saas-team') {
      const rawJson = await fetchSampleText('./samples/saas-team-runs.json');
      const parsed = parseRunsJson(rawJson, { filename: 'saas-team-runs.json', repoName: fallbackRepo, rates });
      jobs = parsed.jobs || [];
      sourceType = 'demo_runs_json';
      filename = 'saas-team-runs.json';
    } else {
      const rawCsv = await fetchSampleText('./samples/monorepo-billing.csv');
      const parsed = parseBillingCsv(rawCsv, { filename: 'monorepo-billing.csv', repoName: fallbackRepo, rates });
      jobs = parsed.jobs || [];
      sourceType = 'demo_billing_csv';
      filename = 'monorepo-billing.csv';
    }

    const repoName = String(jobs[0]?.repoName || jobs[0]?.repo_name || fallbackRepo);
    resetAll();
    const audited = upsertWorkflowAudits(repoName, workflowFiles);
    const batch = importJobsBatch({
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
  }

  async function fetchGitHubInBrowser({ repo, token = '', maxRuns = 40 }) {
    const validated = validateRepoSlug(String(repo || '').trim());
    if (!validated.valid) {
      const err = new Error(validated.error);
      err.statusCode = 400;
      throw err;
    }

    const cleanToken = typeof token === 'string' ? token.trim() : '';
    const safeMaxRuns = Math.max(1, Math.min(100, Math.floor(Number(maxRuns) || 40)));
    const maxJobRuns = Math.min(safeMaxRuns, MAX_JOB_FETCH_RUNS);
    const warnings = [];
    let rateLimited = false;

    async function ghGet(pathSegments, queryParams = null) {
      const encoded = pathSegments.map((s) => encodeURIComponent(String(s))).join('/');
      const url = new URL(`/${encoded}`, GITHUB_API_ORIGIN);
      if (queryParams) {
        for (const [k, v] of Object.entries(queryParams)) {
          if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
        }
      }
      if (url.origin !== GITHUB_API_ORIGIN) {
        const err = new Error('Blocked outbound request outside https://api.github.com');
        err.statusCode = 400;
        throw err;
      }

      const headers = { Accept: 'application/vnd.github+json' };
      if (cleanToken) headers.Authorization = `Bearer ${cleanToken}`;

      let res;
      try {
        res = await nativeFetch(url.toString(), { method: 'GET', headers });
      } catch (netErr) {
        const err = new Error(redactSecret(`GitHub API network/CORS error: ${netErr?.message || 'failed'}`, cleanToken));
        err.statusCode = 502;
        throw err;
      }

      let data = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }
      const status = Number(res.status || 0);
      if (status === 403 || status === 429) {
        return { ok: false, status, rateLimited: true, data };
      }
      return { ok: res.ok, status, rateLimited: false, data };
    }

    const metaRes = await ghGet(['repos', validated.owner, validated.repo]);
    if (metaRes.rateLimited) {
      return {
        ok: true,
        repo: validated.fullName,
        workflowsImported: 0,
        jobsInserted: 0,
        skippedDuplicates: 0,
        rateLimited: true,
        warnings: ['GitHub API rate limit reached (HTTP 403/429). Provide a read-only token for higher limits.'],
      };
    }
    if (metaRes.status === 404) {
      const err = new Error(`Repository "${validated.fullName}" not found or private.`);
      err.statusCode = 404;
      throw err;
    }
    if (metaRes.status === 401) {
      const err = new Error('GitHub API authentication failed (HTTP 401). Check your read-only token.');
      err.statusCode = 401;
      throw err;
    }
    if (!metaRes.ok) {
      const err = new Error(redactSecret(metaRes.data?.message || `GitHub API HTTP ${metaRes.status}`, cleanToken));
      err.statusCode = metaRes.status >= 400 && metaRes.status < 600 ? metaRes.status : 502;
      throw err;
    }

    const resolvedRepo =
      typeof metaRes.data?.full_name === 'string' && validateRepoSlug(metaRes.data.full_name).valid
        ? metaRes.data.full_name
        : validated.fullName;
    const defaultBranch = String(metaRes.data?.default_branch || 'main');

    const fetchedWorkflows = [];
    const wfDirRes = await ghGet(['repos', validated.owner, validated.repo, 'contents', '.github', 'workflows']);
    if (wfDirRes.rateLimited) {
      rateLimited = true;
      warnings.push('GitHub API rate limit reached while listing .github/workflows.');
    } else if (wfDirRes.status === 404) {
      warnings.push('No .github/workflows directory found in this repository.');
    } else if (wfDirRes.ok && Array.isArray(wfDirRes.data)) {
      const entries = wfDirRes.data
        .filter((e) => e && (!e.type || e.type === 'file') && typeof e.name === 'string' && YAML_EXT_RE.test(e.name))
        .slice(0, MAX_WORKFLOW_FILES);
      for (const entry of entries) {
        const filename = entry.name.trim();
        if (!filename || filename.includes('/') || filename.includes('..')) continue;
        const wfPath = `.github/workflows/${filename}`;
        if (typeof entry.content === 'string') {
          fetchedWorkflows.push({
            filename,
            path: wfPath,
            content: decodeBase64Utf8(entry.content),
          });
          continue;
        }
        const fileRes = await ghGet(['repos', validated.owner, validated.repo, 'contents', '.github', 'workflows', filename]);
        if (fileRes.rateLimited) {
          rateLimited = true;
          warnings.push('GitHub API rate limit reached while fetching workflow YAML contents.');
          break;
        }
        if (fileRes.ok && typeof fileRes.data?.content === 'string') {
          fetchedWorkflows.push({
            filename,
            path: wfPath,
            content: decodeBase64Utf8(fileRes.data.content),
          });
        }
      }
    }

    const fetchedJobs = [];
    if (!rateLimited) {
      const runsRes = await ghGet(['repos', validated.owner, validated.repo, 'actions', 'runs'], {
        per_page: safeMaxRuns,
      });
      if (runsRes.rateLimited) {
        rateLimited = true;
        warnings.push('GitHub API rate limit reached while fetching Actions runs.');
      } else if (runsRes.ok) {
        const rawRuns = Array.isArray(runsRes.data?.workflow_runs) ? runsRes.data.workflow_runs : [];
        for (const run of rawRuns.slice(0, maxJobRuns)) {
          const runId = String(run?.id ?? '').trim();
          if (!SAFE_RUN_ID_RE.test(runId)) continue;
          const jobsRes = await ghGet(['repos', validated.owner, validated.repo, 'actions', 'runs', runId, 'jobs'], {
            per_page: 100,
          });
          if (jobsRes.rateLimited) {
            rateLimited = true;
            warnings.push('GitHub API rate limit reached while fetching run job timings.');
            break;
          }
          if (!jobsRes.ok) continue;
          for (const rawJob of Array.isArray(jobsRes.data?.jobs) ? jobsRes.data.jobs : []) {
            if (!rawJob || typeof rawJob !== 'object') continue;
            fetchedJobs.push({
              runId: rawJob.run_id ?? run.id,
              repoName: resolvedRepo,
              workflowName: String(rawJob.workflow_name || run.name || 'CI'),
              jobName: String(rawJob.name || 'job'),
              labels: Array.isArray(rawJob.labels) ? rawJob.labels : [],
              status: String(rawJob.status || 'completed'),
              conclusion: String(rawJob.conclusion || 'success'),
              runAttempt: Number(rawJob.run_attempt ?? run.run_attempt ?? 1) || 1,
              commitSha: String(rawJob.head_sha || run.head_sha || ''),
              startedAt: String(rawJob.started_at || ''),
              completedAt: String(rawJob.completed_at || ''),
            });
          }
        }
      }
    }

    let workflowsImported = 0;
    if (fetchedWorkflows.length > 0) {
      workflowsImported = upsertWorkflowAudits(resolvedRepo, fetchedWorkflows).length;
    }

    let jobsInserted = 0;
    let skippedDuplicates = 0;
    if (fetchedJobs.length > 0) {
      const batch = importJobsBatch({
        sourceType: 'github_api',
        filename: `${resolvedRepo}@github`,
        repoName: resolvedRepo,
        jobs: fetchedJobs,
        rowCount: fetchedJobs.length,
      });
      jobsInserted = batch.insertedCount;
      skippedDuplicates = batch.skippedDuplicates;
    }

    upsertRepository(resolvedRepo, { defaultBranch, sourceType: 'github_api' });
    persistStore();

    return {
      ok: true,
      repo: resolvedRepo,
      workflowsImported,
      jobsInserted,
      skippedDuplicates,
      rateLimited,
      warnings: warnings.map((w) => redactSecret(w, cleanToken)),
    };
  }

  async function parseRequestJson(init, input) {
    let raw = init?.body;
    if (raw === undefined && input && typeof input === 'object' && typeof input.text === 'function') {
      raw = await input.text();
    }
    if (raw === undefined || raw === null || raw === '') return {};
    if (typeof raw === 'string') {
      try {
        return JSON.parse(raw);
      } catch {
        const err = new Error('Invalid JSON request body');
        err.statusCode = 400;
        throw err;
      }
    }
    return raw;
  }

  async function handleApiRequest(apiPath, urlObj, method, init, input) {
    const isRead = method === 'GET' || method === 'HEAD';
    const qp = Object.fromEntries(urlObj.searchParams.entries());
    const saveFlag = qp.save === '1' || qp.save === 'true';

    try {
      if (isRead && apiPath === '/api/health') {
        return makeJsonResponse(200, {
          ok: true,
          name: APP_NAME,
          version: APP_VERSION,
          mode: 'browser-static',
          dbPath: 'Browser localStorage (100% Client-Side)',
          counts: getHealthCounts(),
        });
      }

      if (isRead && apiPath === '/api/dashboard') {
        return makeJsonResponse(200, getDashboard());
      }

      if (isRead && apiPath === '/api/workflows') {
        return makeJsonResponse(200, { items: listWorkflows() });
      }

      if (method === 'POST' && apiPath === '/api/workflows/audit') {
        const body = await parseRequestJson(init, input);
        const repoName = String(body.repoName || body.repo_name || 'local/workspace').trim() || 'local/workspace';
        let files = Array.isArray(body.files) ? body.files : null;
        if (!files && typeof body.content === 'string') {
          files = [{ path: body.path || body.filename || '.github/workflows/ci.yml', content: body.content }];
        }
        if (!files || files.length === 0) {
          return makeJsonResponse(400, { ok: false, error: 'Request body must include non-empty "files" array' });
        }
        const items = upsertWorkflowAudits(repoName, files);
        const totalFindings = items.reduce((s, w) => s + (Array.isArray(w.findings) ? w.findings.length : 0), 0);
        const estimatedMonthlySavingsUsd = round2(
          items.reduce((s, w) => s + Number(w.est_monthly_savings_usd || 0), 0)
        );
        return makeJsonResponse(200, { ok: true, items, totalFindings, estimatedMonthlySavingsUsd });
      }

      const wfDeleteMatch = method === 'DELETE' ? apiPath.match(/^\/api\/workflows\/(\d+)$/) : null;
      if (wfDeleteMatch) {
        const res = deleteWorkflow(Number(wfDeleteMatch[1]));
        if (!res.deleted) {
          return makeJsonResponse(404, { ok: false, error: `Workflow #${wfDeleteMatch[1]} not found` });
        }
        return makeJsonResponse(200, { ok: true });
      }

      if (method === 'POST' && apiPath === '/api/import/billing-csv') {
        const body = await parseRequestJson(init, input);
        const csvText = typeof body.csvText === 'string' ? body.csvText : typeof body.csv === 'string' ? body.csv : '';
        if (!csvText.trim()) {
          return makeJsonResponse(400, { ok: false, error: 'Missing non-empty "csvText" field' });
        }
        const filename = String(body.filename || 'billing.csv');
        const repoName = String(body.repoName || body.repo_name || '');
        const parsed = parseBillingCsv(csvText, { filename, repoName, rates: store.settings.rates });
        const result = importJobsBatch({
          sourceType: 'billing_csv',
          filename,
          repoName,
          jobs: parsed.jobs || [],
          rowCount: parsed.rowCount,
        });
        return makeJsonResponse(200, { ok: true, ...result });
      }

      if (method === 'POST' && apiPath === '/api/import/runs-json') {
        const body = await parseRequestJson(init, input);
        const rawInput = body.runsJson ?? body.json ?? body.data ?? (Array.isArray(body) ? body : null);
        if (rawInput === null || rawInput === undefined || (typeof rawInput === 'string' && !rawInput.trim())) {
          return makeJsonResponse(400, { ok: false, error: 'Missing "runsJson" payload' });
        }
        const filename = String(body.filename || 'runs.json');
        const repoName = String(body.repoName || body.repo_name || '');
        const parsed = parseRunsJson(rawInput, { filename, repoName, rates: store.settings.rates });
        const result = importJobsBatch({
          sourceType: 'runs_json',
          filename,
          repoName,
          jobs: parsed.jobs || [],
          rowCount: parsed.rowCount,
        });
        return makeJsonResponse(200, { ok: true, ...result });
      }

      if (method === 'POST' && apiPath === '/api/import/backup') {
        const body = await parseRequestJson(init, input);
        let payload = body;
        if (typeof body.backupJson === 'string') {
          try {
            payload = JSON.parse(body.backupJson);
          } catch {
            return makeJsonResponse(400, { ok: false, error: 'Invalid JSON in "backupJson"' });
          }
        } else if (body.backup && typeof body.backup === 'object') {
          payload = body.backup;
        }
        const restored = restoreFromBackup(payload);
        return makeJsonResponse(200, { ok: true, restored });
      }

      if (method === 'POST' && apiPath === '/api/github/fetch') {
        const body = await parseRequestJson(init, input);
        const token = typeof body.token === 'string' ? body.token : '';
        try {
          const result = await fetchGitHubInBrowser({
            repo: body.repo,
            token,
            maxRuns: body.maxRuns,
          });
          return makeJsonResponse(200, result);
        } catch (err) {
          const status = Number.isInteger(err?.statusCode) ? err.statusCode : 502;
          return makeJsonResponse(status, {
            ok: false,
            error: redactSecret(err?.message || 'GitHub API fetch failed', token),
          });
        }
      }

      if (isRead && apiPath === '/api/jobs') {
        const result = listJobs({
          q: qp.q || '',
          repo: qp.repo || '',
          runner: qp.runner || '',
          flakyOnly: qp.flakyOnly || '',
          limit: qp.limit ? Number(qp.limit) : 200,
        });
        return makeJsonResponse(200, result);
      }

      if (method === 'POST' && apiPath === '/api/demo/load') {
        const body = await parseRequestJson(init, input);
        const result = await loadDemoPreset(String(body.preset || 'saas-team').trim());
        return makeJsonResponse(200, result);
      }

      if (method === 'POST' && apiPath === '/api/demo/reset') {
        resetAll();
        return makeJsonResponse(200, { ok: true });
      }

      if (isRead && apiPath === '/api/simulator') {
        return makeJsonResponse(200, getSimulation(qp));
      }

      if (method === 'POST' && apiPath === '/api/simulator') {
        const body = await parseRequestJson(init, input);
        return makeJsonResponse(200, getSimulation(body));
      }

      if (isRead && apiPath === '/api/settings') {
        return makeJsonResponse(200, {
          rates: { ...store.settings.rates },
          simulator: { ...store.settings.simulator },
          defaults: {
            rates: DEFAULT_RUNNER_RATES,
            simulator: DEFAULT_SIMULATOR_PARAMS,
          },
        });
      }

      if ((method === 'PATCH' || method === 'PUT') && apiPath === '/api/settings') {
        const body = await parseRequestJson(init, input);
        const updated = updateSettings(body);
        return makeJsonResponse(200, { ok: true, ...updated });
      }

      // Export endpoints
      if (isRead && apiPath === '/api/export/report.md') {
        const dashboard = getDashboard();
        const workflows = enrichWorkflowsForExport(listWorkflows());
        const simulation = getSimulation();
        const md = String(
          reportExporter.generateMarkdownAuditReport({ ...dashboard, dashboard, workflows, simulation }, workflows, simulation) || ''
        );
        return makeTextResponse(200, md, 'text/markdown; charset=utf-8', 'actionsdiet-report.md', saveFlag);
      }

      if (isRead && apiPath === '/api/export/jobs.csv') {
        const jobs = [...store.job_runs]
          .sort((a, b) => String(b.started_at || '').localeCompare(String(a.started_at || '')) || b.id - a.id)
          .map(toAnalysisJob);
        let csv = String(reportExporter.generateJobsCsv(jobs) || '');
        if (csv && !csv.startsWith('\uFEFF')) csv = `\uFEFF${csv}`;
        return makeTextResponse(200, csv, 'text/csv; charset=utf-8', 'actionsdiet-jobs.csv', saveFlag);
      }

      if (isRead && apiPath === '/api/export/patches.patch') {
        const workflows = enrichWorkflowsForExport(listWorkflows());
        const bundle = String(reportExporter.generateCombinedPatchBundle(workflows) || '');
        return makeTextResponse(200, bundle, 'text/x-diff; charset=utf-8', 'actionsdiet-patches.patch', saveFlag);
      }

      if (isRead && apiPath === '/api/export/backup.json') {
        const text = JSON.stringify(exportFullBackup(), null, 2);
        return makeTextResponse(200, text, 'application/json; charset=utf-8', 'actionsdiet-backup.json', saveFlag);
      }

      if (isRead && apiPath === '/api/export/ci-gate.yml') {
        const yaml = String(reportExporter.generateCiGateYaml() || '');
        return makeTextResponse(200, yaml, 'text/yaml; charset=utf-8', 'actionsdiet-ci-gate.yml', saveFlag);
      }

      if (isRead && apiPath === '/api/export/results.sarif') {
        const workflows = enrichWorkflowsForExport(listWorkflows());
        const rawSarif =
          typeof reportExporter.generateSarifReport === 'function'
            ? reportExporter.generateSarifReport(workflows)
            : buildFallbackSarif(workflows);
        const sarifText = typeof rawSarif === 'string' ? rawSarif : JSON.stringify(rawSarif, null, 2);
        return makeTextResponse(
          200,
          sarifText,
          'application/sarif+json; charset=utf-8',
          'actionsdiet-results.sarif',
          saveFlag
        );
      }

      return makeJsonResponse(404, { ok: false, error: `Unknown API route: ${method} ${apiPath}` });
    } catch (err) {
      const status = Number.isInteger(err?.statusCode) ? err.statusCode : 500;
      return makeJsonResponse(status, {
        ok: false,
        error: redactSecret(err?.message || 'Client-side engine error'),
      });
    }
  }

  return { handleApiRequest };
}

function extractLocalApiPath(rawUrl, origin) {
  if (typeof rawUrl !== 'string') return null;
  let parsed;
  try {
    parsed = new URL(rawUrl, origin);
  } catch {
    return null;
  }
  if (parsed.origin !== new URL(origin).origin) return null;
  const match = parsed.pathname.match(/(?:^|\/)(api\/.+)$/);
  if (!match) return null;
  return { apiPath: `/${match[1]}`, urlObj: parsed };
}

export function installBrowserBackend() {
  if (typeof window === 'undefined' || window.__ACTIONSDIET_STATIC__ !== true) {
    return false;
  }
  if (window.__ACTIONSDIET_BROWSER_BACKEND_INSTALLED__) {
    return true;
  }

  const nativeFetch = window.fetch.bind(window);
  const backend = createBrowserBackend({
    nativeFetch,
    storage: window.localStorage,
    baseUrl: import.meta.url,
  });

  window.fetch = function actionsDietStaticFetch(input, init = {}) {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
    const method = String(init?.method || (input && typeof input === 'object' ? input.method : '') || 'GET').toUpperCase();
    const matched = extractLocalApiPath(rawUrl, window.location.href);
    if (matched) {
      return backend.handleApiRequest(matched.apiPath, matched.urlObj, method, init, input);
    }
    return nativeFetch(input, init);
  };

  window.__ACTIONSDIET_BROWSER_BACKEND_INSTALLED__ = true;
  return true;
}

// Synchronously install the fetch interceptor before `./app.mjs` evaluates
if (typeof window !== 'undefined' && window.__ACTIONSDIET_STATIC__ === true) {
  installBrowserBackend();
}
