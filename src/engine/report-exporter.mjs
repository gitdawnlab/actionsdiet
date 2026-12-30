/**
 * ActionsDiet v1.1.0 — Audit Report, CSV Ledger, SARIF 2.1.0, Patch Bundle & CI Gate Exporter
 * Pure isomorphic ESM, zero external dependencies, MIT open source.
 *
 * Exports:
 *   - generateMarkdownAuditReport(dashboard, workflows, simulation)
 *   - generateJobsCsv(jobs)
 *   - generateCombinedPatchBundle(workflows)
 *   - generateCiGateYaml()
 *   - generateSarifReport(workflows)
 */

import { RULES } from './workflow-auditor.mjs';

const SARIF_SCHEMA_URI = 'https://json.schemastore.org/sarif-2.1.0.json';
const TOOL_VERSION = '1.1.0';
const TOOL_INFO_URI = 'https://github.com/gitdawnlab/actionsdiet';

const UTF8_BOM = '\uFEFF';
const CRLF = '\r\n';

const SEVERITY_RANK = Object.freeze({
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
});

const CSV_HEADERS = Object.freeze([
  'repo_name',
  'workflow_name',
  'job_name',
  'runner_os',
  'runner_tier',
  'status',
  'conclusion',
  'run_attempt',
  'commit_sha',
  'started_at',
  'completed_at',
  'duration_seconds',
  'billed_minutes',
  'rounding_waste_seconds',
  'estimated_cost_usd',
  'is_flaky_retry',
]);

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function round2(value) {
  return Math.round(num(value, 0) * 100) / 100;
}

function round4(value) {
  return Math.round(num(value, 0) * 10000) / 10000;
}

function fmtUsd(value) {
  const n = round2(value);
  const sign = n < 0 ? '-' : '';
  return `${sign}$${Math.abs(n).toFixed(2)}`;
}

function fmtPct(value) {
  return `${round2(value).toFixed(1)}%`;
}

function fmtMin(value) {
  return `${round2(value).toFixed(1)} min`;
}

function mdCell(value) {
  return String(value ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

function renderMdTable(headers, rows) {
  const headLine = `| ${headers.map(mdCell).join(' | ')} |`;
  const sepLine = `| ${headers.map(() => '---').join(' | ')} |`;
  const bodyLines = rows.map((row) => `| ${row.map(mdCell).join(' | ')} |`);
  return [headLine, sepLine, ...bodyLines].join('\n');
}

function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function collectWorkflowFindings(workflows, fallbackTopFindings) {
  const collected = [];
  if (Array.isArray(workflows) && workflows.length > 0) {
    for (const wf of workflows) {
      if (!wf || typeof wf !== 'object') continue;
      const wfPath = String(wf.path || wf.filename || '.github/workflows/ci.yml');
      const repoName = String(wf.repo_name || wf.repoName || '');
      const findings = Array.isArray(wf.findings) ? wf.findings : [];
      for (const f of findings) {
        if (!f || typeof f !== 'object') continue;
        collected.push({
          severity: String(f.severity || 'medium').toLowerCase(),
          ruleId: String(f.ruleId || f.rule_id || 'AD000'),
          path: wfPath,
          repoName,
          line: Number(f.line || 0),
          title: String(f.title || f.titleEn || f.message || f.messageEn || f.titleZh || 'Workflow finding'),
          estMonthlySavingsUsd: round2(
            f.estMonthlySavingsUsd ?? f.estimatedMonthlySavingsUsd ?? f.est_monthly_savings_usd ?? 0
          ),
        });
      }
    }
  }

  if (collected.length === 0 && Array.isArray(fallbackTopFindings)) {
    for (const f of fallbackTopFindings) {
      if (!f || typeof f !== 'object') continue;
      collected.push({
        severity: String(f.severity || 'medium').toLowerCase(),
        ruleId: String(f.ruleId || f.rule_id || 'AD000'),
        path: String(f.path || f.workflowPath || '.github/workflows/ci.yml'),
        repoName: String(f.repoName || f.repo_name || ''),
        line: Number(f.line || 0),
        title: String(f.title || f.titleEn || f.message || f.messageEn || f.titleZh || 'Workflow finding'),
        estMonthlySavingsUsd: round2(
          f.estMonthlySavingsUsd ?? f.estimatedMonthlySavingsUsd ?? f.est_monthly_savings_usd ?? 0
        ),
      });
    }
  }

  collected.sort((a, b) => {
    const rankDiff = (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0);
    if (rankDiff !== 0) return rankDiff;
    return b.estMonthlySavingsUsd - a.estMonthlySavingsUsd;
  });

  return collected;
}

/**
 * Generate a crisp, executive-ready Markdown FinOps & Workflow Audit Report.
 *
 * Accepts either `(dashboard, workflows, simulation)` or a bundled first object
 * containing `{ summary, workflows, simulation, ... }`.
 *
 * @param {object} dashboard
 * @param {Array<object>} [workflows]
 * @param {object|null} [simulation]
 * @returns {string}
 */
export function generateMarkdownAuditReport(dashboard = {}, workflows, simulation) {
  const dash =
    dashboard && typeof dashboard === 'object' && dashboard.summary
      ? dashboard
      : dashboard?.dashboard && typeof dashboard.dashboard === 'object'
        ? dashboard.dashboard
        : dashboard && typeof dashboard === 'object'
          ? dashboard
          : {};

  const wfList = Array.isArray(workflows)
    ? workflows
    : Array.isArray(dashboard?.workflows)
      ? dashboard.workflows
      : [];

  const sim =
    simulation && typeof simulation === 'object'
      ? simulation
      : dashboard?.simulation && typeof dashboard.simulation === 'object'
        ? dashboard.simulation
        : null;

  const s = dash.summary && typeof dash.summary === 'object' ? dash.summary : {};
  const runnerBreakdown = Array.isArray(dash.runnerBreakdown) ? dash.runnerBreakdown : [];
  const topRounding = Array.isArray(dash.topRoundingOffenders) ? dash.topRoundingOffenders : [];
  const topFlaky = Array.isArray(dash.topFlakyJobs) ? dash.topFlakyJobs : [];
  const allFindings = collectWorkflowFindings(wfList, dash.topFindings);

  const totalJobs = Math.max(0, Math.floor(num(s.totalJobs, 0)));
  const totalRuns = Math.max(0, Math.floor(num(s.totalRuns, 0)));
  const totalActualMinutes = round2(s.totalActualMinutes);
  const totalBilledMinutes = round2(s.totalBilledMinutes);
  const totalMonthlyCostUsd = round2(s.totalMonthlyCostUsd);
  const roundingWasteMinutes = round2(s.roundingWasteMinutes);
  const roundingTaxUsd = round2(s.roundingTaxUsd);
  const roundingTaxPct = round2(s.roundingTaxPct);
  const flakyRetryCount = Math.max(0, Math.floor(num(s.flakyRetryCount, 0)));
  const flakyWasteMinutes = round2(s.flakyWasteMinutes);
  const flakyWasteUsd = round2(s.flakyWasteUsd);
  const flakyDevHoursLost = round2(s.flakyDevHoursLost);
  const workflowCount = Math.max(0, Math.floor(num(s.workflowCount, wfList.length)));
  const criticalFindings = Math.max(
    0,
    Math.floor(num(s.criticalFindings, allFindings.filter((f) => f.severity === 'critical').length))
  );
  const highFindings = Math.max(
    0,
    Math.floor(num(s.highFindings, allFindings.filter((f) => f.severity === 'high').length))
  );
  const totalFindings = Math.max(0, Math.floor(num(s.totalFindings, allFindings.length)));
  const estimatedYamlSavingsUsd = round2(
    s.estimatedYamlSavingsUsd ??
      wfList.reduce((acc, w) => acc + num(w?.est_monthly_savings_usd ?? w?.estMonthlySavingsUsd, 0), 0)
  );
  const totalRecoverableMonthlyUsd = round2(
    s.totalRecoverableMonthlyUsd ?? roundingTaxUsd + flakyWasteUsd + estimatedYamlSavingsUsd
  );
  const totalRecoverableAnnualUsd = round2(
    s.totalRecoverableAnnualUsd ?? totalRecoverableMonthlyUsd * 12
  );

  const generatedAt = new Date().toISOString();
  const sections = [];

  sections.push(
    [
      '# ActionsDiet — GitHub Actions Cost & Workflow Audit Report',
      '',
      `> **Generated**: ${generatedAt}  `,
      '> **Engine**: ActionsDiet v1.1.0 (Local-First · Zero Dependencies · MIT Open Source — https://github.com/gitdawnlab/actionsdiet)',
    ].join('\n')
  );

  // 1. KPI Summary Table
  sections.push(
    [
      '## 1. Executive KPI Summary',
      '',
      renderMdTable(
        ['Metric', 'Value', 'Notes'],
        [
          ['Total Jobs / Runs', `${totalJobs} jobs (${totalRuns} runs)`, 'Tracked GitHub Actions job executions'],
          [
            'Actual vs. Billed Compute',
            `${fmtMin(totalActualMinutes)} actual → ${fmtMin(totalBilledMinutes)} billed`,
            'GitHub bills each job rounded up to whole minutes (`ceil(sec / 60)`)',
          ],
          [
            'Estimated Monthly CI Spend',
            `${fmtUsd(totalMonthlyCostUsd)}/mo`,
            `${fmtUsd(totalMonthlyCostUsd * 12)}/yr annualized baseline`,
          ],
          [
            'Whole-Minute Rounding Tax',
            `${fmtUsd(roundingTaxUsd)}/mo (${fmtPct(roundingTaxPct)})`,
            `${fmtMin(roundingWasteMinutes)} paid-but-idle rounding overhead`,
          ],
          [
            'Flaky Retry Waste',
            `${fmtUsd(flakyWasteUsd)}/mo`,
            `${flakyRetryCount} retries · ${fmtMin(flakyWasteMinutes)} · ${round2(flakyDevHoursLost).toFixed(1)} dev hrs lost`,
          ],
          [
            'Workflow YAML Health',
            `${workflowCount} workflow(s) · ${totalFindings} finding(s)`,
            `${criticalFindings} critical · ${highFindings} high · est. ${fmtUsd(estimatedYamlSavingsUsd)}/mo YAML savings`,
          ],
          [
            'Total Recoverable Savings',
            `**${fmtUsd(totalRecoverableMonthlyUsd)}/mo**`,
            `**${fmtUsd(totalRecoverableAnnualUsd)}/yr** combined savings opportunity`,
          ],
        ]
      ),
    ].join('\n')
  );

  // 2. Runner Tier Cost Distribution (optional when present)
  if (runnerBreakdown.length > 0) {
    sections.push(
      [
        '## 2. Runner Tier Cost Breakdown',
        '',
        renderMdTable(
          ['Runner Tier', 'OS', 'Jobs', 'Actual Min', 'Billed Min', 'Est. Cost', 'Spend Share'],
          runnerBreakdown.map((r) => [
            r.label || r.tier || 'linux_2core',
            r.os || 'linux',
            String(Math.floor(num(r.jobs, 0))),
            round2(r.actualMinutes).toFixed(1),
            round2(r.billedMinutes).toFixed(1),
            fmtUsd(r.costUsd),
            fmtPct(r.sharePct),
          ])
        ),
      ].join('\n')
    );
  }

  // 3. Top Whole-Minute Rounding Tax Offenders
  const roundingSection = ['## 3. Top Whole-Minute Rounding Tax Offenders', ''];
  if (topRounding.length > 0) {
    roundingSection.push(
      renderMdTable(
        ['Workflow / Job', 'Repository', 'Runner Tier', 'Runs', 'Avg Actual', 'Avg Billed', 'Waste %', 'Monthly Tax'],
        topRounding.slice(0, 15).map((o) => [
          `${o.workflowName || o.workflow_name || 'CI'} / ${o.jobName || o.job_name || 'job'}`,
          o.repoName || o.repo_name || 'local/repo',
          o.runnerTier || o.runner_tier || 'linux_2core',
          String(Math.floor(num(o.runs, 0))),
          `${round2(o.avgSeconds).toFixed(1)}s`,
          `${round2(o.avgBilledMinutes).toFixed(2)} min`,
          fmtPct(o.roundingWastePct),
          fmtUsd(o.monthlyRoundingTaxUsd),
        ])
      )
    );
  } else {
    roundingSection.push('_No whole-minute rounding offenders detected in the current dataset._');
  }
  sections.push(roundingSection.join('\n'));

  // 4. Top Flaky Retry Hotspots
  const flakySection = ['## 4. Top Flaky Retry Jobs', ''];
  if (topFlaky.length > 0) {
    flakySection.push(
      renderMdTable(
        ['Workflow / Job', 'Repository', 'Flaky / Total', 'Retry Rate', 'Wasted Min', 'Wasted Cost', 'Dev Wait Lost'],
        topFlaky.slice(0, 15).map((j) => [
          `${j.workflowName || j.workflow_name || 'CI'} / ${j.jobName || j.job_name || 'job'}`,
          j.repoName || j.repo_name || 'local/repo',
          `${Math.floor(num(j.flakyRetries, 0))} / ${Math.floor(num(j.totalRuns, 0))}`,
          fmtPct(j.flakyRatePct),
          round2(j.wasteMinutes).toFixed(1),
          fmtUsd(j.wasteUsd),
          `${round2(j.devHoursLost).toFixed(1)} hrs`,
        ])
      )
    );
  } else {
    flakySection.push('_No flaky retry patterns detected in the current dataset._');
  }
  sections.push(flakySection.join('\n'));

  // 5. Workflow YAML Audit Findings
  const findingsSection = ['## 5. Workflow YAML Audit Findings', ''];
  if (wfList.length > 0) {
    findingsSection.push(
      renderMdTable(
        ['Workflow Path', 'Repository', 'Health Score', 'Findings', 'Est. Monthly Savings'],
        wfList.map((w) => [
          w.path || w.filename || '.github/workflows/ci.yml',
          w.repo_name || w.repoName || 'local/workspace',
          `${Math.round(num(w.score, 100))}/100`,
          String(Array.isArray(w.findings) ? w.findings.length : 0),
          fmtUsd(w.est_monthly_savings_usd ?? w.estMonthlySavingsUsd ?? 0),
        ])
      )
    );
    findingsSection.push('');
  }

  if (allFindings.length > 0) {
    findingsSection.push(
      renderMdTable(
        ['Severity', 'Rule', 'Workflow', 'Line', 'Finding', 'Est. Savings/mo'],
        allFindings.slice(0, 30).map((f) => [
          f.severity.toUpperCase(),
          f.ruleId,
          f.path,
          f.line > 0 ? `L${f.line}` : '-',
          f.title,
          fmtUsd(f.estMonthlySavingsUsd),
        ])
      )
    );
  } else {
    findingsSection.push('_Zero open workflow findings — all audited workflows pass ActionsDiet rules cleanly._');
  }
  sections.push(findingsSection.join('\n'));

  // 6. 5-Option Runner Cost Comparison
  const simSection = ['## 6. 5-Option Runner Cost Comparison', ''];
  const simOptions = Array.isArray(sim?.options) ? sim.options : [];
  if (simOptions.length > 0) {
    const baselineUsd = round2(sim.baselineMonthlyUsd ?? totalMonthlyCostUsd);
    const assumptions = sim.assumptions && typeof sim.assumptions === 'object' ? sim.assumptions : {};
    const feeOn = Boolean(assumptions.includeSelfHostedPlatformFee);
    const feeRate = num(
      assumptions.selfHostedPlatformFeePerMin ?? assumptions.selfHostedPlatformFeeRate,
      0.002
    );
    simSection.push(
      `Baseline monthly spend: **${fmtUsd(baselineUsd)}/mo** | Self-hosted platform fee stress test: **${
        feeOn ? `ON ($${feeRate.toFixed(3)}/min)` : 'OFF ($0.000/min)'
      }**`
    );
    simSection.push('');
    simSection.push(
      renderMdTable(
        ['Option', 'Billing Model', 'Monthly', 'Annual', 'Save / mo', 'Save / yr', 'Save %', 'Recommendation'],
        simOptions.map((opt) => [
          opt.name || opt.id || 'Option',
          opt.billingModel || '-',
          fmtUsd(opt.monthlyUsd),
          fmtUsd(opt.annualUsd ?? num(opt.monthlyUsd) * 12),
          fmtUsd(opt.savingsMonthlyUsd),
          fmtUsd(opt.savingsAnnualUsd ?? num(opt.savingsMonthlyUsd) * 12),
          fmtPct(opt.savingsPct),
          opt.recommended ? '**Recommended**' : opt.id === 'github_current' ? 'Baseline' : '-',
        ])
      )
    );
  } else {
    simSection.push('_Run the 5-option runner cost simulator after importing job timing data to compare compute scenarios._');
  }
  sections.push(simSection.join('\n'));

  // 7. Recommended Next Steps
  sections.push(
    [
      '## 7. Actionable Next Steps',
      '',
      '1. Apply the generated unified diff bundle (`git apply actionsdiet-patches.patch`) to eliminate missing `timeout-minutes`, concurrency leaks, and cache misses.',
      '2. Consolidate sub-60-second micro-jobs or evaluate per-second runners for workloads with high whole-minute rounding waste.',
      '3. Add `.github/workflows/actionsdiet-gate.yml` to block critical CI cost regressions automatically on pull requests.',
      '',
      '---',
      '_Generated 100% locally by ActionsDiet (MIT License, https://github.com/gitdawnlab/actionsdiet). Zero telemetry, zero cloud upload._',
    ].join('\n')
  );

  return `${sections.join('\n\n')}\n`;
}

/**
 * Generate an RFC 4180 compliant CSV ledger with UTF-8 BOM and CRLF endings.
 *
 * @param {Array<object>} jobs
 * @returns {string}
 */
export function generateJobsCsv(jobs = []) {
  const list = Array.isArray(jobs) ? jobs : [];
  const lines = [CSV_HEADERS.map(escapeCsvCell).join(',')];

  for (const job of list) {
    if (!job || typeof job !== 'object') continue;

    const repoName = job.repo_name ?? job.repoName ?? '';
    const workflowName = job.workflow_name ?? job.workflowName ?? '';
    const jobName = job.job_name ?? job.jobName ?? job.name ?? '';
    const runnerOs = job.runner_os ?? job.runnerOs ?? 'linux';
    const runnerTier = job.runner_tier ?? job.runnerTier ?? 'linux_2core';
    const status = job.status ?? 'completed';
    const conclusion = job.conclusion ?? '';
    const runAttempt = Math.max(1, Math.floor(num(job.run_attempt ?? job.runAttempt, 1)));
    const commitSha = job.commit_sha ?? job.commitSha ?? job.head_sha ?? '';
    const startedAt = job.started_at ?? job.startedAt ?? '';
    const completedAt = job.completed_at ?? job.completedAt ?? '';
    const durationSeconds = round2(job.duration_seconds ?? job.durationSeconds ?? 0);
    const billedMinutes = Math.max(0, Math.round(num(job.billed_minutes ?? job.billedMinutes, 0)));
    const roundingWasteSeconds = round2(job.rounding_waste_seconds ?? job.roundingWasteSeconds ?? 0);
    const estimatedCostUsd = round4(job.estimated_cost_usd ?? job.estimatedCostUsd ?? 0);
    const rawFlaky = job.is_flaky_retry ?? job.isFlakyRetry;
    const isFlakyRetry =
      rawFlaky === true || rawFlaky === 1 || rawFlaky === '1' || rawFlaky === 'true'
        ? 'true'
        : 'false';

    const row = [
      repoName,
      workflowName,
      jobName,
      runnerOs,
      runnerTier,
      status,
      conclusion,
      String(runAttempt),
      commitSha,
      startedAt,
      completedAt,
      String(durationSeconds),
      String(billedMinutes),
      String(roundingWasteSeconds),
      String(estimatedCostUsd),
      isFlakyRetry,
    ];

    lines.push(row.map(escapeCsvCell).join(','));
  }

  return `${UTF8_BOM}${lines.join(CRLF)}${CRLF}`;
}

/**
 * Cleanly join all non-empty unified_diff blocks across audited workflows
 * into a single git-apply-ready patch bundle.
 *
 * @param {Array<object>} workflows
 * @returns {string}
 */
export function generateCombinedPatchBundle(workflows = []) {
  if (!Array.isArray(workflows) || workflows.length === 0) {
    return '';
  }

  const blocks = [];
  for (const wf of workflows) {
    if (!wf || typeof wf !== 'object') continue;
    const rawDiff = wf.unified_diff ?? wf.unifiedDiff ?? wf.diff ?? '';
    if (typeof rawDiff !== 'string') continue;
    const normalized = rawDiff.replace(/\r\n/g, '\n').trim();
    if (!normalized) continue;
    blocks.push(normalized);
  }

  if (blocks.length === 0) {
    return '';
  }

  return `${blocks.join('\n\n')}\n`;
}

/**
 * Return a copy-pasteable, self-auditing `.github/workflows/actionsdiet-gate.yml`
 * snippet referencing MIT open-source `gitdawnlab/actionsdiet`.
 *
 * @returns {string}
 */
export function generateCiGateYaml() {
  return `# ActionsDiet CI Budget Gate (MIT Open Source)
# Repository: https://github.com/gitdawnlab/actionsdiet
# Save to: .github/workflows/actionsdiet-gate.yml
name: ActionsDiet CI Budget Gate

on:
  pull_request:
    paths:
      - ".github/workflows/**"

permissions:
  contents: read

concurrency:
  group: actionsdiet-gate-\${{ github.ref }}
  cancel-in-progress: true

jobs:
  workflow-audit:
    name: Audit Workflow YAML Cost & Reliability
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up Node.js 24
        uses: actions/setup-node@v4
        with:
          node-version: "24"

      - name: Restore npm cache
        uses: actions/cache@v4
        with:
          path: ~/.npm
          key: \${{ runner.os }}-actionsdiet-npm-\${{ hashFiles('package.json') }}
          restore-keys: |
            \${{ runner.os }}-actionsdiet-npm-

      - name: Run ActionsDiet workflow linter (MIT open source)
        run: npx --yes github:gitdawnlab/actionsdiet lint .github/workflows --fail-on critical
`;
}

function mapSeverityToSarifLevel(severity) {
  const s = String(severity || 'medium').toLowerCase();
  if (s === 'critical' || s === 'high') return 'error';
  if (s === 'low') return 'note';
  return 'warning';
}

function normalizeSarifUri(rawPath) {
  return (
    String(rawPath || '.github/workflows/ci.yml')
      .replace(/\\/g, '/')
      .replace(/^(?:\.\/|\/)+/, '') || '.github/workflows/ci.yml'
  );
}

/**
 * Generate a valid SARIF 2.1.0 JSON report compatible with GitHub Code Scanning.
 *
 * @param {Array<object>} workflows
 * @returns {string}
 */
export function generateSarifReport(workflows = []) {
  const wfList = Array.isArray(workflows) ? workflows : [];

  const driverRules = RULES.map((rule) => {
    const level = mapSeverityToSarifLevel(rule.severity);
    return {
      id: rule.id,
      name: rule.id,
      shortDescription: { text: rule.titleEn },
      fullDescription: { text: `${rule.titleEn} (${rule.category} · ${rule.severity})` },
      defaultConfiguration: { level },
      properties: {
        category: rule.category,
        severity: rule.severity,
        tags: ['github-actions', 'finops', rule.category],
        precision: 'high',
        'problem.severity': level,
      },
    };
  });

  const results = [];
  for (const wf of wfList) {
    if (!wf || typeof wf !== 'object') continue;
    const uri = normalizeSarifUri(wf.path || wf.filename || '.github/workflows/ci.yml');
    const findings = Array.isArray(wf.findings) ? wf.findings : [];
    for (const f of findings) {
      if (!f || typeof f !== 'object') continue;
      const ruleId = String(f.ruleId || f.rule_id || 'AD000');
      const level = mapSeverityToSarifLevel(f.severity);
      const startLine = Math.max(1, Math.floor(num(f.line, 1)));
      const msgText = String(
        f.messageEn || f.message || f.titleEn || f.title || f.messageZh || f.titleZh || `Workflow finding (${ruleId})`
      );
      const result = {
        ruleId,
        level,
        message: { text: msgText },
        locations: [
          {
            physicalLocation: {
              artifactLocation: { uri },
              region: { startLine },
            },
          },
        ],
      };
      if (f.fixHintEn || f.estMonthlySavingsUsd !== undefined) {
        result.properties = {
          severity: String(f.severity || 'medium').toLowerCase(),
          autoFixable: Boolean(f.autoFixable),
          estMonthlySavingsUsd: round2(
            f.estMonthlySavingsUsd ?? f.estimatedMonthlySavingsUsd ?? f.est_monthly_savings_usd ?? 0
          ),
        };
        if (f.fixHintEn) {
          result.properties.fixHint = String(f.fixHintEn);
        }
      }
      results.push(result);
    }
  }

  const sarif = {
    $schema: SARIF_SCHEMA_URI,
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'ActionsDiet',
            version: TOOL_VERSION,
            informationUri: TOOL_INFO_URI,
            rules: driverRules,
          },
        },
        results,
      },
    ],
  };

  return `${JSON.stringify(sarif, null, 2)}\n`;
}

export default {
  generateMarkdownAuditReport,
  generateJobsCsv,
  generateCombinedPatchBundle,
  generateCiGateYaml,
  generateSarifReport,
};
