#!/usr/bin/env node
/** Scan a directory of decision-board HTMLs and render a landing-page index. */
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { sanitizeHtml } from './lib/sanitize-html.mjs';
import { CODES, die, formatError } from './lib/errors.mjs';
import { isInvokedAsCli, GENERATOR_VERSION } from './render.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const PKG_ROOT = resolve(__dirname, '..');

const ISLAND_RE = /<script type="application\/json" id="board-data">([\s\S]*?)<\/script>/;

export function computeCounts(items, diskDec) {
  const counts = { total: items.length, accept: 0, reject: 0, done: 0, blocked: 0, partial: 0, failed: 0 };
  for (const it of items) {
    const d = diskDec[it.id];
    if (d && typeof d.status === 'string' && counts[d.status] !== undefined) {
      counts[d.status]++;
    }
    if (it.outcome && typeof it.outcome.status === 'string' && counts[it.outcome.status] !== undefined) {
      counts[it.outcome.status]++;
    }
  }
  return counts;
}

export function scanBoards(rootDir) {
  const result = [];
  let entries;
  try { entries = readdirSync(rootDir); }
  catch { return result; }
  for (const name of entries) {
    const dir = join(rootDir, name);
    let isDir;
    try { isDir = statSync(dir).isDirectory(); }
    catch { continue; }
    if (!isDir) continue;
    const fp = join(dir, 'board.html');
    let html;
    try { html = readFileSync(fp, 'utf-8'); }
    catch { continue; }
    const m = ISLAND_RE.exec(html);
    if (!m) {
      process.stderr.write(`[render-index] skip ${fp}: no JSON island\n`);
      continue;
    }
    let data;
    try { data = JSON.parse(m[1]); }
    catch (e) {
      process.stderr.write(`[render-index] skip ${fp}: ${e.message}\n`);
      continue;
    }
    result.push({
      slug: name,
      path: fp,
      title: String(data.title || name),
      id: data.id || null,
      renderedAt: (data.__meta && data.__meta.renderedAt) || null,
      itemCount: (data.items || []).length,
      counts: computeCounts(data.items || [], data.__diskDecisions || {})
    });
  }
  result.sort((a, b) => String(b.renderedAt || '').localeCompare(String(a.renderedAt || '')));
  return result;
}

export function renderIndex(boards) {
  const tmplPath = join(PKG_ROOT, 'templates/index.html');
  let tmpl;
  try { tmpl = readFileSync(tmplPath, 'utf-8'); }
  catch (e) {
    const err = new Error('templates/index.html not found: ' + e.message);
    err.code = CODES.FILE_NOT_FOUND;
    throw err;
  }
  if (!tmpl.includes('{{INDEX_DATA}}')) {
    const err = new Error('templates/index.html 缺少 {{INDEX_DATA}} 占位符');
    err.code = CODES.TEMPLATE_PLACEHOLDER_MISSING;
    throw err;
  }
  const data = {
    generatedAt: new Date().toISOString(),
    generatorVersion: GENERATOR_VERSION,
    boardCount: boards.length,
    boards: boards.map((b) => ({ ...b, title: sanitizeHtml(b.title) }))
  };
  const json = JSON.stringify(data, null, 2).replace(/<\/script>/gi, '<\\/script>');
  return tmpl
    .replace('{{GENERATOR_VERSION}}', GENERATOR_VERSION)
    .replace('{{INDEX_DATA}}', json);
}

function parseArgs(argv) {
  const args = { root: '/tmp/decision-board', out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') args.root = argv[++i];
    else if (a === '--out' || a === '-o') args.out = argv[++i];
    else if (a === '--help' || a === '-h') { printHelp(); process.exit(0); }
    else die(CODES.ARG_INVALID, `unknown arg: ${a}`, '使用 --help 查看用法');
  }
  return args;
}

function printHelp() {
  process.stdout.write(`Usage: render-index.mjs [options]

Options:
      --root <dir>        decision-board 根目录（默认 /tmp/decision-board）
  -o, --out <path>        输出 index HTML 路径（默认 <root>/index.html）
  -h, --help              显示帮助
`);
}

function runCli() {
  const args = parseArgs(process.argv.slice(2));
  const root = resolve(args.root);
  const boards = scanBoards(root);
  const out = args.out || join(root, 'index.html');
  const absOut = isAbsolute(out) ? out : resolve(out);
  mkdirSync(dirname(absOut), { recursive: true });
  let html;
  try { html = renderIndex(boards); }
  catch (e) {
    const code = e.code && CODES[e.code] ? e.code : CODES.FILE_NOT_FOUND;
    process.stderr.write(formatError(code, e.message, null) + '\n');
    process.exit(1);
  }
  writeFileSync(out, html);
  process.stdout.write(`✓ rendered ${out} (${boards.length} boards)\nfile://${absOut}\n`);
}

if (isInvokedAsCli(import.meta.url, process.argv[1])) {
  runCli();
}
