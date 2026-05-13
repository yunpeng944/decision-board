/** Append-only audit log of decisions changes per board.
 *  - Records status transitions + notesChanged flag (text not logged, for privacy).
 *  - Writes JSONL to <board_dir>/decisions.history.jsonl.
 *  - Maintains <board_dir>/.last-decisions.json snapshot for next-run diffing. */
import { readFileSync, writeFileSync, existsSync, appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SNAPSHOT_FILE = '.last-decisions.json';
const LOG_FILE = 'decisions.history.jsonl';

export function diffDecisions(before, after) {
  const changes = {};
  const b = before || {};
  const a = after || {};
  const allIds = new Set([...Object.keys(b), ...Object.keys(a)]);
  for (const id of allIds) {
    const bv = b[id];
    const av = a[id];
    const bStatus = bv && typeof bv === 'object' ? (bv.status || null) : null;
    const aStatus = av && typeof av === 'object' ? (av.status || null) : null;
    const bNotes = (bv && typeof bv === 'object' && typeof bv.notes === 'string') ? bv.notes : '';
    const aNotes = (av && typeof av === 'object' && typeof av.notes === 'string') ? av.notes : '';
    const bAgent = (bv && typeof bv === 'object' && typeof bv.agentNotes === 'string') ? bv.agentNotes : '';
    const aAgent = (av && typeof av === 'object' && typeof av.agentNotes === 'string') ? av.agentNotes : '';
    if (bStatus !== aStatus || bNotes !== aNotes || bAgent !== aAgent) {
      changes[id] = {
        from: bStatus,
        to: aStatus,
        notesChanged: bNotes !== aNotes,
        agentNotesChanged: bAgent !== aAgent
      };
    }
  }
  return changes;
}

export function readLastSnapshot(boardDir) {
  if (!boardDir) return {};
  const fp = join(boardDir, SNAPSHOT_FILE);
  if (!existsSync(fp)) return {};
  try {
    const raw = JSON.parse(readFileSync(fp, 'utf-8'));
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
    return {};
  } catch { return {}; }
}

export function writeSnapshot(boardDir, decisions) {
  if (!boardDir) return;
  mkdirSync(boardDir, { recursive: true });
  writeFileSync(join(boardDir, SNAPSHOT_FILE), JSON.stringify(decisions || {}, null, 2));
}

export function appendHistoryIfChanged(boardDir, before, after, op, now = () => new Date().toISOString()) {
  const changes = diffDecisions(before, after);
  if (Object.keys(changes).length === 0) return null;
  const entry = { ts: now(), op, changes };
  if (boardDir) {
    mkdirSync(boardDir, { recursive: true });
    appendFileSync(join(boardDir, LOG_FILE), JSON.stringify(entry) + '\n');
  }
  return entry;
}
