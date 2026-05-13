/** Tests for lib/outcome-merge.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  resolveSummary, readDiffIfPresent, mergeOutcomesIntoItems,
  buildOutcomesHtml, OUTCOME_BADGES, MARKER_START, MARKER_END
} from './outcome-merge.mjs';

test('resolveSummary: null/undefined returns null', () => {
  assert.equal(resolveSummary(null), null);
  assert.equal(resolveSummary(undefined), null);
});

test('resolveSummary: string → status=done', () => {
  assert.deepEqual(resolveSummary('hello'), { status: 'done', summary: 'hello' });
});

test('resolveSummary: object with status', () => {
  assert.deepEqual(resolveSummary({ status: 'blocked', summary: 'b' }), { status: 'blocked', summary: 'b' });
});

test('resolveSummary: object without status defaults to done', () => {
  assert.deepEqual(resolveSummary({ summary: 'b' }), { status: 'done', summary: 'b' });
});

test('resolveSummary: empty object → status=done, summary=已实施', () => {
  assert.deepEqual(resolveSummary({}), { status: 'done', summary: '已实施' });
});

test('readDiffIfPresent: null dir returns null', () => {
  assert.equal(readDiffIfPresent(null, 'X'), null);
});

test('readDiffIfPresent: missing file returns null', () => {
  const root = mkdtempSync(join(tmpdir(), 'om-'));
  try { assert.equal(readDiffIfPresent(root, 'X'), null); }
  finally { rmSync(root, { recursive: true }); }
});

test('readDiffIfPresent: existing file returns content', () => {
  const root = mkdtempSync(join(tmpdir(), 'om-'));
  try {
    writeFileSync(join(root, 'X.diff'), 'diff content');
    assert.equal(readDiffIfPresent(root, 'X'), 'diff content');
  } finally { rmSync(root, { recursive: true }); }
});

test('mergeOutcomesIntoItems: writes f.outcome and NO f.done alias', () => {
  const items = [
    { id: 'A', cat: 1, title: 't1' },
    { id: 'B', cat: 1, title: 't2' },
  ];
  const decisions = { A: { status: 'accept', notes: 'a-note' } };
  const summaries = { A: 'a-summary' };
  const outcomes = mergeOutcomesIntoItems(items, decisions, summaries, null, 'T');
  assert.deepEqual(items[0].outcome, { status: 'done', completedAt: 'T', summary: 'a-summary' });
  assert.equal(items[0].done, undefined, 'should NOT write f.done alias');
  assert.equal(items[1].outcome, undefined);
  assert.equal(items[1].done, undefined);
  assert.deepEqual(outcomes, [{ id: 'A', status: 'done', summary: 'a-summary', completedAt: 'T' }]);
});

test('mergeOutcomesIntoItems: skips non-accept decisions', () => {
  const items = [{ id: 'A', cat: 1, title: 't' }];
  const decisions = { A: { status: 'reject' } };
  const outcomes = mergeOutcomesIntoItems(items, decisions, {}, null, 'T');
  assert.equal(items[0].outcome, undefined);
  assert.deepEqual(outcomes, []);
});

test('mergeOutcomesIntoItems: object form sets status (blocked/partial/failed)', () => {
  const items = [
    { id: 'A', cat: 1, title: 'a' },
    { id: 'B', cat: 1, title: 'b' },
    { id: 'C', cat: 1, title: 'c' },
  ];
  const decisions = {
    A: { status: 'accept' },
    B: { status: 'accept' },
    C: { status: 'accept' },
  };
  const summaries = {
    A: { status: 'blocked', summary: 'rolled-back' },
    B: { status: 'partial', summary: 'half' },
    C: { status: 'failed', summary: 'err' },
  };
  mergeOutcomesIntoItems(items, decisions, summaries, null, 'T');
  assert.equal(items[0].outcome.status, 'blocked');
  assert.equal(items[1].outcome.status, 'partial');
  assert.equal(items[2].outcome.status, 'failed');
});

test('mergeOutcomesIntoItems: attaches diff content when diffsDir given', () => {
  const root = mkdtempSync(join(tmpdir(), 'om-'));
  try {
    writeFileSync(join(root, 'A.diff'), 'unified diff content');
    const items = [{ id: 'A', cat: 1, title: 't' }];
    const decisions = { A: { status: 'accept' } };
    mergeOutcomesIntoItems(items, decisions, {}, root, 'T');
    assert.equal(items[0].outcome.diff, 'unified diff content');
  } finally { rmSync(root, { recursive: true }); }
});

test('mergeOutcomesIntoItems: fallback summary uses decision.notes', () => {
  const items = [{ id: 'A', cat: 1, title: 't' }];
  const decisions = { A: { status: 'accept', notes: 'my-notes' } };
  mergeOutcomesIntoItems(items, decisions, {}, null, 'T');
  assert.equal(items[0].outcome.summary, 'my-notes');
});

test('mergeOutcomesIntoItems: fallback to 已实施 when no notes', () => {
  const items = [{ id: 'A', cat: 1, title: 't' }];
  const decisions = { A: { status: 'accept' } };
  mergeOutcomesIntoItems(items, decisions, {}, null, 'T');
  assert.equal(items[0].outcome.summary, '已实施');
});

test('mergeOutcomesIntoItems: sanitizes summary (string form)', () => {
  const items = [{ id: 'A', cat: 1, title: 't' }];
  const decisions = { A: { status: 'accept' } };
  const summaries = { A: '<script>alert(1)</script>已删除' };
  mergeOutcomesIntoItems(items, decisions, summaries, null, 'T');
  assert.equal(items[0].outcome.summary.includes('<script>'), false);
  assert.ok(items[0].outcome.summary.includes('已删除'));
});

test('mergeOutcomesIntoItems: sanitizes summary (object form)', () => {
  const items = [{ id: 'A', cat: 1, title: 't' }];
  const decisions = { A: { status: 'accept' } };
  const summaries = { A: { status: 'blocked', summary: '<img onerror=x>受阻' } };
  mergeOutcomesIntoItems(items, decisions, summaries, null, 'T');
  assert.equal(/onerror\s*=/i.test(items[0].outcome.summary), false);
  assert.ok(items[0].outcome.summary.includes('受阻'));
});

test('mergeOutcomesIntoItems: sanitizes fallback notes summary', () => {
  const items = [{ id: 'A', cat: 1, title: 't' }];
  const decisions = { A: { status: 'accept', notes: '<a href="javascript:bad()">x</a>说明' } };
  mergeOutcomesIntoItems(items, decisions, {}, null, 'T');
  assert.equal(items[0].outcome.summary.includes('javascript:bad'), false);
  assert.ok(items[0].outcome.summary.includes('说明'));
});

test('mergeOutcomesIntoItems: preserves first completedAt across reruns', () => {
  const items = [{ id: 'A', cat: 1, title: 't' }];
  const decisions = { A: { status: 'accept' } };
  const summaries = { A: 'first-summary' };
  // First merge — establishes outcome.completedAt = 'T1'
  mergeOutcomesIntoItems(items, decisions, summaries, null, 'T1');
  assert.equal(items[0].outcome.completedAt, 'T1');
  // Re-merge with a different completedAt arg + different summary —
  // status/summary should re-merge, but completedAt must stick at T1.
  mergeOutcomesIntoItems(items, decisions, { A: 'second-summary' }, null, 'T2');
  assert.equal(items[0].outcome.completedAt, 'T1', 'first completedAt must be preserved');
  assert.equal(items[0].outcome.summary, 'second-summary', 'summary still re-merges');
});

// outcomes-section deprecated. buildOutcomesHtml 始终返回 empty section
// + markers (outcome 信息已分散到 persist-bar / item header / outcome-panel 三处)。

test('buildOutcomesHtml: always returns empty section with markers regardless of outcomes', () => {
  // Empty input
  const emptyHtml = buildOutcomesHtml([]);
  assert.ok(emptyHtml.includes(MARKER_START));
  assert.ok(emptyHtml.includes(MARKER_END));
  assert.ok(emptyHtml.includes('<section class="outcomes-section"'));
  assert.equal(emptyHtml.includes('<h2>'), false, 'empty must not emit h2');

  // Non-empty input: still empty
  const outcomes = [
    { id: 'A', status: 'done', summary: 'x', completedAt: 'T' },
    { id: 'B', status: 'blocked', summary: 'y', completedAt: 'T' },
  ];
  const html = buildOutcomesHtml(outcomes);
  assert.equal(html.includes('<h2>实施反馈：'), false, 'must not emit 实施反馈 h2');
  assert.equal(html.includes('outcome-row'), false, 'must not emit outcome-row');
  assert.equal(html.includes('已回滚'), false, 'must not emit 已回滚 label');
  // Section element still exists as marker placeholder (CSS :empty hides it)
  assert.ok(html.includes('<section class="outcomes-section"'));
});

test('OUTCOME_BADGES exports done/blocked/partial/failed', () => {
  assert.ok(OUTCOME_BADGES.done);
  assert.ok(OUTCOME_BADGES.blocked);
  assert.ok(OUTCOME_BADGES.partial);
  assert.ok(OUTCOME_BADGES.failed);
  assert.equal(OUTCOME_BADGES.done.icon, '✅');
  assert.equal(OUTCOME_BADGES.blocked.icon, '⛔');
});
