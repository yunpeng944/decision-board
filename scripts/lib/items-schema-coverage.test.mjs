/** Coverage: every reference example must validate against the canonical items schema. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from './validator.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = join(__dirname, '..', '..');
const SCHEMA = JSON.parse(readFileSync(join(PKG_ROOT, 'references/items.schema.json'), 'utf-8'));
const EXAMPLES_DIR = join(PKG_ROOT, 'references/examples');

const examples = readdirSync(EXAMPLES_DIR)
  .filter((f) => f.endsWith('.items.json'))
  .map((f) => ({ name: f, path: join(EXAMPLES_DIR, f) }));

test('at least 3 examples covering review / TODO / RFC-style scenarios', () => {
  assert.ok(examples.length >= 3, `expected ≥3 examples, found ${examples.length}: ${examples.map((e) => e.name).join(', ')}`);
});

for (const ex of examples) {
  test(`example ${ex.name} validates against items.schema.json`, () => {
    const data = JSON.parse(readFileSync(ex.path, 'utf-8'));
    const errors = validate(data, SCHEMA);
    assert.equal(errors.length, 0,
      `${ex.name} schema errors:\n` + errors.map((e) => `  [${e.path}] ${e.error}`).join('\n'));
  });
}
