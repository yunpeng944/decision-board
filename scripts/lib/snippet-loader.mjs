/** Read source-code lines for findings whose `loc` resolves to file refs. */
import { readFileSync, existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { parseLoc } from './parse-loc.mjs';

export function loadSnippets(findings, projectRoot = process.cwd()) {
  const cache = new Map();
  function readLines(rel) {
    if (cache.has(rel)) return cache.get(rel);
    const abs = isAbsolute(rel) ? rel : join(projectRoot, rel);
    if (!existsSync(abs)) {
      cache.set(rel, null);
      return null;
    }
    const text = readFileSync(abs, 'utf-8');
    const parts = text.split('\n');
    // Trailing newline produces a phantom empty entry — drop it
    if (parts.length > 0 && parts[parts.length - 1] === '' && text.endsWith('\n')) {
      parts.pop();
    }
    // 1-indexed access with leading sentinel
    const lines = ['', ...parts];
    cache.set(rel, lines);
    return lines;
  }
  return findings.map((f) => {
    if (!f.loc) return f;
    const refs = parseLoc(f.loc);
    if (refs.length === 0) return f;
    const snippets = [];
    for (const ref of refs) {
      const lines = readLines(ref.file);
      if (!lines) continue;
      const start = Math.max(1, ref.start);
      const end = Math.min(lines.length - 1, ref.end);
      if (start > end) continue;
      const items = [];
      for (let i = start; i <= end; i++) {
        items.push({ n: i, text: lines[i] == null ? '' : lines[i] });
      }
      snippets.push({ file: ref.file, start, end, lines: items });
    }
    return snippets.length > 0 ? { ...f, snippets } : f;
  });
}
