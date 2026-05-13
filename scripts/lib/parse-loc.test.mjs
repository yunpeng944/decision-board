/** Tests for parse-loc.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLoc } from './parse-loc.mjs';

test('single file:NN-MM', () => {
  assert.deepEqual(parseLoc('AGENTS.md:58-64'), [
    { file: 'AGENTS.md', start: 58, end: 64 }
  ]);
});

test('single file:NN (no range)', () => {
  assert.deepEqual(parseLoc('AGENTS.md:135'), [
    { file: 'AGENTS.md', start: 135, end: 135 }
  ]);
});

test('two files separated by ⇄', () => {
  assert.deepEqual(parseLoc('AGENTS.md:58-64  ⇄  docs/agents-governance.md:61-74'), [
    { file: 'AGENTS.md', start: 58, end: 64 },
    { file: 'docs/agents-governance.md', start: 61, end: 74 }
  ]);
});

test('files separated by + and ⇄ mixed', () => {
  const refs = parseLoc('AGENTS.md:155 ⇄ AGENTS.md:131 + docs/development.md:42-50');
  assert.deepEqual(refs, [
    { file: 'AGENTS.md', start: 155, end: 155 },
    { file: 'AGENTS.md', start: 131, end: 131 },
    { file: 'docs/development.md', start: 42, end: 50 }
  ]);
});

test('bare "NN-NN 行" picks up last file in context', () => {
  const refs = parseLoc('AGENTS.md:22 ⇄ 表格 31-37 行');
  assert.deepEqual(refs, [
    { file: 'AGENTS.md', start: 22, end: 22 },
    { file: 'AGENTS.md', start: 31, end: 37 }
  ]);
});

test('no file ref → empty', () => {
  assert.deepEqual(parseLoc('AGENTS.md 整体'), []);
  assert.deepEqual(parseLoc(''), []);
  assert.deepEqual(parseLoc(null), []);
  assert.deepEqual(parseLoc(undefined), []);
});

test('deduplicates exact duplicate refs', () => {
  const refs = parseLoc('foo.ts:10-20 + foo.ts:10-20');
  assert.equal(refs.length, 1);
});

test('handles full-width colon ：', () => {
  assert.deepEqual(parseLoc('docs/foo.md：12-15'), [
    { file: 'docs/foo.md', start: 12, end: 15 }
  ]);
});

test('handles em-dash and tilde range separators', () => {
  assert.deepEqual(parseLoc('foo.ts:10–20'), [{ file: 'foo.ts', start: 10, end: 20 }]);
  assert.deepEqual(parseLoc('foo.ts:10~20'), [{ file: 'foo.ts', start: 10, end: 20 }]);
});

test('parenthetical extra text after ref is ignored', () => {
  assert.deepEqual(parseLoc('AGENTS.md:135 (输出规范第 1 条)'), [
    { file: 'AGENTS.md', start: 135, end: 135 }
  ]);
});

test('rejects bare range with invalid order', () => {
  // 37-31 不应入选
  const refs = parseLoc('AGENTS.md:22, 37-31 行');
  assert.deepEqual(refs, [{ file: 'AGENTS.md', start: 22, end: 22 }]);
});

test('handles src/ deep paths', () => {
  assert.deepEqual(parseLoc('src/skills/skill-runtime.ts:142-160'), [
    { file: 'src/skills/skill-runtime.ts', start: 142, end: 160 }
  ]);
});

test('non-file numeric text does not steal first ref', () => {
  // "feature-roadmap.md (142 行)" — `(142 行)` is just text mentioning a line count, no file ref structure
  // Our impl yields empty here because there's no file:NN pattern.
  assert.deepEqual(parseLoc('docs/feature-roadmap.md (142 行) 被引用'), []);
});
