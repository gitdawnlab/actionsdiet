/**
 * ActionsDiet v1.1.0 — GitHub Actions YAML Workflow Auditor
 * Zero external dependencies, pure Node.js ESM.
 *
 * Exports:
 *   - RULES (18 audit rules: AD001..AD018)
 *   - parseWorkflowYaml(rawYaml)
 *   - auditWorkflowYaml(rawYaml, options)
 */

// ---------------------------------------------------------------------------
// 1. Rule Catalog (AD001 - AD018)
// ---------------------------------------------------------------------------

export const RULES = Object.freeze([
  {
    id: 'AD001',
    severity: 'critical',
    category: 'cost',
    titleEn: 'Job missing timeout-minutes limit',
    titleZh: 'Job 缺失 timeout-minutes 超时上限',
  },
  {
    id: 'AD002',
    severity: 'high',
    category: 'cost',
    titleEn: 'Missing concurrency with cancel-in-progress: true',
    titleZh: '缺失 concurrency 自动取消重复构建配置',
  },
  {
    id: 'AD003',
    severity: 'high',
    category: 'cost',
    titleEn: 'Expensive macOS runner used on non-Apple job',
    titleZh: '非 Apple 构建任务误用高价 macOS Runner',
  },
  {
    id: 'AD004',
    severity: 'medium',
    category: 'cost',
    titleEn: 'Windows runner used on cross-platform job',
    titleZh: '纯跨平台任务误用 Windows Runner',
  },
  {
    id: 'AD005',
    severity: 'high',
    category: 'speed',
    titleEn: 'actions/setup-node missing dependency cache',
    titleZh: 'actions/setup-node 未配置依赖缓存',
  },
  {
    id: 'AD006',
    severity: 'high',
    category: 'speed',
    titleEn: 'actions/setup-python missing dependency cache',
    titleZh: 'actions/setup-python 未配置依赖缓存',
  },
  {
    id: 'AD007',
    severity: 'medium',
    category: 'speed',
    titleEn: 'Go or Rust build missing dependency cache',
    titleZh: 'Go / Rust 构建未启用依赖缓存',
  },
  {
    id: 'AD008',
    severity: 'medium',
    category: 'speed',
    titleEn: 'Using npm install instead of npm ci',
    titleZh: 'CI 中使用 npm install 而非 npm ci',
  },
  {
    id: 'AD009',
    severity: 'high',
    category: 'cost',
    titleEn: 'Large unbounded strategy.matrix combination count',
    titleZh: '大型 strategy.matrix 组合爆炸风险',
  },
  {
    id: 'AD010',
    severity: 'high',
    category: 'cost',
    titleEn: 'Micro-job split anti-pattern incurs per-minute rounding tax',
    titleZh: '微 Job 拆分反模式触发整分钟向上取整税',
  },
  {
    id: 'AD011',
    severity: 'medium',
    category: 'cost',
    titleEn: 'Workflow missing paths-ignore for documentation changes',
    titleZh: '工作流缺失文档改动 paths-ignore 过滤',
  },
  {
    id: 'AD012',
    severity: 'low',
    category: 'speed',
    titleEn: 'actions/checkout using full git history (fetch-depth: 0)',
    titleZh: 'actions/checkout 使用 fetch-depth: 0 全历史拉取',
  },
  {
    id: 'AD013',
    severity: 'critical',
    category: 'cost',
    titleEn: 'Duplicate CI runs from unbounded push + pull_request triggers',
    titleZh: 'push 与 pull_request 双重触发导致每个 PR 跑两遍 CI',
  },
  {
    id: 'AD014',
    severity: 'medium',
    category: 'speed',
    titleEn: 'Docker build missing GitHub Actions layer cache',
    titleZh: 'Docker 构建未启用 GHA 分层缓存',
  },
  {
    id: 'AD015',
    severity: 'medium',
    category: 'safety',
    titleEn: 'Missing explicit top-level or job-level permissions block',
    titleZh: '缺失显式最小权限 permissions 声明',
  },
  {
    id: 'AD016',
    severity: 'medium',
    category: 'safety',
    titleEn: 'Third-party Action pinned to mutable @main or @master branch',
    titleZh: '第三方 Action 绑定到易变分支 @main 或 @master',
  },
  {
    id: 'AD017',
    severity: 'low',
    category: 'speed',
    titleEn: 'Deprecated legacy Action major version',
    titleZh: '使用了过时的旧版 Action 主版本',
  },
  {
    id: 'AD018',
    severity: 'high',
    category: 'cost',
    titleEn: 'High-frequency schedule cron burning CI minutes 24/7',
    titleZh: '高频 schedule 定时任务全天候空转烧钱',
  },
]);

const RULE_BY_ID = Object.freeze(
  Object.fromEntries(RULES.map((rule) => [rule.id, rule]))
);

const SEVERITY_RANK = Object.freeze({
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
});

const SCORE_DEDUCTION = Object.freeze({
  critical: 18,
  high: 10,
  medium: 5,
  low: 2,
});

// GitHub-hosted standard runner per-minute USD rates
const RUNNER_RATE_USD = Object.freeze({
  linux: 0.006,
  windows: 0.01,
  macos: 0.062,
  selfHosted: 0,
});

// ---------------------------------------------------------------------------
// 2. Resilient Line-Aware YAML Parser (GitHub Actions Subset)
// ---------------------------------------------------------------------------

function roundUsd(value) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value * 100) / 100;
}

function normalizeLeadingTabs(line, warnings, lineNum) {
  if (!line.startsWith('\t')) return line;
  let i = 0;
  while (i < line.length && (line[i] === '\t' || line[i] === ' ')) i += 1;
  const prefix = line.slice(0, i).replace(/\t/g, '  ');
  warnings.push(`Line ${lineNum}: converted leading tab indentation to spaces`);
  return prefix + line.slice(i);
}

function getIndent(line) {
  let i = 0;
  while (i < line.length && line[i] === ' ') i += 1;
  return i;
}

/**
 * Strip YAML inline comment (` # ...`) outside single/double quotes.
 */
function stripInlineComment(text) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inSingle) {
      if (ch === "'") {
        if (text[i + 1] === "'") {
          i += 1;
        } else {
          inSingle = false;
        }
      }
      continue;
    }
    if (inDouble) {
      if (ch === '\\') {
        i += 1;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (ch === "'") {
      inSingle = true;
    } else if (ch === '"') {
      inDouble = true;
    } else if (ch === '#' && (i === 0 || text[i - 1] === ' ' || text[i - 1] === '\t')) {
      return text.slice(0, i).trimEnd();
    }
  }
  return text.trimEnd();
}

function unquoteKey(rawKey) {
  const s = rawKey.trim();
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    return s
      .slice(1, -1)
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\');
  }
  return s;
}

/**
 * Split a YAML mapping line into { key, rawKey, rest } or null if not a key-value pair.
 */
function splitKeyValue(trimmedLine) {
  if (!trimmedLine || trimmedLine.startsWith('#')) return null;

  let inSingle = false;
  let inDouble = false;
  let bracketDepth = 0;
  let braceDepth = 0;

  for (let i = 0; i < trimmedLine.length; i += 1) {
    const ch = trimmedLine[i];
    if (inSingle) {
      if (ch === "'") {
        if (trimmedLine[i + 1] === "'") i += 1;
        else inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      if (ch === '\\') i += 1;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
    } else if (ch === '"') {
      inDouble = true;
    } else if (ch === '[') {
      bracketDepth += 1;
    } else if (ch === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
    } else if (ch === '{') {
      braceDepth += 1;
    } else if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
    } else if (
      ch === ':' &&
      bracketDepth === 0 &&
      braceDepth === 0 &&
      (i === trimmedLine.length - 1 ||
        trimmedLine[i + 1] === ' ' ||
        trimmedLine[i + 1] === '\t')
    ) {
      const rawKey = trimmedLine.slice(0, i).trim();
      if (!rawKey) return null;
      const key = unquoteKey(rawKey);
      const rest = trimmedLine.slice(i + 1).trim();
      return { key, rawKey, rest };
    }
  }
  return null;
}

function isSequenceMarker(trimmed) {
  return trimmed === '-' || trimmed.startsWith('- ') || trimmed.startsWith('-\t');
}

function parseScalar(raw) {
  const s = raw.trim();
  if (s === '' || s === 'null' || s === '~' || s === 'NULL' || s === 'Null') {
    return null;
  }
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    return s
      .slice(1, -1)
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\r')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\');
  }
  if (s === 'true' || s === 'True' || s === 'TRUE') return true;
  if (s === 'false' || s === 'False' || s === 'FALSE') return false;
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s)) {
    const num = Number(s);
    if (Number.isFinite(num)) return num;
  }
  return s;
}

function checkFlowBalance(str) {
  let inSingle = false;
  let inDouble = false;
  let sq = 0;
  let br = 0;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (inSingle) {
      if (ch === "'") {
        if (str[i + 1] === "'") i += 1;
        else inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      if (ch === '\\') i += 1;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    else if (ch === '[') sq += 1;
    else if (ch === ']') sq -= 1;
    else if (ch === '{') br += 1;
    else if (ch === '}') br -= 1;
  }
  return sq <= 0 && br <= 0 && !inSingle && !inDouble;
}

function splitTopLevelCommas(inner) {
  const parts = [];
  let start = 0;
  let inSingle = false;
  let inDouble = false;
  let sq = 0;
  let br = 0;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (inSingle) {
      if (ch === "'") {
        if (inner[i + 1] === "'") i += 1;
        else inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      if (ch === '\\') i += 1;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    else if (ch === '[') sq += 1;
    else if (ch === ']') sq = Math.max(0, sq - 1);
    else if (ch === '{') br += 1;
    else if (ch === '}') br = Math.max(0, br - 1);
    else if (ch === ',' && sq === 0 && br === 0) {
      parts.push(inner.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(inner.slice(start));
  return parts;
}

function parseFlowValue(text) {
  const s = text.trim();
  if (!s) return null;
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return [];
    const items = [];
    for (const part of splitTopLevelCommas(inner)) {
      const p = part.trim();
      if (p !== '') items.push(parseFlowValue(p));
    }
    return items;
  }
  if (s.startsWith('{') && s.endsWith('}')) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return {};
    const obj = {};
    for (const part of splitTopLevelCommas(inner)) {
      const p = part.trim();
      if (!p) continue;
      const kv = splitKeyValue(p);
      if (kv) {
        obj[kv.key] = kv.rest ? parseFlowValue(kv.rest) : null;
      }
    }
    return obj;
  }
  return parseScalar(s);
}

function isBlockScalarHeader(rest) {
  return /^[|>][+-]?[1-9]?$|^[|>][1-9]?[+-]?$/.test(rest);
}

function parseBlockScalar(lines, startIdx, parentIndent, header) {
  const style = header[0]; // '|' or '>'
  const chomp = header.includes('-') ? 'strip' : header.includes('+') ? 'keep' : 'clip';
  const explicitMatch = header.match(/[1-9]/);
  const explicitIndent = explicitMatch ? parentIndent + Number(explicitMatch[0]) : null;

  let contentIndent = explicitIndent;
  let idx = startIdx;
  const collected = [];
  let lastContentLine = startIdx; // 1-based fallback

  while (idx < lines.length) {
    const raw = lines[idx];
    const trimmed = raw.trim();
    if (trimmed === '') {
      collected.push({ blank: true, text: '' });
      idx += 1;
      continue;
    }
    const ind = getIndent(raw);
    if (contentIndent === null) {
      if (ind <= parentIndent) break;
      contentIndent = ind;
    }
    if (ind < contentIndent) break;
    collected.push({ blank: false, text: raw.slice(contentIndent) });
    lastContentLine = idx + 1;
    idx += 1;
  }

  // Trim trailing blank lines unless chomp === 'keep'
  let trailingBlanks = 0;
  while (collected.length > 0 && collected[collected.length - 1].blank) {
    collected.pop();
    trailingBlanks += 1;
  }

  let value = '';
  if (style === '|') {
    value = collected.map((c) => c.text).join('\n');
  } else {
    // Folded scalar
    const out = [];
    for (let i = 0; i < collected.length; i += 1) {
      if (collected[i].blank) {
        out.push('\n');
      } else {
        if (i > 0 && !collected[i - 1].blank && !collected[i].text.startsWith(' ')) {
          out.push(' ');
        } else if (i > 0 && !collected[i - 1].blank) {
          out.push('\n');
        }
        out.push(collected[i].text);
      }
    }
    value = out.join('');
  }

  if (chomp === 'clip' && collected.length > 0) {
    value += '\n';
  } else if (chomp === 'keep') {
    value += '\n'.repeat(Math.max(1, trailingBlanks));
  }

  return {
    value,
    nextIdx: idx,
    endLine: Math.max(startIdx, lastContentLine),
    lastContentLine: Math.max(startIdx, lastContentLine),
  };
}

function parseYamlToAst(rawLines, warnings) {
  const lines = rawLines.map((l, i) => normalizeLeadingTabs(l, warnings, i + 1));

  function nextNonEmptyIdx(startIdx) {
    let i = startIdx;
    while (i < lines.length) {
      const t = lines[i].trim();
      if (t !== '' && !t.startsWith('#') && t !== '---' && t !== '...') {
        return i;
      }
      i += 1;
    }
    return lines.length;
  }

  function parseInlineOrMultilineFlow(firstRest, startIdx, lineNum) {
    let combined = firstRest;
    let idx = startIdx;
    let endLine = lineNum;
    let guard = 0;
    while (!checkFlowBalance(combined) && idx < lines.length && guard < 200) {
      const clean = stripInlineComment(lines[idx]).trim();
      combined += ' ' + clean;
      endLine = idx + 1;
      idx += 1;
      guard += 1;
    }
    if (!checkFlowBalance(combined)) {
      warnings.push(`Line ${lineNum}: unclosed flow collection`);
    }
    const val = parseFlowValue(combined);
    return {
      node: {
        type: Array.isArray(val) ? 'seq' : val && typeof val === 'object' ? 'map' : 'scalar',
        isFlow: true,
        value: val,
        line: lineNum,
        endLine,
        lastContentLine: endLine,
        rawText: combined,
      },
      nextIdx: idx,
    };
  }

  function parseBlockSequence(startIdx, seqIndent) {
    const items = [];
    let idx = startIdx;
    let lastContentLine = startIdx + 1;

    while (idx < lines.length) {
      idx = nextNonEmptyIdx(idx);
      if (idx >= lines.length) break;

      const raw = lines[idx];
      const ind = getIndent(raw);
      if (ind < seqIndent) break;
      if (ind > seqIndent) {
        // Unexpected indentation; stop sequence cleanly
        break;
      }

      const trimmed = raw.slice(ind);
      if (!isSequenceMarker(trimmed)) break;

      const itemLine = idx + 1;
      const afterDashRaw = trimmed.length > 1 ? trimmed.slice(1) : '';
      const spacesAfterDash = afterDashRaw.match(/^([ \t]*)/)[1].length;
      const itemContentCol = ind + 1 + spacesAfterDash;
      const afterDashClean = stripInlineComment(afterDashRaw).trim();

      idx += 1;

      if (afterDashClean === '') {
        // Nested block on following lines
        const nextIdx = nextNonEmptyIdx(idx);
        if (nextIdx < lines.length && getIndent(lines[nextIdx]) > ind) {
          const childIndent = getIndent(lines[nextIdx]);
          const childTrimmed = lines[nextIdx].slice(childIndent);
          let childNode;
          if (isSequenceMarker(childTrimmed)) {
            const res = parseBlockSequence(nextIdx, childIndent);
            childNode = res.node;
            idx = res.nextIdx;
          } else if (splitKeyValue(stripInlineComment(childTrimmed))) {
            const res = parseBlockMapping(nextIdx, childIndent);
            childNode = res.node;
            idx = res.nextIdx;
          } else {
            const scalarVal = parseScalar(stripInlineComment(childTrimmed));
            childNode = {
              type: 'scalar',
              value: scalarVal,
              line: nextIdx + 1,
              endLine: nextIdx + 1,
              lastContentLine: nextIdx + 1,
            };
            idx = nextIdx + 1;
          }
          childNode.dashLine = itemLine;
          childNode.dashIndent = ind;
          items.push(childNode);
          lastContentLine = childNode.lastContentLine;
        } else {
          items.push({
            type: 'scalar',
            value: null,
            line: itemLine,
            dashLine: itemLine,
            dashIndent: ind,
            endLine: itemLine,
            lastContentLine: itemLine,
          });
          lastContentLine = itemLine;
        }
        continue;
      }

      if (isBlockScalarHeader(afterDashClean)) {
        const blk = parseBlockScalar(lines, idx, ind, afterDashClean);
        items.push({
          type: 'scalar',
          isBlock: true,
          value: blk.value,
          line: itemLine,
          dashLine: itemLine,
          dashIndent: ind,
          endLine: blk.endLine,
          lastContentLine: blk.lastContentLine,
        });
        idx = blk.nextIdx;
        lastContentLine = blk.lastContentLine;
        continue;
      }

      if (
        (afterDashClean.startsWith('[') || afterDashClean.startsWith('{')) &&
        !afterDashClean.startsWith('${{')
      ) {
        const flow = parseInlineOrMultilineFlow(afterDashClean, idx, itemLine);
        flow.node.dashLine = itemLine;
        flow.node.dashIndent = ind;
        items.push(flow.node);
        idx = flow.nextIdx;
        lastContentLine = flow.node.lastContentLine;
        continue;
      }

      const kv = splitKeyValue(afterDashClean);
      if (kv) {
        // Inline mapping starting on the `- ` line
        const entries = new Map();
        const firstEntry = parseMappingEntryValue(
          kv,
          itemLine,
          itemContentCol,
          idx
        );
        entries.set(kv.key, firstEntry.entry);
        idx = firstEntry.nextIdx;
        let mapEnd = firstEntry.entry.lastContentLine;

        // Parse remaining keys belonging to this sequence item's mapping
        const restMap = parseBlockMapping(idx, itemContentCol, entries);
        idx = restMap.nextIdx;
        if (restMap.node.lastContentLine > mapEnd) {
          mapEnd = restMap.node.lastContentLine;
        }

        const itemNode = {
          type: 'map',
          entries,
          line: itemLine,
          dashLine: itemLine,
          dashIndent: ind,
          indent: itemContentCol,
          endLine: mapEnd,
          lastContentLine: mapEnd,
        };
        items.push(itemNode);
        lastContentLine = mapEnd;
        continue;
      }

      // Plain or quoted scalar sequence item
      const val = parseScalar(afterDashClean);
      items.push({
        type: 'scalar',
        value: val,
        line: itemLine,
        dashLine: itemLine,
        dashIndent: ind,
        endLine: itemLine,
        lastContentLine: itemLine,
      });
      lastContentLine = itemLine;
    }

    return {
      node: {
        type: 'seq',
        items,
        indent: seqIndent,
        line: items.length > 0 ? items[0].line : startIdx + 1,
        endLine: lastContentLine,
        lastContentLine,
      },
      nextIdx: idx,
    };
  }

  function parseMappingEntryValue(kv, keyLine, keyIndent, nextLineIdx) {
    const rest = kv.rest;
    let idx = nextLineIdx;

    if (rest === '') {
      const peek = nextNonEmptyIdx(idx);
      if (peek < lines.length) {
        const childIndent = getIndent(lines[peek]);
        const childTrimmed = lines[peek].slice(childIndent);

        // YAML allows sequences under a mapping key at the SAME indent (`childIndent >= keyIndent`)
        if (childIndent >= keyIndent && isSequenceMarker(childTrimmed)) {
          const seq = parseBlockSequence(peek, childIndent);
          return {
            entry: {
              key: kv.key,
              rawKey: kv.rawKey,
              keyLine,
              keyIndent,
              node: seq.node,
              endLine: seq.node.endLine,
              lastContentLine: seq.node.lastContentLine,
            },
            nextIdx: seq.nextIdx,
          };
        }

        if (childIndent > keyIndent) {
          const cleanChild = stripInlineComment(childTrimmed);
          if (splitKeyValue(cleanChild)) {
            const map = parseBlockMapping(peek, childIndent);
            return {
              entry: {
                key: kv.key,
                rawKey: kv.rawKey,
                keyLine,
                keyIndent,
                node: map.node,
                endLine: map.node.endLine,
                lastContentLine: map.node.lastContentLine,
              },
              nextIdx: map.nextIdx,
            };
          }
          // Multi-line plain scalar under key
          let text = cleanChild;
          let endLine = peek + 1;
          let scan = peek + 1;
          while (scan < lines.length) {
            const t = lines[scan].trim();
            if (t === '' || t.startsWith('#')) {
              scan += 1;
              continue;
            }
            if (getIndent(lines[scan]) < childIndent) break;
            text += ' ' + stripInlineComment(lines[scan]).trim();
            endLine = scan + 1;
            scan += 1;
          }
          const node = {
            type: 'scalar',
            value: parseScalar(text),
            line: peek + 1,
            endLine,
            lastContentLine: endLine,
          };
          return {
            entry: {
              key: kv.key,
              rawKey: kv.rawKey,
              keyLine,
              keyIndent,
              node,
              endLine,
              lastContentLine: endLine,
            },
            nextIdx: scan,
          };
        }
      }

      // Empty value (e.g., `push:` followed by `pull_request:`)
      const nullNode = {
        type: 'scalar',
        value: null,
        line: keyLine,
        endLine: keyLine,
        lastContentLine: keyLine,
      };
      return {
        entry: {
          key: kv.key,
          rawKey: kv.rawKey,
          keyLine,
          keyIndent,
          node: nullNode,
          endLine: keyLine,
          lastContentLine: keyLine,
        },
        nextIdx: idx,
      };
    }

    if (isBlockScalarHeader(rest)) {
      const blk = parseBlockScalar(lines, idx, keyIndent, rest);
      const node = {
        type: 'scalar',
        isBlock: true,
        blockHeader: rest,
        value: blk.value,
        line: keyLine,
        endLine: blk.endLine,
        lastContentLine: blk.lastContentLine,
      };
      return {
        entry: {
          key: kv.key,
          rawKey: kv.rawKey,
          keyLine,
          keyIndent,
          node,
          endLine: blk.endLine,
          lastContentLine: blk.lastContentLine,
        },
        nextIdx: blk.nextIdx,
      };
    }

    if ((rest.startsWith('[') || rest.startsWith('{')) && !rest.startsWith('${{')) {
      const flow = parseInlineOrMultilineFlow(rest, idx, keyLine);
      return {
        entry: {
          key: kv.key,
          rawKey: kv.rawKey,
          keyLine,
          keyIndent,
          node: flow.node,
          endLine: flow.node.endLine,
          lastContentLine: flow.node.lastContentLine,
        },
        nextIdx: flow.nextIdx,
      };
    }

    // Inline scalar (possibly continued on deeper indented lines)
    let scalarText = rest;
    let endLine = keyLine;
    let isMultilinePlain = false;
    if (
      !(rest.startsWith("'") && rest.endsWith("'")) &&
      !(rest.startsWith('"') && rest.endsWith('"'))
    ) {
      let scan = idx;
      while (scan < lines.length) {
        const raw = lines[scan];
        const t = raw.trim();
        if (t === '' || t.startsWith('#')) {
          break;
        }
        const ind = getIndent(raw);
        if (ind <= keyIndent) break;
        const clean = stripInlineComment(raw.slice(ind)).trim();
        if (isSequenceMarker(clean) || splitKeyValue(clean)) break;
        scalarText += ' ' + clean;
        endLine = scan + 1;
        scan += 1;
        isMultilinePlain = true;
      }
      if (isMultilinePlain) idx = scan;
    }

    const node = {
      type: 'scalar',
      isBlock: false,
      value: parseScalar(scalarText),
      rawText: scalarText,
      line: keyLine,
      endLine,
      lastContentLine: endLine,
    };
    return {
      entry: {
        key: kv.key,
        rawKey: kv.rawKey,
        keyLine,
        keyIndent,
        node,
        endLine,
        lastContentLine: endLine,
      },
      nextIdx: idx,
    };
  }

  function parseBlockMapping(startIdx, mapIndent, initialEntries = null) {
    const entries = initialEntries || new Map();
    let idx = startIdx;
    let firstLine = startIdx + 1;
    let lastContentLine = 0;

    for (const e of entries.values()) {
      if (e.lastContentLine > lastContentLine) lastContentLine = e.lastContentLine;
      if (e.keyLine < firstLine) firstLine = e.keyLine;
    }

    while (idx < lines.length) {
      idx = nextNonEmptyIdx(idx);
      if (idx >= lines.length) break;

      const raw = lines[idx];
      const ind = getIndent(raw);
      if (ind < mapIndent) break;
      if (ind > mapIndent) {
        warnings.push(`Line ${idx + 1}: unexpected indentation (${ind} > ${mapIndent})`);
        idx += 1;
        continue;
      }

      const clean = stripInlineComment(raw.slice(ind)).trim();
      if (!clean) {
        idx += 1;
        continue;
      }
      if (isSequenceMarker(clean)) {
        break;
      }

      const kv = splitKeyValue(clean);
      if (!kv) {
        warnings.push(`Line ${idx + 1}: expected key-value mapping entry`);
        idx += 1;
        continue;
      }

      const keyLine = idx + 1;
      if (entries.size === 0) firstLine = keyLine;
      const parsed = parseMappingEntryValue(kv, keyLine, ind, idx + 1);
      entries.set(kv.key, parsed.entry);
      idx = parsed.nextIdx;
      if (parsed.entry.lastContentLine > lastContentLine) {
        lastContentLine = parsed.entry.lastContentLine;
      }
    }

    return {
      node: {
        type: 'map',
        entries,
        indent: mapIndent,
        line: firstLine,
        endLine: Math.max(firstLine, lastContentLine),
        lastContentLine: Math.max(firstLine, lastContentLine),
      },
      nextIdx: idx,
    };
  }

  const firstIdx = nextNonEmptyIdx(0);
  if (firstIdx >= lines.length) {
    return { type: 'map', entries: new Map(), indent: 0, line: 1, endLine: 1, lastContentLine: 1 };
  }

  const rootIndent = getIndent(lines[firstIdx]);
  const res = parseBlockMapping(firstIdx, rootIndent);
  return res.node;
}

function astToPlain(node) {
  if (!node) return null;
  if (node.isFlow) return node.value;
  if (node.type === 'scalar') return node.value;
  if (node.type === 'seq') {
    return node.items.map((item) => astToPlain(item));
  }
  if (node.type === 'map') {
    const obj = {};
    for (const [k, entry] of node.entries.entries()) {
      obj[k] = astToPlain(entry.node);
    }
    return obj;
  }
  return null;
}

function getMapEntry(mapNode, key) {
  if (!mapNode || mapNode.type !== 'map' || !mapNode.entries) return null;
  return mapNode.entries.get(key) || null;
}

function toStringArray(val) {
  if (Array.isArray(val)) return val.map((v) => String(v)).filter(Boolean);
  if (typeof val === 'string' && val.trim()) return [val.trim()];
  return [];
}

// ---------------------------------------------------------------------------
// 3. Domain Extraction Helpers (Triggers, Matrix, Runner, Cache, Cron)
// ---------------------------------------------------------------------------

function extractTriggers(rootAst) {
  const onEntry = getMapEntry(rootAst, 'on');
  if (!onEntry) {
    return { triggers: [], triggerDetails: {}, onEntry: null };
  }

  const triggers = [];
  const triggerDetails = {};
  const node = onEntry.node;

  if (node.type === 'scalar' && typeof node.value === 'string' && node.value.trim()) {
    const name = node.value.trim();
    triggers.push(name);
    triggerDetails[name] = {
      line: onEntry.keyLine,
      endLine: onEntry.endLine,
      lastContentLine: onEntry.lastContentLine,
      indent: onEntry.keyIndent,
      isShorthand: true,
      branches: [],
      branchesIgnore: [],
      tags: [],
      tagsIgnore: [],
      paths: [],
      pathsIgnore: [],
      crons: [],
    };
  } else if (node.type === 'seq') {
    const arr = node.isFlow ? (Array.isArray(node.value) ? node.value : []) : node.items.map((it) => astToPlain(it));
    for (let i = 0; i < arr.length; i += 1) {
      const name = typeof arr[i] === 'string' ? arr[i].trim() : '';
      if (!name) continue;
      if (!triggers.includes(name)) triggers.push(name);
      const itemLine = node.isFlow ? onEntry.keyLine : node.items[i]?.line ?? onEntry.keyLine;
      triggerDetails[name] = {
        line: itemLine,
        endLine: itemLine,
        lastContentLine: itemLine,
        indent: onEntry.keyIndent,
        isShorthand: true,
        branches: [],
        branchesIgnore: [],
        tags: [],
        tagsIgnore: [],
        paths: [],
        pathsIgnore: [],
        crons: [],
      };
    }
  } else if (node.type === 'map' && node.entries) {
    for (const [trigName, trigEntry] of node.entries.entries()) {
      triggers.push(trigName);
      const plain = astToPlain(trigEntry.node);
      const obj = plain && typeof plain === 'object' && !Array.isArray(plain) ? plain : {};
      const detail = {
        line: trigEntry.keyLine,
        endLine: trigEntry.endLine,
        lastContentLine: trigEntry.lastContentLine,
        indent: trigEntry.keyIndent,
        isShorthand: false,
        entry: trigEntry,
        branches: toStringArray(obj.branches),
        branchesIgnore: toStringArray(obj['branches-ignore']),
        tags: toStringArray(obj.tags),
        tagsIgnore: toStringArray(obj['tags-ignore']),
        paths: toStringArray(obj.paths),
        pathsIgnore: toStringArray(obj['paths-ignore']),
        crons: [],
      };

      if (trigName === 'schedule') {
        if (trigEntry.node.type === 'seq' && trigEntry.node.items) {
          for (const item of trigEntry.node.items) {
            if (item.type === 'map' && item.entries) {
              const cronEntry = item.entries.get('cron');
              if (cronEntry) {
                const cronVal = astToPlain(cronEntry.node);
                if (typeof cronVal === 'string' && cronVal.trim()) {
                  detail.crons.push({ cron: cronVal.trim(), line: cronEntry.keyLine });
                }
              }
            } else if (item.isFlow && item.value && typeof item.value === 'object' && item.value.cron) {
              detail.crons.push({ cron: String(item.value.cron).trim(), line: item.line });
            }
          }
        } else if (Array.isArray(plain)) {
          for (const item of plain) {
            if (item && typeof item === 'object' && item.cron) {
              detail.crons.push({ cron: String(item.cron).trim(), line: trigEntry.keyLine });
            }
          }
        }
      }

      triggerDetails[trigName] = detail;
    }
  } else if (node.isFlow && node.value && typeof node.value === 'object' && !Array.isArray(node.value)) {
    for (const [trigName, cfg] of Object.entries(node.value)) {
      triggers.push(trigName);
      const obj = cfg && typeof cfg === 'object' && !Array.isArray(cfg) ? cfg : {};
      const crons = [];
      if (trigName === 'schedule' && Array.isArray(cfg)) {
        for (const item of cfg) {
          if (item && typeof item === 'object' && item.cron) {
            crons.push({ cron: String(item.cron).trim(), line: onEntry.keyLine });
          }
        }
      }
      triggerDetails[trigName] = {
        line: onEntry.keyLine,
        endLine: onEntry.endLine,
        lastContentLine: onEntry.lastContentLine,
        indent: onEntry.keyIndent,
        isShorthand: true,
        branches: toStringArray(obj.branches),
        branchesIgnore: toStringArray(obj['branches-ignore']),
        tags: toStringArray(obj.tags),
        tagsIgnore: toStringArray(obj['tags-ignore']),
        paths: toStringArray(obj.paths),
        pathsIgnore: toStringArray(obj['paths-ignore']),
        crons,
      };
    }
  }

  return { triggers, triggerDetails, onEntry };
}

function extractConcurrency(entry) {
  if (!entry) return null;
  const node = entry.node;
  const plain = astToPlain(node);
  if (typeof plain === 'string') {
    return {
      line: entry.keyLine,
      endLine: entry.endLine,
      lastContentLine: entry.lastContentLine,
      indent: entry.keyIndent,
      kind: 'scalar',
      group: plain,
      cancelInProgress: false,
      cancelInProgressExplicit: false,
      cancelInProgressLine: null,
      cancelInProgressRaw: null,
    };
  }
  if (plain && typeof plain === 'object' && !Array.isArray(plain)) {
    const cancelEntry = node.type === 'map' && node.entries ? node.entries.get('cancel-in-progress') : null;
    const rawCancel = plain['cancel-in-progress'];
    const isTruthyCancel =
      rawCancel === true ||
      (typeof rawCancel === 'string' &&
        (rawCancel.trim().toLowerCase() === 'true' || rawCancel.includes('${{')));
    return {
      line: entry.keyLine,
      endLine: entry.endLine,
      lastContentLine: entry.lastContentLine,
      indent: entry.keyIndent,
      kind: node.isFlow ? 'flow' : 'map',
      group: typeof plain.group === 'string' ? plain.group : null,
      cancelInProgress: isTruthyCancel,
      cancelInProgressExplicit: rawCancel !== undefined && rawCancel !== null,
      cancelInProgressLine: cancelEntry ? cancelEntry.keyLine : null,
      cancelInProgressRaw: rawCancel,
    };
  }
  return {
    line: entry.keyLine,
    endLine: entry.endLine,
    lastContentLine: entry.lastContentLine,
    indent: entry.keyIndent,
    kind: 'empty',
    group: null,
    cancelInProgress: false,
    cancelInProgressExplicit: false,
    cancelInProgressLine: null,
    cancelInProgressRaw: null,
  };
}

function computeMatrixInfo(strategyEntry) {
  const empty = {
    hasMatrix: false,
    matrixSize: 1,
    matrixOs: [],
    matrixLine: null,
    failFast: true,
    maxParallel: null,
  };
  if (!strategyEntry) return empty;
  const plain = astToPlain(strategyEntry.node);
  if (!plain || typeof plain !== 'object') return empty;

  const failFast = plain['fail-fast'] === undefined ? true : plain['fail-fast'] !== false;
  const maxParallel = typeof plain['max-parallel'] === 'number' ? plain['max-parallel'] : null;

  const matrixEntry =
    strategyEntry.node.type === 'map' && strategyEntry.node.entries
      ? strategyEntry.node.entries.get('matrix')
      : null;
  const matrix = plain.matrix;
  if (!matrix || typeof matrix !== 'object' || Array.isArray(matrix)) {
    return { ...empty, failFast, maxParallel };
  }

  const axisArrays = {};
  let axisProduct = 1;
  let axisCount = 0;

  for (const [k, v] of Object.entries(matrix)) {
    if (k === 'include' || k === 'exclude') continue;
    if (Array.isArray(v) && v.length > 0) {
      axisArrays[k] = v;
      axisProduct *= v.length;
      axisCount += 1;
    }
  }

  let total = axisCount > 0 ? axisProduct : 0;

  if (Array.isArray(matrix.exclude) && axisCount > 0) {
    total = Math.max(1, total - matrix.exclude.length);
  }

  if (Array.isArray(matrix.include)) {
    if (axisCount === 0) {
      total = matrix.include.length;
    } else {
      for (const inc of matrix.include) {
        if (!inc || typeof inc !== 'object') continue;
        // Count as additional combo if it specifies an axis value outside existing arrays
        let addsCombo = false;
        for (const [ak, avals] of Object.entries(axisArrays)) {
          if (ak in inc && !avals.some((v) => String(v) === String(inc[ak]))) {
            addsCombo = true;
            break;
          }
        }
        if (addsCombo) total += 1;
      }
    }
  }

  const matrixSize = Math.max(1, total);

  // Extract OS list if matrix defines os / runner / runs-on
  const matrixOs = [];
  for (const key of ['os', 'runner', 'runs-on', 'platform']) {
    if (Array.isArray(matrix[key])) {
      for (const item of matrix[key]) {
        if (typeof item === 'string') matrixOs.push(item);
      }
    }
  }
  if (Array.isArray(matrix.include)) {
    for (const inc of matrix.include) {
      if (inc && typeof inc === 'object') {
        for (const key of ['os', 'runner', 'runs-on']) {
          if (typeof inc[key] === 'string' && !matrixOs.includes(inc[key])) {
            matrixOs.push(inc[key]);
          }
        }
      }
    }
  }

  return {
    hasMatrix: axisCount > 0 || (Array.isArray(matrix.include) && matrix.include.length > 0),
    matrixSize,
    matrixOs,
    matrixLine: matrixEntry ? matrixEntry.keyLine : strategyEntry.keyLine,
    failFast,
    maxParallel,
  };
}

function classifyRunnerLabel(label) {
  const s = String(label || '').toLowerCase();
  if (!s) return 'linux';
  if (s.includes('self-hosted')) return 'selfHosted';
  if (s.includes('macos') || s.includes('mac-os')) return 'macos';
  if (s.includes('windows')) return 'windows';
  return 'linux';
}

function getRunnerFamilyAndRate(runsOnList, matrixOs) {
  const effectiveLabels = [];
  for (const label of runsOnList) {
    if (/\$\{\{\s*matrix\./i.test(label) && matrixOs.length > 0) {
      effectiveLabels.push(...matrixOs);
    } else {
      effectiveLabels.push(label);
    }
  }

  if (effectiveLabels.length === 0) {
    return { family: 'linux', rate: RUNNER_RATE_USD.linux, hasMacos: false, hasWindows: false, macosRatio: 0, windowsRatio: 0 };
  }

  // If `runs-on: [self-hosted, linux]`, treat entire label list as self-hosted
  if (runsOnList.some((l) => l.toLowerCase().includes('self-hosted'))) {
    return { family: 'selfHosted', rate: RUNNER_RATE_USD.selfHosted, hasMacos: false, hasWindows: false, macosRatio: 0, windowsRatio: 0 };
  }

  let macCount = 0;
  let winCount = 0;
  let totalRate = 0;
  for (const lbl of effectiveLabels) {
    const fam = classifyRunnerLabel(lbl);
    if (fam === 'macos') macCount += 1;
    if (fam === 'windows') winCount += 1;
    totalRate += RUNNER_RATE_USD[fam];
  }

  const avgRate = totalRate / effectiveLabels.length;
  const primaryFamily = macCount > 0 && winCount === 0 && macCount === effectiveLabels.length
    ? 'macos'
    : winCount > 0 && macCount === 0 && winCount === effectiveLabels.length
      ? 'windows'
      : 'linux';

  return {
    family: primaryFamily,
    rate: avgRate,
    hasMacos: macCount > 0,
    hasWindows: winCount > 0,
    macosRatio: macCount / effectiveLabels.length,
    windowsRatio: winCount / effectiveLabels.length,
  };
}

function extractSteps(stepsEntry) {
  if (!stepsEntry || stepsEntry.node.type !== 'seq') return [];
  const stepNodes = stepsEntry.node.items || [];
  const steps = [];

  for (let i = 0; i < stepNodes.length; i += 1) {
    const sn = stepNodes[i];
    const plain = astToPlain(sn);
    const obj = plain && typeof plain === 'object' && !Array.isArray(plain) ? plain : {};
    const entries = sn.type === 'map' && sn.entries ? sn.entries : null;

    const usesEntry = entries ? entries.get('uses') : null;
    const runEntry = entries ? entries.get('run') : null;
    const withEntry = entries ? entries.get('with') : null;

    const withObj = obj.with && typeof obj.with === 'object' && !Array.isArray(obj.with) ? obj.with : {};
    const envObj = obj.env && typeof obj.env === 'object' && !Array.isArray(obj.env) ? obj.env : {};

    steps.push({
      index: i,
      name: typeof obj.name === 'string' ? obj.name : '',
      id: typeof obj.id === 'string' ? obj.id : '',
      uses: typeof obj.uses === 'string' ? obj.uses.trim() : '',
      usesLine: usesEntry ? usesEntry.keyLine : sn.line,
      run: typeof obj.run === 'string' ? obj.run : '',
      runLine: runEntry ? runEntry.keyLine : sn.line,
      runEndLine: runEntry ? runEntry.endLine : sn.line,
      runIsBlock: Boolean(runEntry && runEntry.node && runEntry.node.isBlock),
      withObj,
      withEntry,
      envObj,
      shell: typeof obj.shell === 'string' ? obj.shell.trim() : '',
      ifExpr: typeof obj.if === 'string' ? obj.if.trim() : '',
      line: sn.dashLine || sn.line,
      endLine: sn.endLine,
      lastContentLine: sn.lastContentLine,
      dashIndent: sn.dashIndent ?? (sn.indent ? Math.max(0, sn.indent - 2) : 0),
      propIndent: sn.indent ?? ((sn.dashIndent ?? 0) + 2),
    });
  }

  return steps;
}

function detectJobHasCache(steps) {
  for (const step of steps) {
    const usesLower = step.uses.toLowerCase();
    if (
      usesLower.startsWith('actions/cache') ||
      usesLower.includes('rust-cache') ||
      usesLower.includes('sccache-action')
    ) {
      return true;
    }
    if (
      (usesLower.startsWith('actions/setup-node@') ||
        usesLower.startsWith('actions/setup-python@') ||
        usesLower.startsWith('actions/setup-java@') ||
        usesLower.startsWith('actions/setup-dotnet@') ||
        usesLower.startsWith('actions/setup-go@') ||
        usesLower.startsWith('gradle/actions/setup-gradle@')) &&
      step.withObj &&
      step.withObj.cache !== undefined &&
      step.withObj.cache !== false &&
      step.withObj.cache !== '' &&
      step.withObj.cache !== null
    ) {
      return true;
    }
    if (usesLower.startsWith('ruby/setup-ruby@') && step.withObj && step.withObj['bundler-cache']) {
      return true;
    }
    if (usesLower.startsWith('astral-sh/setup-uv@') && step.withObj && step.withObj['enable-cache']) {
      return true;
    }
    if (
      usesLower.startsWith('docker/build-push-action@') &&
      step.withObj &&
      (step.withObj['cache-from'] || step.withObj['cache-to'])
    ) {
      return true;
    }
    if (step.run && /--cache-from|type=gha/i.test(step.run)) {
      return true;
    }
  }
  return false;
}

function extractJobs(rootAst) {
  const jobsEntry = getMapEntry(rootAst, 'jobs');
  if (!jobsEntry || jobsEntry.node.type !== 'map' || !jobsEntry.node.entries) {
    return { jobs: [], jobsEntry };
  }

  const jobs = [];
  for (const [jobId, jobEntry] of jobsEntry.node.entries.entries()) {
    const jNode = jobEntry.node;
    const plain = astToPlain(jNode);
    const obj = plain && typeof plain === 'object' && !Array.isArray(plain) ? plain : {};
    const jEntries = jNode.type === 'map' && jNode.entries ? jNode.entries : null;

    const runsOnEntry = jEntries ? jEntries.get('runs-on') : null;
    const timeoutEntry = jEntries ? jEntries.get('timeout-minutes') : null;
    const stepsEntry = jEntries ? jEntries.get('steps') : null;
    const strategyEntry = jEntries ? jEntries.get('strategy') : null;
    const permissionsEntry = jEntries ? jEntries.get('permissions') : null;
    const concurrencyEntry = jEntries ? jEntries.get('concurrency') : null;
    const usesEntry = jEntries ? jEntries.get('uses') : null;

    let runsOnList = [];
    let runsOnText = '';
    if (typeof obj['runs-on'] === 'string') {
      runsOnList = [obj['runs-on']];
      runsOnText = obj['runs-on'];
    } else if (Array.isArray(obj['runs-on'])) {
      runsOnList = obj['runs-on'].map((v) => String(v));
      runsOnText = runsOnList.join(', ');
    } else if (obj['runs-on'] && typeof obj['runs-on'] === 'object') {
      const labels = toStringArray(obj['runs-on'].labels);
      const group = typeof obj['runs-on'].group === 'string' ? obj['runs-on'].group : '';
      runsOnList = labels.length > 0 ? labels : group ? [group] : [];
      runsOnText = runsOnList.join(', ') || group || 'custom-runner';
    } else if (typeof obj.uses === 'string') {
      runsOnText = 'reusable';
    } else {
      runsOnText = 'unknown';
    }

    const timeoutVal = obj['timeout-minutes'];
    const timeoutMinutes =
      typeof timeoutVal === 'number' && Number.isFinite(timeoutVal)
        ? timeoutVal
        : typeof timeoutVal === 'string' && /^\d+(?:\.\d+)?$/.test(timeoutVal.trim())
          ? Number(timeoutVal.trim())
          : null;

    const steps = extractSteps(stepsEntry);
    const strategy = computeMatrixInfo(strategyEntry);
    const hasCache = detectJobHasCache(steps);
    const runnerInfo = getRunnerFamilyAndRate(runsOnList, strategy.matrixOs);

    // Determine indentation of job properties
    let propIndent = jobEntry.keyIndent + 2;
    if (jNode.type === 'map' && jNode.entries && jNode.entries.size > 0) {
      const firstChild = jNode.entries.values().next().value;
      if (firstChild) propIndent = firstChild.keyIndent;
    }

    jobs.push({
      id: jobId,
      name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : jobId,
      runsOn: runsOnText,
      runsOnList,
      runnerInfo,
      line: jobEntry.keyLine,
      endLine: jobEntry.endLine,
      lastContentLine: jobEntry.lastContentLine,
      indent: jobEntry.keyIndent,
      propIndent,
      runsOnLine: runsOnEntry ? runsOnEntry.keyLine : null,
      runsOnEndLine: runsOnEntry ? runsOnEntry.lastContentLine : null,
      timeoutMinutes,
      timeoutLine: timeoutEntry ? timeoutEntry.keyLine : null,
      uses: typeof obj.uses === 'string' ? obj.uses.trim() : '',
      usesLine: usesEntry ? usesEntry.keyLine : null,
      environment: obj.environment ? (typeof obj.environment === 'string' ? obj.environment : obj.environment.name || 'env') : null,
      hasPermissions: Boolean(permissionsEntry),
      permissionsLine: permissionsEntry ? permissionsEntry.keyLine : null,
      concurrency: extractConcurrency(concurrencyEntry),
      needs: toStringArray(obj.needs),
      ifExpr: typeof obj.if === 'string' ? obj.if.trim() : '',
      strategy,
      steps,
      stepCount: steps.length,
      matrixSize: strategy.matrixSize,
      hasCache,
    });
  }

  return { jobs, jobsEntry };
}

/**
 * Parse a GitHub Actions workflow YAML string into a structured, line-aware object.
 * Never throws even on empty or malformed input.
 */
export function parseWorkflowYaml(rawYaml) {
  const warnings = [];
  if (typeof rawYaml !== 'string') {
    warnings.push('Workflow input is not a string');
    return {
      ok: false,
      warnings,
      rawLines: [],
      lineEnding: '\n',
      hasTrailingNewline: false,
      doc: {},
      ast: { type: 'map', entries: new Map(), indent: 0, line: 1, endLine: 1, lastContentLine: 1 },
      workflowName: '',
      nameLine: null,
      onEntry: null,
      triggers: [],
      triggerDetails: {},
      hasTopPermissions: false,
      permissionsEntry: null,
      concurrency: null,
      jobsEntry: null,
      jobs: [],
    };
  }

  const cleaned = rawYaml.startsWith('\uFEFF') ? rawYaml.slice(1) : rawYaml;
  const lineEnding = cleaned.includes('\r\n') ? '\r\n' : '\n';
  const hasTrailingNewline = cleaned.endsWith('\n') || cleaned.endsWith('\r');

  let rawLines = cleaned.split(/\r\n|\n|\r/);
  if (hasTrailingNewline && rawLines.length > 0 && rawLines[rawLines.length - 1] === '') {
    rawLines = rawLines.slice(0, -1);
  }

  if (cleaned.trim() === '') {
    return {
      ok: false,
      warnings: ['Empty workflow file'],
      rawLines,
      lineEnding,
      hasTrailingNewline,
      doc: {},
      ast: { type: 'map', entries: new Map(), indent: 0, line: 1, endLine: 1, lastContentLine: 1 },
      workflowName: '',
      nameLine: null,
      onEntry: null,
      triggers: [],
      triggerDetails: {},
      hasTopPermissions: false,
      permissionsEntry: null,
      concurrency: null,
      jobsEntry: null,
      jobs: [],
    };
  }

  const ast = parseYamlToAst(rawLines, warnings);
  const doc = astToPlain(ast) || {};
  const nameEntry = getMapEntry(ast, 'name');
  const workflowName = typeof doc.name === 'string' ? doc.name.trim() : '';
  const { triggers, triggerDetails, onEntry } = extractTriggers(ast);
  const permissionsEntry = getMapEntry(ast, 'permissions');
  const concurrencyEntry = getMapEntry(ast, 'concurrency');
  const { jobs, jobsEntry } = extractJobs(ast);

  const ok = triggers.length > 0 || jobs.length > 0 || Boolean(workflowName);

  return {
    ok,
    warnings,
    rawLines,
    lineEnding,
    hasTrailingNewline,
    doc,
    ast,
    workflowName,
    nameLine: nameEntry ? nameEntry.keyLine : null,
    onEntry,
    triggers,
    triggerDetails,
    hasTopPermissions: Boolean(permissionsEntry),
    permissionsEntry,
    concurrency: extractConcurrency(concurrencyEntry),
    jobsEntry,
    jobs,
  };
}

// ---------------------------------------------------------------------------
// 4. Rule-Specific Analyzers
// ---------------------------------------------------------------------------

const APPLE_SIGNAL_RE =
  /\b(xcode|xcodebuild|xcrun|swift|swiftc|cocoapods|fastlane|xcarchive|xcode-select|productbuild|pkgbuild|codesign|notarytool|hdiutil|macos-sdk|darwin|ios|ipados|tvos|watchos|visionos|appstore|testflight|simulator|provisioning|xcpretty|brew\s+install|homebrew)\b|pod\s+install|electron-builder[^\n]*--mac|flutter\s+build\s+(?:ios|macos)|react-native[^\n]*ios|tauri[^\n]*macos|\.(?:xcodeproj|xcworkspace|ipa|dmg|pkg)\b/i;

const WINDOWS_SIGNAL_RE =
  /\b(msbuild|dotnet|nuget|choco|chocolatey|winget|msvc|visualstudio|vswhere|nsis|wix|inno|signtool|win32|windows-sdk|mingw|cygwin|vcpkg|scoop|pyinstaller|windeployqt|il2cpp)\b|electron-builder[^\n]*--win|flutter\s+build\s+windows|tauri[^\n]*windows|\.(?:sln|csproj|vcxproj|msi|exe|bat|cmd|ps1)\b/i;

const CROSS_PLATFORM_SIGNAL_RE =
  /\b(npm|npx|yarn|pnpm|node|vitest|jest|mocha|eslint|tsc|vite|webpack|python|python3|pip|pip3|pytest|poetry|uv|ruff|mypy|flake8|go\s+(?:test|build|vet|run|mod))\b/i;

const RELEASE_OR_HISTORY_RE =
  /\b(release|changelog|semantic-release|changesets|sonar|sonarqube|sonarcloud|git-cliff|conventional-changelog|goreleaser|codeql|gitleaks|trufflehog|version-bump|bump-version|publish|git\s+(?:log|describe|rev-list|shortlog|blame))\b/i;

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
 * Detect whether a `run:` script invokes bare project-level `npm install` / `npm i`
 * (without specific package names or -g/--global).
 */
export function hasBareNpmInstall(runScript) {
  if (!runScript || typeof runScript !== 'string') return false;
  const lines = runScript.split(/\r?\n/);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    // Split shell chains outside quotes
    const segments = splitShellSegments(trimmed);
    for (const seg of segments) {
      if (isBareNpmInstallSegment(seg)) return true;
    }
  }
  return false;
}

function splitShellSegments(line) {
  const segments = [];
  let cur = '';
  let inSingle = false;
  let inDouble = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inSingle) {
      cur += ch;
      if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      cur += ch;
      if (ch === '\\' && i + 1 < line.length) {
        cur += line[i + 1];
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
    } else if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      break;
    } else if (ch === ';') {
      segments.push(cur.trim());
      cur = '';
    } else if ((ch === '&' && line[i + 1] === '&') || (ch === '|' && line[i + 1] === '|')) {
      segments.push(cur.trim());
      cur = '';
      i += 1;
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) segments.push(cur.trim());
  return segments;
}

function isBareNpmInstallSegment(segment) {
  if (!segment) return false;
  // Ignore lines that start with echo/printf
  if (/^(?:echo|printf)\b/i.test(segment)) return false;

  // Strip leading env assignments like `CI=true NODE_ENV=test `
  const cleaned = segment.replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|[^\s]+)\s+)+/, '');
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length < 2) return false;
  if (tokens[0] !== 'npm') return false;
  if (tokens[1] !== 'install' && tokens[1] !== 'i') return false;

  for (let i = 2; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok === '--') break;
    if (tok === '-g' || tok === '--global' || tok === '-D' || tok === '--save-dev' || tok === '-S' || tok === '--save') {
      return false;
    }
    if (tok.startsWith('-')) {
      if (NPM_VALUE_FLAGS.has(tok) && i + 1 < tokens.length && !tokens[i + 1].startsWith('-')) {
        i += 1; // skip flag value
      }
      continue;
    }
    // Non-flag token is a package specifier (e.g. `npm install eslint`)
    return false;
  }
  return true;
}

/**
 * Parse a 5-field cron expression (or @hourly/@daily macro) and compute
 * its firing cadence and estimated monthly runs.
 */
function analyzeCronExpression(cron) {
  const s = String(cron || '').trim();
  if (!s) return null;

  if (s === '@hourly') {
    return { isHighFrequency: true, minIntervalMinutes: 60, estimatedMonthlyRuns: 720 };
  }
  if (s === '@daily' || s === '@midnight' || s === '@weekly' || s === '@monthly' || s === '@yearly' || s === '@annually') {
    return { isHighFrequency: false, minIntervalMinutes: 1440, estimatedMonthlyRuns: 30 };
  }

  const fields = s.split(/\s+/);
  if (fields.length !== 5) return null;
  const [minField, hourField, domField, monthField, dowField] = fields;

  const minutes = expandCronField(minField, 0, 59);
  const hours = expandCronField(hourField, 0, 23);
  if (!minutes || !hours || minutes.length === 0 || hours.length === 0) return null;

  const doms = expandCronField(domField, 1, 31);
  const months = expandCronField(monthField, 1, 12);
  const dows = expandCronField(dowField, 0, 7);

  // Estimate active days per 30-day month
  let activeDaysPerMonth = 30;
  const domRestricted = domField !== '*' && doms && doms.length < 31;
  const dowRestricted = dowField !== '*' && dows && dows.length < 7;
  if (domRestricted && !dowRestricted) {
    activeDaysPerMonth = Math.min(30, doms.length);
  } else if (!domRestricted && dowRestricted) {
    // Normalize Sunday 7 -> 0
    const uniqueDows = new Set(dows.map((d) => (d === 7 ? 0 : d)));
    activeDaysPerMonth = Math.round((uniqueDows.size / 7) * 30);
  } else if (domRestricted && dowRestricted) {
    const uniqueDows = new Set(dows.map((d) => (d === 7 ? 0 : d)));
    activeDaysPerMonth = Math.min(30, Math.round(doms.length + (uniqueDows.size / 7) * 30));
  }
  if (monthField !== '*' && months && months.length < 12) {
    activeDaysPerMonth = Math.max(1, Math.round(activeDaysPerMonth * (months.length / 12)));
  }

  // Compute all firing timestamps (in minutes from 00:00) within an active day
  const dayMinutes = [];
  for (const h of hours) {
    for (const m of minutes) {
      dayMinutes.push(h * 60 + m);
    }
  }
  dayMinutes.sort((a, b) => a - b);

  const runsPerActiveDay = dayMinutes.length;
  let minGap = 1440;
  if (runsPerActiveDay >= 2) {
    for (let i = 1; i < dayMinutes.length; i += 1) {
      const gap = dayMinutes[i] - dayMinutes[i - 1];
      if (gap > 0 && gap < minGap) minGap = gap;
    }
    const wrapGap = 1440 - dayMinutes[dayMinutes.length - 1] + dayMinutes[0];
    if (wrapGap > 0 && wrapGap < minGap) minGap = wrapGap;
  }

  const estimatedMonthlyRuns = Math.max(1, runsPerActiveDay * Math.max(1, activeDaysPerMonth));
  // High frequency if avg interval <= 60 min on active days (runsPerActiveDay >= 24)
  // OR fires repeatedly within <= 60 min intervals at least 12 times per active day (e.g. every 15 min during business hours)
  const isHighFrequency =
    runsPerActiveDay >= 24 || (minGap <= 60 && runsPerActiveDay >= 12);

  return {
    isHighFrequency,
    minIntervalMinutes: minGap,
    runsPerActiveDay,
    estimatedMonthlyRuns,
  };
}

function expandCronField(field, min, max) {
  const values = new Set();
  const parts = field.split(',');
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) return null;

    const stepSplit = trimmed.split('/');
    if (stepSplit.length > 2) return null;
    const rangePart = stepSplit[0];
    const step = stepSplit.length === 2 ? Number(stepSplit[1]) : 1;
    if (!Number.isInteger(step) || step <= 0) return null;

    let start = min;
    let end = max;
    if (rangePart === '*') {
      start = min;
      end = max;
    } else if (rangePart.includes('-')) {
      const [sStr, eStr] = rangePart.split('-');
      start = Number(sStr);
      end = Number(eStr);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start > end) return null;
    } else {
      const single = Number(rangePart);
      if (!Number.isInteger(single)) return null;
      start = single;
      end = stepSplit.length === 2 ? max : single;
    }

    if (start < min || end > max) return null;
    for (let v = start; v <= end; v += step) {
      values.add(v);
    }
  }
  return Array.from(values).sort((a, b) => a - b);
}

function matchDeprecatedAction(uses) {
  if (!uses || typeof uses !== 'string') return null;
  const atIdx = uses.lastIndexOf('@');
  if (atIdx <= 0) return null;

  const actionPath = uses.slice(0, atIdx).trim();
  const ref = uses.slice(atIdx + 1).trim();
  const actionLower = actionPath.toLowerCase();

  const majorMatch = ref.match(/^v(\d+)(?:\.[\w.-]+)?$/i);
  if (!majorMatch) return null;
  const major = Number(majorMatch[1]);

  if (actionLower === 'actions/checkout' && (major === 2 || major === 3)) {
    return { action: actionPath, currentRef: ref, targetRef: 'v4' };
  }
  if (actionLower === 'actions/setup-node' && (major === 2 || major === 3)) {
    return { action: actionPath, currentRef: ref, targetRef: 'v4' };
  }
  if (actionLower === 'actions/setup-python' && (major === 2 || major === 3 || major === 4)) {
    return { action: actionPath, currentRef: ref, targetRef: 'v5' };
  }
  if (
    (actionLower === 'actions/cache' ||
      actionLower === 'actions/cache/restore' ||
      actionLower === 'actions/cache/save') &&
    (major === 2 || major === 3)
  ) {
    return { action: actionPath, currentRef: ref, targetRef: 'v4' };
  }

  return null;
}

function estimateJobSingleInstanceMinutes(job) {
  if (job.uses && !job.stepCount) return 2;
  let minutes = 1.2 + job.stepCount * 0.75;
  const combinedRun = job.steps.map((s) => `${s.uses} ${s.run}`).join('\n');
  if (/docker\/build-push-action|docker\s+(?:buildx\s+)?build/i.test(combinedRun)) minutes += 3;
  if (/\bcargo\s+(?:build|test|check|clippy)/i.test(combinedRun)) minutes += 3.5;
  if (/\b(?:playwright|cypress|e2e|integration|pytest|jest|vitest)\b/i.test(combinedRun)) minutes += 1.5;
  if (!job.hasCache && job.stepCount >= 3) minutes += 1.0;
  return Math.min(20, Math.max(2, Math.ceil(minutes)));
}

function hasOnlyWildcardBranches(branches) {
  if (!branches || branches.length === 0) return true;
  return branches.every((b) => {
    const t = b.trim();
    return t === '*' || t === '**' || t === '**/*';
  });
}

function makeFinding(ruleId, details) {
  const meta = RULE_BY_ID[ruleId];
  return {
    ruleId,
    severity: meta.severity,
    category: meta.category,
    line: details.line ?? 1,
    jobId: details.jobId ?? null,
    titleEn: meta.titleEn,
    titleZh: meta.titleZh,
    messageEn: details.messageEn,
    messageZh: details.messageZh,
    fixHintEn: details.fixHintEn,
    fixHintZh: details.fixHintZh,
    estMonthlySavingsUsd: roundUsd(details.estMonthlySavingsUsd ?? 0),
    autoFixable: Boolean(details.autoFixable),
  };
}

// ---------------------------------------------------------------------------
// 5. Main Auditor Entry Point
// ---------------------------------------------------------------------------

/**
 * Audit a GitHub Actions workflow YAML and return structured findings, score,
 * and deterministic monthly cost-saving estimates.
 */
export function auditWorkflowYaml(
  rawYaml,
  {
    filename = 'ci.yml',
    path = '.github/workflows/ci.yml',
    estimatedMonthlyRuns = 120,
    ignoreRules = [],
  } = {}
) {
  const parsed = parseWorkflowYaml(rawYaml);
  const runs = Math.max(1, Number(estimatedMonthlyRuns) || 120);
  const ignoredRuleSet = new Set(
    (Array.isArray(ignoreRules) ? ignoreRules : [])
      .map((r) => String(r || '').trim().toUpperCase())
      .filter(Boolean)
  );
  const workflowName = parsed.workflowName || filename;

  const jobsSummary = parsed.jobs.map((j) => ({
    id: j.id,
    name: j.name,
    runsOn: j.runsOn,
    line: j.line,
    timeoutMinutes: j.timeoutMinutes,
    stepCount: j.stepCount,
    matrixSize: j.matrixSize,
    hasCache: j.hasCache,
  }));

  // Gracefully handle empty or unparseable files with zero bogus findings
  if (!parsed.ok || (parsed.jobs.length === 0 && parsed.triggers.length === 0)) {
    return {
      filename,
      path,
      workflowName,
      triggers: parsed.triggers,
      jobs: jobsSummary,
      findings: [],
      score: 100,
      estMonthlySavingsUsd: 0,
      summary: { critical: 0, high: 0, medium: 0, low: 0, total: 0 },
    };
  }

  const findings = [];
  const triggers = parsed.triggers;
  const triggerDetails = parsed.triggerDetails;

  // Estimate per-job and total workflow monthly baseline spend
  const jobMetrics = new Map();
  let singleWorkflowRunCost = 0;
  for (const job of parsed.jobs) {
    const singleInstanceMin = estimateJobSingleInstanceMinutes(job);
    const totalJobMin = singleInstanceMin * job.matrixSize;
    const rate = job.runnerInfo.rate;
    const runCost = totalJobMin * rate;
    const monthlyCost = runCost * runs;
    singleWorkflowRunCost += runCost;
    jobMetrics.set(job.id, { singleInstanceMin, totalJobMin, rate, runCost, monthlyCost });
  }
  const workflowMonthlyCost = singleWorkflowRunCost * runs;

  // -------------------------------------------------------------------------
  // Workflow-level rules
  // -------------------------------------------------------------------------

  // AD013: Duplicate push + pull_request trigger without push branch/tag restriction
  const hasPush = triggers.includes('push');
  const hasPr = triggers.includes('pull_request');
  if (hasPush && hasPr) {
    const pushDetail = triggerDetails.push || {};
    const pushRestricted =
      !hasOnlyWildcardBranches(pushDetail.branches) ||
      (pushDetail.branchesIgnore && pushDetail.branchesIgnore.length > 0) ||
      (pushDetail.tags && pushDetail.tags.length > 0) ||
      (pushDetail.tagsIgnore && pushDetail.tagsIgnore.length > 0);

    if (!pushRestricted) {
      findings.push(
        makeFinding('AD013', {
          line: pushDetail.line || parsed.onEntry?.keyLine || 1,
          jobId: null,
          messageEn:
            'Both `push` (unbounded) and `pull_request` triggers are enabled, causing every commit pushed to a PR branch to run full CI twice.',
          messageZh:
            '同时配置了无分支限定的 `push` 与 `pull_request` 触发器，每次 PR 分支推送都会触发两遍完整 CI，账单直接翻倍。',
          fixHintEn:
            'Restrict `push` to protected branches (e.g. `branches: [main]`) and let `pull_request` handle feature branches.',
          fixHintZh:
            '将 `push` 限定在主干分支（如 `branches: [main]`），功能分支与 PR 交由 `pull_request` 单独触发。',
          estMonthlySavingsUsd: workflowMonthlyCost * 0.45,
          autoFixable: true,
        })
      );
    }
  }

  // AD002: Missing concurrency with cancel-in-progress: true
  const hasInteractiveTrigger = hasPush || hasPr || triggers.includes('pull_request_target');
  const allJobsHaveCancelConcurrency =
    parsed.jobs.length > 0 &&
    parsed.jobs.every((j) => j.concurrency && j.concurrency.cancelInProgress);
  const topConcurrencyOk = Boolean(parsed.concurrency && parsed.concurrency.cancelInProgress);

  if (hasInteractiveTrigger && !topConcurrencyOk && !allJobsHaveCancelConcurrency) {
    findings.push(
      makeFinding('AD002', {
        line: parsed.concurrency?.line || parsed.onEntry?.keyLine || 1,
        jobId: null,
        messageEn: parsed.concurrency
          ? 'Top-level `concurrency` is present without `cancel-in-progress: true`, so superseded runs continue burning minutes.'
          : 'Workflow lacks a `concurrency` group with `cancel-in-progress: true`; rapid pushes queue redundant runs.',
        messageZh: parsed.concurrency
          ? '已声明 `concurrency` 但未开启 `cancel-in-progress: true`，旧提交对应的构建仍会继续空转扣费。'
          : '缺少 `concurrency`（`cancel-in-progress: true`），连续 push 会导致旧构建不取消、重复跑爆额度。',
        fixHintEn:
          'Add `concurrency: { group: ${{ github.workflow }}-${{ github.ref }}, cancel-in-progress: true }` at workflow top level.',
        fixHintZh:
          '在顶部添加标准 `concurrency` 配置并开启 `cancel-in-progress: true`。',
        estMonthlySavingsUsd: workflowMonthlyCost * 0.2,
        autoFixable: true,
      })
    );
  }

  // AD011: Missing paths-ignore for docs on push/pull_request workflows
  const isDocsOnlyWorkflow = /\b(docs?|pages|markdown|md-lint|spellcheck)\b/i.test(
    `${filename} ${workflowName}`
  );
  if ((hasPush || hasPr) && parsed.jobs.length > 0 && !isDocsOnlyWorkflow) {
    const pushDetail = triggerDetails.push;
    const prDetail = triggerDetails.pull_request;
    const pushFiltered =
      !hasPush ||
      (pushDetail &&
        ((pushDetail.pathsIgnore && pushDetail.pathsIgnore.length > 0) ||
          (pushDetail.paths && pushDetail.paths.length > 0)));
    const prFiltered =
      !hasPr ||
      (prDetail &&
        ((prDetail.pathsIgnore && prDetail.pathsIgnore.length > 0) ||
          (prDetail.paths && prDetail.paths.length > 0)));

    if (!pushFiltered || !prFiltered) {
      findings.push(
        makeFinding('AD011', {
          line: parsed.onEntry?.keyLine || 1,
          jobId: null,
          messageEn:
            'Workflow triggered by `push`/`pull_request` lacks `paths-ignore` for docs (`**/*.md`, `docs/**`), wasting CI runs on README edits.',
          messageZh:
            '`push`/`pull_request` 工作流未配置文档 `paths-ignore`（如 `**/*.md`、`docs/**`），改文档也会白跑全套 CI。',
          fixHintEn:
            "Add `paths-ignore: ['**/*.md', 'docs/**']` under `push` and `pull_request` triggers.",
          fixHintZh:
            "在 `push` 与 `pull_request` 下添加 `paths-ignore: ['**/*.md', 'docs/**']` 跳过纯文档变更。",
          estMonthlySavingsUsd: workflowMonthlyCost * 0.1,
          autoFixable: false,
        })
      );
    }
  }

  // AD015: Missing top-level or job-level explicit permissions block
  const allJobsHavePermissions =
    parsed.jobs.length > 0 && parsed.jobs.every((j) => j.hasPermissions);
  if (!parsed.hasTopPermissions && !allJobsHavePermissions && parsed.jobs.length > 0) {
    findings.push(
      makeFinding('AD015', {
        line: 1,
        jobId: null,
        messageEn:
          'No explicit `permissions:` block found; GITHUB_TOKEN inherits broad repository defaults.',
        messageZh:
          '未在顶部或所有 Job 中声明显式 `permissions:`，GITHUB_TOKEN 将继承仓库默认宽泛权限。',
        fixHintEn: 'Add `permissions: { contents: read }` at the top level and grant write scopes only where needed.',
        fixHintZh: '在工作流顶部注入最小权限 `permissions: { contents: read }`，仅在必要 Job 按需放行。',
        estMonthlySavingsUsd: 0,
        autoFixable: true,
      })
    );
  }

  // AD010: Micro-job split anti-pattern (>= 2 lightweight independent jobs, <= 3 steps, no complex matrix)
  const microByFamily = new Map();
  for (const job of parsed.jobs) {
    if (
      job.stepCount >= 1 &&
      job.stepCount <= 3 &&
      job.matrixSize <= 1 &&
      !job.uses &&
      !job.environment
    ) {
      const fam = job.runnerInfo.family;
      if (!microByFamily.has(fam)) microByFamily.set(fam, []);
      microByFamily.get(fam).push(job);
    }
  }
  const mergeableMicroJobs = [];
  let microSavingsUsd = 0;
  for (const [fam, list] of microByFamily.entries()) {
    if (list.length >= 2) {
      mergeableMicroJobs.push(...list);
      const rate = RUNNER_RATE_USD[fam] ?? RUNNER_RATE_USD.linux;
      microSavingsUsd += (list.length - 1) * 0.7 * rate * runs;
    }
  }
  if (mergeableMicroJobs.length >= 2) {
    const jobIdsText = mergeableMicroJobs.map((j) => j.id).join(', ');
    findings.push(
      makeFinding('AD010', {
        line: mergeableMicroJobs[0].line,
        jobId: null,
        messageEn: `${mergeableMicroJobs.length} lightweight jobs (${jobIdsText}, each <= 3 steps) each pay GitHub's runner boot overhead and 1-minute ceiling rounding tax.`,
        messageZh: `存在 ${mergeableMicroJobs.length} 个轻量独立微 Job（${jobIdsText}，均 <= 3 步且无复杂矩阵），每个 Job 都会单独触发开机开销与整分钟向上取整计费税。`,
        fixHintEn:
          'Combine fast sequential checks (e.g. lint, typecheck, format) into steps of a single job on the same runner.',
        fixHintZh:
          '将同一 Runner 上的轻量检查（如 lint、typecheck、format）合并为单个 Job 内的连续步骤。',
        estMonthlySavingsUsd: microSavingsUsd,
        autoFixable: false,
      })
    );
  }

  // AD018: High-frequency schedule cron (every <= 60 minutes)
  if (triggers.includes('schedule') && triggerDetails.schedule) {
    for (const item of triggerDetails.schedule.crons || []) {
      const analysis = analyzeCronExpression(item.cron);
      if (analysis && analysis.isHighFrequency) {
        const baselineRunCost = Math.max(0.012, singleWorkflowRunCost);
        const estSavings = analysis.estimatedMonthlyRuns * 0.85 * baselineRunCost;
        findings.push(
          makeFinding('AD018', {
            line: item.line,
            jobId: null,
            messageEn: `Schedule cron \`${item.cron}\` runs every <= ${analysis.minIntervalMinutes} min (~${analysis.estimatedMonthlyRuns} runs/month), burning CI minutes 24/7.`,
            messageZh: `定时任务 \`${item.cron}\` 最短间隔仅 ${analysis.minIntervalMinutes} 分钟（约 ${analysis.estimatedMonthlyRuns} 次/月），全天候高频空转烧钱。`,
            fixHintEn:
              'Relax cron cadence to every 6–24 hours (e.g. `0 3 * * *`) or switch to event-driven triggers.',
            fixHintZh:
              '将 cron 频率放宽至每 6~24 小时一次（如 `0 3 * * *`），或改为事件驱动触发。',
            estMonthlySavingsUsd: estSavings,
            autoFixable: false,
          })
        );
      }
    }
  }

  // -------------------------------------------------------------------------
  // Job-level and Step-level rules
  // -------------------------------------------------------------------------

  for (const job of parsed.jobs) {
    const metrics = jobMetrics.get(job.id);
    const rate = metrics.rate;
    const isReusableCaller = Boolean(job.uses && !job.runsOnLine && job.stepCount === 0);

    // Reusable workflow pinned to @main/@master (AD016)
    if (job.uses && isMutableBranchRef(job.uses)) {
      findings.push(
        makeFinding('AD016', {
          line: job.usesLine || job.line,
          jobId: job.id,
          messageEn: `Reusable workflow \`${job.uses}\` is pinned to a mutable branch.`,
          messageZh: `复用工作流 \`${job.uses}\` 绑定在易变分支，存在供应链漂移与突发性破坏风险。`,
          fixHintEn: 'Pin to an immutable release tag (e.g. `@v1`) or full 40-char commit SHA.',
          fixHintZh: '将其锁定到不可变发布标签（如 `@v1`）或完整 40 位 Commit SHA。',
          estMonthlySavingsUsd: 0,
          autoFixable: false,
        })
      );
    }

    // AD001: Missing timeout-minutes (skip reusable workflow caller jobs where GitHub forbids timeout-minutes)
    if (!isReusableCaller && job.timeoutMinutes === null) {
      const hangSavings = Math.max(0.4, runs * 0.004 * 345 * Math.max(rate, RUNNER_RATE_USD.linux));
      findings.push(
        makeFinding('AD001', {
          line: job.line,
          jobId: job.id,
          messageEn: `Job \`${job.id}\` has no \`timeout-minutes\`, defaulting to 360 minutes (6 hours) if a step hangs.`,
          messageZh: `Job \`${job.id}\` 未设置 \`timeout-minutes\`，一旦步骤卡死将按默认 360 分钟（6 小时）持续计费。`,
          fixHintEn: 'Set an explicit `timeout-minutes: 15` (or 20 for heavier builds) on this job.',
          fixHintZh: '为该 Job 显式添加 `timeout-minutes: 15`（重型构建可设 20）。',
          estMonthlySavingsUsd: hangSavings,
          autoFixable: true,
        })
      );
    }

    const jobCombinedText = [
      job.id,
      job.name,
      ...job.steps.map((s) => `${s.name} ${s.uses} ${s.run} ${JSON.stringify(s.withObj || {})}`),
    ].join('\n');

    // AD003: Expensive macOS runner on non-Apple job
    if (job.runnerInfo.hasMacos && !APPLE_SIGNAL_RE.test(jobCombinedText)) {
      const macComboCount = Math.max(1, Math.round(job.matrixSize * job.runnerInfo.macosRatio));
      const macMonthlyCost = metrics.singleInstanceMin * macComboCount * RUNNER_RATE_USD.macos * runs;
      findings.push(
        makeFinding('AD003', {
          line: job.runsOnLine || job.line,
          jobId: job.id,
          messageEn: `Job \`${job.id}\` runs on \`${job.runsOn}\` ($0.062/min, ~10x Linux) with no Apple/Xcode/iOS/macOS build commands detected.`,
          messageZh: `Job \`${job.id}\` 使用昂贵的 \`${job.runsOn}\`（$0.062/分钟，约 Linux 的 10 倍），但未检测到 Xcode/iOS/macOS 专属构建命令。`,
          fixHintEn: 'Switch `runs-on` to `ubuntu-latest` ($0.006/min) to cut this job bill by ~90%.',
          fixHintZh: '将 `runs-on` 改为 `ubuntu-latest`（$0.006/分钟），可立即砍掉该 Job 约 90% 费用。',
          estMonthlySavingsUsd: macMonthlyCost * 0.9,
          autoFixable: false,
        })
      );
    }

    // AD004: Windows runner on pure cross-platform JS/Python/Go job
    const hasCrossPlatformSetup =
      job.steps.some((s) =>
        /^actions\/setup-(?:node|python|go)@/i.test(s.uses)
      ) || CROSS_PLATFORM_SIGNAL_RE.test(jobCombinedText);
    const hasWindowsShell = job.steps.some(
      (s) => s.shell.toLowerCase() === 'cmd' || s.shell.toLowerCase() === 'powershell'
    );
    if (
      job.runnerInfo.hasWindows &&
      hasCrossPlatformSetup &&
      !WINDOWS_SIGNAL_RE.test(jobCombinedText) &&
      !hasWindowsShell
    ) {
      const winComboCount = Math.max(1, Math.round(job.matrixSize * job.runnerInfo.windowsRatio));
      const winDiffSavings =
        metrics.singleInstanceMin *
        winComboCount *
        (RUNNER_RATE_USD.windows - RUNNER_RATE_USD.linux) *
        runs;
      findings.push(
        makeFinding('AD004', {
          line: job.runsOnLine || job.line,
          jobId: job.id,
          messageEn: `Job \`${job.id}\` runs a cross-platform JS/Python/Go workload on \`${job.runsOn}\` ($0.010/min) without Windows-specific tooling.`,
          messageZh: `Job \`${job.id}\` 在 \`${job.runsOn}\`（$0.010/分钟）上执行纯跨平台 JS/Python/Go 任务，且未依赖 Windows 专属工具链。`,
          fixHintEn: 'Switch `runs-on` to `ubuntu-latest` ($0.006/min) for 40% cheaper and faster runs.',
          fixHintZh: '切换为 `ubuntu-latest`（$0.006/分钟），成本直降 40% 且启动更快。',
          estMonthlySavingsUsd: winDiffSavings,
          autoFixable: false,
        })
      );
    }

    // AD009: Large unbounded strategy.matrix (>= 6 combinations)
    if (job.matrixSize >= 6) {
      const guardsPr =
        /\bgithub\.event_name\s*!=\s*['"]pull_request['"]/i.test(job.ifExpr) &&
        job.strategy.maxParallel !== null;
      if (!guardsPr) {
        const failFastNoteEn = !job.strategy.failFast
          ? ' with `fail-fast: false` keeping all legs running after failures'
          : hasPr
            ? ' running unbounded on every pull request'
            : ' without `max-parallel` throttling';
        const failFastNoteZh = !job.strategy.failFast
          ? '且设置了 `fail-fast: false`（失败后仍跑完所有分支）'
          : hasPr
            ? '且在每次 PR 上全量无界执行'
            : '且未配置 `max-parallel` 限流';
        const savedCombos = Math.max(2, job.matrixSize - 2);
        const estSavings =
          metrics.singleInstanceMin * savedCombos * 0.5 * Math.max(rate, RUNNER_RATE_USD.linux) * runs;

        findings.push(
          makeFinding('AD009', {
            line: job.strategy.matrixLine || job.line,
            jobId: job.id,
            messageEn: `Job \`${job.id}\` expands to ${job.matrixSize} matrix combinations${failFastNoteEn}.`,
            messageZh: `Job \`${job.id}\` 的 \`strategy.matrix\` 展开为 ${job.matrixSize} 组并行任务${failFastNoteZh}。`,
            fixHintEn:
              'Run a minimal 1-2 combo matrix on PRs, reserve the full matrix for `main`/nightly, and keep `fail-fast: true`.',
            fixHintZh:
              'PR 阶段收敛到 1~2 组核心版本矩阵，完整矩阵留给主干或夜间构建，并保持 `fail-fast: true`。',
            estMonthlySavingsUsd: estSavings,
            autoFixable: false,
          })
        );
      }
    }

    // Job-level cache signals for AD005 / AD006 / AD007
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
    const hasAnyCacheAction = job.steps.some((s) =>
      s.uses.toLowerCase().startsWith('actions/cache')
    );
    const hasRustCache = job.steps.some((s) =>
      /rust-cache|sccache/i.test(s.uses) ||
      (s.uses.toLowerCase().startsWith('actions/cache') &&
        /cargo|target|\.rustup/i.test(JSON.stringify(s.withObj || {})))
    );

    let goSetupSeen = false;
    let goSetupHasExplicitTrueCache = false;
    let goCommandLine = null;
    let rustCommandLine = null;

    const isReleaseOrHistoryContext = RELEASE_OR_HISTORY_RE.test(
      `${filename} ${workflowName} ${jobCombinedText}`
    );

    for (const step of job.steps) {
      const usesLower = step.uses.toLowerCase();

      // AD005: actions/setup-node without cache
      if (usesLower.startsWith('actions/setup-node@')) {
        const cacheVal = step.withObj?.cache;
        const hasStepCache =
          cacheVal !== undefined && cacheVal !== null && cacheVal !== false && String(cacheVal).trim() !== '';
        if (!hasStepCache && !hasManualNodeCache) {
          findings.push(
            makeFinding('AD005', {
              line: step.usesLine,
              jobId: job.id,
              messageEn: `\`${step.uses}\` in job \`${job.id}\` does not enable built-in \`cache:\` (npm/yarn/pnpm).`,
              messageZh: `Job \`${job.id}\` 中的 \`${step.uses}\` 未配置 \`cache:\`，每次构建都会重新下载 Node 依赖。`,
              fixHintEn: "Add `cache: 'npm'` (or `'pnpm'` / `'yarn'`) under `with:`.",
              fixHintZh: "在 `with:` 下添加 `cache: 'npm'`（或 `'pnpm'` / `'yarn'`）。",
              estMonthlySavingsUsd: 1.0 * job.matrixSize * Math.max(rate, RUNNER_RATE_USD.linux) * runs,
              autoFixable: true,
            })
          );
        }
      }

      // AD006: actions/setup-python without cache
      if (usesLower.startsWith('actions/setup-python@')) {
        const cacheVal = step.withObj?.cache;
        const hasStepCache =
          cacheVal !== undefined && cacheVal !== null && cacheVal !== false && String(cacheVal).trim() !== '';
        if (!hasStepCache && !hasManualPythonCache) {
          findings.push(
            makeFinding('AD006', {
              line: step.usesLine,
              jobId: job.id,
              messageEn: `\`${step.uses}\` in job \`${job.id}\` does not enable built-in \`cache:\` (pip/poetry/pipenv).`,
              messageZh: `Job \`${job.id}\` 中的 \`${step.uses}\` 未配置 \`cache:\`，每次运行都会重复拉取 Python 包。`,
              fixHintEn: "Add `cache: 'pip'` under `with:`.",
              fixHintZh: "在 `with:` 下添加 `cache: 'pip'` 开启 pip 依赖缓存。",
              estMonthlySavingsUsd: 1.0 * job.matrixSize * Math.max(rate, RUNNER_RATE_USD.linux) * runs,
              autoFixable: true,
            })
          );
        }
      }

      // Track Go / Rust signals for AD007
      if (usesLower.startsWith('actions/setup-go@')) {
        goSetupSeen = true;
        if (step.withObj?.cache === true || String(step.withObj?.cache).toLowerCase() === 'true') {
          goSetupHasExplicitTrueCache = true;
        } else if (goCommandLine === null) {
          goCommandLine = step.usesLine;
        }
      }
      if (step.run && /\bgo\s+(?:build|test|mod\s+download|vet|install)\b/.test(step.run)) {
        if (goCommandLine === null) goCommandLine = step.runLine;
      }
      if (
        (step.run && /\bcargo\s+(?:build|test|check|clippy|nextest|run)\b/.test(step.run)) ||
        /dtolnay\/rust-toolchain|actions-rs\/toolchain/i.test(step.uses)
      ) {
        if (rustCommandLine === null) rustCommandLine = step.run ? step.runLine : step.usesLine;
      }

      // AD008: npm install instead of npm ci
      if (step.run && hasBareNpmInstall(step.run)) {
        findings.push(
          makeFinding('AD008', {
            line: step.runLine,
            jobId: job.id,
            messageEn: `Step in job \`${job.id}\` runs \`npm install\` instead of deterministic, faster \`npm ci\`.`,
            messageZh: `Job \`${job.id}\` 中使用了 \`npm install\`，在 CI 环境下比 \`npm ci\` 更慢且可能漂移锁文件。`,
            fixHintEn: 'Replace standalone `npm install` with `npm ci`.',
            fixHintZh: '将独立安装的 `npm install` 替换为 `npm ci`。',
            estMonthlySavingsUsd: 0.5 * job.matrixSize * Math.max(rate, RUNNER_RATE_USD.linux) * runs,
            autoFixable: true,
          })
        );
      }

      // AD012: actions/checkout with fetch-depth: 0
      if (usesLower.startsWith('actions/checkout@') && !isReleaseOrHistoryContext) {
        const fd = step.withObj?.['fetch-depth'];
        if (fd === 0 || String(fd).trim() === '0') {
          findings.push(
            makeFinding('AD012', {
              line: step.usesLine,
              jobId: job.id,
              messageEn: `\`${step.uses}\` sets \`fetch-depth: 0\`, cloning full git history on every run without a release/changelog/sonar use case.`,
              messageZh: `\`${step.uses}\` 设置了 \`fetch-depth: 0\` 拉取完整 Git 历史，拖慢 Checkout 且未见发布/Sonar 等必需场景。`,
              fixHintEn: 'Remove `fetch-depth: 0` (defaults to shallow clone `fetch-depth: 1`).',
              fixHintZh: '移除 `fetch-depth: 0`，使用默认的浅克隆（`fetch-depth: 1`）提速 Checkout。',
              estMonthlySavingsUsd: 0.4 * job.matrixSize * Math.max(rate, RUNNER_RATE_USD.linux) * runs,
              autoFixable: false,
            })
          );
        }
      }

      // AD014: Docker build without GHA layer cache
      if (usesLower.startsWith('docker/build-push-action@')) {
        const hasDockerCache = Boolean(
          step.withObj?.['cache-from'] || step.withObj?.['cache-to']
        );
        if (!hasDockerCache) {
          findings.push(
            makeFinding('AD014', {
              line: step.usesLine,
              jobId: job.id,
              messageEn: `\`${step.uses}\` in job \`${job.id}\` has no \`cache-from\` / \`type=gha\` layer caching configured.`,
              messageZh: `Job \`${job.id}\` 的 \`${step.uses}\` 未配置 \`cache-from: type=gha\` 分层缓存，每次均从零重建镜像层。`,
              fixHintEn: 'Add `cache-from: type=gha` and `cache-to: type=gha,mode=max` under `with:`.',
              fixHintZh: '在 `with:` 中添加 `cache-from: type=gha` 与 `cache-to: type=gha,mode=max`。',
              estMonthlySavingsUsd: 2.0 * job.matrixSize * Math.max(rate, RUNNER_RATE_USD.linux) * runs,
              autoFixable: false,
            })
          );
        }
      } else if (
        step.run &&
        /\bdocker\s+(?:buildx\s+)?build\b/.test(step.run) &&
        !/--cache-from|type=gha/i.test(step.run)
      ) {
        findings.push(
          makeFinding('AD014', {
            line: step.runLine,
            jobId: job.id,
            messageEn: `Raw \`docker build\` command in job \`${job.id}\` lacks \`--cache-from\` / GHA layer cache.`,
            messageZh: `Job \`${job.id}\` 中的 \`docker build\` 命令未配置 \`--cache-from\` 或 GHA 缓存层，镜像构建耗时高。`,
            fixHintEn: 'Migrate to `docker/build-push-action` with `cache-from: type=gha` and `cache-to: type=gha,mode=max`.',
            fixHintZh: '建议改用 `docker/build-push-action` 并启用 `type=gha` 分层缓存，或传入 `--cache-from`。',
            estMonthlySavingsUsd: 2.0 * job.matrixSize * Math.max(rate, RUNNER_RATE_USD.linux) * runs,
            autoFixable: false,
          })
        );
      }

      // AD016: Third-party Action pinned to mutable @main or @master
      if (step.uses && isMutableBranchRef(step.uses)) {
        findings.push(
          makeFinding('AD016', {
            line: step.usesLine,
            jobId: job.id,
            messageEn: `Action \`${step.uses}\` is pinned to mutable branch \`@${step.uses.split('@').pop()}\`, risking supply-chain tampering or sudden breakage.`,
            messageZh: `Action \`${step.uses}\` 绑定在易变分支 \`@${step.uses.split('@').pop()}\`，存在供应链投毒与上游改动直接破坏构建的风险。`,
            fixHintEn: 'Pin the action to a fixed major tag (e.g. `@v4`) or immutable 40-char commit SHA.',
            fixHintZh: '将其锁定到明确的版本标签或不可变 40 位 Commit SHA。',
            estMonthlySavingsUsd: 0,
            autoFixable: false,
          })
        );
      }

      // AD017: Deprecated/legacy Node16 Action majors
      const dep = matchDeprecatedAction(step.uses);
      if (dep) {
        findings.push(
          makeFinding('AD017', {
            line: step.usesLine,
            jobId: job.id,
            messageEn: `Action \`${step.uses}\` uses a legacy Node16-era major version; upgrade to \`${dep.action}@${dep.targetRef}\`.`,
            messageZh: `Action \`${step.uses}\` 使用了已过时的旧主版本（Node16 时代），建议升级到 \`${dep.action}@${dep.targetRef}\`。`,
            fixHintEn: `Update \`${step.uses}\` to \`${dep.action}@${dep.targetRef}\`.`,
            fixHintZh: `将 \`${step.uses}\` 升级为 \`${dep.action}@${dep.targetRef}\`。`,
            estMonthlySavingsUsd: 0.25 * job.matrixSize * Math.max(rate, RUNNER_RATE_USD.linux) * runs,
            autoFixable: true,
          })
        );
      }
    }

    // Emit AD007 for Go and/or Rust if missing cache
    if ((goSetupSeen || goCommandLine !== null) && !goSetupHasExplicitTrueCache && !hasAnyCacheAction) {
      findings.push(
        makeFinding('AD007', {
          line: goCommandLine || job.line,
          jobId: job.id,
          messageEn: `Go job \`${job.id}\` does not explicitly configure \`cache: true\` on \`actions/setup-go\` or an \`actions/cache\` step.`,
          messageZh: `Go 任务 \`${job.id}\` 未显式在 \`actions/setup-go\` 中启用 \`cache: true\` 或配置 \`actions/cache\`。`,
          fixHintEn: 'Use `actions/setup-go@v5` with `cache: true` under `with:`.',
          fixHintZh: '在 `actions/setup-go@v5` 的 `with:` 中显式配置 `cache: true`。',
          estMonthlySavingsUsd: 1.2 * job.matrixSize * Math.max(rate, RUNNER_RATE_USD.linux) * runs,
          autoFixable: false,
        })
      );
    }

    if (rustCommandLine !== null && !hasRustCache) {
      findings.push(
        makeFinding('AD007', {
          line: rustCommandLine,
          jobId: job.id,
          messageEn: `Rust/Cargo job \`${job.id}\` lacks \`Swatinem/rust-cache\` or \`actions/cache\`, recompiling crates from scratch every run.`,
          messageZh: `Rust/Cargo 任务 \`${job.id}\` 未配置 \`Swatinem/rust-cache\` 或 \`actions/cache\`，每次构建都将从零编译依赖 crate。`,
          fixHintEn: 'Add `- uses: Swatinem/rust-cache@v2` right after toolchain setup.',
          fixHintZh: '在工具链配置后添加 `- uses: Swatinem/rust-cache@v2`。',
          estMonthlySavingsUsd: 2.0 * job.matrixSize * Math.max(rate, RUNNER_RATE_USD.linux) * runs,
          autoFixable: false,
        })
      );
    }
  }

  const activeFindings =
    ignoredRuleSet.size > 0
      ? findings.filter((f) => !ignoredRuleSet.has(String(f.ruleId || '').toUpperCase()))
      : findings;

  // Deterministic ordering: severity -> line -> ruleId
  activeFindings.sort((a, b) => {
    const sDiff = (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9);
    if (sDiff !== 0) return sDiff;
    if (a.line !== b.line) return a.line - b.line;
    return a.ruleId.localeCompare(b.ruleId);
  });

  // Score calculation: 100 - sum(deductions), clamped [0, 100]
  let score = 100;
  const summary = { critical: 0, high: 0, medium: 0, low: 0, total: activeFindings.length };
  let totalSavings = 0;

  for (const f of activeFindings) {
    score -= SCORE_DEDUCTION[f.severity] ?? 0;
    if (f.severity in summary) summary[f.severity] += 1;
    totalSavings += f.estMonthlySavingsUsd;
  }

  score = Math.max(0, Math.min(100, score));

  return {
    filename,
    path,
    workflowName,
    triggers,
    jobs: jobsSummary,
    findings: activeFindings,
    score,
    estMonthlySavingsUsd: roundUsd(totalSavings),
    summary,
  };
}

function isMutableBranchRef(uses) {
  if (!uses || uses.startsWith('./') || uses.startsWith('../') || uses.startsWith('docker://')) {
    return false;
  }
  return /^[^/\s]+\/[^@\s]+@(?:main|master)$/i.test(uses.trim());
}
