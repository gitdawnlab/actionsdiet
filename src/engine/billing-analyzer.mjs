/**
 * ActionsDiet v1.1.0 — GitHub Actions Billing, Rounding-Tax & Flaky Retry Analyzer
 * Zero external dependencies, browser-safe isomorphic ESM.
 *
 * Exports:
 *   - DEFAULT_RUNNER_RATES
 *   - sanitizeRunnerRates(input)
 *   - classifyRunnerTier(input, fallbackOs)
 *   - buildJobFingerprint(job)
 *   - parseBillingCsv(csvText, options)
 *   - parseRunsJson(input, options)
 *   - analyzeJobRuns(jobs, workflowsOrOptions, maybeOptions)
 */

import { sha256Hex } from './sha256.mjs';

// ---------------------------------------------------------------------------
// 1. 2026 GitHub Actions Runner Rate Table & Tier Classification
// ---------------------------------------------------------------------------

export const DEFAULT_RUNNER_RATES = Object.freeze({
  linux_2c: 0.006,
  linux_4c: 0.012,
  linux_8c: 0.024,
  windows_2c: 0.010,
  macos_3c: 0.062,
  macos_xl: 0.124,
  self_hosted: 0,
});

const TIER_METADATA = Object.freeze({
  linux_2c: Object.freeze({ tier: 'linux_2c', os: 'linux', label: 'Linux 2-core (ubuntu-latest)' }),
  linux_4c: Object.freeze({ tier: 'linux_4c', os: 'linux', label: 'Linux 4-core' }),
  linux_8c: Object.freeze({ tier: 'linux_8c', os: 'linux', label: 'Linux 8-core+' }),
  windows_2c: Object.freeze({ tier: 'windows_2c', os: 'windows', label: 'Windows 2-core (windows-latest)' }),
  macos_3c: Object.freeze({ tier: 'macos_3c', os: 'macos', label: 'macOS 3-core (macos-latest)' }),
  macos_xl: Object.freeze({ tier: 'macos_xl', os: 'macos', label: 'macOS Large / XL (12-core)' }),
  self_hosted: Object.freeze({ tier: 'self_hosted', os: 'linux', label: 'Self-Hosted Runner' }),
});

const RATE_KEY_ALIASES = Object.freeze({
  linux_2c: 'linux_2c',
  linux_2core: 'linux_2c',
  linux: 'linux_2c',
  'ubuntu-latest': 'linux_2c',
  linux_4c: 'linux_4c',
  linux_4core: 'linux_4c',
  linux_8c: 'linux_8c',
  linux_8core: 'linux_8c',
  linux_16c: 'linux_8c',
  linux_16core: 'linux_8c',
  windows_2c: 'windows_2c',
  windows_2core: 'windows_2c',
  windows: 'windows_2c',
  'windows-latest': 'windows_2c',
  macos_3c: 'macos_3c',
  macos_3core: 'macos_3c',
  macos: 'macos_3c',
  'macos-latest': 'macos_3c',
  macos_xl: 'macos_xl',
  macos_large: 'macos_xl',
  macos_12c: 'macos_xl',
  macos_12core: 'macos_xl',
  self_hosted: 'self_hosted',
  'self-hosted': 'self_hosted',
});

const SEVERITY_RANK = Object.freeze({
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
});

const FAILED_CONCLUSIONS = new Set([
  'failure',
  'timed_out',
  'cancelled',
  'canceled',
  'startup_failure',
  'action_required',
]);

// Engineer context-switch + triage overhead added per flaky retry (15 min)
const FLAKY_TRIAGE_OVERHEAD_SECONDS = 900;

function round2(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function round4(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 10000) / 10000;
}

function round6(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1000000) / 1000000;
}

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
    return NaN;
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : NaN;
}

function stripBom(text) {
  if (typeof text !== 'string') return '';
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function extractDateKey(isoOrDate) {
  if (!isoOrDate) return '';
  const raw = String(isoOrDate).trim();
  const isoPrefix = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoPrefix) return isoPrefix[1];
  const ms = Date.parse(raw);
  if (Number.isFinite(ms)) {
    return new Date(ms).toISOString().slice(0, 10);
  }
  return '';
}

function parseIsoMs(value) {
  if (!value) return NaN;
  const ms = Date.parse(String(value).trim());
  return Number.isFinite(ms) ? ms : NaN;
}

/**
 * Sanitize a custom runner rate table against DEFAULT_RUNNER_RATES.
 * Accepts both canonical keys (`linux_2c`, `macos_3c`, ...) and common
 * aliases (`linux_2core`, `macos_3core`, `macos_12core`, ...).
 */
export function sanitizeRunnerRates(input) {
  const result = { ...DEFAULT_RUNNER_RATES };
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return result;
  }

  for (const [rawKey, rawVal] of Object.entries(input)) {
    const canonical = RATE_KEY_ALIASES[String(rawKey).trim().toLowerCase()];
    if (!canonical) continue;
    if (rawVal === null || rawVal === undefined || rawVal === '') continue;
    const n = Number(rawVal);
    if (!Number.isFinite(n) || n < 0) continue;
    result[canonical] = round6(Math.min(100, n));
  }

  return result;
}

function resolveRateForTier(tier, rates) {
  const safeRates = rates && typeof rates === 'object' ? rates : DEFAULT_RUNNER_RATES;
  const direct = toFiniteNumber(safeRates[tier]);
  if (Number.isFinite(direct) && direct >= 0) {
    return direct;
  }
  const canonical = RATE_KEY_ALIASES[String(tier || '').toLowerCase()];
  if (canonical) {
    const mapped = toFiniteNumber(safeRates[canonical]);
    if (Number.isFinite(mapped) && mapped >= 0) {
      return mapped;
    }
  }
  return DEFAULT_RUNNER_RATES[canonical] ?? DEFAULT_RUNNER_RATES.linux_2c;
}

function flattenRunnerInput(input, fallbackOs = '') {
  const parts = [];
  if (Array.isArray(input)) {
    for (const item of input) {
      if (item !== null && item !== undefined && String(item).trim()) {
        parts.push(String(item).trim());
      }
    }
  } else if (input && typeof input === 'object') {
    const fields = [
      input.runnerTier,
      input.runner_tier,
      input.sku,
      input.runnerLabel,
      input.runner_label,
      input.runner,
      input.runnerOs,
      input.runner_os,
      input.os,
    ];
    for (const f of fields) {
      if (f !== null && f !== undefined && String(f).trim()) {
        parts.push(String(f).trim());
      }
    }
    if (Array.isArray(input.labels)) {
      for (const lbl of input.labels) {
        if (lbl !== null && lbl !== undefined && String(lbl).trim()) {
          parts.push(String(lbl).trim());
        }
      }
    }
  } else if (input !== null && input !== undefined && String(input).trim()) {
    parts.push(String(input).trim());
  }

  if (fallbackOs && String(fallbackOs).trim()) {
    parts.push(String(fallbackOs).trim());
  }

  return parts.join(' ').toLowerCase();
}

/**
 * Classify a GitHub Actions runner label, label array, billing SKU, or tier alias
 * into a canonical `{ tier, os, label }` tuple.
 */
export function classifyRunnerTier(input, fallbackOs = '') {
  const text = flattenRunnerInput(input, fallbackOs);

  let os = 'linux';
  if (/mac\s*os|darwin|\bosx\b/.test(text)) {
    os = 'macos';
  } else if (/win(?:dows)?/.test(text)) {
    os = 'windows';
  }

  if (/self[-_\s]?hosted/.test(text)) {
    return { tier: 'self_hosted', os, label: TIER_METADATA.self_hosted.label };
  }

  if (os === 'macos') {
    if (
      /macos[_-]?xl\b|macos[_-]?large\b|macos[_-]?12(?:c|core)?\b|\bx?large\b|12[-_\s]?cores?\b|m1[-_\s]?large|m2[-_\s]?pro/.test(
        text
      )
    ) {
      return { ...TIER_METADATA.macos_xl };
    }
    return { ...TIER_METADATA.macos_3c };
  }

  if (os === 'windows') {
    return { ...TIER_METADATA.windows_2c };
  }

  // Linux tiers: match explicit core counts carefully so versions like ubuntu-24.04 stay linux_2c
  if (
    /linux[_-]?8(?:c|core)?\b|linux[_-]?(?:16|32|64)(?:c|core)?\b|(?:^|[-_\s])(?:8|16|32|64)[-_\s]?cores?\b/.test(
      text
    )
  ) {
    return { ...TIER_METADATA.linux_8c };
  }

  if (/linux[_-]?4(?:c|core)?\b|(?:^|[-_\s])4[-_\s]?cores?\b/.test(text)) {
    return { ...TIER_METADATA.linux_4c };
  }

  return { ...TIER_METADATA.linux_2c };
}

// ---------------------------------------------------------------------------
// 2. Whole-Minute Rounding Math & Deterministic SHA-256 Fingerprints
// ---------------------------------------------------------------------------

function computeRoundingMetrics(durationSeconds, explicitBilledMinutes, conclusion) {
  const cleanConclusion = String(conclusion || 'success').trim().toLowerCase();
  let dur = toFiniteNumber(durationSeconds);
  const hasExplicitDur = Number.isFinite(dur) && dur >= 0;

  let billed = toFiniteNumber(explicitBilledMinutes);
  const hasExplicitBilled = Number.isFinite(billed) && billed >= 0;

  if (!hasExplicitDur) {
    if (hasExplicitBilled) {
      dur = billed * 60;
    } else {
      dur = 0;
    }
  }
  dur = round2(Math.max(0, dur));

  if (cleanConclusion === 'skipped' && dur === 0 && (!hasExplicitBilled || billed === 0)) {
    return { durationSeconds: 0, billedMinutes: 0, roundingWasteSeconds: 0 };
  }

  if (hasExplicitDur && (dur > 0 || !hasExplicitBilled)) {
    billed = Math.max(1, Math.ceil(dur / 60));
  } else if (hasExplicitBilled) {
    billed = billed > 0 ? Math.max(1, Math.ceil(billed)) : 0;
  } else {
    billed = Math.max(1, Math.ceil(dur / 60));
  }

  const waste = round2(Math.max(0, billed * 60 - dur));
  return {
    durationSeconds: dur,
    billedMinutes: billed,
    roundingWasteSeconds: waste,
  };
}

/**
 * Compute a deterministic SHA-256 hex fingerprint for a job execution record
 * so re-importing the same CSV/JSON/API data deduplicates idempotently.
 */
export function buildJobFingerprint(job) {
  const j = job && typeof job === 'object' ? job : {};
  const repoName = String(j.repoName ?? j.repo_name ?? 'local/repo').trim() || 'local/repo';
  const workflowName = String(j.workflowName ?? j.workflow_name ?? 'CI').trim() || 'CI';
  const jobName = String(j.jobName ?? j.job_name ?? j.name ?? 'job').trim() || 'job';
  const classified = classifyRunnerTier(
    j.runnerTier ?? j.runner_tier ?? j.labels ?? j.runner ?? j.runnerOs ?? j.runner_os,
    j.runnerOs ?? j.runner_os ?? ''
  );
  const runAttempt = Math.max(1, Math.floor(Number(j.runAttempt ?? j.run_attempt ?? 1) || 1));
  const commitSha = String(j.commitSha ?? j.commit_sha ?? j.head_sha ?? '').trim();
  const startedAt = String(j.startedAt ?? j.started_at ?? '').trim();
  const completedAt = String(j.completedAt ?? j.completed_at ?? '').trim();
  const conclusion = String(j.conclusion ?? 'success').trim().toLowerCase() || 'success';

  let dur = toFiniteNumber(j.durationSeconds ?? j.duration_seconds);
  if (!Number.isFinite(dur) || dur < 0) {
    const startMs = parseIsoMs(startedAt);
    const endMs = parseIsoMs(completedAt);
    dur = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs ? (endMs - startMs) / 1000 : NaN;
  }
  const metrics = computeRoundingMetrics(
    dur,
    j.billedMinutes ?? j.billed_minutes,
    conclusion
  );

  const payload = [
    repoName,
    workflowName,
    jobName,
    classified.tier,
    String(runAttempt),
    commitSha,
    startedAt,
    completedAt,
    metrics.durationSeconds.toFixed(2),
    String(metrics.billedMinutes),
    conclusion,
  ].join('|');

  return sha256Hex(payload);
}

function buildNormalizedJobRecord(raw, { defaultRepo = 'local/repo', rates = DEFAULT_RUNNER_RATES, unitPriceOverride = null } = {}) {
  const safeRates = sanitizeRunnerRates(rates);
  const repoName = String(raw.repoName ?? raw.repo_name ?? defaultRepo ?? 'local/repo').trim() || 'local/repo';
  const workflowName = String(raw.workflowName ?? raw.workflow_name ?? 'CI').trim() || 'CI';
  const jobName = String(raw.jobName ?? raw.job_name ?? raw.name ?? 'job').trim() || 'job';

  const rawRunnerInput =
    raw.runnerTier ?? raw.runner_tier ?? raw.labels ?? raw.sku ?? raw.runnerLabel ?? raw.runner_label ?? raw.runner ?? raw.runnerOs ?? raw.runner_os;
  const classified = classifyRunnerTier(rawRunnerInput, raw.runnerOs ?? raw.runner_os ?? '');

  const status = String(raw.status ?? 'completed').trim().toLowerCase() || 'completed';
  const conclusion = String(raw.conclusion ?? 'success').trim().toLowerCase() || 'success';
  const runAttempt = Math.max(1, Math.floor(Number(raw.runAttempt ?? raw.run_attempt ?? 1) || 1));
  const commitSha = String(raw.commitSha ?? raw.commit_sha ?? raw.head_sha ?? '').trim();
  const startedAt = String(raw.startedAt ?? raw.started_at ?? '').trim();
  const completedAt = String(raw.completedAt ?? raw.completed_at ?? '').trim();
  const runId = raw.runId ?? raw.run_id ?? null;

  let durationSecondsInput = toFiniteNumber(raw.durationSeconds ?? raw.duration_seconds);
  if (!Number.isFinite(durationSecondsInput) || durationSecondsInput < 0) {
    const startMs = parseIsoMs(startedAt);
    const endMs = parseIsoMs(completedAt);
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
      durationSecondsInput = (endMs - startMs) / 1000;
    } else {
      durationSecondsInput = NaN;
    }
  }

  const { durationSeconds, billedMinutes, roundingWasteSeconds } = computeRoundingMetrics(
    durationSecondsInput,
    raw.billedMinutes ?? raw.billed_minutes,
    conclusion
  );

  const overrideRate = toFiniteNumber(unitPriceOverride);
  const unitRate =
    Number.isFinite(overrideRate) && overrideRate >= 0
      ? overrideRate
      : resolveRateForTier(classified.tier, safeRates);
  const estimatedCostUsd = round4(billedMinutes * unitRate);

  const rawFlaky = raw.isFlakyRetry ?? raw.is_flaky_retry;
  const isFlakyRetry =
    rawFlaky === true || rawFlaky === 1 || rawFlaky === '1' || rawFlaky === 'true' || runAttempt > 1;

  const record = {
    fingerprint: '',
    runId,
    run_id: runId,
    repoName,
    repo_name: repoName,
    workflowName,
    workflow_name: workflowName,
    jobName,
    job_name: jobName,
    runnerOs: classified.os,
    runner_os: classified.os,
    runnerTier: classified.tier,
    runner_tier: classified.tier,
    status,
    conclusion,
    runAttempt,
    run_attempt: runAttempt,
    commitSha,
    commit_sha: commitSha,
    startedAt,
    started_at: startedAt,
    completedAt,
    completed_at: completedAt,
    durationSeconds,
    duration_seconds: durationSeconds,
    billedMinutes,
    billed_minutes: billedMinutes,
    roundingWasteSeconds,
    rounding_waste_seconds: roundingWasteSeconds,
    estimatedCostUsd,
    estimated_cost_usd: estimatedCostUsd,
    isFlakyRetry,
    is_flaky_retry: isFlakyRetry,
  };

  record.fingerprint = String(raw.fingerprint || '').trim() || buildJobFingerprint(record);
  return record;
}

function tagCommitFlakyRetries(jobs) {
  const byCommitJob = new Map();
  for (const job of jobs) {
    if (!job.commitSha) continue;
    const key = `${job.repoName}|${job.workflowName}|${job.jobName}|${job.commitSha}`;
    let group = byCommitJob.get(key);
    if (!group) {
      group = [];
      byCommitJob.set(key, group);
    }
    group.push(job);
  }

  for (const group of byCommitJob.values()) {
    const hasFailure = group.some((j) => FAILED_CONCLUSIONS.has(j.conclusion));
    const hasSuccess = group.some((j) => j.conclusion === 'success');
    if (hasFailure && hasSuccess) {
      for (const j of group) {
        if (FAILED_CONCLUSIONS.has(j.conclusion) || j.runAttempt > 1) {
          j.isFlakyRetry = true;
          j.is_flaky_retry = true;
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 3. RFC 4180 CSV Parser + GitHub Actions Billing CSV Ingestion
// ---------------------------------------------------------------------------

function parseRfc4180Rows(csvText) {
  const text = stripBom(csvText);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      if (field.length === 0) {
        inQuotes = true;
      } else {
        field += ch;
      }
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      if (text[i + 1] === '\n') i += 1;
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => String(cell).trim() !== ''));
}

function normalizeHeaderKey(rawHeader) {
  return String(rawHeader || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function pickColumn(rowMap, candidates) {
  for (const key of candidates) {
    if (rowMap[key] !== undefined && String(rowMap[key]).trim() !== '') {
      return String(rowMap[key]).trim();
    }
  }
  return '';
}

function cleanWorkflowLabel(rawWorkflow) {
  const s = String(rawWorkflow || '').trim();
  if (!s) return 'CI';
  return s;
}

/**
 * Parse a GitHub Actions Billing CSV (RFC 4180 + UTF-8 BOM) or job-level CSV
 * into normalized job records compatible with `db.importJobsBatch` and `analyzeJobRuns`.
 */
export function parseBillingCsv(csvText, options = {}) {
  if (typeof csvText !== 'string') {
    const err = new Error('Billing CSV input must be a string');
    err.statusCode = 400;
    throw err;
  }

  const cleaned = stripBom(csvText).trim();
  if (!cleaned) {
    return { jobs: [], rowCount: 0, skippedRows: 0, warnings: [] };
  }

  const rows = parseRfc4180Rows(cleaned);
  if (rows.length === 0) {
    return { jobs: [], rowCount: 0, skippedRows: 0, warnings: [] };
  }

  const headers = rows[0].map(normalizeHeaderKey);
  const headerSet = new Set(headers);
  const recognizedHeaders = [
    'date',
    'usage_date',
    'started_at',
    'sku',
    'quantity',
    'minutes',
    'billed_minutes',
    'duration_seconds',
    'duration',
    'product',
    'actions_workflow',
    'workflow_name',
    'job_name',
    'runner',
    'runner_tier',
  ];
  const hasRecognized = recognizedHeaders.some((h) => headerSet.has(h));
  if (!hasRecognized) {
    const err = new Error('Unrecognized billing CSV headers: expected GitHub Actions billing or job telemetry columns');
    err.statusCode = 400;
    throw err;
  }

  const safeRates = sanitizeRunnerRates(options.rates || DEFAULT_RUNNER_RATES);
  const fallbackRepo = String(options.repoName || options.repo_name || 'local/repo').trim() || 'local/repo';
  const hasCustomRates = Boolean(options.rates && typeof options.rates === 'object');

  const jobs = [];
  const warnings = [];
  let skippedRows = 0;

  for (let i = 1; i < rows.length; i += 1) {
    const cols = rows[i];
    const rowMap = {};
    for (let c = 0; c < headers.length; c += 1) {
      rowMap[headers[c]] = cols[c] !== undefined ? cols[c] : '';
    }

    const product = pickColumn(rowMap, ['product', 'service']);
    if (product && !/actions/i.test(product)) {
      skippedRows += 1;
      continue;
    }

    const unitType = pickColumn(rowMap, ['unit_type', 'unit']);
    if (unitType && !/min|sec/i.test(unitType)) {
      skippedRows += 1;
      continue;
    }

    const rawDate = pickColumn(rowMap, ['started_at', 'start_time', 'date', 'usage_date', 'timestamp', 'day']);
    const rawCompleted = pickColumn(rowMap, ['completed_at', 'end_time']);
    const sku = pickColumn(rowMap, ['sku', 'runner_tier', 'runner_label', 'runner', 'machine', 'runner_os', 'os']);
    const repoName =
      pickColumn(rowMap, ['repository_slug', 'repo_name', 'repository', 'repo', 'owner']) || fallbackRepo;
    const workflowName = cleanWorkflowLabel(
      pickColumn(rowMap, ['actions_workflow', 'workflow_name', 'workflow']) || 'Actions Billing'
    );
    const jobName =
      pickColumn(rowMap, ['job_name', 'job', 'notes', 'description']) || sku || 'billed-usage';
    const conclusion = (pickColumn(rowMap, ['conclusion', 'status']) || 'success').toLowerCase();
    const runAttempt = Math.max(1, Math.floor(Number(pickColumn(rowMap, ['run_attempt', 'attempt']) || 1) || 1));
    const commitSha = pickColumn(rowMap, ['commit_sha', 'head_sha', 'sha']);

    const rawDurSec = pickColumn(rowMap, ['duration_seconds', 'actual_seconds', 'seconds', 'duration']);
    const rawQty = pickColumn(rowMap, ['quantity', 'billed_minutes', 'billable_minutes', 'minutes', 'usage']);
    const rawPrice = pickColumn(rowMap, ['price_per_unit', 'unit_price', 'rate', 'price']);

    let durationSeconds = NaN;
    let billedMinutes = NaN;

    if (rawDurSec !== '') {
      const parsedSec = Number(rawDurSec);
      if (Number.isFinite(parsedSec) && parsedSec >= 0) {
        durationSeconds = parsedSec;
      }
    }

    if (rawQty !== '') {
      const parsedQty = Number(rawQty);
      if (Number.isFinite(parsedQty) && parsedQty >= 0) {
        if (/sec/i.test(unitType)) {
          durationSeconds = parsedQty;
        } else {
          billedMinutes = parsedQty;
          if (!Number.isFinite(durationSeconds)) {
            durationSeconds = round2(parsedQty * 60);
          }
        }
      }
    }

    if (!Number.isFinite(durationSeconds) && rawDate && rawCompleted) {
      const sMs = parseIsoMs(rawDate);
      const eMs = parseIsoMs(rawCompleted);
      if (Number.isFinite(sMs) && Number.isFinite(eMs) && eMs >= sMs) {
        durationSeconds = (eMs - sMs) / 1000;
      }
    }

    if ((!Number.isFinite(durationSeconds) || durationSeconds <= 0) && (!Number.isFinite(billedMinutes) || billedMinutes <= 0)) {
      skippedRows += 1;
      continue;
    }

    let startedAt = rawDate;
    if (rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      startedAt = `${rawDate}T00:00:00.000Z`;
    }

    let completedAt = rawCompleted;
    if (!completedAt && startedAt) {
      const sMs = parseIsoMs(startedAt);
      if (Number.isFinite(sMs)) {
        const durSecForEnd = Number.isFinite(durationSeconds) ? durationSeconds : Math.max(0, Number(billedMinutes || 0) * 60);
        completedAt = new Date(sMs + Math.round(durSecForEnd * 1000)).toISOString();
      }
    }

    const csvPrice = rawPrice !== '' ? Number(rawPrice) : NaN;
    const unitPriceOverride =
      !hasCustomRates && Number.isFinite(csvPrice) && csvPrice >= 0 ? csvPrice : null;

    const job = buildNormalizedJobRecord(
      {
        repoName,
        workflowName,
        jobName,
        runnerTier: sku || 'ubuntu-latest',
        status: 'completed',
        conclusion,
        runAttempt,
        commitSha,
        startedAt,
        completedAt,
        durationSeconds: Number.isFinite(durationSeconds) ? durationSeconds : undefined,
        billedMinutes: Number.isFinite(billedMinutes) ? billedMinutes : undefined,
      },
      { defaultRepo: fallbackRepo, rates: safeRates, unitPriceOverride }
    );

    jobs.push(job);
  }

  tagCommitFlakyRetries(jobs);

  return {
    jobs,
    rowCount: rows.length - 1,
    skippedRows,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// 4. GitHub Actions Runs / Jobs JSON Parser
// ---------------------------------------------------------------------------

function extractRawJobItems(parsed) {
  if (Array.isArray(parsed)) {
    return { items: parsed, metaRepo: '', metaPeriodDays: null };
  }

  if (!parsed || typeof parsed !== 'object') {
    const err = new Error('Runs JSON payload must be an object or array of jobs');
    err.statusCode = 400;
    throw err;
  }

  const metaRepo = String(
    parsed.repo_name || parsed.repoName || parsed.repository?.full_name || ''
  ).trim();
  const rawMetaPeriod = toFiniteNumber(parsed.period_days ?? parsed.periodDays);
  const metaPeriodDays = Number.isFinite(rawMetaPeriod) && rawMetaPeriod > 0 ? rawMetaPeriod : null;

  if (Array.isArray(parsed.jobs)) {
    return { items: parsed.jobs, metaRepo, metaPeriodDays };
  }

  if (Array.isArray(parsed.workflow_runs)) {
    const flattened = [];
    for (const run of parsed.workflow_runs) {
      if (!run || typeof run !== 'object') continue;
      const runRepo = String(run.repo_name || run.repoName || run.repository?.full_name || metaRepo).trim();
      const runWorkflow = String(run.workflow_name || run.workflowName || run.name || 'CI').trim();
      const runSha = String(run.head_sha || run.commit_sha || run.commitSha || '').trim();
      const runAttempt = Number(run.run_attempt || run.runAttempt || 1) || 1;

      if (Array.isArray(run.jobs) && run.jobs.length > 0) {
        for (const childJob of run.jobs) {
          if (!childJob || typeof childJob !== 'object') continue;
          flattened.push({
            ...childJob,
            run_id: childJob.run_id ?? run.id,
            repo_name: childJob.repo_name || childJob.repoName || runRepo,
            workflow_name: childJob.workflow_name || childJob.workflowName || runWorkflow,
            commit_sha: childJob.commit_sha || childJob.commitSha || childJob.head_sha || runSha,
            run_attempt: childJob.run_attempt ?? childJob.runAttempt ?? runAttempt,
          });
        }
      } else {
        flattened.push({
          id: run.id,
          run_id: run.id,
          repo_name: runRepo,
          workflow_name: runWorkflow,
          job_name: run.name || runWorkflow,
          status: run.status || 'completed',
          conclusion: run.conclusion || 'success',
          run_attempt: runAttempt,
          commit_sha: runSha,
          started_at: run.run_started_at || run.created_at || '',
          completed_at: run.updated_at || '',
        });
      }
    }
    return { items: flattened, metaRepo, metaPeriodDays };
  }

  if (Array.isArray(parsed.runs)) {
    return { items: parsed.runs, metaRepo, metaPeriodDays };
  }

  if (Array.isArray(parsed.items)) {
    return { items: parsed.items, metaRepo, metaPeriodDays };
  }

  const err = new Error('Runs JSON payload must contain a "jobs", "workflow_runs", "runs", or "items" array');
  err.statusCode = 400;
  throw err;
}

/**
 * Parse a GitHub Actions runs/jobs JSON payload (string, object, or array)
 * into normalized job records with exact rounding math and SHA-256 fingerprints.
 */
export function parseRunsJson(input, options = {}) {
  let parsed = input;
  if (typeof input === 'string') {
    const cleaned = stripBom(input).trim();
    if (!cleaned) {
      return { jobs: [], rowCount: 0, repoName: options.repoName || '', periodDays: null };
    }
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      const err = new Error('Invalid JSON in runs payload');
      err.statusCode = 400;
      throw err;
    }
  }

  const { items, metaRepo, metaPeriodDays } = extractRawJobItems(parsed);
  const safeRates = sanitizeRunnerRates(options.rates || DEFAULT_RUNNER_RATES);
  const defaultRepo = String(options.repoName || options.repo_name || metaRepo || 'local/repo').trim() || 'local/repo';

  const jobs = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const itemRepo = String(
      raw.repoName || raw.repo_name || raw.repository?.full_name || defaultRepo
    ).trim();
    const itemWorkflow = String(raw.workflowName || raw.workflow_name || 'CI').trim();
    const itemJobName = String(raw.jobName || raw.job_name || raw.name || 'job').trim();

    const job = buildNormalizedJobRecord(
      {
        ...raw,
        repoName: itemRepo,
        workflowName: itemWorkflow,
        jobName: itemJobName,
        commitSha: raw.commitSha ?? raw.commit_sha ?? raw.head_sha ?? '',
        startedAt: raw.startedAt ?? raw.started_at ?? raw.run_started_at ?? '',
        completedAt: raw.completedAt ?? raw.completed_at ?? raw.updated_at ?? '',
      },
      { defaultRepo, rates: safeRates }
    );
    jobs.push(job);
  }

  tagCommitFlakyRetries(jobs);

  return {
    jobs,
    rowCount: items.length,
    repoName: defaultRepo,
    periodDays: metaPeriodDays,
  };
}

// ---------------------------------------------------------------------------
// 5. Core Analytics Pipeline: analyzeJobRuns
// ---------------------------------------------------------------------------

function resolveAnalyzeArgs(arg2, arg3) {
  let workflows = [];
  let options = {};

  if (Array.isArray(arg2)) {
    workflows = arg2;
    options = arg3 && typeof arg3 === 'object' && !Array.isArray(arg3) ? arg3 : {};
  } else if (arg2 && typeof arg2 === 'object') {
    options = arg2;
    if (Array.isArray(arg3)) {
      workflows = arg3;
    } else if (Array.isArray(arg2.workflows)) {
      workflows = arg2.workflows;
    }
  } else if (Array.isArray(arg3)) {
    workflows = arg3;
  }

  let rates;
  if (options.rates && typeof options.rates === 'object') {
    rates = sanitizeRunnerRates(options.rates);
  } else {
    const hasDirectRateKey = Object.keys(options).some(
      (k) => RATE_KEY_ALIASES[String(k).toLowerCase()] !== undefined
    );
    rates = hasDirectRateKey ? sanitizeRunnerRates(options) : sanitizeRunnerRates(DEFAULT_RUNNER_RATES);
  }

  const rawPeriodDays = toFiniteNumber(options.periodDays ?? options.period_days);
  const periodDays = Number.isFinite(rawPeriodDays) && rawPeriodDays > 0 ? rawPeriodDays : null;

  return { workflows, rates, periodDays };
}

function aggregateWorkflowFindings(workflows) {
  const allFindings = [];
  let criticalFindings = 0;
  let highFindings = 0;
  let estimatedYamlSavingsUsd = 0;

  for (const wf of workflows) {
    if (!wf || typeof wf !== 'object') continue;
    const wfSavings = Number(
      wf.est_monthly_savings_usd ?? wf.estMonthlySavingsUsd ?? wf.estimatedMonthlySavingsUsd ?? 0
    );
    if (Number.isFinite(wfSavings) && wfSavings > 0) {
      estimatedYamlSavingsUsd += wfSavings;
    }

    const list = Array.isArray(wf.findings) ? wf.findings : [];
    for (const f of list) {
      if (!f || typeof f !== 'object') continue;
      const severity = String(f.severity || 'medium').toLowerCase();
      if (severity === 'critical') criticalFindings += 1;
      if (severity === 'high') highFindings += 1;

      const findingSave = Number(
        f.estMonthlySavingsUsd ?? f.estimatedMonthlySavingsUsd ?? f.est_monthly_savings_usd ?? 0
      );

      allFindings.push({
        workflowId: wf.id ?? null,
        repoName: String(wf.repo_name ?? wf.repoName ?? 'local/workspace'),
        path: String(wf.path ?? wf.filename ?? ''),
        ruleId: String(f.ruleId ?? f.rule_id ?? 'AD000'),
        severity,
        category: String(f.category || 'cost'),
        line: Number(f.line || 1),
        jobId: f.jobId ?? null,
        title: String(f.title || f.titleEn || f.titleZh || f.ruleId || 'Workflow finding'),
        titleEn: String(f.titleEn || f.title || ''),
        titleZh: String(f.titleZh || f.title || ''),
        message: String(f.message || f.messageEn || f.messageZh || ''),
        messageEn: String(f.messageEn || f.message || ''),
        messageZh: String(f.messageZh || f.message || ''),
        fixHintEn: String(f.fixHintEn || ''),
        fixHintZh: String(f.fixHintZh || ''),
        autoFixable: Boolean(f.autoFixable),
        estMonthlySavingsUsd: round2(Number.isFinite(findingSave) ? Math.max(0, findingSave) : 0),
      });
    }
  }

  allFindings.sort((a, b) => {
    const rankDiff = (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0);
    if (rankDiff !== 0) return rankDiff;
    return b.estMonthlySavingsUsd - a.estMonthlySavingsUsd;
  });

  return {
    workflowCount: workflows.length,
    criticalFindings,
    highFindings,
    totalFindings: allFindings.length,
    estimatedYamlSavingsUsd: round2(estimatedYamlSavingsUsd),
    topFindings: allFindings.slice(0, 20),
  };
}

/**
 * Analyze normalized or raw job runs and optional audited workflows.
 *
 * Supports both calling conventions:
 *   - analyzeJobRuns(jobs, workflows, { rates, periodDays })
 *   - analyzeJobRuns(jobs, { rates, workflows, periodDays })
 *
 * Returns `{ summary, dailyTrend, runnerBreakdown, topRoundingOffenders, topFlakyJobs, topFindings }`.
 */
export function analyzeJobRuns(jobsInput = [], arg2 = [], arg3 = {}) {
  const { workflows, rates, periodDays } = resolveAnalyzeArgs(arg2, arg3);
  const rawJobs = Array.isArray(jobsInput) ? jobsInput : [];

  const normalizedJobs = [];
  for (const raw of rawJobs) {
    if (!raw || typeof raw !== 'object') continue;
    normalizedJobs.push(buildNormalizedJobRecord(raw, { rates }));
  }

  // Determine effective period multiplier (exact 1x for <=30d datasets unless periodDays is explicitly set)
  const validDates = [];
  for (const job of normalizedJobs) {
    const dk = extractDateKey(job.startedAt) || extractDateKey(job.completedAt);
    if (dk) validDates.push(dk);
  }
  validDates.sort();

  let effectivePeriodDays = 30;
  if (periodDays !== null) {
    effectivePeriodDays = periodDays;
  } else if (validDates.length >= 2) {
    const minMs = Date.parse(`${validDates[0]}T00:00:00.000Z`);
    const maxMs = Date.parse(`${validDates[validDates.length - 1]}T00:00:00.000Z`);
    if (Number.isFinite(minMs) && Number.isFinite(maxMs) && maxMs >= minMs) {
      const spanDays = Math.round((maxMs - minMs) / 86400_000) + 1;
      if (spanDays > 30) {
        effectivePeriodDays = spanDays;
      }
    }
  }
  const monthlyScale = 30 / Math.max(1, effectivePeriodDays);

  // Identify flaky wasted executions without double-counting paired fail + recovery runs
  const commitJobGroups = new Map();
  for (let idx = 0; idx < normalizedJobs.length; idx += 1) {
    const job = normalizedJobs[idx];
    if (!job.commitSha) continue;
    const key = `${job.repoName}|${job.workflowName}|${job.jobName}|${job.commitSha}`;
    let group = commitJobGroups.get(key);
    if (!group) {
      group = [];
      commitJobGroups.set(key, group);
    }
    group.push(idx);
  }

  const flakyWastedIndices = new Set();
  const coveredGroupIndices = new Set();

  for (const indices of commitJobGroups.values()) {
    const failedIdxs = indices.filter((i) => FAILED_CONCLUSIONS.has(normalizedJobs[i].conclusion));
    const successIdxs = indices.filter((i) => normalizedJobs[i].conclusion === 'success');
    if (failedIdxs.length > 0 && successIdxs.length > 0) {
      for (const i of indices) coveredGroupIndices.add(i);
      for (const i of failedIdxs) flakyWastedIndices.add(i);
    }
  }

  for (let idx = 0; idx < normalizedJobs.length; idx += 1) {
    if (coveredGroupIndices.has(idx)) continue;
    const job = normalizedJobs[idx];
    if (job.runAttempt > 1 || job.isFlakyRetry) {
      flakyWastedIndices.add(idx);
    }
  }

  // Accumulators
  const runKeys = new Set();
  const dailyMap = new Map();
  const runnerMap = new Map();
  const roundingGroupMap = new Map();
  const flakyGroupMap = new Map();

  let totalDurationSeconds = 0;
  let totalBilledMinutes = 0;
  let totalRoundingWasteSeconds = 0;
  let totalRawCostUsd = 0;
  let totalRawRoundingTaxUsd = 0;

  let flakyRetryCount = 0;
  let flakyWasteMinutes = 0;
  let flakyWasteRawUsd = 0;
  let flakyWasteActualSeconds = 0;

  const fallbackDate = validDates[0] || new Date().toISOString().slice(0, 10);

  for (let idx = 0; idx < normalizedJobs.length; idx += 1) {
    const job = normalizedJobs[idx];
    const rate = resolveRateForTier(job.runnerTier, rates);
    const jobCostUsd = job.billedMinutes * rate;
    const jobRoundingTaxUsd = (job.roundingWasteSeconds / 60) * rate;
    const dateKey = extractDateKey(job.startedAt) || extractDateKey(job.completedAt) || fallbackDate;

    // Distinct workflow run key
    if (job.runId !== null && job.runId !== undefined && String(job.runId).trim() !== '') {
      runKeys.add(`${job.repoName}|${job.workflowName}|run:${job.runId}`);
    } else if (job.commitSha) {
      runKeys.add(`${job.repoName}|${job.workflowName}|sha:${job.commitSha}|att:${job.runAttempt}`);
    } else {
      runKeys.add(`${job.repoName}|${job.workflowName}|row:${dateKey}|${idx}`);
    }

    totalDurationSeconds += job.durationSeconds;
    totalBilledMinutes += job.billedMinutes;
    totalRoundingWasteSeconds += job.roundingWasteSeconds;
    totalRawCostUsd += jobCostUsd;
    totalRawRoundingTaxUsd += jobRoundingTaxUsd;

    // Daily trend bucket
    let day = dailyMap.get(dateKey);
    if (!day) {
      day = {
        date: dateKey,
        actualSeconds: 0,
        billedMinutes: 0,
        roundingWasteSeconds: 0,
        costUsd: 0,
        jobCount: 0,
      };
      dailyMap.set(dateKey, day);
    }
    day.actualSeconds += job.durationSeconds;
    day.billedMinutes += job.billedMinutes;
    day.roundingWasteSeconds += job.roundingWasteSeconds;
    day.costUsd += jobCostUsd;
    day.jobCount += 1;

    // Runner tier breakdown bucket
    let tierBucket = runnerMap.get(job.runnerTier);
    if (!tierBucket) {
      const meta = TIER_METADATA[job.runnerTier] || {
        tier: job.runnerTier,
        os: job.runnerOs,
        label: job.runnerTier,
      };
      tierBucket = {
        tier: meta.tier,
        os: job.runnerTier === 'self_hosted' ? job.runnerOs : meta.os,
        label: meta.label,
        jobs: 0,
        actualSeconds: 0,
        billedMinutes: 0,
        costUsd: 0,
      };
      runnerMap.set(job.runnerTier, tierBucket);
    }
    tierBucket.jobs += 1;
    tierBucket.actualSeconds += job.durationSeconds;
    tierBucket.billedMinutes += job.billedMinutes;
    tierBucket.costUsd += jobCostUsd;

    // Rounding offender bucket
    const roundKey = `${job.repoName}|${job.workflowName}|${job.jobName}|${job.runnerTier}`;
    let roundBucket = roundingGroupMap.get(roundKey);
    if (!roundBucket) {
      roundBucket = {
        repoName: job.repoName,
        workflowName: job.workflowName,
        jobName: job.jobName,
        runnerTier: job.runnerTier,
        runs: 0,
        totalSeconds: 0,
        totalBilledMinutes: 0,
        totalWasteSeconds: 0,
        rawRoundingTaxUsd: 0,
      };
      roundingGroupMap.set(roundKey, roundBucket);
    }
    roundBucket.runs += 1;
    roundBucket.totalSeconds += job.durationSeconds;
    roundBucket.totalBilledMinutes += job.billedMinutes;
    roundBucket.totalWasteSeconds += job.roundingWasteSeconds;
    roundBucket.rawRoundingTaxUsd += jobRoundingTaxUsd;

    // Flaky job bucket (track totalRuns across every execution of this job)
    const flakyKey = `${job.repoName}|${job.workflowName}|${job.jobName}`;
    let flakyBucket = flakyGroupMap.get(flakyKey);
    if (!flakyBucket) {
      flakyBucket = {
        repoName: job.repoName,
        workflowName: job.workflowName,
        jobName: job.jobName,
        flakyRetries: 0,
        totalRuns: 0,
        wasteMinutes: 0,
        wasteRawUsd: 0,
        wasteActualSeconds: 0,
      };
      flakyGroupMap.set(flakyKey, flakyBucket);
    }
    flakyBucket.totalRuns += 1;

    if (flakyWastedIndices.has(idx)) {
      flakyRetryCount += 1;
      flakyWasteMinutes += job.billedMinutes;
      flakyWasteRawUsd += jobCostUsd;
      flakyWasteActualSeconds += job.durationSeconds;

      flakyBucket.flakyRetries += 1;
      flakyBucket.wasteMinutes += job.billedMinutes;
      flakyBucket.wasteRawUsd += jobCostUsd;
      flakyBucket.wasteActualSeconds += job.durationSeconds;
    }
  }

  // Format dailyTrend sorted chronologically ascending
  const dailyTrend = Array.from(dailyMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => ({
      date: d.date,
      actualMinutes: round2(d.actualSeconds / 60),
      billedMinutes: round2(d.billedMinutes),
      roundingWasteMinutes: round2(d.roundingWasteSeconds / 60),
      costUsd: round2(d.costUsd),
      jobCount: d.jobCount,
    }));

  // Format runnerBreakdown sorted by cost descending
  const runnerBreakdown = Array.from(runnerMap.values())
    .map((r) => {
      const shareBase =
        totalRawCostUsd > 0
          ? (r.costUsd / totalRawCostUsd) * 100
          : totalBilledMinutes > 0
            ? (r.billedMinutes / totalBilledMinutes) * 100
            : 0;
      return {
        tier: r.tier,
        os: r.os,
        label: r.label,
        jobs: r.jobs,
        actualMinutes: round2(r.actualSeconds / 60),
        billedMinutes: round2(r.billedMinutes),
        costUsd: round2(r.costUsd * monthlyScale),
        sharePct: round2(shareBase),
      };
    })
    .sort((a, b) => b.costUsd - a.costUsd || b.billedMinutes - a.billedMinutes);

  // Format topRoundingOffenders (only positive rounding waste)
  const topRoundingOffenders = Array.from(roundingGroupMap.values())
    .filter((g) => g.totalWasteSeconds > 0 && g.runs > 0)
    .map((g) => {
      const totalBilledSec = g.totalBilledMinutes * 60;
      const roundingWastePct = totalBilledSec > 0 ? (g.totalWasteSeconds / totalBilledSec) * 100 : 0;
      return {
        repoName: g.repoName,
        workflowName: g.workflowName,
        jobName: g.jobName,
        runnerTier: g.runnerTier,
        runs: g.runs,
        avgSeconds: round2(g.totalSeconds / g.runs),
        avgBilledMinutes: round2(g.totalBilledMinutes / g.runs),
        roundingWastePct: round2(roundingWastePct),
        monthlyRoundingTaxUsd: round2(g.rawRoundingTaxUsd * monthlyScale),
      };
    })
    .sort(
      (a, b) =>
        b.monthlyRoundingTaxUsd - a.monthlyRoundingTaxUsd ||
        b.roundingWastePct - a.roundingWastePct ||
        b.runs - a.runs
    )
    .slice(0, 25);

  // Format topFlakyJobs (only jobs with >= 1 flaky retry)
  const topFlakyJobs = Array.from(flakyGroupMap.values())
    .filter((g) => g.flakyRetries > 0)
    .map((g) => {
      const devHoursLost =
        ((g.wasteActualSeconds + g.flakyRetries * FLAKY_TRIAGE_OVERHEAD_SECONDS) / 3600) * monthlyScale;
      const flakyRatePct = g.totalRuns > 0 ? Math.min(100, (g.flakyRetries / g.totalRuns) * 100) : 0;
      return {
        repoName: g.repoName,
        workflowName: g.workflowName,
        jobName: g.jobName,
        flakyRetries: g.flakyRetries,
        totalRuns: g.totalRuns,
        flakyRatePct: round2(flakyRatePct),
        wasteMinutes: round2(g.wasteMinutes),
        wasteUsd: round2(g.wasteRawUsd * monthlyScale),
        devHoursLost: round2(devHoursLost),
      };
    })
    .sort((a, b) => b.wasteUsd - a.wasteUsd || b.flakyRetries - a.flakyRetries || b.flakyRatePct - a.flakyRatePct)
    .slice(0, 25);

  // Workflow findings aggregation
  const wfStats = aggregateWorkflowFindings(workflows);

  const totalMonthlyCostUsd = round2(totalRawCostUsd * monthlyScale);
  const roundingTaxUsd = round2(totalRawRoundingTaxUsd * monthlyScale);
  const roundingTaxPct = totalMonthlyCostUsd > 0 ? round2((roundingTaxUsd / totalMonthlyCostUsd) * 100) : 0;
  const flakyWasteUsd = round2(flakyWasteRawUsd * monthlyScale);
  const flakyDevHoursLost =
    flakyRetryCount > 0
      ? round2(((flakyWasteActualSeconds + flakyRetryCount * FLAKY_TRIAGE_OVERHEAD_SECONDS) / 3600) * monthlyScale)
      : 0;

  const staticYamlProjectionUsd = wfStats.estimatedYamlSavingsUsd;
  let estimatedYamlSavingsUsd = staticYamlProjectionUsd;
  let totalRecoverableMonthlyUsd = round2(
    roundingTaxUsd + flakyWasteUsd + estimatedYamlSavingsUsd
  );

  // Calibrate savings against real observed CI spend so recoverable savings
  // never exceed 85% of actual monthly spend when job telemetry is present.
  if (totalMonthlyCostUsd > 0) {
    const maxRecoverableMonthlyUsd = round2(totalMonthlyCostUsd * 0.85);
    const observedWasteUsd = Math.min(
      maxRecoverableMonthlyUsd,
      round2(roundingTaxUsd + flakyWasteUsd)
    );
    const yamlHeadroomUsd = round2(Math.max(0, maxRecoverableMonthlyUsd - observedWasteUsd));
    estimatedYamlSavingsUsd = round2(Math.min(staticYamlProjectionUsd, yamlHeadroomUsd));
    totalRecoverableMonthlyUsd = round2(
      Math.min(maxRecoverableMonthlyUsd, observedWasteUsd + estimatedYamlSavingsUsd)
    );
  }
  const totalRecoverableAnnualUsd = round2(totalRecoverableMonthlyUsd * 12);

  const summary = {
    totalJobs: normalizedJobs.length,
    totalRuns: runKeys.size,
    totalActualMinutes: round2(totalDurationSeconds / 60),
    totalBilledMinutes: round2(totalBilledMinutes),
    totalMonthlyCostUsd,
    roundingWasteMinutes: round2(totalRoundingWasteSeconds / 60),
    roundingTaxUsd,
    roundingTaxPct,
    flakyRetryCount,
    flakyWasteMinutes: round2(flakyWasteMinutes),
    flakyWasteUsd,
    flakyDevHoursLost,
    workflowCount: wfStats.workflowCount,
    criticalFindings: wfStats.criticalFindings,
    highFindings: wfStats.highFindings,
    totalFindings: wfStats.totalFindings,
    staticYamlProjectionUsd,
    estimatedYamlSavingsUsd,
    totalRecoverableMonthlyUsd,
    totalRecoverableAnnualUsd,
  };

  return {
    summary,
    dailyTrend,
    runnerBreakdown,
    topRoundingOffenders,
    topFlakyJobs,
    topFindings: wfStats.topFindings,
  };
}
