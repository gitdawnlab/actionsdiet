#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { auditWorkflowYaml } from '../engine/workflow-auditor.mjs';
import { generateWorkflowPatch, createUnifiedDiff } from '../engine/patch-generator.mjs';
import {
  DEFAULT_RUNNER_RATES,
  sanitizeRunnerRates,
  parseBillingCsv,
  parseRunsJson,
  analyzeJobRuns,
} from '../engine/billing-analyzer.mjs';
import { DEFAULT_SIMULATOR_PARAMS, simulateRunnerCosts } from '../engine/runner-simulator.mjs';
import { validateRepoSlug, fetchGitHubRepoData } from '../engine/github-fetcher.mjs';
import {
  generateMarkdownAuditReport,
  generateCombinedPatchBundle,
  generateSarifReport,
} from '../engine/report-exporter.mjs';

const APP_VERSION = '1.1.0';

const SEVERITY_RANK = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

function round2(n) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
}

function fmtUsd(n) {
  return `$${round2(n).toFixed(2)}`;
}

function fmtPct(n) {
  return `${round2(n).toFixed(1)}%`;
}

function padRight(str, width) {
  const s = String(str ?? '');
  return s.length >= width ? s : s + ' '.repeat(width - s.length);
}

function padLeft(str, width) {
  const s = String(str ?? '');
  return s.length >= width ? s : ' '.repeat(width - s.length) + s;
}

function renderTable(headers, rows, alignRightCols = new Set()) {
  const widths = headers.map((h, i) =>
    Math.max(
      String(h).length,
      ...rows.map((r) => String(r[i] ?? '').length)
    )
  );
  const line = (cells) =>
    cells
      .map((c, i) => (alignRightCols.has(i) ? padLeft(c, widths[i]) : padRight(c, widths[i])))
      .join('  ');
  const sep = widths.map((w) => '-'.repeat(w)).join('  ');
  return [line(headers), sep, ...rows.map(line)].join('\n');
}

function parseCliArgs(argv) {
  const positionals = [];
  const flags = {};

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      positionals.push(arg);
      continue;
    }
    const eqIdx = arg.indexOf('=');
    if (eqIdx !== -1) {
      const k = arg.slice(2, eqIdx);
      flags[k] = arg.slice(eqIdx + 1);
      continue;
    }
    const key = arg.slice(2);
    const booleanFlags = new Set(['json', 'self-hosted-fee', 'save-db', 'github-summary', 'help', 'version']);
    if (booleanFlags.has(key)) {
      flags[key] = true;
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      flags[key] = argv[i + 1];
      i += 1;
    } else {
      flags[key] = true;
    }
  }

  return { positionals, flags };
}

function collectWorkflowFiles(targetPath) {
  const resolved = path.resolve(targetPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Path not found: ${targetPath}`);
  }
  const stat = fs.statSync(resolved);
  if (stat.isFile()) {
    return [resolved];
  }
  if (!stat.isDirectory()) {
    throw new Error(`Unsupported file type: ${targetPath}`);
  }

  const found = [];
  const walk = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && /\.ya?ml$/i.test(entry.name)) {
        found.push(full);
      }
    }
  };
  walk(resolved);
  found.sort();
  return found;
}

function extractParsedJobs(parsed) {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') {
    if (Array.isArray(parsed.jobs)) return parsed.jobs;
    if (Array.isArray(parsed.items)) return parsed.items;
    if (Array.isArray(parsed.runs)) return parsed.runs;
  }
  return [];
}

function globToRegExp(pattern) {
  const normalized = String(pattern || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
  let regexStr = '^';
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    if (ch === '*' && normalized[i + 1] === '*') {
      if (normalized[i + 2] === '/') {
        regexStr += '(?:.*/)?';
        i += 2;
      } else {
        regexStr += '.*';
        i += 1;
      }
    } else if (ch === '*') {
      regexStr += '[^/]*';
    } else if (ch === '?') {
      regexStr += '[^/]';
    } else if ('\\^$.|+()[]{}'.includes(ch)) {
      regexStr += '\\' + ch;
    } else {
      regexStr += ch;
    }
  }
  regexStr += '$';
  return new RegExp(regexStr, 'i');
}

function shouldIgnoreWorkflowPath(relPath, filename, ignorePaths = []) {
  if (!Array.isArray(ignorePaths) || ignorePaths.length === 0) return false;
  const cleanRel = String(relPath || '').replace(/\\/g, '/').replace(/^\.\//, '');
  const cleanFile = String(filename || '');

  for (const rawPattern of ignorePaths) {
    const pat = String(rawPattern || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
    if (!pat) continue;
    if (pat === cleanRel || pat === cleanFile) return true;
    const re = globToRegExp(pat);
    if (re.test(cleanRel) || re.test(cleanFile)) return true;
    if (!pat.includes('/') && !pat.includes('*') && cleanRel.endsWith(`/${pat}`)) return true;
  }
  return false;
}

function loadConfig(flags = {}) {
  const explicitPath =
    flags.config && typeof flags.config === 'string' && flags.config.trim()
      ? flags.config.trim()
      : null;
  const defaultPath = path.resolve('.actionsdiet.json');

  let resolvedPath = null;
  if (explicitPath) {
    const candidate = path.resolve(explicitPath);
    if (!fs.existsSync(candidate)) {
      throw new Error(`Config file not found: ${explicitPath}`);
    }
    resolvedPath = candidate;
  } else if (fs.existsSync(defaultPath) && fs.statSync(defaultPath).isFile()) {
    resolvedPath = defaultPath;
  }

  if (!resolvedPath) {
    return {
      configPath: null,
      ignoreRules: [],
      ignorePaths: [],
      estimatedMonthlyRuns: undefined,
      rates: DEFAULT_RUNNER_RATES,
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
  } catch (err) {
    throw new Error(`Invalid JSON in config file (${resolvedPath}): ${err.message}`);
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Config file must contain a JSON object: ${resolvedPath}`);
  }

  const ignoreRules = Array.isArray(parsed.ignoreRules)
    ? parsed.ignoreRules.map((r) => String(r || '').trim().toUpperCase()).filter(Boolean)
    : [];
  const ignorePaths = Array.isArray(parsed.ignorePaths)
    ? parsed.ignorePaths.map((p) => String(p || '').trim()).filter(Boolean)
    : [];
  const rawMonthlyRuns = Number(parsed.estimatedMonthlyRuns);
  const estimatedMonthlyRuns =
    Number.isFinite(rawMonthlyRuns) && rawMonthlyRuns > 0 ? rawMonthlyRuns : undefined;
  const rates =
    parsed.rates && typeof parsed.rates === 'object'
      ? sanitizeRunnerRates(parsed.rates)
      : DEFAULT_RUNNER_RATES;

  return {
    configPath: resolvedPath,
    ignoreRules,
    ignorePaths,
    estimatedMonthlyRuns,
    rates,
  };
}

function escapeMdCell(value) {
  return String(value ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

function buildGitHubStepSummaryMarkdown({
  auditedFiles,
  avgScore,
  totalFindings,
  bySeverity,
  totalSavings,
  failOn,
  failedGate,
  sarifFile,
}) {
  const statusLabel = failedGate
    ? `FAILED (\`--fail-on ${failOn}\`)`
    : totalFindings === 0
      ? 'PASSED (0 findings)'
      : 'PASSED';

  const lines = [
    '### ActionsDiet Workflow Audit Summary',
    '',
    `- **Status**: ${statusLabel}`,
    `- **Workflows Scanned**: ${auditedFiles.length} | **Avg Health Score**: **${avgScore}/100**`,
    `- **Findings**: **${totalFindings}** (Critical: ${bySeverity.critical}, High: ${bySeverity.high}, Medium: ${bySeverity.medium}, Low: ${bySeverity.low})`,
    `- **Estimated Monthly Savings**: **${fmtUsd(totalSavings)}/mo**`,
  ];
  if (sarifFile) {
    lines.push(`- **SARIF 2.1.0 Report**: \`${sarifFile}\``);
  }
  lines.push(
    '',
    '| Workflow | Score | Critical | High | Medium | Low | Est. Save/mo |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |'
  );

  for (const f of auditedFiles) {
    lines.push(
      `| \`${escapeMdCell(f.path)}\` | ${f.score}/100 | ${f.counts.critical} | ${f.counts.high} | ${f.counts.medium} | ${f.counts.low} | ${fmtUsd(f.estMonthlySavingsUsd)} |`
    );
  }

  const flatFindings = [];
  for (const f of auditedFiles) {
    for (const item of f.findings) {
      flatFindings.push({ path: f.path, ...item });
    }
  }
  if (flatFindings.length > 0) {
    lines.push(
      '',
      '#### Top Findings',
      '',
      '| Severity | Rule | Workflow | Line | Finding |',
      '| --- | --- | --- | ---: | --- |'
    );
    for (const item of flatFindings.slice(0, 20)) {
      const label = item.titleEn || item.title || item.messageEn || item.message || '';
      lines.push(
        `| **${escapeMdCell(String(item.severity || 'medium').toUpperCase())}** | \`${escapeMdCell(item.ruleId)}\` | \`${escapeMdCell(item.path)}\` | L${Math.max(1, Number(item.line) || 1)} | ${escapeMdCell(label)} |`
      );
    }
  }

  lines.push('');
  return lines.join('\n');
}

function loadJobsFromFile(filePath, rates = DEFAULT_RUNNER_RATES) {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Input file not found: ${filePath}`);
  }
  const raw = fs.readFileSync(resolved, 'utf8');
  const ext = path.extname(resolved).toLowerCase();
  const trimmed = raw.trimStart();
  const isJson = ext === '.json' || trimmed.startsWith('{') || trimmed.startsWith('[');
  const filename = path.basename(resolved);
  const parsed = isJson
    ? parseRunsJson(raw, { filename, rates })
    : parseBillingCsv(raw, { filename, rates });
  return {
    resolved,
    format: isJson ? 'runs_json' : 'billing_csv',
    jobs: extractParsedJobs(parsed),
  };
}

function invokeAnalyze(jobs, workflows = [], rates = DEFAULT_RUNNER_RATES) {
  const hybridOptions = { ...rates, rates, workflows };
  return analyzeJobRuns(jobs, hybridOptions, workflows);
}

function assertValidRepoSlug(repoInput) {
  const trimmed = String(repoInput || '').trim();
  if (!trimmed) {
    throw new Error('Repository slug is required (expected "owner/repo")');
  }
  const res = validateRepoSlug(trimmed);
  if (!res || res === false || res?.valid === false || res?.ok === false) {
    throw new Error(res?.error || res?.message || `Invalid GitHub repository slug "${trimmed}" (expected "owner/repo")`);
  }
  if (typeof res === 'string') return res;
  if (res.fullName) return String(res.fullName);
  if (res.slug) return String(res.slug);
  if (res.owner && res.repo) return `${res.owner}/${res.repo}`;
  return trimmed;
}

function printHelp() {
  console.log(`ActionsDiet CLI v${APP_VERSION} — Local-first GitHub Actions FinOps & Workflow Auditor

Usage:
  actionsdiet <command> [options]

Commands:
  lint <dir-or-file> [options]     Audit workflow YAML files against 18 cost & reliability rules
    --patch-out <dir>              Write unified .patch and patched .yml files to <dir>
    --sarif <file>                 Write SARIF 2.1.0 report for GitHub Code Scanning
    --config <path>                Load JSON config (auto-loads .actionsdiet.json if present)
    --github-summary               Append Markdown summary table to $GITHUB_STEP_SUMMARY
    --fail-on <level>              Exit with code 2 if any finding >= critical|high|medium|low
    --json                         Output structured JSON

  analyze <csv-or-json> [options]  Analyze GitHub Billing CSV or Actions Runs JSON
    --config <path>                Load runner rates from JSON config (auto-loads .actionsdiet.json)
    --export-md <path>             Write a full Markdown executive audit report
    --json                         Output structured JSON

  simulate <csv-or-json> [options] Compare 5 runner cost scenarios (GitHub vs per-second vs bare-metal vs self-hosted)
    --config <path>                Load runner rates from JSON config (auto-loads .actionsdiet.json)
    --self-hosted-fee              Include potential $0.002/min GitHub self-hosted platform fee stress test
    --hardware <usd>               Monthly self-hosted hardware cost in USD (default: 65)
    --per-second-rate <usd>        Per-second cloud runner rate per min equivalent
    --bare-metal-rate <usd>        Bare-metal runner rate per min equivalent
    --bare-metal-speedup <num>     Speedup multiplier for bare-metal runner (e.g. 1.7)
    --json                         Output structured JSON

  fetch <owner/repo> [options]     Fetch workflows & recent jobs from GitHub API (read-only)
    --token <tok>                  Optional read-only GitHub token (or use GITHUB_TOKEN / GH_TOKEN)
    --max-runs <n>                 Max workflow runs to inspect (default: 40)
    --save-db                      Persist fetched audit & runs into local SQLite DB
    --db <path>                    Override SQLite DB path
    --json                         Output structured JSON

  help                             Show this help message

Examples:
  actionsdiet lint .github/workflows --fail-on critical --sarif results.sarif --patch-out ./diet-patches
  actionsdiet analyze samples/saas-team-runs.json --export-md ./audit-report.md
  actionsdiet simulate samples/saas-team-runs.json --self-hosted-fee --hardware 65
  actionsdiet fetch owner/repo --save-db
`);
}

async function cmdLint(positionals, flags) {
  const target = positionals[0];
  if (!target) {
    throw new Error('Missing <dir-or-file> argument. Example: actionsdiet lint samples/workflows');
  }

  let failOn = null;
  if (flags['fail-on'] !== undefined && flags['fail-on'] !== true) {
    failOn = String(flags['fail-on']).toLowerCase();
    if (!SEVERITY_RANK[failOn]) {
      throw new Error(`Invalid --fail-on level "${flags['fail-on']}". Use: critical, high, medium, or low`);
    }
  }

  const config = loadConfig(flags);

  const rawFilePaths = collectWorkflowFiles(target);
  if (rawFilePaths.length === 0) {
    throw new Error(`No .yml or .yaml workflow files found under: ${target}`);
  }

  const cwd = process.cwd();
  const filePaths = rawFilePaths.filter((fullPath) => {
    const relPath = path.relative(cwd, fullPath).replace(/\\/g, '/');
    const filename = path.basename(fullPath);
    return !shouldIgnoreWorkflowPath(relPath, filename, config.ignorePaths);
  });

  const auditedFiles = [];
  const bySeverity = { critical: 0, high: 0, medium: 0, low: 0 };
  let totalSavings = 0;
  let failedGate = false;

  for (const fullPath of filePaths) {
    const rawYaml = fs.readFileSync(fullPath, 'utf8');
    const relPath = path.relative(cwd, fullPath).replace(/\\/g, '/');
    const filename = path.basename(fullPath);

    const audit = auditWorkflowYaml(rawYaml, {
      filename,
      path: relPath,
      ignoreRules: config.ignoreRules,
      estimatedMonthlyRuns: config.estimatedMonthlyRuns,
    }) || {};
    const findings = Array.isArray(audit.findings) ? audit.findings : [];
    const patch = generateWorkflowPatch(rawYaml, audit, { path: relPath }) || {};
    const patchedYaml = String(patch.patchedYaml ?? patch.patched_yaml ?? rawYaml);
    let unifiedDiff = String(patch.unifiedDiff ?? patch.unified_diff ?? patch.diff ?? '');
    if (!unifiedDiff && patchedYaml !== rawYaml && typeof createUnifiedDiff === 'function') {
      unifiedDiff = String(createUnifiedDiff(rawYaml, patchedYaml, relPath) || '');
    }

    const score = Number.isFinite(Number(audit.score)) ? Math.round(Number(audit.score)) : 100;
    const estSavings = round2(
      Number(
        audit.estMonthlySavingsUsd ??
          audit.estimatedMonthlySavingsUsd ??
          findings.reduce((s, f) => s + Number(f.estMonthlySavingsUsd ?? f.estimatedMonthlySavingsUsd ?? 0), 0)
      ) || 0
    );
    totalSavings += estSavings;

    const counts = { critical: 0, high: 0, medium: 0, low: 0 };
    for (const f of findings) {
      const sev = String(f.severity || 'medium').toLowerCase();
      if (counts[sev] !== undefined) {
        counts[sev] += 1;
        bySeverity[sev] += 1;
      }
      if (failOn && (SEVERITY_RANK[sev] || 0) >= SEVERITY_RANK[failOn]) {
        failedGate = true;
      }
    }

    auditedFiles.push({
      path: relPath,
      filename,
      score,
      counts,
      findings,
      estMonthlySavingsUsd: estSavings,
      patched_yaml: patchedYaml,
      patchedYaml,
      unified_diff: unifiedDiff,
      unifiedDiff,
    });
  }

  let writtenPatches = [];
  if (flags['patch-out'] && typeof flags['patch-out'] === 'string') {
    const outDir = path.resolve(flags['patch-out']);
    fs.mkdirSync(outDir, { recursive: true });
    for (const wf of auditedFiles) {
      const stem = wf.filename.replace(/\.ya?ml$/i, '');
      const patchedFile = path.join(outDir, `${stem}.patched.yml`);
      fs.writeFileSync(patchedFile, wf.patched_yaml, 'utf8');
      if (wf.unified_diff) {
        const patchFile = path.join(outDir, `${stem}.patch`);
        fs.writeFileSync(patchFile, wf.unified_diff, 'utf8');
        writtenPatches.push(patchFile);
      }
    }
    const combined = String(generateCombinedPatchBundle(auditedFiles) || '');
    if (combined.trim()) {
      const bundlePath = path.join(outDir, 'actionsdiet-all.patch');
      fs.writeFileSync(bundlePath, combined, 'utf8');
      writtenPatches.push(bundlePath);
    }
  }

  let sarifOutPath = '';
  if (flags.sarif && typeof flags.sarif === 'string') {
    sarifOutPath = path.resolve(flags.sarif);
    fs.mkdirSync(path.dirname(sarifOutPath), { recursive: true });
    const sarifJson = generateSarifReport(auditedFiles);
    fs.writeFileSync(sarifOutPath, sarifJson, 'utf8');
  }

  const totalFindings = bySeverity.critical + bySeverity.high + bySeverity.medium + bySeverity.low;
  const avgScore =
    auditedFiles.length > 0
      ? Math.round(auditedFiles.reduce((s, f) => s + f.score, 0) / auditedFiles.length)
      : 100;

  if (flags['github-summary'] && process.env.GITHUB_STEP_SUMMARY) {
    const summaryPath = process.env.GITHUB_STEP_SUMMARY;
    const summaryDir = path.dirname(summaryPath);
    if (summaryDir) {
      fs.mkdirSync(summaryDir, { recursive: true });
    }
    const md = buildGitHubStepSummaryMarkdown({
      auditedFiles,
      avgScore,
      totalFindings,
      bySeverity,
      totalSavings,
      failOn,
      failedGate,
      sarifFile: flags.sarif && typeof flags.sarif === 'string' ? flags.sarif : '',
    });
    fs.appendFileSync(summaryPath, `${md}\n`, 'utf8');
  }

  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          ok: !failedGate,
          failedGate,
          failOn,
          configPath: config.configPath,
          sarifFile: flags.sarif && typeof flags.sarif === 'string' ? flags.sarif : '',
          summary: {
            filesScanned: auditedFiles.length,
            avgScore,
            totalFindings,
            bySeverity,
            estimatedMonthlySavingsUsd: round2(totalSavings),
          },
          writtenPatches,
          files: auditedFiles.map((f) => ({
            path: f.path,
            score: f.score,
            estMonthlySavingsUsd: f.estMonthlySavingsUsd,
            findings: f.findings,
          })),
        },
        null,
        2
      )
    );
  } else {
    console.log(`ActionsDiet Workflow Audit (${auditedFiles.length} file${auditedFiles.length === 1 ? '' : 's'})\n`);
    const tableRows = auditedFiles.map((f) => [
      f.path,
      `${f.score}/100`,
      String(f.counts.critical),
      String(f.counts.high),
      String(f.counts.medium),
      String(f.counts.low),
      fmtUsd(f.estMonthlySavingsUsd),
    ]);
    console.log(
      renderTable(
        ['Workflow', 'Score', 'Crit', 'High', 'Med', 'Low', 'Est. Save/mo'],
        tableRows,
        new Set([1, 2, 3, 4, 5, 6])
      )
    );
    console.log(
      `\nSummary: Avg Score ${avgScore}/100 | Findings: ${totalFindings} (C:${bySeverity.critical} H:${bySeverity.high} M:${bySeverity.medium} L:${bySeverity.low}) | Est. Monthly Savings: ${fmtUsd(totalSavings)}`
    );

    for (const f of auditedFiles) {
      if (f.findings.length === 0) continue;
      console.log(`\n${f.path}:`);
      for (const finding of f.findings) {
        const sev = String(finding.severity || 'medium').toUpperCase().padEnd(8);
        const rule = String(finding.ruleId || 'AD000').padEnd(6);
        const save = finding.estMonthlySavingsUsd ? ` (~${fmtUsd(finding.estMonthlySavingsUsd)}/mo)` : '';
        const linePrefix = finding.line ? `L${finding.line} ` : '';
        const label = finding.title || finding.titleEn || finding.titleZh || finding.message || finding.messageEn || '';
        console.log(`  [${sev}] ${rule} ${linePrefix}${label}${save}`);
      }
    }

    if (writtenPatches.length > 0) {
      console.log(`\nPatches written (${writtenPatches.length}):`);
      for (const p of writtenPatches) console.log(`  - ${p}`);
    }

    if (sarifOutPath) {
      console.log(`\nSARIF 2.1.0 report written to: ${sarifOutPath}`);
    }

    if (failedGate) {
      console.error(`\nCI Gate FAILED: found findings at or above severity "${failOn}".`);
    }
  }

  if (failedGate) {
    process.exitCode = 2;
  }
}

async function cmdAnalyze(positionals, flags) {
  const inputFile = positionals[0];
  if (!inputFile) {
    throw new Error('Missing <csv-or-json> argument. Example: actionsdiet analyze samples/saas-team-runs.json');
  }

  const config = loadConfig(flags);
  const { format, jobs } = loadJobsFromFile(inputFile, config.rates);
  const analysis = invokeAnalyze(jobs, [], config.rates);
  const s = analysis.summary || {};

  if (flags['export-md'] && typeof flags['export-md'] === 'string') {
    const outPath = path.resolve(flags['export-md']);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    const simulation = simulateRunnerCosts(analysis, DEFAULT_SIMULATOR_PARAMS, config.rates);
    const md = String(
      generateMarkdownAuditReport({ ...analysis, dashboard: analysis, workflows: [], simulation }, [], simulation) || ''
    );
    fs.writeFileSync(outPath, md, 'utf8');
    if (!flags.json) {
      console.log(`Exported Markdown report to: ${outPath}\n`);
    }
  }

  if (flags.json) {
    console.log(JSON.stringify({ ok: true, format, ...analysis }, null, 2));
    return;
  }

  console.log(`ActionsDiet Billing & Rounding Tax Analysis (${path.basename(inputFile)})\n`);
  console.log(`  Total Jobs / Runs      : ${s.totalJobs ?? jobs.length} jobs (${s.totalRuns ?? 0} runs)`);
  console.log(`  Actual vs Billed Time  : ${round2(s.totalActualMinutes)} min actual -> ${round2(s.totalBilledMinutes)} min billed`);
  console.log(`  Estimated Monthly Cost : ${fmtUsd(s.totalMonthlyCostUsd)}`);
  console.log(
    `  Whole-Minute Tax       : ${fmtUsd(s.roundingTaxUsd)} (${fmtPct(s.roundingTaxPct)} of spend, ${round2(s.roundingWasteMinutes)} min wasted)`
  );
  console.log(
    `  Flaky Retry Waste      : ${fmtUsd(s.flakyWasteUsd)} (${s.flakyRetryCount ?? 0} retries, ${round2(s.flakyWasteMinutes)} min, ${round2(s.flakyDevHoursLost)} dev hrs lost)`
  );

  const runners = Array.isArray(analysis.runnerBreakdown) ? analysis.runnerBreakdown : [];
  if (runners.length > 0) {
    console.log('\nRunner Breakdown:');
    console.log(
      renderTable(
        ['Tier', 'OS', 'Jobs', 'Actual Min', 'Billed Min', 'Cost', 'Share'],
        runners.map((r) => [
          r.label || r.tier,
          r.os,
          String(r.jobs),
          String(round2(r.actualMinutes)),
          String(round2(r.billedMinutes)),
          fmtUsd(r.costUsd),
          fmtPct(r.sharePct),
        ]),
        new Set([2, 3, 4, 5, 6])
      )
    );
  }

  const offenders = Array.isArray(analysis.topRoundingOffenders) ? analysis.topRoundingOffenders.slice(0, 8) : [];
  if (offenders.length > 0) {
    console.log('\nTop Whole-Minute Rounding Tax Offenders:');
    console.log(
      renderTable(
        ['Workflow / Job', 'Runner', 'Runs', 'Avg Sec', 'Waste %', 'Tax/mo'],
        offenders.map((o) => [
          `${o.workflowName} / ${o.jobName}`,
          o.runnerTier,
          String(o.runs),
          `${round2(o.avgSeconds)}s`,
          fmtPct(o.roundingWastePct),
          fmtUsd(o.monthlyRoundingTaxUsd),
        ]),
        new Set([2, 3, 4, 5])
      )
    );
  }
}

async function cmdSimulate(positionals, flags) {
  const inputFile = positionals[0];
  if (!inputFile) {
    throw new Error('Missing <csv-or-json> argument. Example: actionsdiet simulate samples/saas-team-runs.json');
  }

  const config = loadConfig(flags);
  const { jobs } = loadJobsFromFile(inputFile, config.rates);
  const analysis = invokeAnalyze(jobs, [], config.rates);

  const params = {
    ...(DEFAULT_SIMULATOR_PARAMS || {}),
    includeSelfHostedPlatformFee: Boolean(flags['self-hosted-fee']),
  };
  if (flags.hardware !== undefined) params.selfHostedHardwareMonthly = Number(flags.hardware);
  if (flags['per-second-rate'] !== undefined) params.perSecondRate = Number(flags['per-second-rate']);
  if (flags['bare-metal-rate'] !== undefined) params.bareMetalRate = Number(flags['bare-metal-rate']);
  if (flags['bare-metal-speedup'] !== undefined) params.bareMetalSpeedup = Number(flags['bare-metal-speedup']);
  if (flags['yaml-savings-pct'] !== undefined) params.yamlSavingsPct = Number(flags['yaml-savings-pct']);

  const sim = simulateRunnerCosts(analysis, params, config.rates);

  if (flags.json) {
    console.log(JSON.stringify({ ok: true, ...sim }, null, 2));
    return;
  }

  console.log(`ActionsDiet Runner Cost Simulator (${path.basename(inputFile)})`);
  console.log(
    `Baseline Monthly Spend: ${fmtUsd(sim.baselineMonthlyUsd)} | Hardware: ${fmtUsd(params.selfHostedHardwareMonthly ?? 65)}/mo | Self-Hosted $0.002/min Fee: ${params.includeSelfHostedPlatformFee ? 'ON' : 'OFF'}\n`
  );

  const options = Array.isArray(sim.options) ? sim.options : [];
  console.log(
    renderTable(
      ['Option', 'Billing Model', 'Monthly', 'Annual', 'Save/mo', 'Save %', 'Pick'],
      options.map((opt) => [
        opt.name,
        opt.billingModel || '',
        fmtUsd(opt.monthlyUsd),
        fmtUsd(opt.annualUsd),
        fmtUsd(opt.savingsMonthlyUsd),
        fmtPct(opt.savingsPct),
        opt.recommended ? '*' : '',
      ]),
      new Set([2, 3, 4, 5])
    )
  );
}

async function cmdFetch(positionals, flags) {
  const repoInput = positionals[0];
  if (!repoInput) {
    throw new Error('Missing <owner/repo> argument. Example: actionsdiet fetch owner/repo');
  }

  const repo = assertValidRepoSlug(repoInput);

  const token =
    typeof flags.token === 'string' && flags.token.trim()
      ? flags.token.trim()
      : process.env.GITHUB_TOKEN || process.env.GH_TOKEN || undefined;
  const maxRuns = Math.max(1, Math.min(100, Math.floor(Number(flags['max-runs']) || 40)));

  const fetched = await fetchGitHubRepoData({ repo, token, maxRuns });
  const fetchedWorkflows = Array.isArray(fetched?.workflows) ? fetched.workflows : [];
  const fetchedJobs = Array.isArray(fetched?.jobs) ? fetched.jobs : [];

  let savedSummary = null;
  if (flags['save-db']) {
    const { createDatabase } = await import('../server/db.mjs');
    const db = createDatabase(typeof flags.db === 'string' ? flags.db : undefined);
    try {
      const audited = fetchedWorkflows.length > 0 ? db.upsertWorkflowAudits(repo, fetchedWorkflows) : [];
      const batch =
        fetchedJobs.length > 0
          ? db.importJobsBatch({
              sourceType: 'github_api',
              filename: `${repo}@github`,
              repoName: repo,
              jobs: fetchedJobs,
              rowCount: fetchedJobs.length,
            })
          : { insertedCount: 0, skippedDuplicates: 0 };
      db.upsertRepository(repo, { defaultBranch: fetched?.defaultBranch || 'main', sourceType: 'github_api' });
      savedSummary = {
        dbPath: db.dbPath,
        workflowsSaved: audited.length,
        jobsInserted: batch.insertedCount,
        skippedDuplicates: batch.skippedDuplicates,
      };
    } finally {
      db.close();
    }
  }

  const workflowAudits = fetchedWorkflows.map((wf) => {
    const wfPath = wf.path || wf.filename || '.github/workflows/ci.yml';
    const audit = auditWorkflowYaml(String(wf.content || ''), {
      filename: wf.filename || path.basename(wfPath),
      path: wfPath,
    }) || {};
    return {
      path: wfPath,
      score: audit.score ?? 100,
      findingsCount: Array.isArray(audit.findings) ? audit.findings.length : 0,
      estMonthlySavingsUsd: round2(audit.estMonthlySavingsUsd ?? audit.estimatedMonthlySavingsUsd ?? 0),
    };
  });

  const analysis = invokeAnalyze(fetchedJobs, [], DEFAULT_RUNNER_RATES);
  const s = analysis.summary || {};

  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          repo,
          rateLimited: Boolean(fetched?.rateLimited),
          workflowsCount: workflowAudits.length,
          jobsCount: fetchedJobs.length,
          workflowAudits,
          billingSummary: s,
          saved: savedSummary,
        },
        null,
        2
      )
    );
    return;
  }

  console.log(`ActionsDiet Live GitHub Audit: ${repo}`);
  console.log(`  Workflows Audited : ${workflowAudits.length}`);
  console.log(`  Jobs Analyzed     : ${fetchedJobs.length}`);
  console.log(`  Est. Monthly Spend: ${fmtUsd(s.totalMonthlyCostUsd)} (Rounding Tax: ${fmtUsd(s.roundingTaxUsd)})`);
  if (fetched?.rateLimited) {
    console.log('  Notice            : GitHub API rate limit reached; pass --token or set GITHUB_TOKEN for higher limits.');
  }
  if (workflowAudits.length > 0) {
    console.log('');
    console.log(
      renderTable(
        ['Workflow', 'Score', 'Findings', 'Est. Save/mo'],
        workflowAudits.map((w) => [w.path, `${w.score}/100`, String(w.findingsCount), fmtUsd(w.estMonthlySavingsUsd)]),
        new Set([1, 2, 3])
      )
    );
  }
  if (savedSummary) {
    console.log(
      `\nSaved to SQLite (${savedSummary.dbPath}): ${savedSummary.workflowsSaved} workflows, ${savedSummary.jobsInserted} jobs inserted (${savedSummary.skippedDuplicates} duplicates skipped).`
    );
  }
}

export async function runCli(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  if (!command || command === 'help' || command === '--help' || command === '-h') {
    printHelp();
    return;
  }
  if (command === '--version' || command === '-v') {
    console.log(`actionsdiet v${APP_VERSION}`);
    return;
  }

  const { positionals, flags } = parseCliArgs(rest);
  if (flags.help) {
    printHelp();
    return;
  }

  switch (command) {
    case 'lint':
      await cmdLint(positionals, flags);
      break;
    case 'analyze':
      await cmdAnalyze(positionals, flags);
      break;
    case 'simulate':
      await cmdSimulate(positionals, flags);
      break;
    case 'fetch':
      await cmdFetch(positionals, flags);
      break;
    default:
      throw new Error(`Unknown command "${command}". Run "actionsdiet help" to see available commands.`);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runCli().catch((err) => {
    const msg = String(err?.message || err).replace(/\b(ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]+\b/g, '[REDACTED]');
    console.error(`Error: ${msg}`);
    process.exitCode = 1;
  });
}
