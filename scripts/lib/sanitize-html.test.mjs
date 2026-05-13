/** Tests for sanitize-html.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeHtml } from './sanitize-html.mjs';

test('strips script tags', () => {
  assert.equal(sanitizeHtml('hello<script>alert(1)</script>world'), 'helloworld');
});

test('strips style tags', () => {
  assert.equal(sanitizeHtml('a<style>body{}</style>b'), 'ab');
});

test('strips on*= attributes (double quotes)', () => {
  assert.equal(sanitizeHtml('<img src="x" onerror="alert(1)">'), '<img src="x">');
});

test('strips on*= attributes (single quotes)', () => {
  assert.equal(sanitizeHtml("<img src='x' onclick='alert(1)'>"), "<img src='x'>");
});

test('strips on*= attributes (unquoted)', () => {
  assert.equal(sanitizeHtml('<img onerror=alert(1) src=x>'), '<img src=x>');
});

test('strips javascript: hrefs', () => {
  assert.equal(sanitizeHtml('<a href="javascript:alert(1)">x</a>'), '<a>x</a>');
});

test('strips data:text/html hrefs', () => {
  assert.equal(sanitizeHtml('<a href="data:text/html,<script>x</script>">y</a>'), '<a>y</a>');
});

test('strips iframe / object / embed', () => {
  assert.equal(sanitizeHtml('a<iframe src=evil>x</iframe>b'), 'axb');
  assert.equal(sanitizeHtml('<object data=x></object>z'), 'z');
  assert.equal(sanitizeHtml('<embed src=x>z'), 'z');
});

test('strips meta refresh', () => {
  assert.equal(sanitizeHtml('<meta http-equiv="refresh" content="0;url=evil">ok'), 'ok');
});

test('preserves safe content', () => {
  const safe = '<p>Hello <strong>world</strong> <a href="https://example.com">link</a></p>';
  assert.equal(sanitizeHtml(safe), safe);
});

test('preserves UL/LI/CODE structures used in proposals', () => {
  const html = '<ul><li>第一条</li><li><code>pnpm validate</code></li></ul>';
  assert.equal(sanitizeHtml(html), html);
});

test('handles null/undefined/non-string', () => {
  assert.equal(sanitizeHtml(null), '');
  assert.equal(sanitizeHtml(undefined), '');
  assert.equal(sanitizeHtml(42), '42');
});

test('case-insensitive script matching', () => {
  assert.equal(sanitizeHtml('a<SCRIPT>x</SCRIPT>b'), 'ab');
  assert.equal(sanitizeHtml('a<ScRiPt>x</sCrIpT>b'), 'ab');
});

test('strips JavaScript URL in mixed case', () => {
  assert.equal(sanitizeHtml('<a href="JAVASCRIPT:x">y</a>'), '<a>y</a>');
});

// agentNotes 升级触发的额外安全 strip

test('strips <base> tags', () => {
  assert.equal(sanitizeHtml('a<base href="//evil">b'), 'ab');
  assert.equal(sanitizeHtml('<base target="_blank">'), '');
  assert.equal(sanitizeHtml('<BASE HREF="//evil/">'), '');
});

test('strips <svg> blocks including inner attribute-based XSS', () => {
  assert.equal(sanitizeHtml('a<svg width="10"><circle r="5"/></svg>b'), 'ab');
  // SVG 内 attribute-based XSS（animate values=javascript:...）必须被整体删除
  assert.equal(sanitizeHtml('<svg xmlns="http://www.w3.org/2000/svg"><animate values="javascript:alert(1)"/></svg>'), '');
  assert.equal(sanitizeHtml('<SVG onload="x"><g/></SVG>'), '');
});

test('strips <canvas> tags', () => {
  assert.equal(sanitizeHtml('a<canvas id="c" width="10"></canvas>b'), 'ab');
  assert.equal(sanitizeHtml('<canvas>fallback text</canvas>'), '');
});

// strip inline style= attribute to kill IE-era CSS injection vectors

test('strips inline style= attribute (double quotes)', () => {
  assert.equal(sanitizeHtml('<p style="color:red">x</p>'), '<p>x</p>');
});

test('strips inline style= attribute (single quotes)', () => {
  assert.equal(sanitizeHtml("<p style='color:red'>x</p>"), '<p>x</p>');
});

test('strips inline style= attribute (unquoted)', () => {
  assert.equal(sanitizeHtml('<p style=color:red>x</p>'), '<p>x</p>');
});

test('strips style="expression(...)" IE injection vector', () => {
  assert.equal(sanitizeHtml('<div style="width:expression(alert(1))">x</div>'), '<div>x</div>');
});

test('strips style="background:url(javascript:...)" vector', () => {
  assert.equal(
    sanitizeHtml('<div style="background:url(javascript:alert(1))">x</div>'),
    '<div>x</div>'
  );
});

test('strips style="behavior:url(...)" IE HTC vector', () => {
  assert.equal(
    sanitizeHtml('<div style="behavior:url(xss.htc)">x</div>'),
    '<div>x</div>'
  );
});

test('strips style= regardless of attribute order', () => {
  assert.equal(
    sanitizeHtml('<a href="ok" style="x" target="_blank">y</a>'),
    '<a href="ok" target="_blank">y</a>'
  );
});
