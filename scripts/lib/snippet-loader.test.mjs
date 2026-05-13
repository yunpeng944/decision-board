/** Tests for snippet-loader.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadSnippets } from './snippet-loader.mjs';

function makeFixture() {
  const root = mkdtempSync(join(tmpdir(), 'sniploader-'));
  mkdirSync(join(root, 'docs'), { recursive: true });
  writeFileSync(join(root, 'a.md'), 'one\ntwo\nthree\nfour\nfive\n');
  writeFileSync(join(root, 'docs/b.md'), 'alpha\nbeta\ngamma\n');
  return root;
}

test('single ref reads correct lines', () => {
  const root = makeFixture();
  try {
    const out = loadSnippets([{ id: 'X', loc: 'a.md:2-3' }], root);
    assert.deepEqual(out[0].snippets, [
      { file: 'a.md', start: 2, end: 3, lines: [{ n: 2, text: 'two' }, { n: 3, text: 'three' }] }
    ]);
  } finally { rmSync(root, { recursive: true }); }
});

test('multi-file ref produces multiple snippets', () => {
  const root = makeFixture();
  try {
    const out = loadSnippets([{ id: 'X', loc: 'a.md:1-1 ⇄ docs/b.md:2-3' }], root);
    assert.equal(out[0].snippets.length, 2);
    assert.equal(out[0].snippets[0].file, 'a.md');
    assert.equal(out[0].snippets[1].file, 'docs/b.md');
    assert.deepEqual(out[0].snippets[1].lines, [{ n: 2, text: 'beta' }, { n: 3, text: 'gamma' }]);
  } finally { rmSync(root, { recursive: true }); }
});

test('out-of-range clamped to file length', () => {
  const root = makeFixture();
  try {
    const out = loadSnippets([{ id: 'X', loc: 'a.md:4-99' }], root);
    assert.equal(out[0].snippets[0].end, 5); // file has 5 lines (+ trailing newline)
  } finally { rmSync(root, { recursive: true }); }
});

test('missing file silently produces no snippet', () => {
  const root = makeFixture();
  try {
    const out = loadSnippets([{ id: 'X', loc: 'nonexistent.md:1-3' }], root);
    assert.equal(out[0].snippets, undefined);
  } finally { rmSync(root, { recursive: true }); }
});

test('no loc → unchanged', () => {
  const out = loadSnippets([{ id: 'X', title: 't' }], '/tmp');
  assert.equal(out[0].snippets, undefined);
  assert.equal(out[0].id, 'X');
});

test('caches file reads (same file, multiple refs)', () => {
  const root = makeFixture();
  try {
    const items = [
      { id: 'A', loc: 'a.md:1-2' },
      { id: 'B', loc: 'a.md:3-4' },
    ];
    const out = loadSnippets(items, root);
    assert.equal(out[0].snippets[0].lines.length, 2);
    assert.equal(out[1].snippets[0].lines.length, 2);
  } finally { rmSync(root, { recursive: true }); }
});

test('does not mutate input items', () => {
  const root = makeFixture();
  try {
    const input = [{ id: 'X', loc: 'a.md:1-1' }];
    const out = loadSnippets(input, root);
    assert.equal(input[0].snippets, undefined);
    assert.equal(out[0].snippets.length, 1);
  } finally { rmSync(root, { recursive: true }); }
});
