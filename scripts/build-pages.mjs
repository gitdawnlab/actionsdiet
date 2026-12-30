#!/usr/bin/env node
/**
 * ActionsDiet v1.1.0 — Static GitHub Pages Playground Builder
 * Zero external dependencies, pure Node.js ESM, MIT open source.
 *
 * Builds a self-contained static bundle in `dist-pages/` that runs 100%
 * client-side in any modern browser (including under GitHub Pages subpaths
 * such as `https://gitdawnlab.github.io/actionsdiet/`).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const WEB_DIR = path.join(ROOT_DIR, 'src', 'web');
const ENGINE_DIR = path.join(ROOT_DIR, 'src', 'engine');
const SAMPLES_DIR = path.join(ROOT_DIR, 'samples');
const OUT_DIR = path.join(ROOT_DIR, 'dist-pages');

const BROWSER_ENGINE_FILES = [
  'sha256.mjs',
  'workflow-auditor.mjs',
  'patch-generator.mjs',
  'billing-analyzer.mjs',
  'runner-simulator.mjs',
  'report-exporter.mjs',
];

const NODE_IMPORT_RE = /(?:from\s+['"]node:|import\s*\(\s*['"]node:|require\s*\(\s*['"]node:)/;

function copyDirRecursive(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  let count = 0;
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.name === '.DS_Store') continue;
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      count += copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
      count += 1;
    }
  }
  return count;
}

function buildStaticIndexHtml(sourceHtml) {
  let html = sourceHtml
    .replace(/href="\/favicon\.svg"/g, 'href="./favicon.svg"')
    .replace(/href="\/styles\.css"/g, 'href="./styles.css"')
    .replace(/src="\/app\.mjs"/g, 'src="./app.mjs"');

  const appScriptTag = '<script type="module" src="./app.mjs"></script>';
  if (!html.includes(appScriptTag)) {
    throw new Error('Could not locate <script type="module" src="./app.mjs"></script> in src/web/index.html');
  }

  const staticHook = [
    '  <script>window.__ACTIONSDIET_STATIC__ = true;</script>',
    '  <script type="module" src="./browser-backend.mjs"></script>',
    `  ${appScriptTag}`,
  ].join('\n');

  html = html.replace(/^[ \t]*<script type="module" src="\.\/app\.mjs"><\/script>/m, staticHook);
  return html;
}

function computeDirSizeBytes(dirPath) {
  let total = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) total += computeDirSizeBytes(full);
    else if (entry.isFile()) total += fs.statSync(full).size;
  }
  return total;
}

function main() {
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 1. Copy src/web/* (transforming index.html for static GitHub Pages mode)
  let copiedCount = 0;
  for (const entry of fs.readdirSync(WEB_DIR, { withFileTypes: true })) {
    if (!entry.isFile() || entry.name === '.DS_Store') continue;
    const srcPath = path.join(WEB_DIR, entry.name);
    const destPath = path.join(OUT_DIR, entry.name);
    if (entry.name === 'index.html') {
      const rawHtml = fs.readFileSync(srcPath, 'utf8');
      const staticHtml = buildStaticIndexHtml(rawHtml);
      fs.writeFileSync(destPath, staticHtml, 'utf8');
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
    copiedCount += 1;
  }

  // 2. Copy browser-safe pure ESM engine modules into dist-pages/engine/
  const outEngineDir = path.join(OUT_DIR, 'engine');
  fs.mkdirSync(outEngineDir, { recursive: true });
  for (const filename of BROWSER_ENGINE_FILES) {
    const srcPath = path.join(ENGINE_DIR, filename);
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Missing required browser engine module: src/engine/${filename}`);
    }
    const content = fs.readFileSync(srcPath, 'utf8');
    if (NODE_IMPORT_RE.test(content)) {
      throw new Error(`Engine module src/engine/${filename} contains a node:* import and cannot run in browsers!`);
    }
    fs.writeFileSync(path.join(outEngineDir, filename), content, 'utf8');
    copiedCount += 1;
  }

  // 3. Copy samples/* into dist-pages/samples/ and write workflow manifest.json
  const outSamplesDir = path.join(OUT_DIR, 'samples');
  copiedCount += copyDirRecursive(SAMPLES_DIR, outSamplesDir);

  const workflowsDir = path.join(SAMPLES_DIR, 'workflows');
  const workflowFiles = fs.existsSync(workflowsDir)
    ? fs
        .readdirSync(workflowsDir, { withFileTypes: true })
        .filter((e) => e.isFile() && /\.ya?ml$/i.test(e.name))
        .map((e) => e.name)
        .sort()
    : [];
  fs.writeFileSync(
    path.join(outSamplesDir, 'manifest.json'),
    `${JSON.stringify({ workflows: workflowFiles }, null, 2)}\n`,
    'utf8'
  );
  copiedCount += 1;

  // 4. Write .nojekyll so GitHub Pages serves dotfiles / ESM cleanly
  fs.writeFileSync(path.join(OUT_DIR, '.nojekyll'), '', 'utf8');
  copiedCount += 1;

  const totalKb = (computeDirSizeBytes(OUT_DIR) / 1024).toFixed(1);
  console.log(
    `[build-pages] Built ActionsDiet static playground in dist-pages/ (${copiedCount} files, ${totalKb} KB, ${BROWSER_ENGINE_FILES.length} browser-safe engines, ${workflowFiles.length} sample workflows).`
  );
}

main();
