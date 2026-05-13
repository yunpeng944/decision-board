#!/usr/bin/env node
/**
 * Build a developer-facing preview gallery of all decision-board UI surfaces.
 *
 * Renders 3 fixtures × {pending, outcomes-only} = 6 boards, plus 3 edge cases
 * (empty / long-text / INVALID_ITEMS_FORMAT) and a render-index.mjs demo,
 * stitched together by a hand-written dark-themed gallery page.
 *
 * Output → ./preview/  (gitignored)
 * Entry  → preview/index.html
 */
import { spawnSync } from 'node:child_process';
import { rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(__dirname, '..');
const PREVIEW_DIR = join(PKG_ROOT, 'preview');
const EXAMPLES_DIR = join(PKG_ROOT, 'references', 'examples');

const FIXTURES = [
  { slug: 'todo-triage', label: 'Todo triage' },
  { slug: 'code-review', label: 'Code review' },
  { slug: 'governance-audit', label: 'Governance audit' }
];

function logStep(msg) {
  process.stdout.write(`\n── ${msg}\n`);
}

function runRender(args, { silent = false } = {}) {
  const result = spawnSync('node', args, {
    cwd: PKG_ROOT,
    encoding: 'utf-8',
    stdio: silent ? ['inherit', 'pipe', 'pipe'] : 'inherit'
  });
  if (!silent && result.status !== 0) {
    process.stderr.write(`\n✗ subprocess failed: node ${args.join(' ')}\n`);
    process.exit(result.status || 1);
  }
  return result;
}

function cleanPreview() {
  rmSync(PREVIEW_DIR, { recursive: true, force: true });
  mkdirSync(join(PREVIEW_DIR, 'boards'), { recursive: true });
  mkdirSync(join(PREVIEW_DIR, 'edge'), { recursive: true });
}

function buildLifecycleBoards() {
  for (const { slug } of FIXTURES) {
    const itemsPath = join(EXAMPLES_DIR, `${slug}.items.json`);
    const outcomeDir = join(EXAMPLES_DIR, `${slug}.outcome`);

    runRender([
      'scripts/render.mjs',
      '--items', itemsPath,
      '--out', join(PREVIEW_DIR, 'boards', `${slug}-pending`, 'board.html'),
      '--project-root', PKG_ROOT
    ]);

    runRender([
      'scripts/render.mjs',
      '--items', itemsPath,
      '--out', join(PREVIEW_DIR, 'boards', `${slug}-outcomes`, 'board.html'),
      '--project-root', PKG_ROOT,
      '--decisions', join(outcomeDir, 'decisions.json'),
      '--summaries', join(outcomeDir, 'summaries.json'),
      '--diffs-dir', join(outcomeDir, 'diffs')
    ]);
  }
}

function buildEmptyEdge() {
  const data = {
    id: 'edge-empty',
    title: '空状态演示 · empty items',
    subtitle: 'items: [] · 演示 board 在零数据下的渲染',
    method: '<strong>用途</strong>：开发者修改 stats / categories / 空状态文案时回归此页面。',
    categories: [{ id: 1, label: 'placeholder', tone: 'accent' }],
    items: []
  };
  const tmp = join(tmpdir(), 'decision-board-preview-empty.items.json');
  writeFileSync(tmp, JSON.stringify(data));
  runRender([
    'scripts/render.mjs',
    '--items', tmp,
    '--out', join(PREVIEW_DIR, 'edge', 'empty', 'board.html'),
    '--project-root', PKG_ROOT
  ]);
}

function buildLongTextEdge() {
  const longTitle =
    '一条标题非常非常非常长的待决策条目，用来检查 board 在标题超过常规字符数时的换行 / 截断 / overflow 行为；'.repeat(3);
  const longWhy =
    '<p>' + '背景非常长。这条决策的来龙去脉涉及多个相关方，每一方都有自己的考量与立场，需要在文档里全部铺开。'.repeat(6) + '</p>' +
    '<p>列表也很多：</p><ul>' +
    Array.from({ length: 12 }, (_, i) =>
      `<li>第 ${i + 1} 条理由：业务上不能忽略的一个考虑点，且这条说明本身也写得有点啰嗦以测试换行</li>`
    ).join('') +
    '</ul>';
  const longProposal =
    '建议方案部分也写很长——这通常表示决策有多个候选路径，每条路径需要详细描述。'.repeat(5);
  const data = {
    id: 'edge-long-text',
    title: '长文本溢出演示 · long-text',
    subtitle: '用极端长度的 title / why / proposal 字段检查 UI 文本布局',
    method: '<strong>用途</strong>：改动卡片宽度 / 行高 / 折叠交互时回归此页面。',
    categories: [
      { id: 1, label: 'long-text', tone: 'orange' },
      { id: 2, label: 'multi-cite', tone: 'purple' }
    ],
    items: [
      {
        id: 'LT-01',
        cat: 1,
        sev: 'high',
        title: longTitle,
        loc: 'src/some/very/long/path/that/does/not/exist/in/the/repo/components/LongTextDemo.tsx:1-999',
        why: longWhy,
        proposal: longProposal,
        cite: [
          'Citation A — 这是一条比较长的引用说明，用来检查 cite 字段如何换行',
          'Citation B — 第二条引用',
          'Citation C — 第三条',
          'https://example.com/some/very/long/url/that/may/cause/horizontal/scrolling/in/citation/list'
        ]
      },
      {
        id: 'LT-02',
        cat: 2,
        sev: 'low',
        title: '一个标题正常长度的对照项',
        why: '提供短文本对照，方便看长文本卡片是否破坏了 grid 对齐。'
      }
    ]
  };
  const tmp = join(tmpdir(), 'decision-board-preview-long.items.json');
  writeFileSync(tmp, JSON.stringify(data));
  runRender([
    'scripts/render.mjs',
    '--items', tmp,
    '--out', join(PREVIEW_DIR, 'edge', 'long-text', 'board.html'),
    '--project-root', PKG_ROOT
  ]);
}

function buildErrorEdge() {
  const bad = {
    title: 'Bad fixture · missing required field',
    categories: [{ id: 1, label: 'x' }],
    items: [
      { id: 'X-01', title: '缺 cat 字段（cat 是 schema required）' },
      { id: 'X-02', cat: 1, title: '本条 OK，但上一条会让整份失败' }
    ]
  };
  const tmp = join(tmpdir(), 'decision-board-preview-bad.items.json');
  writeFileSync(tmp, JSON.stringify(bad));
  const result = runRender(
    [
      'scripts/render.mjs',
      '--items', tmp,
      '--out', join(tmpdir(), 'decision-board-preview-should-not-exist.html'),
      '--project-root', PKG_ROOT
    ],
    { silent: true }
  );
  const stderrText = (result.stderr || '').trim() || '(no stderr captured)';
  const exitCode = result.status ?? -1;
  const html = renderErrorPage(stderrText, exitCode);
  writeFileSync(join(PREVIEW_DIR, 'edge', 'error.html'), html);
}

function buildIndexDemo() {
  runRender([
    'scripts/render-index.mjs',
    '--root', join(PREVIEW_DIR, 'boards'),
    '--out', join(PREVIEW_DIR, 'index-demo.html')
  ]);
}

function buildGallery() {
  const html = renderGalleryHtml();
  writeFileSync(join(PREVIEW_DIR, 'index.html'), html);
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, (c) =>
    c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&quot;'
  );
}

function renderErrorPage(stderrText, exitCode) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>error · INVALID_ITEMS_FORMAT — decision-board preview</title>
<style>
:root {
  --bg:      oklch(0.165 0.006 260);
  --panel:   oklch(0.205 0.006 260);
  --panel-2: oklch(0.235 0.006 260);
  --code-bg: oklch(0.135 0.006 260);
  --fg:      oklch(0.965 0.003 260);
  --muted:   oklch(0.62 0.005 260);
  --accent:  oklch(0.78 0.13 280);
  --red:     oklch(0.70 0.16 25);
  --line:    oklch(0.30 0.006 260 / 0.28);
  --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif;
  --font-mono: ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, Consolas, monospace;
}
* { box-sizing: border-box; }
html, body {
  margin: 0; padding: 0;
  background: var(--bg); color: var(--fg);
  font-family: var(--font-sans);
  font-size: 13px; line-height: 1.55; letter-spacing: -0.005em;
  -webkit-font-smoothing: antialiased;
}
.container { max-width: 880px; margin: 0 auto; padding: 28px 28px 80px; }
h1 { font-size: 20px; font-weight: 600; letter-spacing: -0.02em; margin: 0 0 6px; }
.subtitle { color: var(--muted); font-size: 12.5px; margin-bottom: 22px; }
.note {
  background: var(--panel); border: 1px solid var(--line);
  border-left: 2px solid var(--red);
  padding: 12px 16px; margin-bottom: 18px;
  border-radius: 0 8px 8px 0;
  color: var(--muted);
}
.note strong { color: var(--fg); }
.note code {
  background: var(--code-bg); padding: 1px 6px; border-radius: 4px;
  font-family: var(--font-mono); font-size: 11.5px; color: var(--fg);
}
pre.stderr {
  background: var(--code-bg);
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 14px 16px;
  overflow-x: auto;
  font-family: var(--font-mono); font-size: 12px;
  color: var(--fg);
  white-space: pre-wrap;
  word-break: break-word;
}
.meta {
  color: var(--muted); font-family: var(--font-mono); font-size: 11px;
  margin-top: 14px;
}
.back {
  display: inline-block; margin-top: 28px;
  color: var(--accent); text-decoration: none; font-size: 12px;
}
.back:hover { text-decoration: underline; }
</style>
</head>
<body><div class="container">
  <h1>error 页演示 · INVALID_ITEMS_FORMAT</h1>
  <div class="subtitle">render.mjs 在 schema 校验失败时直接非零退出，不产 HTML——这里嵌入真实捕获的 stderr。</div>
  <div class="note">
    <strong>触发条件</strong>：items[].cat 是 <code>references/items.schema.json</code> 里的 required，缺失会被 <code>scripts/lib/validator.mjs</code> 立即拦下，错误码 <code>INVALID_ITEMS_FORMAT</code>。
  </div>
  <pre class="stderr">${escapeHtml(stderrText)}</pre>
  <div class="meta">exit code: ${exitCode}  ·  生成时间: ${new Date().toISOString()}</div>
  <a class="back" href="../index.html">← 返回 preview 画廊</a>
</div>
</body>
</html>
`;
}

const GALLERY_SECTIONS = [
  {
    heading: 'Lifecycle 演示',
    blurb: '3 个示例 fixture × {pending, outcomes} = 6 个真实 board，覆盖从 triage 到落地的完整生命周期。',
    cards: [
      {
        title: 'todo-triage / Pending',
        desc: '10 条前端 backlog，未做任何决策——演示初始 triage 体验。',
        href: 'boards/todo-triage-pending/board.html',
        tone: 'accent'
      },
      {
        title: 'todo-triage / Outcomes',
        desc: '同上注入决策——单图同时展示 6 种状态徽章（✅done / ⏸partial / ⛔blocked / ❌failed / ✗reject / pending），并演示 agent 对用户备注的结构化回复 (agentNotes) 5 种风格：同意+补充、push back、建议并行、调试帮手、反驳并给替代方案。',
        href: 'boards/todo-triage-outcomes/board.html',
        tone: 'green',
        highlight: '★ 最值得看'
      },
      {
        title: 'code-review / Pending',
        desc: 'PR 评审条目，按 blocker / 建议 / 可选三档分类，sources 字段引用 OWASP。',
        href: 'boards/code-review-pending/board.html',
        tone: 'accent'
      },
      {
        title: 'code-review / Outcomes',
        desc: 'done + partial + reject，演示 cite 字段在 outcome 注入后的呈现。',
        href: 'boards/code-review-outcomes/board.html',
        tone: 'green'
      },
      {
        title: 'governance-audit / Pending',
        desc: '4 条治理 finding（仓库 dogfood 样本），loc 字段指向真实 AGENTS.md 行号。',
        href: 'boards/governance-audit-pending/board.html',
        tone: 'accent'
      },
      {
        title: 'governance-audit / Outcomes',
        desc: '真实 AGENTS.md 修改的 diff 注入演示（done × 2 + partial + reject）。',
        href: 'boards/governance-audit-outcomes/board.html',
        tone: 'green'
      }
    ]
  },
  {
    heading: '边界情况',
    blurb: '改 CSS / 文案 / 错误处理时容易回归忘看的角落。',
    cards: [
      {
        title: 'empty · 空状态',
        desc: 'items: []，演示 stats 全零、tab 空、empty-state 文案。',
        href: 'edge/empty/board.html',
        tone: 'yellow'
      },
      {
        title: 'long-text · 文本溢出',
        desc: '极长 title / why / proposal / cite，演示文本溢出、折叠、grid 对齐稳定性。',
        href: 'edge/long-text/board.html',
        tone: 'yellow'
      },
      {
        title: 'error · INVALID_ITEMS_FORMAT',
        desc: '缺 required 字段触发 schema 校验失败，嵌入真实 stderr 文本（exit 1）。',
        href: 'edge/error.html',
        tone: 'red'
      }
    ]
  },
  {
    heading: '索引页',
    blurb: 'render-index.mjs 的真实输出，用于验证 templates/index.html。',
    cards: [
      {
        title: 'index 多 board 聚合',
        desc: '用 render-index.mjs 扫上面 6 个 board，演示 templates/index.html 渲染。点开后可点任一卡跳回单个 board。',
        href: 'index-demo.html',
        tone: 'purple'
      }
    ]
  }
];

function renderGalleryHtml() {
  const renderCard = (c) => `
    <a class="card" data-tone="${c.tone}" href="${escapeHtml(c.href)}">
      <div class="card-head">
        <div class="card-title">${escapeHtml(c.title)}</div>
        ${c.highlight ? `<div class="card-pin">${escapeHtml(c.highlight)}</div>` : ''}
      </div>
      <div class="card-desc">${escapeHtml(c.desc)}</div>
      <div class="card-href">${escapeHtml(c.href)}</div>
    </a>
  `;
  const renderSection = (s) => `
    <section class="section">
      <h2>${escapeHtml(s.heading)}</h2>
      <p class="section-blurb">${escapeHtml(s.blurb)}</p>
      <div class="grid">${s.cards.map(renderCard).join('')}</div>
    </section>
  `;
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>decision-board · developer preview gallery</title>
<style>
/* ─ 复用 board.html / index.html 的深色 token ─ */
:root {
  --bg:        oklch(0.165 0.006 260);
  --panel:     oklch(0.205 0.006 260);
  --panel-2:   oklch(0.235 0.006 260);
  --code-bg:   oklch(0.135 0.006 260);
  --fg:        oklch(0.965 0.003 260);
  --muted:     oklch(0.62 0.005 260);
  --accent:    oklch(0.78 0.13 280);
  --red:       oklch(0.70 0.16 25);
  --orange:    oklch(0.78 0.13 60);
  --yellow:    oklch(0.80 0.13 80);
  --green:     oklch(0.78 0.13 150);
  --purple:    oklch(0.78 0.13 295);
  --line:      oklch(0.30 0.006 260 / 0.28);
  --line-hi:   oklch(0.36 0.006 260 / 0.55);
  --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif;
  --font-mono: ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, Consolas, monospace;
}
* { box-sizing: border-box; }
html, body {
  margin: 0; padding: 0;
  background: var(--bg); color: var(--fg);
  font-family: var(--font-sans);
  font-size: 13px; line-height: 1.55; letter-spacing: -0.005em;
  -webkit-font-smoothing: antialiased;
}
.container { max-width: 1180px; margin: 0 auto; padding: 28px 28px 80px; }

header.hero { margin-bottom: 32px; }
header.hero h1 {
  font-size: 24px; font-weight: 600; letter-spacing: -0.025em;
  margin: 0 0 6px;
}
header.hero .tagline { color: var(--muted); font-size: 13px; margin-bottom: 12px; }
header.hero .note {
  background: var(--panel); border: 1px solid var(--line);
  border-left: 2px solid var(--accent);
  padding: 10px 14px; margin-top: 14px;
  font-size: 12px; color: var(--muted);
  border-radius: 0 8px 8px 0;
}
header.hero .note strong { color: var(--fg); }
header.hero .note code {
  background: var(--code-bg); padding: 1px 6px; border-radius: 4px;
  font-family: var(--font-mono); font-size: 11.5px; color: var(--fg);
}

.section { margin-top: 32px; }
.section h2 {
  font-size: 14px; font-weight: 600; margin: 0 0 4px;
  letter-spacing: -0.01em;
  text-transform: uppercase; letter-spacing: 0.04em;
  color: var(--muted);
}
.section-blurb { color: var(--muted); font-size: 12px; margin: 0 0 14px; }

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 10px;
}

.card {
  display: block;
  background: var(--panel); border: 1px solid var(--line);
  border-radius: 10px; padding: 16px 18px;
  text-decoration: none; color: var(--fg);
  transition: background .12s, border-color .12s, transform .12s;
}
.card:hover {
  background: var(--panel-2); border-color: var(--line-hi);
  transform: translateY(-1px);
}
.card[data-tone="green"]  { border-left: 2px solid var(--green); }
.card[data-tone="accent"] { border-left: 2px solid var(--accent); }
.card[data-tone="yellow"] { border-left: 2px solid var(--yellow); }
.card[data-tone="red"]    { border-left: 2px solid var(--red); }
.card[data-tone="purple"] { border-left: 2px solid var(--purple); }
.card[data-tone="orange"] { border-left: 2px solid var(--orange); }

.card-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
.card-title { font-size: 14px; font-weight: 500; letter-spacing: -0.01em; }
.card-pin {
  font-size: 10.5px; font-weight: 600; color: var(--yellow);
  background: oklch(0.80 0.13 80 / 0.12);
  border: 1px solid oklch(0.80 0.13 80 / 0.35);
  padding: 2px 6px; border-radius: 999px;
  white-space: nowrap;
}
.card-desc {
  font-size: 12px; color: var(--muted);
  margin-top: 6px;
  line-height: 1.5;
}
.card-href {
  font-family: var(--font-mono); font-size: 10.5px;
  color: var(--muted); opacity: 0.7;
  margin-top: 10px;
  letter-spacing: 0;
  border-top: 1px dashed var(--line);
  padding-top: 8px;
}

footer.foot {
  margin-top: 48px; padding-top: 16px;
  border-top: 1px solid var(--line);
  color: var(--muted); font-size: 11px;
  font-family: var(--font-mono);
}
footer.foot a { color: var(--accent); text-decoration: none; }
footer.foot a:hover { text-decoration: underline; }

::-webkit-scrollbar { width: 10px; height: 10px; }
::-webkit-scrollbar-thumb { background: var(--panel-2); border-radius: 999px; border: 2px solid var(--bg); }
::-webkit-scrollbar-track { background: transparent; }
</style>
</head>
<body>
<div class="container">
  <header class="hero">
    <h1>decision-board · developer preview</h1>
    <div class="tagline">改 templates/ 或 scripts/render*.mjs 后，先看这里。</div>
    <div class="note">
      <strong>怎么用</strong>：本页是 <code>npm run preview</code> 的产物，覆盖项目全部 UI 表面（lifecycle × 状态 × 边界）。
      改完代码 rerun 即可。所有 board 都是真实由 <code>scripts/render.mjs</code> 渲染的离线 HTML，可直接 file:// 打开。
    </div>
  </header>

  ${GALLERY_SECTIONS.map(renderSection).join('')}

  <footer class="foot">
    rebuild: <code>npm run preview</code>  ·
    生成时间 ${escapeHtml(new Date().toISOString())}
  </footer>
</div>
</body>
</html>
`;
}

function main() {
  logStep('1/6  清理 preview/');
  cleanPreview();

  logStep('2/6  渲染 6 个 lifecycle board');
  buildLifecycleBoards();

  logStep('3/6  渲染 empty 边界');
  buildEmptyEdge();

  logStep('4/6  渲染 long-text 边界');
  buildLongTextEdge();

  logStep('5/6  捕获 INVALID_ITEMS_FORMAT 错误，生成 error.html');
  buildErrorEdge();

  logStep('6/6  生成 index-demo.html (render-index) + index.html (画廊)');
  buildIndexDemo();
  buildGallery();

  const entry = join(PREVIEW_DIR, 'index.html');
  process.stdout.write(`\n✓ preview 画廊已生成\n`);
  process.stdout.write(`  入口: file://${entry}\n`);
}

main();
