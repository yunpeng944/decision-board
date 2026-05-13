/** Tests for validator.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate } from './validator.mjs';

test('type check basics', () => {
  assert.equal(validate('hi', { type: 'string' }).length, 0);
  assert.equal(validate(42, { type: 'string' }).length, 1);
  assert.equal(validate([1, 2], { type: 'array' }).length, 0);
  assert.equal(validate({ a: 1 }, { type: 'object' }).length, 0);
  assert.equal(validate(null, { type: 'null' }).length, 0);
});

test('integer vs number', () => {
  assert.equal(validate(1.5, { type: 'integer' }).length, 1);
  assert.equal(validate(1, { type: 'integer' }).length, 0);
  assert.equal(validate(1.5, { type: 'number' }).length, 0);
});

test('required fields surface with path', () => {
  const schema = { type: 'object', required: ['id', 'cat'] };
  const errors = validate({ id: 'x' }, schema);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].path, 'cat');
  assert.equal(errors[0].error, 'required');
});

test('nested required path', () => {
  const schema = {
    type: 'object',
    required: ['findings'],
    properties: {
      findings: {
        type: 'array',
        items: { type: 'object', required: ['id', 'title'] },
      },
    },
  };
  const errors = validate({ findings: [{ id: 'x' }] }, schema);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].path, 'findings/0/title');
});

test('enum check', () => {
  const schema = { enum: ['high', 'med', 'low'] };
  assert.equal(validate('high', schema).length, 0);
  assert.equal(validate('critical', schema).length, 1);
});

test('pattern check', () => {
  const schema = { type: 'string', pattern: '^[A-Z]-\\d+$' };
  assert.equal(validate('R-01', schema).length, 0);
  assert.equal(validate('r-01', schema).length, 1);
});

test('minimum / maximum', () => {
  assert.equal(validate(5, { minimum: 1, maximum: 10 }).length, 0);
  assert.equal(validate(0, { minimum: 1 }).length, 1);
  assert.equal(validate(11, { maximum: 10 }).length, 1);
});

test('minLength', () => {
  assert.equal(validate('hi', { minLength: 3 }).length, 1);
  assert.equal(validate('hello', { minLength: 3 }).length, 0);
});

test('finding schema realistic example', () => {
  const findingSchema = {
    type: 'object',
    required: ['id', 'cat', 'title'],
    properties: {
      id: { type: 'string', minLength: 1 },
      cat: { type: 'integer', minimum: 1 },
      sev: { enum: ['high', 'med', 'low'] },
      title: { type: 'string' },
    },
  };
  assert.equal(validate({ id: 'R-01', cat: 1, sev: 'high', title: 't' }, findingSchema).length, 0);
  const bad = validate({ id: '', cat: 0, sev: 'wat', title: 't' }, findingSchema);
  assert.equal(bad.length, 3);
});

test('array of objects with nested errors', () => {
  const schema = {
    type: 'array',
    items: { type: 'object', required: ['id'] },
  };
  const errors = validate([{ id: 'a' }, { id: 'b' }, {}], schema);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].path, '2/id');
});

test('multiple type union', () => {
  const schema = { type: ['string', 'null'] };
  assert.equal(validate(null, schema).length, 0);
  assert.equal(validate('x', schema).length, 0);
  assert.equal(validate(42, schema).length, 1);
});

test('additionalProperties false rejects unknown keys', () => {
  const schema = {
    type: 'object',
    properties: { id: { type: 'string' }, title: { type: 'string' } },
    additionalProperties: false,
  };
  assert.equal(validate({ id: 'x', title: 'y' }, schema).length, 0);
  const errors = validate({ id: 'x', title: 'y', tags: ['a'] }, schema);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].path, 'tags');
  assert.equal(errors[0].error, 'additional property not allowed');
});

test('additionalProperties false bubbles up reserved-name conflicts', () => {
  const itemSchema = {
    type: 'array',
    items: {
      type: 'object',
      properties: { id: { type: 'string' }, why: { type: 'string' } },
      additionalProperties: false,
    },
  };
  const errors = validate(
    [{ id: 'T-01', why: 'x' }, { id: 'T-02', agentNotes: '<p>bad</p>' }],
    itemSchema
  );
  assert.equal(errors.length, 1);
  assert.equal(errors[0].path, '1/agentNotes');
});
