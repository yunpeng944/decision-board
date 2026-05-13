/** Parse a "loc" field into a list of { file, start, end } refs. */

// Generic file path: one or more path-safe chars ending with `.ext`
const FILE_REF = /([A-Za-z0-9_.\/\-]+\.[a-zA-Z][a-zA-Z0-9]{0,9})[:：](\d+)(?:[-–~](\d+))?/g;
// Bare line range without file (e.g., "表格 31-37 行"); only applied with a file context
const BARE_RANGE = /(?:^|[^\d\w.])(\d+)[-–~](\d+)(?:\s*行)?/g;

export function parseLoc(loc) {
  const refs = [];
  if (loc == null) return refs;
  const text = String(loc);
  const seen = new Set();

  // First pass: file:NN(-MM) explicit refs
  let m;
  FILE_REF.lastIndex = 0;
  let lastFile = null;
  while ((m = FILE_REF.exec(text)) !== null) {
    const file = m[1];
    const start = parseInt(m[2], 10);
    const end = m[3] != null ? parseInt(m[3], 10) : start;
    const key = `${file}:${start}-${end}`;
    if (!seen.has(key)) {
      seen.add(key);
      refs.push({ file, start, end });
    }
    lastFile = file;
  }

  // Second pass: bare NN-NN ranges, attach to lastFile if present
  if (lastFile) {
    // Scan tokens AFTER the last FILE_REF match to avoid double-counting
    // the numeric parts of file refs we already captured.
    let scanFrom = 0;
    FILE_REF.lastIndex = 0;
    while ((m = FILE_REF.exec(text)) !== null) {
      scanFrom = m.index + m[0].length;
    }
    const tail = text.slice(scanFrom);
    BARE_RANGE.lastIndex = 0;
    while ((m = BARE_RANGE.exec(tail)) !== null) {
      const start = parseInt(m[1], 10);
      const end = parseInt(m[2], 10);
      if (start < 1 || end < start) continue;
      const key = `${lastFile}:${start}-${end}`;
      if (!seen.has(key)) {
        seen.add(key);
        refs.push({ file: lastFile, start, end });
      }
    }
  }

  return refs;
}
