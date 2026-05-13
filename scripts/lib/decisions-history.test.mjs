/** Tests for lib/decisions-history.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  diffDecisions, readLastSnapshot, writeSnapshot, appendHistoryIfChanged
} from './decisions-history.mjs';

test('diffDecisions: empty vs empty → no changes', () => {
  assert.deepEqual(diffDecisions({}, {}), {});
});

test('diffDecisions: detects new id (from null → status)', () => {
  assert.deepEqual(
    diffDecisions({}, { A: { status: 'accept', notes: '' } }),
    { A: { from: null, to: 'accept', notesChanged: false, agentNotesChanged: false } }
  );
});

test('diffDecisions: detects removed id (status → null)', () => {
  assert.deepEqual(
    diffDecisions({ A: { status: 'accept', notes: '' } }, {}),
    { A: { from: 'accept', to: null, notesChanged: false, agentNotesChanged: false } }
  );
});

test('diffDecisions: detects status change', () => {
  assert.deepEqual(
    diffDecisions(
      { A: { status: 'pending', notes: '' } },
      { A: { status: 'accept',  notes: '' } }
    ),
    { A: { from: 'pending', to: 'accept', notesChanged: false, agentNotesChanged: false } }
  );
});

test('diffDecisions: detects notes change with same status', () => {
  assert.deepEqual(
    diffDecisions(
      { A: { status: 'accept', notes: 'old' } },
      { A: { status: 'accept', notes: 'new' } }
    ),
    { A: { from: 'accept', to: 'accept', notesChanged: true, agentNotesChanged: false } }
  );
});

test('diffDecisions: skips unchanged entries', () => {
  const same = { A: { status: 'accept', notes: 'x' }, B: { status: 'reject', notes: '' } };
  assert.deepEqual(diffDecisions(same, same), {});
});

test('diffDecisions: tolerates null / undefined inputs', () => {
  assert.deepEqual(diffDecisions(null, null), {});
  assert.deepEqual(diffDecisions(undefined, { A: { status: 'accept' } }), { A: { from: null, to: 'accept', notesChanged: false, agentNotesChanged: false } });
});

test('readLastSnapshot: missing → {}', () => {
  const root = mkdtempSync(join(tmpdir(), 'dh-miss-'));
  try { assert.deepEqual(readLastSnapshot(root), {}); }
  finally { rmSync(root, { recursive: true }); }
});

test('readLastSnapshot: corrupt JSON → {}', () => {
  const root = mkdtempSync(join(tmpdir(), 'dh-corrupt-'));
  try {
    writeFileSync(join(root, '.last-decisions.json'), 'not json');
    assert.deepEqual(readLastSnapshot(root), {});
  } finally { rmSync(root, { recursive: true }); }
});

test('readLastSnapshot: returns parsed JSON object', () => {
  const root = mkdtempSync(join(tmpdir(), 'dh-ok-'));
  try {
    writeFileSync(join(root, '.last-decisions.json'),
      JSON.stringify({ A: { status: 'accept', notes: '' } }));
    assert.deepEqual(readLastSnapshot(root),
      { A: { status: 'accept', notes: '' } });
  } finally { rmSync(root, { recursive: true }); }
});

test('writeSnapshot + readLastSnapshot roundtrip', () => {
  const root = mkdtempSync(join(tmpdir(), 'dh-rt-'));
  try {
    const dec = { A: { status: 'reject', notes: 'why' } };
    writeSnapshot(root, dec);
    assert.deepEqual(readLastSnapshot(root), dec);
  } finally { rmSync(root, { recursive: true }); }
});

test('appendHistoryIfChanged: no change → null, no file', () => {
  const root = mkdtempSync(join(tmpdir(), 'dh-nochange-'));
  try {
    const result = appendHistoryIfChanged(
      root,
      { A: { status: 'accept', notes: '' } },
      { A: { status: 'accept', notes: '' } },
      'full'
    );
    assert.equal(result, null);
    assert.equal(existsSync(join(root, 'decisions.history.jsonl')), false);
  } finally { rmSync(root, { recursive: true }); }
});

test('appendHistoryIfChanged: with changes appends single JSONL line', () => {
  const root = mkdtempSync(join(tmpdir(), 'dh-append-'));
  try {
    const entry = appendHistoryIfChanged(
      root,
      {},
      { A: { status: 'accept', notes: '' } },
      'full',
      () => '2026-05-12T10:00:00Z'
    );
    assert.ok(entry);
    assert.equal(entry.op, 'full');
    assert.equal(entry.ts, '2026-05-12T10:00:00Z');
    assert.deepEqual(entry.changes, { A: { from: null, to: 'accept', notesChanged: false, agentNotesChanged: false } });
    const log = readFileSync(join(root, 'decisions.history.jsonl'), 'utf-8');
    assert.match(log, /^{.*}\n$/, 'must be a single JSONL line ending in \\n');
    const parsed = JSON.parse(log.trim());
    assert.deepEqual(parsed.changes, { A: { from: null, to: 'accept', notesChanged: false, agentNotesChanged: false } });
  } finally { rmSync(root, { recursive: true }); }
});

test('appendHistoryIfChanged: multiple ops append separate lines', () => {
  const root = mkdtempSync(join(tmpdir(), 'dh-multi-'));
  try {
    appendHistoryIfChanged(root, {}, { A: { status: 'accept', notes: '' } }, 'full', () => 'T1');
    appendHistoryIfChanged(root,
      { A: { status: 'accept', notes: '' } },
      { A: { status: 'reject', notes: '' } },
      'outcomes-only',
      () => 'T2'
    );
    const lines = readFileSync(join(root, 'decisions.history.jsonl'), 'utf-8').trim().split('\n');
    assert.equal(lines.length, 2);
    const e1 = JSON.parse(lines[0]);
    const e2 = JSON.parse(lines[1]);
    assert.equal(e1.op, 'full');
    assert.equal(e2.op, 'outcomes-only');
    assert.equal(e1.ts, 'T1');
    assert.equal(e2.ts, 'T2');
  } finally { rmSync(root, { recursive: true }); }
});

test('appendHistoryIfChanged: never logs notes text (only notesChanged flag)', () => {
  const root = mkdtempSync(join(tmpdir(), 'dh-priv-'));
  try {
    appendHistoryIfChanged(root,
      { A: { status: 'accept', notes: 'sensitive secret' } },
      { A: { status: 'accept', notes: 'another secret' } },
      'full',
      () => 'T'
    );
    const log = readFileSync(join(root, 'decisions.history.jsonl'), 'utf-8');
    assert.equal(log.includes('sensitive secret'), false, 'notes text must not leak into log');
    assert.equal(log.includes('another secret'), false);
    assert.ok(log.includes('"notesChanged":true'));
  } finally { rmSync(root, { recursive: true }); }
});

// agentNotes 变化 tracking (boolean only, no content leak)

test('diffDecisions: detects agentNotes change', () => {
  assert.deepEqual(
    diffDecisions(
      { A: { status: 'accept', notes: '', agentNotes: 'old reply' } },
      { A: { status: 'accept', notes: '', agentNotes: 'new reply' } }
    ),
    { A: { from: 'accept', to: 'accept', notesChanged: false, agentNotesChanged: true } }
  );
});

test('diffDecisions: agentNotes unchanged → agentNotesChanged false', () => {
  assert.deepEqual(
    diffDecisions(
      { A: { status: 'accept', notes: 'u', agentNotes: 'same' } },
      { A: { status: 'reject', notes: 'u', agentNotes: 'same' } }
    ),
    { A: { from: 'accept', to: 'reject', notesChanged: false, agentNotesChanged: false } }
  );
});

test('diffDecisions: detects both notes and agentNotes changes', () => {
  assert.deepEqual(
    diffDecisions(
      { A: { status: 'accept', notes: 'a', agentNotes: 'x' } },
      { A: { status: 'accept', notes: 'b', agentNotes: 'y' } }
    ),
    { A: { from: 'accept', to: 'accept', notesChanged: true, agentNotesChanged: true } }
  );
});

test('appendHistoryIfChanged: never logs agentNotes text', () => {
  const root = mkdtempSync(join(tmpdir(), 'dh-an-priv-'));
  try {
    appendHistoryIfChanged(root,
      { A: { status: 'accept', notes: '', agentNotes: 'secret agent reply v1' } },
      { A: { status: 'accept', notes: '', agentNotes: 'secret agent reply v2' } },
      'full',
      () => 'T'
    );
    const log = readFileSync(join(root, 'decisions.history.jsonl'), 'utf-8');
    assert.equal(log.includes('secret agent reply'), false, 'agentNotes text must not leak');
    assert.ok(log.includes('"agentNotesChanged":true'));
  } finally { rmSync(root, { recursive: true }); }
});
