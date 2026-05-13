/** Shared outcome merging logic used by render.mjs. */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { sanitizeHtml } from './sanitize-html.mjs';

export const OUTCOME_BADGES = {
  done:    { icon: '✅', label: '已实施' },
  blocked: { icon: '⛔', label: '已回滚' },
  partial: { icon: '⏸', label: '部分完成' },
  failed:  { icon: '❌', label: '失败' }
};

export const MARKER_START = '<!-- DECISION_BOARD_OUTCOMES_START -->';
export const MARKER_END = '<!-- DECISION_BOARD_OUTCOMES_END -->';

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, (c) =>
    c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&quot;');
}

export function nowIso() {
  return new Date().toISOString().replace(/\.\d+Z$/, 'Z');
}

export function readDiffIfPresent(diffsDir, id) {
  if (!diffsDir) return null;
  const p = join(diffsDir, id + '.diff');
  if (!existsSync(p)) return null;
  try { return readFileSync(p, 'utf-8'); }
  catch { return null; }
}

/**
 * Resolve raw summaries entry into { status, summary }.
 * - string  → { status: 'done', summary: string }
 * - object  → { status: obj.status || 'done', summary: obj.summary || '已实施' }
 * - missing → null (caller falls back to notes / default)
 */
export function resolveSummary(raw) {
  if (raw == null) return null;
  if (typeof raw === 'string') return { status: 'done', summary: raw };
  if (typeof raw === 'object') {
    return {
      status: typeof raw.status === 'string' && raw.status ? raw.status : 'done',
      summary: typeof raw.summary === 'string' ? raw.summary : '已实施'
    };
  }
  return null;
}

/**
 * Merge outcomes into items array (in-place mutation).
 * For each item whose decisions[id].status === 'accept', writes f.outcome.
 *
 * Returns outcomes array for downstream use (buildOutcomesHtml).
 */
export function mergeOutcomesIntoItems(items, decisions, summaries, diffsDir, completedAt) {
  const outcomes = [];
  for (const f of items || []) {
    const d = decisions[f.id];
    if (!d || d.status !== 'accept') continue;
    const resolved = resolveSummary(summaries[f.id]);
    const outcomeStatus = resolved ? resolved.status : 'done';
    const summary = sanitizeHtml(resolved
      ? resolved.summary
      : ((d.notes && d.notes.trim()) || '已实施'));
    const diff = readDiffIfPresent(diffsDir, f.id);
    // Preserve first completedAt across reruns for strict idempotency;
    // status/summary/diff still re-merge from current disk artifacts.
    const preservedTime = (f.outcome && f.outcome.completedAt) || completedAt;
    const outcome = { status: outcomeStatus, completedAt: preservedTime, summary };
    if (diff) outcome.diff = diff;
    f.outcome = outcome;
    outcomes.push({ id: f.id, status: outcomeStatus, summary, completedAt: preservedTime });
  }
  return outcomes;
}

/**
 * Build the outcomes marker block.
 * section 始终为空 — outcome 信息已在 (1) persist-bar 统计 (✅ N / ⛔ N / ...)
 * (2) item header status badge (✅ / ⛔ / ⏸ / ❌) (3) item 卡片 outcome-panel (含 diff)
 * 三处呈现, 顶部独立 "实施反馈" 列表是重复 surface。marker 保留作为 outcomes-only
 * mode 的 patch 点锚定, section 保留作为 marker 内的 placeholder element (CSS
 * .outcomes-section:empty { display: none } 让其零占位)。
 * `outcomes` 参数保留用于签名向后兼容, 实际不再消费。
 */
// eslint-disable-next-line no-unused-vars
export function buildOutcomesHtml(_outcomes) {
  return `${MARKER_START}\n  <section class="outcomes-section" id="outcomes-section"></section>\n  ${MARKER_END}`;
}
