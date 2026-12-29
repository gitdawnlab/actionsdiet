/**
 * ActionsDiet v1.0.0 — Read-Only GitHub API Repository Fetcher
 * Pure Node.js ESM, zero external dependencies, MIT open source.
 *
 * Security invariants:
 *   - Strict repository slug validation (`owner/repo`), rejecting traversal/URLs/SSRF.
 *   - Hard-coded API origin (`https://api.github.com`) ONLY; tokens are NEVER sent
 *     to any other host and external redirect targets are never followed.
 *   - Tokens are strictly in-memory per call and are NEVER logged, echoed, or
 *     included in returned payloads, warnings, or error messages.
 */

export const GITHUB_API_ORIGIN = 'https://api.github.com';

const REPO_SLUG_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SAFE_RUN_ID_RE = /^\d+$/;
const YAML_EXT_RE = /\.ya?ml$/i;
const MAX_WORKFLOW_FILES = 50;
const MAX_JOB_FETCH_RUNS = 15;
const DEFAULT_MAX_RUNS = 25;
const DEFAULT_TIMEOUT_MS = 12000;
const USER_AGENT = 'ActionsDiet/1.0.0 (+https://github.com/gitdawnlab/actionsdiet)';

const GITHUB_TOKEN_PATTERNS = [
  /\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]+\b/g,
  /\bBearer\s+[A-Za-z0-9_.-]{8,}\b/gi,
  /\btoken\s+[A-Za-z0-9_.-]{8,}\b/gi,
];

function round2(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

/**
 * Redact any caller-supplied token and known GitHub PAT patterns from text.
 */
function redactSecret(text, token = '') {
  let out = String(text ?? '');
  if (typeof token === 'string') {
    const trimmed = token.trim();
    if (trimmed.length >= 4) {
      out = out.split(trimmed).join('[REDACTED]');
    }
    if (token.length >= 4 && token !== trimmed) {
      out = out.split(token).join('[REDACTED]');
    }
  }
  for (const pattern of GITHUB_TOKEN_PATTERNS) {
    out = out.replace(pattern, '[REDACTED]');
  }
  return out;
}

/**
 * Strictly validate a GitHub repository slug (`owner/repo`).
 * Rejects path traversal (`..`, `.`), URLs, query/fragment injection,
 * whitespace/control characters, and SSRF attempts.
 *
 * @param {string} repo
 * @returns {{ valid: true, ok: true, owner: string, repo: string, slug: string, fullName: string }
 *         | { valid: false, ok: false, error: string }}
 */
export function validateRepoSlug(repo) {
  if (typeof repo !== 'string') {
    return {
      valid: false,
      ok: false,
      error: 'Repository slug must be a string in "owner/repo" format.',
    };
  }

  // Reject any whitespace or control characters (including CRLF / NUL)
  if (!repo || /[\s\u0000-\u001f\u007f]/.test(repo)) {
    return {
      valid: false,
      ok: false,
      error: 'Repository slug must not be empty or contain whitespace/control characters.',
    };
  }

  if (!REPO_SLUG_RE.test(repo)) {
    return {
      valid: false,
      ok: false,
      error: 'Invalid GitHub repository slug. Expected strict "owner/repo" format (letters, digits, "_", ".", "-").',
    };
  }

  const parts = repo.split('/');
  if (parts.length !== 2) {
    return {
      valid: false,
      ok: false,
      error: 'Repository slug must contain exactly one "/" separator ("owner/repo").',
    };
  }

  const [owner, name] = parts;

  if (owner.length > 100 || name.length > 100) {
    return {
      valid: false,
      ok: false,
      error: 'Repository owner or name exceeds maximum allowed length.',
    };
  }

  // Explicitly block dot segments and path traversal sequences
  if (
    owner === '.' ||
    owner === '..' ||
    name === '.' ||
    name === '..' ||
    owner.includes('..') ||
    name.includes('..')
  ) {
    return {
      valid: false,
      ok: false,
      error: 'Repository slug must not contain path traversal segments ("." or "..").',
    };
  }

  // Prevent leading/trailing dot or dash anomalies on owner segment
  if (owner.startsWith('.') || owner.endsWith('.') || owner.startsWith('-') || owner.endsWith('-')) {
    return {
      valid: false,
      ok: false,
      error: 'Repository owner segment cannot start or end with "." or "-".',
    };
  }

  const slug = `${owner}/${name}`;
  return {
    valid: true,
    ok: true,
    owner,
    repo: name,
    slug,
    fullName: slug,
  };
}

/**
 * Build a guaranteed `https://api.github.com` URL from safe path segments.
 * Throws if the resulting URL ever leaves `https://api.github.com`.
 */
function buildApiUrl(pathSegments, queryParams = null) {
  const encodedPath = pathSegments
    .map((seg) => encodeURIComponent(String(seg)))
    .join('/');
  const url = new URL(`/${encodedPath}`, GITHUB_API_ORIGIN);
  if (queryParams && typeof queryParams === 'object') {
    for (const [k, v] of Object.entries(queryParams)) {
      if (v !== undefined && v !== null && v !== '') {
        url.searchParams.set(k, String(v));
      }
    }
  }
  if (
    url.origin !== GITHUB_API_ORIGIN ||
    url.protocol !== 'https:' ||
    url.hostname !== 'api.github.com'
  ) {
    const err = new Error('Blocked outbound request outside https://api.github.com');
    err.statusCode = 400;
    throw err;
  }
  return url.toString();
}

function readHeader(res, name) {
  const headers = res?.headers;
  if (!headers) return '';
  if (typeof headers.get === 'function') {
    return String(headers.get(name) ?? headers.get(name.toLowerCase()) ?? '');
  }
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return String(v ?? '');
    }
  }
  return '';
}

async function readJsonSafe(res) {
  if (!res) return null;
  try {
    if (typeof res.json === 'function') {
      return await res.json();
    }
    if (typeof res.text === 'function') {
      const txt = await res.text();
      return txt ? JSON.parse(txt) : null;
    }
  } catch {
    return null;
  }
  return null;
}

function extractRateLimitInfo(res) {
  const limitRaw = readHeader(res, 'x-ratelimit-limit');
  const remainingRaw = readHeader(res, 'x-ratelimit-remaining');
  const resetRaw = readHeader(res, 'x-ratelimit-reset');
  if (!limitRaw && !remainingRaw && !resetRaw) return null;

  const limit = Number.isFinite(Number(limitRaw)) && limitRaw !== '' ? Number(limitRaw) : null;
  const remaining = Number.isFinite(Number(remainingRaw)) && remainingRaw !== '' ? Number(remainingRaw) : null;
  const resetEpoch = Number.isFinite(Number(resetRaw)) && resetRaw !== '' ? Number(resetRaw) : null;
  const resetAt = resetEpoch ? new Date(resetEpoch * 1000).toISOString() : null;
  return { limit, remaining, resetAt };
}

function decodeContentField(content, encoding = 'base64') {
  if (typeof content !== 'string') return '';
  const enc = String(encoding || 'base64').toLowerCase();
  if (enc === 'base64') {
    const cleaned = content.replace(/\s+/g, '');
    return Buffer.from(cleaned, 'base64').toString('utf8');
  }
  return content;
}

function inferRunnerFromLabels(labels, runnerName = '') {
  const normalizedLabels = Array.isArray(labels)
    ? labels.map((l) => String(l || '').trim()).filter(Boolean)
    : [];
  const combined = [...normalizedLabels, String(runnerName || '')].join(' ').toLowerCase();

  let os = 'linux';
  if (combined.includes('macos') || combined.includes('darwin') || combined.includes('osx')) {
    os = 'macos';
  } else if (combined.includes('windows') || /\bwin(32|64)?\b/.test(combined)) {
    os = 'windows';
  }

  let tier = 'linux_2core';
  if (combined.includes('self-hosted') || combined.includes('self_hosted')) {
    tier = 'self_hosted';
  } else if (os === 'macos') {
    tier = /xl|large|12-?core/.test(combined) ? 'macos_xl' : 'macos_3core';
  } else if (os === 'windows') {
    tier = 'windows_2core';
  } else if (/8-?core|\b8c\b/.test(combined)) {
    tier = 'linux_8core';
  } else if (/4-?core|\b4c\b/.test(combined)) {
    tier = 'linux_4core';
  } else {
    tier = 'linux_2core';
  }

  const primaryLabel =
    normalizedLabels.find((l) => /ubuntu|linux|macos|windows|self-hosted/i.test(l)) ||
    normalizedLabels[0] ||
    (os === 'macos' ? 'macos-latest' : os === 'windows' ? 'windows-latest' : 'ubuntu-latest');

  return { labels: normalizedLabels, runnerLabel: primaryLabel, runnerOs: os, runnerTier: tier };
}

function normalizeGitHubJob(rawJob, run, repoFullName) {
  const workflowName = String(
    rawJob?.workflow_name || run?.name || run?.workflow_name || 'CI'
  ).trim() || 'CI';
  const jobName = String(rawJob?.name || rawJob?.job_name || 'job').trim() || 'job';
  const status = String(rawJob?.status || 'completed').trim().toLowerCase() || 'completed';
  const conclusion = String(rawJob?.conclusion || (status === 'completed' ? 'unknown' : status))
    .trim()
    .toLowerCase();
  const runAttempt = Math.max(
    1,
    Math.floor(Number(rawJob?.run_attempt ?? run?.run_attempt ?? 1) || 1)
  );
  const headSha = String(rawJob?.head_sha || run?.head_sha || '').trim();
  const startedAt = typeof rawJob?.started_at === 'string' ? rawJob.started_at : '';
  const completedAt = typeof rawJob?.completed_at === 'string' ? rawJob.completed_at : '';

  const { labels, runnerLabel, runnerOs, runnerTier } = inferRunnerFromLabels(
    rawJob?.labels,
    rawJob?.runner_name
  );

  let durationSeconds = 0;
  const startMs = Date.parse(startedAt);
  const endMs = Date.parse(completedAt);
  if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
    durationSeconds = round2((endMs - startMs) / 1000);
  }

  let billedMinutes = 0;
  if (conclusion !== 'skipped') {
    if (durationSeconds > 0) {
      billedMinutes = Math.max(1, Math.ceil(durationSeconds / 60));
    } else if (status === 'completed' && startedAt && completedAt) {
      billedMinutes = 1;
    }
  }

  const roundingWasteSeconds = billedMinutes > 0
    ? round2(Math.max(0, billedMinutes * 60 - durationSeconds))
    : 0;
  const isFlakyRetry = runAttempt > 1;

  return {
    id: rawJob?.id ?? null,
    run_id: rawJob?.run_id ?? run?.id ?? null,
    repo_name: repoFullName,
    repoName: repoFullName,
    workflow_name: workflowName,
    workflowName,
    job_name: jobName,
    jobName,
    name: jobName,
    labels,
    runner_label: runnerLabel,
    runnerLabel,
    runner_os: runnerOs,
    runnerOs,
    runner_tier: runnerTier,
    runnerTier,
    status,
    conclusion,
    run_attempt: runAttempt,
    runAttempt,
    head_sha: headSha,
    commit_sha: headSha,
    commitSha: headSha,
    started_at: startedAt,
    startedAt,
    completed_at: completedAt,
    completedAt,
    duration_seconds: durationSeconds,
    durationSeconds,
    billed_minutes: billedMinutes,
    billedMinutes,
    rounding_waste_seconds: roundingWasteSeconds,
    roundingWasteSeconds,
    is_flaky_retry: isFlakyRetry,
    isFlakyRetry,
  };
}

function buildRateLimitWarning(statusCode, rateLimit) {
  const resetHintEn = rateLimit?.resetAt ? ` Reset at ${rateLimit.resetAt}.` : '';
  const resetHintZh = rateLimit?.resetAt ? ` 配额预计于 ${rateLimit.resetAt} 重置。` : '';
  return (
    `GitHub API rate limit reached (HTTP ${statusCode}) — returning partial data safely. ` +
    `Provide a read-only GitHub token for higher limits.${resetHintEn} / ` +
    `已触发 GitHub API 限流（HTTP ${statusCode}），已安全返回部分数据；提供只读 Token 可提升配额。${resetHintZh}`
  );
}

/**
 * Fetch workflow YAML files and recent GitHub Actions job timings from
 * `https://api.github.com` in read-only mode.
 *
 * @param {object} options
 * @param {string} options.repo - Strict `owner/repo` slug.
 * @param {string} [options.token=''] - Optional read-only GitHub token (in-memory only).
 * @param {number} [options.maxRuns=25] - Maximum workflow runs to request (jobs fetched for up to min(maxRuns, 15)).
 * @param {Function} [options.fetchImpl=globalThis.fetch] - Injectable fetch implementation.
 * @param {number} [options.timeoutMs=12000] - Per-request timeout in milliseconds.
 */
export async function fetchGitHubRepoData({
  repo,
  token = '',
  maxRuns = DEFAULT_MAX_RUNS,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  const validated = validateRepoSlug(typeof repo === 'string' ? repo.trim() : repo);
  if (!validated.valid) {
    const err = new Error(validated.error);
    err.statusCode = 400;
    throw err;
  }

  if (typeof fetchImpl !== 'function') {
    const err = new Error('A valid fetch implementation is required to query the GitHub API.');
    err.statusCode = 500;
    throw err;
  }

  const cleanToken = typeof token === 'string' ? token.trim() : '';
  const safeMaxRuns = Math.max(1, Math.min(100, Math.floor(Number(maxRuns) || DEFAULT_MAX_RUNS)));
  const maxJobRuns = Math.min(safeMaxRuns, MAX_JOB_FETCH_RUNS);
  const safeTimeoutMs = Math.max(500, Math.min(60000, Math.floor(Number(timeoutMs) || DEFAULT_TIMEOUT_MS)));

  const warnings = [];
  let rateLimited = false;
  let lastRateLimit = null;

  const baseHeaders = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': USER_AGENT,
  };

  async function apiGet(pathSegments, queryParams = null) {
    const url = buildApiUrl(pathSegments, queryParams);
    const parsed = new URL(url);
    if (parsed.origin !== GITHUB_API_ORIGIN) {
      const err = new Error('Refusing to send request outside https://api.github.com');
      err.statusCode = 400;
      throw err;
    }

    const headers = { ...baseHeaders };
    if (cleanToken) {
      headers.Authorization = `Bearer ${cleanToken}`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), safeTimeoutMs);

    let res;
    try {
      res = await fetchImpl(url, {
        method: 'GET',
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });
    } catch (networkErr) {
      const isAbort = networkErr?.name === 'AbortError';
      const rawMsg = isAbort
        ? `GitHub API request timed out after ${safeTimeoutMs}ms`
        : `GitHub API network error: ${networkErr?.message || 'request failed'}`;
      const err = new Error(redactSecret(rawMsg, cleanToken));
      err.statusCode = isAbort ? 504 : 502;
      throw err;
    } finally {
      clearTimeout(timer);
    }

    const rl = extractRateLimitInfo(res);
    if (rl) lastRateLimit = rl;

    const status = Number(res?.status || 0);
    const data = await readJsonSafe(res);

    if (status === 403 || status === 429) {
      return { ok: false, status, rateLimited: true, data, rateLimit: rl };
    }

    if (status >= 300 && status < 400) {
      const err = new Error(
        `GitHub API returned redirect HTTP ${status}; cross-origin redirects are disabled for token safety.`
      );
      err.statusCode = 502;
      throw err;
    }

    return { ok: Boolean(res?.ok ?? (status >= 200 && status < 300)), status, rateLimited: false, data, rateLimit: rl };
  }

  let resolvedRepo = validated.fullName;
  let defaultBranch = 'main';
  const workflows = [];
  const jobs = [];
  let runsScanned = 0;
  let totalRunsFound = 0;

  // 1. Repository metadata (default branch + existence check)
  const metaRes = await apiGet(['repos', validated.owner, validated.repo]);
  if (metaRes.rateLimited) {
    rateLimited = true;
    warnings.push(buildRateLimitWarning(metaRes.status, metaRes.rateLimit));
    return {
      ok: true,
      repo: resolvedRepo,
      defaultBranch,
      workflows,
      jobs,
      runsScanned,
      totalRunsFound,
      rateLimited,
      warnings,
      rateLimit: lastRateLimit,
    };
  }

  if (metaRes.status === 404) {
    const err = new Error(
      `GitHub repository "${validated.fullName}" was not found or is private. Provide a read-only token for private repositories.`
    );
    err.statusCode = 404;
    throw err;
  }

  if (metaRes.status === 401) {
    const err = new Error(
      'GitHub API authentication failed (HTTP 401). Please check that your read-only token is valid.'
    );
    err.statusCode = 401;
    throw err;
  }

  if (!metaRes.ok) {
    const msg = redactSecret(
      metaRes.data?.message || `GitHub API returned HTTP ${metaRes.status} while fetching repository metadata.`,
      cleanToken
    );
    const err = new Error(msg);
    err.statusCode = metaRes.status >= 400 && metaRes.status < 600 ? metaRes.status : 502;
    throw err;
  }

  if (typeof metaRes.data?.default_branch === 'string' && metaRes.data.default_branch.trim()) {
    defaultBranch = metaRes.data.default_branch.trim();
  }
  if (typeof metaRes.data?.full_name === 'string') {
    const checkedFull = validateRepoSlug(metaRes.data.full_name.trim());
    if (checkedFull.valid) {
      resolvedRepo = checkedFull.fullName;
    }
  }

  // 2. List `.github/workflows` YAML files and decode Base64 contents
  const wfDirRes = await apiGet(['repos', validated.owner, validated.repo, 'contents', '.github', 'workflows']);
  if (wfDirRes.rateLimited) {
    rateLimited = true;
    warnings.push(buildRateLimitWarning(wfDirRes.status, wfDirRes.rateLimit));
  } else if (wfDirRes.status === 404) {
    warnings.push('No .github/workflows directory found in this repository. / 该仓库未发现 .github/workflows 目录。');
  } else if (wfDirRes.ok && Array.isArray(wfDirRes.data)) {
    const yamlEntries = wfDirRes.data
      .filter((entry) => {
        if (!entry || typeof entry !== 'object') return false;
        if (entry.type && entry.type !== 'file') return false;
        return typeof entry.name === 'string' && YAML_EXT_RE.test(entry.name);
      })
      .slice(0, MAX_WORKFLOW_FILES);

    for (const entry of yamlEntries) {
      const filename = String(entry.name).trim();
      if (!filename || filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
        continue;
      }
      const wfPath = `.github/workflows/${filename}`;

      if (typeof entry.content === 'string') {
        const decoded = decodeContentField(entry.content, entry.encoding || 'base64');
        workflows.push({
          filename,
          path: wfPath,
          content: decoded,
          sha: String(entry.sha || ''),
        });
        continue;
      }

      const fileRes = await apiGet([
        'repos',
        validated.owner,
        validated.repo,
        'contents',
        '.github',
        'workflows',
        filename,
      ]);

      if (fileRes.rateLimited) {
        rateLimited = true;
        warnings.push(buildRateLimitWarning(fileRes.status, fileRes.rateLimit));
        break;
      }

      if (!fileRes.ok || !fileRes.data || typeof fileRes.data.content !== 'string') {
        warnings.push(
          redactSecret(
            `Skipped workflow ${wfPath} (HTTP ${fileRes.status || 'unknown'}).`,
            cleanToken
          )
        );
        continue;
      }

      const decoded = decodeContentField(fileRes.data.content, fileRes.data.encoding || 'base64');
      workflows.push({
        filename,
        path: wfPath,
        content: decoded,
        sha: String(fileRes.data.sha || entry.sha || ''),
      });
    }
  } else if (!wfDirRes.ok) {
    warnings.push(
      redactSecret(
        `Could not list .github/workflows (HTTP ${wfDirRes.status}): ${wfDirRes.data?.message || 'unexpected response'}.`,
        cleanToken
      )
    );
  }

  // 3. Fetch recent Actions workflow runs and up to min(maxRuns, 15) runs' `/jobs`
  if (!rateLimited) {
    const runsRes = await apiGet(
      ['repos', validated.owner, validated.repo, 'actions', 'runs'],
      { per_page: safeMaxRuns }
    );

    if (runsRes.rateLimited) {
      rateLimited = true;
      warnings.push(buildRateLimitWarning(runsRes.status, runsRes.rateLimit));
    } else if (runsRes.status === 404) {
      warnings.push('GitHub Actions runs endpoint unavailable for this repository. / 该仓库未开启或无可用的 GitHub Actions 跑批记录。');
    } else if (runsRes.ok) {
      const rawRuns = Array.isArray(runsRes.data?.workflow_runs)
        ? runsRes.data.workflow_runs
        : Array.isArray(runsRes.data)
          ? runsRes.data
          : [];
      totalRunsFound = rawRuns.length;

      const runsToInspect = rawRuns.slice(0, maxJobRuns);
      for (const run of runsToInspect) {
        const runIdStr = String(run?.id ?? '').trim();
        if (!SAFE_RUN_ID_RE.test(runIdStr)) continue;

        const jobsRes = await apiGet(
          ['repos', validated.owner, validated.repo, 'actions', 'runs', runIdStr, 'jobs'],
          { per_page: 100 }
        );

        if (jobsRes.rateLimited) {
          rateLimited = true;
          warnings.push(buildRateLimitWarning(jobsRes.status, jobsRes.rateLimit));
          break;
        }

        if (!jobsRes.ok) {
          warnings.push(
            redactSecret(
              `Skipped jobs for run #${runIdStr} (HTTP ${jobsRes.status}).`,
              cleanToken
            )
          );
          continue;
        }

        runsScanned += 1;
        const rawJobs = Array.isArray(jobsRes.data?.jobs)
          ? jobsRes.data.jobs
          : Array.isArray(jobsRes.data)
            ? jobsRes.data
            : [];

        for (const rawJob of rawJobs) {
          if (!rawJob || typeof rawJob !== 'object') continue;
          jobs.push(normalizeGitHubJob(rawJob, run, resolvedRepo));
        }
      }
    } else {
      warnings.push(
        redactSecret(
          `Could not fetch Actions runs (HTTP ${runsRes.status}): ${runsRes.data?.message || 'unexpected response'}.`,
          cleanToken
        )
      );
    }
  }

  return {
    ok: true,
    repo: resolvedRepo,
    defaultBranch,
    workflows,
    jobs,
    runsScanned,
    totalRunsFound,
    rateLimited,
    warnings: warnings.map((w) => redactSecret(w, cleanToken)),
    rateLimit: lastRateLimit,
  };
}

export default {
  GITHUB_API_ORIGIN,
  validateRepoSlug,
  fetchGitHubRepoData,
};
