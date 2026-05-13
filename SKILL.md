---
name: decision-board
description: |
  把结构化的「待决策条目集」(items.json) 渲染成可交互离线 HTML，
  支持用户在浏览器里勾选 采纳/拒绝 + 写备注，再用 shell heredoc 一键
  落盘到 board 目录的 decisions.json / summaries.json / diffs/。
  适用任何「提议 → 决定 → 实施 → 对账」型工作流：TODO triage、bug 分拣、
  RFC 评审、迁移检查表、风险登记册、code review、治理审计、PR triage 等。
  Anthropic SKILL.md 规范，零外部依赖（Node 18+ 内置模块即可），
  跨 Claude Code / Codex CLI / 任何 SKILL.md 兼容工具。
version: 0.5.0
allowed-tools: Read, Write, Edit, Bash
user-invocable: true
command-arg-mode: raw
---

# decision-board

## 何时用

当用户提出任何需要 **逐条决策** 的任务，优先选用本 skill：

- TODO / backlog triage（本周做什么 / 不做 / 延后）
- bug 列表分拣（修 / 不修 / 延后）
- RFC、设计决策评审（采纳 / 拒绝 / 改方案）
- 迁移检查表（一项一项 sign-off）
- 风险登记册（接受 / 缓解 / 转移 / 规避）
- code review（多条 reviewer comments triage）
- 代码审计、文档治理审计、安全清单审查
- PR 决策清单

不要用于：纯文字总结、纯报告输出、没有「逐条决策」语义的任务；多人协作 / 投票（这是单人工具）；带 due-date 的任务排程；带数值打分的评分。

## 数据模型（磁盘权威源）

每份决策板一个独立目录（默认 `/tmp/decision-board/<slug>/`，slug = `items.id || items.title`），五件套：

```
/tmp/decision-board/<slug>/
├── board.html          ← 视图（render 生成；可删可重渲，不丢数据）
├── items.json          ← 决策输入（agent 写）
├── decisions.json      ← 用户决定（浏览器导出 + agent 写）        ← 权威
├── summaries.json      ← 实施摘要（agent 写）                     ← 权威
└── diffs/<id>.diff     ← 实施 diff（agent 写）                    ← 权威
```

**所有状态都在磁盘文件里**。HTML 仅是视图——render 每次从这些 JSON 合成完整 HTML。重渲、删除、并发改 items 都不会丢任何决定或实施反馈。**没有 localStorage**：浏览器内勾选只是临时编辑状态，关闭前必须「🤖 复制为 prompt」让 agent 落盘。

## 三步工作流

### Step 1：准备 items.json

把任务拆成结构化条目，写到 board 目录的 `items.json`。完整 schema 见 `references/items.schema.json`；最小骨架：

```json
{
  "id": "my-board-2026",
  "title": "我的决策板",
  "categories": [{ "id": 1, "label": "blocker", "tone": "red" }],
  "items": [
    { "id": "T-01", "cat": 1, "sev": "high", "title": "…", "loc": "src/foo.ts:10-20", "why": "…", "proposal": "…" }
  ]
}
```

必填字段（每条 item）：`id`（唯一）、`cat`（对应 categories.id）、`title`。可选：`sev`、`loc`（触发自动加载源代码片段）、`why` / `proposal`（允许 HTML 子集，会过 sanitizer）、`cite`。建议**给 items.json 顶层填 `id` 字段**——保证 board 目录 slug 稳定，跨 rerun render 不变。

`why` 和 `proposal` 允许的 HTML：段落 / 列表 / 强调 / `<code>` / `<a>`。`<script>` / `on*=` / `javascript:` URL 会被自动剥离。

样例：`references/examples/governance-audit.items.json`、`references/examples/code-review.items.json`、`references/examples/todo-triage.items.json`。

### Step 2：渲染

```bash
node ${baseDir}/scripts/render.mjs --items <board_dir>/items.json
```

不传 `--out` 时默认输出到 `/tmp/decision-board/<slug>/board.html`（自动 mkdir）。render 同时主动读 `<board_dir>/decisions.json` / `summaries.json` / `diffs/`，存在就合并到 HTML——**rerun render 永远是幂等完整刷新**。

工件路径会作为 `__meta.paths` 注入到 JSON 岛，供浏览器 prompt 模板使用。

输出后告诉用户：文件路径 + `file://` URL（或 `\\wsl.localhost\Ubuntu\...` 路径供 Windows 浏览器）。

### Step 3：用户决定 → 实施 → 回填

用户在浏览器里勾选每条决定，点 **「🤖 复制为 prompt」** 按钮——复制内容是一段精简 prompt：首行用 `@<protocol_file>` 把 `prompts/execute-protocol.md` 内联到 agent 上下文，正文只携带动态部分（`board_dir` / `items` / `project_root` 三条路径 + Step 1 heredoc）。粘到 Claude Code / Codex CLI，客户端展开 `@` → agent 收到完整指令。

- **Step 1（机械执行，在 clipboard 里）**：`mkdir -p {board_dir} && cat > {board_dir}/decisions.json <<'EOF_DECISIONS' ... EOF_DECISIONS` —— shell heredoc 把决定原样写到磁盘。agent 用 Bash 工具一行执行，无解读空间、无忽略风险。
- **Step 2 + Step 3（在 `prompts/execute-protocol.md` 里）**：实施 accept 条目（保存 diff + 摘要四态：成功 / blocked / partial / failed）、写 `agentNotes`（不动用户 `notes`）、刷新 HTML。协议是 clipboard 协议的**单一源**，修改时只改这一个文件，board.html 内不重复。
- **路径推导规则（协议文件内）**：`html` / `summaries` / `diffs_dir` / `decisions` 默认由 `<board_dir>/...` 派生；`render_script` 由 `@` 行替换 `prompts/execute-protocol.md → scripts/render.mjs`。clipboard 显式传则覆盖默认（例如 `--out` 改了 board.html 位置，clipboard 会带 `html=` 行）。

agent 还要在对话中**显式汇报阻塞条目和后续条件**，让用户能判定下一步。

#### 用户 `notes` vs agent `agentNotes`

`decisions.json` 中每个 item 有两个文本字段，**职责分离**：

- **`notes`**：用户专属字段。来自浏览器决定面板里的 textarea。agent **不得修改 / 覆盖 / 追加**——即使为空也不要写入。
- **`agentNotes`**（可选 string，**接受 sanitized HTML 子集**）：agent 专属字段。任何需要让用户看到的补充——plan 调整、Explore 发现的事实、阻塞上下文、未决策提醒、Phase 1/2/3 收敛说明等——写到这里。允许的标签：`<p>` / `<ul>` / `<ol>` / `<li>` / `<code>` / `<pre>` / `<strong>` / `<em>` / `<b>` / `<i>` / `<a href>` / `<br>`；危险标签和属性（`<script>` / `<style>` / `<iframe>` / `<object>` / `<embed>` / `<base>` / `<svg>` / `<canvas>` / `<meta http-equiv=refresh>` / `on*=` / `javascript:` URL）会被 sanitize 删除。markdown 语法（`- list` / `**bold**` / `` `code` ``）不自动转换——直接写 HTML 标签。换行用 `<br>` 或 `<p>`（原文 `\n` 不渲染为可见换行）。

HTML render 会在 agentNotes 非空时自动：

- 在 item header 显示 💬 黄色徽标（tooltip："agent 有回复，展开查看"），让用户浏览时一眼看到哪几条有 agent 回复要看。
- 在 item body 决策面板上方插入只读的 "Agent 回复" 块（amber 左边界 + 浅黄背景），渲染为 sanitized HTML 子集（list / code / strong / link 等富文本元素均可用）。
- 内容超过 400 字符或 5 行时自动折叠 + "展开全文" 按钮（避免长 agent 回复撑爆 board）。

浏览器 "🤖 复制为 prompt" 按钮的导出（next round of decisions.json）会保留 agentNotes，让 agent 的补充在多轮交互中持续可见。

工作区改变后（其他 agent 改了源码 / items.json），任何 agent 跑一次 `render.mjs --items ...` 就能完整刷新 HTML——decisions / summaries / diffs 都从磁盘恢复，**0 数据丢失**。

## 反模式

- 不要让 model 直接生成 HTML，永远走 `render.mjs`。
- 不要用相对路径调脚本，必须 `${baseDir}/scripts/…`。
- 不要在 `item.why` / `proposal` 里直接拼用户输入；不可信内容先转义。
- 不要在 decisions JSON 还在路上时就开始实施；用户没点过「🤖 复制为 prompt」之前是猜。
- **不要静默跳过受阻的 accept 条目**——用 `summaries.json` 的 object 形式（`{"status": "blocked", "summary": "..."}`）让浏览器显示 ⛔ 徽标。
- 不要把两份独立 board 复用同一 `items.id` —— 会撞同一 board 目录，工件混在一起。
- **不要写入或覆盖用户的 `notes` 字段**——那是用户决定面板的输入区。agent 补充走 `agentNotes`（见 Step 3 协议）。
- 不要在 `agentNotes` 里嵌入 `<script>` / `<style>` / `<iframe>` / `<svg>` / `<canvas>` / `<base>` / `on*=` / `javascript:` URL——会被 sanitize 删除（浪费 token）；frontier model 想要的列表 / 代码 / 强调 / 链接已在允许清单内（见 Step 3 协议）。

## 灵活扩展

`items[*]` 是 **strict 白名单**（10 字段：`id` / `cat` / `sev` / `title` / `loc` / `why` / `proposal` / `cite` / `snippets` / `outcome`），不接受任何额外字段；非白名单字段触发 `INVALID_ITEMS_FORMAT`。需要承载结构化元数据（effort / tags / dependsOn / risk-blast-radius 等）时塞进 `why` / `proposal` 的 HTML 子集（`<p>` / `<ul>` / `<li>` / `<em>` / `<code>`）。参考 `references/examples/todo-triage.items.json`。

下面三个仍是灵活点：

- **categories 任意命名 + tone**：label/tone 完全自定义（red/orange/yellow/green/purple/accent），model 自决分类粒度与色系。
- **outcome.status 不限 `done`**：`done` / `blocked` / `partial` / `failed` 是预置样式；未知 status 字符串降级为灰色 default badge，不阻塞渲染。
- **board 顶层 `__meta`**：items.json 可预填 `__meta: {paths: {...}}` 等元数据；render.mjs 会保留它，并补全 paths/renderedAt/renderVersion 字段。

## 效率提示

- 外部资料调研用**并行 WebFetch / WebSearch**（多个工具调用放同一条 message），不要串行。
- items.json 偏大（10+ 条目、长 why/proposal）时，先 Write 骨架再用 Edit 增量填字段。
- `render.mjs` 实测 0.05-0.1s 不是瓶颈；执行慢通常在 model 串行外部调用阶段。
- snippets 不需要时加 `--no-snippets` 跳过 loc 解析与文件读取，可再省 ~10-30ms。
- 只更新 outcome 不重渲整个 HTML 时，用 `render.mjs --mode outcomes-only` 做 in-place patch（更快）；功能上等价（共用 `lib/html-patch.mjs` + `lib/outcome-merge.mjs`）。

## render.mjs --mode（增量场景）

`render.mjs` 默认 `--mode full`（items.json → 完整 HTML）。另支持两个增量模式：

### --mode outcomes-only：in-place outcome patch

agent 实施完后，若想跳过整页 render 直接更新 outcome 区域：

```bash
node ${baseDir}/scripts/render.mjs --mode outcomes-only \
  --html <board_dir>/board.html \
  --decisions <board_dir>/decisions.json \
  --summaries <board_dir>/summaries.json \
  --diffs-dir <board_dir>/diffs
```

与 full render 共用 `lib/outcome-merge.mjs`，结果完全一致。

### --mode snippets-only：刷新代码片段

如果 items.json 改了 loc 字段，可单独刷源代码片段：

```bash
node ${baseDir}/scripts/render.mjs --mode snippets-only \
  --html <board_dir>/board.html [--project-root <path>]
```

只更新 JSON 岛里 `snippets[]`，不动 outcome 或 disk 决定。一般场景下直接 rerun `--mode full` 更直接（也只多几毫秒）。

## watch 模式

迭代场景下，每次手动 `render` 重渲 + 浏览器手动刷新很烦。`--watch` 自动化两步：

```bash
node ${baseDir}/scripts/render.mjs --items <p> --watch [--watch-interval 2] [--auto-reload]
```

- **轮询模式**：每 N 秒（默认 2）检查 items.json + decisions.json + summaries.json + diffs/*.diff 的 mtime；任一变化触发 rerender + stdout `[watch] rerendered at <ts>`。
- 不用 `fs.watch`（跨平台 inotify/FSEvents 坑），polling 在 WSL2 / macOS / Linux 都稳定。
- `--auto-reload`：注入 `<meta http-equiv="refresh" content="N">` 到 HTML，浏览器周期刷新。默认关闭（保 file:// 离线哲学）。
- Ctrl+C 优雅退出。
- 仅 `--mode full` 支持 `--watch`；其他 mode 是一次性操作。

## 决策历史日志

每次 render 自动在 board 目录维护 `.last-decisions.json` 快照；当本次 decisions
与上次不同时，追加一行 JSONL 到 `decisions.history.jsonl`：

```jsonl
{"ts":"2026-05-12T10:00:00Z","op":"full","changes":{"T-01":{"from":"pending","to":"accept","notesChanged":false}}}
{"ts":"2026-05-12T11:30:00Z","op":"outcomes-only","changes":{"T-01":{"from":"accept","to":"reject","notesChanged":true}}}
```

- **隐私**：只记录 `status` 转移 + `notesChanged` 布尔，**不**记录 notes 文本内容。
- 覆盖路径：`render --mode full` 和 `render --mode outcomes-only` 两条写决策路径。
  `snippets-only` 不动 decisions，不写 history。
- 用途：后续 agent 阅读 history 理解"用户改变主意"轨迹；审计 trail。
- 损坏的 `.last-decisions.json` 当不存在处理（首次视为全量新增）。

## 多 board 索引页

当用户在同一台机器上维护多个 board（不同 backlog / 不同 audit / 不同 RFC）时，扫所有 `/tmp/decision-board/<slug>/board.html` 生成一份 landing page，方便快速切换：

```bash
node ${baseDir}/scripts/render-index.mjs [--root /tmp/decision-board] [--out <path>]
```

- 默认扫 `/tmp/decision-board/*/board.html`，输出到 `/tmp/decision-board/index.html`
- 索引页从每份 board.html 的 JSON 岛抽 `__meta.title / renderedAt / id`、按 `renderedAt` 倒序、显示 accept/reject/done/blocked 等计数
- 损坏的 board.html（缺 JSON 岛 / JSON 解析失败）自动跳过 + stderr 警告，不阻塞其余
- 与 board.html 一样是离线 self-contained HTML，无外部资源

适合多 board 协作 / 长期 backlog triage 场景。

## 错误码字典

所有脚本的 stderr 都是单行 JSON：`{ code, message, action }`。

| 错误码 | 含义 | 修复建议 |
|---|---|---|
| `INVALID_ITEMS_FORMAT` | items.json 不符合 schema | 看 stderr 的 path 列表，按顺序修字段 |
| `INVALID_DECISIONS_FORMAT` | decisions.json / summaries.json 不是合法 JSON 或顶层不是对象 | 必须是 `{"T-01": {"status": "accept"}}` 或 `{"decisions": {…}}` |
| `FILE_NOT_FOUND` | 路径不存在 | 确认 --items / --html / --decisions 路径 |
| `FILE_READ_FAILED` | 文件存在但读不了 | 检查权限 |
| `FILE_WRITE_FAILED` | 创建 board 目录或写 HTML 失败 | 检查目录权限、可用空间、是否只读文件系统 |
| `TEMPLATE_PLACEHOLDER_MISSING` | 模板被改坏，丢失 `{{BOARD_DATA}}` | 重新从 skill bundle 拷模板 |
| `RECONCILE_MARKER_NOT_FOUND` | HTML 里 `<!-- DECISION_BOARD_OUTCOMES_START/END -->` 缺失 | 该 HTML 不是 decision-board 生成的；重新 render |
| `RECONCILE_MARKER_DUPLICATED` | 同一对 marker 出现多次 | 同上 |
| `JSON_ISLAND_NOT_FOUND` | `<script id="board-data">` 缺失 | 同上 |
| `ARG_MISSING` | CLI 必填参数缺失 | 看 --help |
| `ARG_INVALID` | 未识别的 CLI 参数 | 看 --help |

## 跨工具兼容

| 工具 | 触发 | 安装位置 |
|---|---|---|
| Claude Code | `/decision-board` | `~/.claude/skills/decision-board/` |
| Codex CLI | `$decision-board` | `~/.codex/skills/decision-board/` |
| 项目级 Claude Code | `/decision-board` | `<project>/.claude/skills/decision-board/` |
| 其他 SKILL.md 兼容工具 | 按各工具约定 | 任何受支持的 skill 目录 |

**关键**：bundle 内的脚本用 Node 18+ 内置模块（`node:fs` / `node:path` / `node:url`），无需 `npm install`。`${baseDir}` 是 host 提供的 skill 目录绝对路径，body 内调用脚本时一律前缀 `${baseDir}/scripts/`。

## 测试

bundle 自带 `node --test 'scripts/**/*.test.mjs' 'templates/*.test.mjs' 'scripts/lib/*.test.mjs'`，零依赖即跑完整套。

## 不做的

- 不做 markdown 渲染（items 字段接受 HTML 子集，需要 markdown 时调用方自行转 HTML 再传入）。
- 不做服务端长驻、不做后端 API、不接任何 SaaS。HTML 离线、自包含。
- **不做浏览器内持久化**：没有 localStorage / IndexedDB，决定在磁盘 JSON 文件里。浏览器是一次性 UI。
- 不做权限 / 多人协作 / 投票；这是单人工具。
- 不做排序 / 优先级排程 / 数值打分（决策只有三态：待定/采纳/拒绝）。
