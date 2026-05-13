/** Tests that package.json / SKILL.md / runtime GENERATOR_VERSION stay in sync. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PKG_ROOT, GENERATOR_VERSION } from '../render.mjs';

const PKG = JSON.parse(readFileSync(join(PKG_ROOT, 'package.json'), 'utf-8'));
const SKILL_MD = readFileSync(join(PKG_ROOT, 'SKILL.md'), 'utf-8');

test('GENERATOR_VERSION reads from package.json (single source of truth)', () => {
  assert.equal(GENERATOR_VERSION, PKG.version,
    'render.mjs GENERATOR_VERSION must equal package.json version');
});

test('SKILL.md frontmatter version matches package.json version', () => {
  // Pluck `version:` line from YAML frontmatter without a yaml parser (zero-dep).
  // Frontmatter is delimited by leading `---` lines.
  const fmMatch = SKILL_MD.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  assert.ok(fmMatch, 'SKILL.md must have YAML frontmatter');
  const versionLine = fmMatch[1].match(/^version:\s*(.+)$/m);
  assert.ok(versionLine, 'SKILL.md frontmatter must declare version');
  assert.equal(versionLine[1].trim(), PKG.version,
    `SKILL.md version (${versionLine[1].trim()}) drifted from package.json (${PKG.version}). ` +
    `Run \`npm version <bump>\` and update SKILL.md frontmatter in lockstep.`);
});
