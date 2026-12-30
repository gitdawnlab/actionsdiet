import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import { auditWorkflowYaml } from '../engine/workflow-auditor.mjs';
import { generateWorkflowPatch, createUnifiedDiff } from '../engine/patch-generator.mjs';
import {
  DEFAULT_RUNNER_RATES,
  sanitizeRunnerRates,
  classifyRunnerTier,
  buildJobFingerprint,
  analyzeJobRuns,
} from '../engine/billing-analyzer.mjs';
import { DEFAULT_SIMULATOR_PARAMS, simulateRunnerCosts } from '../engine/runner-simulator.mjs';
import { generateCiGateYaml } from '../engine/report-exporter.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_DB_PATH = path.resolve(__dirname, '../../data/actionsdiet.sqlite');

const SEVERITY_RANK = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

const FALLBACK_SIMULATOR_DEFAULTS = {
  selfHostedHardwareMonthly: 65,
  includeSelfHostedPlatformFee: false,
  selfHostedPlatformFeePerMin: 0.002,
  selfHostedPlatformFeeRate: 0.002,
  perSecondRate: 0.0025,
  bareMetalRate: 0.004,
  bareMetalSpeedup: 1.7,
  yamlSavingsPct: null,
};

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

function nowIso() {
  return new Date().toISOString();
}

function safeJsonParse(raw, fallback) {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function inferOsFromTier(tierOrOs) {
  const s = String(tierOrOs || '').toLowerCase();
  if (s.includes('macos') || s.includes('darwin') || s.includes('osx')) return 'macos';
  if (s.includes('win')) return 'windows';
  return 'linux';
}

function resolveTierAndOs(rawTierOrLabel, rawOs) {
  const candidate = rawTierOrLabel || rawOs || 'ubuntu-latest';
  let classified = null;
  try {
    classified = classifyRunnerTier(candidate);
  } catch {
    classified = null;
  }
  if (classified && typeof classified === 'object') {
    const tier = String(classified.tier || classified.runnerTier || 'linux_2core');
    const os = String(classified.os || classified.runnerOs || rawOs || inferOsFromTier(tier)).toLowerCase();
    return { tier, os };
  }
  const tier = typeof classified === 'string' && classified ? classified : String(rawTierOrLabel || 'linux_2core');
  const os = rawOs ? String(rawOs).toLowerCase() : inferOsFromTier(tier);
  return { tier, os };
}

function rateForTier(tier, rates) {
  const safeRates = rates || DEFAULT_RUNNER_RATES || {};
  if (Number.isFinite(Number(safeRates[tier]))) return Number(safeRates[tier]);
  const os = inferOsFromTier(tier);
  if (os === 'macos') return Number(safeRates.macos_3c ?? safeRates.macos_3core ?? 0.062);
  if (os === 'windows') return Number(safeRates.windows_2c ?? safeRates.windows_2core ?? 0.01);
  return Number(safeRates.linux_2c ?? safeRates.linux_2core ?? 0.006);
}

function getDefaultSimulatorParams() {
  return {
    ...FALLBACK_SIMULATOR_DEFAULTS,
    ...(DEFAULT_SIMULATOR_PARAMS && typeof DEFAULT_SIMULATOR_PARAMS === 'object' ? DEFAULT_SIMULATOR_PARAMS : {}),
  };
}

function sanitizeSimulatorParams(input, base = getDefaultSimulatorParams()) {
  const next = { ...base };
  if (!input || typeof input !== 'object') return next;

  const numFields = [
    ['selfHostedHardwareMonthly', 0, 100000],
    ['selfHostedPlatformFeePerMin', 0, 1],
    ['selfHostedPlatformFeeRate', 0, 1],
    ['perSecondRate', 0.0001, 10],
    ['bareMetalRate', 0.0001, 10],
    ['bareMetalSpeedup', 0.5, 20],
  ];

  for (const [key, min, max] of numFields) {
    if (input[key] !== undefined && input[key] !== null && input[key] !== '') {
      const n = Number(input[key]);
      if (Number.isFinite(n)) {
        next[key] = Math.min(max, Math.max(min, n));
      }
    }
  }

  // Keep fee rate aliases synchronized
  if (input.selfHostedPlatformFeePerMin !== undefined && input.selfHostedPlatformFeeRate === undefined) {
    next.selfHostedPlatformFeeRate = next.selfHostedPlatformFeePerMin;
  } else if (input.selfHostedPlatformFeeRate !== undefined && input.selfHostedPlatformFeePerMin === undefined) {
    next.selfHostedPlatformFeePerMin = next.selfHostedPlatformFeeRate;
  }

  if (input.includeSelfHostedPlatformFee !== undefined) {
    const v = input.includeSelfHostedPlatformFee;
    next.includeSelfHostedPlatformFee = v === true || v === 'true' || v === '1' || v === 1;
  }

  if (input.yamlSavingsPct !== undefined) {
    if (input.yamlSavingsPct === null || input.yamlSavingsPct === '') {
      next.yamlSavingsPct = null;
    } else {
      const n = Number(input.yamlSavingsPct);
      if (Number.isFinite(n)) {
        next.yamlSavingsPct = Math.min(95, Math.max(0, n));
      }
    }
  }

  return next;
}

function makeFallbackFingerprint(job) {
  const key = [
    job.repoName,
    job.workflowName,
    job.jobName,
    job.runnerTier,
    job.runAttempt,
    job.commitSha,
    job.startedAt,
    job.completedAt,
    job.durationSeconds,
    job.billedMinutes,
    job.conclusion,
  ].join('|');
  return crypto.createHash('sha256').update(key).digest('hex').slice(0, 32);
}

function normalizeJobRecord(raw, fallbackRepo, rates) {
  const repoName = String(raw.repoName ?? raw.repo_name ?? fallbackRepo ?? 'local/repo').trim() || 'local/repo';
  const workflowName = String(raw.workflowName ?? raw.workflow_name ?? 'CI').trim() || 'CI';
  const jobName = String(raw.jobName ?? raw.job_name ?? 'job').trim() || 'job';
  const rawRunner = raw.runnerTier ?? raw.runner_tier ?? raw.runnerLabel ?? raw.runner_label ?? raw.runner ?? raw.runnerOs ?? raw.runner_os ?? 'ubuntu-latest';
  const { tier: runnerTier, os: runnerOs } = resolveTierAndOs(rawRunner, raw.runnerOs ?? raw.runner_os);

  const status = String(raw.status ?? 'completed').trim() || 'completed';
  const conclusion = String(raw.conclusion ?? 'success').trim().toLowerCase() || 'success';
  const runAttempt = Math.max(1, Math.floor(Number(raw.runAttempt ?? raw.run_attempt ?? 1) || 1));
  const commitSha = String(raw.commitSha ?? raw.commit_sha ?? '').trim();
  const startedAt = String(raw.startedAt ?? raw.started_at ?? '').trim();
  const completedAt = String(raw.completedAt ?? raw.completed_at ?? '').trim();

  let durationSeconds = Number(raw.durationSeconds ?? raw.duration_seconds);
  if (!Number.isFinite(durationSeconds) || durationSeconds < 0) {
    const startMs = Date.parse(startedAt);
    const endMs = Date.parse(completedAt);
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
      durationSeconds = (endMs - startMs) / 1000;
    } else {
      durationSeconds = 0;
    }
  }
  durationSeconds = round2(Math.max(0, durationSeconds));

  let billedMinutes = Number(raw.billedMinutes ?? raw.billed_minutes);
  if (!Number.isFinite(billedMinutes) || billedMinutes < 0) {
    billedMinutes = durationSeconds > 0 ? Math.ceil(durationSeconds / 60) : 0;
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

  const rate = rateForTier(runnerTier, rates);
  let estimatedCostUsd = Number(raw.estimatedCostUsd ?? raw.estimated_cost_usd);
  if (!Number.isFinite(estimatedCostUsd) || estimatedCostUsd < 0) {
    estimatedCostUsd = round4(billedMinutes * rate);
  } else {
    estimatedCostUsd = round4(estimatedCostUsd);
  }

  const rawFlaky = raw.isFlakyRetry ?? raw.is_flaky_retry;
  const isFlakyRetry =
    rawFlaky === true || rawFlaky === 1 || rawFlaky === '1' || rawFlaky === 'true'
      ? 1
      : runAttempt > 1
        ? 1
        : 0;

  const camelJob = {
    repoName,
    workflowName,
    jobName,
    runnerOs,
    runnerTier,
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

  let fingerprint = String(raw.fingerprint || '').trim();
  if (!fingerprint) {
    try {
      fingerprint = String(buildJobFingerprint(camelJob) || '').trim();
    } catch {
      fingerprint = '';
    }
  }
  if (!fingerprint) {
    fingerprint = makeFallbackFingerprint(camelJob);
  }

  return {
    fingerprint,
    repo_name: repoName,
    workflow_name: workflowName,
    job_name: jobName,
    runner_os: runnerOs,
    runner_tier: runnerTier,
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

function hydrateWorkflowRow(row) {
  return {
    id: row.id,
    repo_name: row.repo_name,
    filename: row.filename,
    path: row.path,
    raw_yaml: row.raw_yaml,
    findings: safeJsonParse(row.findings_json, []),
    patched_yaml: row.patched_yaml,
    unified_diff: row.unified_diff,
    score: Number(row.score ?? 100),
    est_monthly_savings_usd: round2(row.est_monthly_savings_usd),
    updated_at: row.updated_at,
  };
}

function dbJobRowToAnalysisInput(row) {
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
    // Keep snake_case aliases for full compatibility across engine helpers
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

function invokeAnalyzeJobRuns(jobs, workflows, rates) {
  // Pass a hybrid 2nd arg so both analyzeJobRuns(jobs, { rates, workflows })
  // and analyzeJobRuns(jobs, rates, workflows) receive custom rates & workflows cleanly.
  const hybridOptions = { ...rates, rates, workflows };
  return analyzeJobRuns(jobs, hybridOptions, workflows);
}

export function resolveDbPath(dbPath) {
  if (dbPath === ':memory:') return ':memory:';
  const candidate = dbPath || process.env.ACTIONSDIET_DB_PATH || DEFAULT_DB_PATH;
  return path.resolve(candidate);
}

export class ActionsDietDb {
  constructor(dbPath) {
    this.dbPath = resolveDbPath(dbPath);
    if (this.dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(this.dbPath);
    this._closed = false;
    this._spCounter = 0;

    // SMB-safe SQLite configuration
    this.db.exec(`
      PRAGMA journal_mode = DELETE;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
    `);

    this._initSchema();
  }

  _initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS repositories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        full_name TEXT NOT NULL UNIQUE,
        default_branch TEXT NOT NULL DEFAULT 'main',
        source_type TEXT NOT NULL DEFAULT 'manual',
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS workflow_files (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        repo_name TEXT NOT NULL,
        filename TEXT NOT NULL,
        path TEXT NOT NULL,
        raw_yaml TEXT NOT NULL,
        findings_json TEXT NOT NULL DEFAULT '[]',
        patched_yaml TEXT NOT NULL DEFAULT '',
        unified_diff TEXT NOT NULL DEFAULT '',
        score INTEGER NOT NULL DEFAULT 100,
        est_monthly_savings_usd REAL NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        UNIQUE(repo_name, path)
      );

      CREATE TABLE IF NOT EXISTS import_batches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source_type TEXT NOT NULL,
        filename TEXT NOT NULL DEFAULT '',
        repo_name TEXT NOT NULL DEFAULT '',
        row_count INTEGER NOT NULL DEFAULT 0,
        inserted_count INTEGER NOT NULL DEFAULT 0,
        skipped_duplicates INTEGER NOT NULL DEFAULT 0,
        imported_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS job_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        fingerprint TEXT NOT NULL UNIQUE,
        repo_name TEXT NOT NULL DEFAULT 'local/repo',
        workflow_name TEXT NOT NULL DEFAULT 'CI',
        job_name TEXT NOT NULL DEFAULT 'job',
        runner_os TEXT NOT NULL DEFAULT 'linux',
        runner_tier TEXT NOT NULL DEFAULT 'linux_2core',
        status TEXT NOT NULL DEFAULT 'completed',
        conclusion TEXT NOT NULL DEFAULT 'success',
        run_attempt INTEGER NOT NULL DEFAULT 1,
        commit_sha TEXT NOT NULL DEFAULT '',
        started_at TEXT NOT NULL DEFAULT '',
        completed_at TEXT NOT NULL DEFAULT '',
        duration_seconds REAL NOT NULL DEFAULT 0,
        billed_minutes INTEGER NOT NULL DEFAULT 0,
        rounding_waste_seconds REAL NOT NULL DEFAULT 0,
        estimated_cost_usd REAL NOT NULL DEFAULT 0,
        is_flaky_retry INTEGER NOT NULL DEFAULT 0,
        source_batch_id INTEGER REFERENCES import_batches(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        label TEXT NOT NULL,
        total_monthly_cost REAL NOT NULL DEFAULT 0,
        rounding_tax_usd REAL NOT NULL DEFAULT 0,
        flaky_waste_usd REAL NOT NULL DEFAULT 0,
        potential_savings_usd REAL NOT NULL DEFAULT 0,
        findings_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_workflow_files_repo ON workflow_files(repo_name);
      CREATE INDEX IF NOT EXISTS idx_job_runs_repo ON job_runs(repo_name);
      CREATE INDEX IF NOT EXISTS idx_job_runs_tier ON job_runs(runner_tier);
      CREATE INDEX IF NOT EXISTS idx_job_runs_os ON job_runs(runner_os);
      CREATE INDEX IF NOT EXISTS idx_job_runs_started ON job_runs(started_at);
      CREATE INDEX IF NOT EXISTS idx_job_runs_flaky ON job_runs(is_flaky_retry);
      CREATE INDEX IF NOT EXISTS idx_job_runs_batch ON job_runs(source_batch_id);
    `);
  }

  runInTransaction(fn) {
    const sp = `ad_sp_${++this._spCounter}`;
    this.db.exec(`SAVEPOINT ${sp}`);
    try {
      const result = fn();
      this.db.exec(`RELEASE SAVEPOINT ${sp}`);
      return result;
    } catch (err) {
      try {
        this.db.exec(`ROLLBACK TO SAVEPOINT ${sp}`);
        this.db.exec(`RELEASE SAVEPOINT ${sp}`);
      } catch {
        // Ignore rollback errors if connection already reset
      }
      throw err;
    }
  }

  close() {
    if (this._closed) return;
    this._closed = true;
    try {
      this.db.close();
    } catch {
      // Ignore already-closed errors
    }
  }

  upsertRepository(fullName, { defaultBranch = 'main', sourceType = 'manual' } = {}) {
    const clean = String(fullName || '').trim();
    if (!clean) return;
    const ts = nowIso();
    const stmt = this.db.prepare(`
      INSERT INTO repositories (full_name, default_branch, source_type, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(full_name) DO UPDATE SET
        default_branch = COALESCE(NULLIF(excluded.default_branch, ''), repositories.default_branch),
        source_type = excluded.source_type,
        updated_at = excluded.updated_at
    `);
    stmt.run(clean, String(defaultBranch || 'main'), String(sourceType || 'manual'), ts);
  }

  getHealthCounts() {
    const workflows = Number(this.db.prepare('SELECT COUNT(*) AS c FROM workflow_files').get()?.c ?? 0);
    const jobRuns = Number(this.db.prepare('SELECT COUNT(*) AS c FROM job_runs').get()?.c ?? 0);
    const batches = Number(this.db.prepare('SELECT COUNT(*) AS c FROM import_batches').get()?.c ?? 0);
    const rows = this.db.prepare('SELECT findings_json FROM workflow_files').all();
    let findings = 0;
    for (const row of rows) {
      const arr = safeJsonParse(row.findings_json, []);
      if (Array.isArray(arr)) findings += arr.length;
    }
    return { workflows, jobRuns, batches, findings };
  }

  getSettings() {
    const rows = this.db.prepare('SELECT key, value FROM app_settings').all();
    const map = new Map(rows.map((r) => [r.key, r.value]));

    const storedRates = safeJsonParse(map.get('rates'), null);
    const rates = sanitizeRunnerRates({
      ...(DEFAULT_RUNNER_RATES || {}),
      ...(storedRates && typeof storedRates === 'object' ? storedRates : {}),
    });

    const storedSim = safeJsonParse(map.get('simulator'), {});
    const flatSim = {};
    for (const key of Object.keys(FALLBACK_SIMULATOR_DEFAULTS)) {
      if (map.has(key)) {
        flatSim[key] = safeJsonParse(map.get(key), map.get(key));
      }
    }
    const simulator = sanitizeSimulatorParams(
      { ...flatSim, ...(storedSim && typeof storedSim === 'object' ? storedSim : {}) },
      getDefaultSimulatorParams()
    );

    return { rates, simulator };
  }

  updateSettings(patch = {}) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      const err = new Error('Settings patch must be a JSON object');
      err.statusCode = 400;
      throw err;
    }

    const current = this.getSettings();
    const nextRates =
      patch.rates && typeof patch.rates === 'object'
        ? sanitizeRunnerRates({ ...current.rates, ...patch.rates })
        : current.rates;

    const simInput = {
      ...(patch.simulator && typeof patch.simulator === 'object' ? patch.simulator : {}),
    };
    for (const key of Object.keys(FALLBACK_SIMULATOR_DEFAULTS)) {
      if (patch[key] !== undefined && simInput[key] === undefined) {
        simInput[key] = patch[key];
      }
    }
    const nextSimulator = sanitizeSimulatorParams(simInput, current.simulator);

    const ts = nowIso();
    const upsertSetting = this.db.prepare(`
      INSERT INTO app_settings (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET
        value = excluded.value,
        updated_at = excluded.updated_at
    `);

    this.runInTransaction(() => {
      upsertSetting.run('rates', JSON.stringify(nextRates), ts);
      upsertSetting.run('simulator', JSON.stringify(nextSimulator), ts);

      if (patch.rates && typeof patch.rates === 'object') {
        // Recompute stored estimated_cost_usd on existing jobs to stay consistent with updated rates
        const jobs = this.db.prepare('SELECT id, runner_tier, billed_minutes FROM job_runs').all();
        const upd = this.db.prepare('UPDATE job_runs SET estimated_cost_usd = ? WHERE id = ?');
        for (const row of jobs) {
          const cost = round4(Number(row.billed_minutes || 0) * rateForTier(row.runner_tier, nextRates));
          upd.run(cost, row.id);
        }
      }
    });

    return { rates: nextRates, simulator: nextSimulator };
  }

  upsertWorkflowAudits(repoName, files = []) {
    if (!Array.isArray(files) || files.length === 0) {
      const err = new Error('files must be a non-empty array');
      err.statusCode = 400;
      throw err;
    }

    const cleanRepo = String(repoName || 'local/workspace').trim() || 'local/workspace';
    const ts = nowIso();

    const upsertStmt = this.db.prepare(`
      INSERT INTO workflow_files (
        repo_name, filename, path, raw_yaml, findings_json,
        patched_yaml, unified_diff, score, est_monthly_savings_usd, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(repo_name, path) DO UPDATE SET
        filename = excluded.filename,
        raw_yaml = excluded.raw_yaml,
        findings_json = excluded.findings_json,
        patched_yaml = excluded.patched_yaml,
        unified_diff = excluded.unified_diff,
        score = excluded.score,
        est_monthly_savings_usd = excluded.est_monthly_savings_usd,
        updated_at = excluded.updated_at
    `);

    const selectOneStmt = this.db.prepare(`
      SELECT * FROM workflow_files WHERE repo_name = ? AND path = ?
    `);

    return this.runInTransaction(() => {
      this.upsertRepository(cleanRepo, { sourceType: 'workflow_audit' });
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
        const filename = String(file.filename || path.basename(normalizedPath) || 'ci.yml');
        const rawYaml = rawCandidate;

        const audit = auditWorkflowYaml(rawYaml, {
          filename,
          path: normalizedPath,
          estimatedMonthlyRuns: file.estimatedMonthlyRuns,
        }) || {};

        const findings = Array.isArray(audit.findings) ? audit.findings : [];
        const patch = generateWorkflowPatch(rawYaml, audit, { path: normalizedPath }) || {};
        const patchedYaml = String(patch.patchedYaml ?? patch.patched_yaml ?? rawYaml);
        let unifiedDiff = String(patch.unifiedDiff ?? patch.unified_diff ?? patch.diff ?? '');
        if (!unifiedDiff && patchedYaml !== rawYaml && typeof createUnifiedDiff === 'function') {
          unifiedDiff = String(createUnifiedDiff(rawYaml, patchedYaml, normalizedPath) || '');
        }

        const score = Number.isFinite(Number(audit.score)) ? Math.max(0, Math.min(100, Math.round(Number(audit.score)))) : 100;
        const findingsSavings = findings.reduce(
          (sum, f) => sum + Number(f.estMonthlySavingsUsd ?? f.estimatedMonthlySavingsUsd ?? f.est_monthly_savings_usd ?? 0),
          0
        );
        const estSavings = round2(
          Number(
            audit.estMonthlySavingsUsd ??
              audit.estimatedMonthlySavingsUsd ??
              audit.est_monthly_savings_usd ??
              patch.estMonthlySavingsUsd ??
              findingsSavings
          ) || 0
        );

        upsertStmt.run(
          cleanRepo,
          filename,
          normalizedPath,
          rawYaml,
          JSON.stringify(findings),
          patchedYaml,
          unifiedDiff,
          score,
          estSavings,
          ts
        );

        const stored = selectOneStmt.get(cleanRepo, normalizedPath);
        if (stored) results.push(hydrateWorkflowRow(stored));
      }

      return results;
    });
  }

  listWorkflows() {
    const rows = this.db
      .prepare('SELECT * FROM workflow_files ORDER BY updated_at DESC, id DESC')
      .all();
    return rows.map(hydrateWorkflowRow);
  }

  deleteWorkflow(id) {
    const numId = Number(id);
    if (!Number.isInteger(numId) || numId <= 0) {
      const err = new Error('Invalid workflow id');
      err.statusCode = 400;
      throw err;
    }
    const res = this.db.prepare('DELETE FROM workflow_files WHERE id = ?').run(numId);
    return { deleted: Number(res.changes || 0) > 0 };
  }

  importJobsBatch({ sourceType = 'manual', filename = '', repoName = '', jobs = [], rowCount } = {}) {
    if (!Array.isArray(jobs)) {
      const err = new Error('jobs must be an array');
      err.statusCode = 400;
      throw err;
    }

    const { rates } = this.getSettings();
    const totalRows = Number.isFinite(Number(rowCount)) ? Number(rowCount) : jobs.length;
    const importedAt = nowIso();

    return this.runInTransaction(() => {
      const batchInsert = this.db.prepare(`
        INSERT INTO import_batches (
          source_type, filename, repo_name, row_count,
          inserted_count, skipped_duplicates, imported_at
        )
        VALUES (?, ?, ?, ?, 0, 0, ?)
      `);
      const batchRes = batchInsert.run(
        String(sourceType || 'manual'),
        String(filename || ''),
        String(repoName || ''),
        totalRows,
        importedAt
      );
      const batchId = Number(batchRes.lastInsertRowid);

      const insertJob = this.db.prepare(`
        INSERT OR IGNORE INTO job_runs (
          fingerprint, repo_name, workflow_name, job_name, runner_os, runner_tier,
          status, conclusion, run_attempt, commit_sha, started_at, completed_at,
          duration_seconds, billed_minutes, rounding_waste_seconds, estimated_cost_usd,
          is_flaky_retry, source_batch_id
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      let insertedCount = 0;
      let skippedDuplicates = 0;
      const seenRepos = new Set();
      if (repoName) seenRepos.add(String(repoName).trim());

      for (const rawJob of jobs) {
        if (!rawJob || typeof rawJob !== 'object') continue;
        const job = normalizeJobRecord(rawJob, repoName || 'local/repo', rates);
        seenRepos.add(job.repo_name);

        const r = insertJob.run(
          job.fingerprint,
          job.repo_name,
          job.workflow_name,
          job.job_name,
          job.runner_os,
          job.runner_tier,
          job.status,
          job.conclusion,
          job.run_attempt,
          job.commit_sha,
          job.started_at,
          job.completed_at,
          job.duration_seconds,
          job.billed_minutes,
          job.rounding_waste_seconds,
          job.estimated_cost_usd,
          job.is_flaky_retry,
          batchId
        );

        if (Number(r.changes || 0) > 0) {
          insertedCount += 1;
        } else {
          skippedDuplicates += 1;
        }
      }

      // Detect commit-level flaky retries (same repo + workflow + job + commit_sha having both failure and success)
      this.db.exec(`
        UPDATE job_runs
        SET is_flaky_retry = 1
        WHERE is_flaky_retry = 0
          AND commit_sha != ''
          AND conclusion IN ('failure', 'timed_out', 'cancelled')
          AND EXISTS (
            SELECT 1 FROM job_runs AS ok_run
            WHERE ok_run.repo_name = job_runs.repo_name
              AND ok_run.workflow_name = job_runs.workflow_name
              AND ok_run.job_name = job_runs.job_name
              AND ok_run.commit_sha = job_runs.commit_sha
              AND ok_run.conclusion = 'success'
              AND ok_run.id != job_runs.id
          );
      `);

      this.db
        .prepare('UPDATE import_batches SET inserted_count = ?, skipped_duplicates = ? WHERE id = ?')
        .run(insertedCount, skippedDuplicates, batchId);

      for (const repo of seenRepos) {
        if (repo) this.upsertRepository(repo, { sourceType: String(sourceType || 'manual') });
      }

      return {
        batchId,
        rowCount: totalRows,
        insertedCount,
        skippedDuplicates,
      };
    });
  }

  listJobs({ q = '', repo = '', runner = '', flakyOnly = false, limit = 200 } = {}) {
    const conditions = [];
    const params = [];

    const queryText = String(q || '').trim();
    if (queryText) {
      const like = `%${queryText}%`;
      conditions.push(
        '(repo_name LIKE ? OR workflow_name LIKE ? OR job_name LIKE ? OR commit_sha LIKE ? OR runner_tier LIKE ? OR runner_os LIKE ? OR conclusion LIKE ?)'
      );
      params.push(like, like, like, like, like, like, like);
    }

    const repoFilter = String(repo || '').trim();
    if (repoFilter) {
      conditions.push('repo_name = ?');
      params.push(repoFilter);
    }

    const runnerFilter = String(runner || '').trim();
    if (runnerFilter) {
      conditions.push('(runner_tier = ? OR runner_os = ?)');
      params.push(runnerFilter, runnerFilter.toLowerCase());
    }

    const flakyFlag = flakyOnly === true || flakyOnly === '1' || flakyOnly === 'true' || flakyOnly === 1;
    if (flakyFlag) {
      conditions.push('is_flaky_retry = 1');
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const clampedLimit = Math.max(1, Math.min(5000, Math.floor(Number(limit) || 200)));

    const total = Number(
      this.db.prepare(`SELECT COUNT(*) AS c FROM job_runs ${whereSql}`).get(...params)?.c ?? 0
    );

    const items = this.db
      .prepare(`SELECT * FROM job_runs ${whereSql} ORDER BY started_at DESC, id DESC LIMIT ?`)
      .all(...params, clampedLimit);

    return { items, total };
  }

  getAllJobsForExport() {
    const rows = this.db.prepare('SELECT * FROM job_runs ORDER BY started_at DESC, id DESC').all();
    return rows.map(dbJobRowToAnalysisInput);
  }

  getDashboard() {
    const { rates } = this.getSettings();
    const jobRows = this.db.prepare('SELECT * FROM job_runs ORDER BY started_at ASC, id ASC').all();
    const workflows = this.listWorkflows();
    const batches = this.db
      .prepare('SELECT * FROM import_batches ORDER BY imported_at DESC, id DESC LIMIT 50')
      .all();

    const analysisInputJobs = jobRows.map(dbJobRowToAnalysisInput);
    const analysis = invokeAnalyzeJobRuns(analysisInputJobs, workflows, rates) || {};
    const baseSummary = analysis.summary || {};

    // Aggregate workflow findings & savings cleanly so dashboard contract is 100% populated
    const allFindings = [];
    let criticalFindings = 0;
    let highFindings = 0;
    let estimatedYamlSavingsUsd = 0;

    for (const wf of workflows) {
      estimatedYamlSavingsUsd += Number(wf.est_monthly_savings_usd || 0);
      const list = Array.isArray(wf.findings) ? wf.findings : [];
      for (const f of list) {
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
    const staticYamlProjectionUsd = round2(
      workflows.length > 0
        ? estimatedYamlSavingsUsd
        : (baseSummary.staticYamlProjectionUsd ?? baseSummary.estimatedYamlSavingsUsd ?? 0)
    );
    const engineHasWorkflowData =
      Number(baseSummary.workflowCount || 0) === workflows.length &&
      Number.isFinite(Number(baseSummary.totalRecoverableMonthlyUsd));

    let yamlSavings;
    let totalRecoverableMonthlyUsd;
    if (engineHasWorkflowData) {
      yamlSavings = round2(baseSummary.estimatedYamlSavingsUsd ?? 0);
      totalRecoverableMonthlyUsd = round2(baseSummary.totalRecoverableMonthlyUsd ?? 0);
    } else if (totalMonthlyCostUsd > 0) {
      const maxRecoverable = round2(totalMonthlyCostUsd * 0.85);
      const observedWaste = Math.min(maxRecoverable, round2(roundingTaxUsd + flakyWasteUsd));
      const yamlHeadroom = round2(Math.max(0, maxRecoverable - observedWaste));
      yamlSavings = round2(Math.min(staticYamlProjectionUsd, yamlHeadroom));
      totalRecoverableMonthlyUsd = round2(Math.min(maxRecoverable, observedWaste + yamlSavings));
    } else {
      yamlSavings = staticYamlProjectionUsd;
      totalRecoverableMonthlyUsd = round2(roundingTaxUsd + flakyWasteUsd + yamlSavings);
    }
    const totalRecoverableAnnualUsd = round2(totalRecoverableMonthlyUsd * 12);

    const summary = {
      totalJobs: Number(baseSummary.totalJobs ?? jobRows.length),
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
      staticYamlProjectionUsd,
      estimatedYamlSavingsUsd: yamlSavings,
      totalRecoverableMonthlyUsd,
      totalRecoverableAnnualUsd,
    };

    const topFindings =
      Array.isArray(analysis.topFindings) && analysis.topFindings.length > 0
        ? analysis.topFindings
        : allFindings.slice(0, 20);

    let ciGateYaml = '';
    try {
      ciGateYaml = typeof generateCiGateYaml === 'function' ? String(generateCiGateYaml() || '') : '';
    } catch {
      ciGateYaml = '';
    }

    return {
      summary,
      dailyTrend: Array.isArray(analysis.dailyTrend) ? analysis.dailyTrend : [],
      runnerBreakdown: Array.isArray(analysis.runnerBreakdown) ? analysis.runnerBreakdown : [],
      topRoundingOffenders: Array.isArray(analysis.topRoundingOffenders) ? analysis.topRoundingOffenders : [],
      topFlakyJobs: Array.isArray(analysis.topFlakyJobs) ? analysis.topFlakyJobs : [],
      topFindings,
      batches,
      ciGateYaml,
    };
  }

  getSimulation(customParams = {}) {
    const { rates, simulator } = this.getSettings();
    const dashboard = this.getDashboard();
    const mergedParams = sanitizeSimulatorParams(customParams, simulator);
    return simulateRunnerCosts(dashboard, mergedParams, rates);
  }

  createSnapshot(label = 'Snapshot') {
    const dashboard = this.getDashboard();
    const s = dashboard.summary;
    const ts = nowIso();
    const res = this.db
      .prepare(`
        INSERT INTO audit_snapshots (
          label, total_monthly_cost, rounding_tax_usd, flaky_waste_usd,
          potential_savings_usd, findings_count, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        String(label || 'Snapshot'),
        s.totalMonthlyCostUsd,
        s.roundingTaxUsd,
        s.flakyWasteUsd,
        s.totalRecoverableMonthlyUsd,
        s.totalFindings,
        ts
      );
    return this.db.prepare('SELECT * FROM audit_snapshots WHERE id = ?').get(Number(res.lastInsertRowid));
  }

  exportFullBackup() {
    const settings = this.getSettings();
    return {
      format: 'actionsdiet-backup',
      schemaVersion: 1,
      appVersion: '1.1.0',
      exportedAt: nowIso(),
      settings,
      app_settings: this.db.prepare('SELECT * FROM app_settings ORDER BY key ASC').all(),
      repositories: this.db.prepare('SELECT * FROM repositories ORDER BY id ASC').all(),
      workflow_files: this.db.prepare('SELECT * FROM workflow_files ORDER BY id ASC').all(),
      import_batches: this.db.prepare('SELECT * FROM import_batches ORDER BY id ASC').all(),
      job_runs: this.db.prepare('SELECT * FROM job_runs ORDER BY id ASC').all(),
      audit_snapshots: this.db.prepare('SELECT * FROM audit_snapshots ORDER BY id ASC').all(),
    };
  }

  restoreFromBackup(backupObj) {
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
      const err = new Error(
        'Invalid ActionsDiet backup payload: missing required sections (workflow_files, job_runs, import_batches, or app_settings)'
      );
      err.statusCode = 400;
      throw err;
    }

    const workflows = backupObj.workflow_files || [];
    const jobs = backupObj.job_runs || [];
    const batches = backupObj.import_batches || [];
    const appSettings = backupObj.app_settings || [];
    const repositories = backupObj.repositories || [];
    const snapshots = backupObj.audit_snapshots || [];

    // Validate workflow entries before modifying DB
    for (let i = 0; i < workflows.length; i += 1) {
      const wf = workflows[i];
      if (!wf || typeof wf !== 'object' || (typeof wf.raw_yaml !== 'string' && typeof wf.rawYaml !== 'string')) {
        const err = new Error(`Invalid workflow_files[${i}]: missing raw_yaml string`);
        err.statusCode = 400;
        throw err;
      }
    }

    const ts = nowIso();

    return this.runInTransaction(() => {
      // Clear in FK-safe order
      this.db.exec(`
        DELETE FROM job_runs;
        DELETE FROM import_batches;
        DELETE FROM workflow_files;
        DELETE FROM repositories;
        DELETE FROM audit_snapshots;
        DELETE FROM app_settings;
      `);

      const insertSetting = this.db.prepare(`
        INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
      `);
      for (const row of appSettings) {
        if (!row || typeof row !== 'object' || !row.key) continue;
        const val = typeof row.value === 'string' ? row.value : JSON.stringify(row.value);
        insertSetting.run(String(row.key), val, String(row.updated_at || ts));
      }
      if (backupObj.settings && typeof backupObj.settings === 'object' && appSettings.length === 0) {
        if (backupObj.settings.rates) {
          insertSetting.run('rates', JSON.stringify(sanitizeRunnerRates(backupObj.settings.rates)), ts);
        }
        if (backupObj.settings.simulator) {
          insertSetting.run('simulator', JSON.stringify(sanitizeSimulatorParams(backupObj.settings.simulator)), ts);
        }
      }

      // Resolve restored rates so jobs lacking explicit cost use the restored rate table
      const { rates } = this.getSettings();

      const insertRepo = this.db.prepare(`
        INSERT OR IGNORE INTO repositories (full_name, default_branch, source_type, updated_at)
        VALUES (?, ?, ?, ?)
      `);
      for (const r of repositories) {
        if (!r || typeof r !== 'object' || !r.full_name) continue;
        insertRepo.run(
          String(r.full_name),
          String(r.default_branch || 'main'),
          String(r.source_type || 'backup'),
          String(r.updated_at || ts)
        );
      }

      const insertWorkflow = this.db.prepare(`
        INSERT OR REPLACE INTO workflow_files (
          repo_name, filename, path, raw_yaml, findings_json,
          patched_yaml, unified_diff, score, est_monthly_savings_usd, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      let restoredWorkflows = 0;
      for (const wf of workflows) {
        const wfPath = String(wf.path || wf.filename || `.github/workflows/restored-${restoredWorkflows + 1}.yml`);
        const wfFilename = String(wf.filename || path.basename(wfPath));
        const wfRepo = String(wf.repo_name || wf.repoName || 'local/workspace');
        const findingsJson =
          typeof wf.findings_json === 'string'
            ? wf.findings_json
            : JSON.stringify(Array.isArray(wf.findings) ? wf.findings : []);

        insertWorkflow.run(
          wfRepo,
          wfFilename,
          wfPath,
          String(wf.raw_yaml ?? wf.rawYaml ?? ''),
          findingsJson,
          String(wf.patched_yaml ?? wf.patchedYaml ?? ''),
          String(wf.unified_diff ?? wf.unifiedDiff ?? ''),
          Number.isFinite(Number(wf.score)) ? Math.round(Number(wf.score)) : 100,
          round2(wf.est_monthly_savings_usd ?? wf.estMonthlySavingsUsd ?? 0),
          String(wf.updated_at || ts)
        );
        restoredWorkflows += 1;
      }

      const insertBatchWithId = this.db.prepare(`
        INSERT INTO import_batches (
          id, source_type, filename, repo_name, row_count,
          inserted_count, skipped_duplicates, imported_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertBatchAuto = this.db.prepare(`
        INSERT INTO import_batches (
          source_type, filename, repo_name, row_count,
          inserted_count, skipped_duplicates, imported_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);

      const validBatchIds = new Set();
      let restoredBatches = 0;
      for (const b of batches) {
        if (!b || typeof b !== 'object') continue;
        const explicitId = Number(b.id);
        if (Number.isInteger(explicitId) && explicitId > 0 && !validBatchIds.has(explicitId)) {
          insertBatchWithId.run(
            explicitId,
            String(b.source_type || 'backup'),
            String(b.filename || ''),
            String(b.repo_name || ''),
            Number(b.row_count || 0),
            Number(b.inserted_count || 0),
            Number(b.skipped_duplicates || 0),
            String(b.imported_at || ts)
          );
          validBatchIds.add(explicitId);
        } else {
          const info = insertBatchAuto.run(
            String(b.source_type || 'backup'),
            String(b.filename || ''),
            String(b.repo_name || ''),
            Number(b.row_count || 0),
            Number(b.inserted_count || 0),
            Number(b.skipped_duplicates || 0),
            String(b.imported_at || ts)
          );
          validBatchIds.add(Number(info.lastInsertRowid));
        }
        restoredBatches += 1;
      }

      const insertJob = this.db.prepare(`
        INSERT OR IGNORE INTO job_runs (
          fingerprint, repo_name, workflow_name, job_name, runner_os, runner_tier,
          status, conclusion, run_attempt, commit_sha, started_at, completed_at,
          duration_seconds, billed_minutes, rounding_waste_seconds, estimated_cost_usd,
          is_flaky_retry, source_batch_id
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      let restoredJobs = 0;
      for (const rawJob of jobs) {
        if (!rawJob || typeof rawJob !== 'object') continue;
        const job = normalizeJobRecord(rawJob, rawJob.repo_name || rawJob.repoName || 'local/repo', rates);
        const rawBatchId = Number(rawJob.source_batch_id ?? rawJob.sourceBatchId);
        const safeBatchId = Number.isInteger(rawBatchId) && validBatchIds.has(rawBatchId) ? rawBatchId : null;
        const r = insertJob.run(
          job.fingerprint,
          job.repo_name,
          job.workflow_name,
          job.job_name,
          job.runner_os,
          job.runner_tier,
          job.status,
          job.conclusion,
          job.run_attempt,
          job.commit_sha,
          job.started_at,
          job.completed_at,
          job.duration_seconds,
          job.billed_minutes,
          job.rounding_waste_seconds,
          job.estimated_cost_usd,
          job.is_flaky_retry,
          safeBatchId
        );
        if (Number(r.changes || 0) > 0) restoredJobs += 1;
      }

      const insertSnapshot = this.db.prepare(`
        INSERT INTO audit_snapshots (
          label, total_monthly_cost, rounding_tax_usd, flaky_waste_usd,
          potential_savings_usd, findings_count, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      for (const snap of snapshots) {
        if (!snap || typeof snap !== 'object') continue;
        insertSnapshot.run(
          String(snap.label || 'Snapshot'),
          Number(snap.total_monthly_cost || 0),
          Number(snap.rounding_tax_usd || 0),
          Number(snap.flaky_waste_usd || 0),
          Number(snap.potential_savings_usd || 0),
          Number(snap.findings_count || 0),
          String(snap.created_at || ts)
        );
      }

      return {
        workflows: restoredWorkflows,
        jobRuns: restoredJobs,
        batches: restoredBatches,
      };
    });
  }

  resetAll() {
    this.runInTransaction(() => {
      this.db.exec(`
        DELETE FROM job_runs;
        DELETE FROM import_batches;
        DELETE FROM workflow_files;
        DELETE FROM repositories;
        DELETE FROM audit_snapshots;
      `);
    });
    return { ok: true };
  }
}

export function createDatabase(dbPath) {
  return new ActionsDietDb(dbPath);
}

export default ActionsDietDb;
