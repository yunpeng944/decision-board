/** Tests for render.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { renderBoard, slugify, PKG_ROOT } from './render.mjs';
import { CODES } from './lib/errors.mjs';

const EXAMPLE = JSON.parse(readFileSync(join(PKG_ROOT, 'references/examples/governance-audit.items.json'), 'utf-8'));

test('slugify', () => {
  assert.equal(slugify('Hello World'), 'hello-world');
  assert.equal(slugify('AGENTS.md 治理审计'), 'agents-md');
  assert.equal(slugify(''), 'decision-board');
});

test('renderBoard returns HTML containing board-data JSON island', () => {
  const html = renderBoard(structuredClone(EXAMPLE), { snippets: false });
  assert.match(html, /<script type="application\/json" id="board-data">/);
  assert.match(html, /"R-01"/);
  assert.match(html, /generator" content="decision-board@/);
});

test('renderBoard preserves outcomes markers in output', () => {
  const html = renderBoard(structuredClone(EXAMPLE), { snippets: false });
  assert.match(html, /<!-- DECISION_BOARD_OUTCOMES_START -->/);
  assert.match(html, /<!-- DECISION_BOARD_OUTCOMES_END -->/);
});

test('renderBoard runs sanitizer on why/proposal', () => {
  const data = structuredClone(EXAMPLE);
  data.items[0].why = '<script>alert(1)</script>safe text';
  data.items[0].proposal = '<a href="javascript:bad()">x</a>';
  const html = renderBoard(data, { snippets: false });
  assert.equal(html.includes('alert(1)'), false);
  assert.equal(html.includes('javascript:bad'), false);
  assert.ok(html.includes('safe text'));
});

test('renderBoard escapes </script> in JSON to keep tag balanced', () => {
  const data = structuredClone(EXAMPLE);
  data.items[0].why = 'mention </script> here';
  const html = renderBoard(data, { snippets: false });
  const island = html.split('id="board-data">')[1].split('</script>')[0];
  assert.equal(island.includes('</script>'), false, 'JSON island must not contain raw </script>');
});

test('renderBoard throws on schema violation', () => {
  const bad = { title: 'x', categories: [], items: [{ id: 'A' }] };
  try {
    renderBoard(bad);
    assert.fail('should have thrown');
  } catch (e) {
    assert.equal(e.code, CODES.INVALID_ITEMS_FORMAT);
    assert.ok(e.errors.some((x) => x.path.includes('items/0/cat')));
  }
});

test('renderBoard with snippets loads source files when loc resolves', () => {
  const root = mkdtempSync(join(tmpdir(), 'render-snip-'));
  try {
    writeFileSync(join(root, 'a.md'), 'line1\nline2\nline3\n');
    const data = {
      title: 't',
      categories: [{ id: 1, label: 'c' }],
      items: [{ id: 'A', cat: 1, title: 'x', loc: 'a.md:1-2' }]
    };
    const html = renderBoard(data, { snippets: true, projectRoot: root });
    assert.ok(html.includes('"snippets"'));
    assert.ok(html.includes('"line1"'));
  } finally { rmSync(root, { recursive: true }); }
});

test('end-to-end: governance-audit example renders without errors', () => {
  const html = renderBoard(structuredClone(EXAMPLE), { snippets: false });
  assert.ok(html.includes('确定冗余必须删') || html.includes('① 确定冗余'));
  assert.ok(html.includes('R-01'));
  assert.ok(html.includes('U-01'));
  assert.ok(html.includes('M-01'));
  assert.ok(html.includes('E-01'));
  assert.ok(html.includes('agents.md'));
});

test('end-to-end: code-review example renders without errors', () => {
  const data = JSON.parse(readFileSync(join(PKG_ROOT, 'references/examples/code-review.items.json'), 'utf-8'));
  const html = renderBoard(data, { snippets: false });
  assert.ok(html.includes('PR #2410'));
  assert.ok(html.includes('B-01'));
  assert.ok(html.includes('SQL'));
});

function extractBoardData(html) {
  const m = /<script type="application\/json" id="board-data">([\s\S]*?)<\/script>/.exec(html);
  return JSON.parse(m[1]);
}

test('renderBoard injects __meta with paths/renderedAt/renderVersion', () => {
  const meta = { paths: { items: '/tmp/i.json', html: '/tmp/h.html', projectRoot: '/repo' } };
  const html = renderBoard(structuredClone(EXAMPLE), { snippets: false, meta });
  const data = extractBoardData(html);
  assert.ok(data.__meta, '__meta missing');
  assert.equal(data.__meta.paths.items, '/tmp/i.json');
  assert.equal(data.__meta.paths.html, '/tmp/h.html');
  assert.equal(data.__meta.paths.projectRoot, '/repo');
  assert.match(data.__meta.renderedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.ok(data.__meta.renderVersion);
});

test('renderBoard preserves existing __meta in items.json and merges paths', () => {
  const data = structuredClone(EXAMPLE);
  data.__meta = { custom: 'preserved', paths: { items: '/orig/path', userField: 'kept' } };
  const html = renderBoard(data, { snippets: false, meta: { paths: { html: '/cli/out.html' } } });
  const parsed = extractBoardData(html);
  assert.equal(parsed.__meta.custom, 'preserved');
  assert.equal(parsed.__meta.paths.userField, 'kept');
  assert.equal(parsed.__meta.paths.items, '/orig/path');
  assert.equal(parsed.__meta.paths.html, '/cli/out.html');
});

test('renderBoard works without meta option (default empty paths)', () => {
  const html = renderBoard(structuredClone(EXAMPLE), { snippets: false });
  const data = extractBoardData(html);
  assert.ok(data.__meta);
  assert.deepEqual(data.__meta.paths, {});
  assert.ok(data.__meta.renderedAt);
});

test('renderBoard always injects __diskDecisions (empty when no board-dir)', () => {
  const html = renderBoard(structuredClone(EXAMPLE), { snippets: false });
  const data = extractBoardData(html);
  assert.deepEqual(data.__diskDecisions, {});
});

test('renderBoard auto-loads decisions.json from board-dir', () => {
  const root = mkdtempSync(join(tmpdir(), 'rb-disk-'));
  try {
    writeFileSync(join(root, 'decisions.json'), JSON.stringify({
      decisions: {
        'R-01': { status: 'accept', notes: 'from disk' },
        'R-02': { status: 'reject', notes: '' }
      }
    }));
    const html = renderBoard(structuredClone(EXAMPLE), { snippets: false, boardDir: root });
    const data = extractBoardData(html);
    assert.equal(data.__diskDecisions['R-01'].status, 'accept');
    assert.equal(data.__diskDecisions['R-01'].notes, 'from disk');
    assert.equal(data.__diskDecisions['R-02'].status, 'reject');
    assert.deepEqual(data.__diskDecisions, {
      'R-01': { status: 'accept', notes: 'from disk', agentNotes: '' },
      'R-02': { status: 'reject', notes: '', agentNotes: '' }
    });
  } finally { rmSync(root, { recursive: true }); }
});

test('renderBoard propagates meta.paths.render_script into __meta', () => {
  const meta = { paths: { render_script: '/abs/skill-root/scripts/render.mjs' } };
  const html = renderBoard(structuredClone(EXAMPLE), { snippets: false, meta });
  const data = extractBoardData(html);
  assert.equal(data.__meta.paths.render_script, '/abs/skill-root/scripts/render.mjs');
});

test('renderBoard preserves outcome.completedAt across full re-renders (strict idempotency)', () => {
  const root = mkdtempSync(join(tmpdir(), 'rb-idem-'));
  try {
    writeFileSync(join(root, 'decisions.json'), JSON.stringify({
      decisions: { 'R-01': { status: 'accept' } }
    }));
    writeFileSync(join(root, 'summaries.json'), JSON.stringify({ 'R-01': 'first' }));
    // First render — establishes outcome.completedAt
    const html1 = renderBoard(structuredClone(EXAMPLE), { snippets: false, boardDir: root });
    writeFileSync(join(root, 'board.html'), html1);
    const data1 = extractBoardData(html1);
    const r01first = data1.items.find((f) => f.id === 'R-01');
    const ts1 = r01first.outcome.completedAt;
    assert.ok(ts1, 'first render must set completedAt');

    // Second render — summary changes but timestamp must persist
    writeFileSync(join(root, 'summaries.json'), JSON.stringify({ 'R-01': 'second' }));
    const html2 = renderBoard(structuredClone(EXAMPLE), { snippets: false, boardDir: root });
    const data2 = extractBoardData(html2);
    const r01second = data2.items.find((f) => f.id === 'R-01');
    assert.equal(r01second.outcome.completedAt, ts1, 'second render must preserve first completedAt');
    assert.equal(r01second.outcome.summary, 'second', 'summary still re-merges');
  } finally { rmSync(root, { recursive: true }); }
});

test('CLI: render.mjs injects absolute render_script path into output HTML', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'rb-rs-'));
  const itemsPath = join(tmp, 'items.json');
  const out = join(tmp, 'out.html');
  try {
    writeFileSync(itemsPath, JSON.stringify({
      title: 't', categories: [{ id: 1, label: 'c' }],
      items: [{ id: 'A', cat: 1, title: 'x' }]
    }));
    execFileSync('node', [join(PKG_ROOT, 'scripts/render.mjs'), '--items', itemsPath, '--out', out, '--no-snippets'], { stdio: 'ignore' });
    const html = readFileSync(out, 'utf-8');
    const data = extractBoardData(html);
    assert.ok(data.__meta.paths.render_script, 'render_script must be present in __meta.paths');
    assert.ok(data.__meta.paths.render_script.startsWith('/'), 'render_script must be absolute');
    assert.ok(data.__meta.paths.render_script.endsWith('scripts/render.mjs'), 'render_script must end with scripts/render.mjs');
  } finally { rmSync(tmp, { recursive: true }); }
});

test('CLI: render.mjs injects absolute protocol_file path into output HTML', () => {
  // v2: clipboard 用 @<protocol_file> 引用执行协议；路径必须由 render 注入绝对路径,
  // 跨工具 (Claude Code ~/.claude/, Codex CLI ~/.codex/) 自动适配。
  const tmp = mkdtempSync(join(tmpdir(), 'rb-pf-'));
  const itemsPath = join(tmp, 'items.json');
  const out = join(tmp, 'out.html');
  try {
    writeFileSync(itemsPath, JSON.stringify({
      title: 't', categories: [{ id: 1, label: 'c' }],
      items: [{ id: 'A', cat: 1, title: 'x' }]
    }));
    execFileSync('node', [join(PKG_ROOT, 'scripts/render.mjs'), '--items', itemsPath, '--out', out, '--no-snippets'], { stdio: 'ignore' });
    const html = readFileSync(out, 'utf-8');
    const data = extractBoardData(html);
    assert.ok(data.__meta.paths.protocol_file, 'protocol_file must be present in __meta.paths');
    assert.ok(data.__meta.paths.protocol_file.startsWith('/'), 'protocol_file must be absolute');
    assert.ok(data.__meta.paths.protocol_file.endsWith('prompts/execute-protocol.md'),
      'protocol_file must end with prompts/execute-protocol.md');
  } finally { rmSync(tmp, { recursive: true }); }
});

// CLI dispatcher: --mode outcomes-only / snippets-only / invalid

test('CLI --mode outcomes-only: patches outcomes into existing HTML', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'rb-mode-o-'));
  const items = join(tmp, 'items.json');
  const html = join(tmp, 'b.html');
  const dec = join(tmp, 'dec.json');
  try {
    writeFileSync(items, JSON.stringify({
      title: 't', categories: [{ id: 1, label: 'c' }],
      items: [{ id: 'A', cat: 1, title: 'x' }, { id: 'B', cat: 1, title: 'y' }]
    }));
    // 1) full render first
    execFileSync('node', [join(PKG_ROOT, 'scripts/render.mjs'), '--items', items, '--out', html, '--no-snippets'], { stdio: 'ignore' });
    // 2) write decisions + patch outcomes-only
    writeFileSync(dec, JSON.stringify({ A: { status: 'accept', notes: 'done-it' }, B: { status: 'reject' } }));
    const out = execFileSync('node', [join(PKG_ROOT, 'scripts/render.mjs'), '--mode', 'outcomes-only', '--html', html, '--decisions', dec], { encoding: 'utf-8' });
    assert.match(out, /outcomes-only/);
    assert.match(out, /✅\s*done\s*1/);
    // 3) inspect HTML — A has outcome, B doesn't, __diskDecisions present
    const data = extractBoardData(readFileSync(html, 'utf-8'));
    assert.equal(data.items[0].outcome.summary, 'done-it');
    assert.equal(data.items[1].outcome, undefined);
    assert.deepEqual(data.__diskDecisions, { A: { status: 'accept', notes: 'done-it' }, B: { status: 'reject', notes: '' } });
  } finally { rmSync(tmp, { recursive: true }); }
});

test('CLI --mode snippets-only: refreshes JSON island snippets[]', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'rb-mode-s-'));
  const items = join(tmp, 'items.json');
  const html = join(tmp, 'b.html');
  const src = join(tmp, 'src.md');
  try {
    writeFileSync(src, 'line1\nline2\nline3\n');
    writeFileSync(items, JSON.stringify({
      title: 't', categories: [{ id: 1, label: 'c' }],
      items: [{ id: 'A', cat: 1, title: 'x', loc: 'src.md:1-2' }]
    }));
    // 1) full render WITHOUT snippets (so JSON island has no snippets[])
    execFileSync('node', [join(PKG_ROOT, 'scripts/render.mjs'), '--items', items, '--out', html, '--no-snippets'], { stdio: 'ignore' });
    const before = extractBoardData(readFileSync(html, 'utf-8'));
    assert.equal(before.items[0].snippets, undefined);
    // 2) snippets-only patch (project-root = tmp)
    const out = execFileSync('node', [join(PKG_ROOT, 'scripts/render.mjs'), '--mode', 'snippets-only', '--html', html, '--project-root', tmp], { encoding: 'utf-8' });
    assert.match(out, /snippets-only/);
    const after = extractBoardData(readFileSync(html, 'utf-8'));
    assert.ok(Array.isArray(after.items[0].snippets));
    assert.equal(after.items[0].snippets[0].file, 'src.md');
  } finally { rmSync(tmp, { recursive: true }); }
});

test('CLI --mode invalid: returns ARG_INVALID on stderr', () => {
  try {
    execFileSync('node', [join(PKG_ROOT, 'scripts/render.mjs'), '--mode', 'bogus', '--items', '/dev/null'], { stdio: 'pipe' });
    assert.fail('should have exited non-zero');
  } catch (e) {
    const stderr = (e.stderr || '').toString();
    assert.match(stderr, /ARG_INVALID/, 'stderr must contain ARG_INVALID');
    assert.match(stderr, /unknown --mode/, 'message must explain unknown --mode');
  }
});

// -watch / --auto-reload

test('renderBoard injects meta refresh only when autoReload=true', () => {
  const data = {
    title: 't', categories: [{ id: 1, label: 'c' }],
    items: [{ id: 'A', cat: 1, title: 't' }]
  };
  const off = renderBoard(structuredClone(data), { snippets: false });
  assert.equal(/<meta http-equiv="refresh"/.test(off), false);
  const on = renderBoard(structuredClone(data), { snippets: false, autoReload: true, watchInterval: 3 });
  assert.match(on, /<meta http-equiv="refresh" content="3">/);
});

test('CLI --auto-reload: injects meta refresh', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'rw-ar-'));
  const items = join(tmp, 'items.json');
  const html = join(tmp, 'b.html');
  try {
    writeFileSync(items, JSON.stringify({
      title: 't', categories: [{ id: 1, label: 'c' }],
      items: [{ id: 'A', cat: 1, title: 't' }]
    }));
    execFileSync('node', [
      join(PKG_ROOT, 'scripts/render.mjs'),
      '--items', items, '--out', html, '--no-snippets',
      '--auto-reload', '--watch-interval', '5'
    ], { stdio: 'ignore' });
    const out = readFileSync(html, 'utf-8');
    assert.match(out, /<meta http-equiv="refresh" content="5">/);
  } finally { rmSync(tmp, { recursive: true }); }
});

test('CLI without --auto-reload: no meta refresh', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'rw-noar-'));
  const items = join(tmp, 'items.json');
  const html = join(tmp, 'b.html');
  try {
    writeFileSync(items, JSON.stringify({
      title: 't', categories: [{ id: 1, label: 'c' }],
      items: [{ id: 'A', cat: 1, title: 't' }]
    }));
    execFileSync('node', [
      join(PKG_ROOT, 'scripts/render.mjs'),
      '--items', items, '--out', html, '--no-snippets'
    ], { stdio: 'ignore' });
    const out = readFileSync(html, 'utf-8');
    assert.equal(/<meta http-equiv="refresh"/.test(out), false);
  } finally { rmSync(tmp, { recursive: true }); }
});

test('CLI --watch with non-full mode: ARG_INVALID', () => {
  try {
    execFileSync('node', [
      join(PKG_ROOT, 'scripts/render.mjs'),
      '--watch', '--mode', 'outcomes-only', '--html', '/dev/null', '--decisions', '/dev/null'
    ], { stdio: 'pipe' });
    assert.fail('should exit non-zero');
  } catch (e) {
    const stderr = (e.stderr || '').toString();
    assert.match(stderr, /ARG_INVALID/);
    assert.match(stderr, /--watch 仅支持 --mode full/);
  }
});

test('CLI --watch: detects file changes and rerenders, SIGINT exits cleanly', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'rw-'));
  const items = join(tmp, 'items.json');
  const html = join(tmp, 'b.html');
  try {
    writeFileSync(items, JSON.stringify({
      title: 'watch-test', categories: [{ id: 1, label: 'c' }],
      items: [{ id: 'A', cat: 1, title: 'first' }]
    }));
    const child = spawn('node', [
      join(PKG_ROOT, 'scripts/render.mjs'),
      '--items', items, '--out', html, '--no-snippets',
      '--watch', '--watch-interval', '1'
    ]);
    let stdout = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    // 等初次 render + watch 启动
    await new Promise((r) => setTimeout(r, 1200));
    // 修改 items.json 触发 rerender
    writeFileSync(items, JSON.stringify({
      title: 'watch-test', categories: [{ id: 1, label: 'c' }],
      items: [{ id: 'A', cat: 1, title: 'CHANGED-IN-WATCH' }]
    }));
    // 等下一轮 poll
    await new Promise((r) => setTimeout(r, 1800));
    child.kill('SIGINT');
    await new Promise((r) => child.on('exit', r));
    assert.match(stdout, /\[watch\] watching/, 'must announce watching');
    assert.match(stdout, /\[watch\] rerendered at/, 'must report rerender after change');
    assert.match(stdout, /\[watch\] stopped/, 'must report stop on SIGINT');
    const finalHtml = readFileSync(html, 'utf-8');
    assert.ok(finalHtml.includes('CHANGED-IN-WATCH'), 'final HTML must reflect change');
  } finally { rmSync(tmp, { recursive: true }); }
});

test('renderBoard auto-loads summaries.json and merges outcomes', () => {
  const root = mkdtempSync(join(tmpdir(), 'rb-disk-'));
  try {
    writeFileSync(join(root, 'decisions.json'), JSON.stringify({
      decisions: { 'R-01': { status: 'accept' } }
    }));
    writeFileSync(join(root, 'summaries.json'), JSON.stringify({
      'R-01': { status: 'blocked', summary: 'rolled back' }
    }));
    const html = renderBoard(structuredClone(EXAMPLE), { snippets: false, boardDir: root });
    const data = extractBoardData(html);
    const r01 = data.items.find((f) => f.id === 'R-01');
    assert.equal(r01.outcome.status, 'blocked');
    assert.equal(r01.outcome.summary, 'rolled back');
    assert.equal(r01.done, undefined, 'no f.done alias');
    // 顶部 实施反馈 h2 已 deprecated; outcome surface 在 item 卡片 outcome-panel
    assert.equal(html.includes('<h2>实施反馈：'), false, 'top-level 实施反馈 h2 deprecated');
  } finally { rmSync(root, { recursive: true }); }
});

test('renderBoard auto-loads diffs/ and attaches diff to outcome', () => {
  const root = mkdtempSync(join(tmpdir(), 'rb-disk-'));
  try {
    writeFileSync(join(root, 'decisions.json'), JSON.stringify({
      decisions: { 'R-01': { status: 'accept' } }
    }));
    writeFileSync(join(root, 'summaries.json'), JSON.stringify({ 'R-01': 'ok' }));
    mkdirSync(join(root, 'diffs'));
    writeFileSync(join(root, 'diffs', 'R-01.diff'), '+ added line');
    const html = renderBoard(structuredClone(EXAMPLE), { snippets: false, boardDir: root });
    const data = extractBoardData(html);
    const r01 = data.items.find((f) => f.id === 'R-01');
    assert.ok(r01.outcome.diff.includes('+ added line'));
  } finally { rmSync(root, { recursive: true }); }
});

test('renderBoard --decisions override beats board-dir lookup', () => {
  const boardDir = mkdtempSync(join(tmpdir(), 'rb-board-'));
  const overrideDir = mkdtempSync(join(tmpdir(), 'rb-override-'));
  try {
    writeFileSync(join(boardDir, 'decisions.json'), JSON.stringify({
      decisions: { 'R-01': { status: 'reject', notes: 'board-dir version' } }
    }));
    writeFileSync(join(overrideDir, 'my-dec.json'), JSON.stringify({
      decisions: { 'R-01': { status: 'accept', notes: 'override version' } }
    }));
    const html = renderBoard(structuredClone(EXAMPLE), {
      snippets: false,
      boardDir,
      decisionsOverride: join(overrideDir, 'my-dec.json')
    });
    const data = extractBoardData(html);
    assert.equal(data.__diskDecisions['R-01'].notes, 'override version');
  } finally {
    rmSync(boardDir, { recursive: true });
    rmSync(overrideDir, { recursive: true });
  }
});

test('renderBoard tolerates missing board-dir artifacts (degrades silently)', () => {
  const root = mkdtempSync(join(tmpdir(), 'rb-empty-'));
  try {
    const html = renderBoard(structuredClone(EXAMPLE), { snippets: false, boardDir: root });
    const data = extractBoardData(html);
    assert.deepEqual(data.__diskDecisions, {});
    assert.equal(html.includes('<h2>实施反馈：'), false);
  } finally { rmSync(root, { recursive: true }); }
});

test('renderBoard tolerates malformed decisions.json (degrades to empty)', () => {
  const root = mkdtempSync(join(tmpdir(), 'rb-bad-'));
  try {
    writeFileSync(join(root, 'decisions.json'), 'not valid json {');
    const html = renderBoard(structuredClone(EXAMPLE), { snippets: false, boardDir: root });
    const data = extractBoardData(html);
    assert.deepEqual(data.__diskDecisions, {});
  } finally { rmSync(root, { recursive: true }); }
});

// agentNotes field preservation

test('renderBoard preserves agentNotes field from decisions.json', () => {
  const root = mkdtempSync(join(tmpdir(), 'rb-an-'));
  try {
    writeFileSync(join(root, 'decisions.json'), JSON.stringify({
      decisions: {
        'R-01': { status: 'accept', notes: 'user note', agentNotes: 'agent补充: plan adjusted' }
      }
    }));
    const html = renderBoard(structuredClone(EXAMPLE), { snippets: false, boardDir: root });
    const data = extractBoardData(html);
    assert.equal(data.__diskDecisions['R-01'].agentNotes, 'agent补充: plan adjusted');
    assert.equal(data.__diskDecisions['R-01'].notes, 'user note', 'user notes must not be overwritten');
  } finally { rmSync(root, { recursive: true }); }
});

test('renderBoard defaults agentNotes to empty string when missing', () => {
  const root = mkdtempSync(join(tmpdir(), 'rb-an2-'));
  try {
    writeFileSync(join(root, 'decisions.json'), JSON.stringify({
      decisions: { 'R-01': { status: 'accept', notes: '' } }
    }));
    const html = renderBoard(structuredClone(EXAMPLE), { snippets: false, boardDir: root });
    const data = extractBoardData(html);
    assert.equal(data.__diskDecisions['R-01'].agentNotes, '', 'missing agentNotes must default to ""');
  } finally { rmSync(root, { recursive: true }); }
});

test('renderBoard sanitizes non-string agentNotes to empty', () => {
  const root = mkdtempSync(join(tmpdir(), 'rb-an3-'));
  try {
    writeFileSync(join(root, 'decisions.json'), JSON.stringify({
      decisions: { 'R-01': { status: 'accept', agentNotes: 42 } }
    }));
    const html = renderBoard(structuredClone(EXAMPLE), { snippets: false, boardDir: root });
    const data = extractBoardData(html);
    assert.equal(data.__diskDecisions['R-01'].agentNotes, '', 'non-string agentNotes must degrade to ""');
  } finally { rmSync(root, { recursive: true }); }
});

// agentNotes 走 sanitizeHtml (strip script/svg/base/canvas, preserve safe HTML)

test('renderBoard sanitizes agentNotes HTML subset', () => {
  const root = mkdtempSync(join(tmpdir(), 'rb-an-san-'));
  try {
    writeFileSync(join(root, 'decisions.json'), JSON.stringify({
      decisions: {
        'R-01': {
          status: 'accept',
          agentNotes: 'safe <strong>bold</strong> <ul><li>x</li></ul><script>alert(1)</script><base href="//evil"><svg><animate values="javascript:x"/></svg><canvas/>'
        }
      }
    }));
    const html = renderBoard(structuredClone(EXAMPLE), { snippets: false, boardDir: root });
    const data = extractBoardData(html);
    const an = data.__diskDecisions['R-01'].agentNotes;
    assert.equal(an.includes('alert(1)'), false, '<script> body stripped');
    assert.equal(an.includes('<script'), false);
    assert.equal(an.includes('<base'), false, '<base> stripped');
    assert.equal(an.includes('<svg'), false, '<svg> stripped');
    assert.equal(an.includes('<canvas'), false, '<canvas> stripped');
    assert.equal(an.includes('javascript:'), false, 'javascript: URL stripped');
    assert.ok(an.includes('<strong>bold</strong>'), 'safe inline HTML preserved');
    assert.ok(an.includes('<ul><li>x</li></ul>'), 'safe list HTML preserved');
  } finally { rmSync(root, { recursive: true }); }
});

test('renderBoard preserves outcomes markers but section is empty', () => {
  // outcomes-section deprecated. marker 保留作 outcomes-only mode patch 点;
  // section 内容永远为空 (CSS :empty 隐藏). outcome 信息从 item.outcome 走到 item 卡片
  // outcome-panel + persist-bar 统计。
  const root = mkdtempSync(join(tmpdir(), 'rb-disk-'));
  try {
    writeFileSync(join(root, 'decisions.json'), JSON.stringify({
      decisions: {
        'R-01': { status: 'accept' },
        'U-01': { status: 'accept' }
      }
    }));
    writeFileSync(join(root, 'summaries.json'), JSON.stringify({
      'R-01': 'done R-01',
      'U-01': { status: 'blocked', summary: 'blocked U-01' }
    }));
    const html = renderBoard(structuredClone(EXAMPLE), { snippets: false, boardDir: root });
    assert.match(html, /<!-- DECISION_BOARD_OUTCOMES_START -->/);
    assert.match(html, /<!-- DECISION_BOARD_OUTCOMES_END -->/);
    assert.equal(html.includes('<h2>实施反馈：'), false, '顶部 实施反馈 h2 已 deprecated');
    assert.equal(html.includes('outcome-row'), false, 'outcome-row 已 deprecated');
    // item.outcome 仍写入 JSON 岛 (item 卡片 outcome-panel 数据源)
    const data = extractBoardData(html);
    const r01 = data.items.find((f) => f.id === 'R-01');
    const u01 = data.items.find((f) => f.id === 'U-01');
    assert.equal(r01.outcome.status, 'done');
    assert.equal(u01.outcome.status, 'blocked');
  } finally { rmSync(root, { recursive: true }); }
});

// ============ item header outcome preview ============

test('renderBoard output contains outcome-preview render template', () => {
  // 模板包含 outcome-preview render JS (确认 template 经 render.mjs 透传无损)
  const html = renderBoard(structuredClone(EXAMPLE), { snippets: false });
  assert.match(html, /class="outcome-preview/,
    'rendered HTML must include outcome-preview render template (for client-side JS)');
  assert.match(html, /formatRelativeTime/,
    'rendered HTML must include formatRelativeTime function for time formatting');
});

test('renderBoard preserves outcome.summary + completedAt in JSON island for preview', () => {
  const root = mkdtempSync(join(tmpdir(), 'rb-prev-'));
  try {
    writeFileSync(join(root, 'decisions.json'), JSON.stringify({
      decisions: { 'R-01': { status: 'accept' } }
    }));
    writeFileSync(join(root, 'summaries.json'), JSON.stringify({
      'R-01': 'preview test summary'
    }));
    const html = renderBoard(structuredClone(EXAMPLE), { snippets: false, boardDir: root });
    const data = extractBoardData(html);
    const r01 = data.items.find((f) => f.id === 'R-01');
    // 关键: header preview 渲染依赖 summary + completedAt 双字段
    assert.equal(r01.outcome.summary, 'preview test summary');
    assert.ok(r01.outcome.completedAt, 'completedAt must be set for relative time calc');
  } finally { rmSync(root, { recursive: true }); }
});
