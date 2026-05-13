/** Structured error codes + formatter for stderr output. */

export const CODES = Object.freeze({
  INVALID_ITEMS_FORMAT: 'INVALID_ITEMS_FORMAT',
  INVALID_DECISIONS_FORMAT: 'INVALID_DECISIONS_FORMAT',
  FILE_NOT_FOUND: 'FILE_NOT_FOUND',
  FILE_READ_FAILED: 'FILE_READ_FAILED',
  FILE_WRITE_FAILED: 'FILE_WRITE_FAILED',
  TEMPLATE_PLACEHOLDER_MISSING: 'TEMPLATE_PLACEHOLDER_MISSING',
  RECONCILE_MARKER_NOT_FOUND: 'RECONCILE_MARKER_NOT_FOUND',
  RECONCILE_MARKER_DUPLICATED: 'RECONCILE_MARKER_DUPLICATED',
  JSON_ISLAND_NOT_FOUND: 'JSON_ISLAND_NOT_FOUND',
  ARG_MISSING: 'ARG_MISSING',
  ARG_INVALID: 'ARG_INVALID',
});

export function formatError(code, message, action) {
  if (!CODES[code]) throw new Error(`unknown error code: ${code}`);
  return JSON.stringify({ code, message: String(message), action: action ? String(action) : null });
}

export function die(code, message, action) {
  process.stderr.write(formatError(code, message, action) + '\n');
  process.exit(1);
}
