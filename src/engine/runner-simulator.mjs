/**
 * ActionsDiet v1.0.0 — 5-Option GitHub Actions Runner Cost Simulator
 * Zero external dependencies, pure Node.js ESM.
 *
 * Compares 5 compute billing architectures using exact actual-second vs
 * whole-minute billed job distributions:
 *   1. github_current    — Current GitHub-hosted baseline (whole-minute ceil billing)
 *   2. github_patched    — GitHub-hosted + ActionsDiet YAML optimization patches
 *   3. per_second_cloud  — Per-second cloud runners (eliminates rounding tax)
 *   4. bare_metal_fast   — High-speed bare-metal runners (speedup + per-second billing)
 *   5. self_hosted       — Self-hosted hardware + toggleable $0.002/min platform fee stress test
 *
 * Exports:
 *   - DEFAULT_SIMULATOR_PARAMS
 *   - sanitizeSimulatorParams(input, base)
 *   - simulateRunnerCosts(analysis, params, rates)
 */

import { DEFAULT_RUNNER_RATES, sanitizeRunnerRates } from './billing-analyzer.mjs';

export const DEFAULT_SIMULATOR_PARAMS = Object.freeze({
  selfHostedHardwareMonthly: 65,
  includeSelfHostedPlatformFee: false,
  selfHostedPlatformFeePerMin: 0.002,
  perSecondRate: 0.0025,
  bareMetalRate: 0.004,
  bareMetalSpeedup: 1.7,
  yamlSavingsPct: null,
});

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

function parseBool(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1;
  if (typeof value === 'string') {
    const s = value.trim().toLowerCase();
    return s === 'true' || s === '1' || s === 'yes' || s === 'on';
  }
  return false;
}

/**
 * Sanitize and clamp runner simulator parameters against defaults.
 */
export function sanitizeSimulatorParams(input = {}, base = DEFAULT_SIMULATOR_PARAMS) {
  const next = {
    ...DEFAULT_SIMULATOR_PARAMS,
    ...(base && typeof base === 'object' ? base : {}),
  };

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return next;
  }

  const numericBounds = [
    ['selfHostedHardwareMonthly', 0, 100000],
    ['selfHostedPlatformFeePerMin', 0, 1],
    ['perSecondRate', 0.0001, 10],
    ['bareMetalRate', 0.0001, 10],
    ['bareMetalSpeedup', 0.5, 20],
  ];

  for (const [key, min, max] of numericBounds) {
    const raw = input[key];
    if (raw !== undefined && raw !== null && raw !== '') {
      const n = Number(raw);
      if (Number.isFinite(n)) {
        next[key] = Math.min(max, Math.max(min, n));
      }
    }
  }

  // Support alias `selfHostedPlatformFeeRate` when `selfHostedPlatformFeePerMin` is not explicitly set
  if (
    input.selfHostedPlatformFeePerMin === undefined &&
    input.selfHostedPlatformFeeRate !== undefined &&
    input.selfHostedPlatformFeeRate !== null &&
    input.selfHostedPlatformFeeRate !== ''
  ) {
    const n = Number(input.selfHostedPlatformFeeRate);
    if (Number.isFinite(n)) {
      next.selfHostedPlatformFeePerMin = Math.min(1, Math.max(0, n));
    }
  }

  if (input.includeSelfHostedPlatformFee !== undefined) {
    next.includeSelfHostedPlatformFee = parseBool(input.includeSelfHostedPlatformFee);
  }

  if (input.yamlSavingsPct !== undefined) {
    if (input.yamlSavingsPct === null || input.yamlSavingsPct === '') {
      next.yamlSavingsPct = null;
    } else {
      const n = Number(input.yamlSavingsPct);
      if (Number.isFinite(n)) {
        next.yamlSavingsPct = round2(Math.min(95, Math.max(0, n)));
      }
    }
  }

  return next;
}

function tierRateFromTable(tier, rates) {
  const direct =
    rates[tier] !== null && rates[tier] !== undefined && rates[tier] !== '' ? Number(rates[tier]) : NaN;
  if (Number.isFinite(direct) && direct >= 0) return direct;
  const s = String(tier || '').toLowerCase();
  if (s.includes('self')) return Number(rates.self_hosted ?? 0);
  if (s.includes('mac') && (s.includes('xl') || s.includes('large') || s.includes('12'))) {
    return Number(rates.macos_xl ?? DEFAULT_RUNNER_RATES.macos_xl);
  }
  if (s.includes('mac')) return Number(rates.macos_3c ?? DEFAULT_RUNNER_RATES.macos_3c);
  if (s.includes('win')) return Number(rates.windows_2c ?? DEFAULT_RUNNER_RATES.windows_2c);
  if (s.includes('8') || s.includes('16')) return Number(rates.linux_8c ?? DEFAULT_RUNNER_RATES.linux_8c);
  if (s.includes('4')) return Number(rates.linux_4c ?? DEFAULT_RUNNER_RATES.linux_4c);
  return Number(rates.linux_2c ?? DEFAULT_RUNNER_RATES.linux_2c);
}

/**
 * Compute weighted 2-core-Linux-equivalent actual minutes from `runnerBreakdown`,
 * preserving relative compute intensity across Linux 4c/8c, Windows, and macOS tiers.
 */
function computeWeightedActualMinutes(analysis, safeRates) {
  const summary = analysis?.summary || {};
  const breakdown = Array.isArray(analysis?.runnerBreakdown) ? analysis.runnerBreakdown : [];
  const baseLinuxRate = Math.max(0.0001, Number(safeRates.linux_2c || DEFAULT_RUNNER_RATES.linux_2c));

  if (breakdown.length === 0) {
    const actual = Math.max(0, Number(summary.totalActualMinutes) || 0);
    const billed = Math.max(0, Number(summary.totalBilledMinutes) || 0);
    const baselineUsd = Math.max(0, Number(summary.totalMonthlyCostUsd) || 0);
    if (actual > 0 && billed > 0 && baselineUsd > 0) {
      // Infer average tier intensity from baseline spend per billed minute
      const avgTierFactor = Math.max(1, baselineUsd / billed / baseLinuxRate);
      return actual * avgTierFactor;
    }
    return actual;
  }

  let totalWeightedActual = 0;
  let totalBreakdownBilledCost = 0;

  for (const row of breakdown) {
    if (!row || typeof row !== 'object') continue;
    const tierRate = tierRateFromTable(row.tier, safeRates);
    const tierActualMin = Math.max(0, Number(row.actualMinutes) || 0);
    const tierCostUsd = Math.max(0, Number(row.costUsd) || 0);
    totalBreakdownBilledCost += tierCostUsd;
    if (tierRate <= 0 || tierActualMin <= 0) continue;
    const tierFactor = tierRate / baseLinuxRate;
    totalWeightedActual += tierActualMin * tierFactor;
  }

  // If summary was scaled to 30 days relative to raw actualMinutes, apply the same period scale
  const summaryMonthlyUsd = Math.max(0, Number(summary.totalMonthlyCostUsd) || 0);
  const rawBilledCostFromBreakdown = breakdown.reduce((sum, row) => {
    const rate = tierRateFromTable(row?.tier, safeRates);
    const mins = Math.max(0, Number(row?.billedMinutes) || 0);
    return sum + mins * rate;
  }, 0);

  if (rawBilledCostFromBreakdown > 0 && summaryMonthlyUsd > 0) {
    const inferredPeriodScale = summaryMonthlyUsd / rawBilledCostFromBreakdown;
    if (Number.isFinite(inferredPeriodScale) && inferredPeriodScale > 0 && Math.abs(inferredPeriodScale - 1) > 0.02) {
      totalWeightedActual *= inferredPeriodScale;
    }
  } else if (totalBreakdownBilledCost === 0 && totalWeightedActual === 0) {
    return Math.max(0, Number(summary.totalActualMinutes) || 0);
  }

  return totalWeightedActual;
}

function resolveEffectiveYamlSavingsPct(summary, safeParams, baselineMonthlyUsd) {
  if (safeParams.yamlSavingsPct !== null && Number.isFinite(safeParams.yamlSavingsPct)) {
    return round2(Math.min(95, Math.max(0, safeParams.yamlSavingsPct)));
  }

  const estYamlUsd = Math.max(0, Number(summary.estimatedYamlSavingsUsd) || 0);
  const roundingUsd = Math.max(0, Number(summary.roundingTaxUsd) || 0);
  const flakyUsd = Math.max(0, Number(summary.flakyWasteUsd) || 0);

  if (baselineMonthlyUsd > 0 && estYamlUsd > 0) {
    const rawPct = (estYamlUsd / baselineMonthlyUsd) * 100;
    return round2(Math.min(65, Math.max(10, rawPct)));
  }

  if (baselineMonthlyUsd > 0 && roundingUsd + flakyUsd > 0) {
    const recoverableFromJobs = roundingUsd * 0.55 + flakyUsd * 0.7;
    const rawPct = (recoverableFromJobs / baselineMonthlyUsd) * 100;
    return round2(Math.min(55, Math.max(15, rawPct)));
  }

  return 30;
}

function buildOption({
  id,
  name,
  nameZh,
  monthlyUsd,
  baselineMonthlyUsd,
  billingModel,
  notes,
  notesZh,
  isBaseline = false,
}) {
  const cleanMonthly = round2(Math.max(0, monthlyUsd));
  const annualUsd = round2(cleanMonthly * 12);
  const savingsMonthlyUsd = isBaseline ? 0 : round2(baselineMonthlyUsd - cleanMonthly);
  const savingsAnnualUsd = isBaseline ? 0 : round2(savingsMonthlyUsd * 12);
  const savingsPct =
    isBaseline || baselineMonthlyUsd <= 0
      ? 0
      : round2((savingsMonthlyUsd / baselineMonthlyUsd) * 100);

  return {
    id,
    name,
    nameEn: name,
    nameZh,
    monthlyUsd: cleanMonthly,
    annualUsd,
    savingsMonthlyUsd,
    savingsAnnualUsd,
    savingsPct,
    billingModel,
    notes,
    notesEn: notes,
    notesZh,
    recommended: false,
  };
}

/**
 * Simulate and compare monthly & annual CI spend across 5 runner architectures.
 * Marks the single lowest-cost non-baseline option with `recommended: true`.
 */
export function simulateRunnerCosts(analysis = {}, params = {}, rates = DEFAULT_RUNNER_RATES) {
  const safeRates = sanitizeRunnerRates(rates);
  const safeParams = sanitizeSimulatorParams(params, DEFAULT_SIMULATOR_PARAMS);
  const summary = analysis?.summary || {};

  const totalJobs = Math.max(0, Number(summary.totalJobs) || 0);
  const totalActualMinutes = Math.max(0, Number(summary.totalActualMinutes) || 0);
  const totalBilledMinutes = Math.max(0, Number(summary.totalBilledMinutes) || 0);
  const baselineMonthlyUsd = round2(Math.max(0, Number(summary.totalMonthlyCostUsd) || 0));

  const hasWorkload =
    totalJobs > 0 || totalActualMinutes > 0 || totalBilledMinutes > 0 || baselineMonthlyUsd > 0;

  const effectiveYamlSavingsPct = resolveEffectiveYamlSavingsPct(summary, safeParams, baselineMonthlyUsd);
  const weightedActualMinutes = computeWeightedActualMinutes(analysis, safeRates);

  // 1. Current GitHub-Hosted Baseline
  const currentMonthly = hasWorkload ? baselineMonthlyUsd : 0;

  // 2. GitHub-Hosted + ActionsDiet YAML Patches
  const patchedMonthly = hasWorkload
    ? round2(Math.max(0, baselineMonthlyUsd * (1 - effectiveYamlSavingsPct / 100)))
    : 0;

  // 3. Per-Second Cloud Runners (zero whole-minute rounding tax)
  const perSecondMonthly = hasWorkload
    ? round2(Math.max(0, weightedActualMinutes * safeParams.perSecondRate))
    : 0;

  // 4. High-Speed Bare-Metal Runners (faster execution + per-second billing)
  const safeSpeedup = Math.max(0.5, safeParams.bareMetalSpeedup);
  const bareMetalMonthly = hasWorkload
    ? round2(Math.max(0, (weightedActualMinutes / safeSpeedup) * safeParams.bareMetalRate))
    : 0;

  // 5. Self-Hosted Hardware (+ optional $0.002/min GitHub control-plane platform fee stress test)
  const platformFeeMonthlyUsd =
    hasWorkload && safeParams.includeSelfHostedPlatformFee
      ? round2(totalBilledMinutes * safeParams.selfHostedPlatformFeePerMin)
      : 0;
  const hardwareMonthlyUsd = hasWorkload ? round2(safeParams.selfHostedHardwareMonthly) : 0;
  const selfHostedMonthly = hasWorkload ? round2(hardwareMonthlyUsd + platformFeeMonthlyUsd) : 0;

  const platformFeeRateLabel = `$${round4(safeParams.selfHostedPlatformFeePerMin)}/min`;

  const options = [
    buildOption({
      id: 'github_current',
      name: 'GitHub-Hosted (Current Baseline)',
      nameZh: 'GitHub 托管 Runner（当前基线）',
      monthlyUsd: currentMonthly,
      baselineMonthlyUsd: currentMonthly,
      billingModel: 'Per-minute (ceil)',
      notes: 'Current spend under GitHub Actions whole-minute ceiling billing without workflow optimizations.',
      notesZh: '当前未优化状态下的 GitHub Actions 整分钟向上取整计费支出。',
      isBaseline: true,
    }),
    buildOption({
      id: 'github_patched',
      name: 'GitHub-Hosted + ActionsDiet Patches',
      nameZh: 'GitHub 托管 + ActionsDiet 补丁瘦身',
      monthlyUsd: patchedMonthly,
      baselineMonthlyUsd: currentMonthly,
      billingModel: `Per-minute (-${round2(effectiveYamlSavingsPct)}% YAML)`,
      notes: `Applies estimated ${round2(effectiveYamlSavingsPct)}% reduction from concurrency cancellation, caching, timeouts, and micro-job consolidation with zero infra migration.`,
      notesZh: `零基础设施迁移：通过并发取消、缓存、超时上限与微 Job 合并，预计节省 ${round2(effectiveYamlSavingsPct)}% 开销。`,
    }),
    buildOption({
      id: 'per_second_cloud',
      name: 'Per-Second Cloud Runners',
      nameZh: '按秒计费云 Runner',
      monthlyUsd: perSecondMonthly,
      baselineMonthlyUsd: currentMonthly,
      billingModel: `Per-second ($${round4(safeParams.perSecondRate)}/min eq.)`,
      notes: 'Bills exact actual seconds executed, eliminating the GitHub whole-minute rounding tax on short jobs.',
      notesZh: '按实际运行秒数精确计费，彻底消除短任务上的整分钟向上取整税。',
    }),
    buildOption({
      id: 'bare_metal_fast',
      name: 'High-Speed Bare-Metal Runners',
      nameZh: '高速裸金属 Runner',
      monthlyUsd: bareMetalMonthly,
      baselineMonthlyUsd: currentMonthly,
      billingModel: `Per-second (${round2(safeSpeedup)}x speed)`,
      notes: `Combines ${round2(safeSpeedup)}x faster single-core & NVMe execution with $${round4(safeParams.bareMetalRate)}/min-equivalent per-second billing.`,
      notesZh: `结合 ${round2(safeSpeedup)}x 高单核与 NVMe 加速及 $${round4(safeParams.bareMetalRate)}/分钟等效按秒计费，缩短等待并降本。`,
    }),
    buildOption({
      id: 'self_hosted',
      name: safeParams.includeSelfHostedPlatformFee
        ? 'Self-Hosted (+ Platform Fee Stress Test)'
        : 'Self-Hosted Dedicated Hardware',
      nameZh: safeParams.includeSelfHostedPlatformFee
        ? '自建物理机/云主机（含平台费压测）'
        : '自建物理机 / 独立服务器 Runner',
      monthlyUsd: selfHostedMonthly,
      baselineMonthlyUsd: currentMonthly,
      billingModel: safeParams.includeSelfHostedPlatformFee
        ? `Fixed $${round2(hardwareMonthlyUsd)}/mo + ${platformFeeRateLabel}`
        : `Fixed $${round2(hardwareMonthlyUsd)}/mo hardware`,
      notes: safeParams.includeSelfHostedPlatformFee
        ? `Fixed $${round2(hardwareMonthlyUsd)}/mo hardware plus $${round2(platformFeeMonthlyUsd)}/mo stress-tested control-plane fee (${round2(totalBilledMinutes)} billed min × ${platformFeeRateLabel}).`
        : `Fixed $${round2(hardwareMonthlyUsd)}/mo dedicated compute budget with zero per-minute GitHub runner fees (toggle the ${platformFeeRateLabel} stress test to model future control-plane pricing).`,
      notesZh: safeParams.includeSelfHostedPlatformFee
        ? `固定 $${round2(hardwareMonthlyUsd)}/月硬件预算，叠加 $${round2(platformFeeMonthlyUsd)}/月控制面平台费压测（${round2(totalBilledMinutes)} 计费分钟 × ${platformFeeRateLabel}）。`
        : `固定 $${round2(hardwareMonthlyUsd)}/月自建算力预算，无按分钟 Runner 费（可开启 ${platformFeeRateLabel} 控制面平台费压测开关）。`,
    }),
  ];

  // Mark the single lowest-cost non-baseline option as recommended
  let bestNonBaseline = null;
  for (const opt of options) {
    if (opt.id === 'github_current') continue;
    if (!bestNonBaseline || opt.monthlyUsd < bestNonBaseline.monthlyUsd) {
      bestNonBaseline = opt;
    }
  }
  if (bestNonBaseline) {
    bestNonBaseline.recommended = true;
  }

  return {
    baselineMonthlyUsd: currentMonthly,
    options,
    assumptions: {
      selfHostedHardwareMonthly: safeParams.selfHostedHardwareMonthly,
      includeSelfHostedPlatformFee: safeParams.includeSelfHostedPlatformFee,
      selfHostedPlatformFeePerMin: safeParams.selfHostedPlatformFeePerMin,
      selfHostedPlatformFeeRate: safeParams.selfHostedPlatformFeePerMin,
      platformFeeMonthlyUsd,
      perSecondRate: safeParams.perSecondRate,
      bareMetalRate: safeParams.bareMetalRate,
      bareMetalSpeedup: safeParams.bareMetalSpeedup,
      yamlSavingsPct: safeParams.yamlSavingsPct,
      effectiveYamlSavingsPct,
      totalActualMinutes: round2(totalActualMinutes),
      totalBilledMinutes: round2(totalBilledMinutes),
      weightedActualMinutes: round2(weightedActualMinutes),
      rates: safeRates,
    },
  };
}
