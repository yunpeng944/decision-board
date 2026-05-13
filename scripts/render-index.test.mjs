/** Tests for render-index.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { renderBoard } from './render.mjs';
import { scanBoards, renderIndex, computeCounts, PKG_ROOT } from './render-index.mjs';

function makeBoardAt(dir, items, opts = {}) {
  mkdirSync(dir, { recursive: true });
  const slug = dir.split('/').pop();
  const data = {
    id: opts.id || slug,
    title: opts.title || ('Test ' + slug),
    categories: [{ id: 1, label: 'c' }],
    items
  };
  const html = renderBoard(data, { snippets: false });
  writeFileSync(join(dir, 'board.html'), html);
}

test('scanBoards: empty / non-existent directory returns []', () => {
  const root = mkdtempSync(join(tmpdir(), 'idx-empty-'));
  try {
    assert.deepEqual(scanBoards(root), []);
    assert.deepEqual(scanBoards(join(root, 'nope')), []);
  } finally { rmSync(root, { recursive: true }); }
});

test('scanBoards: picks up single board with title + counts', () => {
  const root = mkdtempSync(join(tmpdir(), 'idx-1-'));
  try {
    makeBoardAt(join(root, 'b1'), [
      { id: 'X-01', cat: 1, title: 'a' },
      { id: 'X-02', cat: 1, title: 'b' }
    ]);
    const boards = scanBoards(root);
    assert.equal(boards.length, 1);
    assert.equal(boards[0].slug, 'b1');
    assert.equal(boards[0].itemCount, 2);
    assert.equal(boards[0].counts.total, 2);
    assert.ok(boards[0].renderedAt, 'renderedAt must be picked from __meta');
    assert.match(boards[0].path, /board\.html$/);
  } finally { rmSync(root, { recursive: true }); }
});

test('scanBoards: multiple boards sorted by renderedAt desc', async () => {
  const root = mkdtempSync(join(tmpdir(), 'idx-multi-'));
  try {
    makeBoardAt(join(root, 'a-old'), [{ id: 'A', cat: 1, title: 't' }]);
    // sleep 1.1s to ensure ISO timestamps differ at second granularity
    await new Promise((r) => setTimeout(r, 1100));
    makeBoardAt(join(root, 'b-new'), [{ id: 'B', cat: 1, title: 't' }]);
    const boards = scanBoards(root);
    assert.equal(boards.length, 2);
    assert.equal(boards[0].slug, 'b-new', 'newest first');
    assert.equal(boards[1].slug, 'a-old');
  } finally { rmSync(root, { recursive: true }); }
});

test('scanBoards: skips corrupted boards (no island / broken JSON)', () => {
  const root = mkdtempSync(join(tmpdir(), 'idx-corrupt-'));
  try {
    makeBoardAt(join(root, 'good'), [{ id: 'X', cat: 1, title: 't' }]);
    mkdirSync(join(root, 'bad-noisland'));
    writeFileSync(join(root, 'bad-noisland', 'board.html'), '<html>not a board</html>');
    mkdirSync(join(root, 'bad-brokenjson'));
    writeFileSync(join(root, 'bad-brokenjson', 'board.html'),
      '<script type="application/json" id="board-data">not json</script>');
    const boards = scanBoards(root);
    assert.equal(boards.length, 1, 'only the good board picked up');
    assert.equal(boards[0].slug, 'good');
  } finally { rmSync(root, { recursive: true }); }
});

test('scanBoards: ignores non-directory entries and dirs without board.html', () => {
  const root = mkdtempSync(join(tmpdir(), 'idx-junk-'));
  try {
    writeFileSync(join(root, 'index.html'), 'some-file');  // file at root, not a board dir
    mkdirSync(join(root, 'emptydir'));                      // dir without board.html
    makeBoardAt(join(root, 'b1'), [{ id: 'X', cat: 1, title: 't' }]);
    const boards = scanBoards(root);
    assert.equal(boards.length, 1);
    assert.equal(boards[0].slug, 'b1');
  } finally { rmSync(root, { recursive: true }); }
});

test('computeCounts: counts decisions and outcomes', () => {
  const items = [
    { id: 'A', cat: 1, title: 'a', outcome: { status: 'done' } },
    { id: 'B', cat: 1, title: 'b' },
    { id: 'C', cat: 1, title: 'c', outcome: { status: 'blocked' } }
  ];
  const diskDec = {
    A: { status: 'accept' },
    B: { status: 'reject' },
    C: { status: 'accept' }
  };
  const c = computeCounts(items, diskDec);
  assert.equal(c.total, 3);
  assert.equal(c.accept, 2);
  assert.equal(c.reject, 1);
  assert.equal(c.done, 1);
  assert.equal(c.blocked, 1);
  assert.equal(c.partial, 0);
});

test('renderIndex: includes both board titles + JSON island', () => {
  const boards = [
    { slug: 'b1', path: '/tmp/x/b1/board.html', title: 'First', id: 'b1', renderedAt: '2026-05-12T10:00:00Z', itemCount: 2, counts: { total: 2, accept: 1, reject: 1, done: 0, blocked: 0, partial: 0, failed: 0 } },
    { slug: 'b2', path: '/tmp/x/b2/board.html', title: 'Second', id: 'b2', renderedAt: '2026-05-12T09:00:00Z', itemCount: 1, counts: { total: 1, accept: 0, reject: 1, done: 0, blocked: 0, partial: 0, failed: 0 } }
  ];
  const html = renderIndex(boards);
  assert.match(html, /<script type="application\/json" id="index-data">/);
  assert.ok(html.includes('"First"'));
  assert.ok(html.includes('"Second"'));
});

test('renderIndex: sanitizes board titles', () => {
  const boards = [{
    slug: 'evil', path: '/tmp/x', title: '<script>alert(1)</script>Evil', id: null,
    renderedAt: 'T', itemCount: 0, counts: { total: 0, accept: 0, reject: 0, done: 0, blocked: 0, partial: 0, failed: 0 }
  }];
  const html = renderIndex(boards);
  assert.equal(html.includes('<script>alert(1)</script>'), false);
  assert.ok(html.includes('Evil'));
});

test('CLI: render-index.mjs end-to-end', () => {
  const root = mkdtempSync(join(tmpdir(), 'idx-cli-'));
  try {
    makeBoardAt(join(root, 'b1'), [{ id: 'X', cat: 1, title: 't' }]);
    const out = join(root, 'index.html');
    const stdout = execFileSync('node', [join(PKG_ROOT, 'scripts/render-index.mjs'), '--root', root, '--out', out], { encoding: 'utf-8' });
    assert.match(stdout, /1 boards/);
    assert.ok(existsSync(out));
    const html = readFileSync(out, 'utf-8');
    assert.match(html, /<script type="application\/json" id="index-data">/);
    assert.ok(html.includes('Test b1'));
  } finally { rmSync(root, { recursive: true }); }
});
