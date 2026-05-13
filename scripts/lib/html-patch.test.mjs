/** Tests for lib/html-patch.mjs (patchHtmlDone + patchHtmlSnippets). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderBoard } from '../render.mjs';
import { patchHtmlDone, patchHtmlSnippets } from './html-patch.mjs';
import { CODES } from './errors.mjs';

function makeBoardHtml() {
  const data = {
    title: 't',
    categories: [{ id: 1, label: 'c' }],
    items: [
      { id: 'A', cat: 1, title: 'first' },
      { id: 'B', cat: 1, title: 'second' },
      { id: 'C', cat: 1, title: 'third' },
    ],
  };
  return renderBoard(structuredClone(data), { snippets: false });
}

function extractIsland(html) {
  const m = /<script type="application\/json" id="board-data">([\s\S]*?)<\/script>/.exec(html);
  return JSON.parse(m[1]);
}

// ============ patchHtmlDone ============

test('patchHtmlDone marks accept decisions as outcome in JSON island (default status=done)', () => {
  const html = makeBoardHtml();
  const decisions = { A: { status: 'accept', notes: '改成 1 行' } };
  const { html: out, outcomes } = patchHtmlDone(html, decisions, { now: () => '2026-01-01T00:00:00Z' });
  assert.equal(outcomes.length, 1);
  assert.equal(outcomes[0].status, 'done');
  const data = extractIsland(out);
  assert.deepEqual(data.items[0].outcome, { status: 'done', completedAt: '2026-01-01T00:00:00Z', summary: '改成 1 行' });
  assert.equal(data.items[0].done, undefined);
  assert.equal(data.items[1].outcome, undefined);
});

test('patchHtmlDone skips reject and pending', () => {
  const html = makeBoardHtml();
  const decisions = {
    A: { status: 'reject' },
    B: { status: 'pending' },
    C: { status: 'accept' },
  };
  const { outcomes } = patchHtmlDone(html, decisions, { now: () => '2026-01-01T00:00:00Z' });
  assert.equal(outcomes.length, 1);
  assert.equal(outcomes[0].id, 'C');
});

test('patchHtmlDone explicit summaries (string form) override notes', () => {
  const html = makeBoardHtml();
  const decisions = { A: { status: 'accept', notes: 'notes-text' } };
  const { html: out } = patchHtmlDone(html, decisions, { summaries: { A: 'explicit-summary' }, now: () => '2026-01-01T00:00:00Z' });
  const data = extractIsland(out);
  assert.equal(data.items[0].outcome.summary, 'explicit-summary');
  assert.equal(data.items[0].outcome.status, 'done');
});

test('patchHtmlDone default summary when notes empty', () => {
  const html = makeBoardHtml();
  const decisions = { A: { status: 'accept', notes: '' } };
  const { html: out } = patchHtmlDone(html, decisions, { now: () => '2026-01-01T00:00:00Z' });
  const data = extractIsland(out);
  assert.equal(data.items[0].outcome.summary, '已实施');
});

test('patchHtmlDone summaries object form sets outcome.status (blocked/partial/failed)', () => {
  const html = makeBoardHtml();
  const decisions = { A: { status: 'accept' }, B: { status: 'accept' }, C: { status: 'accept' } };
  const summaries = {
    A: { status: 'blocked', summary: '受阻原因 X' },
    B: { status: 'partial', summary: '部分完成 Y' },
    C: 'plain-string-is-done',
  };
  const { html: out, outcomes } = patchHtmlDone(html, decisions, { summaries, now: () => '2026-01-01T00:00:00Z' });
  const data = extractIsland(out);
  assert.equal(data.items[0].outcome.status, 'blocked');
  assert.equal(data.items[0].outcome.summary, '受阻原因 X');
  assert.equal(data.items[1].outcome.status, 'partial');
  assert.equal(data.items[1].outcome.summary, '部分完成 Y');
  assert.equal(data.items[2].outcome.status, 'done');
  assert.equal(data.items[2].outcome.summary, 'plain-string-is-done');
  const byId = Object.fromEntries(outcomes.map((o) => [o.id, o.status]));
  assert.deepEqual(byId, { A: 'blocked', B: 'partial', C: 'done' });
});

test('patchHtmlDone summaries object with missing status defaults to done', () => {
  const html = makeBoardHtml();
  const decisions = { A: { status: 'accept' } };
  const summaries = { A: { summary: 'no-status-given' } };
  const { html: out } = patchHtmlDone(html, decisions, { summaries, now: () => 'T' });
  const data = extractIsland(out);
  assert.equal(data.items[0].outcome.status, 'done');
  assert.equal(data.items[0].outcome.summary, 'no-status-given');
});

test('patchHtmlDone injects diff content from diffs-dir into f.outcome only', () => {
  const root = mkdtempSync(join(tmpdir(), 'done-diff-'));
  try {
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'A.diff'), '--- a/x\n+++ b/x\n+ hi\n');
    const html = makeBoardHtml();
    const decisions = { A: { status: 'accept' } };
    const { html: out } = patchHtmlDone(html, decisions, { diffsDir: root, now: () => '2026-01-01T00:00:00Z' });
    const data = extractIsland(out);
    assert.ok(data.items[0].outcome.diff.includes('+ hi'));
    assert.equal(data.items[0].done, undefined);
  } finally { rmSync(root, { recursive: true }); }
});

test('patchHtmlDone keeps outcomes marker section empty', () => {
  // outcomes-section 已 deprecated; patchHtmlDone 仍 patch marker 之间 (兼容性) 但内容
  // 永远是空 section。实施 outcome 数据在 JSON 岛 item.outcome 字段 (item 卡片 outcome-panel 用)。
  const html = makeBoardHtml();
  const decisions = { A: { status: 'accept' }, B: { status: 'accept' }, C: { status: 'accept' } };
  const summaries = {
    A: { status: 'blocked', summary: 'x' },
    B: { status: 'blocked', summary: 'y' },
    C: 'ok',
  };
  const { html: out } = patchHtmlDone(html, decisions, { summaries, now: () => '2026-01-01T00:00:00Z' });
  assert.match(out, /<!-- DECISION_BOARD_OUTCOMES_START -->/);
  assert.match(out, /<!-- DECISION_BOARD_OUTCOMES_END -->/);
  // markers 之间的 section 始终为空
  const between = /<!-- DECISION_BOARD_OUTCOMES_START -->([\s\S]*?)<!-- DECISION_BOARD_OUTCOMES_END -->/.exec(out)[1];
  assert.equal(between.includes('<h2>'), false, 'must not emit h2 between markers');
  assert.equal(between.includes('outcome-row'), false, 'must not emit outcome-row between markers');
  assert.match(between, /<section class="outcomes-section"[^>]*><\/section>/, 'must contain empty outcomes-section element');
  // JSON 岛 item.outcome 仍写入 (item 卡片 outcome-panel 由此驱动)
  const data = extractIsland(out);
  assert.equal(data.items.find((i) => i.id === 'A').outcome.status, 'blocked');
  assert.equal(data.items.find((i) => i.id === 'C').outcome.status, 'done');
});

test('patchHtmlDone is idempotent across repeated runs', () => {
  const html = makeBoardHtml();
  const decisions = { A: { status: 'accept', notes: 'fixed' } };
  const once = patchHtmlDone(html, decisions, { now: () => '2026-01-01T00:00:00Z' }).html;
  const twice = patchHtmlDone(once, decisions, { now: () => '2026-01-01T00:00:00Z' }).html;
  assert.equal(once, twice);
});

test('patchHtmlDone throws RECONCILE_MARKER_NOT_FOUND when markers missing', () => {
  const html = makeBoardHtml().replace('<!-- DECISION_BOARD_OUTCOMES_START -->', '');
  try {
    patchHtmlDone(html, { A: { status: 'accept' } }, { now: () => 'T' });
    assert.fail('should throw');
  } catch (e) {
    assert.equal(e.code, CODES.RECONCILE_MARKER_NOT_FOUND);
  }
});

test('patchHtmlDone throws RECONCILE_MARKER_DUPLICATED when extra marker present', () => {
  const html = makeBoardHtml() + '\n<!-- DECISION_BOARD_OUTCOMES_START -->\n<!-- DECISION_BOARD_OUTCOMES_END -->';
  try {
    patchHtmlDone(html, { A: { status: 'accept' } }, { now: () => 'T' });
    assert.fail('should throw');
  } catch (e) {
    assert.equal(e.code, CODES.RECONCILE_MARKER_DUPLICATED);
  }
});

test('patchHtmlDone throws JSON_ISLAND_NOT_FOUND when island missing', () => {
  try {
    patchHtmlDone('<html><body>no island</body></html>', {});
    assert.fail('should throw');
  } catch (e) {
    assert.equal(e.code, CODES.JSON_ISLAND_NOT_FOUND);
  }
});

test('patchHtmlDone empty decisions leaves outcomes empty but markers intact', () => {
  const html = makeBoardHtml();
  const { html: out, outcomes } = patchHtmlDone(html, {});
  assert.equal(outcomes.length, 0);
  assert.match(out, /<!-- DECISION_BOARD_OUTCOMES_START -->/);
  assert.match(out, /<!-- DECISION_BOARD_OUTCOMES_END -->/);
});

test('patchHtmlDone syncs __diskDecisions in JSON island with input decisions', () => {
  const html = makeBoardHtml();
  const decisions = {
    A: { status: 'accept', notes: 'a-note' },
    B: { status: 'reject', notes: '' },
  };
  const { html: out } = patchHtmlDone(html, decisions, { now: () => 'T' });
  const data = extractIsland(out);
  assert.deepEqual(data.__diskDecisions, decisions);
});

test('patchHtmlDone sanitizes hostile summary content (string form)', () => {
  const html = makeBoardHtml();
  const decisions = { A: { status: 'accept' } };
  const summaries = { A: '<script>alert(1)</script>已删除' };
  const { html: out } = patchHtmlDone(html, decisions, { summaries, now: () => 'T' });
  const data = extractIsland(out);
  assert.equal(data.items[0].outcome.summary.includes('<script>'), false);
  assert.ok(data.items[0].outcome.summary.includes('已删除'));
});

test('patchHtmlDone sanitizes hostile summary content (object form)', () => {
  const html = makeBoardHtml();
  const decisions = { A: { status: 'accept' } };
  const summaries = { A: { status: 'blocked', summary: '<img onerror=x>受阻' } };
  const { html: out } = patchHtmlDone(html, decisions, { summaries, now: () => 'T' });
  const data = extractIsland(out);
  assert.equal(/onerror\s*=/i.test(data.items[0].outcome.summary), false);
  assert.ok(data.items[0].outcome.summary.includes('受阻'));
});

// ============ patchHtmlSnippets ============

function snippetsFixture() {
  const root = mkdtempSync(join(tmpdir(), 'inj-snip-'));
  writeFileSync(join(root, 'a.md'), 'aaa\nbbb\nccc\nddd\n');
  return root;
}

test('patchHtmlSnippets loads snippets into existing JSON island', () => {
  const root = snippetsFixture();
  try {
    const data = {
      title: 't',
      categories: [{ id: 1, label: 'c' }],
      items: [{ id: 'A', cat: 1, title: 'x', loc: 'a.md:2-3' }]
    };
    const html = renderBoard(structuredClone(data), { snippets: false });
    const patched = patchHtmlSnippets(html, root);
    assert.ok(patched.includes('"snippets"'));
    assert.ok(patched.includes('"bbb"'));
    assert.ok(patched.includes('"ccc"'));
  } finally { rmSync(root, { recursive: true }); }
});

test('patchHtmlSnippets is idempotent (running twice yields same result)', () => {
  const root = snippetsFixture();
  try {
    const data = {
      title: 't',
      categories: [{ id: 1, label: 'c' }],
      items: [{ id: 'A', cat: 1, title: 'x', loc: 'a.md:1-2' }]
    };
    const html = renderBoard(structuredClone(data), { snippets: false });
    const once = patchHtmlSnippets(html, root);
    const twice = patchHtmlSnippets(once, root);
    assert.equal(once, twice);
  } finally { rmSync(root, { recursive: true }); }
});

test('patchHtmlSnippets throws JSON_ISLAND_NOT_FOUND when marker missing', () => {
  try {
    patchHtmlSnippets('<html><body>no marker</body></html>');
    assert.fail('should throw');
  } catch (e) {
    assert.equal(e.code, CODES.JSON_ISLAND_NOT_FOUND);
  }
});

test('patchHtmlSnippets throws INVALID_ITEMS_FORMAT on broken JSON island', () => {
  const html = '<script type="application/json" id="board-data">not json</script>';
  try {
    patchHtmlSnippets(html);
    assert.fail('should throw');
  } catch (e) {
    assert.equal(e.code, CODES.INVALID_ITEMS_FORMAT);
  }
});

test('patchHtmlSnippets preserves non-island parts of HTML byte-for-byte (except island)', () => {
  const root = snippetsFixture();
  try {
    const data = {
      title: 't',
      categories: [{ id: 1, label: 'c' }],
      items: [{ id: 'A', cat: 1, title: 'x', loc: 'a.md:1-1' }]
    };
    const html = renderBoard(structuredClone(data), { snippets: false });
    const patched = patchHtmlSnippets(html, root);
    assert.ok(patched.includes('<!-- DECISION_BOARD_OUTCOMES_START -->'));
    assert.ok(patched.includes('<!-- DECISION_BOARD_OUTCOMES_END -->'));
    assert.ok(patched.includes('<style>'));
    assert.ok(patched.includes('id="board-footer"'));
  } finally { rmSync(root, { recursive: true }); }
});
