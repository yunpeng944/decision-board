/** Regression test: CLI guard must work through symlinks. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, symlinkSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { isInvokedAsCli } from './render.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const RENDER = join(__dirname, 'render.mjs');

test('isInvokedAsCli is true when argv1 matches metaUrl exactly', () => {
  assert.equal(isInvokedAsCli(import.meta.url, __filenameOf(import.meta.url)), true);
});

test('isInvokedAsCli is false when argv1 missing', () => {
  assert.equal(isInvokedAsCli(import.meta.url, undefined), false);
  assert.equal(isInvokedAsCli(import.meta.url, ''), false);
});

test('isInvokedAsCli follows symlinks (regression: render via symlink path)', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'rb-symlink-'));
  const link = join(tmp, 'render-link.mjs');
  try {
    symlinkSync(RENDER, link);
    // metaUrl is real path; argv1 is symlink path — they should match via realpath
    const metaUrl = 'file://' + RENDER;
    assert.equal(isInvokedAsCli(metaUrl, link), true);
  } finally {
    rmSync(tmp, { recursive: true });
  }
});

test('end-to-end: invoking render.mjs through a symlink actually renders', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'rb-symlink-e2e-'));
  const link = join(tmp, 'render-link.mjs');
  const out = join(tmp, 'out.html');
  const itemsPath = join(tmp, 'items.json');
  const itemsJson = JSON.stringify({
    title: 't',
    categories: [{ id: 1, label: 'c' }],
    items: [{ id: 'A', cat: 1, title: 'x' }],
  });
  try {
    symlinkSync(RENDER, link);
    writeFileSync(itemsPath, itemsJson);
    execFileSync('node', [link, '--items', itemsPath, '--out', out, '--no-snippets'], { stdio: 'ignore' });
    assert.equal(existsSync(out), true, 'symlinked invocation must produce output');
  } finally {
    rmSync(tmp, { recursive: true });
  }
});

function __filenameOf(url) { return fileURLToPath(url); }
