// ActionsDiet v1.1.0 — Frontend Application (Vanilla ESM, Zero Dependencies, MIT)
// Precision CI FinOps & GitHub Actions Audit Workbench

const DEFAULT_CI_GATE_YAML = `name: ActionsDiet CI Budget Gate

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
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v4
      - uses: gitdawnlab/actionsdiet@v1
        with:
          path: .github/workflows
          fail-on: critical
          sarif-file: actionsdiet.sarif
`;

const SAMPLE_BLOATED_YAML = `name: CI
on: [push, pull_request]

jobs:
  lint:
    runs-on: macos-latest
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

  test:
    runs-on: windows-latest
    strategy:
      matrix:
        node: [18, 20, 22]
        suite: [unit, integration, e2e]
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
        with:
          node-version: \${{ matrix.node }}
      - run: npm install
      - run: npm test
`;

const I18N = {
  en: {
    // Shell & Navigation
    brandSub: "Local-First CI FinOps",
    navOverview: "Overview",
    navWorkflows: "Workflow Audit",
    navRadar: "Rounding & Flaky",
    navImports: "Imports & Fetch",
    navSimulator: "Cost Simulator",
    navExports: "Exports & Gate",
    btnDemoSaas: "SaaS Demo",
    btnDemoMono: "Monorepo Demo",
    btnExportPatch: "Export .patch",
    btnSettings: "Runner Rates",
    btnResetDb: "Reset DB",
    healthOnline: "Local SQLite Online",
    healthOnlineStatic: "Browser Sandbox Online",
    healthOffline: "Backend Unreachable",
    healthChecking: "Connecting...",
    pillLocalSqlite: "100% Local SQLite",
    pillBrowserStatic: "100% Client-Side Browser",
    pillMit: "MIT Open Source",
    pillZeroUpload: "Zero Cloud Upload",
    staticModeBanner:
      "Live Browser Playground — All YAML auditing, billing math, and patches run 100% locally in your browser (localStorage). Zero data leaves your device.",
    pillWorkflows: "{n} Workflows",
    pillJobs: "{n} Jobs",
    dbMetaSummary: "{workflows} workflows · {jobs} jobs · {findings} findings",
    dbMetaEmpty: "Empty local workspace",

    // View Titles
    titleOverview: "CI Cost & Audit Overview",
    titleWorkflows: "Workflow YAML Audit & Auto-Diet Patches",
    titleRadar: "Whole-Minute Rounding Tax & Flaky Radar",
    titleImports: "Billing Imports, Live GitHub Fetch & Job Ledger",
    titleSimulator: "Compute Migration Savings Simulator",
    titleExports: "Reports, Atomic Backup & CI Budget Gate",

    // Overview Empty Hero
    heroTitle: "Stop Paying GitHub Actions Whole-Minute Rounding Tax",
    heroDesc:
      "ActionsDiet audits your .github/workflows YAML across 18 cost-leak rules, measures hidden whole-minute billing inflation and flaky retry burn, simulates runner migrations, and generates merge-ready Unified Diff patches — 100% locally in SQLite.",
    heroCtaSaas: "Load 12-Dev SaaS Team Demo",
    heroCtaMono: "Load OSS Monorepo Demo",
    heroCtaUpload: "Audit Workflow YAML",
    heroCtaImport: "Import Billing CSV / Fetch Repo",
    heroFeature1Title: "18 YAML Rules & Auto .patch",
    heroFeature1Desc: "Catch missing timeout-minutes, concurrency leaks, 10x macOS misuse, and micro-job tax.",
    heroFeature2Title: "Rounding Tax & Flaky Radar",
    heroFeature2Desc: "Compare exact job seconds vs GitHub whole-minute billing and quantify lost dev wait hours.",
    heroFeature3Title: "5-Option Compute Simulator",
    heroFeature3Desc: "Stress-test the self-hosted $0.002/min platform fee, per-second runners, and bare-metal speedups.",

    // Overview KPIs
    kpiMonthlySpend: "Monthly CI Spend",
    kpiMonthlySpendSub: "Actual {actual} vs Billed {billed} ({jobs} jobs)",
    kpiRoundingTax: "Whole-Minute Rounding Tax",
    kpiRoundingTaxSub: "{waste} wasted · {pct} of monthly bill",
    kpiFlakyTax: "Flaky Retry Tax",
    kpiFlakyTaxSub: "{retries} retries · {hours} dev wait lost",
    kpiRecoverable: "Est. Monthly Recoverable",
    kpiRecoverableSub: "{annual}/yr · {findings} findings ({critical} critical)",

    // Overview Charts & Panels
    chartTitle: "Daily Compute vs. Whole-Minute Rounding Waste",
    chartSubtitle: "Stacked minutes per day across all tracked workflow jobs",
    chartLegendActual: "Effective Compute (min)",
    chartLegendWaste: "Rounding Waste (min)",
    chartNoTrend: "No job run timing data yet. Load a demo dataset, import a billing CSV, or fetch a GitHub repository.",
    chartTipDate: "Date",
    chartTipActual: "Actual Compute",
    chartTipBilled: "Billed Minutes",
    chartTipWaste: "Rounding Waste",
    chartTipCost: "Est. Cost",
    chartTipJobs: "Jobs",

    runnerBreakdownTitle: "Runner Tier Cost Distribution",
    runnerBreakdownSubtitle: "2026 pricing tiers across Linux, Windows, and macOS",
    runnerEmpty: "No runner usage records yet.",
    runnerJobsMeta: "{jobs} jobs · {actual} actual / {billed} billed",

    actionQueueTitle: "Top Priority Diet Action Queue",
    actionQueueSubtitle: "Highest-impact YAML findings ready for one-click diff patching",
    actionQueueEmpty: "No open workflow findings. Upload or paste a workflow YAML to begin auditing.",
    btnInspectDiff: "Inspect Diff",
    btnQuickDrawer: "Details",
    colSeverity: "Severity",
    colRule: "Rule",
    colTarget: "Repository / Workflow",
    colFinding: "Finding",
    colSavings: "Est. Savings",
    colAction: "Action",

    // Workflows View
    wfComposerTitle: "Audit Workflow YAML & Generate Diet Patch",
    wfComposerSubtitle: "Drag & drop .yml/.yaml files or paste directly — runs 18 static rules locally",
    wfDropTitle: "Drop .github/workflows/*.yml files here",
    wfDropHint: "Supports multiple .yml / .yaml files · Processed 100% locally",
    wfBrowseFiles: "Choose YAML Files",
    wfStagedFiles: "Staged Files ({n})",
    wfClearStaged: "Clear",
    wfRepoLabel: "Repository Name",
    wfPathLabel: "Workflow File Path",
    wfPasteLabel: "Or Paste Workflow YAML",
    wfPastePlaceholder: "Paste your .github/workflows/*.yml content here...",
    wfLoadSampleYaml: "Insert Bloated Sample YAML",
    wfAuditBtn: "Audit & Generate Diet Patch",
    wfAuditing: "Auditing...",
    wfListTitle: "Audited Workflows ({n})",
    wfSearchPlaceholder: "Filter workflows by repo, path, or rule...",
    wfListEmpty: "No workflows audited yet. Drop a .yml file, paste YAML above, or load a demo preset.",
    wfScoreLabel: "Health Score",
    wfSavingsMo: "{usd}/mo est.",
    wfFindingsCount: "{n} findings",
    wfSelectPrompt: "Select an audited workflow on the left to inspect findings and Unified Diff patches.",
    wfBtnCopyPatch: "Copy .patch",
    wfBtnDownloadPatch: "Download .patch",
    wfBtnDownloadYaml: "Download Fixed .yml",
    wfBtnDelete: "Delete",
    wfFindingsHeading: "Detected Cost & Reliability Findings ({n})",
    wfNoFindings: "Zero issues detected! This workflow is already lean and follows all 18 ActionsDiet rules.",
    wfLinePrefix: "Line {line}",
    wfTabDiff: "Unified Diff (.patch)",
    wfTabPatched: "Patched YAML",
    wfTabRaw: "Original YAML",
    wfCopyCode: "Copy Code",
    wfNoDiffMsg: "No patch modifications required — original YAML is already optimal.",
    wfSuggestionLabel: "Fix:",
    wfHealthGood: "Healthy",
    wfHealthWarn: "Needs Diet",
    wfHealthBad: "High Cost Leak",

    // Radar View
    radarSummaryRounding: "Monthly Rounding Tax",
    radarSummaryFlaky: "Monthly Flaky Retry Burn",
    radarSummaryCombined: "Combined Runtime Waste",
    radarSummaryRoundingSub: "{waste} billed-but-idle minutes ({pct})",
    radarSummaryFlakySub: "{retries} flaky reruns · {hours} engineer hours",
    radarSummaryCombinedSub: "{annual}/yr recoverable runtime waste",
    radarTabAll: "Both Radars",
    radarTabRounding: "Rounding Tax Top Offenders ({n})",
    radarTabFlaky: "Flaky Retry Leaderboard ({n})",
    radarSearchPlaceholder: "Filter jobs by repo, workflow, job, or runner...",
    radarRoundingTitle: "Whole-Minute Rounding Tax — Top Offending Short Jobs",
    radarRoundingDesc:
      "GitHub bills every job rounded UP to the next whole minute. A 14s job pays for 60s (76.7% waste). Consolidating micro-jobs or switching to per-second runners eliminates this tax.",
    radarRoundingEmpty: "No rounding tax offenders recorded yet. Load demo data or import job timings.",
    radarFlakyTitle: "Flaky Retry Leaderboard — Re-Run Burn & Dev Wait Loss",
    radarFlakyDesc:
      "Jobs with repeated run attempts or failure-then-pass retries on the same commit inflate CI spend and stall engineering velocity.",
    radarFlakyEmpty: "No flaky retry patterns detected in current dataset.",
    colRepoWorkflowJob: "Repo / Workflow / Job",
    colRunnerTier: "Runner Tier",
    colRuns: "Runs",
    colAvgActualVsBilled: "Avg Actual vs Billed",
    colWasteRate: "Rounding Waste %",
    colMonthlyTax: "Monthly Tax",
    colFlakyRetries: "Flaky / Total",
    colFlakyRate: "Retry Rate",
    colWasteMin: "Wasted Min",
    colWasteUsd: "Wasted USD",
    colDevHours: "Dev Wait Lost",

    // Imports View
    importGhTitle: "Live Read-Only GitHub Repository Fetch",
    importGhSubtitle: "Pull .github/workflows/*.yml and recent job run timings directly from api.github.com",
    importGhRepoLabel: "Repository (owner/repo)",
    importGhRepoPlaceholder: "e.g. gitdawnlab/subcreepguard",
    importGhTokenLabel: "Optional Read-Only GH_TOKEN",
    importGhTokenPlaceholder: "ghp_... (leave blank for public repos)",
    importGhTokenNotice:
      "Security guarantee: Your token is used ONLY for this local direct request to api.github.com and is NEVER written to SQLite, localStorage, or disk.",
    importGhMaxRunsLabel: "Max Recent Runs",
    importGhSubmit: "Fetch & Audit Repo",
    importGhFetching: "Fetching from GitHub...",
    importGhShowToken: "Show",
    importGhHideToken: "Hide",

    importLocalTitle: "Local Offline Import (Billing CSV / Runs JSON)",
    importLocalSubtitle: "Auto-detects GitHub Actions Billing CSV or Job Runs JSON with idempotent deduplication",
    importDropTitle: "Drop Billing .csv or Runs .json file here",
    importDropHint: "Format is detected automatically · Duplicate jobs are skipped idempotently",
    importBrowseBtn: "Choose CSV / JSON File",
    importRepoOverride: "Optional Repo Label",
    importRepoOverridePlaceholder: "e.g. acme/api-service",
    importPasteLabel: "Or Paste CSV / JSON Directly",
    importPastePlaceholder: "Paste GitHub Billing CSV rows or Actions Runs JSON array...",
    importSubmitBtn: "Import Data Locally",
    importImporting: "Importing...",
    importReportTitle: "Latest Import Report",
    importReportInserted: "Inserted",
    importReportSkipped: "Duplicates Skipped",
    importReportTotal: "Total Processed",
    importReportWorkflows: "Workflows Audited",
    importReportRateLimited: "GitHub API rate limit reached — partial data imported. Provide a read-only token for higher limits.",
    importReportWarnings: "Notes: {notes}",

    importBatchesTitle: "Recent Import Batches ({n})",
    ledgerTitle: "Job Run Cost & Timing Ledger",
    ledgerCount: "Showing {shown} of {total} jobs",
    ledgerSearchPlaceholder: "Search job, workflow, repo, or commit SHA (press /)",
    ledgerAllRepos: "All Repositories",
    ledgerAllRunners: "All Runner Tiers",
    ledgerFlakyOnly: "Flaky Retries Only",
    ledgerEmpty: "No matching job runs found. Adjust filters or import billing/run telemetry above.",
    colConclusion: "Status",
    colDuration: "Exact Sec",
    colBilledMin: "Billed Min",
    colRoundingWaste: "Waste Sec",
    colEstCost: "Est. Cost",
    badgeFlaky: "FLAKY",

    // Simulator View
    simControlsTitle: "Compute Migration Parameters",
    simControlsSubtitle: "Adjust runner pricing and stress-test assumptions — updates live",
    simResetParams: "Reset Defaults",
    simStressTitle: "Stress Test: Assume GitHub Enables Self-Hosted $0.002/min Platform Fee",
    simStressDesc:
      "GitHub previously proposed a $0.002/min control-plane fee on private self-hosted runners (postponed, not cancelled). Toggle this switch to instantly measure its monthly and annual budget impact.",
    simStressOn: "Platform Fee ACTIVE ($0.002/min)",
    simStressOff: "Platform Fee OFF ($0.000/min)",
    simHardwareLabel: "Self-Hosted Hardware Monthly ($)",
    simPlatformFeeLabel: "Platform Fee Rate ($/min)",
    simPerSecLabel: "Per-Second Cloud Runner ($/min)",
    simBareMetalRateLabel: "Bare-Metal Runner Rate ($/min)",
    simBareMetalSpeedupLabel: "Bare-Metal Speedup Factor (x)",
    simYamlSavingsLabel: "YAML Diet Reduction (%)",
    simRecLabel: "Lowest-Cost Recommended Architecture",
    simRecSaves: "Saves {annual}/yr ({pct} vs current GitHub hosted baseline)",
    simRecBaseline: "Current baseline is already the lowest cost for this workload.",
    simChartTitle: "5-Option Monthly CI Cost Comparison",
    simChartSubtitle: "Scaled against current GitHub hosted baseline ({baseline}/mo)",
    simBaselineBadge: "Baseline",
    simRecommendedBadge: "Lowest Cost",
    simMonthly: "/mo",
    simAnnual: "/yr",
    simSavePerYr: "Save {annual}/yr ({pct})",
    simMorePerYr: "+{annual}/yr vs baseline",
    simNoData: "Load a demo dataset or import job timing data to run accurate compute migration simulations.",

    // Exports View
    expReportTitle: "Markdown Executive Audit Report",
    expReportDesc: "Complete executive summary, rounding tax math, flaky hotspots, and top workflow recommendations.",
    expCsvTitle: "Job Cost & Rounding Ledger (CSV)",
    expCsvDesc: "UTF-8 BOM spreadsheet-ready ledger with exact seconds, billed minutes, rounding waste, and USD cost.",
    expPatchTitle: "Combined YAML Diet Patch Bundle (.patch)",
    expPatchDesc: "Single merge-ready Unified Diff containing all auto-generated workflow optimizations.",
    expBackupTitle: "Full Local Database Backup (JSON)",
    expBackupDesc: "Complete snapshot of repositories, audited workflows, job runs, batches, and rate settings.",
    expSarifTitle: "GitHub Code Scanning SARIF (SARIF 2.1.0)",
    expSarifDesc: "Standard SARIF 2.1.0 findings report compatible with GitHub Security / Code Scanning and IDE linters.",
    expBtnDownload: "Download",
    expBtnSaveDisk: "Save to exports/",
    expSavedAt: "Saved to: {path}",

    restoreTitle: "Atomic Backup Restore (backup.json)",
    restoreDesc:
      "Restore a previously exported ActionsDiet backup.json into your local SQLite database in a single atomic transaction.",
    restoreChooseBtn: "Choose backup.json",
    restoreDropHint: "Select or drop a valid ActionsDiet backup.json file",

    gateTitle: "GitHub Actions CI Budget Gate",
    gateDesc:
      "Drop this zero-dependency workflow into .github/workflows/actionsdiet-gate.yml to block critical CI cost regressions on every pull request.",
    gateCopyBtn: "Copy Gate YAML",
    gateDownloadBtn: "Download .yml",
    gateSaveBtn: "Save to exports/",

    // Settings Modal
    modalSettingsTitle: "2026 Local Runner Pricing & Defaults",
    modalSettingsIntro:
      "Customize per-minute runner rates stored locally in SQLite. Changes immediately recalculate dashboard costs and simulations.",
    modalSettingsRatesSection: "Runner Tier Rates (USD / billed minute)",
    modalSettingsSimSection: "Simulator Default Parameters",
    modalBtnSave: "Save Settings",
    modalBtnCancel: "Cancel",

    // Confirm Modals
    modalResetTitle: "Reset Local SQLite Database?",
    modalResetBody:
      "This will permanently clear all audited workflows, imported job runs, and batch logs from your local SQLite file. Custom pricing settings are preserved.",
    modalResetConfirm: "Yes, Reset Database",

    modalDeleteWfTitle: "Delete Audited Workflow?",
    modalDeleteWfBody: "Remove {path} ({repo}) and its audit findings from the local database?",
    modalDeleteWfConfirm: "Delete Workflow",

    modalRestoreTitle: "Confirm Atomic Backup Restore",
    modalRestoreBody:
      "Restoring {filename} will replace current local workflows, job runs, and batches in one atomic transaction.",
    modalRestoreStats: "Backup contains: {workflows} workflows · {jobs} job runs · {batches} import batches",
    modalRestoreConfirm: "Restore Backup",

    // Drawer Details
    drawerJobTitle: "Job Run Telemetry Breakdown",
    drawerFindingTitle: "Audit Rule Breakdown",
    drawerOffenderTitle: "Rounding Tax Job Deep-Dive",
    drawerFieldRepo: "Repository",
    drawerFieldWorkflow: "Workflow",
    drawerFieldJob: "Job Name",
    drawerFieldRunner: "Runner Tier / OS",
    drawerFieldStatus: "Status / Conclusion",
    drawerFieldAttempt: "Run Attempt",
    drawerFieldCommit: "Commit SHA",
    drawerFieldStarted: "Started At",
    drawerFieldDuration: "Exact Duration",
    drawerFieldBilled: "Billed Whole Minutes",
    drawerFieldWaste: "Rounding Waste",
    drawerFieldCost: "Estimated Cost",
    drawerMathFormula: "Billing Math",
    drawerMathDesc: "ceil({sec}s / 60) = {min} min × rate → {waste}s ({pct}) paid-but-unused",
    drawerOpenWorkflowBtn: "Open Full Workflow Diff",

    // Toasts & Errors
    toastDemoLoaded: "Loaded {preset} demo: {wf} workflows, {jobs} job runs.",
    toastDbReset: "Local database cleared.",
    toastWorkflowAudited: "Audited {count} workflow(s): {findings} findings, est. {usd}/mo recoverable.",
    toastWorkflowDeleted: "Deleted workflow from local database.",
    toastImportDone: "Imported {inserted} job(s) ({skipped} duplicate(s) skipped).",
    toastGhFetched: "Fetched {repo}: {wf} workflow(s), {jobs} new job(s).",
    toastCopied: "Copied to clipboard.",
    toastCopyFailed: "Clipboard access denied by browser.",
    toastSavedDisk: "Saved locally to {path}",
    toastDownloadStarted: "Download started: {filename}",
    toastSettingsSaved: "Local runner rates & defaults updated.",
    toastRestoreDone: "Restored {wf} workflows, {jobs} jobs, {batches} batches.",
    toastNoWorkflowsPatch: "No audited workflows yet. Audit a YAML or load a demo preset first.",
    toastInvalidJson: "Invalid JSON syntax: {err}",
    toastNeedYaml: "Drop at least one .yml/.yaml file or paste workflow YAML first.",
    toastNeedRepo: "Please enter a GitHub repository in owner/repo format.",
    toastNeedImportData: "Drop a CSV/JSON file or paste billing/run data first.",
    toastErrorPrefix: "Request failed: {err}",
    sevCritical: "CRITICAL",
    sevHigh: "HIGH",
    sevMedium: "MEDIUM",
    sevLow: "LOW",
  },

  zh: {
    // Shell & Navigation
    brandSub: "本地优先 CI FinOps 审计台",
    navOverview: "总览仪表盘",
    navWorkflows: "工作流审计",
    navRadar: "取整税与Flaky",
    navImports: "导入与拉库",
    navSimulator: "省钱模拟器",
    navExports: "导出与门禁",
    btnDemoSaas: "12人SaaS演练",
    btnDemoMono: "Monorepo演练",
    btnExportPatch: "导出 .patch",
    btnSettings: "费率设置",
    btnResetDb: "清空库",
    healthOnline: "本地 SQLite 正常",
    healthOnlineStatic: "浏览器本地沙箱在线",
    healthOffline: "后端连接断开",
    healthChecking: "连接中...",
    pillLocalSqlite: "100% 本地 SQLite",
    pillBrowserStatic: "100% 浏览器本地运行",
    pillMit: "MIT 开源免费",
    pillZeroUpload: "零云端上传",
    staticModeBanner:
      "浏览器在线演练模式 — 全部 YAML 体检、账单取整核算与补丁生成均 100% 在浏览器本地（localStorage）运行，零数据上传。",
    pillWorkflows: "{n} 个工作流",
    pillJobs: "{n} 条跑批",
    dbMetaSummary: "{workflows} 工作流 · {jobs} 跑批 · {findings} 病灶",
    dbMetaEmpty: "当前本地库为空",

    // View Titles
    titleOverview: "CI 账单总览与瘦身指挥台",
    titleWorkflows: "工作流 YAML 深度审计与一键瘦身补丁",
    titleRadar: "整分钟向上取整税与 Flaky 脆弱重跑雷达",
    titleImports: "账单导入、实时 GitHub 拉库与跑批明细",
    titleSimulator: "多方案算力迁移省钱模拟器",
    titleExports: "报告导出、事务备份恢复与 CI 预算门禁",

    // Overview Empty Hero
    heroTitle: "揪出 GitHub Actions 整分钟向上取整税与隐形账单漏洞",
    heroDesc:
      "ActionsDiet 在本地以 18 条硬核规则体检 .github/workflows YAML、精确量化整分钟取整浪费与 Flaky 重跑工时损失、对比 5 套算力迁移方案，并一键生成可合并的 Unified Diff 瘦身补丁——100% 本地 SQLite，零云端上传。",
    heroCtaSaas: "加载 12 人 SaaS 团队演练",
    heroCtaMono: "加载开源 Monorepo 演练",
    heroCtaUpload: "上传 / 粘贴工作流 YAML",
    heroCtaImport: "导入账单 CSV / 拉取仓库",
    heroFeature1Title: "18 项 YAML 体检 + .patch 补丁",
    heroFeature1Desc: "精准定位缺失 timeout-minutes、并发重跑、10 倍价 macOS 误用与微 Job 拆分税。",
    heroFeature2Title: "整分钟取整税 & Flaky 雷达",
    heroFeature2Desc: "逐笔对比真实秒数与 GitHub 整分钟计费，量化烧掉的美元与工程师等待工时。",
    heroFeature3Title: "5 套算力迁移省钱模拟器",
    heroFeature3Desc: "一键压力测试自托管 $0.002/min 平台费、按秒计费云 Runner 与裸金属加速。",

    // Overview KPIs
    kpiMonthlySpend: "月度 CI 总账单",
    kpiMonthlySpendSub: "实跑 {actual} vs 计费 {billed}（共 {jobs} 次 Job）",
    kpiRoundingTax: "整分钟向上取整税",
    kpiRoundingTaxSub: "白付 {waste} · 占总账单 {pct}",
    kpiFlakyTax: "Flaky 脆弱重跑税",
    kpiFlakyTaxSub: "重跑 {retries} 次 · 浪费工程师 {hours}",
    kpiRecoverable: "预计月度可省金额",
    kpiRecoverableSub: "年化可省 {annual} · 共 {findings} 项病灶（{critical} 严重）",

    // Overview Charts & Panels
    chartTitle: "每日有效计算时长 vs 整分钟取整浪费趋势",
    chartSubtitle: "按日堆叠统计实际跑批分钟与向上取整空付分钟",
    chartLegendActual: "实际有效计算 (分钟)",
    chartLegendWaste: "整分钟取整浪费 (分钟)",
    chartNoTrend: "暂无 Job 耗时趋势数据。请加载演练样本、导入账单 CSV，或直接拉取 GitHub 仓库。",
    chartTipDate: "日期",
    chartTipActual: "实跑计算",
    chartTipBilled: "计费整分钟",
    chartTipWaste: "取整浪费",
    chartTipCost: "估算费用",
    chartTipJobs: "Job 数",

    runnerBreakdownTitle: "Runner 档位成本占比分布",
    runnerBreakdownSubtitle: "基于 2026 费率拆解 Linux / Windows / macOS 支出",
    runnerEmpty: "暂无 Runner 档位统计数据。",
    runnerJobsMeta: "{jobs} 次 · 实跑 {actual} / 计费 {billed}",

    actionQueueTitle: "最高优先级瘦身行动队列",
    actionQueueSubtitle: "按预计月省金额排序，点击直达对应工作流 Diff 补丁",
    actionQueueEmpty: "暂无待处理工作流病灶。上传或粘贴工作流 YAML 即可开始审计。",
    btnInspectDiff: "查看 Diff 补丁",
    btnQuickDrawer: "详情",
    colSeverity: "严重度",
    colRule: "规则",
    colTarget: "仓库 / 工作流",
    colFinding: "病灶说明",
    colSavings: "预估月省",
    colAction: "操作",

    // Workflows View
    wfComposerTitle: "审计工作流 YAML 并生成瘦身补丁",
    wfComposerSubtitle: "支持拖拽多选 .yml/.yaml 文件或直接粘贴，纯本地执行 18 条规则体检",
    wfDropTitle: "拖拽 .github/workflows/*.yml 文件到此处",
    wfDropHint: "支持一次多选多个 .yml / .yaml 文件 · 全程本地解析不上传",
    wfBrowseFiles: "选择 YAML 文件",
    wfStagedFiles: "已选文件 ({n})",
    wfClearStaged: "清空",
    wfRepoLabel: "仓库名称",
    wfPathLabel: "工作流文件路径",
    wfPasteLabel: "或直接粘贴工作流 YAML",
    wfPastePlaceholder: "在此粘贴 .github/workflows/*.yml 内容...",
    wfLoadSampleYaml: "填入典型臃肿示例 YAML",
    wfAuditBtn: "立即审计并生成瘦身补丁",
    wfAuditing: "审计中...",
    wfListTitle: "已审计工作流 ({n})",
    wfSearchPlaceholder: "按仓库、文件名或规则 ID 筛选...",
    wfListEmpty: "尚未审计任何工作流。请拖入 .yml 文件、粘贴 YAML 或加载演练数据。",
    wfScoreLabel: "健康分",
    wfSavingsMo: "预估省 {usd}/月",
    wfFindingsCount: "{n} 项病灶",
    wfSelectPrompt: "点击左侧任意工作流卡片，查看全部病灶与高亮 Unified Diff 补丁。",
    wfBtnCopyPatch: "复制 .patch",
    wfBtnDownloadPatch: "下载 .patch",
    wfBtnDownloadYaml: "下载修复后 .yml",
    wfBtnDelete: "删除",
    wfFindingsHeading: "检出病灶明细（按严重度排序 · 共 {n} 项）",
    wfNoFindings: "零病灶！该工作流已非常精干，全部通过 18 条 ActionsDiet 规则检查。",
    wfLinePrefix: "第 {line} 行",
    wfTabDiff: "高亮 Unified Diff (.patch)",
    wfTabPatched: "完整修复后 YAML",
    wfTabRaw: "原始 YAML",
    wfCopyCode: "复制代码",
    wfNoDiffMsg: "无需改动——当前工作流 YAML 已经足够精简。",
    wfSuggestionLabel: "修复建议：",
    wfHealthGood: "健康精简",
    wfHealthWarn: "有优化空间",
    wfHealthBad: "高额账单漏洞",

    // Radar View
    radarSummaryRounding: "月度整分钟取整税",
    radarSummaryFlaky: "月度 Flaky 重跑损耗",
    radarSummaryCombined: "运行时可回收总浪费",
    radarSummaryRoundingSub: "白付 {waste} 空转分钟（占 {pct}）",
    radarSummaryFlakySub: "重跑 {retries} 次 · 消耗工程师 {hours}",
    radarSummaryCombinedSub: "年化可省 {annual} 运行时浪费",
    radarTabAll: "全景双雷达",
    radarTabRounding: "取整税罪魁短 Job ({n})",
    radarTabFlaky: "Flaky 脆弱重跑榜 ({n})",
    radarSearchPlaceholder: "按仓库、工作流、Job 名或 Runner 筛选...",
    radarRoundingTitle: "整分钟向上取整税 Top 罪魁短 Job",
    radarRoundingDesc:
      "GitHub Actions 对每个 Job 按整分钟向上取整计费：14 秒的短 Job 也要付 60 秒费用（浪费率 76.7%）。合并微 Job 或切换按秒计费 Runner 可彻底消除此税。",
    radarRoundingEmpty: "暂无取整税罪魁记录。请加载演练数据或导入 Job 耗时记录。",
    radarFlakyTitle: "Flaky 脆弱重跑排行榜 — 重跑成本与工程师工时损耗",
    radarFlakyDesc:
      "同一提交失败后重跑或 run_attempt > 1 的脆弱任务不仅双倍消耗 Runner 分钟，还直接拖慢研发交付节奏。",
    radarFlakyEmpty: "当前数据集中暂未发现 Flaky 重跑任务。",
    colRepoWorkflowJob: "仓库 / 工作流 / Job",
    colRunnerTier: "Runner 档位",
    colRuns: "运行次数",
    colAvgActualVsBilled: "平均实跑 vs 计费",
    colWasteRate: "取整浪费率",
    colMonthlyTax: "月度取整税",
    colFlakyRetries: "重跑 / 总次",
    colFlakyRate: "失败重跑率",
    colWasteMin: "浪费分钟",
    colWasteUsd: "浪费美元",
    colDevHours: "损失工时",

    // Imports View
    importGhTitle: "在线拉取 GitHub 仓库（只读直连）",
    importGhSubtitle: "直连 api.github.com 拉取真实工作流 YAML 与近期 Job 耗时并自动审计",
    importGhRepoLabel: "仓库地址 (owner/repo)",
    importGhRepoPlaceholder: "例如：gitdawnlab/subcreepguard",
    importGhTokenLabel: "可选只读 GH_TOKEN",
    importGhTokenPlaceholder: "ghp_...（公开仓库可留空）",
    importGhTokenNotice:
      "安全承诺：Token 仅用于本次本地直连 api.github.com，绝不落盘到 SQLite、localStorage 或任何日志。",
    importGhMaxRunsLabel: "拉取近期跑批数",
    importGhSubmit: "立即拉取并审计",
    importGhFetching: "正在拉取 GitHub 数据...",
    importGhShowToken: "显示",
    importGhHideToken: "隐藏",

    importLocalTitle: "本地离线导入（账单 CSV / 跑批 JSON）",
    importLocalSubtitle: "自动识别 GitHub Billing CSV 或 Runs JSON，内置幂等去重跳过重复记录",
    importDropTitle: "拖拽账单 .csv 或跑批 .json 文件到此",
    importDropHint: "自动识别 JSON / CSV 格式并路由解析 · 重复数据幂等跳过",
    importBrowseBtn: "选择 CSV / JSON 文件",
    importRepoOverride: "可选仓库标注名",
    importRepoOverridePlaceholder: "例如：acme/api-service",
    importPasteLabel: "或直接粘贴 CSV / JSON 文本",
    importPastePlaceholder: "在此粘贴 GitHub Actions Billing CSV 或 Runs JSON 内容...",
    importSubmitBtn: "开始本地导入",
    importImporting: "导入中...",
    importReportTitle: "最新导入战报",
    importReportInserted: "新增入库",
    importReportSkipped: "幂等去重跳过",
    importReportTotal: "扫描总行数",
    importReportWorkflows: "已审计工作流",
    importReportRateLimited: "已触发 GitHub API 匿名限流，仅导入部分数据。填入只读 Token 可提升配额。",
    importReportWarnings: "提示：{notes}",

    importBatchesTitle: "近期导入批次记录 ({n})",
    ledgerTitle: "Job 耗时与成本明细台账",
    ledgerCount: "显示 {shown} / 共 {total} 条",
    ledgerSearchPlaceholder: "搜索 Job、工作流、仓库或 Commit SHA（按 / 聚焦）",
    ledgerAllRepos: "全部仓库",
    ledgerAllRunners: "全部 Runner 档位",
    ledgerFlakyOnly: "仅看 Flaky 重跑",
    ledgerEmpty: "没有匹配的 Job 记录。请调整筛选条件或先导入账单/跑批数据。",
    colConclusion: "状态",
    colDuration: "实跑秒数",
    colBilledMin: "计费整分钟",
    colRoundingWaste: "取整浪费秒",
    colEstCost: "估算成本",
    badgeFlaky: "重跑",

    // Simulator View
    simControlsTitle: "算力迁移调参面板",
    simControlsSubtitle: "拖动滑块或切换压力测试开关，实时测算 5 套方案月度与年度成本",
    simResetParams: "恢复默认参数",
    simStressTitle: "压力测试：假设 GitHub 启用自托管 $0.002/min 平台费",
    simStressDesc:
      "GitHub 曾公布拟对私有仓库自托管 Runner 收取 $0.002/min 平台控制面费用（目前延期但未取消）。一键开启即可量化其月度与年度账单冲击。",
    simStressOn: "平台费已启用 ($0.002/min)",
    simStressOff: "平台费关闭 ($0.000/min)",
    simHardwareLabel: "自托管硬件月租 ($)",
    simPlatformFeeLabel: "自托管平台费单价 ($/min)",
    simPerSecLabel: "按秒计费云 Runner 单价 ($/min)",
    simBareMetalRateLabel: "裸金属高速 Runner 单价 ($/min)",
    simBareMetalSpeedupLabel: "裸金属加速倍数 (x)",
    simYamlSavingsLabel: "YAML 瘦身预计减耗 (%)",
    simRecLabel: "推荐最低成本架构方案",
    simRecSaves: "年化可省 {annual}（较当前 GitHub 托管直降 {pct}）",
    simRecBaseline: "当前基准方案已是该负载下的最低成本。",
    simChartTitle: "5 套算力方案月度成本横向对比",
    simChartSubtitle: "以当前 GitHub 官方托管现状（{baseline}/月）为基准缩放",
    simBaselineBadge: "当前现状",
    simRecommendedBadge: "最低成本推荐",
    simMonthly: "/月",
    simAnnual: "/年",
    simSavePerYr: "年省 {annual}（-{pct}）",
    simMorePerYr: "较现状多 {annual}/年",
    simNoData: "请先加载演练样本或导入 Job 耗时数据，以基于真实秒级耗时运行省钱模拟。",

    // Exports View
    expReportTitle: "Markdown 执行审计报告",
    expReportDesc: "包含账单全景摘要、整分钟取整税核算、Flaky 热点榜与工作流优先瘦身清单。",
    expCsvTitle: "Job 成本与取整明细 CSV",
    expCsvDesc: "带 UTF-8 BOM 可直接用 Excel 打开，含精确秒数、计费分钟、取整浪费秒与估算成本。",
    expPatchTitle: "合并 YAML 瘦身补丁包 (.patch)",
    expPatchDesc: "汇总全部已审计工作流的 Unified Diff 补丁，一键 git apply 落地瘦身。",
    expBackupTitle: "SQLite 完整 JSON 备份",
    expBackupDesc: "包含全部仓库、审计工作流、跑批明细、导入批次与本地自定义费率快照。",
    expSarifTitle: "GitHub Code Scanning 告警报告 (SARIF 2.1.0)",
    expSarifDesc: "标准 SARIF 2.1.0 静态扫描结果，可直接上传至 GitHub Security / Code Scanning 与 IDE 集成。",
    expBtnDownload: "浏览器下载",
    expBtnSaveDisk: "归档到 exports/",
    expSavedAt: "已归档至：{path}",

    restoreTitle: "backup.json 一键事务恢复",
    restoreDesc: "选择此前导出的 ActionsDiet backup.json 文件，经二次确认后在单一 SQLite 事务中原子恢复。",
    restoreChooseBtn: "选择 backup.json",
    restoreDropHint: "点击选择或拖拽有效的 ActionsDiet backup.json 备份文件",

    gateTitle: "GitHub Actions CI 预算门禁一键复制",
    gateDesc: "将此零依赖门禁配置放入 .github/workflows/actionsdiet-gate.yml，PR 阶段自动拦截严重 CI 成本回退。",
    gateCopyBtn: "一键复制门禁 YAML",
    gateDownloadBtn: "下载 .yml",
    gateSaveBtn: "归档到 exports/",

    // Settings Modal
    modalSettingsTitle: "2026 本地 Runner 费率与默认参数",
    modalSettingsIntro: "自定义存储在本地 SQLite 的每分钟 Runner 单价，保存后立即重算全盘账单与模拟器。",
    modalSettingsRatesSection: "Runner 档位费率（美元 / 计费分钟）",
    modalSettingsSimSection: "模拟器默认参数",
    modalBtnSave: "保存设置",
    modalBtnCancel: "取消",

    // Confirm Modals
    modalResetTitle: "确认清空本地 SQLite 数据库？",
    modalResetBody: "此操作将清空本地库中所有已审计工作流、Job 耗时记录与导入批次（自定义费率配置会保留）。",
    modalResetConfirm: "确认清空",

    modalDeleteWfTitle: "确认删除该工作流？",
    modalDeleteWfBody: "将从本地数据库中移除 {path}（{repo}）及其审计病灶与补丁。",
    modalDeleteWfConfirm: "确认删除",

    modalRestoreTitle: "二次确认：事务恢复备份",
    modalRestoreBody: "恢复 {filename} 将在单一原子事务中替换当前本地库中的工作流、跑批明细与批次记录。",
    modalRestoreStats: "备份内含：{workflows} 个工作流 · {jobs} 条跑批 · {batches} 个导入批次",
    modalRestoreConfirm: "确认恢复备份",

    // Drawer Details
    drawerJobTitle: "单条 Job 遥测与计费明细",
    drawerFindingTitle: "审计规则病灶详解",
    drawerOffenderTitle: "短 Job 取整税深度剖析",
    drawerFieldRepo: "所属仓库",
    drawerFieldWorkflow: "工作流名称",
    drawerFieldJob: "Job 名称",
    drawerFieldRunner: "Runner 档位 / 系统",
    drawerFieldStatus: "运行状态 / 结论",
    drawerFieldAttempt: "重试次数",
    drawerFieldCommit: "Commit SHA",
    drawerFieldStarted: "开始时间",
    drawerFieldDuration: "真实耗时",
    drawerFieldBilled: "计费整分钟",
    drawerFieldWaste: "取整浪费",
    drawerFieldCost: "估算成本",
    drawerMathFormula: "整分钟向上取整公式",
    drawerMathDesc: "ceil({sec}s / 60) = {min} 分钟 × 档位单价 → 其中 {waste}s（{pct}）为空付浪费",
    drawerOpenWorkflowBtn: "跳转查看完整 Diff 补丁",

    // Toasts & Errors
    toastDemoLoaded: "已加载 {preset} 演练数据：{wf} 个工作流，{jobs} 条跑批记录。",
    toastDbReset: "本地数据库已清空。",
    toastWorkflowAudited: "已完成 {count} 个工作流审计：检出 {findings} 项病灶，预计月省 {usd}。",
    toastWorkflowDeleted: "已从本地库删除该工作流。",
    toastImportDone: "导入成功：新增 {inserted} 条，幂等去重跳过 {skipped} 条。",
    toastGhFetched: "拉取 {repo} 完成：审计 {wf} 个工作流，新增 {jobs} 条跑批。",
    toastCopied: "已复制到剪贴板。",
    toastCopyFailed: "浏览器拒绝访问剪贴板，请手动复制。",
    toastSavedDisk: "已归档到本地：{path}",
    toastDownloadStarted: "已开始下载：{filename}",
    toastSettingsSaved: "本地费率与默认参数已保存并生效。",
    toastRestoreDone: "事务恢复完成：{wf} 个工作流、{jobs} 条跑批、{batches} 个批次。",
    toastNoWorkflowsPatch: "暂无可导出的工作流补丁，请先审计 YAML 或加载演练数据。",
    toastInvalidJson: "JSON 格式无效：{err}",
    toastNeedYaml: "请先拖入 .yml/.yaml 文件或粘贴工作流 YAML 内容。",
    toastNeedRepo: "请输入合法的 GitHub 仓库名（owner/repo 格式）。",
    toastNeedImportData: "请先选择 CSV/JSON 文件或粘贴导入数据。",
    toastErrorPrefix: "操作失败：{err}",
    sevCritical: "严重",
    sevHigh: "高危",
    sevMedium: "中危",
    sevLow: "低危",
  },
};

const RATE_LABELS = {
  linux_2core: { en: "Linux 2-core (ubuntu-latest)", zh: "Linux 2核 (ubuntu-latest)" },
  linux_4core: { en: "Linux 4-core (larger)", zh: "Linux 4核 (大规格)" },
  linux_8core: { en: "Linux 8-core (larger)", zh: "Linux 8核 (大规格)" },
  linux_16core: { en: "Linux 16-core (larger)", zh: "Linux 16核 (大规格)" },
  windows_2core: { en: "Windows 2-core (windows-latest)", zh: "Windows 2核 (windows-latest)" },
  windows_4core: { en: "Windows 4-core", zh: "Windows 4核" },
  macos_3core: { en: "macOS 3-core (macos-latest)", zh: "macOS 3核 (macos-latest)" },
  macos_large: { en: "macOS Large", zh: "macOS Large" },
  macos_xl: { en: "macOS Large / XL", zh: "macOS Large / XL" },
  linux_2c: { en: "Linux 2-core (ubuntu-latest)", zh: "Linux 2核 (ubuntu-latest)" },
  linux_4c: { en: "Linux 4-core (larger)", zh: "Linux 4核 (大规格)" },
  linux_8c: { en: "Linux 8-core (larger)", zh: "Linux 8核 (大规格)" },
  linux_16c: { en: "Linux 16-core (larger)", zh: "Linux 16核 (大规格)" },
  windows_2c: { en: "Windows 2-core (windows-latest)", zh: "Windows 2核 (windows-latest)" },
  windows_4c: { en: "Windows 4-core", zh: "Windows 4核" },
  macos_3c: { en: "macOS 3-core (macos-latest)", zh: "macOS 3核 (macos-latest)" },
  self_hosted: { en: "Self-Hosted Runner", zh: "自托管 Runner" },
  "self-hosted": { en: "Self-Hosted Runner", zh: "自托管 Runner" },
  "ubuntu-latest": { en: "ubuntu-latest (Linux 2c)", zh: "ubuntu-latest (Linux 2核)" },
  "windows-latest": { en: "windows-latest (Win 2c)", zh: "windows-latest (Win 2核)" },
  "macos-latest": { en: "macos-latest (macOS 3c)", zh: "macos-latest (macOS 3核)" },
};

const DEFAULT_RATES_2026 = {
  linux_2c: 0.006,
  linux_4c: 0.012,
  linux_8c: 0.024,
  windows_2c: 0.01,
  macos_3c: 0.062,
  macos_xl: 0.124,
  self_hosted: 0,
};

const DEFAULT_SIM_PARAMS = {
  selfHostedHardwareMonthly: 65,
  includeSelfHostedPlatformFee: false,
  selfHostedPlatformFeePerMin: 0.002,
  perSecondRate: 0.0025,
  bareMetalRate: 0.004,
  bareMetalSpeedup: 1.7,
  yamlSavingsPct: 35,
};

// ---------------- Security & Formatting Utilities ----------------

function escapeHtml(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeUrl(raw) {
  if (!raw || typeof raw !== "string") return "#";
  const trimmed = raw.trim();
  if (!trimmed) return "#";
  if ((trimmed.startsWith("/") && !trimmed.startsWith("//")) || trimmed.startsWith("./")) return trimmed;
  try {
    const parsed = new URL(trimmed, window.location.origin);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.href;
    }
    return "#";
  } catch {
    return "#";
  }
}

function isStaticBrowserMode() {
  return state.health?.mode === "browser-static" || window.__ACTIONSDIET_STATIC__ === true;
}

function apiUrl(endpoint) {
  if (typeof endpoint !== "string") return endpoint;
  if (window.__ACTIONSDIET_STATIC__ === true && endpoint.startsWith("/api/")) {
    return `.${endpoint}`;
  }
  return endpoint;
}

function num(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function fmtUsd(value, digits = 2) {
  const n = num(value, 0);
  const abs = Math.abs(n);
  const formatted = abs.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return n < 0 ? `-$${formatted}` : `$${formatted}`;
}

function fmtInt(value) {
  return Math.round(num(value, 0)).toLocaleString("en-US");
}

function fmtNum(value, digits = 1) {
  return num(value, 0).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtPct(value, digits = 1) {
  return `${fmtNum(value, digits)}%`;
}

function fmtMin(minutes) {
  const m = num(minutes, 0);
  if (m >= 1000) return `${fmtInt(m)}m`;
  return `${fmtNum(m, 1)}m`;
}

function fmtSec(seconds) {
  const s = Math.max(0, num(seconds, 0));
  if (s < 60) return `${Math.round(s)}s`;
  const mins = Math.floor(s / 60);
  const rem = Math.round(s % 60);
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

function fmtHours(hours) {
  return `${fmtNum(hours, 1)}h`;
}

function fmtDateShort(iso) {
  if (!iso) return "—";
  const str = String(iso);
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str.slice(5);
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return str.slice(0, 16);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${mi}`;
}

function debounce(fn, delayMs) {
  let timer = null;
  return (...args) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, delayMs);
  };
}

async function copyToClipboard(text) {
  const str = String(text ?? "");
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(str);
      return true;
    } catch {
      // Fallback below
    }
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = str;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function downloadTextFile(filename, content, mimeType = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function detectInitialLang() {
  try {
    const saved = localStorage.getItem("actionsdiet.lang");
    if (saved === "en" || saved === "zh") return saved;
  } catch {
    // Ignore storage access errors
  }
  const navLang = (navigator.language || "en").toLowerCase();
  return navLang.startsWith("zh") ? "zh" : "en";
}

function t(key, vars = {}) {
  const dict = I18N[state.lang] || I18N.en;
  let str = dict[key] ?? I18N.en[key] ?? key;
  for (const [k, v] of Object.entries(vars)) {
    str = str.replaceAll(`{${k}}`, String(v ?? ""));
  }
  return str;
}

// ---------------- Application State ----------------

const state = {
  lang: detectInitialLang(),
  view: "overview",
  health: null,
  dashboard: null,
  workflows: [],
  selectedWorkflowId: null,
  workflowDetailTab: "diff",
  workflowFilter: "",
  workflowStagedFiles: [],
  workflowFormRepo: "acme/web-platform",
  workflowFormPath: ".github/workflows/ci.yml",
  workflowFormYaml: "",
  workflowAuditing: false,

  radarTab: "all", // all | rounding | flaky
  radarFilter: "",

  jobs: [],
  jobsTotal: 0,
  jobsLoading: false,
  jobFilters: {
    q: "",
    repo: "",
    runner: "",
    flakyOnly: false,
    limit: 200,
  },
  ghRepo: "",
  ghToken: "", // Memory only — NEVER persisted!
  ghTokenVisible: false,
  ghMaxRuns: 40,
  ghFetching: false,
  importRepoOverride: "",
  importPasteText: "",
  importFilename: "",
  importing: false,
  lastImportReport: null,

  simParams: { ...DEFAULT_SIM_PARAMS },
  simData: null,
  simLoading: false,
  simSyncedOnce: false,

  settingsRaw: null,
  savedPaths: {}, // exportKey -> path
  ciGateYaml: "",

  modalType: null, // settings | reset | deleteWorkflow | restore
  modalPayload: null,
  drawerState: null, // { type, data }
};

// ---------------- Data Normalization Helpers ----------------

function normalizeWorkflow(w) {
  let findings = w.findings;
  if (!Array.isArray(findings)) {
    if (typeof w.findings_json === "string") {
      try {
        findings = JSON.parse(w.findings_json);
      } catch {
        findings = [];
      }
    } else if (typeof findings === "string") {
      try {
        findings = JSON.parse(findings);
      } catch {
        findings = [];
      }
    } else {
      findings = [];
    }
  }
  const normalizedFindings = findings.map((f) => ({
    ruleId: f.ruleId ?? f.rule_id ?? f.id ?? "AD000",
    severity: String(f.severity ?? "medium").toLowerCase(),
    category: f.category ?? "cost",
    line: f.line ?? f.lineNumber ?? f.line_number ?? null,
    title: f.title ?? f.titleEn ?? "",
    titleEn: f.titleEn ?? f.title ?? "",
    titleZh: f.titleZh ?? f.title_zh ?? "",
    message: f.message ?? f.messageEn ?? f.description ?? "",
    messageEn: f.messageEn ?? f.message ?? f.description ?? "",
    messageZh: f.messageZh ?? f.message_zh ?? "",
    suggestion: f.fixHintEn ?? f.suggestion ?? f.fix ?? f.recommendation ?? "",
    suggestionEn: f.fixHintEn ?? f.suggestion ?? f.fix ?? f.recommendation ?? "",
    suggestionZh: f.fixHintZh ?? f.suggestionZh ?? f.suggestion_zh ?? "",
    fixHintEn: f.fixHintEn ?? "",
    fixHintZh: f.fixHintZh ?? "",
    autoFixable: Boolean(f.autoFixable),
    estMonthlySavingsUsd: num(f.estMonthlySavingsUsd ?? f.estimatedMonthlySavingsUsd ?? f.est_monthly_savings_usd ?? f.monthlySavingsUsd ?? 0),
  }));

  const sevRank = { critical: 0, high: 1, medium: 2, low: 3 };
  normalizedFindings.sort((a, b) => (sevRank[a.severity] ?? 9) - (sevRank[b.severity] ?? 9));

  return {
    id: w.id,
    repoName: w.repo_name ?? w.repoName ?? "local/repo",
    filename: w.filename ?? (w.path ? w.path.split("/").pop() : "workflow.yml"),
    path: w.path ?? w.filename ?? ".github/workflows/ci.yml",
    rawYaml: w.raw_yaml ?? w.rawYaml ?? "",
    patchedYaml: w.patched_yaml ?? w.patchedYaml ?? "",
    unifiedDiff: w.unified_diff ?? w.unifiedDiff ?? "",
    score: Math.max(0, Math.min(100, num(w.score, 100))),
    estMonthlySavingsUsd: num(w.est_monthly_savings_usd ?? w.estMonthlySavingsUsd ?? 0),
    updatedAt: w.updated_at ?? w.updatedAt ?? "",
    findings: normalizedFindings,
  };
}

function normalizeJob(j) {
  return {
    id: j.id,
    fingerprint: j.fingerprint ?? "",
    repoName: j.repo_name ?? j.repoName ?? "unknown",
    workflowName: j.workflow_name ?? j.workflowName ?? "CI",
    jobName: j.job_name ?? j.jobName ?? "job",
    runnerOs: j.runner_os ?? j.runnerOs ?? "linux",
    runnerTier: j.runner_tier ?? j.runnerTier ?? "linux_2c",
    status: j.status ?? "completed",
    conclusion: j.conclusion ?? "success",
    runAttempt: num(j.run_attempt ?? j.runAttempt, 1),
    commitSha: j.commit_sha ?? j.commitSha ?? "",
    startedAt: j.started_at ?? j.startedAt ?? "",
    completedAt: j.completed_at ?? j.completedAt ?? "",
    durationSeconds: num(j.duration_seconds ?? j.durationSeconds, 0),
    billedMinutes: num(j.billed_minutes ?? j.billedMinutes, 0),
    roundingWasteSeconds: num(j.rounding_waste_seconds ?? j.roundingWasteSeconds, 0),
    estimatedCostUsd: num(j.estimated_cost_usd ?? j.estimatedCostUsd, 0),
    isFlakyRetry: Boolean(j.is_flaky_retry ?? j.isFlakyRetry),
  };
}

function normalizeBatch(b) {
  return {
    id: b.id,
    sourceType: b.source_type ?? b.sourceType ?? "import",
    filename: b.filename ?? "upload",
    repoName: b.repo_name ?? b.repoName ?? "",
    rowCount: num(b.row_count ?? b.rowCount, 0),
    insertedCount: num(b.inserted_count ?? b.insertedCount, 0),
    skippedDuplicates: num(b.skipped_duplicates ?? b.skippedDuplicates, 0),
    importedAt: b.imported_at ?? b.importedAt ?? "",
  };
}

function localizedField(obj, field) {
  if (!obj) return "";
  if (field === "suggestion") {
    if (state.lang === "zh") {
      return obj.fixHintZh || obj.suggestionZh || obj.suggestion_zh || obj.fixHintEn || obj.suggestion || obj.fix || "";
    }
    return obj.fixHintEn || obj.suggestionEn || obj.suggestion || obj.fix || "";
  }
  if (state.lang === "zh") {
    const zhVal = obj[`${field}Zh`] ?? obj[`${field}_zh`];
    if (zhVal) return zhVal;
  } else {
    const enVal = obj[`${field}En`] ?? obj[`${field}_en`];
    if (enVal) return enVal;
  }
  return obj[field] ?? "";
}

function sevBadgeClass(sev) {
  const s = String(sev || "medium").toLowerCase();
  if (s === "critical") return "ad-sev-critical";
  if (s === "high") return "ad-sev-high";
  if (s === "medium") return "ad-sev-medium";
  return "ad-sev-low";
}

function sevLabel(sev) {
  const s = String(sev || "medium").toLowerCase();
  if (s === "critical") return t("sevCritical");
  if (s === "high") return t("sevHigh");
  if (s === "medium") return t("sevMedium");
  return t("sevLow");
}

function runnerColorClass(osOrTier) {
  const s = String(osOrTier || "").toLowerCase();
  if (s.includes("mac")) return "ad-os-mac";
  if (s.includes("win")) return "ad-os-win";
  return "ad-os-linux";
}

// ---------------- Scoped Runtime Stylesheet (.ad-*) ----------------

function injectRuntimeStyles() {
  if (document.getElementById("ad-runtime-styles")) return;
  const style = document.createElement("style");
  style.id = "ad-runtime-styles";
  style.textContent = `
[hidden] { display: none !important; }

.ad-stack { display: flex; flex-direction: column; gap: 18px; }
.ad-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.ad-row-between { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.ad-mono { font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace); }
.ad-num { font-variant-numeric: tabular-nums; }
.ad-muted { color: var(--text-muted, var(--text-secondary, #64748B)); }
.ad-text-xs { font-size: 12px; }
.ad-text-sm { font-size: 13px; }
.ad-fw-600 { font-weight: 600; }
.ad-fw-700 { font-weight: 700; }
.ad-text-danger { color: var(--red, #DC2626); }
.ad-text-warn { color: var(--amber, #D97706); }
.ad-text-success { color: var(--green, #059669); }
.ad-text-primary { color: var(--blue, #1D4ED8); }

/* Top meta pills */
.ad-meta-pill {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 3px 9px; border-radius: 999px;
  font-size: 11.5px; font-weight: 600; letter-spacing: 0.01em;
  background: var(--bg-muted, #F1F5F9); color: var(--text-secondary, #334155);
  border: 1px solid var(--border, #E2E8F0);
  white-space: nowrap;
}
.ad-meta-pill-brand {
  background: var(--blue-soft, #EFF6FF); color: var(--blue, #1D4ED8); border-color: var(--blue-border, #BFDBFE);
}
.ad-meta-pill-mit {
  background: var(--green-soft, #ECFDF5); color: var(--green-dark, #047857); border-color: var(--green-border, #A7F3D0);
}

/* Panels & Cards */
.ad-card {
  background: var(--bg-surface, #FFFFFF);
  border: 1px solid var(--border, #E2E8F0);
  border-radius: 12px;
  padding: 18px 20px;
  box-shadow: var(--shadow-xs, 0 1px 2px rgba(15, 23, 42, 0.03));
}
.ad-card-header {
  display: flex; align-items: flex-start; justify-content: space-between;
  gap: 12px; margin-bottom: 14px; flex-wrap: wrap;
}
.ad-card-title {
  margin: 0; font-size: 15px; font-weight: 700;
  color: var(--text-primary, #0F172A); letter-spacing: -0.01em;
}
.ad-card-sub {
  margin: 3px 0 0; font-size: 12.5px; color: var(--text-muted, #64748B);
}

/* Buttons */
.ad-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  padding: 7px 13px; border-radius: 8px; font-size: 13px; font-weight: 600;
  line-height: 1.25; cursor: pointer;
  border: 1px solid var(--border-strong, #CBD5E1);
  background: var(--bg-surface, #FFFFFF); color: var(--text-primary, #0F172A);
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
  text-decoration: none; white-space: nowrap;
}
.ad-btn:hover:not(:disabled) { background: var(--bg-subtle, #F8FAFC); border-color: #94A3B8; }
.ad-btn:disabled { opacity: 0.55; cursor: not-allowed; }
.ad-btn-sm { padding: 5px 10px; font-size: 12px; border-radius: 7px; }
.ad-btn-primary {
  background: var(--blue, #1D4ED8); border-color: var(--blue, #1D4ED8); color: #FFFFFF;
}
.ad-btn-primary:hover:not(:disabled) { background: var(--blue-hover, #1E40AF); border-color: var(--blue-hover, #1E40AF); }
.ad-btn-success {
  background: var(--green, #059669); border-color: var(--green, #059669); color: #FFFFFF;
}
.ad-btn-success:hover:not(:disabled) { background: #047857; border-color: #047857; }
.ad-btn-danger {
  background: var(--red-soft, #FEF2F2); border-color: var(--red-border, #FECACA); color: var(--red, #DC2626);
}
.ad-btn-danger:hover:not(:disabled) { background: #FEE2E2; border-color: #FCA5A5; }
.ad-btn-danger-solid {
  background: var(--red, #DC2626); border-color: var(--red, #DC2626); color: #FFFFFF;
}
.ad-btn-danger-solid:hover:not(:disabled) { background: var(--red-hover, #B91C1C); border-color: var(--red-hover, #B91C1C); }
.ad-btn-ghost {
  background: transparent; border-color: transparent; color: var(--text-secondary, #475569);
}
.ad-btn-ghost:hover:not(:disabled) { background: var(--bg-muted, #F1F5F9); color: var(--text-primary, #0F172A); }

/* Badges & Pills */
.ad-badge {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700;
  line-height: 1.4; letter-spacing: 0.02em; white-space: nowrap;
}
.ad-sev-critical { background: #FEF2F2; color: #B91C1C; border: 1px solid #FECACA; }
.ad-sev-high { background: #FFF7ED; color: #C2410C; border: 1px solid #FED7AA; }
.ad-sev-medium { background: #FEFCE8; color: #A16207; border: 1px solid #FDE68A; }
.ad-sev-low { background: #F1F5F9; color: #475569; border: 1px solid #CBD5E1; }
.ad-os-mac { background: #FEF2F2; color: #B91C1C; border: 1px solid #FECACA; }
.ad-os-win { background: #FFFBEB; color: #B45309; border: 1px solid #FDE68A; }
.ad-os-linux { background: #EFF6FF; color: #1D4ED8; border: 1px solid #BFDBFE; }
.ad-badge-success { background: #ECFDF5; color: #047857; border: 1px solid #A7F3D0; }
.ad-badge-neutral { background: #F1F5F9; color: #334155; border: 1px solid #E2E8F0; }
.ad-rule-chip {
  display: inline-block; padding: 2px 6px; border-radius: 5px;
  font-family: var(--mono, ui-monospace, monospace); font-size: 11.5px; font-weight: 700;
  background: #0F172A; color: #F8FAFC;
}

/* Hero Empty State */
.ad-hero {
  background: linear-gradient(180deg, #FFFFFF 0%, #F8FAFC 100%);
  border: 1px solid var(--border, #E2E8F0);
  border-radius: 14px; padding: 32px 28px;
  position: relative; overflow: hidden;
}
.ad-hero-grid-bg {
  position: absolute; inset: 0; pointer-events: none; opacity: 0.45;
  background-image: linear-gradient(to right, #E2E8F0 1px, transparent 1px),
                    linear-gradient(to bottom, #E2E8F0 1px, transparent 1px);
  background-size: 28px 28px;
  mask-image: linear-gradient(to bottom, rgba(0,0,0,0.45), transparent 78%);
}
.ad-hero-inner { position: relative; z-index: 1; max-width: 860px; }
.ad-hero-title {
  margin: 14px 0 10px; font-size: 26px; font-weight: 800; line-height: 1.2;
  letter-spacing: -0.025em; color: var(--text, #0F172A);
}
.ad-hero-desc {
  margin: 0 0 22px; font-size: 14.5px; line-height: 1.6;
  color: var(--muted, #475569); max-width: 720px;
}
.ad-hero-features {
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px; margin-top: 26px; padding-top: 22px;
  border-top: 1px solid var(--border, #E2E8F0);
}
.ad-hero-feat {
  background: #FFFFFF; border: 1px solid var(--border, #E2E8F0);
  border-radius: 10px; padding: 14px 16px;
}
.ad-hero-feat h4 { margin: 0 0 5px; font-size: 13.5px; font-weight: 700; color: #0F172A; }
.ad-hero-feat p { margin: 0; font-size: 12.5px; line-height: 1.5; color: #64748B; }

/* KPI Grid */
.ad-kpi-grid {
  display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px;
}
.ad-kpi-grid-3 {
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px;
}
.ad-kpi-card {
  background: var(--surface, #FFFFFF);
  border: 1px solid var(--border, #E2E8F0);
  border-top: 3px solid var(--kpi-accent, #1D4ED8);
  border-radius: 12px; padding: 16px 18px;
  display: flex; flex-direction: column; gap: 6px;
}
.ad-kpi-label {
  font-size: 12px; font-weight: 600; color: var(--muted, #64748B);
  text-transform: uppercase; letter-spacing: 0.04em;
}
.ad-kpi-val {
  font-size: 27px; font-weight: 800; line-height: 1.15;
  letter-spacing: -0.025em; font-variant-numeric: tabular-nums;
  color: var(--text, #0F172A);
}
.ad-kpi-sub { font-size: 12px; color: var(--muted, #64748B); line-height: 1.4; }

/* Analytics Split Grid */
.ad-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.ad-grid-overview { display: grid; grid-template-columns: minmax(0, 1.65fr) minmax(300px, 1fr); gap: 16px; }
.ad-grid-workflows { display: grid; grid-template-columns: minmax(290px, 340px) minmax(0, 1fr); gap: 16px; align-items: start; }

/* SVG Chart & Tooltip */
.ad-chart-wrap { position: relative; width: 100%; }
.ad-chart-svg { display: block; width: 100%; height: auto; overflow: visible; }
.ad-chart-hover-zone { cursor: crosshair; }
.ad-chart-hover-zone:hover .ad-chart-col-bg,
.ad-chart-hover-zone:focus .ad-chart-col-bg { fill: rgba(29, 78, 216, 0.07); }
.ad-chart-tooltip {
  position: absolute; top: 8px; left: 0; z-index: 20; pointer-events: none;
  min-width: 190px; background: #0F172A; color: #F8FAFC;
  border-radius: 9px; padding: 10px 12px; font-size: 12px;
  box-shadow: 0 10px 25px rgba(15, 23, 42, 0.22);
  border: 1px solid rgba(255, 255, 255, 0.12);
}
.ad-chart-tooltip-date {
  font-weight: 700; font-size: 12.5px; margin-bottom: 6px;
  padding-bottom: 5px; border-bottom: 1px solid rgba(255, 255, 255, 0.14);
}
.ad-chart-tooltip-row {
  display: flex; justify-content: space-between; gap: 12px; margin: 3px 0;
  font-variant-numeric: tabular-nums;
}
.ad-legend-dot {
  display: inline-block; width: 10px; height: 10px; border-radius: 3px; flex-shrink: 0;
}

/* Progress Bars */
.ad-bar-track {
  width: 100%; height: 8px; border-radius: 999px;
  background: #E2E8F0; overflow: hidden;
}
.ad-bar-fill {
  height: 100%; border-radius: 999px; transition: width 0.25s ease;
}
.ad-runner-item {
  display: flex; flex-direction: column; gap: 6px;
  padding: 10px 0; border-bottom: 1px solid #F1F5F9;
}
.ad-runner-item:last-child { border-bottom: none; padding-bottom: 0; }
.ad-runner-head {
  display: flex; align-items: center; justify-content: space-between;
  gap: 8px; flex-wrap: nowrap;
}
.ad-runner-label-wrap {
  display: flex; align-items: center; gap: 6px;
  flex-wrap: nowrap; min-width: 0; flex: 1;
}
.ad-runner-name {
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.ad-runner-cost {
  flex-shrink: 0; white-space: nowrap;
}

/* Tables */
.ad-table-wrap { width: 100%; overflow-x: auto; }
.ad-table {
  width: 100%; border-collapse: collapse; font-size: 13px; text-align: left;
}
.ad-table th {
  padding: 9px 10px; font-size: 11.5px; font-weight: 700; text-transform: uppercase;
  letter-spacing: 0.04em; color: #64748B; background: #F8FAFC;
  border-bottom: 1px solid var(--border, #E2E8F0); white-space: nowrap;
}
.ad-table td {
  padding: 10px; border-bottom: 1px solid #F1F5F9; vertical-align: middle;
  color: var(--text, #0F172A);
}
.ad-table tbody tr:hover { background: #F8FAFC; }
.ad-table tbody tr.ad-row-clickable { cursor: pointer; }
.ad-num-right { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }

/* Inputs & Dropzones */
.ad-field { display: flex; flex-direction: column; gap: 5px; }
.ad-label { font-size: 12px; font-weight: 600; color: #334155; }
.ad-input, .ad-select, .ad-textarea {
  width: 100%; box-sizing: border-box;
  padding: 8px 11px; border-radius: 8px;
  border: 1px solid #CBD5E1; background: #FFFFFF; color: #0F172A;
  font-size: 13px; font-family: inherit;
  transition: border-color 0.14s ease, box-shadow 0.14s ease;
}
.ad-input:focus, .ad-select:focus, .ad-textarea:focus {
  outline: none; border-color: var(--primary, #1D4ED8);
  box-shadow: 0 0 0 3px rgba(29, 78, 216, 0.12);
}
.ad-textarea {
  min-height: 120px; resize: vertical; line-height: 1.5;
  font-family: var(--mono, ui-monospace, monospace); font-size: 12px;
}
.ad-dropzone {
  border: 2px dashed #CBD5E1; border-radius: 10px; padding: 18px 16px;
  text-align: center; background: #F8FAFC;
  transition: border-color 0.15s ease, background-color 0.15s ease;
  cursor: pointer;
}
.ad-dropzone.ad-drag-over {
  border-color: var(--primary, #1D4ED8); background: #EFF6FF;
}
.ad-file-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.ad-file-chip {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 3px 9px; border-radius: 6px; font-size: 12px;
  background: #EFF6FF; border: 1px solid #BFDBFE; color: #1E40AF;
  font-family: var(--mono, ui-monospace, monospace);
}
.ad-file-chip button {
  background: none; border: none; color: #1E40AF; cursor: pointer;
  padding: 0 2px; font-weight: 700; font-size: 13px;
}

/* Workflow Master List */
.ad-wf-list { display: flex; flex-direction: column; gap: 9px; max-height: 680px; overflow-y: auto; }
.ad-wf-item {
  border: 1px solid var(--border, #E2E8F0); border-radius: 10px;
  padding: 12px 13px; background: #FFFFFF; cursor: pointer;
  transition: border-color 0.14s ease, box-shadow 0.14s ease, background-color 0.14s ease;
}
.ad-wf-item:hover { border-color: #94A3B8; background: #F8FAFC; }
.ad-wf-item.active {
  border-color: var(--primary, #1D4ED8);
  background: #F8FAFF;
  box-shadow: 0 0 0 2px rgba(29, 78, 216, 0.12);
}
.ad-score-pill {
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 42px; height: 26px; padding: 0 7px; border-radius: 7px;
  font-size: 12.5px; font-weight: 800; font-variant-numeric: tabular-nums;
}
.ad-score-good { background: #ECFDF5; color: #047857; border: 1px solid #A7F3D0; }
.ad-score-warn { background: #FFFBEB; color: #B45309; border: 1px solid #FDE68A; }
.ad-score-bad { background: #FEF2F2; color: #B91C1C; border: 1px solid #FECACA; }

/* Tabs */
.ad-tabs {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 3px; border-radius: 9px; background: #F1F5F9;
  border: 1px solid #E2E8F0;
}
.ad-tab {
  padding: 6px 12px; border-radius: 7px; border: none; background: transparent;
  font-size: 12.5px; font-weight: 600; color: #475569; cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}
.ad-tab.active {
  background: #FFFFFF; color: #0F172A;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
}

/* Findings & Diff Viewer */
.ad-finding-item {
  border: 1px solid #E2E8F0; border-radius: 9px; padding: 11px 13px;
  background: #FFFFFF; display: flex; flex-direction: column; gap: 5px;
}
.ad-finding-item:hover { border-color: #CBD5E1; background: #FCFDFE; }
.ad-diff-box {
  border: 1px solid #CBD5E1; border-radius: 9px; overflow: auto;
  max-height: 460px; background: #FFFFFF;
  font-family: var(--mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
  font-size: 12px; line-height: 1.55;
}
.ad-diff-line {
  display: grid; grid-template-columns: 44px 44px 20px 1fr;
  padding: 0 10px 0 0; white-space: pre; min-width: max-content;
}
.ad-diff-ln {
  padding: 0 8px 0 4px; text-align: right; color: #94A3B8;
  user-select: none; border-right: 1px solid #E2E8F0;
  font-variant-numeric: tabular-nums; background: rgba(248, 250, 252, 0.7);
}
.ad-diff-sig { text-align: center; user-select: none; font-weight: 700; }
.ad-diff-add { background: #ECFDF5; color: #065F46; }
.ad-diff-add .ad-diff-ln { background: #D1FAE5; color: #047857; border-color: #A7F3D0; }
.ad-diff-del { background: #FEF2F2; color: #991B1B; }
.ad-diff-del .ad-diff-ln { background: #FEE2E2; color: #B91C1C; border-color: #FECACA; }
.ad-diff-hunk { background: #EFF6FF; color: #1D4ED8; font-weight: 700; }
.ad-diff-hunk .ad-diff-ln { background: #DBEAFE; color: #1D4ED8; border-color: #BFDBFE; }
.ad-diff-meta { background: #F8FAFC; color: #475569; font-weight: 700; }
.ad-code-pre {
  margin: 0; padding: 14px 16px; overflow: auto; max-height: 440px;
  background: #0F172A; color: #E2E8F0; border-radius: 9px;
  font-family: var(--mono, ui-monospace, monospace); font-size: 12px; line-height: 1.55;
}

/* Security Callout & Report Banners */
.ad-callout-sec {
  display: flex; align-items: flex-start; gap: 9px;
  padding: 10px 12px; border-radius: 8px; font-size: 12px; line-height: 1.45;
  background: #ECFDF5; border: 1px solid #A7F3D0; color: #065F46;
}
.ad-callout-warn {
  display: flex; align-items: flex-start; gap: 9px;
  padding: 10px 12px; border-radius: 8px; font-size: 12.5px; line-height: 1.45;
  background: #FFFBEB; border: 1px solid #FDE68A; color: #92400E;
}
.ad-callout-info {
  padding: 12px 14px; border-radius: 9px; font-size: 12.5px;
  background: #EFF6FF; border: 1px solid #BFDBFE; color: #1E3A8A;
}

/* Simulator Controls & Spotlight Toggle */
.ad-stress-box {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  padding: 14px 16px; border-radius: 10px;
  border: 1.5px solid #F59E0B; background: #FFFBEB;
  margin-bottom: 16px; flex-wrap: wrap;
}
.ad-stress-box.active {
  border-color: #DC2626; background: #FEF2F2;
}
.ad-switch {
  position: relative; display: inline-flex; align-items: center; gap: 10px; cursor: pointer;
}
.ad-switch input {
  appearance: none; width: 44px; height: 24px; border-radius: 999px;
  background: #CBD5E1; position: relative; cursor: pointer;
  transition: background-color 0.16s ease; flex-shrink: 0;
}
.ad-switch input::after {
  content: ""; position: absolute; top: 3px; left: 3px;
  width: 18px; height: 18px; border-radius: 50%; background: #FFFFFF;
  box-shadow: 0 1px 3px rgba(0,0,0,0.2); transition: transform 0.16s ease;
}
.ad-switch input:checked { background: #DC2626; }
.ad-switch input:checked::after { transform: translateX(20px); }

.ad-sim-controls {
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px;
}
.ad-range-pair { display: flex; align-items: center; gap: 10px; }
.ad-range-pair input[type="range"] { flex: 1; accent-color: var(--primary, #1D4ED8); }
.ad-range-pair input[type="number"] { width: 88px; text-align: right; font-variant-numeric: tabular-nums; }

.ad-sim-rec-banner {
  display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap;
  padding: 16px 20px; border-radius: 12px;
  background: #ECFDF5; border: 1.5px solid #34D399; color: #064E3B;
}
.ad-sim-cards {
  display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px;
}
.ad-sim-card {
  background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 11px;
  padding: 14px; display: flex; flex-direction: column; gap: 8px;
}
.ad-sim-card.recommended {
  border: 2px solid #059669; background: #F0FDF4;
}
.ad-sim-card-price {
  font-size: 22px; font-weight: 800; letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums; color: #0F172A;
}

/* Exports Cards */
.ad-export-grid {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px;
}
.ad-export-card {
  background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 12px;
  padding: 16px 18px; display: flex; flex-direction: column; justify-content: space-between; gap: 12px;
}

/* Drawer KV List */
.ad-kv-list { display: flex; flex-direction: column; gap: 8px; }
.ad-kv-row {
  display: flex; justify-content: space-between; gap: 12px;
  padding: 7px 0; border-bottom: 1px solid #F1F5F9; font-size: 13px;
}
.ad-kv-label { color: #64748B; font-weight: 600; flex-shrink: 0; }
.ad-kv-val { color: #0F172A; font-weight: 600; text-align: right; word-break: break-all; }

/* Settings Grid */
.ad-settings-grid {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px;
}

/* Toast Items */
.ad-toast {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 11px 14px; border-radius: 9px; font-size: 13px; font-weight: 600;
  color: #FFFFFF; background: #0F172A;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.22);
  border-left: 4px solid #3B82F6;
  max-width: 390px; pointer-events: auto;
}
.ad-toast-success { border-left-color: #10B981; }
.ad-toast-error { border-left-color: #EF4444; background: #7F1D1D; }
.ad-toast-warn { border-left-color: #F59E0B; }
.toast.ad-toast-warn {
  background: var(--amber-soft, #FFFBEB);
  border-color: var(--amber-border, #FDE68A);
  border-left-color: var(--amber, #D97706);
  color: var(--amber-dark, #92400E);
}

@media (max-width: 1260px) {
  .ad-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ad-sim-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ad-grid-overview { grid-template-columns: 1fr; }
}
@media (max-width: 960px) {
  .ad-grid-2, .ad-grid-workflows, .ad-export-grid, .ad-sim-controls, .ad-hero-features, .ad-kpi-grid-3 {
    grid-template-columns: 1fr;
  }
}
`;
  document.head.appendChild(style);
}

// ---------------- DOM Reference & Shell Helpers ----------------

function $(id) {
  return document.getElementById(id);
}

async function apiJson(url, options = {}) {
  const opts = {
    method: options.method || "GET",
    headers: { Accept: "application/json", ...(options.headers || {}) },
  };
  if (options.body !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = typeof options.body === "string" ? options.body : JSON.stringify(options.body);
  }
  const res = await fetch(apiUrl(url), opts);
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
  }
  if (!res.ok) {
    const msg = (data && (data.error || data.message)) || `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

function showToast(message, type = "info", durationMs = 4200) {
  const stack = $("toast-stack");
  if (!stack) return;
  const el = document.createElement("div");
  const extraClass = type === "success" ? "toast-ok" : type === "error" ? "toast-err" : type === "warn" ? "ad-toast-warn" : "";
  el.className = `toast ${extraClass}`.trim();
  el.setAttribute("role", "status");
  el.innerHTML = `<span>${escapeHtml(message)}</span>`;
  stack.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, durationMs);
}

function openDrawer(title, bodyHtml) {
  const backdrop = $("drawer-backdrop");
  const drawer = $("detail-drawer");
  const titleEl = $("drawer-title");
  const bodyEl = $("drawer-body");
  if (!drawer || !backdrop) return;
  if (titleEl) titleEl.textContent = title;
  if (bodyEl) bodyEl.innerHTML = bodyHtml;
  backdrop.hidden = false;
  backdrop.setAttribute("aria-hidden", "false");
  drawer.hidden = false;
  drawer.setAttribute("aria-hidden", "false");
}

function closeDrawer() {
  const backdrop = $("drawer-backdrop");
  const drawer = $("detail-drawer");
  const titleEl = $("drawer-title");
  const bodyEl = $("drawer-body");
  if (backdrop) {
    backdrop.hidden = true;
    backdrop.setAttribute("aria-hidden", "true");
  }
  if (drawer) {
    drawer.hidden = true;
    drawer.setAttribute("aria-hidden", "true");
  }
  if (titleEl) titleEl.textContent = "";
  if (bodyEl) bodyEl.innerHTML = "";
  state.drawerState = null;
}

function openModal(title, bodyHtml, footerHtml, type = null, payload = null) {
  const backdrop = $("modal-backdrop");
  const modal = $("app-modal");
  const titleEl = $("modal-title");
  const bodyEl = $("modal-body");
  const footerEl = $("modal-footer");
  if (!modal || !backdrop) return;
  state.modalType = type;
  state.modalPayload = payload;
  if (titleEl) titleEl.textContent = title;
  if (bodyEl) bodyEl.innerHTML = bodyHtml;
  if (footerEl) footerEl.innerHTML = footerHtml;
  backdrop.hidden = false;
  backdrop.setAttribute("aria-hidden", "false");
  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
}

function closeModal() {
  const backdrop = $("modal-backdrop");
  const modal = $("app-modal");
  const titleEl = $("modal-title");
  const bodyEl = $("modal-body");
  const footerEl = $("modal-footer");
  if (backdrop) {
    backdrop.hidden = true;
    backdrop.setAttribute("aria-hidden", "true");
  }
  if (modal) {
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
  }
  if (titleEl) titleEl.textContent = "";
  if (bodyEl) bodyEl.innerHTML = "";
  if (footerEl) footerEl.innerHTML = "";
  state.modalType = null;
  state.modalPayload = null;
}

function setElementLabelSafely(el, text) {
  if (!el) return;
  const labelSpan = el.querySelector(".nav-label, .btn-label, [data-label]");
  if (labelSpan) {
    labelSpan.textContent = text;
    return;
  }
  // Preserve child elements like <svg> or <span id="nav-badge-*">
  const textNodes = Array.from(el.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim().length > 0);
  if (textNodes.length > 0) {
    textNodes[0].textContent = text;
    for (let i = 1; i < textNodes.length; i += 1) {
      textNodes[i].textContent = "";
    }
    return;
  }
  if (el.children.length === 0) {
    el.textContent = text;
  } else {
    const span = document.createElement("span");
    span.setAttribute("data-label", "1");
    span.textContent = text;
    const badge = el.querySelector("[id^='nav-badge-']");
    if (badge) {
      el.insertBefore(span, badge);
    } else {
      el.appendChild(span);
    }
  }
}

function syncShellUI() {
  document.documentElement.lang = state.lang === "zh" ? "zh-CN" : "en";

  // Language switcher buttons
  const btnEn = $("btn-lang-en");
  const btnZh = $("btn-lang-zh");
  if (btnEn) {
    btnEn.classList.toggle("active", state.lang === "en");
    btnEn.setAttribute("aria-pressed", state.lang === "en" ? "true" : "false");
  }
  if (btnZh) {
    btnZh.classList.toggle("active", state.lang === "zh");
    btnZh.setAttribute("aria-pressed", state.lang === "zh" ? "true" : "false");
  }

  // Nav active state & labels
  const navLabels = {
    overview: t("navOverview"),
    workflows: t("navWorkflows"),
    radar: t("navRadar"),
    imports: t("navImports"),
    simulator: t("navSimulator"),
    exports: t("navExports"),
  };
  const navList = $("nav-list");
  if (navList) {
    const items = navList.querySelectorAll("[data-view]");
    items.forEach((item) => {
      const v = item.getAttribute("data-view");
      const active = v === state.view;
      item.classList.toggle("active", active);
      if (active) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
      if (navLabels[v]) setElementLabelSafely(item, navLabels[v]);
    });
  }

  const brandSub = document.querySelector('[data-i18n="brandSub"]');
  if (brandSub) brandSub.textContent = t("brandSub");

  // Shell buttons
  setElementLabelSafely($("btn-demo-saas"), t("btnDemoSaas"));
  setElementLabelSafely($("btn-demo-mono"), t("btnDemoMono"));
  setElementLabelSafely($("btn-export-patch"), t("btnExportPatch"));
  setElementLabelSafely($("btn-open-settings"), t("btnSettings"));
  setElementLabelSafely($("btn-reset-db"), t("btnResetDb"));

  // Page title
  const titles = {
    overview: t("titleOverview"),
    workflows: t("titleWorkflows"),
    radar: t("titleRadar"),
    imports: t("titleImports"),
    simulator: t("titleSimulator"),
    exports: t("titleExports"),
  };
  const pageTitle = $("page-title");
  if (pageTitle) pageTitle.textContent = titles[state.view] || t("titleOverview");

  // Badges & Health
  const counts = state.health?.counts || {};
  const wfCount = num(counts.workflows, state.workflows.length);
  const jobsCount = num(counts.jobRuns, state.dashboard?.summary?.totalJobs || 0);
  const findingsCount = num(counts.findings, state.dashboard?.summary?.totalFindings || 0);
  const radarCount =
    (state.dashboard?.topRoundingOffenders?.length || 0) +
    (state.dashboard?.topFlakyJobs?.length || 0);

  const badgeWf = $("nav-badge-workflows");
  if (badgeWf) {
    badgeWf.textContent = String(wfCount);
    badgeWf.hidden = wfCount <= 0;
  }
  const badgeRadar = $("nav-badge-radar");
  if (badgeRadar) {
    badgeRadar.textContent = String(radarCount);
    badgeRadar.hidden = radarCount <= 0;
  }
  const badgeImports = $("nav-badge-imports");
  if (badgeImports) {
    badgeImports.textContent = String(jobsCount);
    badgeImports.hidden = jobsCount <= 0;
  }

  const staticMode = isStaticBrowserMode();
  const healthDot = $("health-dot");
  const healthText = $("health-text");
  const dbMeta = $("db-meta");
  if (state.health && state.health.ok) {
    if (healthDot) {
      healthDot.dataset.status = "ok";
      healthDot.classList.add("ok", "healthy");
      healthDot.classList.remove("error");
    }
    if (healthText) {
      healthText.textContent = `${t(staticMode ? "healthOnlineStatic" : "healthOnline")} · v${state.health.version || "1.1.0"}`;
    }
    if (dbMeta) {
      dbMeta.textContent =
        wfCount > 0 || jobsCount > 0
          ? t("dbMetaSummary", { workflows: fmtInt(wfCount), jobs: fmtInt(jobsCount), findings: fmtInt(findingsCount) })
          : t("dbMetaEmpty");
    }
  } else if (state.health === false) {
    if (healthDot) {
      healthDot.dataset.status = "error";
      healthDot.classList.add("error");
      healthDot.classList.remove("ok", "healthy");
    }
    if (healthText) healthText.textContent = t("healthOffline");
    if (dbMeta) dbMeta.textContent = "127.0.0.1";
  } else {
    if (healthText) healthText.textContent = t("healthChecking");
  }

  // Top Meta Pills
  const pillsEl = $("top-meta-pills");
  if (pillsEl) {
    const runtimePill = staticMode
      ? `<span class="ad-meta-pill ad-meta-pill-static">${escapeHtml(t("pillBrowserStatic"))}</span>`
      : `<span class="ad-meta-pill ad-meta-pill-brand">${escapeHtml(t("pillLocalSqlite"))}</span>`;
    pillsEl.innerHTML = [
      runtimePill,
      `<span class="ad-meta-pill ad-meta-pill-mit">${escapeHtml(t("pillMit"))}</span>`,
      `<span class="ad-meta-pill">${escapeHtml(t("pillWorkflows", { n: fmtInt(wfCount) }))}</span>`,
      `<span class="ad-meta-pill">${escapeHtml(t("pillJobs", { n: fmtInt(jobsCount) }))}</span>`,
    ].join("");
  }
}

// ---------------- Data Loaders ----------------

async function refreshCoreData() {
  try {
    const [health, dashboard, wfRes] = await Promise.all([
      apiJson("/api/health"),
      apiJson("/api/dashboard"),
      apiJson("/api/workflows"),
    ]);
    state.health = health;
    state.dashboard = dashboard;
    state.workflows = (wfRes.items || []).map(normalizeWorkflow);
    if (dashboard?.ciGateYaml) {
      state.ciGateYaml = dashboard.ciGateYaml;
    }
    if (state.workflows.length > 0) {
      const stillExists = state.workflows.some((w) => String(w.id) === String(state.selectedWorkflowId));
      if (!stillExists) state.selectedWorkflowId = state.workflows[0].id;
    } else {
      state.selectedWorkflowId = null;
    }
  } catch (err) {
    state.health = false;
    showToast(t("toastErrorPrefix", { err: err.message }), "error");
  }
  syncShellUI();
}

async function refreshJobs(updateRegionOnly = false) {
  state.jobsLoading = true;
  if (updateRegionOnly) renderJobsLedgerRegion();
  try {
    const params = new URLSearchParams();
    if (state.jobFilters.q.trim()) params.set("q", state.jobFilters.q.trim());
    if (state.jobFilters.repo) params.set("repo", state.jobFilters.repo);
    if (state.jobFilters.runner) params.set("runner", state.jobFilters.runner);
    if (state.jobFilters.flakyOnly) params.set("flakyOnly", "1");
    params.set("limit", String(state.jobFilters.limit || 200));
    const res = await apiJson(`/api/jobs?${params.toString()}`);
    state.jobs = (res.items || []).map(normalizeJob);
    state.jobsTotal = num(res.total, state.jobs.length);
  } catch (err) {
    showToast(t("toastErrorPrefix", { err: err.message }), "error");
  } finally {
    state.jobsLoading = false;
    if (state.view === "imports") {
      if (updateRegionOnly) renderJobsLedgerRegion();
      else renderCurrentView();
    }
  }
}

async function refreshSimulator(usePost = false, updateRegionOnly = false) {
  state.simLoading = true;
  let didInitialSync = false;
  try {
    let res;
    if (usePost) {
      const pfRate = num(state.simParams.selfHostedPlatformFeePerMin, 0.002);
      res = await apiJson("/api/simulator", {
        method: "POST",
        body: {
          selfHostedHardwareMonthly: num(state.simParams.selfHostedHardwareMonthly, 120),
          includeSelfHostedPlatformFee: Boolean(state.simParams.includeSelfHostedPlatformFee),
          selfHostedPlatformFeePerMin: pfRate,
          selfHostedPlatformFeeRate: pfRate,
          perSecondRate: num(state.simParams.perSecondRate, 0.0025),
          bareMetalRate: num(state.simParams.bareMetalRate, 0.004),
          bareMetalSpeedup: num(state.simParams.bareMetalSpeedup, 1.7),
          yamlSavingsPct: num(state.simParams.yamlSavingsPct, 35),
        },
      });
    } else {
      res = await apiJson("/api/simulator");
      if (res && res.assumptions && !state.simSyncedOnce) {
        const a = res.assumptions;
        const dashSummary = state.dashboard?.summary || {};
        const hasExplicitYamlPct =
          a.yamlSavingsPct !== null && a.yamlSavingsPct !== undefined && Number.isFinite(Number(a.yamlSavingsPct));
        const hasEffectiveYamlPct =
          a.effectiveYamlSavingsPct !== null &&
          a.effectiveYamlSavingsPct !== undefined &&
          Number.isFinite(Number(a.effectiveYamlSavingsPct));
        const derivedYamlPct = hasExplicitYamlPct
          ? Math.round(num(a.yamlSavingsPct, DEFAULT_SIM_PARAMS.yamlSavingsPct))
          : hasEffectiveYamlPct
            ? Math.round(num(a.effectiveYamlSavingsPct, DEFAULT_SIM_PARAMS.yamlSavingsPct))
            : dashSummary.totalMonthlyCostUsd > 0 && dashSummary.estimatedYamlSavingsUsd > 0
              ? Math.min(65, Math.max(10, Math.round((dashSummary.estimatedYamlSavingsUsd / dashSummary.totalMonthlyCostUsd) * 100)))
              : DEFAULT_SIM_PARAMS.yamlSavingsPct;
        state.simParams = {
          selfHostedHardwareMonthly: num(a.selfHostedHardwareMonthly, DEFAULT_SIM_PARAMS.selfHostedHardwareMonthly),
          includeSelfHostedPlatformFee: Boolean(a.includeSelfHostedPlatformFee ?? DEFAULT_SIM_PARAMS.includeSelfHostedPlatformFee),
          selfHostedPlatformFeePerMin: num(
            a.selfHostedPlatformFeePerMin ?? a.selfHostedPlatformFeeRate,
            DEFAULT_SIM_PARAMS.selfHostedPlatformFeePerMin
          ),
          perSecondRate: num(a.perSecondRate, DEFAULT_SIM_PARAMS.perSecondRate),
          bareMetalRate: num(a.bareMetalRate, DEFAULT_SIM_PARAMS.bareMetalRate),
          bareMetalSpeedup: num(a.bareMetalSpeedup, DEFAULT_SIM_PARAMS.bareMetalSpeedup),
          yamlSavingsPct: derivedYamlPct,
        };
        state.simSyncedOnce = true;
        didInitialSync = true;
        if (
          !hasExplicitYamlPct &&
          hasEffectiveYamlPct &&
          Math.abs(derivedYamlPct - num(a.effectiveYamlSavingsPct, derivedYamlPct)) > 0.001
        ) {
          const pfRate = num(state.simParams.selfHostedPlatformFeePerMin, 0.002);
          res = await apiJson("/api/simulator", {
            method: "POST",
            body: {
              selfHostedHardwareMonthly: num(state.simParams.selfHostedHardwareMonthly, 65),
              includeSelfHostedPlatformFee: Boolean(state.simParams.includeSelfHostedPlatformFee),
              selfHostedPlatformFeePerMin: pfRate,
              selfHostedPlatformFeeRate: pfRate,
              perSecondRate: num(state.simParams.perSecondRate, 0.0025),
              bareMetalRate: num(state.simParams.bareMetalRate, 0.004),
              bareMetalSpeedup: num(state.simParams.bareMetalSpeedup, 1.7),
              yamlSavingsPct: derivedYamlPct,
            },
          });
        }
      }
    }
    state.simData = res;
  } catch (err) {
    showToast(t("toastErrorPrefix", { err: err.message }), "error");
  } finally {
    state.simLoading = false;
    if (state.view === "simulator") {
      if (updateRegionOnly && !didInitialSync && $("sim-results-region")) {
        renderSimulatorResultsRegion();
      } else {
        renderCurrentView();
      }
    }
  }
}

async function ensureCiGateYaml() {
  if (state.ciGateYaml) return;
  try {
    const res = await fetch(apiUrl("/api/export/ci-gate.yml"));
    if (res.ok) {
      const text = await res.text();
      if (text.trim()) {
        state.ciGateYaml = text;
        if (state.view === "exports") renderCurrentView();
        return;
      }
    }
  } catch {
    // Fallback below
  }
  state.ciGateYaml = DEFAULT_CI_GATE_YAML;
}

async function refreshAllAfterMutation() {
  await refreshCoreData();
  if (state.view === "imports") {
    await refreshJobs(false);
  } else if (state.view === "simulator") {
    await refreshSimulator(state.simSyncedOnce, false);
  } else {
    renderCurrentView();
  }
}

// ---------------- View 1: Overview Dashboard ----------------

function renderStackedTrendSvg(dailyTrend) {
  if (!Array.isArray(dailyTrend) || dailyTrend.length === 0) {
    return `<div class="ad-callout-info">${escapeHtml(t("chartNoTrend"))}</div>`;
  }

  const width = 740;
  const height = 248;
  const padL = 48;
  const padR = 14;
  const padT = 16;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxBilled = Math.max(
    1,
    ...dailyTrend.map((d) => num(d.actualMinutes, 0) + num(d.roundingWasteMinutes, 0)),
    ...dailyTrend.map((d) => num(d.billedMinutes, 0))
  );
  // Nice rounded upper axis ceiling
  const niceMax = Math.ceil(maxBilled / 10) * 10 || 10;

  const yTicks = [0, 0.25, 0.5, 0.75, 1];
  const gridLines = yTicks
    .map((ratio) => {
      const y = padT + plotH * (1 - ratio);
      const val = Math.round(niceMax * ratio);
      return `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="#E2E8F0" stroke-width="1" stroke-dasharray="${ratio === 0 ? "" : "3 3"}" />
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#64748B" font-size="11" class="ad-num">${escapeHtml(String(val))}</text>
      `;
    })
    .join("");

  const count = dailyTrend.length;
  const slotW = plotW / count;
  const barW = Math.max(6, Math.min(28, slotW * 0.66));
  const labelEvery = Math.max(1, Math.ceil(count / 8));

  const bars = dailyTrend
    .map((d, i) => {
      const actual = Math.max(0, num(d.actualMinutes, 0));
      const waste = Math.max(0, num(d.roundingWasteMinutes, 0));
      const actualH = (actual / niceMax) * plotH;
      const wasteH = (waste / niceMax) * plotH;
      const slotX = padL + i * slotW;
      const barX = slotX + (slotW - barW) / 2;
      const actualY = padT + plotH - actualH;
      const wasteY = actualY - wasteH;

      const showTick = i === 0 || i === count - 1 || i % labelEvery === 0;
      const shortDate = String(d.date || "").slice(5) || `#${i + 1}`;

      return `
        <g class="ad-chart-hover-zone" data-chart-idx="${i}" tabindex="0" role="button" aria-label="${escapeHtml(`${d.date}: ${fmtMin(actual)} actual, ${fmtMin(waste)} waste`)}">
          <rect class="ad-chart-col-bg" x="${slotX.toFixed(1)}" y="${padT}" width="${slotW.toFixed(1)}" height="${plotH}" fill="transparent" />
          ${actualH > 0 ? `<rect x="${barX.toFixed(1)}" y="${actualY.toFixed(1)}" width="${barW.toFixed(1)}" height="${actualH.toFixed(1)}" fill="#1D4ED8" rx="${wasteH > 0 ? 0 : 2.5}" />` : ""}
          ${wasteH > 0 ? `<rect x="${barX.toFixed(1)}" y="${wasteY.toFixed(1)}" width="${barW.toFixed(1)}" height="${wasteH.toFixed(1)}" fill="#DC2626" rx="2.5" />` : ""}
          ${showTick ? `<text x="${(slotX + slotW / 2).toFixed(1)}" y="${height - 10}" text-anchor="middle" fill="#64748B" font-size="10.5" class="ad-num">${escapeHtml(shortDate)}</text>` : ""}
        </g>
      `;
    })
    .join("");

  return `
    <div class="ad-chart-wrap" id="overview-trend-wrap">
      <svg class="ad-chart-svg" id="overview-trend-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(t("chartTitle"))}">
        ${gridLines}
        ${bars}
      </svg>
      <div class="ad-chart-tooltip" id="overview-trend-tooltip" hidden></div>
    </div>
  `;
}

function renderOverviewView() {
  const dash = state.dashboard || {};
  const s = dash.summary || {};
  const hasAnyData = num(s.totalJobs, 0) > 0 || num(s.workflowCount, 0) > 0 || state.workflows.length > 0;

  if (!hasAnyData) {
    return `
      <div class="ad-stack">
        <section class="ad-hero">
          <div class="ad-hero-grid-bg"></div>
          <div class="ad-hero-inner">
            <div class="ad-row">
              <span class="ad-meta-pill ad-meta-pill-brand">${escapeHtml(t("pillLocalSqlite"))}</span>
              <span class="ad-meta-pill ad-meta-pill-mit">${escapeHtml(t("pillMit"))}</span>
              <span class="ad-meta-pill">${escapeHtml(t("pillZeroUpload"))}</span>
            </div>
            <h2 class="ad-hero-title">${escapeHtml(t("heroTitle"))}</h2>
            <p class="ad-hero-desc">${escapeHtml(t("heroDesc"))}</p>
            <div class="ad-row">
              <button type="button" class="ad-btn ad-btn-primary" data-action="load-demo" data-preset="saas-team">${escapeHtml(t("heroCtaSaas"))}</button>
              <button type="button" class="ad-btn" data-action="load-demo" data-preset="monorepo">${escapeHtml(t("heroCtaMono"))}</button>
              <button type="button" class="ad-btn" data-action="goto-view" data-target="workflows">${escapeHtml(t("heroCtaUpload"))}</button>
              <button type="button" class="ad-btn ad-btn-ghost" data-action="goto-view" data-target="imports">${escapeHtml(t("heroCtaImport"))}</button>
            </div>
            <div class="ad-hero-features">
              <div class="ad-hero-feat">
                <h4>${escapeHtml(t("heroFeature1Title"))}</h4>
                <p>${escapeHtml(t("heroFeature1Desc"))}</p>
              </div>
              <div class="ad-hero-feat">
                <h4>${escapeHtml(t("heroFeature2Title"))}</h4>
                <p>${escapeHtml(t("heroFeature2Desc"))}</p>
              </div>
              <div class="ad-hero-feat">
                <h4>${escapeHtml(t("heroFeature3Title"))}</h4>
                <p>${escapeHtml(t("heroFeature3Desc"))}</p>
              </div>
            </div>
          </div>
        </section>
      </div>
    `;
  }

  const devHours = num(s.flakyDevHoursLost ?? s.devHoursLost, 0);
  const runnerBreakdown = Array.isArray(dash.runnerBreakdown) ? dash.runnerBreakdown : [];
  const topFindings = Array.isArray(dash.topFindings) ? dash.topFindings : [];

  const runnerHtml =
    runnerBreakdown.length === 0
      ? `<div class="ad-muted ad-text-sm">${escapeHtml(t("runnerEmpty"))}</div>`
      : runnerBreakdown
          .map((r) => {
            const share = Math.max(0, Math.min(100, num(r.sharePct, 0)));
            const osCls = runnerColorClass(r.os || r.tier);
            const barColor = osCls === "ad-os-mac" ? "#DC2626" : osCls === "ad-os-win" ? "#D97706" : "#1D4ED8";
            return `
              <div class="ad-runner-item">
                <div class="ad-runner-head">
                  <div class="ad-runner-label-wrap">
                    <span class="ad-badge ${osCls}">${escapeHtml(String(r.os || "linux").toUpperCase())}</span>
                    <span class="ad-fw-600 ad-text-sm ad-runner-name" title="${escapeHtml(r.label || r.tier)}">${escapeHtml(r.label || r.tier)}</span>
                  </div>
                  <div class="ad-num ad-fw-700 ad-text-sm ad-runner-cost">
                    ${escapeHtml(fmtUsd(r.costUsd))} <span class="ad-muted ad-fw-600">(${escapeHtml(fmtPct(share))})</span>
                  </div>
                </div>
                <div class="ad-bar-track">
                  <div class="ad-bar-fill" style="width:${share.toFixed(1)}%;background:${barColor};"></div>
                </div>
                <div class="ad-text-xs ad-muted ad-num">
                  ${escapeHtml(t("runnerJobsMeta", { jobs: fmtInt(r.jobs), actual: fmtMin(r.actualMinutes), billed: fmtMin(r.billedMinutes) }))}
                </div>
              </div>
            `;
          })
          .join("");

  const queueHtml =
    topFindings.length === 0
      ? `<div class="ad-muted ad-text-sm">${escapeHtml(t("actionQueueEmpty"))}</div>`
      : `
        <div class="ad-table-wrap">
          <table class="ad-table">
            <thead>
              <tr>
                <th>${escapeHtml(t("colSeverity"))}</th>
                <th>${escapeHtml(t("colRule"))}</th>
                <th>${escapeHtml(t("colTarget"))}</th>
                <th>${escapeHtml(t("colFinding"))}</th>
                <th class="ad-num-right">${escapeHtml(t("colSavings"))}</th>
                <th class="ad-num-right">${escapeHtml(t("colAction"))}</th>
              </tr>
            </thead>
            <tbody>
              ${topFindings
                .map((f, idx) => {
                  const titleText = localizedField(f, "title") || f.title;
                  const msgText = localizedField(f, "message") || f.message;
                  return `
                    <tr>
                      <td><span class="ad-badge ${sevBadgeClass(f.severity)}">${escapeHtml(sevLabel(f.severity))}</span></td>
                      <td><span class="ad-rule-chip">${escapeHtml(f.ruleId || "AD000")}</span></td>
                      <td>
                        <div class="ad-fw-600 ad-text-sm">${escapeHtml(f.repoName || "local")}</div>
                        <div class="ad-mono ad-text-xs ad-muted">${escapeHtml(f.path || "")}</div>
                      </td>
                      <td>
                        <div class="ad-fw-600 ad-text-sm">${escapeHtml(titleText)}</div>
                        <div class="ad-text-xs ad-muted">${escapeHtml(msgText)}</div>
                      </td>
                      <td class="ad-num-right ad-fw-700 ad-text-success">+${escapeHtml(fmtUsd(f.estMonthlySavingsUsd))}/mo</td>
                      <td class="ad-num-right">
                        <div class="ad-row" style="justify-content:flex-end;gap:6px;">
                          <button type="button" class="ad-btn ad-btn-sm ad-btn-ghost" data-action="open-finding-drawer" data-finding-idx="${idx}">${escapeHtml(t("btnQuickDrawer"))}</button>
                          <button type="button" class="ad-btn ad-btn-sm ad-btn-primary" data-action="inspect-finding" data-workflow-id="${escapeHtml(String(f.workflowId ?? ""))}">${escapeHtml(t("btnInspectDiff"))}</button>
                        </div>
                      </td>
                    </tr>
                  `;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      `;

  return `
    <div class="ad-stack">
      <section class="ad-kpi-grid">
        <article class="ad-kpi-card" style="--kpi-accent:#1D4ED8;">
          <div class="ad-kpi-label">${escapeHtml(t("kpiMonthlySpend"))}</div>
          <div class="ad-kpi-val">${escapeHtml(fmtUsd(s.totalMonthlyCostUsd))}</div>
          <div class="ad-kpi-sub ad-num">${escapeHtml(t("kpiMonthlySpendSub", { actual: fmtMin(s.totalActualMinutes), billed: fmtMin(s.totalBilledMinutes), jobs: fmtInt(s.totalJobs) }))}</div>
        </article>
        <article class="ad-kpi-card" style="--kpi-accent:#DC2626;">
          <div class="ad-kpi-label">${escapeHtml(t("kpiRoundingTax"))}</div>
          <div class="ad-kpi-val ad-text-danger">${escapeHtml(fmtUsd(s.roundingTaxUsd))}</div>
          <div class="ad-kpi-sub ad-num">${escapeHtml(t("kpiRoundingTaxSub", { waste: fmtMin(s.roundingWasteMinutes), pct: fmtPct(s.roundingTaxPct) }))}</div>
        </article>
        <article class="ad-kpi-card" style="--kpi-accent:#D97706;">
          <div class="ad-kpi-label">${escapeHtml(t("kpiFlakyTax"))}</div>
          <div class="ad-kpi-val ad-text-warn">${escapeHtml(fmtUsd(s.flakyWasteUsd))}</div>
          <div class="ad-kpi-sub ad-num">${escapeHtml(t("kpiFlakyTaxSub", { retries: fmtInt(s.flakyRetryCount), hours: fmtHours(devHours) }))}</div>
        </article>
        <article class="ad-kpi-card" style="--kpi-accent:#059669;">
          <div class="ad-kpi-label">${escapeHtml(t("kpiRecoverable"))}</div>
          <div class="ad-kpi-val ad-text-success">${escapeHtml(fmtUsd(s.totalRecoverableMonthlyUsd))}</div>
          <div class="ad-kpi-sub ad-num">${escapeHtml(t("kpiRecoverableSub", { annual: fmtUsd(s.totalRecoverableAnnualUsd, 0), findings: fmtInt(s.totalFindings), critical: fmtInt(s.criticalFindings) }))}</div>
        </article>
      </section>

      <section class="ad-grid-overview">
        <div class="ad-card">
          <div class="ad-card-header">
            <div>
              <h3 class="ad-card-title">${escapeHtml(t("chartTitle"))}</h3>
              <p class="ad-card-sub">${escapeHtml(t("chartSubtitle"))}</p>
            </div>
            <div class="ad-row ad-text-xs ad-fw-600">
              <span class="ad-row" style="gap:5px;"><span class="ad-legend-dot" style="background:#1D4ED8;"></span>${escapeHtml(t("chartLegendActual"))}</span>
              <span class="ad-row" style="gap:5px;"><span class="ad-legend-dot" style="background:#DC2626;"></span>${escapeHtml(t("chartLegendWaste"))}</span>
            </div>
          </div>
          ${renderStackedTrendSvg(dash.dailyTrend || [])}
        </div>

        <div class="ad-card">
          <div class="ad-card-header">
            <div>
              <h3 class="ad-card-title">${escapeHtml(t("runnerBreakdownTitle"))}</h3>
              <p class="ad-card-sub">${escapeHtml(t("runnerBreakdownSubtitle"))}</p>
            </div>
          </div>
          ${runnerHtml}
        </div>
      </section>

      <section class="ad-card">
        <div class="ad-card-header">
          <div>
            <h3 class="ad-card-title">${escapeHtml(t("actionQueueTitle"))}</h3>
            <p class="ad-card-sub">${escapeHtml(t("actionQueueSubtitle"))}</p>
          </div>
          <button type="button" class="ad-btn ad-btn-sm" data-action="goto-view" data-target="workflows">${escapeHtml(t("navWorkflows"))} →</button>
        </div>
        ${queueHtml}
      </section>
    </div>
  `;
}

// ---------------- View 2: Workflow Audit & Auto-Diet ----------------

function renderUnifiedDiffHtml(diffText) {
  if (!diffText || !diffText.trim()) {
    return `<div class="ad-callout-sec" style="margin-top:10px;">${escapeHtml(t("wfNoDiffMsg"))}</div>`;
  }
  const lines = diffText.split(/\r?\n/);
  let oldLine = 0;
  let newLine = 0;

  const rows = lines.map((line) => {
    if (line.startsWith("@@")) {
      const match = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
      if (match) {
        oldLine = Number(match[1]);
        newLine = Number(match[2]);
      }
      return `<div class="ad-diff-line ad-diff-hunk"><span class="ad-diff-ln">…</span><span class="ad-diff-ln">…</span><span class="ad-diff-sig"></span><span>${escapeHtml(line)}</span></div>`;
    }
    if (line.startsWith("---") || line.startsWith("+++") || line.startsWith("diff ") || line.startsWith("index ")) {
      return `<div class="ad-diff-line ad-diff-meta"><span class="ad-diff-ln"></span><span class="ad-diff-ln"></span><span class="ad-diff-sig"></span><span>${escapeHtml(line)}</span></div>`;
    }
    if (line.startsWith("+")) {
      const ln = newLine || "";
      if (newLine) newLine += 1;
      return `<div class="ad-diff-line ad-diff-add"><span class="ad-diff-ln"></span><span class="ad-diff-ln">${escapeHtml(String(ln))}</span><span class="ad-diff-sig">+</span><span>${escapeHtml(line.slice(1))}</span></div>`;
    }
    if (line.startsWith("-")) {
      const ln = oldLine || "";
      if (oldLine) oldLine += 1;
      return `<div class="ad-diff-line ad-diff-del"><span class="ad-diff-ln">${escapeHtml(String(ln))}</span><span class="ad-diff-ln"></span><span class="ad-diff-sig">-</span><span>${escapeHtml(line.slice(1))}</span></div>`;
    }
    const oLn = oldLine || "";
    const nLn = newLine || "";
    if (oldLine) oldLine += 1;
    if (newLine) newLine += 1;
    const text = line.startsWith(" ") ? line.slice(1) : line;
    return `<div class="ad-diff-line"><span class="ad-diff-ln">${escapeHtml(String(oLn))}</span><span class="ad-diff-ln">${escapeHtml(String(nLn))}</span><span class="ad-diff-sig"> </span><span>${escapeHtml(text)}</span></div>`;
  });

  return `<div class="ad-diff-box">${rows.join("")}</div>`;
}

function renderNumberedYamlHtml(yamlText) {
  const lines = String(yamlText || "").split(/\r?\n/);
  const rows = lines
    .map(
      (line, idx) =>
        `<div class="ad-diff-line"><span class="ad-diff-ln">${idx + 1}</span><span class="ad-diff-ln"></span><span class="ad-diff-sig"></span><span>${escapeHtml(line)}</span></div>`
    )
    .join("");
  return `<div class="ad-diff-box">${rows}</div>`;
}

function scorePillClass(score) {
  if (score >= 80) return "ad-score-good";
  if (score >= 55) return "ad-score-warn";
  return "ad-score-bad";
}

function getFilteredWorkflows() {
  const q = state.workflowFilter.trim().toLowerCase();
  if (!q) return state.workflows;
  return state.workflows.filter((w) => {
    if (w.repoName.toLowerCase().includes(q) || w.path.toLowerCase().includes(q) || w.filename.toLowerCase().includes(q)) {
      return true;
    }
    return w.findings.some((f) => f.ruleId.toLowerCase().includes(q) || f.title.toLowerCase().includes(q));
  });
}

function renderWorkflowListHtml() {
  const list = getFilteredWorkflows();
  if (list.length === 0) {
    return `<div class="ad-muted ad-text-sm" style="padding:12px 2px;">${escapeHtml(t("wfListEmpty"))}</div>`;
  }
  return list
    .map((w) => {
      const counts = { critical: 0, high: 0, medium: 0, low: 0 };
      w.findings.forEach((f) => {
        if (counts[f.severity] !== undefined) counts[f.severity] += 1;
      });
      const active = String(w.id) === String(state.selectedWorkflowId);
      return `
        <article class="ad-wf-item ${active ? "active" : ""}" data-action="select-workflow" data-id="${escapeHtml(String(w.id))}">
          <div class="ad-row-between" style="align-items:flex-start;">
            <div style="min-width:0;flex:1;">
              <div class="ad-text-xs ad-muted ad-fw-600">${escapeHtml(w.repoName)}</div>
              <div class="ad-mono ad-fw-700 ad-text-sm" style="word-break:break-all;margin-top:2px;">${escapeHtml(w.path)}</div>
            </div>
            <span class="ad-score-pill ${scorePillClass(w.score)}" title="${escapeHtml(t("wfScoreLabel"))}">${escapeHtml(String(Math.round(w.score)))}</span>
          </div>
          <div class="ad-row-between" style="margin-top:10px;">
            <div class="ad-row" style="gap:5px;">
              ${counts.critical ? `<span class="ad-badge ad-sev-critical">C:${counts.critical}</span>` : ""}
              ${counts.high ? `<span class="ad-badge ad-sev-high">H:${counts.high}</span>` : ""}
              ${counts.medium ? `<span class="ad-badge ad-sev-medium">M:${counts.medium}</span>` : ""}
              ${counts.low ? `<span class="ad-badge ad-sev-low">L:${counts.low}</span>` : ""}
              ${w.findings.length === 0 ? `<span class="ad-badge ad-badge-success">100%</span>` : ""}
            </div>
            <div class="ad-row" style="gap:6px;">
              <span class="ad-text-xs ad-fw-700 ad-text-success ad-num">${escapeHtml(t("wfSavingsMo", { usd: fmtUsd(w.estMonthlySavingsUsd) }))}</span>
              <button type="button" class="ad-btn ad-btn-sm ad-btn-danger" data-action="prompt-delete-workflow" data-id="${escapeHtml(String(w.id))}">${escapeHtml(t("wfBtnDelete"))}</button>
            </div>
          </div>
        </article>
      `;
    })
    .join("");
}

function renderWorkflowInspectorHtml() {
  const wf = state.workflows.find((w) => String(w.id) === String(state.selectedWorkflowId));
  if (!wf) {
    return `<div class="ad-card"><div class="ad-muted ad-text-sm">${escapeHtml(t("wfSelectPrompt"))}</div></div>`;
  }

  const healthTag =
    wf.score >= 80 ? t("wfHealthGood") : wf.score >= 55 ? t("wfHealthWarn") : t("wfHealthBad");

  const findingsHtml =
    wf.findings.length === 0
      ? `<div class="ad-callout-sec">${escapeHtml(t("wfNoFindings"))}</div>`
      : `<div class="ad-stack" style="gap:9px;">
          ${wf.findings
            .map((f, idx) => {
              const titleText = localizedField(f, "title") || f.title;
              const msgText = localizedField(f, "message") || f.message;
              const sugText = localizedField(f, "suggestion") || f.suggestion;
              return `
                <div class="ad-finding-item">
                  <div class="ad-row-between">
                    <div class="ad-row" style="gap:7px;">
                      <span class="ad-badge ${sevBadgeClass(f.severity)}">${escapeHtml(sevLabel(f.severity))}</span>
                      <span class="ad-rule-chip">${escapeHtml(f.ruleId)}</span>
                      ${f.line ? `<span class="ad-badge ad-badge-neutral ad-mono">${escapeHtml(t("wfLinePrefix", { line: f.line }))}</span>` : ""}
                      <span class="ad-fw-700 ad-text-sm">${escapeHtml(titleText)}</span>
                    </div>
                    <div class="ad-row" style="gap:8px;">
                      ${f.estMonthlySavingsUsd > 0 ? `<span class="ad-text-xs ad-fw-700 ad-text-success ad-num">+${escapeHtml(fmtUsd(f.estMonthlySavingsUsd))}/mo</span>` : ""}
                      <button type="button" class="ad-btn ad-btn-sm ad-btn-ghost" data-action="open-wf-finding-drawer" data-wf-id="${escapeHtml(String(wf.id))}" data-f-idx="${idx}">${escapeHtml(t("btnQuickDrawer"))}</button>
                    </div>
                  </div>
                  <div class="ad-text-sm ad-muted">${escapeHtml(msgText)}</div>
                  ${sugText ? `<div class="ad-text-xs" style="color:#0F172A;"><strong>${escapeHtml(t("wfSuggestionLabel"))}</strong> ${escapeHtml(sugText)}</div>` : ""}
                </div>
              `;
            })
            .join("")}
        </div>`;

  let codeContent = "";
  if (state.workflowDetailTab === "diff") {
    codeContent = renderUnifiedDiffHtml(wf.unifiedDiff);
  } else if (state.workflowDetailTab === "patched") {
    codeContent = renderNumberedYamlHtml(wf.patchedYaml || wf.rawYaml);
  } else {
    codeContent = renderNumberedYamlHtml(wf.rawYaml);
  }

  return `
    <div class="ad-stack">
      <div class="ad-card">
        <div class="ad-row-between" style="align-items:flex-start;">
          <div>
            <div class="ad-row" style="gap:8px;">
              <span class="ad-score-pill ${scorePillClass(wf.score)}">${escapeHtml(String(Math.round(wf.score)))} / 100</span>
              <span class="ad-badge ad-badge-neutral">${escapeHtml(healthTag)}</span>
              <span class="ad-text-xs ad-muted">${escapeHtml(wf.repoName)}</span>
            </div>
            <h3 class="ad-card-title ad-mono" style="margin-top:8px;word-break:break-all;">${escapeHtml(wf.path)}</h3>
            <p class="ad-card-sub ad-num">
              ${escapeHtml(t("wfFindingsCount", { n: wf.findings.length }))} ·
              <strong class="ad-text-success">${escapeHtml(fmtUsd(wf.estMonthlySavingsUsd))}/mo</strong>
              (${escapeHtml(fmtUsd(wf.estMonthlySavingsUsd * 12, 0))}/yr)
            </p>
          </div>
          <div class="ad-row">
            <button type="button" class="ad-btn ad-btn-sm" data-action="copy-wf-patch" data-id="${escapeHtml(String(wf.id))}">${escapeHtml(t("wfBtnCopyPatch"))}</button>
            <button type="button" class="ad-btn ad-btn-sm ad-btn-primary" data-action="download-wf-patch" data-id="${escapeHtml(String(wf.id))}">${escapeHtml(t("wfBtnDownloadPatch"))}</button>
            <button type="button" class="ad-btn ad-btn-sm ad-btn-success" data-action="download-wf-yaml" data-id="${escapeHtml(String(wf.id))}">${escapeHtml(t("wfBtnDownloadYaml"))}</button>
          </div>
        </div>
      </div>

      <div class="ad-card">
        <div class="ad-card-header">
          <h4 class="ad-card-title">${escapeHtml(t("wfFindingsHeading", { n: wf.findings.length }))}</h4>
        </div>
        ${findingsHtml}
      </div>

      <div class="ad-card">
        <div class="ad-row-between" style="margin-bottom:12px;">
          <div class="ad-tabs" role="tablist">
            <button type="button" class="ad-tab ${state.workflowDetailTab === "diff" ? "active" : ""}" data-action="wf-code-tab" data-tab="diff">${escapeHtml(t("wfTabDiff"))}</button>
            <button type="button" class="ad-tab ${state.workflowDetailTab === "patched" ? "active" : ""}" data-action="wf-code-tab" data-tab="patched">${escapeHtml(t("wfTabPatched"))}</button>
            <button type="button" class="ad-tab ${state.workflowDetailTab === "raw" ? "active" : ""}" data-action="wf-code-tab" data-tab="raw">${escapeHtml(t("wfTabRaw"))}</button>
          </div>
          <button type="button" class="ad-btn ad-btn-sm" data-action="copy-wf-active-code" data-id="${escapeHtml(String(wf.id))}">${escapeHtml(t("wfCopyCode"))}</button>
        </div>
        ${codeContent}
      </div>
    </div>
  `;
}

function renderWorkflowsView() {
  const stagedChips =
    state.workflowStagedFiles.length > 0
      ? `
        <div class="ad-row-between" style="margin-top:10px;">
          <span class="ad-text-xs ad-fw-600 ad-muted">${escapeHtml(t("wfStagedFiles", { n: state.workflowStagedFiles.length }))}</span>
          <button type="button" class="ad-btn ad-btn-sm ad-btn-ghost" data-action="clear-staged-wf">${escapeHtml(t("wfClearStaged"))}</button>
        </div>
        <div class="ad-file-chips">
          ${state.workflowStagedFiles
            .map(
              (f, i) => `
                <span class="ad-file-chip">
                  <span>${escapeHtml(f.path)}</span>
                  <button type="button" data-action="remove-staged-wf" data-idx="${i}" aria-label="Remove">×</button>
                </span>
              `
            )
            .join("")}
        </div>
      `
      : "";

  return `
    <div class="ad-stack">
      <section class="ad-card">
        <div class="ad-card-header">
          <div>
            <h3 class="ad-card-title">${escapeHtml(t("wfComposerTitle"))}</h3>
            <p class="ad-card-sub">${escapeHtml(t("wfComposerSubtitle"))}</p>
          </div>
          <button type="button" class="ad-btn ad-btn-sm" data-action="insert-sample-yaml">${escapeHtml(t("wfLoadSampleYaml"))}</button>
        </div>

        <form id="workflow-audit-form" class="ad-grid-2">
          <div class="ad-stack" style="gap:12px;">
            <div class="ad-dropzone" id="wf-dropzone" data-dropzone="workflow">
              <input type="file" id="wf-file-input" accept=".yml,.yaml,text/yaml,application/x-yaml" multiple hidden />
              <div class="ad-fw-700 ad-text-sm">${escapeHtml(t("wfDropTitle"))}</div>
              <div class="ad-text-xs ad-muted" style="margin:4px 0 10px;">${escapeHtml(t("wfDropHint"))}</div>
              <button type="button" class="ad-btn ad-btn-sm" data-action="trigger-file" data-target="wf-file-input">${escapeHtml(t("wfBrowseFiles"))}</button>
            </div>
            ${stagedChips}
            <div class="ad-grid-2" style="gap:10px;">
              <label class="ad-field">
                <span class="ad-label">${escapeHtml(t("wfRepoLabel"))}</span>
                <input type="text" class="ad-input" name="repoName" id="wf-repo-input" value="${escapeHtml(state.workflowFormRepo)}" placeholder="acme/web-platform" />
              </label>
              <label class="ad-field">
                <span class="ad-label">${escapeHtml(t("wfPathLabel"))}</span>
                <input type="text" class="ad-input ad-mono" name="path" id="wf-path-input" value="${escapeHtml(state.workflowFormPath)}" placeholder=".github/workflows/ci.yml" />
              </label>
            </div>
          </div>

          <div class="ad-stack" style="gap:10px;">
            <label class="ad-field" style="flex:1;">
              <span class="ad-label">${escapeHtml(t("wfPasteLabel"))}</span>
              <textarea class="ad-textarea" name="content" id="wf-yaml-input" placeholder="${escapeHtml(t("wfPastePlaceholder"))}">${escapeHtml(state.workflowFormYaml)}</textarea>
            </label>
            <div class="ad-row" style="justify-content:flex-end;">
              <button type="submit" class="ad-btn ad-btn-primary" ${state.workflowAuditing ? "disabled" : ""}>
                ${escapeHtml(state.workflowAuditing ? t("wfAuditing") : t("wfAuditBtn"))}
              </button>
            </div>
          </div>
        </form>
      </section>

      <section class="ad-grid-workflows">
        <div class="ad-card">
          <div class="ad-card-header" style="margin-bottom:10px;">
            <h3 class="ad-card-title">${escapeHtml(t("wfListTitle", { n: state.workflows.length }))}</h3>
          </div>
          <input type="search" class="ad-input" id="wf-filter-input" data-search-input="1" value="${escapeHtml(state.workflowFilter)}" placeholder="${escapeHtml(t("wfSearchPlaceholder"))}" style="margin-bottom:12px;" />
          <div class="ad-wf-list" id="wf-list-region">
            ${renderWorkflowListHtml()}
          </div>
        </div>

        <div id="wf-inspector-region">
          ${renderWorkflowInspectorHtml()}
        </div>
      </section>
    </div>
  `;
}

// ---------------- View 3: Rounding Tax & Flaky Radar ----------------

function renderRadarTablesRegion() {
  const dash = state.dashboard || {};
  const q = state.radarFilter.trim().toLowerCase();
  const rawRounding = Array.isArray(dash.topRoundingOffenders) ? dash.topRoundingOffenders : [];
  const rawFlaky = Array.isArray(dash.topFlakyJobs) ? dash.topFlakyJobs : [];

  const rounding = q
    ? rawRounding.filter((r) =>
        `${r.repoName} ${r.workflowName} ${r.jobName} ${r.runnerTier}`.toLowerCase().includes(q)
      )
    : rawRounding;

  const flaky = q
    ? rawFlaky.filter((f) => `${f.repoName} ${f.workflowName} ${f.jobName}`.toLowerCase().includes(q))
    : rawFlaky;

  const showRounding = state.radarTab === "all" || state.radarTab === "rounding";
  const showFlaky = state.radarTab === "all" || state.radarTab === "flaky";

  const roundingCard = showRounding
    ? `
      <section class="ad-card">
        <div class="ad-card-header">
          <div>
            <h3 class="ad-card-title">${escapeHtml(t("radarRoundingTitle"))}</h3>
            <p class="ad-card-sub">${escapeHtml(t("radarRoundingDesc"))}</p>
          </div>
        </div>
        ${
          rounding.length === 0
            ? `<div class="ad-muted ad-text-sm">${escapeHtml(t("radarRoundingEmpty"))}</div>`
            : `
              <div class="ad-table-wrap">
                <table class="ad-table">
                  <thead>
                    <tr>
                      <th>${escapeHtml(t("colRepoWorkflowJob"))}</th>
                      <th>${escapeHtml(t("colRunnerTier"))}</th>
                      <th class="ad-num-right">${escapeHtml(t("colRuns"))}</th>
                      <th class="ad-num-right">${escapeHtml(t("colAvgActualVsBilled"))}</th>
                      <th style="min-width:170px;">${escapeHtml(t("colWasteRate"))}</th>
                      <th class="ad-num-right">${escapeHtml(t("colMonthlyTax"))}</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${rounding
                      .map((r, idx) => {
                        const pct = Math.max(0, Math.min(100, num(r.roundingWastePct, 0)));
                        const barColor = pct >= 60 ? "#DC2626" : pct >= 35 ? "#D97706" : "#1D4ED8";
                        return `
                          <tr class="ad-row-clickable" data-action="open-offender-drawer" data-idx="${idx}">
                            <td>
                              <div class="ad-fw-700 ad-text-sm">${escapeHtml(r.jobName)}</div>
                              <div class="ad-text-xs ad-muted">${escapeHtml(r.repoName)} · ${escapeHtml(r.workflowName)}</div>
                            </td>
                            <td><span class="ad-badge ${runnerColorClass(r.runnerTier)}">${escapeHtml(r.runnerTier)}</span></td>
                            <td class="ad-num-right">${escapeHtml(fmtInt(r.runs))}</td>
                            <td class="ad-num-right">
                              <span class="ad-fw-700">${escapeHtml(fmtSec(r.avgSeconds))}</span>
                              <span class="ad-muted"> vs </span>
                              <span class="ad-fw-600 ad-text-danger">${escapeHtml(fmtNum(r.avgBilledMinutes, 1))}m</span>
                            </td>
                            <td>
                              <div class="ad-row-between ad-text-xs ad-num" style="margin-bottom:4px;">
                                <span class="ad-fw-700" style="color:${barColor};">${escapeHtml(fmtPct(pct))}</span>
                              </div>
                              <div class="ad-bar-track">
                                <div class="ad-bar-fill" style="width:${pct.toFixed(1)}%;background:${barColor};"></div>
                              </div>
                            </td>
                            <td class="ad-num-right ad-fw-700 ad-text-danger">${escapeHtml(fmtUsd(r.monthlyRoundingTaxUsd))}/mo</td>
                          </tr>
                        `;
                      })
                      .join("")}
                  </tbody>
                </table>
              </div>
            `
        }
      </section>
    `
    : "";

  const flakyCard = showFlaky
    ? `
      <section class="ad-card">
        <div class="ad-card-header">
          <div>
            <h3 class="ad-card-title">${escapeHtml(t("radarFlakyTitle"))}</h3>
            <p class="ad-card-sub">${escapeHtml(t("radarFlakyDesc"))}</p>
          </div>
        </div>
        ${
          flaky.length === 0
            ? `<div class="ad-muted ad-text-sm">${escapeHtml(t("radarFlakyEmpty"))}</div>`
            : `
              <div class="ad-table-wrap">
                <table class="ad-table">
                  <thead>
                    <tr>
                      <th>${escapeHtml(t("colRepoWorkflowJob"))}</th>
                      <th class="ad-num-right">${escapeHtml(t("colFlakyRetries"))}</th>
                      <th style="min-width:155px;">${escapeHtml(t("colFlakyRate"))}</th>
                      <th class="ad-num-right">${escapeHtml(t("colWasteMin"))}</th>
                      <th class="ad-num-right">${escapeHtml(t("colWasteUsd"))}</th>
                      <th class="ad-num-right">${escapeHtml(t("colDevHours"))}</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${flaky
                      .map((f) => {
                        const rate = Math.max(0, Math.min(100, num(f.flakyRatePct, 0)));
                        const barColor = rate >= 25 ? "#DC2626" : "#D97706";
                        return `
                          <tr>
                            <td>
                              <div class="ad-fw-700 ad-text-sm">${escapeHtml(f.jobName)}</div>
                              <div class="ad-text-xs ad-muted">${escapeHtml(f.repoName)} · ${escapeHtml(f.workflowName)}</div>
                            </td>
                            <td class="ad-num-right ad-fw-700">${escapeHtml(fmtInt(f.flakyRetries))} <span class="ad-muted">/ ${escapeHtml(fmtInt(f.totalRuns))}</span></td>
                            <td>
                              <div class="ad-text-xs ad-fw-700 ad-num" style="color:${barColor};margin-bottom:4px;">${escapeHtml(fmtPct(rate))}</div>
                              <div class="ad-bar-track">
                                <div class="ad-bar-fill" style="width:${rate.toFixed(1)}%;background:${barColor};"></div>
                              </div>
                            </td>
                            <td class="ad-num-right">${escapeHtml(fmtMin(f.wasteMinutes))}</td>
                            <td class="ad-num-right ad-fw-700 ad-text-danger">${escapeHtml(fmtUsd(f.wasteUsd))}</td>
                            <td class="ad-num-right ad-fw-700 ad-text-warn">${escapeHtml(fmtHours(f.devHoursLost))}</td>
                          </tr>
                        `;
                      })
                      .join("")}
                  </tbody>
                </table>
              </div>
            `
        }
      </section>
    `
    : "";

  return `${roundingCard}${flakyCard}`;
}

function renderRadarView() {
  const dash = state.dashboard || {};
  const s = dash.summary || {};
  const roundingCount = (dash.topRoundingOffenders || []).length;
  const flakyCount = (dash.topFlakyJobs || []).length;
  const combinedMonthly = num(s.roundingTaxUsd, 0) + num(s.flakyWasteUsd, 0);
  const devHours = num(s.flakyDevHoursLost ?? s.devHoursLost, 0);

  return `
    <div class="ad-stack">
      <section class="ad-kpi-grid-3">
        <article class="ad-kpi-card" style="--kpi-accent:#DC2626;">
          <div class="ad-kpi-label">${escapeHtml(t("radarSummaryRounding"))}</div>
          <div class="ad-kpi-val ad-text-danger">${escapeHtml(fmtUsd(s.roundingTaxUsd))}</div>
          <div class="ad-kpi-sub ad-num">${escapeHtml(t("radarSummaryRoundingSub", { waste: fmtMin(s.roundingWasteMinutes), pct: fmtPct(s.roundingTaxPct) }))}</div>
        </article>
        <article class="ad-kpi-card" style="--kpi-accent:#D97706;">
          <div class="ad-kpi-label">${escapeHtml(t("radarSummaryFlaky"))}</div>
          <div class="ad-kpi-val ad-text-warn">${escapeHtml(fmtUsd(s.flakyWasteUsd))}</div>
          <div class="ad-kpi-sub ad-num">${escapeHtml(t("radarSummaryFlakySub", { retries: fmtInt(s.flakyRetryCount), hours: fmtHours(devHours) }))}</div>
        </article>
        <article class="ad-kpi-card" style="--kpi-accent:#059669;">
          <div class="ad-kpi-label">${escapeHtml(t("radarSummaryCombined"))}</div>
          <div class="ad-kpi-val ad-text-success">${escapeHtml(fmtUsd(combinedMonthly))}</div>
          <div class="ad-kpi-sub ad-num">${escapeHtml(t("radarSummaryCombinedSub", { annual: fmtUsd(combinedMonthly * 12, 0) }))}</div>
        </article>
      </section>

      <div class="ad-row-between">
        <div class="ad-tabs" role="tablist">
          <button type="button" class="ad-tab ${state.radarTab === "all" ? "active" : ""}" data-action="radar-tab" data-tab="all">${escapeHtml(t("radarTabAll"))}</button>
          <button type="button" class="ad-tab ${state.radarTab === "rounding" ? "active" : ""}" data-action="radar-tab" data-tab="rounding">${escapeHtml(t("radarTabRounding", { n: roundingCount }))}</button>
          <button type="button" class="ad-tab ${state.radarTab === "flaky" ? "active" : ""}" data-action="radar-tab" data-tab="flaky">${escapeHtml(t("radarTabFlaky", { n: flakyCount }))}</button>
        </div>
        <input type="search" class="ad-input" id="radar-filter-input" data-search-input="1" style="max-width:300px;" value="${escapeHtml(state.radarFilter)}" placeholder="${escapeHtml(t("radarSearchPlaceholder"))}" />
      </div>

      <div class="ad-stack" id="radar-tables-region">
        ${renderRadarTablesRegion()}
      </div>
    </div>
  `;
}

// ---------------- View 4: Billing Imports & Live GitHub Fetch ----------------

function renderJobsLedgerRegion() {
  const host = $("jobs-ledger-region");
  if (!host) return;
  host.innerHTML = buildJobsLedgerInnerHtml();
}

function buildJobsLedgerInnerHtml() {
  const countBadge = `<span class="ad-badge ad-badge-neutral ad-num">${escapeHtml(t("ledgerCount", { shown: fmtInt(state.jobs.length), total: fmtInt(state.jobsTotal) }))}</span>`;

  if (state.jobs.length === 0) {
    return `
      <div class="ad-row-between" style="margin-bottom:10px;">${countBadge}</div>
      <div class="ad-muted ad-text-sm" style="padding:14px 2px;">${escapeHtml(t("ledgerEmpty"))}</div>
    `;
  }

  return `
    <div class="ad-row-between" style="margin-bottom:10px;">${countBadge}</div>
    <div class="ad-table-wrap">
      <table class="ad-table">
        <thead>
          <tr>
            <th>${escapeHtml(t("colRepoWorkflowJob"))}</th>
            <th>${escapeHtml(t("colRunnerTier"))}</th>
            <th>${escapeHtml(t("colConclusion"))}</th>
            <th class="ad-num-right">${escapeHtml(t("colDuration"))}</th>
            <th class="ad-num-right">${escapeHtml(t("colBilledMin"))}</th>
            <th class="ad-num-right">${escapeHtml(t("colRoundingWaste"))}</th>
            <th class="ad-num-right">${escapeHtml(t("colEstCost"))}</th>
          </tr>
        </thead>
        <tbody>
          ${state.jobs
            .map((j, idx) => {
              const conc = String(j.conclusion || j.status || "success").toLowerCase();
              const concCls =
                conc === "success" ? "ad-badge-success" : conc === "failure" ? "ad-sev-critical" : "ad-badge-neutral";
              const wasteCls = j.roundingWasteSeconds >= 35 ? "ad-text-danger ad-fw-700" : j.roundingWasteSeconds >= 20 ? "ad-text-warn ad-fw-600" : "ad-muted";
              return `
                <tr class="ad-row-clickable" data-action="open-job-drawer" data-job-idx="${idx}">
                  <td>
                    <div class="ad-row" style="gap:6px;">
                      <span class="ad-fw-700 ad-text-sm">${escapeHtml(j.jobName)}</span>
                      ${j.isFlakyRetry ? `<span class="ad-badge ad-sev-high">${escapeHtml(t("badgeFlaky"))}</span>` : ""}
                      ${j.runAttempt > 1 ? `<span class="ad-badge ad-badge-neutral ad-num">#${escapeHtml(String(j.runAttempt))}</span>` : ""}
                    </div>
                    <div class="ad-text-xs ad-muted">
                      ${escapeHtml(j.repoName)} · ${escapeHtml(j.workflowName)}
                      ${j.commitSha ? `· <span class="ad-mono">${escapeHtml(j.commitSha.slice(0, 7))}</span>` : ""}
                    </div>
                  </td>
                  <td><span class="ad-badge ${runnerColorClass(j.runnerOs || j.runnerTier)}">${escapeHtml(j.runnerTier)}</span></td>
                  <td><span class="ad-badge ${concCls}">${escapeHtml(conc)}</span></td>
                  <td class="ad-num-right">${escapeHtml(fmtSec(j.durationSeconds))}</td>
                  <td class="ad-num-right ad-fw-600">${escapeHtml(String(j.billedMinutes))}m</td>
                  <td class="ad-num-right ${wasteCls}">${escapeHtml(fmtSec(j.roundingWasteSeconds))}</td>
                  <td class="ad-num-right ad-fw-700">${escapeHtml(fmtUsd(j.estimatedCostUsd, 4))}</td>
                </tr>
              `;
            })
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

function renderImportsView() {
  const dash = state.dashboard || {};
  const batches = (dash.batches || []).map(normalizeBatch);

  // Collect distinct repos & runners for filter dropdowns
  const repoSet = new Set();
  state.workflows.forEach((w) => repoSet.add(w.repoName));
  state.jobs.forEach((j) => repoSet.add(j.repoName));
  (dash.topRoundingOffenders || []).forEach((r) => repoSet.add(r.repoName));
  const repos = Array.from(repoSet).filter(Boolean).sort();

  const runnerSet = new Set(["linux_2c", "windows_2c", "macos_3c", "linux_4c", "linux_8c", "macos_xl", "self_hosted"]);
  (dash.runnerBreakdown || []).forEach((r) => {
    if (r.tier) runnerSet.add(r.tier);
  });
  state.jobs.forEach((j) => {
    if (j.runnerTier) runnerSet.add(j.runnerTier);
  });
  const runners = Array.from(runnerSet).filter(Boolean);

  const reportBanner = state.lastImportReport
    ? `
      <section class="ad-card" style="border-left:4px solid #059669;">
        <div class="ad-row-between">
          <div>
            <div class="ad-fw-700 ad-text-sm">${escapeHtml(t("importReportTitle"))}: <span class="ad-mono">${escapeHtml(state.lastImportReport.label)}</span></div>
            <div class="ad-row ad-text-xs ad-num" style="margin-top:6px;gap:14px;">
              ${state.lastImportReport.workflowsImported !== undefined ? `<span>${escapeHtml(t("importReportWorkflows"))}: <strong>${escapeHtml(fmtInt(state.lastImportReport.workflowsImported))}</strong></span>` : ""}
              ${state.lastImportReport.rowCount !== undefined ? `<span>${escapeHtml(t("importReportTotal"))}: <strong>${escapeHtml(fmtInt(state.lastImportReport.rowCount))}</strong></span>` : ""}
              <span class="ad-text-success">${escapeHtml(t("importReportInserted"))}: <strong>+${escapeHtml(fmtInt(state.lastImportReport.insertedCount))}</strong></span>
              <span class="ad-muted">${escapeHtml(t("importReportSkipped"))}: <strong>${escapeHtml(fmtInt(state.lastImportReport.skippedDuplicates))}</strong></span>
            </div>
            ${state.lastImportReport.rateLimited ? `<div class="ad-callout-warn" style="margin-top:8px;">${escapeHtml(t("importReportRateLimited"))}</div>` : ""}
            ${Array.isArray(state.lastImportReport.warnings) && state.lastImportReport.warnings.length > 0 ? `<div class="ad-callout-warn" style="margin-top:8px;">${escapeHtml(t("importReportWarnings", { notes: state.lastImportReport.warnings.join(" · ") }))}</div>` : ""}
          </div>
          <button type="button" class="ad-btn ad-btn-sm ad-btn-ghost" data-action="dismiss-import-report">×</button>
        </div>
      </section>
    `
    : "";

  const batchesHtml =
    batches.length > 0
      ? `
        <section class="ad-card">
          <div class="ad-card-header" style="margin-bottom:8px;">
            <h3 class="ad-card-title">${escapeHtml(t("importBatchesTitle", { n: batches.length }))}</h3>
          </div>
          <div class="ad-row" style="gap:8px;">
            ${batches
              .slice(0, 8)
              .map(
                (b) => `
                  <span class="ad-meta-pill ad-num">
                    <strong>${escapeHtml(b.sourceType)}</strong> · ${escapeHtml(b.filename || b.repoName)} · +${escapeHtml(fmtInt(b.insertedCount))} (${escapeHtml(fmtInt(b.skippedDuplicates))} dup) · ${escapeHtml(fmtDateShort(b.importedAt))}
                  </span>
                `
              )
              .join("")}
          </div>
        </section>
      `
      : "";

  return `
    <div class="ad-stack">
      ${reportBanner}

      <section class="ad-grid-2">
        <div class="ad-card">
          <div class="ad-card-header">
            <div>
              <h3 class="ad-card-title">${escapeHtml(t("importGhTitle"))}</h3>
              <p class="ad-card-sub">${escapeHtml(t("importGhSubtitle"))}</p>
            </div>
          </div>

          <form id="github-fetch-form" class="ad-stack" style="gap:12px;">
            <label class="ad-field">
              <span class="ad-label">${escapeHtml(t("importGhRepoLabel"))}</span>
              <input type="text" class="ad-input ad-mono" id="gh-repo-input" name="repo" value="${escapeHtml(state.ghRepo)}" placeholder="${escapeHtml(t("importGhRepoPlaceholder"))}" autocomplete="off" />
            </label>

            <div class="ad-field">
              <span class="ad-label">${escapeHtml(t("importGhTokenLabel"))}</span>
              <div class="ad-row" style="flex-wrap:nowrap;">
                <input type="${state.ghTokenVisible ? "text" : "password"}" class="ad-input ad-mono" id="gh-token-input" name="token" value="${escapeHtml(state.ghToken)}" placeholder="${escapeHtml(t("importGhTokenPlaceholder"))}" autocomplete="off" spellcheck="false" />
                <button type="button" class="ad-btn ad-btn-sm" data-action="toggle-gh-token">${escapeHtml(state.ghTokenVisible ? t("importGhHideToken") : t("importGhShowToken"))}</button>
              </div>
            </div>

            <div class="ad-callout-sec">
              <span>${escapeHtml(t("importGhTokenNotice"))}</span>
            </div>

            <div class="ad-row-between">
              <label class="ad-row ad-text-xs ad-fw-600">
                <span>${escapeHtml(t("importGhMaxRunsLabel"))}</span>
                <input type="number" class="ad-input ad-num" id="gh-maxruns-input" name="maxRuns" min="5" max="100" step="5" value="${escapeHtml(String(state.ghMaxRuns))}" style="width:82px;" />
              </label>
              <button type="submit" class="ad-btn ad-btn-primary" ${state.ghFetching ? "disabled" : ""}>
                ${escapeHtml(state.ghFetching ? t("importGhFetching") : t("importGhSubmit"))}
              </button>
            </div>
          </form>
        </div>

        <div class="ad-card">
          <div class="ad-card-header">
            <div>
              <h3 class="ad-card-title">${escapeHtml(t("importLocalTitle"))}</h3>
              <p class="ad-card-sub">${escapeHtml(t("importLocalSubtitle"))}</p>
            </div>
          </div>

          <form id="local-import-form" class="ad-stack" style="gap:11px;">
            <div class="ad-dropzone" id="import-dropzone" data-dropzone="import">
              <input type="file" id="import-file-input" accept=".csv,.json,.txt,text/csv,application/json" hidden />
              <div class="ad-fw-700 ad-text-sm">${escapeHtml(state.importFilename || t("importDropTitle"))}</div>
              <div class="ad-text-xs ad-muted" style="margin:4px 0 10px;">${escapeHtml(t("importDropHint"))}</div>
              <button type="button" class="ad-btn ad-btn-sm" data-action="trigger-file" data-target="import-file-input">${escapeHtml(t("importBrowseBtn"))}</button>
            </div>

            <label class="ad-field">
              <span class="ad-label">${escapeHtml(t("importRepoOverride"))}</span>
              <input type="text" class="ad-input" id="import-repo-input" name="repoName" value="${escapeHtml(state.importRepoOverride)}" placeholder="${escapeHtml(t("importRepoOverridePlaceholder"))}" />
            </label>

            <label class="ad-field">
              <span class="ad-label">${escapeHtml(t("importPasteLabel"))}</span>
              <textarea class="ad-textarea" id="import-paste-input" name="payload" style="min-height:88px;" placeholder="${escapeHtml(t("importPastePlaceholder"))}">${escapeHtml(state.importPasteText)}</textarea>
            </label>

            <div class="ad-row" style="justify-content:flex-end;">
              <button type="submit" class="ad-btn ad-btn-primary" ${state.importing ? "disabled" : ""}>
                ${escapeHtml(state.importing ? t("importImporting") : t("importSubmitBtn"))}
              </button>
            </div>
          </form>
        </div>
      </section>

      ${batchesHtml}

      <section class="ad-card">
        <div class="ad-card-header">
          <div>
            <h3 class="ad-card-title">${escapeHtml(t("ledgerTitle"))}</h3>
          </div>
          <div class="ad-row" style="gap:8px;flex:1;justify-content:flex-end;">
            <input type="search" class="ad-input" id="jobs-search-input" data-search-input="1" style="max-width:280px;" value="${escapeHtml(state.jobFilters.q)}" placeholder="${escapeHtml(t("ledgerSearchPlaceholder"))}" />
            <select class="ad-select" id="jobs-repo-filter" style="max-width:190px;">
              <option value="">${escapeHtml(t("ledgerAllRepos"))}</option>
              ${repos
                .map(
                  (r) =>
                    `<option value="${escapeHtml(r)}" ${state.jobFilters.repo === r ? "selected" : ""}>${escapeHtml(r)}</option>`
                )
                .join("")}
            </select>
            <select class="ad-select" id="jobs-runner-filter" style="max-width:170px;">
              <option value="">${escapeHtml(t("ledgerAllRunners"))}</option>
              ${runners
                .map(
                  (rn) =>
                    `<option value="${escapeHtml(rn)}" ${state.jobFilters.runner === rn ? "selected" : ""}>${escapeHtml(rn)}</option>`
                )
                .join("")}
            </select>
            <label class="ad-row ad-text-xs ad-fw-600" style="gap:5px;cursor:pointer;white-space:nowrap;">
              <input type="checkbox" id="jobs-flaky-filter" ${state.jobFilters.flakyOnly ? "checked" : ""} />
              <span>${escapeHtml(t("ledgerFlakyOnly"))}</span>
            </label>
          </div>
        </div>
        <div id="jobs-ledger-region">
          ${buildJobsLedgerInnerHtml()}
        </div>
      </section>
    </div>
  `;
}

// ---------------- View 5: Compute Migration Savings Simulator ----------------

function truncateSvgLabel(text, maxChars = 44) {
  const str = String(text || "").trim();
  if (str.length <= maxChars) return str;
  const slice = str.slice(0, maxChars - 1);
  const lastBreak = Math.max(
    slice.lastIndexOf(" "),
    slice.lastIndexOf("/"),
    slice.lastIndexOf("+"),
    slice.lastIndexOf("("),
    slice.lastIndexOf("（")
  );
  const trimmed = lastBreak >= Math.floor(maxChars * 0.55) ? slice.slice(0, lastBreak) : slice;
  return `${trimmed.replace(/[\s/+（(-]+$/, "")}…`;
}

function renderSimulatorBarChartSvg(baselineMonthly, options) {
  if (!Array.isArray(options) || options.length === 0) return "";
  const maxVal = Math.max(1, num(baselineMonthly, 0), ...options.map((o) => num(o.monthlyUsd, 0)));
  const rowH = 52;
  const width = 880;
  const labelW = 296;
  const rightW = 148;
  const barAreaW = width - labelW - rightW;
  const height = options.length * rowH + 16;

  const rows = options
    .map((opt, idx) => {
      const y = idx * rowH + 10;
      const monthly = Math.max(0, num(opt.monthlyUsd, 0));
      const barW = Math.max(4, (monthly / maxVal) * barAreaW);
      const isBaseline = opt.id === "github_current" || opt.id === "github_hosted" || opt.id === "baseline" || idx === 0;
      const fill = opt.recommended ? "#059669" : isBaseline ? "#64748B" : "#1D4ED8";
      const savingsAnn = num(opt.savingsAnnualUsd, 0);
      const subRight =
        savingsAnn > 0.5
          ? `-${fmtUsd(savingsAnn, 0)}/yr`
          : savingsAnn < -0.5
            ? `+${fmtUsd(Math.abs(savingsAnn), 0)}/yr`
            : t("simBaselineBadge");
      const subColor = savingsAnn > 0.5 ? "#059669" : savingsAnn < -0.5 ? "#DC2626" : "#64748B";
      const fullName = String(localizedField(opt, "name") || opt.name || opt.id || "");
      const shortName = truncateSvgLabel(fullName, 44);

      return `
        <g transform="translate(0, ${y})">
          <text x="0" y="16" font-size="12.5" font-weight="700" fill="#0F172A"><title>${escapeHtml(fullName)}</title>${escapeHtml(shortName)}</text>
          <text x="0" y="33" font-size="11" fill="#64748B">${escapeHtml(opt.billingModel || "")}</text>
          <rect x="${labelW}" y="8" width="${barAreaW}" height="22" rx="6" fill="#F1F5F9" />
          <rect x="${labelW}" y="8" width="${barW.toFixed(1)}" height="22" rx="6" fill="${fill}" />
          <text x="${width}" y="17" text-anchor="end" font-size="13" font-weight="800" fill="#0F172A" class="ad-num">${escapeHtml(fmtUsd(monthly))}${escapeHtml(t("simMonthly"))}</text>
          <text x="${width}" y="33" text-anchor="end" font-size="11.5" font-weight="700" fill="${subColor}" class="ad-num">${escapeHtml(subRight)}</text>
        </g>
      `;
    })
    .join("");

  return `<svg class="ad-chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(t("simChartTitle"))}">${rows}</svg>`;
}

function buildSimulatorResultsHtml() {
  const data = state.simData;
  if (!data || !Array.isArray(data.options) || data.options.length === 0) {
    return `<div class="ad-card"><div class="ad-callout-info">${escapeHtml(t("simNoData"))}</div></div>`;
  }

  const baseline = num(data.baselineMonthlyUsd, 0);
  const options = data.options;
  const recommended =
    options.find((o) => o.recommended) ||
    options.reduce((best, cur) => (num(cur.monthlyUsd, Infinity) < num(best.monthlyUsd, Infinity) ? cur : best), options[0]);

  const recSaves = num(recommended?.savingsAnnualUsd, 0);
  const recPct = num(recommended?.savingsPct, 0);

  return `
    <div class="ad-stack">
      <section class="ad-sim-rec-banner">
        <div>
          <div class="ad-text-xs ad-fw-700" style="text-transform:uppercase;letter-spacing:0.05em;">${escapeHtml(t("simRecLabel"))}</div>
          <div style="font-size:20px;font-weight:800;margin-top:3px;">${escapeHtml(localizedField(recommended, "name") || recommended?.name || "")}</div>
          <div class="ad-text-sm" style="margin-top:2px;">
            ${escapeHtml(recSaves > 0.5 ? t("simRecSaves", { annual: fmtUsd(recSaves, 0), pct: fmtPct(recPct) }) : t("simRecBaseline"))}
          </div>
        </div>
        <div style="text-align:right;" class="ad-num">
          <div style="font-size:28px;font-weight:800;line-height:1.1;">${escapeHtml(fmtUsd(recommended?.monthlyUsd))}<span style="font-size:14px;font-weight:600;">${escapeHtml(t("simMonthly"))}</span></div>
          <div class="ad-text-xs ad-fw-600">${escapeHtml(fmtUsd(recommended?.annualUsd, 0))}${escapeHtml(t("simAnnual"))}</div>
        </div>
      </section>

      <section class="ad-card">
        <div class="ad-card-header">
          <div>
            <h3 class="ad-card-title">${escapeHtml(t("simChartTitle"))}</h3>
            <p class="ad-card-sub ad-num">${escapeHtml(t("simChartSubtitle", { baseline: fmtUsd(baseline) }))}</p>
          </div>
        </div>
        ${renderSimulatorBarChartSvg(baseline, options)}
      </section>

      <section class="ad-sim-cards">
        ${options
          .map((opt, idx) => {
            const isRec = Boolean(opt.recommended) || opt === recommended;
            const isBase = idx === 0 || opt.id === "github_current" || opt.id === "github_hosted" || opt.id === "baseline";
            const saveAnn = num(opt.savingsAnnualUsd, 0);
            const savePct = num(opt.savingsPct, 0);
            const savingsLine = isBase
              ? `<span class="ad-badge ad-badge-neutral">${escapeHtml(t("simBaselineBadge"))}</span>`
              : saveAnn >= 0
                ? `<span class="ad-text-xs ad-fw-700 ad-text-success ad-num">${escapeHtml(t("simSavePerYr", { annual: fmtUsd(saveAnn, 0), pct: fmtPct(savePct) }))}</span>`
                : `<span class="ad-text-xs ad-fw-700 ad-text-danger ad-num">${escapeHtml(t("simMorePerYr", { annual: fmtUsd(Math.abs(saveAnn), 0) }))}</span>`;
            return `
              <article class="ad-sim-card ${isRec ? "recommended" : ""}">
                <div class="ad-row-between" style="gap:6px;">
                  <span class="ad-badge ${isRec ? "ad-badge-success" : "ad-badge-neutral"}">${escapeHtml(isRec ? t("simRecommendedBadge") : opt.billingModel || "Model")}</span>
                </div>
                <div class="ad-fw-700 ad-text-sm" style="min-height:36px;">${escapeHtml(localizedField(opt, "name") || opt.name)}</div>
                <div>
                  <div class="ad-sim-card-price">${escapeHtml(fmtUsd(opt.monthlyUsd))}<span class="ad-text-xs ad-muted">${escapeHtml(t("simMonthly"))}</span></div>
                  <div class="ad-text-xs ad-muted ad-num">${escapeHtml(fmtUsd(opt.annualUsd, 0))}${escapeHtml(t("simAnnual"))}</div>
                </div>
                <div>${savingsLine}</div>
                <div class="ad-text-xs ad-muted" style="line-height:1.45;margin-top:auto;">${escapeHtml(localizedField(opt, "notes") || opt.notes || "")}</div>
              </article>
            `;
          })
          .join("")}
      </section>
    </div>
  `;
}

function renderSimulatorResultsRegion() {
  const host = $("sim-results-region");
  if (!host) return;
  host.innerHTML = buildSimulatorResultsHtml();
}

function renderSimulatorView() {
  const p = state.simParams;
  const stressOn = Boolean(p.includeSelfHostedPlatformFee);

  return `
    <div class="ad-stack">
      <section class="ad-card">
        <div class="ad-card-header">
          <div>
            <h3 class="ad-card-title">${escapeHtml(t("simControlsTitle"))}</h3>
            <p class="ad-card-sub">${escapeHtml(t("simControlsSubtitle"))}</p>
          </div>
          <button type="button" class="ad-btn ad-btn-sm" data-action="reset-sim-params">${escapeHtml(t("simResetParams"))}</button>
        </div>

        <div class="ad-stress-box ${stressOn ? "active" : ""}" id="sim-stress-box">
          <div style="flex:1;min-width:260px;">
            <div class="ad-fw-700 ad-text-sm" style="color:${stressOn ? "#991B1B" : "#92400E"};">${escapeHtml(t("simStressTitle"))}</div>
            <div class="ad-text-xs" style="color:${stressOn ? "#7F1D1D" : "#78350F"};margin-top:3px;line-height:1.45;">${escapeHtml(t("simStressDesc"))}</div>
          </div>
          <label class="ad-switch">
            <input type="checkbox" id="sim-platform-fee-toggle" data-sim-key="includeSelfHostedPlatformFee" ${stressOn ? "checked" : ""} />
            <span class="ad-fw-700 ad-text-xs ad-num" id="sim-stress-label" style="color:${stressOn ? "#B91C1C" : "#475569"};">${escapeHtml(stressOn ? t("simStressOn") : t("simStressOff"))}</span>
          </label>
        </div>

        <div class="ad-sim-controls">
          <div class="ad-field">
            <label class="ad-label" for="sim-hw-num">${escapeHtml(t("simHardwareLabel"))}</label>
            <div class="ad-range-pair">
              <input type="range" min="25" max="500" step="5" value="${escapeHtml(String(p.selfHostedHardwareMonthly))}" data-sim-key="selfHostedHardwareMonthly" data-sim-peer="sim-hw-num" />
              <input type="number" id="sim-hw-num" class="ad-input" min="25" max="500" step="5" value="${escapeHtml(String(p.selfHostedHardwareMonthly))}" data-sim-key="selfHostedHardwareMonthly" />
            </div>
          </div>

          <div class="ad-field">
            <label class="ad-label" for="sim-persec-num">${escapeHtml(t("simPerSecLabel"))}</label>
            <div class="ad-range-pair">
              <input type="range" min="0.001" max="0.008" step="0.0005" value="${escapeHtml(String(p.perSecondRate))}" data-sim-key="perSecondRate" data-sim-peer="sim-persec-num" />
              <input type="number" id="sim-persec-num" class="ad-input" min="0.0005" max="0.02" step="0.0005" value="${escapeHtml(String(p.perSecondRate))}" data-sim-key="perSecondRate" />
            </div>
          </div>

          <div class="ad-field">
            <label class="ad-label" for="sim-bm-speed-num">${escapeHtml(t("simBareMetalSpeedupLabel"))}</label>
            <div class="ad-range-pair">
              <input type="range" min="1.0" max="3.0" step="0.1" value="${escapeHtml(String(p.bareMetalSpeedup))}" data-sim-key="bareMetalSpeedup" data-sim-peer="sim-bm-speed-num" />
              <input type="number" id="sim-bm-speed-num" class="ad-input" min="1.0" max="4.0" step="0.1" value="${escapeHtml(String(p.bareMetalSpeedup))}" data-sim-key="bareMetalSpeedup" />
            </div>
          </div>

          <div class="ad-field">
            <label class="ad-label" for="sim-bm-rate-num">${escapeHtml(t("simBareMetalRateLabel"))}</label>
            <div class="ad-range-pair">
              <input type="range" min="0.0015" max="0.012" step="0.0005" value="${escapeHtml(String(p.bareMetalRate))}" data-sim-key="bareMetalRate" data-sim-peer="sim-bm-rate-num" />
              <input type="number" id="sim-bm-rate-num" class="ad-input" min="0.001" max="0.05" step="0.0005" value="${escapeHtml(String(p.bareMetalRate))}" data-sim-key="bareMetalRate" />
            </div>
          </div>

          <div class="ad-field">
            <label class="ad-label" for="sim-yaml-num">${escapeHtml(t("simYamlSavingsLabel"))}</label>
            <div class="ad-range-pair">
              <input type="range" min="0" max="85" step="1" value="${escapeHtml(String(p.yamlSavingsPct))}" data-sim-key="yamlSavingsPct" data-sim-peer="sim-yaml-num" />
              <input type="number" id="sim-yaml-num" class="ad-input" min="0" max="85" step="1" value="${escapeHtml(String(p.yamlSavingsPct))}" data-sim-key="yamlSavingsPct" />
            </div>
          </div>

          <div class="ad-field">
            <label class="ad-label" for="sim-pf-rate-num">${escapeHtml(t("simPlatformFeeLabel"))}</label>
            <div class="ad-range-pair">
              <input type="range" min="0.001" max="0.006" step="0.0005" value="${escapeHtml(String(p.selfHostedPlatformFeePerMin))}" data-sim-key="selfHostedPlatformFeePerMin" data-sim-peer="sim-pf-rate-num" />
              <input type="number" id="sim-pf-rate-num" class="ad-input" min="0" max="0.02" step="0.0005" value="${escapeHtml(String(p.selfHostedPlatformFeePerMin))}" data-sim-key="selfHostedPlatformFeePerMin" />
            </div>
          </div>
        </div>
      </section>

      <div id="sim-results-region">
        ${buildSimulatorResultsHtml()}
      </div>
    </div>
  `;
}

// ---------------- View 6: Exports, Backup Restore & CI Gate ----------------

function renderExportsView() {
  const staticMode = isStaticBrowserMode();
  const exportDefs = [
    { key: "report", endpoint: "/api/export/report.md", filename: "actionsdiet-audit-report.md", title: t("expReportTitle"), desc: t("expReportDesc") },
    { key: "csv", endpoint: "/api/export/jobs.csv", filename: "actionsdiet-jobs.csv", title: t("expCsvTitle"), desc: t("expCsvDesc") },
    { key: "patch", endpoint: "/api/export/patches.patch", filename: "actionsdiet-patches.patch", title: t("expPatchTitle"), desc: t("expPatchDesc") },
    { key: "sarif", endpoint: "/api/export/results.sarif", filename: "actionsdiet-results.sarif", title: t("expSarifTitle"), desc: t("expSarifDesc") },
    { key: "backup", endpoint: "/api/export/backup.json", filename: "actionsdiet-backup.json", title: t("expBackupTitle"), desc: t("expBackupDesc") },
  ];

  const gateYaml = state.ciGateYaml || DEFAULT_CI_GATE_YAML;

  return `
    <div class="ad-stack">
      <section class="ad-export-grid">
        ${exportDefs
          .map(
            (e) => `
              <article class="ad-export-card">
                <div>
                  <h3 class="ad-card-title">${escapeHtml(e.title)}</h3>
                  <p class="ad-card-sub" style="margin-top:5px;">${escapeHtml(e.desc)}</p>
                  ${
                    state.savedPaths[e.key]
                      ? `<div class="ad-callout-sec ad-mono" style="margin-top:10px;padding:7px 10px;">${escapeHtml(t("expSavedAt", { path: state.savedPaths[e.key] }))}</div>`
                      : ""
                  }
                </div>
                <div class="ad-row">
                  <button type="button" class="ad-btn ad-btn-sm ad-btn-primary" data-action="export-download" data-endpoint="${escapeHtml(e.endpoint)}" data-filename="${escapeHtml(e.filename)}">${escapeHtml(t("expBtnDownload"))}</button>
                  ${
                    staticMode
                      ? ""
                      : `<button type="button" class="ad-btn ad-btn-sm" data-action="export-save" data-key="${escapeHtml(e.key)}" data-endpoint="${escapeHtml(e.endpoint)}">${escapeHtml(t("expBtnSaveDisk"))}</button>`
                  }
                </div>
              </article>
            `
          )
          .join("")}
      </section>

      <section class="ad-card">
        <div class="ad-card-header">
          <div>
            <h3 class="ad-card-title">${escapeHtml(t("restoreTitle"))}</h3>
            <p class="ad-card-sub">${escapeHtml(t("restoreDesc"))}</p>
          </div>
        </div>
        <div class="ad-dropzone" id="restore-dropzone" data-dropzone="restore">
          <input type="file" id="restore-file-input" accept=".json,application/json" hidden />
          <div class="ad-text-sm ad-muted" style="margin-bottom:10px;">${escapeHtml(t("restoreDropHint"))}</div>
          <button type="button" class="ad-btn ad-btn-sm ad-btn-primary" data-action="trigger-file" data-target="restore-file-input">${escapeHtml(t("restoreChooseBtn"))}</button>
        </div>
      </section>

      <section class="ad-card">
        <div class="ad-card-header">
          <div>
            <h3 class="ad-card-title">${escapeHtml(t("gateTitle"))}</h3>
            <p class="ad-card-sub">${escapeHtml(t("gateDesc"))}</p>
          </div>
          <div class="ad-row">
            <button type="button" class="ad-btn ad-btn-sm ad-btn-primary" data-action="copy-ci-gate">${escapeHtml(t("gateCopyBtn"))}</button>
            <button type="button" class="ad-btn ad-btn-sm" data-action="export-download" data-endpoint="/api/export/ci-gate.yml" data-filename="actionsdiet-gate.yml">${escapeHtml(t("gateDownloadBtn"))}</button>
            ${
              staticMode
                ? ""
                : `<button type="button" class="ad-btn ad-btn-sm" data-action="export-save" data-key="cigate" data-endpoint="/api/export/ci-gate.yml">${escapeHtml(t("gateSaveBtn"))}</button>`
            }
          </div>
        </div>
        ${
          state.savedPaths.cigate
            ? `<div class="ad-callout-sec ad-mono" style="margin-bottom:10px;padding:7px 10px;">${escapeHtml(t("expSavedAt", { path: state.savedPaths.cigate }))}</div>`
            : ""
        }
        <pre class="ad-code-pre"><code>${escapeHtml(gateYaml)}</code></pre>
      </section>
    </div>
  `;
}

// ---------------- Main Render Dispatcher ----------------

function renderCurrentView() {
  syncShellUI();
  const container = $("view-container");
  if (!container) return;

  const staticBannerHtml = isStaticBrowserMode()
    ? `<div class="ad-static-banner" role="note"><span class="ad-static-dot" aria-hidden="true"></span><span>${escapeHtml(t("staticModeBanner"))}</span></div>`
    : "";

  let viewHtml = "";
  switch (state.view) {
    case "overview":
      viewHtml = renderOverviewView();
      break;
    case "workflows":
      viewHtml = renderWorkflowsView();
      break;
    case "radar":
      viewHtml = renderRadarView();
      break;
    case "imports":
      viewHtml = renderImportsView();
      break;
    case "simulator":
      viewHtml = renderSimulatorView();
      break;
    case "exports":
      viewHtml = renderExportsView();
      break;
    default:
      state.view = "overview";
      viewHtml = renderOverviewView();
  }
  container.innerHTML = `${staticBannerHtml}${viewHtml}`;
}

async function switchView(nextView) {
  const allowed = new Set(["overview", "workflows", "radar", "imports", "simulator", "exports"]);
  if (!allowed.has(nextView)) return;
  state.view = nextView;
  renderCurrentView();
  const container = $("view-container");
  if (container && typeof container.scrollTo === "function") container.scrollTo(0, 0);

  if (nextView === "imports") {
    await refreshJobs(true);
  } else if (nextView === "simulator") {
    await refreshSimulator(state.simSyncedOnce, true);
  } else if (nextView === "exports") {
    await ensureCiGateYaml();
  }
}

// ---------------- Drawer Builders ----------------

function openJobTelemetryDrawer(job) {
  if (!job) return;
  const wastePct = job.billedMinutes > 0 ? (job.roundingWasteSeconds / (job.billedMinutes * 60)) * 100 : 0;
  const rows = [
    [t("drawerFieldRepo"), job.repoName],
    [t("drawerFieldWorkflow"), job.workflowName],
    [t("drawerFieldJob"), job.jobName],
    [t("drawerFieldRunner"), `${job.runnerTier} (${job.runnerOs})`],
    [t("drawerFieldStatus"), `${job.status} / ${job.conclusion}${job.isFlakyRetry ? " · FLAKY" : ""}`],
    [t("drawerFieldAttempt"), `#${job.runAttempt}`],
    [t("drawerFieldCommit"), job.commitSha || "—"],
    [t("drawerFieldStarted"), fmtDateShort(job.startedAt)],
    [t("drawerFieldDuration"), `${fmtSec(job.durationSeconds)} (${Math.round(job.durationSeconds)}s)`],
    [t("drawerFieldBilled"), `${job.billedMinutes}m (${job.billedMinutes * 60}s)`],
    [t("drawerFieldWaste"), `${fmtSec(job.roundingWasteSeconds)} (${fmtPct(wastePct)})`],
    [t("drawerFieldCost"), fmtUsd(job.estimatedCostUsd, 4)],
  ];
  const body = `
    <div class="ad-stack">
      <div class="ad-callout-info">
        <div class="ad-fw-700 ad-text-xs" style="margin-bottom:4px;">${escapeHtml(t("drawerMathFormula"))}</div>
        <div class="ad-mono ad-text-xs">${escapeHtml(t("drawerMathDesc", { sec: Math.round(job.durationSeconds), min: job.billedMinutes, waste: Math.round(job.roundingWasteSeconds), pct: fmtPct(wastePct) }))}</div>
      </div>
      <div class="ad-kv-list">
        ${rows
          .map(
            ([k, v]) =>
              `<div class="ad-kv-row"><span class="ad-kv-label">${escapeHtml(k)}</span><span class="ad-kv-val ad-num">${escapeHtml(v)}</span></div>`
          )
          .join("")}
      </div>
    </div>
  `;
  state.drawerState = { type: "job", data: job };
  openDrawer(t("drawerJobTitle"), body);
}

function openFindingDetailDrawer(finding, workflowId) {
  if (!finding) return;
  const titleText = localizedField(finding, "title") || finding.title;
  const msgText = localizedField(finding, "message") || finding.message;
  const sugText = localizedField(finding, "suggestion") || finding.suggestion;
  const body = `
    <div class="ad-stack">
      <div class="ad-row">
        <span class="ad-badge ${sevBadgeClass(finding.severity)}">${escapeHtml(sevLabel(finding.severity))}</span>
        <span class="ad-rule-chip">${escapeHtml(finding.ruleId || "AD000")}</span>
        ${finding.line ? `<span class="ad-badge ad-badge-neutral ad-mono">${escapeHtml(t("wfLinePrefix", { line: finding.line }))}</span>` : ""}
      </div>
      <h4 style="margin:0;font-size:16px;">${escapeHtml(titleText)}</h4>
      <p class="ad-text-sm ad-muted" style="margin:0;line-height:1.6;">${escapeHtml(msgText)}</p>
      ${
        sugText
          ? `<div class="ad-callout-sec"><div><strong>${escapeHtml(t("wfSuggestionLabel"))}</strong> ${escapeHtml(sugText)}</div></div>`
          : ""
      }
      <div class="ad-kv-list">
        ${finding.repoName ? `<div class="ad-kv-row"><span class="ad-kv-label">${escapeHtml(t("drawerFieldRepo"))}</span><span class="ad-kv-val">${escapeHtml(finding.repoName)}</span></div>` : ""}
        ${finding.path ? `<div class="ad-kv-row"><span class="ad-kv-label">${escapeHtml(t("drawerFieldWorkflow"))}</span><span class="ad-kv-val ad-mono">${escapeHtml(finding.path)}</span></div>` : ""}
        <div class="ad-kv-row"><span class="ad-kv-label">${escapeHtml(t("colSavings"))}</span><span class="ad-kv-val ad-text-success ad-num">+${escapeHtml(fmtUsd(finding.estMonthlySavingsUsd))}/mo (${escapeHtml(fmtUsd(num(finding.estMonthlySavingsUsd) * 12, 0))}/yr)</span></div>
      </div>
      ${
        workflowId
          ? `<button type="button" class="ad-btn ad-btn-primary" data-action="inspect-finding" data-workflow-id="${escapeHtml(String(workflowId))}">${escapeHtml(t("drawerOpenWorkflowBtn"))}</button>`
          : ""
      }
    </div>
  `;
  state.drawerState = { type: "finding", data: { finding, workflowId } };
  openDrawer(t("drawerFindingTitle"), body);
}

function openOffenderDetailDrawer(offender) {
  if (!offender) return;
  const avgWasteSec = Math.max(0, num(offender.avgBilledMinutes, 0) * 60 - num(offender.avgSeconds, 0));
  const rows = [
    [t("drawerFieldRepo"), offender.repoName],
    [t("drawerFieldWorkflow"), offender.workflowName],
    [t("drawerFieldJob"), offender.jobName],
    [t("drawerFieldRunner"), offender.runnerTier],
    [t("colRuns"), fmtInt(offender.runs)],
    [t("drawerFieldDuration"), fmtSec(offender.avgSeconds)],
    [t("drawerFieldBilled"), `${fmtNum(offender.avgBilledMinutes, 1)}m`],
    [t("colWasteRate"), fmtPct(offender.roundingWastePct)],
    [t("colMonthlyTax"), `${fmtUsd(offender.monthlyRoundingTaxUsd)}/mo (${fmtUsd(num(offender.monthlyRoundingTaxUsd) * 12, 0)}/yr)`],
  ];
  const body = `
    <div class="ad-stack">
      <div class="ad-callout-warn">
        <div class="ad-mono ad-text-xs">${escapeHtml(t("drawerMathDesc", { sec: Math.round(offender.avgSeconds), min: fmtNum(offender.avgBilledMinutes, 1), waste: Math.round(avgWasteSec), pct: fmtPct(offender.roundingWastePct) }))}</div>
      </div>
      <div class="ad-kv-list">
        ${rows
          .map(
            ([k, v]) =>
              `<div class="ad-kv-row"><span class="ad-kv-label">${escapeHtml(k)}</span><span class="ad-kv-val ad-num">${escapeHtml(v)}</span></div>`
          )
          .join("")}
      </div>
    </div>
  `;
  state.drawerState = { type: "offender", data: offender };
  openDrawer(t("drawerOffenderTitle"), body);
}

// ---------------- Modals (Settings, Confirmations) ----------------

function friendlyRateLabel(key) {
  const entry = RATE_LABELS[key];
  if (entry) return entry[state.lang] || entry.en;
  return key.replace(/[_-]+/g, " ");
}

async function openSettingsModal() {
  let raw = {};
  try {
    raw = (await apiJson("/api/settings")) || {};
  } catch (err) {
    showToast(t("toastErrorPrefix", { err: err.message }), "error");
    return;
  }
  state.settingsRaw = raw;
  const root = raw.settings && typeof raw.settings === "object" ? raw.settings : raw;

  // Detect rate container shape (nested rates / runnerRates vs flat)
  let rateContainerKey = null;
  let ratesObj = null;
  if (root.rates && typeof root.rates === "object") {
    rateContainerKey = "rates";
    ratesObj = root.rates;
  } else if (root.runnerRates && typeof root.runnerRates === "object") {
    rateContainerKey = "runnerRates";
    ratesObj = root.runnerRates;
  } else {
    ratesObj = {};
    for (const [k, v] of Object.entries(root)) {
      if (typeof v === "number" && (k.includes("linux") || k.includes("win") || k.includes("mac") || k.startsWith("rate_"))) {
        ratesObj[k] = v;
      }
    }
    if (Object.keys(ratesObj).length === 0) {
      rateContainerKey = "rates";
      ratesObj = { ...DEFAULT_RATES_2026 };
    }
  }

  const simKeys = [
    { key: "selfHostedHardwareMonthly", label: t("simHardwareLabel"), step: "5" },
    { key: "selfHostedPlatformFeePerMin", altKey: "selfHostedPlatformFeeRate", label: t("simPlatformFeeLabel"), step: "0.0005" },
    { key: "perSecondRate", label: t("simPerSecLabel"), step: "0.0005" },
    { key: "bareMetalRate", label: t("simBareMetalRateLabel"), step: "0.0005" },
    { key: "bareMetalSpeedup", label: t("simBareMetalSpeedupLabel"), step: "0.1" },
    { key: "yamlSavingsPct", label: t("simYamlSavingsLabel"), step: "1" },
  ];

  const simRoot = root.simulator && typeof root.simulator === "object" ? root.simulator : root;
  const simNestedKey = root.simulator && typeof root.simulator === "object" ? "simulator" : null;

  const bodyHtml = `
    <form id="settings-modal-form" class="ad-stack" style="gap:16px;" data-rate-container="${escapeHtml(rateContainerKey || "")}" data-sim-container="${escapeHtml(simNestedKey || "")}">
      <p class="ad-text-sm ad-muted" style="margin:0;">${escapeHtml(t("modalSettingsIntro"))}</p>

      <div>
        <div class="ad-fw-700 ad-text-sm" style="margin-bottom:10px;">${escapeHtml(t("modalSettingsRatesSection"))}</div>
        <div class="ad-settings-grid">
          ${Object.entries(ratesObj)
            .map(
              ([k, val]) => `
                <label class="ad-field">
                  <span class="ad-label">${escapeHtml(friendlyRateLabel(k))}</span>
                  <input type="number" class="ad-input ad-num" step="0.001" min="0" data-rate-key="${escapeHtml(k)}" value="${escapeHtml(String(val))}" />
                </label>
              `
            )
            .join("")}
        </div>
      </div>

      <div>
        <div class="ad-fw-700 ad-text-sm" style="margin-bottom:10px;">${escapeHtml(t("modalSettingsSimSection"))}</div>
        <div class="ad-settings-grid">
          ${simKeys
            .map((sk) => {
              const cur =
                simRoot[sk.key] ??
                (sk.altKey ? simRoot[sk.altKey] : undefined) ??
                state.simParams[sk.key] ??
                DEFAULT_SIM_PARAMS[sk.key];
              return `
                <label class="ad-field">
                  <span class="ad-label">${escapeHtml(sk.label)}</span>
                  <input type="number" class="ad-input ad-num" step="${escapeHtml(sk.step)}" min="0" data-sim-setting="${escapeHtml(sk.key)}" value="${escapeHtml(String(cur))}" />
                </label>
              `;
            })
            .join("")}
        </div>
      </div>
    </form>
  `;

  const footerHtml = `
    <button type="button" class="ad-btn" data-action="close-modal">${escapeHtml(t("modalBtnCancel"))}</button>
    <button type="button" class="ad-btn ad-btn-primary" data-action="save-settings">${escapeHtml(t("modalBtnSave"))}</button>
  `;

  openModal(t("modalSettingsTitle"), bodyHtml, footerHtml, "settings", { rateContainerKey, simNestedKey });
}

function openResetConfirmModal() {
  const body = `<p class="ad-text-sm" style="margin:0;line-height:1.6;">${escapeHtml(t("modalResetBody"))}</p>`;
  const footer = `
    <button type="button" class="ad-btn" data-action="close-modal">${escapeHtml(t("modalBtnCancel"))}</button>
    <button type="button" class="ad-btn ad-btn-danger-solid" data-action="confirm-reset-db">${escapeHtml(t("modalResetConfirm"))}</button>
  `;
  openModal(t("modalResetTitle"), body, footer, "reset");
}

function openDeleteWorkflowModal(wf) {
  const body = `<p class="ad-text-sm" style="margin:0;line-height:1.6;">${escapeHtml(t("modalDeleteWfBody", { path: wf.path, repo: wf.repoName }))}</p>`;
  const footer = `
    <button type="button" class="ad-btn" data-action="close-modal">${escapeHtml(t("modalBtnCancel"))}</button>
    <button type="button" class="ad-btn ad-btn-danger-solid" data-action="confirm-delete-workflow" data-id="${escapeHtml(String(wf.id))}">${escapeHtml(t("modalDeleteWfConfirm"))}</button>
  `;
  openModal(t("modalDeleteWfTitle"), body, footer, "deleteWorkflow", { id: wf.id });
}

function openRestoreConfirmModal(backupObj, filename) {
  const wfCount = (backupObj.workflow_files || backupObj.workflows || []).length;
  const jobsCount = (backupObj.job_runs || backupObj.jobRuns || []).length;
  const batchCount = (backupObj.import_batches || backupObj.batches || []).length;
  const body = `
    <div class="ad-stack" style="gap:10px;">
      <p class="ad-text-sm" style="margin:0;line-height:1.6;">${escapeHtml(t("modalRestoreBody", { filename }))}</p>
      <div class="ad-callout-warn ad-num">${escapeHtml(t("modalRestoreStats", { workflows: fmtInt(wfCount), jobs: fmtInt(jobsCount), batches: fmtInt(batchCount) }))}</div>
    </div>
  `;
  const footer = `
    <button type="button" class="ad-btn" data-action="close-modal">${escapeHtml(t("modalBtnCancel"))}</button>
    <button type="button" class="ad-btn ad-btn-primary" data-action="confirm-restore-backup">${escapeHtml(t("modalRestoreConfirm"))}</button>
  `;
  openModal(t("modalRestoreTitle"), body, footer, "restore", { backup: backupObj, filename });
}

// ---------------- Action Handlers ----------------

async function handleLoadDemo(preset) {
  try {
    const res = await apiJson("/api/demo/load", {
      method: "POST",
      body: { preset },
    });
    showToast(
      t("toastDemoLoaded", {
        preset: res.preset || preset,
        wf: fmtInt(res.workflowsLoaded),
        jobs: fmtInt(res.jobsInserted),
      }),
      "success"
    );
    state.simSyncedOnce = false;
    await refreshAllAfterMutation();
  } catch (err) {
    showToast(t("toastErrorPrefix", { err: err.message }), "error");
  }
}

async function handleResetDb() {
  try {
    await apiJson("/api/demo/reset", { method: "POST", body: {} });
    closeModal();
    closeDrawer();
    state.lastImportReport = null;
    state.savedPaths = {};
    state.jobs = [];
    state.jobsTotal = 0;
    state.simData = null;
    state.simSyncedOnce = false;
    state.simParams = { ...DEFAULT_SIM_PARAMS };
    showToast(t("toastDbReset"), "success");
    await refreshCoreData();
    renderCurrentView();
  } catch (err) {
    showToast(t("toastErrorPrefix", { err: err.message }), "error");
  }
}

async function handleWorkflowAuditSubmit() {
  const repoInput = $("wf-repo-input");
  const pathInput = $("wf-path-input");
  const yamlInput = $("wf-yaml-input");
  if (repoInput) state.workflowFormRepo = repoInput.value.trim() || "local/repo";
  if (pathInput) state.workflowFormPath = pathInput.value.trim() || ".github/workflows/ci.yml";
  if (yamlInput) state.workflowFormYaml = yamlInput.value;

  const files = [...state.workflowStagedFiles];
  if (state.workflowFormYaml.trim()) {
    files.push({
      path: state.workflowFormPath || ".github/workflows/ci.yml",
      content: state.workflowFormYaml,
    });
  }
  if (files.length === 0) {
    showToast(t("toastNeedYaml"), "warn");
    return;
  }

  state.workflowAuditing = true;
  renderCurrentView();
  try {
    const res = await apiJson("/api/workflows/audit", {
      method: "POST",
      body: { repoName: state.workflowFormRepo || "local/repo", files },
    });
    state.workflowStagedFiles = [];
    state.workflowFormYaml = "";
    const firstNew = Array.isArray(res.items) && res.items[0];
    if (firstNew && firstNew.id !== undefined) {
      state.selectedWorkflowId = firstNew.id;
      state.workflowDetailTab = "diff";
    }
    showToast(
      t("toastWorkflowAudited", {
        count: fmtInt((res.items || files).length),
        findings: fmtInt(res.totalFindings),
        usd: fmtUsd(res.estimatedMonthlySavingsUsd),
      }),
      "success"
    );
    await refreshCoreData();
    if (firstNew && firstNew.id !== undefined) {
      state.selectedWorkflowId = firstNew.id;
    }
    renderCurrentView();
  } catch (err) {
    showToast(t("toastErrorPrefix", { err: err.message }), "error");
  } finally {
    state.workflowAuditing = false;
    if (state.view === "workflows") renderCurrentView();
  }
}

async function handleDeleteWorkflow(id) {
  try {
    await apiJson(`/api/workflows/${encodeURIComponent(id)}`, { method: "DELETE" });
    closeModal();
    showToast(t("toastWorkflowDeleted"), "success");
    await refreshCoreData();
    renderCurrentView();
  } catch (err) {
    showToast(t("toastErrorPrefix", { err: err.message }), "error");
  }
}

async function handleGithubFetchSubmit() {
  const repoEl = $("gh-repo-input");
  const tokenEl = $("gh-token-input");
  const maxEl = $("gh-maxruns-input");
  const repo = (repoEl ? repoEl.value : state.ghRepo).trim();
  const token = (tokenEl ? tokenEl.value : state.ghToken).trim();
  const maxRuns = Math.max(5, Math.min(100, num(maxEl ? maxEl.value : state.ghMaxRuns, 40)));
  state.ghRepo = repo;
  state.ghToken = token;
  state.ghMaxRuns = maxRuns;

  if (!repo || !/^[^/\s]+\/[^/\s]+$/.test(repo)) {
    showToast(t("toastNeedRepo"), "warn");
    return;
  }

  state.ghFetching = true;
  renderCurrentView();
  try {
    const res = await apiJson("/api/github/fetch", {
      method: "POST",
      body: { repo, token: token || undefined, maxRuns },
    });
    state.lastImportReport = {
      label: res.repo || repo,
      workflowsImported: num(res.workflowsImported, 0),
      insertedCount: num(res.jobsInserted, 0),
      skippedDuplicates: num(res.skippedDuplicates, 0),
      rateLimited: Boolean(res.rateLimited),
      warnings: Array.isArray(res.warnings) ? res.warnings : [],
    };
    showToast(
      t("toastGhFetched", {
        repo: res.repo || repo,
        wf: fmtInt(res.workflowsImported),
        jobs: fmtInt(res.jobsInserted),
      }),
      "success"
    );
    await refreshCoreData();
    await refreshJobs(false);
  } catch (err) {
    showToast(t("toastErrorPrefix", { err: err.message }), "error");
  } finally {
    state.ghFetching = false;
    if (state.view === "imports") renderCurrentView();
  }
}

async function handleLocalImportSubmit() {
  const repoEl = $("import-repo-input");
  const pasteEl = $("import-paste-input");
  if (repoEl) state.importRepoOverride = repoEl.value.trim();
  if (pasteEl) state.importPasteText = pasteEl.value;

  const rawText = state.importPasteText.trim();
  if (!rawText) {
    showToast(t("toastNeedImportData"), "warn");
    return;
  }

  const looksLikeJson =
    rawText.startsWith("{") ||
    rawText.startsWith("[") ||
    state.importFilename.toLowerCase().endsWith(".json");

  state.importing = true;
  renderCurrentView();
  try {
    let res;
    if (looksLikeJson) {
      try {
        JSON.parse(rawText);
      } catch (parseErr) {
        showToast(t("toastInvalidJson", { err: parseErr.message }), "error");
        return;
      }
      res = await apiJson("/api/import/runs-json", {
        method: "POST",
        body: {
          runsJson: rawText,
          filename: state.importFilename || "pasted-runs.json",
          repoName: state.importRepoOverride || undefined,
        },
      });
    } else {
      res = await apiJson("/api/import/billing-csv", {
        method: "POST",
        body: {
          csvText: rawText,
          filename: state.importFilename || "pasted-billing.csv",
          repoName: state.importRepoOverride || undefined,
        },
      });
    }

    state.lastImportReport = {
      label: state.importFilename || (looksLikeJson ? "runs.json" : "billing.csv"),
      rowCount: num(res.rowCount, 0),
      insertedCount: num(res.insertedCount, 0),
      skippedDuplicates: num(res.skippedDuplicates, 0),
      rateLimited: false,
    };
    state.importPasteText = "";
    state.importFilename = "";
    showToast(
      t("toastImportDone", {
        inserted: fmtInt(res.insertedCount),
        skipped: fmtInt(res.skippedDuplicates),
      }),
      "success"
    );
    await refreshCoreData();
    await refreshJobs(false);
  } catch (err) {
    showToast(t("toastErrorPrefix", { err: err.message }), "error");
  } finally {
    state.importing = false;
    if (state.view === "imports") renderCurrentView();
  }
}

async function handleExportDownload(endpoint, filename) {
  try {
    const safeEp = safeUrl(apiUrl(endpoint));
    if (safeEp === "#") return;
    const res = await fetch(safeEp);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(t("toastDownloadStarted", { filename }), "success");
  } catch (err) {
    showToast(t("toastErrorPrefix", { err: err.message }), "error");
  }
}

async function handleExportSaveDisk(key, endpoint) {
  try {
    const safeEp = safeUrl(apiUrl(endpoint));
    if (safeEp === "#") return;
    const sep = safeEp.includes("?") ? "&" : "?";
    const res = await fetch(`${safeEp}${sep}save=1`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rawSavedPath = res.headers.get("X-Saved-Path") || "exports/";
    let savedPath = rawSavedPath;
    try {
      savedPath = decodeURIComponent(rawSavedPath);
    } catch {
      savedPath = rawSavedPath;
    }
    state.savedPaths[key] = savedPath;
    showToast(t("toastSavedDisk", { path: savedPath }), "success");
    if (state.view === "exports") renderCurrentView();
  } catch (err) {
    showToast(t("toastErrorPrefix", { err: err.message }), "error");
  }
}

async function handleSaveSettings() {
  const form = $("settings-modal-form");
  if (!form) return;
  const rateContainerKey = form.getAttribute("data-rate-container") || "";
  const simContainerKey = form.getAttribute("data-sim-container") || "";

  const rates = {};
  form.querySelectorAll("[data-rate-key]").forEach((input) => {
    const k = input.getAttribute("data-rate-key");
    if (k) rates[k] = num(input.value, 0);
  });

  const simUpdates = {};
  form.querySelectorAll("[data-sim-setting]").forEach((input) => {
    const k = input.getAttribute("data-sim-setting");
    if (k) simUpdates[k] = num(input.value, 0);
  });
  if (simUpdates.selfHostedPlatformFeePerMin !== undefined) {
    simUpdates.selfHostedPlatformFeeRate = simUpdates.selfHostedPlatformFeePerMin;
  }

  const payload = {};
  if (rateContainerKey) {
    payload[rateContainerKey] = rates;
  } else {
    Object.assign(payload, rates);
  }
  if (simContainerKey) {
    payload[simContainerKey] = simUpdates;
  } else {
    Object.assign(payload, simUpdates);
  }

  try {
    await apiJson("/api/settings", { method: "PATCH", body: payload });
    Object.assign(state.simParams, simUpdates);
    closeModal();
    showToast(t("toastSettingsSaved"), "success");
    await refreshAllAfterMutation();
  } catch (err) {
    showToast(t("toastErrorPrefix", { err: err.message }), "error");
  }
}

async function handleRestoreBackupConfirmed() {
  if (!state.modalPayload || !state.modalPayload.backup) return;
  try {
    const res = await apiJson("/api/import/backup", {
      method: "POST",
      body: { backup: state.modalPayload.backup },
    });
    closeModal();
    const r = res.restored || {};
    showToast(
      t("toastRestoreDone", {
        wf: fmtInt(r.workflows),
        jobs: fmtInt(r.jobRuns),
        batches: fmtInt(r.batches),
      }),
      "success"
    );
    await refreshAllAfterMutation();
  } catch (err) {
    showToast(t("toastErrorPrefix", { err: err.message }), "error");
  }
}

async function stageWorkflowFiles(fileList) {
  const arr = Array.from(fileList || []);
  for (const file of arr) {
    if (!/\.(ya?ml)$/i.test(file.name)) continue;
    const text = await file.text();
    const normalizedPath = file.webkitRelativePath || `.github/workflows/${file.name}`;
    const existingIdx = state.workflowStagedFiles.findIndex((f) => f.path === normalizedPath);
    if (existingIdx >= 0) {
      state.workflowStagedFiles[existingIdx].content = text;
    } else {
      state.workflowStagedFiles.push({ path: normalizedPath, content: text });
    }
  }
  renderCurrentView();
}

async function loadImportFile(file) {
  if (!file) return;
  const text = await file.text();
  state.importFilename = file.name;
  state.importPasteText = text;
  renderCurrentView();
}

async function loadRestoreFile(file) {
  if (!file) return;
  const text = await file.text();
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object") {
      throw new Error("Root must be a JSON object");
    }
    openRestoreConfirmModal(parsed, file.name);
  } catch (err) {
    showToast(t("toastInvalidJson", { err: err.message }), "error");
  }
}

// ---------------- Chart Hover Tooltip Handler ----------------

function updateOverviewChartTooltip(idx, clientX) {
  const wrap = $("overview-trend-wrap");
  const tooltip = $("overview-trend-tooltip");
  const trend = state.dashboard?.dailyTrend || [];
  if (!wrap || !tooltip || idx < 0 || idx >= trend.length) return;
  const d = trend[idx];
  const billed = num(d.billedMinutes, num(d.actualMinutes) + num(d.roundingWasteMinutes));
  const wastePct = billed > 0 ? (num(d.roundingWasteMinutes, 0) / billed) * 100 : 0;

  tooltip.innerHTML = `
    <div class="ad-chart-tooltip-date">${escapeHtml(t("chartTipDate"))}: ${escapeHtml(d.date || "")}</div>
    <div class="ad-chart-tooltip-row"><span>${escapeHtml(t("chartTipActual"))}</span><strong>${escapeHtml(fmtMin(d.actualMinutes))}</strong></div>
    <div class="ad-chart-tooltip-row"><span>${escapeHtml(t("chartTipBilled"))}</span><strong>${escapeHtml(fmtMin(billed))}</strong></div>
    <div class="ad-chart-tooltip-row" style="color:#FCA5A5;"><span>${escapeHtml(t("chartTipWaste"))}</span><strong>${escapeHtml(fmtMin(d.roundingWasteMinutes))} (${escapeHtml(fmtPct(wastePct))})</strong></div>
    <div class="ad-chart-tooltip-row"><span>${escapeHtml(t("chartTipCost"))}</span><strong>${escapeHtml(fmtUsd(d.costUsd))}</strong></div>
    <div class="ad-chart-tooltip-row"><span>${escapeHtml(t("chartTipJobs"))}</span><strong>${escapeHtml(fmtInt(d.jobCount))}</strong></div>
  `;
  tooltip.hidden = false;

  const rect = wrap.getBoundingClientRect();
  const relX = clientX - rect.left;
  const tipW = tooltip.offsetWidth || 200;
  let left = relX + 14;
  if (left + tipW > rect.width - 6) {
    left = Math.max(6, relX - tipW - 14);
  }
  tooltip.style.left = `${Math.round(left)}px`;
}

function hideOverviewChartTooltip() {
  const tooltip = $("overview-trend-tooltip");
  if (tooltip) tooltip.hidden = true;
}

// ---------------- Delegated Event Wiring ----------------

const debouncedRefreshJobs = debounce(() => refreshJobs(true), 200);
const debouncedSimPost = debounce(() => refreshSimulator(true, true), 180);

function bindShellAndGlobalEvents() {
  // Static shell buttons
  const navList = $("nav-list");
  if (navList) {
    navList.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-view]");
      if (!btn) return;
      switchView(btn.getAttribute("data-view"));
    });
  }

  $("btn-demo-saas")?.addEventListener("click", () => handleLoadDemo("saas-team"));
  $("btn-demo-mono")?.addEventListener("click", () => handleLoadDemo("monorepo"));
  $("btn-export-patch")?.addEventListener("click", () => {
    if (state.workflows.length === 0) {
      showToast(t("toastNoWorkflowsPatch"), "warn");
      return;
    }
    handleExportDownload("/api/export/patches.patch", "actionsdiet-patches.patch");
  });

  $("btn-lang-en")?.addEventListener("click", () => setLanguage("en"));
  $("btn-lang-zh")?.addEventListener("click", () => setLanguage("zh"));
  $("btn-open-settings")?.addEventListener("click", () => openSettingsModal());
  $("btn-reset-db")?.addEventListener("click", () => openResetConfirmModal());

  $("btn-close-drawer")?.addEventListener("click", closeDrawer);
  $("drawer-backdrop")?.addEventListener("click", closeDrawer);
  $("btn-close-modal")?.addEventListener("click", closeModal);
  $("modal-backdrop")?.addEventListener("click", closeModal);

  // Delegated click handler across view-container, drawer, and modal
  document.addEventListener("click", async (e) => {
    const target = e.target.closest("[data-action]");
    if (!target) return;
    const action = target.getAttribute("data-action");

    switch (action) {
      case "load-demo":
        await handleLoadDemo(target.getAttribute("data-preset") || "saas-team");
        break;
      case "goto-view":
        await switchView(target.getAttribute("data-target") || "overview");
        break;
      case "inspect-finding": {
        const wfId = target.getAttribute("data-workflow-id");
        closeDrawer();
        if (wfId) {
          state.selectedWorkflowId = wfId;
          state.workflowDetailTab = "diff";
        }
        await switchView("workflows");
        break;
      }
      case "open-finding-drawer": {
        const idx = Number(target.getAttribute("data-finding-idx"));
        const f = state.dashboard?.topFindings?.[idx];
        if (f) openFindingDetailDrawer(f, f.workflowId);
        break;
      }
      case "open-wf-finding-drawer": {
        const wfId = target.getAttribute("data-wf-id");
        const fIdx = Number(target.getAttribute("data-f-idx"));
        const wf = state.workflows.find((w) => String(w.id) === String(wfId));
        if (wf && wf.findings[fIdx]) {
          openFindingDetailDrawer({ ...wf.findings[fIdx], repoName: wf.repoName, path: wf.path }, wf.id);
        }
        break;
      }
      case "open-offender-drawer": {
        const idx = Number(target.getAttribute("data-idx"));
        const q = state.radarFilter.trim().toLowerCase();
        const list = (state.dashboard?.topRoundingOffenders || []).filter((r) =>
          !q || `${r.repoName} ${r.workflowName} ${r.jobName} ${r.runnerTier}`.toLowerCase().includes(q)
        );
        if (list[idx]) openOffenderDetailDrawer(list[idx]);
        break;
      }
      case "open-job-drawer": {
        const idx = Number(target.getAttribute("data-job-idx"));
        if (state.jobs[idx]) openJobTelemetryDrawer(state.jobs[idx]);
        break;
      }
      case "select-workflow": {
        // Ignore if clicked delete button inside card
        if (e.target.closest("[data-action='prompt-delete-workflow']")) return;
        state.selectedWorkflowId = target.getAttribute("data-id");
        const listRegion = $("wf-list-region");
        const inspRegion = $("wf-inspector-region");
        if (listRegion) listRegion.innerHTML = renderWorkflowListHtml();
        if (inspRegion) inspRegion.innerHTML = renderWorkflowInspectorHtml();
        break;
      }
      case "prompt-delete-workflow": {
        e.stopPropagation();
        const wfId = target.getAttribute("data-id");
        const wf = state.workflows.find((w) => String(w.id) === String(wfId));
        if (wf) openDeleteWorkflowModal(wf);
        break;
      }
      case "confirm-delete-workflow":
        await handleDeleteWorkflow(target.getAttribute("data-id"));
        break;
      case "wf-code-tab": {
        state.workflowDetailTab = target.getAttribute("data-tab") || "diff";
        const inspRegion = $("wf-inspector-region");
        if (inspRegion) inspRegion.innerHTML = renderWorkflowInspectorHtml();
        break;
      }
      case "copy-wf-patch": {
        const wf = state.workflows.find((w) => String(w.id) === String(target.getAttribute("data-id")));
        if (wf) {
          const ok = await copyToClipboard(wf.unifiedDiff || wf.patchedYaml || "");
          showToast(ok ? t("toastCopied") : t("toastCopyFailed"), ok ? "success" : "warn");
        }
        break;
      }
      case "copy-wf-active-code": {
        const wf = state.workflows.find((w) => String(w.id) === String(target.getAttribute("data-id")));
        if (wf) {
          const code =
            state.workflowDetailTab === "diff"
              ? wf.unifiedDiff
              : state.workflowDetailTab === "patched"
                ? wf.patchedYaml || wf.rawYaml
                : wf.rawYaml;
          const ok = await copyToClipboard(code || "");
          showToast(ok ? t("toastCopied") : t("toastCopyFailed"), ok ? "success" : "warn");
        }
        break;
      }
      case "download-wf-patch": {
        const wf = state.workflows.find((w) => String(w.id) === String(target.getAttribute("data-id")));
        if (wf) {
          const name = `${wf.filename.replace(/\.(ya?ml)$/i, "")}.diet.patch`;
          downloadTextFile(name, wf.unifiedDiff || "", "text/x-diff;charset=utf-8");
          showToast(t("toastDownloadStarted", { filename: name }), "success");
        }
        break;
      }
      case "download-wf-yaml": {
        const wf = state.workflows.find((w) => String(w.id) === String(target.getAttribute("data-id")));
        if (wf) {
          const name = wf.filename.endsWith(".yml") || wf.filename.endsWith(".yaml") ? wf.filename : `${wf.filename}.yml`;
          downloadTextFile(name, wf.patchedYaml || wf.rawYaml || "", "text/yaml;charset=utf-8");
          showToast(t("toastDownloadStarted", { filename: name }), "success");
        }
        break;
      }
      case "insert-sample-yaml": {
        state.workflowFormYaml = SAMPLE_BLOATED_YAML;
        const ta = $("wf-yaml-input");
        if (ta) ta.value = SAMPLE_BLOATED_YAML;
        break;
      }
      case "trigger-file": {
        const inputId = target.getAttribute("data-target");
        $(inputId)?.click();
        break;
      }
      case "clear-staged-wf":
        state.workflowStagedFiles = [];
        renderCurrentView();
        break;
      case "remove-staged-wf": {
        const idx = Number(target.getAttribute("data-idx"));
        state.workflowStagedFiles.splice(idx, 1);
        renderCurrentView();
        break;
      }
      case "radar-tab":
        state.radarTab = target.getAttribute("data-tab") || "all";
        renderCurrentView();
        break;
      case "toggle-gh-token": {
        const tokenEl = $("gh-token-input");
        if (tokenEl) state.ghToken = tokenEl.value;
        state.ghTokenVisible = !state.ghTokenVisible;
        if (tokenEl) tokenEl.type = state.ghTokenVisible ? "text" : "password";
        target.textContent = state.ghTokenVisible ? t("importGhHideToken") : t("importGhShowToken");
        break;
      }
      case "dismiss-import-report":
        state.lastImportReport = null;
        renderCurrentView();
        break;
      case "reset-sim-params":
        state.simParams = { ...DEFAULT_SIM_PARAMS };
        renderCurrentView();
        await refreshSimulator(true, true);
        break;
      case "export-download":
        await handleExportDownload(
          target.getAttribute("data-endpoint") || "",
          target.getAttribute("data-filename") || "download.txt"
        );
        break;
      case "export-save":
        await handleExportSaveDisk(
          target.getAttribute("data-key") || "export",
          target.getAttribute("data-endpoint") || ""
        );
        break;
      case "copy-ci-gate": {
        const ok = await copyToClipboard(state.ciGateYaml || DEFAULT_CI_GATE_YAML);
        showToast(ok ? t("toastCopied") : t("toastCopyFailed"), ok ? "success" : "warn");
        break;
      }
      case "close-modal":
        closeModal();
        break;
      case "save-settings":
        await handleSaveSettings();
        break;
      case "confirm-reset-db":
        await handleResetDb();
        break;
      case "confirm-restore-backup":
        await handleRestoreBackupConfirmed();
        break;
      default:
        break;
    }
  });

  // Delegated form submissions
  document.addEventListener("submit", async (e) => {
    const form = e.target;
    if (!form || !form.id) return;
    if (form.id === "workflow-audit-form") {
      e.preventDefault();
      await handleWorkflowAuditSubmit();
    } else if (form.id === "github-fetch-form") {
      e.preventDefault();
      await handleGithubFetchSubmit();
    } else if (form.id === "local-import-form") {
      e.preventDefault();
      await handleLocalImportSubmit();
    } else if (form.id === "settings-modal-form") {
      e.preventDefault();
      await handleSaveSettings();
    }
  });

  // Delegated input / change events (search, filters, file inputs, simulator sliders)
  document.addEventListener("input", (e) => {
    const el = e.target;
    if (!el) return;

    if (el.id === "wf-filter-input") {
      state.workflowFilter = el.value;
      const listRegion = $("wf-list-region");
      if (listRegion) listRegion.innerHTML = renderWorkflowListHtml();
      return;
    }
    if (el.id === "wf-repo-input") {
      state.workflowFormRepo = el.value;
      return;
    }
    if (el.id === "wf-path-input") {
      state.workflowFormPath = el.value;
      return;
    }
    if (el.id === "wf-yaml-input") {
      state.workflowFormYaml = el.value;
      return;
    }
    if (el.id === "radar-filter-input") {
      state.radarFilter = el.value;
      const region = $("radar-tables-region");
      if (region) region.innerHTML = renderRadarTablesRegion();
      return;
    }
    if (el.id === "gh-repo-input") {
      state.ghRepo = el.value;
      return;
    }
    if (el.id === "gh-token-input") {
      state.ghToken = el.value;
      return;
    }
    if (el.id === "gh-maxruns-input") {
      state.ghMaxRuns = num(el.value, 40);
      return;
    }
    if (el.id === "import-repo-input") {
      state.importRepoOverride = el.value;
      return;
    }
    if (el.id === "import-paste-input") {
      state.importPasteText = el.value;
      return;
    }
    if (el.id === "jobs-search-input") {
      state.jobFilters.q = el.value;
      debouncedRefreshJobs();
      return;
    }

    // Simulator live numeric / range controls
    const simKey = el.getAttribute("data-sim-key");
    if (simKey && el.type !== "checkbox") {
      const val = num(el.value, DEFAULT_SIM_PARAMS[simKey]);
      state.simParams[simKey] = val;
      // Sync paired range <-> number input without re-rendering controls
      const peerId = el.getAttribute("data-sim-peer");
      if (peerId) {
        const peer = $(peerId);
        if (peer && peer !== el) peer.value = String(val);
      } else {
        const rangePeer = document.querySelector(`input[type="range"][data-sim-key="${simKey}"]`);
        if (rangePeer && rangePeer !== el) rangePeer.value = String(val);
      }
      debouncedSimPost();
    }
  });

  document.addEventListener("change", async (e) => {
    const el = e.target;
    if (!el) return;

    if (el.id === "wf-file-input" && el.files) {
      await stageWorkflowFiles(el.files);
      el.value = "";
      return;
    }
    if (el.id === "import-file-input" && el.files?.[0]) {
      await loadImportFile(el.files[0]);
      el.value = "";
      return;
    }
    if (el.id === "restore-file-input" && el.files?.[0]) {
      await loadRestoreFile(el.files[0]);
      el.value = "";
      return;
    }
    if (el.id === "jobs-repo-filter") {
      state.jobFilters.repo = el.value;
      await refreshJobs(true);
      return;
    }
    if (el.id === "jobs-runner-filter") {
      state.jobFilters.runner = el.value;
      await refreshJobs(true);
      return;
    }
    if (el.id === "jobs-flaky-filter") {
      state.jobFilters.flakyOnly = Boolean(el.checked);
      await refreshJobs(true);
      return;
    }
    if (el.id === "sim-platform-fee-toggle") {
      const checked = Boolean(el.checked);
      state.simParams.includeSelfHostedPlatformFee = checked;
      const box = $("sim-stress-box");
      if (box) box.classList.toggle("active", checked);
      const lbl = $("sim-stress-label");
      if (lbl) {
        lbl.textContent = checked ? t("simStressOn") : t("simStressOff");
        lbl.style.color = checked ? "#B91C1C" : "#475569";
      }
      await refreshSimulator(true, true);
    }
  });

  // Drag & Drop support for workflow YAML, CSV/JSON import, and backup restore
  document.addEventListener("dragover", (e) => {
    const dz = e.target.closest("[data-dropzone]");
    if (!dz) return;
    e.preventDefault();
    dz.classList.add("ad-drag-over");
  });

  document.addEventListener("dragleave", (e) => {
    const dz = e.target.closest("[data-dropzone]");
    if (!dz) return;
    dz.classList.remove("ad-drag-over");
  });

  document.addEventListener("drop", async (e) => {
    const dz = e.target.closest("[data-dropzone]");
    if (!dz) return;
    e.preventDefault();
    dz.classList.remove("ad-drag-over");
    const kind = dz.getAttribute("data-dropzone");
    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;
    if (kind === "workflow") {
      await stageWorkflowFiles(files);
    } else if (kind === "import") {
      await loadImportFile(files[0]);
    } else if (kind === "restore") {
      await loadRestoreFile(files[0]);
    }
  });

  // Overview SVG Stacked Bar Chart Interactive Hover Tooltip
  document.addEventListener("pointermove", (e) => {
    const zone = e.target.closest?.("[data-chart-idx]");
    if (zone) {
      updateOverviewChartTooltip(Number(zone.getAttribute("data-chart-idx")), e.clientX);
    } else if (e.target.closest && !e.target.closest("#overview-trend-svg")) {
      hideOverviewChartTooltip();
    }
  });

  document.addEventListener("focusin", (e) => {
    const zone = e.target.closest?.("[data-chart-idx]");
    if (zone) {
      const rect = zone.getBoundingClientRect();
      updateOverviewChartTooltip(Number(zone.getAttribute("data-chart-idx")), rect.left + rect.width / 2);
    }
  });

  document.addEventListener("pointerout", (e) => {
    const svg = $("overview-trend-svg");
    if (svg && e.target === svg && !svg.contains(e.relatedTarget)) {
      hideOverviewChartTooltip();
    }
  });

  // Global keyboard shortcuts: / to focus search, Escape to close modal/drawer
  document.addEventListener("keydown", async (e) => {
    if (e.key === "Escape") {
      const modal = $("app-modal");
      const drawer = $("detail-drawer");
      if (modal && !modal.hidden) {
        e.preventDefault();
        closeModal();
        return;
      }
      if (drawer && !drawer.hidden) {
        e.preventDefault();
        closeDrawer();
      }
      return;
    }

    if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const active = document.activeElement;
      const tag = active?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || active?.isContentEditable) {
        return;
      }
      e.preventDefault();
      const visibleSearch = document.querySelector("#view-container [data-search-input]");
      if (visibleSearch) {
        visibleSearch.focus();
        visibleSearch.select?.();
      } else {
        await switchView("imports");
        const jobSearch = $("jobs-search-input");
        if (jobSearch) {
          jobSearch.focus();
          jobSearch.select?.();
        }
      }
    }
  });
}

function setLanguage(lang) {
  if (lang !== "en" && lang !== "zh") return;
  if (state.lang === lang) return;
  state.lang = lang;
  try {
    localStorage.setItem("actionsdiet.lang", lang);
  } catch {
    // Ignore storage quota errors
  }
  renderCurrentView();
  // Re-render open drawer in new language if active
  if (state.drawerState) {
    if (state.drawerState.type === "job") openJobTelemetryDrawer(state.drawerState.data);
    else if (state.drawerState.type === "finding") {
      openFindingDetailDrawer(state.drawerState.data.finding, state.drawerState.data.workflowId);
    } else if (state.drawerState.type === "offender") {
      openOffenderDetailDrawer(state.drawerState.data);
    }
  }
}

// ---------------- Bootstrap ----------------

async function init() {
  injectRuntimeStyles();
  closeDrawer();
  closeModal();
  bindShellAndGlobalEvents();
  syncShellUI();
  await refreshCoreData();
  renderCurrentView();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    init();
  });
} else {
  init();
}
