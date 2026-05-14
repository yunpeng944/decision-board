# decision-board · 执行协议

收到的 clipboard prompt 已用 `@<本文件绝对路径>` 把本协议内联到你的上下文，并且声明了 3 条路径：
`board_dir` / `items` / `project_root`。本协议告诉你 Step 1 heredoc 落盘后还要做什么（Step 2 / Step 3）。

## 工件路径推导

clipboard 未显式给出时，按以下规则推：

- `html`          = `<board_dir>/board.html`
- `summaries`     = `<board_dir>/summaries.json`
- `diffs_dir`     = `<board_dir>/diffs/`
- `decisions`     = `<board_dir>/decisions.json`（Step 1 heredoc 落盘目标）
- `render_script` = 把 clipboard `@` 行里的 `prompts/execute-protocol.md` 替换为 `scripts/render.mjs`
  - 例：`@/home/ub01/.claude/skills/decision-board/prompts/execute-protocol.md`
    → `render_script = /home/ub01/.claude/skills/decision-board/scripts/render.mjs`

clipboard 显式传某条路径（例如 `html=/custom/out.html`）时以 clipboard 为准。

## Step 2：实施 accept 条目

对 `decisions.json` 中每条 `status === "accept"`：

1. 参照 `items.json` 对应条目的 `proposal` 实施变更（条目带 `dependsOn` 时先做依赖）
2. `git diff -- <file>` 保存到 `<diffs_dir>/<id>.diff`
3. 摘要写到 `<summaries>`：
   - 成功：`{"<id>": "已删除 N 行 / 新增 ..."}`
   - 受阻 / 部分 / 失败：`{"<id>": {"status": "blocked|partial|failed", "summary": "..."}}`

**不要静默跳过受阻条目**——用 object 形式让浏览器显示 ⛔ 徽标。

### 参考 clipboard 顶部「变更（自上次保存）」决定实施粒度

clipboard 在 `## Step 1` 之前如有「变更」摘要（仅在用户改过决定时出现），按以下规则**节省实施工作**：

- `pending → accept`：**新 accept**，从头实施
- `pending → reject`：用户拒绝，不实施
- `accept → reject`：**撤回 accept**——之前可能已实施过，建议 revert 对应改动并在汇报里说明；至少
  在 `agentNotes` 里告诉用户「上轮我已实施 X，现你改成 reject，需要我 revert 吗？」
- `accept → accept` + `notes 修改`：实施未变（不必重做代码），但**新 notes 可能要求 agent 补充
  `agentNotes`**——例如 notes 里有疑问、反馈或新约束
- `仅 notes 修改`（status 未变）：与上条同
- 未列在变更摘要里的 item：**与上次完全一致**，已完成的实施不要重做

**变更摘要缺失或为空** = 用户没改任何决定（可能只是想让你重看一遍 board）——这种情况按
原状态分布做即可（所有 accept 都从头实施，假设是首轮）。

### Agent 反馈 → `agentNotes` 字段（不要修改用户 `notes`）

需要让用户看到的补充——plan 调整 / Explore 发现 / 阻塞上下文 / AskUserQuestion 收敛结果——
写到对应 item 的 `agentNotes`（与 `status` / `notes` 平级，sanitized HTML 子集：
`<p><ul><ol><li><code><pre><strong><em><b><i><a href><br>`，markdown 语法不自动转换）。
`<script>` / `<style>` / `<iframe>` / `<svg>` / `<base>` / `on*=` / `javascript:` URL 会被 sanitize 删除——
写了浪费 token。

**严禁修改用户 `notes` 字段**——那是用户决定面板的输入区，agent 不得覆盖 / 追加 / 清空。
agent 回复一律走 `agentNotes`。HTML render 时 `agentNotes` 非空会自动在 item header 显示 💬 黄徽标，
body 显示 "Agent 回复" 块（长内容自动折叠）；用户刷新即可看到。

## Step 3：刷新 HTML

```bash
node <render_script> --items <items> --out <html>
```

render 自动从 `<board_dir>` 读 decisions / summaries / diffs/，合成最新 HTML。完成后告诉用户刷新浏览器
看徽标（✅ ⛔ ⏸ ❌）。`status === "pending"` 不实施，但在汇报里列出。

## 汇报要求

执行完后在对话里明确列出：

- ✅ 成功条目（id + 一句话摘要）
- ⛔ blocked / ⏸ partial / ❌ failed 条目（id + 原因 + 后续条件）
- 💬 写了 `agentNotes` 的条目（让用户知道哪里需要 review）

让用户能判定下一步：再开一轮 round-trip、改决定、还是 ship。
