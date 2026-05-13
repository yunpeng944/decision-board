/** Tests for errors.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CODES, formatError } from './errors.mjs';

test('CODES is frozen and contains expected keys', () => {
  assert.equal(Object.isFrozen(CODES), true);
  for (const k of ['INVALID_ITEMS_FORMAT', 'RECONCILE_MARKER_NOT_FOUND']) {
    assert.equal(typeof CODES[k], 'string');
    assert.equal(CODES[k], k);
  }
});

test('formatError emits valid JSON with three fields', () => {
  const out = formatError('INVALID_ITEMS_FORMAT', 'missing cat', 'add cat field');
  const parsed = JSON.parse(out);
  assert.deepEqual(parsed, {
    code: 'INVALID_ITEMS_FORMAT',
    message: 'missing cat',
    action: 'add cat field',
  });
});

test('formatError nulls action when omitted', () => {
  const parsed = JSON.parse(formatError('FILE_NOT_FOUND', '/tmp/x'));
  assert.equal(parsed.action, null);
});

test('formatError throws on unknown code', () => {
  assert.throws(() => formatError('NOT_A_REAL_CODE', 'x'), /unknown error code/);
});

test('formatError coerces non-string messages', () => {
  const parsed = JSON.parse(formatError('ARG_INVALID', 42, 123));
  assert.equal(parsed.message, '42');
  assert.equal(parsed.action, '123');
});
