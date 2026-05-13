# decision-board

> 把结构化的「待决策条目集」(items.json) 渲染成可交互离线 HTML，
> 让用户在浏览器里逐条勾选 **待定 / 采纳 / 拒绝** + 写备注，shell heredoc
> 把决定原样落盘到 board 目录，agent 实施后回填 ✅ / ⛔ / ⏸ / ❌ 状态 + diff。
>
> Anthropic **SKILL.md** 规范，零外部依赖（Node 18+ 内置模块），
> 跨 **Claude Code** / **OpenAI Codex CLI** / 任何 SKILL.md 兼容工具。

## 适用场景

任何「提议 → 决定 → 实施 → 对账」型工作流：

- 📋 TODO / backlog triage（本周做什么 / 不做 / 延后）
- 🐛 Bug 列表分拣（修 / 不修 / 延后）
- 📐 RFC / 设计决策评审
- 🛠️ 迁移检查表、风险登记册
- 🔍 Code review（多条 reviewer comments triage）
- 📜 代码审计、文档治理审计、安全清单审查
- 🧹 PR 决策清单

## 安装

```bash
# Claude Code（用户级）
git clone https://github.com/yunpeng944/decision-board ~/.claude/skills/decision-board

# OpenAI Codex CLI
git clone https://github.com/yunpeng944/decision-board ~/.codex/skills/decision-board

# Claude Code 项目级
git clone https://github.com/yunpeng944/decision-board <project>/.claude/skills/decision-board
```

安装后 `/decision-board`（Claude Code）或 `$decision-board`（Codex CLI）即可触发。

## 快速试一下

```bash
git clone https://github.com/yunpeng944/decision-board decision-board
cd decision-board

# 用样例数据渲染一份 HTML
node scripts/render.mjs \
  --items references/examples/todo-triage.items.json
# 默认输出 /tmp/decision-board/<slug>/board.html

# 浏览器打开
xdg-open /tmp/decision-board/frontend-backlog-2026-05/board.html
# 或 wslview / explorer.exe，按平台来
```

## 三步工作流

```text
items.json
     │  node scripts/render.mjs --items ...
     ▼
/tmp/decision-board/<slug>/board.html  ◄────────┐
     │ open in browser                          │
     ▼                                          │
[用户勾选 + 备注]                                │
     │ 点「🤖 复制为 prompt」按钮                  │
     ▼                                          │
shell heredoc + 实施 protocol (剪贴板)           │
     │ paste 给 Claude Code / Codex CLI         │
     ▼                                          │
agent 用 Bash 执行 Step 1 heredoc                │
     │ → decisions.json 落盘                    │
     ▼                                          │
agent 实施 accept 项 + 写 summaries.json + diff  │
     │                                          │ rerun render
     ▼                                          │
[浏览器刷新看徽标 ✅ ⛔ ⏸ ❌] ─────────────────────┘
```

## 输入契约

完整 schema 见 [`references/items.schema.json`](./references/items.schema.json)。最小骨架：

```json
{
  "id": "frontend-backlog-2026-05",
  "title": "Frontend Backlog Triage",
  "categories": [
    { "id": 1, "label": "🐛 Bug", "tone": "red" },
    { "id": 2, "label": "✨ Feature", "tone": "accent" }
  ],
  "items": [
    {
      "id": "T-01",
      "cat": 1,
      "sev": "high",
      "title": "登录页表单回车键不触发提交",
      "loc": "src/components/LoginForm.tsx:42-58",
      "why": "用户在密码输入框按 Enter 时仅 blur，不提交……",
      "proposal": "把 form 上的 onSubmit 改成不依赖按钮 click……"
    }
  ]
}
```

**必填**（每条 item）：`id`、`cat`、`title`
**可选**：`sev`（high/med/low）、`loc`（自动加载源代码片段）、`why`/`proposal`（允许 HTML 子集，自动 sanitize）、`cite`（引用数组）

可以加任意自定义字段（`effort` / `dependsOn` / `tags` / ...），HTML 模板会以 key-value 表格渲染在卡片末尾「扩展信息」区。

更多样例：[`references/examples/`](./references/examples/)（todo-triage / governance-audit / code-review）

## 命令清单

| 命令 | 用途 |
|---|---|
| `node scripts/render.mjs --items <p> [--out <p>]` | items.json → 交互式 HTML（默认 `--mode full`；合并 board 目录的 decisions/summaries/diffs） |
| `node scripts/render.mjs --mode outcomes-only --html <p> --decisions <p>` | 在 HTML 内 patch outcome 区域 |
| `node scripts/render.mjs --mode snippets-only --html <p>` | 增量刷新代码片段 |
| `node scripts/render-index.mjs [--root <dir>] [--out <p>]` | 多 board 索引页（扫 `<root>/*/board.html` 出 landing page） |

所有脚本失败时 stderr 输出单行 JSON：`{ code, message, action }`。错误码完整字典见 [`SKILL.md`](./SKILL.md#错误码字典)。

## 跨工具兼容

| 工具 | 触发 | SKILL.md 加载机制 |
|---|---|---|
| Claude Code | `/decision-board` | `~/.claude/skills/`、`<proj>/.claude/skills/` |
| OpenAI Codex CLI | `$decision-board` | `~/.codex/skills/`、按 [agentskills.io](https://agentskills.io/specification) 规范 |
| 其他 SKILL.md 兼容工具 | 按各工具约定 | 任何受支持的 skill 目录 |

**关键**：bundle 内的脚本零外部依赖，只用 Node 18+ 内置模块（`node:fs` / `node:path` / `node:url`），安装到任何主机后无需 `npm install`。

## 开发

```bash
git clone https://github.com/yunpeng944/decision-board
cd decision-board
node --version    # 需要 v18+

# 跑全套单元测试（220+ tests）
npm test
# 等价于
node --test 'scripts/**/*.test.mjs' 'templates/*.test.mjs'

# 端到端 smoke
tests/e2e.sh
```

零 `npm install`、零 dev dependencies、零编译——直接改、直接跑。

## 安全

- `why` / `proposal` 字段允许 HTML 子集（`<p>` / `<ul>` / `<li>` / `<code>` / `<a>` / `<strong>` / `<em>` 等）。
- `<script>` / `<style>` / `on*=` / `javascript:` / `data:text/html` URL / `<iframe>` / `<object>` 在渲染前自动剥离（见 [`scripts/lib/sanitize-html.mjs`](./scripts/lib/sanitize-html.mjs)）。
- 浏览器端 JS 用 `addEventListener`，无 inline event handler，CSP-friendly。
- 决定持久化在 **磁盘 JSON 文件**（decisions.json / summaries.json），不用 localStorage / IndexedDB——浏览器是一次性 UI。两份独立 board 走不同 `items.id` 即完全隔离。
- HTML 完全离线，无 CDN、无外部资源、无追踪。

## 不做的

- 不渲染 markdown（items 接受 HTML 子集；需要 markdown 请调用方先转 HTML）
- 不做服务端、不做后端 API、不接 SaaS
- 不做权限 / 多人协作 / 投票（决定记录在本地磁盘 JSON 文件）
- 不做排序 / 优先级排程 / 数值打分（决策只有三态：待定/采纳/拒绝）

## License

MIT — 见 [LICENSE](./LICENSE)
