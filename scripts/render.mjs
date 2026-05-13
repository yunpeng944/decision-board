#!/usr/bin/env node
/** Render items.json into an interactive HTML decision-board with disk-backed decisions/outcomes. */
import { readFileSync, writeFileSync, realpathSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { validate } from './lib/validator.mjs';
import { sanitizeHtml } from './lib/sanitize-html.mjs';
import { loadSnippets } from './lib/snippet-loader.mjs';
import {
  nowIso,
  mergeOutcomesIntoItems,
  buildOutcomesHtml,
  MARKER_START,
  MARKER_END
} from './lib/outcome-merge.mjs';
import { CODES, die, formatError } from './lib/errors.mjs';
import { patchHtmlDone, patchHtmlSnippets, OUTCOME_BADGES } from './lib/html-patch.mjs';
import { readLastSnapshot, writeSnapshot, appendHistoryIfChanged } from './lib/decisions-history.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const PKG_ROOT = resolve(__dirname, '..');
const PKG = JSON.parse(readFileSync(join(PKG_ROOT, 'package.json'), 'utf-8'));
export const GENERATOR_VERSION = PKG.version;

export function slugify(s) {
  return (String(s || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)) || 'decision-board';
}

function sanitizeBoardData(data) {
  if (data.subtitle) data.subtitle = sanitizeHtml(data.subtitle);
  if (data.method) data.method = sanitizeHtml(data.method);
  for (const f of data.items || []) {
    if (f.why) f.why = sanitizeHtml(f.why);
    if (f.proposal) f.proposal = sanitizeHtml(f.proposal);
    // outcome.summary 由 mergeOutcomesIntoItems 在更早环节 sanitize（覆盖 outcomes-only 路径）
  }
  for (const s of data.sources || []) {
    if (s.note) s.note = sanitizeHtml(s.note);
  }
  return data;
}

/**
 * Load disk artifacts (decisions, summaries, diffs/) from board-dir if present.
 * Also extracts prior outcome.completedAt from any existing board.html in the
 * same directory so full re-renders stay strictly idempotent on timestamps.
 * Per-file overrides take precedence over board-dir lookup. Returns empty defaults when missing.
 */
function loadBoardArtifacts(boardDir, overrides = {}) {
  const result = { decisions: {}, summaries: {}, diffsDir: null, previousCompletedAt: {} };
  const decPath = overrides.decisions || (boardDir && join(boardDir, 'decisions.json'));
  if (decPath && existsSync(decPath)) {
    try {
      const raw = JSON.parse(readFileSync(decPath, 'utf-8'));
      const dec = raw.decisions || raw;
      if (dec && typeof dec === 'object' && !Array.isArray(dec)) {
        for (const [id, v] of Object.entries(dec)) {
          if (v && typeof v === 'object' && typeof v.status === 'string') {
            result.decisions[id] = {
              status: v.status,
              notes: typeof v.notes === 'string' ? v.notes : '',
              // agentNotes accepts HTML subset, must be sanitized at load time
              // (与 sanitizeBoardData 对称: server-side 一次清理后存进 JSON 岛, 浏览器直接 innerHTML)
              agentNotes: typeof v.agentNotes === 'string' ? sanitizeHtml(v.agentNotes) : ''
            };
          }
        }
      }
    } catch { /* tolerate malformed disk artifacts; treat as missing */ }
  }
  const sumPath = overrides.summaries || (boardDir && join(boardDir, 'summaries.json'));
  if (sumPath && existsSync(sumPath)) {
    try {
      const raw = JSON.parse(readFileSync(sumPath, 'utf-8'));
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        result.summaries = raw;
      }
    } catch { /* tolerate */ }
  }
  const diffsDir = overrides.diffsDir || (boardDir && join(boardDir, 'diffs'));
  if (diffsDir && existsSync(diffsDir)) {
    result.diffsDir = diffsDir;
  }
  // Carry over outcome.completedAt from prior board.html (if any) — strict idempotency on reruns.
  // Prefer the actual --out path when given; fall back to boardDir/board.html for the default layout.
  const prevHtml = overrides.prevHtml || (boardDir && join(boardDir, 'board.html'));
  if (prevHtml && existsSync(prevHtml)) {
    try {
      const html = readFileSync(prevHtml, 'utf-8');
      const m = /<script type="application\/json" id="board-data">([\s\S]*?)<\/script>/.exec(html);
      if (m) {
        const prev = JSON.parse(m[1]);
        for (const it of prev.items || []) {
          if (it.outcome && typeof it.outcome.completedAt === 'string') {
            result.previousCompletedAt[it.id] = it.outcome.completedAt;
          }
        }
      }
    } catch { /* tolerate corrupted/old HTML; treat as no prior timestamps */ }
  }
  return result;
}

export function renderBoard(data, options = {}) {
  const {
    snippets = true,
    projectRoot = process.cwd(),
    meta = null,
    boardDir = null,
    decisionsOverride = null,
    summariesOverride = null,
    diffsDirOverride = null,
    autoReload = false,
    watchInterval = 2
  } = options;

  const schemaPath = join(PKG_ROOT, 'references/items.schema.json');
  const schema = JSON.parse(readFileSync(schemaPath, 'utf-8'));
  const errors = validate(data, schema);
  if (errors.length > 0) {
    const detail = errors.map((e) => `  [${e.path}] ${e.error}`).join('\n');
    const err = new Error('items schema 校验失败:\n' + detail);
    err.code = CODES.INVALID_ITEMS_FORMAT;
    err.errors = errors;
    throw err;
  }
  if (snippets) {
    data.items = loadSnippets(data.items, projectRoot);
  }

  // Load disk artifacts (decisions / summaries / diffs/)
  const prevHtmlPath = (meta && meta.paths && meta.paths.html)
    || (boardDir && join(boardDir, 'board.html'));
  const artifacts = loadBoardArtifacts(boardDir, {
    decisions: decisionsOverride,
    summaries: summariesOverride,
    diffsDir: diffsDirOverride,
    prevHtml: prevHtmlPath
  });

  // Inject __diskDecisions (always present, even if empty — template reads it without guard)
  data.__diskDecisions = artifacts.decisions;

  // Seed prior completedAt so mergeOutcomesIntoItems can preserve first-completion timestamps
  // even on full re-renders where data.items comes fresh from items.json (no outcome field).
  for (const f of data.items || []) {
    const prevTs = artifacts.previousCompletedAt[f.id];
    if (prevTs && !f.outcome) {
      f.outcome = { completedAt: prevTs };
    }
  }

  // Merge outcomes into items (writes f.outcome only)
  const completedAt = nowIso();
  const outcomes = mergeOutcomesIntoItems(
    data.items || [],
    artifacts.decisions,
    artifacts.summaries,
    artifacts.diffsDir,
    completedAt
  );

  data = sanitizeBoardData(data);

  // Embed runtime metadata so the HTML knows its own paths
  const existingMeta = (data.__meta && typeof data.__meta === 'object') ? data.__meta : {};
  data.__meta = {
    ...existingMeta,
    paths: { ...(existingMeta.paths || {}), ...((meta && meta.paths) || {}) },
    renderedAt: new Date().toISOString(),
    renderVersion: GENERATOR_VERSION
  };

  const tmplPath = join(PKG_ROOT, 'templates/board.html');
  let tmpl = readFileSync(tmplPath, 'utf-8');
  if (!tmpl.includes('{{BOARD_DATA}}')) {
    const err = new Error('templates/board.html 缺少 {{BOARD_DATA}} 占位符');
    err.code = CODES.TEMPLATE_PLACEHOLDER_MISSING;
    throw err;
  }

  // Replace outcomes marker block with rendered outcomes section
  const outcomesBlock = buildOutcomesHtml(outcomes);
  const startIdx = tmpl.indexOf(MARKER_START);
  const endIdx = tmpl.indexOf(MARKER_END);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    tmpl = tmpl.slice(0, startIdx) + outcomesBlock + tmpl.slice(endIdx + MARKER_END.length);
  }

  // Escape `</script>` inside JSON to keep the script tag balanced
  const json = JSON.stringify(data, null, 2).replace(/<\/script>/gi, '<\\/script>');
  const autoReloadMeta = autoReload
    ? `<meta http-equiv="refresh" content="${Math.max(1, Number(watchInterval) || 2)}">`
    : '';
  return tmpl
    .replace('{{GENERATOR_VERSION}}', GENERATOR_VERSION)
    .replace('{{AUTO_RELOAD_META}}', autoReloadMeta)
    .replace('{{BOARD_DATA}}', json);
}

const VALID_MODES = new Set(['full', 'outcomes-only', 'snippets-only']);

function parseArgs(argv) {
  const args = {
    mode: 'full',
    items: null,
    out: null,
    html: null,
    boardDir: null,
    decisions: null,
    summaries: null,
    diffsDir: null,
    projectRoot: process.cwd(),
    snippets: true,
    watch: false,
    watchInterval: 2,
    autoReload: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--mode') args.mode = argv[++i];
    else if (a === '--items' || a === '-i') args.items = argv[++i];
    else if (a === '--out' || a === '-o') args.out = argv[++i];
    else if (a === '--html') args.html = argv[++i];
    else if (a === '--board-dir') args.boardDir = argv[++i];
    else if (a === '--decisions') args.decisions = argv[++i];
    else if (a === '--summaries') args.summaries = argv[++i];
    else if (a === '--diffs-dir') args.diffsDir = argv[++i];
    else if (a === '--project-root') args.projectRoot = argv[++i];
    else if (a === '--no-snippets') args.snippets = false;
    else if (a === '--watch') args.watch = true;
    else if (a === '--watch-interval') args.watchInterval = Math.max(1, parseInt(argv[++i], 10) || 2);
    else if (a === '--auto-reload') args.autoReload = true;
    else if (a === '--help' || a === '-h') { printHelp(); process.exit(0); }
    else die(CODES.ARG_INVALID, `unknown arg: ${a}`, '使用 --help 查看用法');
  }
  if (!VALID_MODES.has(args.mode)) {
    die(CODES.ARG_INVALID, `unknown --mode: ${args.mode}`, '可选值: full / outcomes-only / snippets-only');
  }
  if (args.watch && args.mode !== 'full') {
    die(CODES.ARG_INVALID, '--watch 仅支持 --mode full', null);
  }
  if (args.mode === 'outcomes-only') {
    if (!args.html) die(CODES.ARG_MISSING, '缺少 --html <path>（outcomes-only 模式必填）', null);
    if (!args.decisions) die(CODES.ARG_MISSING, '缺少 --decisions <path>（outcomes-only 模式必填）', null);
  } else if (args.mode === 'snippets-only') {
    if (!args.html) die(CODES.ARG_MISSING, '缺少 --html <path>（snippets-only 模式必填）', null);
  } else {
    if (!args.items) die(CODES.ARG_MISSING, '缺少 --items <path>', '示例: render.mjs --items items.json');
  }
  return args;
}

function printHelp() {
  process.stdout.write(`Usage:
  render.mjs --items <path> [options]                                 # 默认 mode=full
  render.mjs --mode outcomes-only --html <path> --decisions <path> [options]
  render.mjs --mode snippets-only --html <path> [--project-root <p>]

Modes:
      --mode <m>          full | outcomes-only | snippets-only（默认 full）
                          full           items.json → board.html 全量
                          outcomes-only  patch JSON 岛 + outcomes marker
                          snippets-only  刷新 JSON 岛的 snippets[]

Options (full):
  -i, --items <path>      items JSON 输入路径
  -o, --out <path>        输出 HTML 路径（默认 /tmp/decision-board/<slug>/board.html）
      --board-dir <path>  board 目录（默认 dirname(--out)；自动查找 decisions.json/summaries.json/diffs/）
      --decisions <path>  显式 decisions.json 路径（覆盖 board-dir 自动查找）
      --summaries <path>  显式 summaries.json 路径
      --diffs-dir <path>  显式 diffs 目录
      --project-root <p>  解析 loc 字段时的根目录（默认 cwd）
      --no-snippets       跳过从源文件读取代码片段
      --watch             轮询监听变化自动 rerender（仅 full mode）
      --watch-interval N  轮询间隔秒数（默认 2）
      --auto-reload       渲染时注入 meta refresh，浏览器周期刷新

Options (outcomes-only):
      --html <path>       现有 board HTML 路径（in-place patch）
      --decisions <path>  decisions.json 路径
      --summaries <path>  summaries.json 路径（可选）
      --diffs-dir <path>  diffs 目录（可选）

Options (snippets-only):
      --html <path>       现有 board HTML 路径（in-place patch）
      --project-root <p>  解析 loc 字段时的根目录（默认 cwd）

  -h, --help              显示帮助
`);
}

function runCli() {
  const args = parseArgs(process.argv.slice(2));
  if (args.mode === 'outcomes-only') return runOutcomesOnly(args);
  if (args.mode === 'snippets-only') return runSnippetsOnly(args);
  if (args.watch) return runWatchLoop(args);
  return runFull(args);
}

function runFull(args) {
  let data;
  try { data = JSON.parse(readFileSync(args.items, 'utf-8')); }
  catch (e) {
    if (e.code === 'ENOENT') die(CODES.FILE_NOT_FOUND, `items 文件不存在: ${args.items}`, null);
    die(CODES.INVALID_ITEMS_FORMAT, `items 解析失败: ${e.message}`, null);
  }

  // Resolve output path: --out > default board-dir/board.html
  const slug = slugify(data.id || data.title);
  const out = args.out || join('/tmp', 'decision-board', slug, 'board.html');
  const absOut = isAbsolute(out) ? out : resolve(out);

  // Resolve board-dir: --board-dir > dirname(--out)
  const boardDir = args.boardDir ? resolve(args.boardDir) : dirname(absOut);

  // Ensure board dir exists
  try { mkdirSync(boardDir, { recursive: true }); }
  catch (e) { die(CODES.FILE_WRITE_FAILED, `创建 board 目录失败 (${boardDir}): ${e.message}`, '检查目录权限与可用空间'); }

  const meta = {
    paths: {
      items: resolve(args.items),
      html: absOut,
      projectRoot: resolve(args.projectRoot || process.cwd()),
      board_dir: boardDir,
      render_script: join(PKG_ROOT, 'scripts/render.mjs'),
      protocol_file: join(PKG_ROOT, 'prompts/execute-protocol.md')
    }
  };

  let html;
  try {
    html = renderBoard(data, {
      snippets: args.snippets,
      projectRoot: args.projectRoot,
      meta,
      boardDir,
      decisionsOverride: args.decisions ? resolve(args.decisions) : null,
      summariesOverride: args.summaries ? resolve(args.summaries) : null,
      diffsDirOverride: args.diffsDir ? resolve(args.diffsDir) : null,
      autoReload: args.autoReload,
      watchInterval: args.watchInterval
    });
  }
  catch (e) {
    const code = e.code && CODES[e.code] ? e.code : CODES.INVALID_ITEMS_FORMAT;
    process.stderr.write(formatError(code, e.message, null) + '\n');
    process.exit(1);
  }
  try { writeFileSync(out, html); }
  catch (e) { die(CODES.FILE_WRITE_FAILED, `写入 HTML 失败 (${out}): ${e.message}`, '检查路径与可用空间'); }

  // Audit log: append history entry if decisions changed since last render of this board.
  // Snapshot is per-board (board_dir/.last-decisions.json); first run logs all current
  // decisions as transitions from null → <status>.
  const currentDecisions = (data && data.__diskDecisions) || {};
  const before = readLastSnapshot(boardDir);
  appendHistoryIfChanged(boardDir, before, currentDecisions, 'full');
  writeSnapshot(boardDir, currentDecisions);

  process.stdout.write(`✓ rendered ${out}\nfile://${absOut}\n`);
}

function loadDecisionsFile(path) {
  let raw;
  try { raw = JSON.parse(readFileSync(path, 'utf-8')); }
  catch (e) {
    if (e.code === 'ENOENT') die(CODES.FILE_NOT_FOUND, `decisions 文件不存在: ${path}`, null);
    die(CODES.INVALID_DECISIONS_FORMAT, `decisions 解析失败: ${e.message}`, null);
  }
  const dec = raw.decisions || raw;
  if (typeof dec !== 'object' || dec === null || Array.isArray(dec)) {
    die(CODES.INVALID_DECISIONS_FORMAT, 'decisions 顶层应为对象（或 {decisions:{...}}）', null);
  }
  const out = {};
  for (const [id, v] of Object.entries(dec)) {
    if (v && typeof v === 'object' && typeof v.status === 'string') {
      out[id] = { status: v.status, notes: v.notes || '' };
    }
  }
  return out;
}

function runOutcomesOnly(args) {
  let html;
  try { html = readFileSync(args.html, 'utf-8'); }
  catch (e) {
    if (e.code === 'ENOENT') die(CODES.FILE_NOT_FOUND, `HTML 文件不存在: ${args.html}`, null);
    die(CODES.FILE_READ_FAILED, `读取失败: ${e.message}`, null);
  }
  const decisions = loadDecisionsFile(args.decisions);
  let summaries = {};
  if (args.summaries) {
    try { summaries = JSON.parse(readFileSync(args.summaries, 'utf-8')); }
    catch (e) {
      die(CODES.INVALID_DECISIONS_FORMAT, `summaries 解析失败: ${e.message}`, null);
    }
  }
  let result;
  try { result = patchHtmlDone(html, decisions, { summaries, diffsDir: args.diffsDir }); }
  catch (e) {
    const code = e.code && CODES[e.code] ? e.code : CODES.JSON_ISLAND_NOT_FOUND;
    process.stderr.write(formatError(code, e.message, null) + '\n');
    process.exit(1);
  }
  writeFileSync(args.html, result.html);

  // Audit log: outcomes-only path also touches decisions.json; treat dirname(--html) as board_dir.
  const boardDir = dirname(resolve(args.html));
  const before = readLastSnapshot(boardDir);
  appendHistoryIfChanged(boardDir, before, decisions, 'outcomes-only');
  writeSnapshot(boardDir, decisions);

  const counts = {};
  for (const o of result.outcomes) counts[o.status] = (counts[o.status] || 0) + 1;
  const headerParts = Object.entries(counts).map(([s, n]) => {
    const meta = OUTCOME_BADGES[s] || { icon: '·' };
    return `${meta.icon} ${s} ${n}`;
  });
  const headerLabel = headerParts.length > 0 ? headerParts.join('  ') : '0';
  process.stdout.write(`✓ outcomes-only: 注入 ${result.outcomes.length} 条 outcome (${headerLabel})\n`);
  for (const o of result.outcomes) {
    const meta = OUTCOME_BADGES[o.status] || { icon: '·' };
    process.stdout.write(`  ${meta.icon} ${o.id} [${o.status}] — ${o.summary}\n`);
  }
}

function collectWatchedMtimes(args) {
  let data;
  try { data = JSON.parse(readFileSync(args.items, 'utf-8')); }
  catch { return { _itemsErr: Date.now() }; }
  const slug = slugify(data.id || data.title);
  const out = args.out || join('/tmp', 'decision-board', slug, 'board.html');
  const absOut = isAbsolute(out) ? out : resolve(out);
  const boardDir = args.boardDir ? resolve(args.boardDir) : dirname(absOut);
  const files = [resolve(args.items)];
  for (const f of ['decisions.json', 'summaries.json']) {
    files.push(join(boardDir, f));
  }
  const diffsDir = args.diffsDir || join(boardDir, 'diffs');
  if (existsSync(diffsDir)) {
    try {
      for (const f of readdirSync(diffsDir)) {
        if (f.endsWith('.diff')) files.push(join(diffsDir, f));
      }
    } catch { /* tolerate */ }
  }
  const mtimes = {};
  for (const fp of files) {
    try { mtimes[fp] = statSync(fp).mtimeMs; }
    catch { mtimes[fp] = 0; }
  }
  return mtimes;
}

function mtimesChanged(a, b) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (a[k] !== b[k]) return true;
  }
  return false;
}

function runWatchLoop(args) {
  runFull(args);
  process.stdout.write(`[watch] watching ${args.items} (every ${args.watchInterval}s, Ctrl+C to exit)\n`);
  let last = collectWatchedMtimes(args);
  const handle = setInterval(() => {
    const current = collectWatchedMtimes(args);
    if (mtimesChanged(last, current)) {
      last = current;
      try {
        runFull(args);
        process.stdout.write(`[watch] rerendered at ${new Date().toISOString()}\n`);
      } catch (e) {
        process.stderr.write(`[watch] error: ${e.message}\n`);
      }
    }
  }, args.watchInterval * 1000);
  process.on('SIGINT', () => {
    clearInterval(handle);
    process.stdout.write('\n[watch] stopped\n');
    process.exit(0);
  });
}

function runSnippetsOnly(args) {
  let html;
  try { html = readFileSync(args.html, 'utf-8'); }
  catch (e) {
    if (e.code === 'ENOENT') die(CODES.FILE_NOT_FOUND, `HTML 文件不存在: ${args.html}`, null);
    die(CODES.FILE_READ_FAILED, `读取失败: ${e.message}`, null);
  }
  let patched;
  try { patched = patchHtmlSnippets(html, args.projectRoot); }
  catch (e) {
    const code = e.code && CODES[e.code] ? e.code : CODES.JSON_ISLAND_NOT_FOUND;
    process.stderr.write(formatError(code, e.message, null) + '\n');
    process.exit(1);
  }
  writeFileSync(args.html, patched);
  process.stdout.write(`✓ snippets-only: refreshed ${args.html}\n`);
}

export function isInvokedAsCli(metaUrl, argv1) {
  if (!argv1) return false;
  const here = fileURLToPath(metaUrl);
  let invoked;
  try { invoked = realpathSync(argv1); }
  catch { return false; }
  return here === invoked;
}

if (isInvokedAsCli(import.meta.url, process.argv[1])) {
  runCli();
}
