/** In-place HTML patching for an already-rendered decision-board HTML.
 *  patchHtmlDone — merge accepted decisions + outcomes into JSON island and outcomes marker block.
 *  patchHtmlSnippets — refresh JSON island's items[].snippets[] from disk.
 *  Used by render.mjs --mode outcomes-only / --mode snippets-only. */
import { CODES } from './errors.mjs';
import {
  nowIso,
  mergeOutcomesIntoItems,
  buildOutcomesHtml,
  OUTCOME_BADGES,
  MARKER_START,
  MARKER_END
} from './outcome-merge.mjs';
import { loadSnippets } from './snippet-loader.mjs';

const ISLAND_RE = /(<script type="application\/json" id="board-data">)([\s\S]*?)(<\/script>)/;

export { OUTCOME_BADGES };

export function patchHtmlDone(html, decisions, { summaries = {}, diffsDir = null, now = nowIso } = {}) {
  const m = ISLAND_RE.exec(html);
  if (!m) {
    const err = new Error('JSON island <script id="board-data"> not found');
    err.code = CODES.JSON_ISLAND_NOT_FOUND;
    throw err;
  }
  let data;
  try { data = JSON.parse(m[2]); }
  catch (e) {
    const err = new Error('board-data JSON parse failed: ' + e.message);
    err.code = CODES.INVALID_ITEMS_FORMAT;
    throw err;
  }
  const completedAt = now();
  data.__diskDecisions = decisions;
  const outcomes = mergeOutcomesIntoItems(data.items || [], decisions, summaries, diffsDir, completedAt);
  // Update JSON island
  const islandJson = JSON.stringify(data, null, 2).replace(/<\/script>/gi, '<\\/script>');
  const beforeIsland = html.slice(0, m.index) + m[1];
  const afterIsland = m[3] + html.slice(m.index + m[0].length);
  let patched = beforeIsland + '\n' + islandJson + '\n' + afterIsland;

  const startIdx = patched.indexOf(MARKER_START);
  const endIdx = patched.indexOf(MARKER_END);
  if (startIdx === -1) {
    const err = new Error('DECISION_BOARD_OUTCOMES_START marker not found');
    err.code = CODES.RECONCILE_MARKER_NOT_FOUND;
    throw err;
  }
  if (endIdx === -1) {
    const err = new Error('DECISION_BOARD_OUTCOMES_END marker not found');
    err.code = CODES.RECONCILE_MARKER_NOT_FOUND;
    throw err;
  }
  if (endIdx < startIdx) {
    const err = new Error('outcomes markers in wrong order');
    err.code = CODES.RECONCILE_MARKER_DUPLICATED;
    throw err;
  }
  if (patched.indexOf(MARKER_START, startIdx + 1) !== -1 ||
      patched.indexOf(MARKER_END, endIdx + 1) !== -1) {
    const err = new Error('outcomes markers appear more than once');
    err.code = CODES.RECONCILE_MARKER_DUPLICATED;
    throw err;
  }
  const block = buildOutcomesHtml(outcomes);
  patched = patched.slice(0, startIdx) + block + patched.slice(endIdx + MARKER_END.length);
  return { html: patched, outcomes };
}

export function patchHtmlSnippets(html, projectRoot = process.cwd()) {
  const m = ISLAND_RE.exec(html);
  if (!m) {
    const err = new Error('JSON island <script id="board-data"> not found');
    err.code = CODES.JSON_ISLAND_NOT_FOUND;
    throw err;
  }
  const before = html.slice(0, m.index) + m[1];
  const after = m[3] + html.slice(m.index + m[0].length);
  let data;
  try { data = JSON.parse(m[2]); }
  catch (e) {
    const err = new Error('board-data JSON parse failed: ' + e.message);
    err.code = CODES.INVALID_ITEMS_FORMAT;
    throw err;
  }
  data.items = loadSnippets(data.items || [], projectRoot);
  const json = JSON.stringify(data, null, 2).replace(/<\/script>/gi, '<\\/script>');
  return before + '\n' + json + '\n' + after;
}
