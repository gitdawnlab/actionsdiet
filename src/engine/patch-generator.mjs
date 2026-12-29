/**
 * ActionsDiet v1.0.0 — Automated YAML Slimming Patch Generator & Unified Diff
 * Zero external dependencies, pure Node.js ESM.
 *
 * Exports:
 *   - createUnifiedDiff(oldText, newText, filePath)
 *   - generateWorkflowPatch(rawYaml, auditResult, options)
 */

import { auditWorkflowYaml, parseWorkflowYaml } from './workflow-auditor.mjs';

// ---------------------------------------------------------------------------
// 1. Standard Unified Diff Generator (LCS-based, git-apply compatible)
// ---------------------------------------------------------------------------

function splitLinesPreservingNewlineMeta(text) {
  const normalized = String(text ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (normalized === '') {
    return { lines: [], hasTrailingNewline: true };
  }
  const hasTrailingNewline = normalized.endsWith('\n');
  const parts = normalized.split('\n');
  if (hasTrailingNewline) parts.pop();
  return { lines: parts, hasTrailingNewline };
}

/**
 * Compute line-level edit operations using classic LCS DP on the changed middle region.
 * Returns array of { type: 'equal' | 'delete' | 'insert', text, oldIdx, newIdx }.
 */
function computeLineOps(oldLines, newLines) {
  const m = oldLines.length;
  const n = newLines.length;

  // Trim identical prefix and suffix to keep DP matrix small and fast
  let prefix = 0;
  while (prefix < m && prefix < n && oldLines[prefix] === newLines[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < m - prefix &&
    suffix < n - prefix &&
    oldLines[m - 1 - suffix] === newLines[n - 1 - suffix]
  ) {
    suffix += 1;
  }

  const ops = [];
  for (let i = 0; i < prefix; i += 1) {
    ops.push({ type: 'equal', text: oldLines[i], oldIdx: i, newIdx: i });
  }

  const midOld = oldLines.slice(prefix, m - suffix);
  const midNew = newLines.slice(prefix, n - suffix);
  const om = midOld.length;
  const on = midNew.length;

  if (om === 0) {
    for (let j = 0; j < on; j += 1) {
      ops.push({ type: 'insert', text: midNew[j], oldIdx: prefix, newIdx: prefix + j });
    }
  } else if (on === 0) {
    for (let i = 0; i < om; i += 1) {
      ops.push({ type: 'delete', text: midOld[i], oldIdx: prefix + i, newIdx: prefix });
    }
  } else if (om * on <= 4_000_000) {
    // Classic LCS dynamic programming (bottom-up suffix table for clean forward tie-breaking)
    const width = on + 1;
    const dp = new Uint32Array((om + 1) * width);

    for (let i = om - 1; i >= 0; i -= 1) {
      const rowOffset = i * width;
      const nextRowOffset = (i + 1) * width;
      const oldLine = midOld[i];
      for (let j = on - 1; j >= 0; j -= 1) {
        if (oldLine === midNew[j]) {
          dp[rowOffset + j] = dp[nextRowOffset + j + 1] + 1;
        } else {
          const down = dp[nextRowOffset + j];
          const right = dp[rowOffset + j + 1];
          dp[rowOffset + j] = down >= right ? down : right;
        }
      }
    }

    // Walk forward emitting deletes before inserts on ties (standard git diff look)
    let i = 0;
    let j = 0;
    while (i < om && j < on) {
      if (midOld[i] === midNew[j]) {
        ops.push({ type: 'equal', text: midOld[i], oldIdx: prefix + i, newIdx: prefix + j });
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
        ops.push({ type: 'delete', text: midOld[i], oldIdx: prefix + i, newIdx: prefix + j });
        i += 1;
      } else {
        ops.push({ type: 'insert', text: midNew[j], oldIdx: prefix + i, newIdx: prefix + j });
        j += 1;
      }
    }
    while (i < om) {
      ops.push({ type: 'delete', text: midOld[i], oldIdx: prefix + i, newIdx: prefix + j });
      i += 1;
    }
    while (j < on) {
      ops.push({ type: 'insert', text: midNew[j], oldIdx: prefix + i, newIdx: prefix + j });
      j += 1;
    }
  } else {
    // Safe fallback for pathological huge files: replace block cleanly
    for (let i = 0; i < om; i += 1) {
      ops.push({ type: 'delete', text: midOld[i], oldIdx: prefix + i, newIdx: prefix });
    }
    for (let j = 0; j < on; j += 1) {
      ops.push({ type: 'insert', text: midNew[j], oldIdx: prefix + om, newIdx: prefix + j });
    }
  }

  for (let k = 0; k < suffix; k += 1) {
    const oi = m - suffix + k;
    const ni = n - suffix + k;
    ops.push({ type: 'equal', text: oldLines[oi], oldIdx: oi, newIdx: ni });
  }

  return ops;
}

/**
 * Generate a standard `git apply`-compatible Unified Diff with 3 lines of context.
 */
export function createUnifiedDiff(oldText, newText, filePath = '.github/workflows/ci.yml') {
  const oldMeta = splitLinesPreservingNewlineMeta(oldText);
  const newMeta = splitLinesPreservingNewlineMeta(newText);

  if (
    oldMeta.lines.length === newMeta.lines.length &&
    oldMeta.hasTrailingNewline === newMeta.hasTrailingNewline &&
    oldMeta.lines.every((line, idx) => line === newMeta.lines[idx])
  ) {
    return '';
  }

  const cleanPath = String(filePath || '.github/workflows/ci.yml').replace(/^\.?\//, '');
  const ops = computeLineOps(oldMeta.lines, newMeta.lines);
  const contextLines = 3;

  // Locate change op indices
  const changeIndices = [];
  for (let i = 0; i < ops.length; i += 1) {
    if (ops[i].type !== 'equal') changeIndices.push(i);
  }

  // Handle trailing-newline-only change
  if (changeIndices.length === 0) {
    if (oldMeta.lines.length === 0) return '';
    changeIndices.push(ops.length - 1);
  }

  // Group change ranges with 3 lines of surrounding context
  const hunks = [];
  for (const idx of changeIndices) {
    const start = Math.max(0, idx - contextLines);
    const end = Math.min(ops.length - 1, idx + contextLines);
    if (hunks.length > 0 && start <= hunks[hunks.length - 1].end + 1) {
      hunks[hunks.length - 1].end = Math.max(hunks[hunks.length - 1].end, end);
    } else {
      hunks.push({ start, end });
    }
  }

  const out = [`--- a/${cleanPath}`, `+++ b/${cleanPath}`];

  for (const hunk of hunks) {
    const slice = ops.slice(hunk.start, hunk.end + 1);
    let oldCount = 0;
    let newCount = 0;
    let firstOldIdx = null;
    let firstNewIdx = null;

    for (const op of slice) {
      if (op.type === 'equal') {
        if (firstOldIdx === null) firstOldIdx = op.oldIdx;
        if (firstNewIdx === null) firstNewIdx = op.newIdx;
        oldCount += 1;
        newCount += 1;
      } else if (op.type === 'delete') {
        if (firstOldIdx === null) firstOldIdx = op.oldIdx;
        oldCount += 1;
      } else if (op.type === 'insert') {
        if (firstNewIdx === null) firstNewIdx = op.newIdx;
        newCount += 1;
      }
    }

    const oldStart =
      oldCount === 0
        ? (slice[0]?.oldIdx ?? 0)
        : (firstOldIdx ?? 0) + 1;
    const newStart =
      newCount === 0
        ? (slice[0]?.newIdx ?? 0)
        : (firstNewIdx ?? 0) + 1;

    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);

    for (let k = 0; k < slice.length; k += 1) {
      const op = slice[k];
      if (op.type === 'equal') {
        out.push(` ${op.text}`);
        const isLastOld = op.oldIdx === oldMeta.lines.length - 1;
        const isLastNew = op.newIdx === newMeta.lines.length - 1;
        if (isLastOld && isLastNew && !oldMeta.hasTrailingNewline && !newMeta.hasTrailingNewline) {
          out.push('\\ No newline at end of file');
        }
      } else if (op.type === 'delete') {
        out.push(`-${op.text}`);
        if (op.oldIdx === oldMeta.lines.length - 1 && !oldMeta.hasTrailingNewline) {
          out.push('\\ No newline at end of file');
        }
      } else if (op.type === 'insert') {
        out.push(`+${op.text}`);
        if (op.newIdx === newMeta.lines.length - 1 && !newMeta.hasTrailingNewline) {
          out.push('\\ No newline at end of file');
        }
      }
    }
  }

  return out.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// 2. Patch Helper Utilities
// ---------------------------------------------------------------------------

function joinLines(lines, lineEnding, hasTrailingNewline, hasBom = false) {
  const joined = lines.join(lineEnding);
  if (lines.length === 0) return hasBom ? '\uFEFF' : '';
  const body = hasTrailingNewline ? joined + lineEnding : joined;
  return hasBom ? '\uFEFF' + body : body;
}

function splitToLines(text) {
  const hasBom = text.startsWith('\uFEFF');
  const cleaned = hasBom ? text.slice(1) : text;
  const lineEnding = cleaned.includes('\r\n') ? '\r\n' : '\n';
  const hasTrailingNewline = cleaned.endsWith('\n') || cleaned.endsWith('\r');
  let lines = cleaned.split(/\r\n|\n|\r/);
  if (hasTrailingNewline && lines.length > 0 && lines[lines.length - 1] === '') {
    lines = lines.slice(0, -1);
  }
  return { lines, lineEnding, hasTrailingNewline, hasBom };
}

function detectNodePackageManager(job) {
  const combined = job.steps.map((s) => `${s.uses}\n${s.run}`).join('\n');
  if (/\bpnpm\b|pnpm\/action-setup/i.test(combined)) return 'pnpm';
  if (/\byarn(?:\s+(?:install|test|build|run|lint|check)|$)/im.test(combined)) return 'yarn';
  return 'npm';
}

function chooseTimeoutMinutes(job) {
  const combined = [job.id, job.name, ...job.steps.map((s) => `${s.uses} ${s.run}`)].join('\n');
  if (
    job.stepCount >= 6 ||
    /\b(docker|build-push-action|cargo|e2e|playwright|cypress|deploy|release|compile)\b/i.test(
      combined
    )
  ) {
    return 20;
  }
  return 15;
}

const NPM_VALUE_FLAGS = new Set([
  '--prefix',
  '--registry',
  '--cache',
  '--loglevel',
  '--omit',
  '--include',
  '--only',
  '--workspace',
  '-w',
  '-C',
  '--userconfig',
  '--os',
  '--cpu',
]);

/**
 * Replace standalone `npm install` (with no positional package args or -g/--save flags)
 * with `npm ci` inside a shell command string while leaving comments & quotes untouched.
 */
function replaceBareNpmInstallInShellLine(shellText) {
  // Preserve leading indentation
  const leadingMatch = shellText.match(/^(\s*)/);
  const leading = leadingMatch ? leadingMatch[1] : '';
  const body = shellText.slice(leading.length);
  if (!body || body.startsWith('#')) return { text: shellText, changed: false };

  // Tokenize into segments separated by &&, ||, ; (outside quotes and before inline # comment)
  const parts = [];
  let cur = '';
  let inSingle = false;
  let inDouble = false;
  let commentTail = '';

  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (inSingle) {
      cur += ch;
      if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      cur += ch;
      if (ch === '\\' && i + 1 < body.length) {
        cur += body[i + 1];
        i += 1;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      cur += ch;
    } else if (ch === '"') {
      inDouble = true;
      cur += ch;
    } else if (ch === '#' && (i === 0 || /\s/.test(body[i - 1]))) {
      commentTail = body.slice(i);
      break;
    } else if (ch === ';') {
      parts.push({ kind: 'seg', value: cur });
      parts.push({ kind: 'sep', value: ';' });
      cur = '';
    } else if ((ch === '&' && body[i + 1] === '&') || (ch === '|' && body[i + 1] === '|')) {
      parts.push({ kind: 'seg', value: cur });
      parts.push({ kind: 'sep', value: body.slice(i, i + 2) });
      cur = '';
      i += 1;
    } else {
      cur += ch;
    }
  }
  if (cur !== '') parts.push({ kind: 'seg', value: cur });

  let anyChanged = false;
  const rebuilt = parts
    .map((p) => {
      if (p.kind !== 'seg') return p.value;
      const res = replaceSegmentNpmInstall(p.value);
      if (res.changed) anyChanged = true;
      return res.value;
    })
    .join('');

  if (!anyChanged) return { text: shellText, changed: false };
  return { text: leading + rebuilt + commentTail, changed: true };
}

function replaceSegmentNpmInstall(segment) {
  const lead = segment.match(/^(\s*)/)[1];
  const trail = segment.match(/(\s*)$/)[1];
  const core = segment.trim();
  if (!core || /^(?:echo|printf)\b/i.test(core)) {
    return { value: segment, changed: false };
  }

  const envMatch = core.match(
    /^((?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|[^\s]+)\s+)+)/
  );
  const envPrefix = envMatch ? envMatch[1] : '';
  const cmdPart = core.slice(envPrefix.length);

  const tokens = cmdPart.split(/\s+/).filter(Boolean);
  if (tokens.length < 2 || tokens[0] !== 'npm' || (tokens[1] !== 'install' && tokens[1] !== 'i')) {
    return { value: segment, changed: false };
  }

  for (let i = 2; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok === '--') break;
    if (
      tok === '-g' ||
      tok === '--global' ||
      tok === '-D' ||
      tok === '--save-dev' ||
      tok === '-S' ||
      tok === '--save'
    ) {
      return { value: segment, changed: false };
    }
    if (tok.startsWith('-')) {
      if (NPM_VALUE_FLAGS.has(tok) && i + 1 < tokens.length && !tokens[i + 1].startsWith('-')) {
        i += 1;
      }
      continue;
    }
    return { value: segment, changed: false };
  }

  const replacedCmd = cmdPart.replace(/^npm(\s+)(?:install|i)\b/, 'npm$1ci');
  return { value: lead + envPrefix + replacedCmd + trail, changed: true };
}

// ---------------------------------------------------------------------------
// 3. Individual Auto-Fix Passes (Idempotent, AST-Guided)
// ---------------------------------------------------------------------------

/**
 * Pass 1: AD017 — Upgrade legacy Action majors on `uses:` lines.
 */
function applyPassAD017(yamlText, appliedFixes) {
  const parsed = parseWorkflowYaml(yamlText);
  if (!parsed.ok) return yamlText;

  const { lines, lineEnding, hasTrailingNewline, hasBom } = splitToLines(yamlText);
  const upgrades = [
    { re: /(\bactions\/checkout)@v(?:2|3)(?:\.[\w.-]+)?(?=\s|$|['"#])/i, target: '$1@v4', label: 'actions/checkout@v4' },
    { re: /(\bactions\/setup-node)@v(?:2|3)(?:\.[\w.-]+)?(?=\s|$|['"#])/i, target: '$1@v4', label: 'actions/setup-node@v4' },
    { re: /(\bactions\/setup-python)@v(?:2|3|4)(?:\.[\w.-]+)?(?=\s|$|['"#])/i, target: '$1@v5', label: 'actions/setup-python@v5' },
    { re: /(\bactions\/cache(?:\/(?:restore|save))?)@v(?:2|3)(?:\.[\w.-]+)?(?=\s|$|['"#])/i, target: '$1@v4', label: 'actions/cache@v4' },
  ];

  const upgradedLabels = new Set();
  let count = 0;

  for (const job of parsed.jobs) {
    for (const step of job.steps) {
      if (!step.uses) continue;
      const lineIdx = step.usesLine - 1;
      if (lineIdx < 0 || lineIdx >= lines.length) continue;
      let line = lines[lineIdx];
      for (const u of upgrades) {
        if (u.re.test(line)) {
          line = line.replace(u.re, u.target);
          upgradedLabels.add(u.label);
          count += 1;
          break;
        }
      }
      lines[lineIdx] = line;
    }
  }

  if (count > 0) {
    const listStr = Array.from(upgradedLabels).join(', ');
    appliedFixes.push({
      ruleId: 'AD017',
      descriptionEn: `Upgraded ${count} legacy Action reference(s) to current major versions (${listStr}).`,
      descriptionZh: `将 ${count} 处过时的旧版 Action 升级至最新主版本（${listStr}）。`,
    });
    return joinLines(lines, lineEnding, hasTrailingNewline, hasBom);
  }
  return yamlText;
}

/**
 * Pass 2: AD008 — Replace standalone `npm install` with `npm ci`.
 */
function applyPassAD008(yamlText, appliedFixes) {
  const parsed = parseWorkflowYaml(yamlText);
  if (!parsed.ok) return yamlText;

  const { lines, lineEnding, hasTrailingNewline, hasBom } = splitToLines(yamlText);
  let replacedCount = 0;

  for (const job of parsed.jobs) {
    for (const step of job.steps) {
      if (!step.run) continue;

      if (step.runIsBlock) {
        // Multi-line block scalar: iterate body lines from runLine + 1 to runEndLine
        for (let ln = step.runLine + 1; ln <= step.runEndLine; ln += 1) {
          const idx = ln - 1;
          if (idx < 0 || idx >= lines.length) continue;
          const res = replaceBareNpmInstallInShellLine(lines[idx]);
          if (res.changed) {
            lines[idx] = res.text;
            replacedCount += 1;
          }
        }
      } else {
        // Inline `run: ...` (possibly quoted)
        const idx = step.runLine - 1;
        if (idx < 0 || idx >= lines.length) continue;
        const line = lines[idx];
        const m = line.match(/^(\s*(?:-\s+)?['"]?run['"]?\s*:\s*)(.*)$/);
        if (!m) continue;
        const prefix = m[1];
        const rawVal = m[2];

        // Handle quoted single-line run
        const quotedSingle = rawVal.match(/^'([^']*)'(\s*#.*)?$/);
        const quotedDouble = rawVal.match(/^"([^"]*)"(\s*#.*)?$/);
        if (quotedSingle) {
          const res = replaceBareNpmInstallInShellLine(quotedSingle[1]);
          if (res.changed) {
            lines[idx] = `${prefix}'${res.text}'${quotedSingle[2] || ''}`;
            replacedCount += 1;
          }
        } else if (quotedDouble) {
          const res = replaceBareNpmInstallInShellLine(quotedDouble[1]);
          if (res.changed) {
            lines[idx] = `${prefix}"${res.text}"${quotedDouble[2] || ''}`;
            replacedCount += 1;
          }
        } else {
          const res = replaceBareNpmInstallInShellLine(rawVal);
          if (res.changed) {
            lines[idx] = prefix + res.text;
            replacedCount += 1;
          }
        }
      }
    }
  }

  if (replacedCount > 0) {
    appliedFixes.push({
      ruleId: 'AD008',
      descriptionEn: `Replaced ${replacedCount} standalone \`npm install\` command(s) with deterministic \`npm ci\`.`,
      descriptionZh: `将 ${replacedCount} 处独立 \`npm install\` 命令精准替换为 \`npm ci\`。`,
    });
    return joinLines(lines, lineEnding, hasTrailingNewline, hasBom);
  }
  return yamlText;
}

/**
 * Pass 3: AD005 & AD006 — Inject `cache:` into `actions/setup-node` and `actions/setup-python`.
 */
function applyPassAD005AndAD006(yamlText, neededRules, appliedFixes) {
  const parsed = parseWorkflowYaml(yamlText);
  if (!parsed.ok) return yamlText;

  const { lines, lineEnding, hasTrailingNewline, hasBom } = splitToLines(yamlText);
  const insertions = []; // { afterIdx, newLines, replaceIdx, replaceLine, ruleId, cacheValue, jobId }

  for (const job of parsed.jobs) {
    const hasManualNodeCache = job.steps.some(
      (s) =>
        s.uses.toLowerCase().startsWith('actions/cache') &&
        /npm|yarn|pnpm|node_modules/i.test(JSON.stringify(s.withObj || {}))
    );
    const hasManualPythonCache = job.steps.some(
      (s) =>
        s.uses.toLowerCase().startsWith('actions/cache') &&
        /pip|poetry|pipenv|uv|venv/i.test(JSON.stringify(s.withObj || {}))
    );

    for (const step of job.steps) {
      const usesLower = step.uses.toLowerCase();
      let ruleId = null;
      let cacheValue = null;

      if (neededRules.has('AD005') && usesLower.startsWith('actions/setup-node@')) {
        const cur = step.withObj?.cache;
        const hasCache = cur !== undefined && cur !== null && cur !== false && String(cur).trim() !== '';
        if (!hasCache && !hasManualNodeCache) {
          ruleId = 'AD005';
          cacheValue = detectNodePackageManager(job);
        }
      } else if (neededRules.has('AD006') && usesLower.startsWith('actions/setup-python@')) {
        const cur = step.withObj?.cache;
        const hasCache = cur !== undefined && cur !== null && cur !== false && String(cur).trim() !== '';
        if (!hasCache && !hasManualPythonCache) {
          ruleId = 'AD006';
          cacheValue = 'pip';
        }
      }

      if (!ruleId) continue;

      if (step.withEntry) {
        const wNode = step.withEntry.node;
        const existingCacheEntry =
          wNode.type === 'map' && wNode.entries ? wNode.entries.get('cache') : null;

        if (wNode.isFlow) {
          // Inline `with: { node-version: 20 }`
          const lineIdx = step.withEntry.keyLine - 1;
          const orig = lines[lineIdx];
          if (/\bcache\s*:/i.test(orig)) {
            const updated = orig.replace(
              /(\b['"]?cache['"]?\s*:\s*)(?:false|''|""|null|~)/i,
              `$1'${cacheValue}'`
            );
            insertions.push({
              kind: 'replace',
              idx: lineIdx,
              newLine: updated,
              ruleId,
              cacheValue,
              jobId: job.id,
            });
          } else {
            const closeBrace = orig.lastIndexOf('}');
            if (closeBrace !== -1) {
              const before = orig.slice(0, closeBrace).trimEnd();
              const isEmptyObj = before.endsWith('{');
              const sep = isEmptyObj ? ' ' : ', ';
              const updated = `${before}${sep}cache: '${cacheValue}' ${orig.slice(closeBrace)}`;
              insertions.push({
                kind: 'replace',
                idx: lineIdx,
                newLine: updated,
                ruleId,
                cacheValue,
                jobId: job.id,
              });
            }
          }
        } else if (existingCacheEntry) {
          // Replace existing falsy/empty `cache:` line in-place to avoid duplicate YAML key
          const lineIdx = existingCacheEntry.keyLine - 1;
          const pad = ' '.repeat(existingCacheEntry.keyIndent);
          insertions.push({
            kind: 'replace',
            idx: lineIdx,
            newLine: `${pad}cache: '${cacheValue}'`,
            ruleId,
            cacheValue,
            jobId: job.id,
          });
        } else {
          // Standard block `with:` mapping
          let childIndent = step.withEntry.keyIndent + 2;
          if (wNode.type === 'map' && wNode.entries && wNode.entries.size > 0) {
            const firstChild = wNode.entries.values().next().value;
            if (firstChild) childIndent = firstChild.keyIndent;
          }
          const pad = ' '.repeat(childIndent);
          insertions.push({
            kind: 'insertAfter',
            idx: step.withEntry.lastContentLine - 1,
            newLines: [`${pad}cache: '${cacheValue}'`],
            ruleId,
            cacheValue,
            jobId: job.id,
          });
        }
      } else {
        // Step has no `with:` block yet -> insert `with:` right after `uses:` line
        const propPad = ' '.repeat(step.propIndent);
        const childPad = ' '.repeat(step.propIndent + 2);
        insertions.push({
          kind: 'insertAfter',
          idx: step.usesLine - 1,
          newLines: [`${propPad}with:`, `${childPad}cache: '${cacheValue}'`],
          ruleId,
          cacheValue,
          jobId: job.id,
        });
      }
    }
  }

  if (insertions.length === 0) return yamlText;

  // Apply bottom-up so indices remain exact
  insertions.sort((a, b) => b.idx - a.idx);
  const nodeCaches = [];
  let pyCount = 0;

  for (const edit of insertions) {
    if (edit.kind === 'replace') {
      lines[edit.idx] = edit.newLine;
    } else {
      lines.splice(edit.idx + 1, 0, ...edit.newLines);
    }
    if (edit.ruleId === 'AD005') nodeCaches.push(edit.cacheValue);
    if (edit.ruleId === 'AD006') pyCount += 1;
  }

  if (nodeCaches.length > 0) {
    const uniquePm = Array.from(new Set(nodeCaches)).join('/');
    appliedFixes.push({
      ruleId: 'AD005',
      descriptionEn: `Injected \`cache: '${uniquePm}'\` into ${nodeCaches.length} \`actions/setup-node\` step(s).`,
      descriptionZh: `为 ${nodeCaches.length} 处 \`actions/setup-node\` 步骤注入 \`cache: '${uniquePm}'\` 依赖缓存。`,
    });
  }
  if (pyCount > 0) {
    appliedFixes.push({
      ruleId: 'AD006',
      descriptionEn: `Injected \`cache: 'pip'\` into ${pyCount} \`actions/setup-python\` step(s).`,
      descriptionZh: `为 ${pyCount} 处 \`actions/setup-python\` 步骤注入 \`cache: 'pip'\` 依赖缓存。`,
    });
  }

  return joinLines(lines, lineEnding, hasTrailingNewline, hasBom);
}

/**
 * Pass 4: AD001 — Inject `timeout-minutes` for every job missing it.
 */
function applyPassAD001(yamlText, appliedFixes) {
  const parsed = parseWorkflowYaml(yamlText);
  if (!parsed.ok) return yamlText;

  const { lines, lineEnding, hasTrailingNewline, hasBom } = splitToLines(yamlText);
  const insertions = [];

  for (const job of parsed.jobs) {
    const isReusableCaller = Boolean(job.uses && !job.runsOnLine && job.stepCount === 0);
    if (isReusableCaller || job.timeoutMinutes !== null) continue;

    const timeout = chooseTimeoutMinutes(job);
    const pad = ' '.repeat(job.propIndent);
    const anchorLine = job.runsOnEndLine || job.line;
    insertions.push({
      idx: anchorLine - 1,
      newLine: `${pad}timeout-minutes: ${timeout}`,
      jobId: job.id,
      timeout,
    });
  }

  if (insertions.length === 0) return yamlText;

  insertions.sort((a, b) => b.idx - a.idx);
  for (const ins of insertions) {
    lines.splice(ins.idx + 1, 0, ins.newLine);
  }

  const summary = insertions
    .slice()
    .reverse()
    .map((x) => `${x.jobId}=${x.timeout}m`)
    .join(', ');
  appliedFixes.push({
    ruleId: 'AD001',
    descriptionEn: `Added \`timeout-minutes\` guard to ${insertions.length} job(s) (${summary}).`,
    descriptionZh: `为 ${insertions.length} 个缺失超时上限的 Job 注入 \`timeout-minutes\`（${summary}）。`,
  });

  return joinLines(lines, lineEnding, hasTrailingNewline, hasBom);
}

/**
 * Pass 5: AD013 — Fix duplicate `push` + `pull_request` triggers and add docs `paths-ignore`.
 */
function applyPassAD013(yamlText, hadAD011, appliedFixes) {
  const parsed = parseWorkflowYaml(yamlText);
  if (!parsed.ok || !parsed.onEntry) return yamlText;

  const hasPush = parsed.triggers.includes('push');
  const hasPr = parsed.triggers.includes('pull_request');
  if (!hasPush || !hasPr) return yamlText;

  const { lines, lineEnding, hasTrailingNewline, hasBom } = splitToLines(yamlText);
  const onEntry = parsed.onEntry;
  const onNode = onEntry.node;

  // Case A: Sequence `on: [push, pull_request]` or block `- push\n- pull_request`, or simple flow map
  if (onNode.type === 'seq' || (onNode.isFlow && onNode.type === 'map')) {
    const rawKey = onEntry.rawKey || 'on';
    const basePad = ' '.repeat(onEntry.keyIndent);
    const l1 = ' '.repeat(onEntry.keyIndent + 2);
    const l2 = ' '.repeat(onEntry.keyIndent + 4);
    const l3 = ' '.repeat(onEntry.keyIndent + 6);

    const extraTriggers = parsed.triggers.filter((t) => t !== 'push' && t !== 'pull_request');
    const replacement = [
      `${basePad}${rawKey}:`,
      `${l1}push:`,
      `${l2}branches: [main]`,
      `${l2}paths-ignore:`,
      `${l3}- '**/*.md'`,
      `${l3}- 'docs/**'`,
      `${l1}pull_request:`,
      `${l2}paths-ignore:`,
      `${l3}- '**/*.md'`,
      `${l3}- 'docs/**'`,
    ];
    for (const extra of extraTriggers) {
      replacement.push(`${l1}${extra}:`);
    }

    const startIdx = onEntry.keyLine - 1;
    const removeCount = onEntry.lastContentLine - onEntry.keyLine + 1;
    lines.splice(startIdx, removeCount, ...replacement);

    appliedFixes.push({
      ruleId: 'AD013',
      descriptionEn:
        "Rewrote `on: [push, pull_request]` to restrict `push` to `branches: [main]` and added `paths-ignore` for docs.",
      descriptionZh:
        "将 `on: [push, pull_request]` 重写为 `push` 限定主分支 `branches: [main]` 并附带文档 `paths-ignore`。",
    });
    if (hadAD011) {
      appliedFixes.push({
        ruleId: 'AD011',
        descriptionEn: "Added `paths-ignore: ['**/*.md', 'docs/**']` on `push` and `pull_request`.",
        descriptionZh: "顺带为 `push` 与 `pull_request` 补充文档 `paths-ignore` 过滤。",
      });
    }
    return joinLines(lines, lineEnding, hasTrailingNewline, hasBom);
  }

  // Case B: Multi-line `on:` mapping where `push` is unbounded
  if (onNode.type === 'map' && onNode.entries) {
    const pushDetail = parsed.triggerDetails.push;
    const prDetail = parsed.triggerDetails.pull_request;
    if (!pushDetail || !pushDetail.entry) return yamlText;

    const edits = []; // bottom-up edits

    const pushEntry = pushDetail.entry;
    const pushChildPad = ' '.repeat(pushEntry.keyIndent + 2);
    const pushListPad = ' '.repeat(pushEntry.keyIndent + 4);
    const pushNeedsBranches =
      !pushDetail.branches ||
      pushDetail.branches.length === 0 ||
      pushDetail.branches.every((b) => b === '*' || b === '**' || b === '**/*');
    const pushNeedsPathsIgnore =
      (!pushDetail.pathsIgnore || pushDetail.pathsIgnore.length === 0) &&
      (!pushDetail.paths || pushDetail.paths.length === 0);

    // Handle explicit wildcard `branches: ['*']` under push
    const pushBranchesEntry =
      pushEntry.node.type === 'map' && pushEntry.node.entries
        ? pushEntry.node.entries.get('branches')
        : null;

    if (pushNeedsBranches && pushBranchesEntry) {
      edits.push({
        kind: 'replaceRange',
        startIdx: pushBranchesEntry.keyLine - 1,
        count: pushBranchesEntry.lastContentLine - pushBranchesEntry.keyLine + 1,
        newLines: [`${pushChildPad}branches: [main]`],
      });
    }

    const pushAddLines = [];
    if (pushNeedsBranches && !pushBranchesEntry) {
      pushAddLines.push(`${pushChildPad}branches: [main]`);
    }
    if (pushNeedsPathsIgnore) {
      pushAddLines.push(
        `${pushChildPad}paths-ignore:`,
        `${pushListPad}- '**/*.md'`,
        `${pushListPad}- 'docs/**'`
      );
    }
    if (pushAddLines.length > 0) {
      edits.push({
        kind: 'insertAfter',
        idx: pushEntry.lastContentLine - 1,
        newLines: pushAddLines,
      });
    }

    // Also add paths-ignore to pull_request if missing so AD011 is cleanly resolved too
    let addedPrPathsIgnore = false;
    if (
      prDetail &&
      prDetail.entry &&
      (!prDetail.pathsIgnore || prDetail.pathsIgnore.length === 0) &&
      (!prDetail.paths || prDetail.paths.length === 0)
    ) {
      const prChildPad = ' '.repeat(prDetail.entry.keyIndent + 2);
      const prListPad = ' '.repeat(prDetail.entry.keyIndent + 4);
      edits.push({
        kind: 'insertAfter',
        idx: prDetail.entry.lastContentLine - 1,
        newLines: [
          `${prChildPad}paths-ignore:`,
          `${prListPad}- '**/*.md'`,
          `${prListPad}- 'docs/**'`,
        ],
      });
      addedPrPathsIgnore = true;
    }

    if (edits.length === 0) return yamlText;

    // Sort bottom-up carefully
    edits.sort((a, b) => {
      const aPos = a.kind === 'replaceRange' ? a.startIdx : a.idx;
      const bPos = b.kind === 'replaceRange' ? b.startIdx : b.idx;
      return bPos - aPos;
    });

    for (const e of edits) {
      if (e.kind === 'replaceRange') {
        lines.splice(e.startIdx, e.count, ...e.newLines);
      } else {
        lines.splice(e.idx + 1, 0, ...e.newLines);
      }
    }

    appliedFixes.push({
      ruleId: 'AD013',
      descriptionEn:
        'Restricted `on.push` to `branches: [main]` to eliminate duplicate CI runs on PR commits.',
      descriptionZh:
        '为 `on.push` 添加 `branches: [main]` 限定，消除 PR 提交触发两遍 CI 的重复计费。',
    });
    if (hadAD011 && (pushNeedsPathsIgnore || addedPrPathsIgnore)) {
      appliedFixes.push({
        ruleId: 'AD011',
        descriptionEn: "Added `paths-ignore: ['**/*.md', 'docs/**']` on `push` and `pull_request`.",
        descriptionZh: "顺带为 `push` 与 `pull_request` 补充文档 `paths-ignore` 过滤。",
      });
    }
    return joinLines(lines, lineEnding, hasTrailingNewline, hasBom);
  }

  return yamlText;
}

/**
 * Find clean 0-based insertion index for top-level blocks (`permissions`, `concurrency`)
 * right after `on:` (or before `jobs:`).
 */
function findTopLevelInsertIdx(parsed, lines) {
  if (parsed.onEntry) {
    return parsed.onEntry.lastContentLine; // 0-based index immediately after on block
  }
  if (parsed.jobsEntry) {
    return Math.max(0, parsed.jobsEntry.keyLine - 1);
  }
  if (parsed.nameLine) {
    return parsed.nameLine;
  }
  // Skip leading comments / `---`
  let idx = 0;
  while (idx < lines.length && (lines[idx].trim() === '' || lines[idx].trim().startsWith('#') || lines[idx].trim() === '---')) {
    idx += 1;
  }
  return idx;
}

function insertTopLevelBlock(lines, insertIdx, blockLines) {
  const toInsert = [];
  if (insertIdx > 0 && lines[insertIdx - 1].trim() !== '') {
    toInsert.push('');
  }
  toInsert.push(...blockLines);
  if (insertIdx < lines.length && lines[insertIdx].trim() !== '') {
    toInsert.push('');
  }
  lines.splice(insertIdx, 0, ...toInsert);
}

/**
 * Pass 6: AD002 — Inject or update top-level `concurrency:` with `cancel-in-progress: true`.
 */
function applyPassAD002(yamlText, appliedFixes) {
  const parsed = parseWorkflowYaml(yamlText);
  if (!parsed.ok) return yamlText;

  const { lines, lineEnding, hasTrailingNewline, hasBom } = splitToLines(yamlText);

  if (parsed.concurrency) {
    if (parsed.concurrency.cancelInProgress) return yamlText;

    const c = parsed.concurrency;
    const basePad = ' '.repeat(c.indent);
    const childPad = ' '.repeat(c.indent + 2);

    if (c.kind === 'scalar' || c.kind === 'flow' || c.kind === 'empty') {
      const groupExpr = c.group || '${{ github.workflow }}-${{ github.ref }}';
      const replacement = [
        `${basePad}concurrency:`,
        `${childPad}group: ${groupExpr}`,
        `${childPad}cancel-in-progress: true`,
      ];
      const startIdx = c.line - 1;
      const count = c.lastContentLine - c.line + 1;
      lines.splice(startIdx, count, ...replacement);
    } else if (c.cancelInProgressLine) {
      // Update existing `cancel-in-progress: false` -> `true`
      const idx = c.cancelInProgressLine - 1;
      lines[idx] = lines[idx].replace(
        /^(\s*['"]?cancel-in-progress['"]?\s*:\s*)([^#\s]+)(.*)$/,
        '$1true$3'
      );
    } else {
      lines.splice(c.lastContentLine, 0, `${childPad}cancel-in-progress: true`);
    }

    appliedFixes.push({
      ruleId: 'AD002',
      descriptionEn: 'Enabled `cancel-in-progress: true` in top-level `concurrency` block.',
      descriptionZh: '在顶部 `concurrency` 块中开启 `cancel-in-progress: true`。',
    });
    return joinLines(lines, lineEnding, hasTrailingNewline, hasBom);
  }

  const insertIdx = findTopLevelInsertIdx(parsed, lines);
  insertTopLevelBlock(lines, insertIdx, [
    'concurrency:',
    '  group: ${{ github.workflow }}-${{ github.ref }}',
    '  cancel-in-progress: true',
  ]);

  appliedFixes.push({
    ruleId: 'AD002',
    descriptionEn:
      'Injected top-level `concurrency` group with `cancel-in-progress: true` to auto-cancel stale runs.',
    descriptionZh:
      '在顶部注入标准 `concurrency`（`cancel-in-progress: true`），自动取消过期的重复构建。',
  });
  return joinLines(lines, lineEnding, hasTrailingNewline, hasBom);
}

/**
 * Pass 7: AD015 — Inject top-level `permissions: { contents: read }`.
 */
function applyPassAD015(yamlText, appliedFixes) {
  const parsed = parseWorkflowYaml(yamlText);
  if (!parsed.ok) return yamlText;
  if (parsed.hasTopPermissions) return yamlText;

  const { lines, lineEnding, hasTrailingNewline, hasBom } = splitToLines(yamlText);
  const insertIdx = findTopLevelInsertIdx(parsed, lines);

  insertTopLevelBlock(lines, insertIdx, ['permissions:', '  contents: read']);

  appliedFixes.push({
    ruleId: 'AD015',
    descriptionEn: 'Injected top-level least-privilege `permissions: { contents: read }`.',
    descriptionZh: '在顶部注入最小权限声明 `permissions: { contents: read }`。',
  });
  return joinLines(lines, lineEnding, hasTrailingNewline, hasBom);
}

// ---------------------------------------------------------------------------
// 4. Main Patch Generator Entry Point
// ---------------------------------------------------------------------------

/**
 * Generate a minimal, valid, idempotent patched YAML and Unified Diff
 * for all safe auto-fixable findings (AD001, AD002, AD005, AD006, AD008, AD013, AD015, AD017).
 */
export function generateWorkflowPatch(
  rawYaml,
  auditResult,
  { path = '.github/workflows/ci.yml' } = {}
) {
  if (typeof rawYaml !== 'string' || rawYaml.trim() === '') {
    return {
      patchedYaml: typeof rawYaml === 'string' ? rawYaml : '',
      unifiedDiff: '',
      appliedFixes: [],
      changed: false,
    };
  }

  const effectiveAudit =
    auditResult && Array.isArray(auditResult.findings)
      ? auditResult
      : auditWorkflowYaml(rawYaml, { path });

  const presentRules = new Set(effectiveAudit.findings.map((f) => f.ruleId));
  if (presentRules.size === 0) {
    return {
      patchedYaml: rawYaml,
      unifiedDiff: '',
      appliedFixes: [],
      changed: false,
    };
  }

  const appliedFixes = [];
  let current = rawYaml;

  // Execute passes in strict non-interfering order; each pass re-parses cleanly.
  if (presentRules.has('AD017')) {
    current = applyPassAD017(current, appliedFixes);
  }
  if (presentRules.has('AD008')) {
    current = applyPassAD008(current, appliedFixes);
  }
  if (presentRules.has('AD005') || presentRules.has('AD006')) {
    current = applyPassAD005AndAD006(current, presentRules, appliedFixes);
  }
  if (presentRules.has('AD001')) {
    current = applyPassAD001(current, appliedFixes);
  }
  if (presentRules.has('AD013')) {
    current = applyPassAD013(current, presentRules.has('AD011'), appliedFixes);
  }
  if (presentRules.has('AD002')) {
    current = applyPassAD002(current, appliedFixes);
  }
  if (presentRules.has('AD015')) {
    current = applyPassAD015(current, appliedFixes);
  }

  const changed = current !== rawYaml;
  const unifiedDiff = changed ? createUnifiedDiff(rawYaml, current, path) : '';

  return {
    patchedYaml: current,
    unifiedDiff,
    appliedFixes,
    changed,
  };
}
