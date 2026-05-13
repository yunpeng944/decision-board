# 仓库指南

> **元规则**：本文件只列「改本 repo 的 agent 不可从单文件代码导出的约束」—— 跨层契约、设计意图、范围边界。能从单文件 `.mjs` / `.test.mjs` / `package.json` 直接读出的（`npm test` 入口、CLI flag、`errors.mjs` CODES、`sanitize-html.mjs` 规则、`outcome-merge.mjs` 模型、JSDoc 习惯、Node 18+ 版本）一律不复制，frontier model 拿到仓库自然会找；复制只会 drift。

## 项目目标

本文件是改 `decision-board` 仓库代码的 agent 守则。产品定位、调用流程、跨工具兼容、items.json schema 见 [SKILL.md](SKILL.md) 与 [README.md](README.md)；调用流程不在此处复述。

## 先读

修改本 repo 前按顺序读：

1. [`SKILL.md`](SKILL.md) 「数据模型」+「三步工作流」节（行为模型 + 用户 `notes` vs agent `agentNotes` 协议）
2. `references/items.schema.json`（items.json 完整字段 schema）
3. `templates/board.test.mjs`（200+ assertion 是硬契约真源 — 改 template / 浏览器 JS 前必看）
4. `scripts/lib/errors.mjs` `CODES` 表（错误码字典真源 — stderr JSON 格式参考它）

## 跨层契约

以下符号被 `render.mjs` + `scripts/lib/outcome-merge.mjs` + 浏览器 JS + 用户外部粘贴的旧 prompt **多方共享**。重命名 / 复制 / 重排在单文件 test 可能照过，但在另一层静默失败。

**模板锚点**（`templates/board.html` / `templates/index.html`）

- `{{BOARD_DATA}}` / `{{GENERATOR_VERSION}}` / `{{AUTO_RELOAD_META}}`（board）
- `{{INDEX_DATA}}`（index）
- `id="board-data"` JSON 岛容器
- `<!-- DECISION_BOARD_OUTCOMES_START -->` / `<!-- DECISION_BOARD_OUTCOMES_END -->` 成对 marker

新增同类锚点必须同 PR 配 `templates/board.test.mjs` 或 `index.test.mjs` 的 assertion。

**浏览器导出 prompt 三步结构**（`buildPromptPayload`）

是 browser → external agent 的 **跨进程 + 跨时间** 机器接口 —— 用户旧 chat 历史里粘贴的 prompt 也要解析得出。以下不能改名 / 重排：

- `# Step 1` 用 `mkdir -p {board_dir} && cat > {board_dir}/decisions.json <<'EOF_DECISIONS' ... EOF_DECISIONS` shell heredoc
- `# Step 2` 实施 accept + 写 `summaries.json` + 落 `diffs/<id>.diff`
- `# Step 3` 用 `__meta.paths.render_script` 调 render 重渲

`EOF_DECISIONS` 字符串、`# Step N` marker、`__meta.paths.render_script` 字段名都是契约的一部分。

## 不变量与字段协议

**离线 + 磁盘权威**（设计意图，非"当前未实现"）

`board.html` 是本地 `file://` 单文件，状态全部在磁盘 JSON。下述不变量适用所有 PR：

- 全部 CSS / JS 内联到 HTML；禁 `<link href=http>` / `<script src=http>` / `fetch()` / 任何网络调用
- 禁 `localStorage` / `IndexedDB` / `sessionStorage`
- `boardData.__diskDecisions`（render 写进 JSON 岛）= 浏览器决定的权威源；浏览器内勾选 == 临时编辑态；唯一保存路径是「🤖 复制为 prompt」→ shell heredoc 落 disk

「我加个 `localStorage` 让用户刷新不丢临时勾选」是违反两层意图的 anti-pattern，应拒。

**用户 `notes` ≠ agent `agentNotes`**

`decisions.json` 每条 item 有两个独立文本字段，agent 实施流程必须遵守：

- **`notes`**：用户专属。来自浏览器决定面板 textarea。**Agent 永不读 / 改 / 追加 / 删除，即使值为空也不写入此字段。** 这是对 agent **自身行为**的约束，存在于调用 skill 的过程层面，**代码运行时拦不住** —— 改 browser export / Step 1 heredoc / round-trip 序列化逻辑时需主动守。
- **`agentNotes`**：agent 专属。任何想让用户看到的补充（plan 调整 / Explore 发现 / 阻塞上下文）写这里。支持 sanitized HTML 子集（详见 [SKILL.md L98-124](SKILL.md)）。浏览器自动渲染 💬 黄徽标 + Agent 回复块。
- `decisions.history.jsonl` 只记 `status` 转移 + `notesChanged` 布尔，**不存 notes 文本**（隐私）。

## 不做的事

防 scope creep。"代码里没有 X" ≠ "还没做 X"；下述方向是 **永远不做**：

- markdown 渲染（items 字段接受 HTML 子集，调用方先转 HTML 再传入）
- 服务端 / SaaS / 后端 API（HTML 离线、自包含）
- 浏览器持久化（`localStorage` / `IndexedDB`）—— 与磁盘权威冲突
- 多人协作 / 权限 / 投票 —— 这是单人工具
- 排序 / 数值打分 / 优先级排程 —— 决策只有三态（待定 / 采纳 / 拒绝）

PR 触及上述方向直接 reject 或建议 fork 改造。
