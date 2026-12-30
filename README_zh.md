<div align="center">

# ActionsDiet（CI 账单瘦身审计台）

**零 npm 依赖、100% 本地优先的 GitHub Actions 成本审计、整分钟取整税分析、18 项 YAML 规则体检、一键瘦身补丁、可复用 GitHub Action 与多方案算力省钱模拟器。**

[![CI](https://github.com/gitdawnlab/actionsdiet/actions/workflows/ci.yml/badge.svg)](https://github.com/gitdawnlab/actionsdiet/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-059669.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-24%2B-1D4ED8.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/npm%20dependencies-0-0F172A.svg)](./package.json)

### **[浏览器在线即点即试（100% 纯前端运行 · 零数据上传）→](https://gitdawnlab.github.io/actionsdiet/)**

[English](./README.md) | **简体中文**

</div>

![ActionsDiet 本地 CI 账单瘦身审计台](./assets/dashboard-zh.png)

---

## 为什么做 ActionsDiet？

GitHub Actions 对每个 Job 按**整分钟向上取整**计费（`Math.ceil(seconds / 60)`）：哪怕一个 `lint`、`format` 或通知小 Job 只跑了 14 秒，依然按整整 1 分钟扣费。再加上微 Job 过度拆分、漏配 `concurrency: cancel-in-progress`、漏配 `timeout-minutes`（默认 6 小时挂死烧钱）、`on: [push, pull_request]` 双重触发、无依赖缓存、Flaky 脆弱测试重跑，以及在非 iOS 任务上误用 **10 倍价 `macos-latest`（`$0.062/min` vs Linux `$0.006/min`）**，很多工程团队每月都在默默多付 **30%–70%** 的隐形 CI 税。

市面上现有的 CI 成本观测平台多为需要授权私有仓库 OAuth 的云端工具。**ActionsDiet** 选择截然不同的路线：**纯 MIT 协议开源、100% 本地运行（支持浏览器静态演练、Node.js 本地运行、GHCR 一行 Docker 或作为 GitHub Action 嵌入 CI）、零第三方 npm 依赖、零遥测上传**，个人开发者与商业工程团队均可免费自由使用与二次开发。

## 核心能力

- **100% 纯前端浏览器在线演练台**：直接打开 **[gitdawnlab.github.io/actionsdiet](https://gitdawnlab.github.io/actionsdiet/)**，所有真实 ESM 分析引擎直接在浏览器本地与 `localStorage` 中运行，免安装、零云端上传。
- **3 行接入的可复用 GitHub Action（`gitdawnlab/actionsdiet@v1`）**：无需 `npm install`，PR 阶段自动体检 `.github/workflows`、向 `$GITHUB_STEP_SUMMARY` 输出摘要表，并支持生成标准 **SARIF 2.1.0** 报告对接 GitHub Code Scanning。
- **18 条工作流规则体检（`AD001`–`AD018`）与一键 `.patch` 补丁**：支持网页拖拽/粘贴 YAML、CLI 扫描目录或可选只读拉取 GitHub 仓库工作流，支持 `.actionsdiet.json` 自定义忽略规则与路径，自动生成可直接 `git apply` 的 Unified Diff（`.patch`）与修复后完整 YAML。
- **整分钟取整税 & Flaky 重跑成本引擎**：支持本地导入 GitHub 官方 Billing / Usage CSV、Job 耗时 JSON 或只读拉取 GitHub API（Token 仅内存使用、绝不落盘），精确拆解真实耗时秒数 vs 向上取整计费分钟数，定位 Top 10 短 Job 罪魁祸首，量化 Flaky 重跑浪费的美元与工程师工时，并与真实月度 CI 支出严格对齐校准。
- **5 方案算力省钱模拟器**：基于真实秒级耗时分布，横向对比 5 套 CI 算力方案的月度与年度成本：
  1. GitHub 官方托管现状（整分钟向上取整）
  2. 应用 ActionsDiet YAML 瘦身补丁后的 GitHub 托管预估
  3. 按秒计费云 Runner（彻底消除整分钟取整税）
  4. 高速裸金属 Runner（自定义加速倍数与单价）
  5. 自托管服务器硬件（内置「若 GitHub 恢复自托管 `$0.002/min` 平台控制面费用」压力测试开关）
- **双语本地 Web 工作台（中文 / EN）**：默认监听 `127.0.0.1:8793`，使用 Node 内置 `node:sqlite`，零外部 CDN，支持一键导出 Markdown 执行审计报告、UTF-8 BOM 明细 CSV、合并 `.patch` 补丁包、**SARIF 2.1.0** 与 JSON 事务备份/恢复。

---

## 快速上手

### 方式一：浏览器免安装直接体验（100% 纯前端）

直接访问 **[https://gitdawnlab.github.io/actionsdiet/](https://gitdawnlab.github.io/actionsdiet/)**，一键加载 12 人 SaaS 团队或 Monorepo 演练数据，或者直接拖入你的 `.github/workflows/*.yml`、账单 CSV，甚至在线拉取任意公开 GitHub 仓库——全部计算都在本机浏览器内完成。

### 方式二：3 行接入官方可复用 GitHub Action

将以下片段加入 `.github/workflows/actionsdiet-gate.yml`，PR 阶段零依赖自动审计并输出 SARIF 2.1.0：

```yaml
- uses: actions/checkout@v4
- uses: gitdawnlab/actionsdiet@v1
  with:
    path: .github/workflows
    fail-on: critical
    sarif-file: actionsdiet.sarif
```

可选：将 SARIF 结果上传至仓库 Security / Code Scanning 标签页：

```yaml
- uses: github/codeql-action/upload-sarif@v3
  if: always()
  with:
    sarif_file: actionsdiet.sarif
```

#### `.actionsdiet.json` 项目配置文件

在仓库根目录放置可选的 `.actionsdiet.json`（或通过 `--config` / `config:` 指定），自定义忽略规则、忽略路径、月均构建频次与 Runner 单价：

```json
{
  "ignoreRules": ["AD011", "AD012"],
  "ignorePaths": [".github/workflows/legacy-*.yml"],
  "estimatedMonthlyRuns": 180,
  "rates": {
    "linux_2c": 0.006,
    "macos_3c": 0.062
  }
}
```

### 方式三：一行 GHCR Docker 启动（官方预构建镜像）

直接从 GitHub Container Registry 拉取非 root Alpine 镜像，严格绑定本机回环地址 `127.0.0.1:8793`：

```bash
docker run -p 127.0.0.1:8793:8793 ghcr.io/gitdawnlab/actionsdiet:latest
```

如需挂载本地持久化 `./data`（SQLite）与 `./exports` 目录：

```bash
docker run -d --name actionsdiet \
  -p 127.0.0.1:8793:8793 \
  -v "$(pwd)/data:/app/data" \
  -v "$(pwd)/exports:/app/exports" \
  ghcr.io/gitdawnlab/actionsdiet:latest
# 浏览器打开 http://127.0.0.1:8793
```

也可在本地克隆仓库后执行 `docker compose up -d`。

### 方式四：Node.js 本地直接运行（0 依赖）

需要 **Node.js `24+`**（兼容 `22.5+`），无需 `npm install`：

```bash
git clone https://github.com/gitdawnlab/actionsdiet.git
cd actionsdiet

# 启动本地 Web 工作台：http://127.0.0.1:8793
npm start
```

也可以直接运行内置演练、原生测试与静态页面构建：

```bash
npm run lint:demo             # 体检内置样本工作流
npm run analyze:demo          # 分析 30 天 SaaS 团队 Job 耗时数据
npm test                      # 运行原生 Node 测试套件
node scripts/build-pages.mjs  # 构建纯前端静态演练包至 dist-pages/
```

仓库自带后台运维脚本（位于 [`scripts/`](./scripts)）：

```bash
./scripts/start.sh       # 后台启动在 127.0.0.1:8793 并自动健康检查
./scripts/backup-db.sh   # 在线 SQLite 热备份至 ./exports/
./scripts/stop.sh        # 优雅停止后台服务
```

---

## CLI 命令行速查

```bash
# 1. 扫描工作流并输出可合并的 .patch 瘦身补丁
node src/cli/actionsdiet-cli.mjs lint .github/workflows --patch-out ./exports/patches

# 2. 作为 CI 门禁运行，支持 .actionsdiet.json、SARIF 2.1.0 与 GitHub Step Summary
node src/cli/actionsdiet-cli.mjs lint .github/workflows \
  --fail-on high \
  --config .actionsdiet.json \
  --sarif ./exports/actionsdiet.sarif \
  --github-summary

# 3. 分析 Billing CSV 或 Job Runs JSON 并导出 Markdown 报告
node src/cli/actionsdiet-cli.mjs analyze samples/saas-team-runs.json --export-md ./exports/audit-report.md
node src/cli/actionsdiet-cli.mjs analyze samples/monorepo-billing.csv

# 4. 终端运行 5 方案算力省钱模拟器
node src/cli/actionsdiet-cli.mjs simulate samples/saas-team-runs.json

# 5. 免 Token 拉取公开仓库工作流与近期耗时（私有仓库可传临时只读 --token）
node src/cli/actionsdiet-cli.mjs fetch owner/repo --save-db
```

---

## 18 条工作流审计规则（`AD001`–`AD018`）

| 规则编号 | 严重等级 | 检测病灶 | 账单 / 效率影响 |
| :--- | :--- | :--- | :--- |
| `AD001` | Critical | Job 缺少 `timeout-minutes` | 测试挂死默认连跑 6 小时（360 分钟）烧账单 |
| `AD002` | High | 缺少 `concurrency: cancel-in-progress: true` | 连续 Push 导致多份重复流水线并发空跑 |
| `AD003` | High | 非苹果/Xcode 任务误用 `macos-latest` | 10 倍费率（`$0.062/min` vs Linux `$0.006/min`） |
| `AD004` | Medium | 跨平台脚本不必要使用 `windows-latest` | 单价更高（`$0.010/min`）且启动慢 |
| `AD005` | High | `actions/setup-node` 未配置 `cache` | 每次运行重复下载全量依赖 |
| `AD006` | High | `actions/setup-python` 未配置 `cache` | 每次重复下载与构建 Python 依赖包 |
| `AD007` | Medium | Go / Rust 流程未开启构建或包缓存 | 每次从零编译依赖，大幅拉长耗时 |
| `AD008` | Medium | 使用 `npm install` 而非 `npm ci` | 安装更慢且锁文件行为不确定 |
| `AD009` | High | 大型 `strategy.matrix`（`>= 6` 组合）全量跑 PR | 每次草稿提交都将耗时放大数倍 |
| `AD010` | High | 微 Job 拆分反模式（多个 `<= 3` 步轻量 Job 并列） | 触发严重的整分钟向上取整税 |
| `AD011` | Medium | 缺少 `paths-ignore` | 修改 README/文档也会触发全量构建测试 |
| `AD012` | Low | 非必要 `fetch-depth: 0` 拉取完整 Git 历史 | 拖慢大仓库 Checkout 耗时 |
| `AD013` | Critical | `on: [push, pull_request]` 未限定 `push.branches` | 每个 PR 提交跑两遍完整 CI，账单直接翻倍 |
| `AD014` | Medium | `docker build` 未开启 Buildx GHA 缓存 | 每次重复构建未变更镜像层 |
| `AD015` | Medium | 未声明最小权限 `permissions:` | 默认授予过宽的 `GITHUB_TOKEN` 权限 |
| `AD016` | Medium | 第三方 Action 锚定在浮动分支 `@main`/`@master` | 存在上游破坏性变更与供应链风险 |
| `AD017` | Low | 使用旧版 `actions/checkout@v2\|v3` 或 `setup-node@v2\|v3` | 旧运行时淘汰告警且执行效率较低 |
| `AD018` | High | 高频定时 Cron（如每 5/15 分钟或每小时） | 7×24 全天候空转烧毁数千分钟额度 |

> **吃自己的狗粮（Dogfooding）**：本仓库自身的 [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) 在规则审计中保持 **100/100 满分**，并在每次提交时自测 `uses: ./`、验证 SARIF 2.1.0 与静态演练包构建、运行 Node `24` & `26` 双版本测试以及 Docker 容器 `/api/health` 真实探活。

---

## 内置真实感演练样本（`samples/`）

无需上传业务私有数据即可立即体验全链路审计：

- [`samples/workflows/ci-bloated.yml`](./samples/workflows/ci-bloated.yml)：典型高病灶 Node/TS Monorepo CI（双重触发、4 个微 Job 拆分、无缓存 `npm install`、6 组合矩阵、旧版 `@v3`、无超时与并发取消）。
- [`samples/workflows/release-macos.yml`](./samples/workflows/release-macos.yml)：非 iOS 的 CLI 与文档发布误用 10 倍价 `macos-latest`，且无 Python 缓存与 `@main`/`@master` 浮动引用。
- [`samples/workflows/nightly-cron.yml`](./samples/workflows/nightly-cron.yml)：每 15 分钟高频 Cron + `fetch-depth: 0` + 无缓存 Go/Rust + 无缓存 `docker build`。
- [`samples/workflows/clean-reference.yml`](./samples/workflows/clean-reference.yml)：满分 100/100 的规范对照工作流。
- [`samples/saas-team-runs.json`](./samples/saas-team-runs.json)：12 人 SaaS 团队 30 天真实感 Job 耗时数据（含多规格 Runner、显著短 Job 整分钟取整税与真实 Flaky E2E 重跑记录）。
- [`samples/monorepo-billing.csv`](./samples/monorepo-billing.csv)：约 100 行标准 GitHub Actions Billing / Usage CSV 演练样本。

---

## 架构、隐私与社区共建

- **系统架构、浏览器静态沙箱与数据模型**：[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
- **隐私与零上传承诺**：[docs/PRIVACY.md](./docs/PRIVACY.md)
- **安全披露策略**：[SECURITY.md](./SECURITY.md)
- **版本更新日志**：[CHANGELOG.md](./CHANGELOG.md)
- **贡献指南**：[CONTRIBUTING.md](./CONTRIBUTING.md)
- **问题反馈 / 规则提案**：[GitHub Issues](https://github.com/gitdawnlab/actionsdiet/issues)
- **讨论与省钱战报交流**：[GitHub Discussions](https://github.com/gitdawnlab/actionsdiet/discussions)

## 开源许可

本项目基于纯标准 [MIT License](./LICENSE) 开源——免费用于个人、开源及商业项目。
