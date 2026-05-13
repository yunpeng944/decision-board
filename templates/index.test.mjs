/** Structure tests for templates/index.html */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const TEMPLATE = readFileSync(join(__dirname, 'index.html'), 'utf-8');

test('index template has GENERATOR_VERSION + INDEX_DATA placeholders', () => {
  assert.match(TEMPLATE, /\{\{GENERATOR_VERSION\}\}/);
  assert.match(TEMPLATE, /\{\{INDEX_DATA\}\}/);
});

test('index template has single JSON island', () => {
  const matches = TEMPLATE.match(/<script type="application\/json" id="index-data">/g);
  assert.equal(matches.length, 1);
});

test('index template defines escapeHtml + reads data.boards', () => {
  assert.ok(TEMPLATE.includes('function escapeHtml'));
  assert.ok(TEMPLATE.includes('data.boards'));
});

test('index template no inline event handlers (CSP-friendly)', () => {
  const beforeScripts = TEMPLATE.split('<script')[0];
  assert.equal(/\son\w+\s*=/.test(beforeScripts), false);
});

test('index template zero npm deps (no ES module imports in inline script)', () => {
  const inlineScript = TEMPLATE.split('<script>')[1] || '';
  assert.equal(/^\s*import\s/m.test(inlineScript), false);
});

test('index template renders empty-state hint', () => {
  // No board case must show a friendly message pointing to render.mjs
  assert.ok(TEMPLATE.includes('没有 board'), 'empty state must mention 没有 board');
  assert.ok(TEMPLATE.includes('render.mjs'), 'empty state should point to render.mjs');
});
