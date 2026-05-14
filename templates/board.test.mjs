/** Snapshot/structure tests for templates/board.html */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const TEMPLATE = readFileSync(join(__dirname, 'board.html'), 'utf-8');

test('has generator meta placeholder', () => {
  assert.match(TEMPLATE, /<meta name="generator" content="decision-board@\{\{GENERATOR_VERSION\}\}">/);
});

test('has single board-data JSON island with placeholder', () => {
  const matches = TEMPLATE.match(/<script type="application\/json" id="board-data">/g);
  assert.equal(matches.length, 1);
  assert.match(TEMPLATE, /<script type="application\/json" id="board-data">\s*\{\{BOARD_DATA\}\}\s*<\/script>/);
});

test('has DECISION_BOARD_OUTCOMES markers (start + end)', () => {
  assert.match(TEMPLATE, /<!-- DECISION_BOARD_OUTCOMES_START -->/);
  assert.match(TEMPLATE, /<!-- DECISION_BOARD_OUTCOMES_END -->/);
  // markers appear exactly once each
  const start = TEMPLATE.match(/<!-- DECISION_BOARD_OUTCOMES_START -->/g);
  const end = TEMPLATE.match(/<!-- DECISION_BOARD_OUTCOMES_END -->/g);
  assert.equal(start.length, 1);
  assert.equal(end.length, 1);
  // start before end
  assert.ok(TEMPLATE.indexOf('DECISION_BOARD_OUTCOMES_START') < TEMPLATE.indexOf('DECISION_BOARD_OUTCOMES_END'));
});

test('contains key interactive button hooks (dump JSON / dump prompt / copy / reset)', () => {
  for (const id of ['btn-dump', 'btn-dump-prompt', 'btn-copy-prompt', 'btn-reset', 'expand-all', 'collapse-all']) {
    assert.match(TEMPLATE, new RegExp('id="' + id + '"'), 'missing id ' + id);
  }
  // removed buttons — must NOT appear
  for (const removedId of ['btn-copy-json', 'btn-clear', 'btn-export', 'btn-import', 'import-modal', 'import-apply', 'import-cancel']) {
    assert.equal(TEMPLATE.includes('id="' + removedId + '"'), false, 'removed element still present: ' + removedId);
  }
  // class hooks expected by render
  for (const cls of ['snippet-btn', 'diff-btn', 'decision-panel', 'outcome-panel', 'dump-decisions-btn']) {
    assert.ok(TEMPLATE.includes(cls), 'missing class hook ' + cls);
  }
});

test('has dump-prompt-wrap textarea for "展开 prompt" button', () => {
  assert.match(TEMPLATE, /<div class="dump-wrap" id="dump-prompt-wrap">/);
  assert.match(TEMPLATE, /<textarea readonly id="dump-prompt-text"/);
});

test('CSS defines extended status badges (blocked/partial/failed/done)', () => {
  for (const cls of ['s-done', 's-blocked', 's-partial', 's-failed']) {
    assert.ok(TEMPLATE.includes('.status-badge.' + cls), 'missing CSS for status-badge.' + cls);
  }
});

test('CSS defines outcome-preview status variants', () => {
  for (const cls of ['oc-blocked', 'oc-partial', 'oc-failed']) {
    assert.ok(TEMPLATE.includes('.outcome-preview.' + cls), 'missing outcome-preview variant .' + cls);
  }
});

test('JS defines OUTCOME_META with done/blocked/partial/failed entries', () => {
  assert.ok(TEMPLATE.includes('OUTCOME_META'));
  for (const s of ['done', 'blocked', 'partial', 'failed']) {
    assert.match(TEMPLATE, new RegExp('\\b' + s + ':\\s*\\{'), 'OUTCOME_META missing entry: ' + s);
  }
});

test('items[*] strict whitelist — no extension render path', () => {
  // 灵活扩展已下线 (items[*] additionalProperties: false); 这些符号必须从模板移除
  assert.equal(TEMPLATE.includes('KNOWN_FINDING_FIELDS'), false,
    'KNOWN_FINDING_FIELDS Set must be removed (no extension whitelist needed)');
  assert.equal(TEMPLATE.includes('renderExtensions'), false,
    'renderExtensions function must be removed');
  assert.equal(TEMPLATE.includes('extensionsBlock'), false,
    'extensionsBlock variable must be removed');
});

test('JS defines buildPromptPayload using shell heredoc + @ protocol reference (v2)', () => {
  assert.ok(TEMPLATE.includes('buildPromptPayload'));
  // prompt header
  assert.ok(TEMPLATE.includes('# decision-board 决定执行'));
  // shell heredoc Step 1 marker
  assert.ok(TEMPLATE.includes("EOF_DECISIONS"), 'prompt must use shell heredoc EOF_DECISIONS');
  assert.ok(TEMPLATE.includes('mkdir -p'), 'prompt must run mkdir before cat');
  // Only Step 1 lives in clipboard now; Step 2/3 moved to prompts/execute-protocol.md
  assert.ok(TEMPLATE.includes('Step 1'), 'clipboard prompt must contain Step 1 header');
  assert.equal(/'## Step 2'/.test(TEMPLATE), false, 'Step 2 must move to protocol file');
  assert.equal(/'## Step 3'/.test(TEMPLATE), false, 'Step 3 must move to protocol file');
  // v2: clipboard pulls protocol via @ reference (client-side expansion)
  assert.match(TEMPLATE, /'@'\s*\+\s*protocolFile/, 'clipboard must lead with @<protocol_file>');
  // reads __meta.paths for artifact paths
  assert.ok(TEMPLATE.includes('boardData.__meta'));
});

test('JS renders only f.outcome (no f.done fallback)', () => {
  // dropped the `f.outcome || f.done` compatibility shim — must NOT appear
  assert.equal(TEMPLATE.includes('f.outcome || f.done'), false,
    'should not have legacy `f.outcome || f.done` fallback');
  // renderer reads f.outcome directly
  assert.match(TEMPLATE, /const oc = f\.outcome\s*[;,]/);
  assert.match(TEMPLATE, /const outcome = f\.outcome\s*[;,]/);
});

test('JS uses disk-backed decisions (__diskDecisions) instead of localStorage', () => {
  assert.ok(TEMPLATE.includes('__diskDecisions'), 'must read __diskDecisions');
  // localStorage signals must be gone
  assert.equal(TEMPLATE.includes('STORAGE_KEY'), false,
    'STORAGE_KEY must be removed');
  assert.equal(TEMPLATE.includes('localStorage.setItem'), false,
    'localStorage.setItem must not be called');
  assert.equal(TEMPLATE.includes('localStorage.removeItem'), false,
    'localStorage.removeItem must not be called');
  assert.equal(TEMPLATE.includes('localStorage.getItem'), false,
    'localStorage.getItem must not be called');
});

test('JS has window.beforeunload warning for unsaved changes', () => {
  assert.ok(TEMPLATE.includes("beforeunload"), 'beforeunload listener required');
  assert.ok(TEMPLATE.includes('dirty'), 'dirty flag required');
  assert.ok(TEMPLATE.includes('markCopied'), 'markCopied function required');
});

test('memory-hint banner explains "勾选只在内存中"', () => {
  assert.ok(TEMPLATE.includes('memory-hint'), 'memory-hint banner required');
  assert.match(TEMPLATE, /勾选只在浏览器内存中/);
});

test('persist-bar layout: stats wraps to a new line, button groups separated', () => {
  // visual separators between button groups
  const sepMatches = TEMPLATE.match(/class="pb-sep"/g) || [];
  assert.ok(sepMatches.length >= 2, 'expected at least 2 pb-sep separators in persist-bar HTML');
  // CSS rule forces stats onto its own row (flex-basis: 100%)
  assert.match(TEMPLATE, /\.persist-bar \.pb-stats\s*\{[^}]*flex-basis:\s*100%/);
});

test('refreshStats hides zero-count categories', () => {
  // sentinel: decParts/ocParts pattern only pushes when counts.X > 0
  assert.ok(TEMPLATE.includes('decParts = []'));
  assert.ok(TEMPLATE.includes('ocParts = []'));
  assert.match(TEMPLATE, /if \(counts\.accept > 0\)/);
  assert.match(TEMPLATE, /if \(counts\.done > 0\)/);
});

test('contains dump-wrap textarea for "展开决定 JSON" button', () => {
  assert.match(TEMPLATE, /<div class="dump-wrap" id="dump-wrap">/);
  assert.match(TEMPLATE, /<textarea readonly id="dump-text"/);
});

test('contains outcomes-section element after marker', () => {
  assert.match(TEMPLATE, /<section class="outcomes-section" id="outcomes-section">/);
});

test('no inline event handlers (security: no onclick=, etc.)', () => {
  // Check for `on*=` patterns in HTML body (not JS)
  // We exclude the <script> block content from this check.
  const beforeScripts = TEMPLATE.split('<script')[0];
  assert.equal(/\son\w+\s*=/.test(beforeScripts), false, 'found inline event handler in HTML body');
});

test('boardId/title from boardData is still tracked for export (no STORAGE_KEY)', () => {
  // STORAGE_KEY was removed when localStorage went away.
  // boardData.id / boardData.title is still used by buildExportPayload for the exported schema.
  assert.match(TEMPLATE, /boardData\.id/);
  assert.match(TEMPLATE, /boardData\.title/);
});

test('renders sources footer from boardData', () => {
  assert.match(TEMPLATE, /boardData\.sources/);
});

test('zero npm deps: no import statements in script block', () => {
  const scriptBlock = TEMPLATE.split('<script>')[1] || '';
  // ES module imports would use 'import ' at top of script — we use plain <script>, not type=module
  assert.equal(/^\s*import\s/m.test(scriptBlock), false);
});

test('buildPromptPayload reads protocol_file from __meta (no hardcoded ~/.claude/)', () => {
  // v2: clipboard references prompts/execute-protocol.md via @ — path must be meta-driven
  // so the skill is portable across ~/.claude/skills/ (Claude Code), ~/.codex/skills/
  // (Codex CLI), and <project>/.claude/skills/ (project-level) installs.
  assert.equal(TEMPLATE.includes('~/.claude/skills/decision-board/prompts/'), false,
    'hardcoded Claude Code path must not appear — breaks cross-tool compatibility');
  assert.ok(TEMPLATE.includes('meta.protocol_file'), 'buildPromptPayload must read meta.protocol_file');
  // Old behavior: clipboard carried a `node <render_script> --items ... --out ...` command.
  // v2: protocol file owns the render command — clipboard does not embed it.
  assert.equal(/'node '\s*\+\s*shq\(renderScript\)/.test(TEMPLATE), false,
    'v2 must not embed `node <render_script>` in clipboard prompt (moved to protocol file)');
});

test('does not preserve legacy boardDir camelCase meta key', () => {
  // only board_dir (snake_case) is read (no camelCase fallback).
  assert.equal(TEMPLATE.includes('meta.boardDir'), false,
    'meta.boardDir camelCase compat must be removed');
});

test('drops legacy .done-panel CSS selectors', () => {
  // .done-panel was a compat shim and must be gone.
  assert.equal(TEMPLATE.includes('.done-panel'), false,
    '.done-panel CSS selectors must be removed; only .outcome-panel survives');
  // .outcome-panel still required
  assert.ok(TEMPLATE.includes('.outcome-panel'), '.outcome-panel CSS must remain');
});

test('buildPromptPayload uses shq() to shell-escape boardDir in heredoc (v2: only heredoc paths shell-evaluated)', () => {
  // boardDir 在 Step 1 heredoc 里被 shell 执行，必须 shell-escape。
  // v2 clipboard 不再包含 node / git diff 等命令；items / html / project_root 是声明性
  // 路径（agent 读，不进 shell），无须 shq()。
  assert.match(TEMPLATE, /const shq\s*=/, 'must define shq shell-quote helper');
  assert.ok(TEMPLATE.includes('shq(boardDir)'), 'mkdir -p must wrap boardDir with shq()');
  assert.equal(/shq\(itemsPath\)/.test(TEMPLATE), false,
    'v2: itemsPath is declarative (board_dir / items / project_root), not shell-evaluated');
  assert.equal(/shq\(htmlPath\)/.test(TEMPLATE), false,
    'v2: htmlPath is declarative, not shell-evaluated');
});

test('buildPromptPayload emits 3 mandatory path declarations (board_dir / items / project_root)', () => {
  // v2: clipboard 携带 3 条路径，其余由协议文件按约定推导
  assert.match(TEMPLATE, /'board_dir='\s*\+\s*boardDir/,
    'clipboard must declare board_dir=<path>');
  assert.match(TEMPLATE, /'items='\s*\+\s*itemsPath/,
    'clipboard must declare items=<path>');
  assert.match(TEMPLATE, /'project_root='\s*\+\s*projectRoot/,
    'clipboard must declare project_root=<path>');
});

test('buildPromptPayload emits "变更（自上次保存）" diff vs __diskDecisions baseline', () => {
  // 中间方案: Step 1 heredoc 仍是全量 atomic overwrite (decisionsJson 不动),
  // 但 clipboard 加 informational diff —— 帮 agent 决定 Step 2 实施粒度,
  // 帮人审一眼看到自己改了什么。
  assert.match(TEMPLATE, /变更（自上次保存）/, 'clipboard must include 变更 section header');
  assert.match(TEMPLATE, /boardData\.__diskDecisions/,
    'must compare current decisions against __diskDecisions baseline');
  assert.match(TEMPLATE, /statusChanged/, 'must detect status transitions');
  assert.match(TEMPLATE, /notesChanged/, 'must detect notes edits');
  assert.match(TEMPLATE, /changeLines/, 'must collect change lines');
  // 条件渲染: 无变更时不输出 section header (避免视觉噪音)
  assert.match(TEMPLATE, /changeLines\.length\s*\?/,
    'must conditionally emit 变更 section only when there are changes');
});

test('buildPromptPayload conditionally emits html= line when --out is non-default', () => {
  // 当 htmlPath ≠ <board_dir>/board.html 时，clipboard 加 html=<path>
  // 覆盖协议文件的默认推导规则（html = board_dir/board.html）。
  assert.match(TEMPLATE, /htmlOverride\s*=/, 'must compute htmlOverride conditionally');
  assert.match(TEMPLATE, /htmlPath\s*!==\s*defaultHtml/,
    'override condition must compare htmlPath against board_dir/board.html');
  assert.match(TEMPLATE, /'\\nhtml='\s*\+\s*htmlPath/,
    'override line must format as "html=<htmlPath>"');
});

test('has AUTO_RELOAD_META placeholder for --auto-reload', () => {
  // render --auto-reload injects <meta http-equiv="refresh"> here;
  // omitted → placeholder is replaced with empty string.
  assert.match(TEMPLATE, /\{\{AUTO_RELOAD_META\}\}/);
});

// agentNotes field: agent 补充内容独立字段 + header 💬 徽标 + body 只读块

test('CSS defines .agentnotes-badge and .agent-notes-block family', () => {
  for (const cls of ['.agentnotes-badge', '.agent-notes-block', '.agent-notes-label', '.agent-notes-content']) {
    assert.ok(TEMPLATE.includes(cls), 'missing CSS for ' + cls);
  }
});

test('render() injects agentNotes badge in finding-head when d.agentNotes non-empty', () => {
  // Template render() must reference d.agentNotes and emit class="agentnotes-badge"
  assert.match(TEMPLATE, /class="agentnotes-badge"/, 'missing agentnotes-badge class literal');
  assert.match(TEMPLATE, /d\.agentNotes/, 'render() must read d.agentNotes');
});

test('render() injects agent-notes-block in finding-body when d.agentNotes non-empty', () => {
  assert.match(TEMPLATE, /class="agent-notes-block"/, 'missing agent-notes-block class literal');
  assert.match(TEMPLATE, /💬 Agent 回复|Agent 回复/, 'agent-notes-block must carry Agent 回复 label');
});

test('buildExportPayload preserves agentNotes round-trip', () => {
  // Round-trip: agentNotes from disk must survive buildExportPayload to copied prompt heredoc.
  // Impl uses conditional assignment (entry.agentNotes = d.agentNotes) to keep empty-agentNotes
  // items unchanged in export shape; check for both the read + the assignment.
  assert.match(TEMPLATE, /hasAgentNotes\s*=\s*d\s*&&\s*d\.agentNotes/, 'buildExportPayload must compute hasAgentNotes from d.agentNotes');
  assert.match(TEMPLATE, /entry\.agentNotes\s*=\s*d\.agentNotes/, 'buildExportPayload must assign agentNotes to export entry');
});

// agentNotes HTML 子集 + audit-sweep

test('textarea placeholder no longer says "写给 agent 看"', () => {
  // 上轮 R-03 notes 被污染的根因之一: placeholder 暗示 notes 是给 agent 的输入
  // R-03 防御核心已落在 SKILL.md 协议 + Step 2 prompt 模板 (agent 补充必须走 agentNotes);
  // placeholder 文案保持简洁即可, 不再附加 "agent 不会修改" 等长解释。
  assert.equal(TEMPLATE.includes('写给 agent 看的额外说明'), false,
    'misleading placeholder text must be removed');
});

test('agent-notes-content rendered as inline HTML, not escaped', () => {
  // server-side render.mjs:loadBoardArtifacts 已经 sanitize 过 agentNotes (与 why/proposal 对称),
  // 模板直接 inline 注入 d.agentNotes (无 escapeHtml/sanitizeHtml wrapper)。
  assert.equal(/escapeHtml\(d\.agentNotes\)/.test(TEMPLATE), false,
    'agentNotes must not be escaped — would defeat HTML subset rendering');
  assert.match(TEMPLATE, /'">'\s*\+\s*d\.agentNotes\s*\+\s*'<\/div>'/,
    'template must concatenate d.agentNotes directly between agent-notes-content open and close tags');
});

test('CSS .agent-notes-content drops pre-wrap (HTML subset needs natural flow)', () => {
  // pre-wrap conflicts with HTML elements (newlines between tags render as visible whitespace)
  const block = TEMPLATE.match(/\.agent-notes-content\s*\{[^}]*\}/);
  assert.ok(block, '.agent-notes-content CSS block must exist');
  assert.equal(/pre-wrap/.test(block[0]), false,
    '.agent-notes-content must not use white-space: pre-wrap with HTML subset');
});

test('CSS .agent-notes-content child element styles defined', () => {
  // HTML subset 渲染时, 子元素 (p / ul / ol / li / code / pre / a) 需要样式确保视觉一致
  for (const selector of [
    '.agent-notes-content p',
    '.agent-notes-content ul',
    '.agent-notes-content li',
    '.agent-notes-content code',
    '.agent-notes-content a'
  ]) {
    assert.ok(TEMPLATE.includes(selector), 'missing child element CSS for ' + selector);
  }
});

test('agentNotes long-content collapse UX present', () => {
  // CSS + JS for collapse/expand button (复用 .diff-btn / .snippet-btn 范式)
  assert.match(TEMPLATE, /\.agent-notes-collapse-btn/, 'missing .agent-notes-collapse-btn CSS');
  assert.match(TEMPLATE, /\.agent-notes-content\.collapsed/, 'missing .collapsed state CSS for agent-notes-content');
  // JS click handler for the toggle button
  assert.match(TEMPLATE, /\.agent-notes-collapse-btn/, 'render() / event binding must reference .agent-notes-collapse-btn');
});

test('prompts/execute-protocol.md exists and owns Step 2 / Step 3 protocol', () => {
  // v2: clipboard 不再内联 Step 2 / Step 3 文本，全部移到协议文件。协议文件必须存在且
  // 携带 R-03 防御核心（agent 反馈走 agentNotes + 严禁修改用户 notes）。
  const protocolPath = join(__dirname, '..', 'prompts', 'execute-protocol.md');
  const PROTOCOL = readFileSync(protocolPath, 'utf-8');
  assert.match(PROTOCOL, /## Step 2/, 'protocol file must define Step 2');
  assert.match(PROTOCOL, /## Step 3/, 'protocol file must define Step 3');
  assert.match(PROTOCOL, /agentNotes/, 'protocol must mention agentNotes field');
  assert.match(PROTOCOL, /严禁修改用户.{0,4}notes|不要修改用户.{0,4}notes|不动用户.{0,4}notes|不得.{0,4}修改.{0,4}notes/,
    'protocol must warn against overwriting user notes (R-03 defense)');
  // 必须覆盖 4 种 summaries.json 状态
  for (const status of ['blocked', 'partial', 'failed']) {
    assert.match(PROTOCOL, new RegExp(status),
      'protocol must document summaries status: ' + status);
  }
});

// ============ item header outcome preview + 详情面板瘦身 ============

test('formatRelativeTime function exists with relative thresholds', () => {
  assert.match(TEMPLATE, /function\s+formatRelativeTime\s*\(/,
    'must define formatRelativeTime(iso) function');
  // 三档相对时间文案至少出现
  assert.match(TEMPLATE, /分钟前/, 'formatRelativeTime must produce "分钟前"');
  assert.match(TEMPLATE, /小时前/, 'formatRelativeTime must produce "小时前"');
  assert.match(TEMPLATE, /天前/, 'formatRelativeTime must produce "天前"');
});

test('.outcome-preview CSS class with natural wrap (no ellipsis truncate)', () => {
  // 类必须存在
  assert.match(TEMPLATE, /\.outcome-preview\s*\{/, 'missing .outcome-preview CSS rule');
  // 自然换行 — word-break 出现在 .outcome-preview 规则内
  const previewRule = TEMPLATE.match(/\.outcome-preview\s*\{[^}]*\}/);
  assert.ok(previewRule, '.outcome-preview rule must exist');
  assert.match(previewRule[0], /word-break\s*:\s*break-word/,
    '.outcome-preview must use word-break: break-word for natural wrap');
  // 明确不能用 ellipsis truncate
  assert.equal(/text-overflow\s*:\s*ellipsis/.test(previewRule[0]), false,
    '.outcome-preview must NOT use text-overflow: ellipsis (full display, not truncate)');
});

test('outcome-preview only renders when f.outcome exists', () => {
  // 模板渲染 JS 内含条件分支: outcome 存在才插入 preview row
  // 局部绑定 (const outcome = f.outcome) 后可写 `outcome ? ... : ...` 或 `f.outcome ? ...`
  assert.match(TEMPLATE,
    /(?:f\.outcome|\boutcome)\s*\?\s*\(?\s*['"`]<div class="outcome-preview/,
    'render JS must conditionally insert outcome-preview based on outcome');
});

test('outcome-preview time element has title= ISO tooltip', () => {
  // 时间 token (.time 类) 上有 title 属性, hover 显示完整 ISO
  // 形如: <span class="time" title="..."> 或类似
  // 用 escapeHtml 保护 ISO
  const previewBlock = TEMPLATE.match(/['"`]<div class="outcome-preview[\s\S]{0,500}/);
  assert.ok(previewBlock, 'outcome-preview render block must exist');
  assert.match(previewBlock[0], /class="time"/,
    'preview must contain .time class for time token');
  assert.match(previewBlock[0], /title="['"`]\s*\+\s*escapeHtml\(.*completedAt/,
    'time token must have title= attribute with escapeHtml(completedAt)');
});

test('outcome-preview summary uses sanitized HTML inline (consistent with outcome-panel)', () => {
  // summary 来自 server-side sanitizeHtml (lib/outcome-merge.mjs), 已是安全 HTML 子集
  // 直接 inline 作 innerHTML, 不再 escapeHtml (escapeHtml 会破坏 <code><strong> 等 sanitized 标签的渲染)
  // 与 outcome-panel L537 的 (outcome.summary || '') 处理一致
  const previewBlock = TEMPLATE.match(/['"`]<div class="outcome-preview[\s\S]{0,500}/);
  assert.ok(previewBlock);
  assert.match(previewBlock[0], /outcome\.summary\s*\|\|\s*['"`]['"`]/,
    'preview must inline outcome.summary as sanitized HTML (no escapeHtml wrap)');
});

test('outcome-panel removes summary independent row', () => {
  // 去重: summary 不再在 outcome-panel 单独 row 渲染
  // 断言模板内不含 class="outcome-summary"
  assert.equal(TEMPLATE.includes('class="outcome-summary"'), false,
    'outcome-panel must NOT have .outcome-summary independent row (deprecated)');
});

test('outcome-panel keeps outcome-meta + diff', () => {
  // 但 .outcome-meta (ISO 时间) + diff 区域保留
  assert.match(TEMPLATE, /class="outcome-meta"/,
    'outcome-panel must still render .outcome-meta with ISO time');
  // diff 渲染区域 (查看 diff 按钮 / outcome-diff 等)
  assert.match(TEMPLATE, /outcome-diff|diff-btn/,
    'outcome-panel must still render diff area');
});
