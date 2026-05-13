#!/usr/bin/env bash
# End-to-end smoke for decision-board skill.
# Runs the full lifecycle: render → user-decisions → outcomes-only patch → verify.
set -euo pipefail

HERE="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "── 1) render"
node "$HERE/scripts/render.mjs" \
  --items "$HERE/references/examples/governance-audit.items.json" \
  --out "$TMP/board.html" \
  --project-root "$HERE/../.."   # parent dir of skill bundle; loc fields are looked up here, missing files are skipped gracefully
test -f "$TMP/board.html"
grep -q '<!-- DECISION_BOARD_OUTCOMES_START -->' "$TMP/board.html"
grep -q '"R-01"' "$TMP/board.html"
echo "  ✓ board.html generated ($(stat -c%s "$TMP/board.html") bytes)"

echo "── 2) simulate user decisions"
cat > "$TMP/decisions.json" <<'JSON'
{
  "schema": "decision-board-decisions-v1",
  "decisions": {
    "R-01": { "status": "accept", "notes": "" },
    "U-01": { "status": "reject", "notes": "保留作为愿景" },
    "M-01": { "status": "accept" }
  }
}
JSON

echo "── 3) prepare fake diffs"
mkdir -p "$TMP/diffs"
cat > "$TMP/diffs/R-01.diff" <<'DIFF'
--- a/AGENTS.md
+++ b/AGENTS.md
@@ -58,7 +58,3 @@
-### 做契约变更
-1. 先确认...
-2. 先更新测试。
+### 做契约变更
+先识别触发条件后跳转 governance.md。
DIFF
cat > "$TMP/diffs/M-01.diff" <<'DIFF'
--- a/AGENTS.md
+++ b/AGENTS.md
@@ -1,1 +1,2 @@
+## 硬约束 vs 守则
DIFF

echo "── 4) prepare summaries map"
cat > "$TMP/summaries.json" <<'JSON'
{
  "R-01": "删除 5 步流程，链接到 governance.md",
  "M-01": "AGENTS.md 加入「硬约束 vs 守则」小节"
}
JSON

echo "── 5) render --mode outcomes-only"
node "$HERE/scripts/render.mjs" \
  --mode outcomes-only \
  --html "$TMP/board.html" \
  --decisions "$TMP/decisions.json" \
  --diffs-dir "$TMP/diffs" \
  --summaries "$TMP/summaries.json"

echo "── 6) verify outcomes injected"
grep -q '实施反馈：' "$TMP/board.html" || { echo "FAIL: outcomes section header missing"; exit 1; }
grep -q '"R-01"' "$TMP/board.html"
grep -q '"outcome"' "$TMP/board.html" || { echo "FAIL: outcome field missing"; exit 1; }

# Extract and validate JSON island
python3 - "$TMP/board.html" <<'PY'
import json, re, sys
with open(sys.argv[1]) as f:
    h = f.read()
m = re.search(r'<script type="application/json" id="board-data">([\s\S]*?)</script>', h)
data = json.loads(m.group(1))
items = {f['id']: f for f in data['items']}
assert 'outcome' in items['R-01'], "R-01 should have outcome"
assert 'outcome' in items['M-01'], "M-01 should have outcome"
assert 'outcome' not in items['U-01'], "U-01 should NOT have outcome (rejected)"
assert items['R-01']['outcome']['summary'] == '删除 5 步流程，链接到 governance.md', \
    f"unexpected summary: {items['R-01']['outcome']['summary']}"
assert '--- a/AGENTS.md' in items['R-01']['outcome']['diff'], "diff missing"
print('  ✓ JSON island outcome fields correct')
PY

echo "── 7) idempotency check"
node "$HERE/scripts/render.mjs" \
  --mode outcomes-only \
  --html "$TMP/board.html" \
  --decisions "$TMP/decisions.json" \
  --diffs-dir "$TMP/diffs" \
  --summaries "$TMP/summaries.json" > /dev/null
# Done-state badges still present, count still 2 (one per done item)
done_count=$(grep -o '已实施' "$TMP/board.html" | wc -l)
[ "$done_count" -eq 2 ] || { echo "FAIL: expected 2 '已实施' markers after idempotent re-inject, got $done_count"; exit 1; }
echo "  ✓ idempotent"

echo "── 8) error-path: bad items"
echo '{"items": [{"id":"X"}]}' > "$TMP/bad.json"
if node "$HERE/scripts/render.mjs" --items "$TMP/bad.json" --out "$TMP/should-not-exist.html" 2>"$TMP/err.txt"; then
  echo "FAIL: render should reject bad items"
  exit 1
fi
grep -q 'INVALID_ITEMS_FORMAT' "$TMP/err.txt" || { cat "$TMP/err.txt"; exit 1; }
echo "  ✓ schema violation returns INVALID_ITEMS_FORMAT"

echo ""
echo "✓ all e2e checks passed"
echo "  HTML for manual inspection: $TMP/board.html"
echo "  (cp to /tmp/ if you want to keep it across this script's trap cleanup)"
