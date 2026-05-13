/** XSS sanitizer for HTML fragments embedded in findings (why/proposal/etc). */

const SCRIPT_TAG = /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi;
const STYLE_TAG = /<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi;
const EVENT_ATTR = /\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
const JS_URL_PREFIX = '(?:javascript:|vbscript:|data:text\\/html[,;])';
const JS_URL_ATTR = new RegExp(
  '\\s+(href|src|action|formaction|xlink:href)\\s*=\\s*(?:' +
    '"\\s*' + JS_URL_PREFIX + '[^"]*"' +
    '|\'\\s*' + JS_URL_PREFIX + '[^\']*\'' +
    '|\\s*' + JS_URL_PREFIX + '[^\\s>]+' +
  ')',
  'gi',
);
const META_REFRESH = /<meta\b[^>]*http-equiv\s*=\s*["']?refresh[^>]*>/gi;
// inline style= can carry IE-era CSS expressions, url(javascript:...) and behavior: URLs.
// why / proposal / agentNotes rarely need inline style; strip the entire attribute.
const STYLE_ATTR = /\s+style\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
const IFRAME_TAG = /<\/?iframe\b[^>]*>/gi;
const OBJECT_TAG = /<\/?(?:object|embed|applet)\b[^>]*>/gi;
// <base href> can rebase all relative URLs in the page (real XSS vector).
const BASE_TAG = /<base\b[^>]*\/?>/gi;
// <svg> 整块删除 — attribute-based XSS (animate values=javascript:..., foreignObject) 攻击面大；
// 用户场景已确认不走 SVG 流程图路径，零合法用例损失。
const SVG_TAG = /<svg\b[^<]*(?:(?!<\/svg>)<[^<]*)*<\/svg>/gi;
// 顺手清未闭合 / 自闭合的 svg 起始标签
const SVG_OPEN_TAG = /<\/?svg\b[^>]*>/gi;
// <canvas> 类似 SVG，整块删除。
const CANVAS_TAG = /<canvas\b[^<]*(?:(?!<\/canvas>)<[^<]*)*<\/canvas>/gi;
const CANVAS_OPEN_TAG = /<\/?canvas\b[^>]*>/gi;

export function sanitizeHtml(input) {
  if (input == null) return '';
  let s = String(input);
  s = s.replace(SCRIPT_TAG, '');
  s = s.replace(STYLE_TAG, '');
  s = s.replace(META_REFRESH, '');
  s = s.replace(IFRAME_TAG, '');
  s = s.replace(OBJECT_TAG, '');
  s = s.replace(BASE_TAG, '');
  s = s.replace(SVG_TAG, '');
  s = s.replace(SVG_OPEN_TAG, '');
  s = s.replace(CANVAS_TAG, '');
  s = s.replace(CANVAS_OPEN_TAG, '');
  s = s.replace(EVENT_ATTR, '');
  s = s.replace(JS_URL_ATTR, '');
  s = s.replace(STYLE_ATTR, '');
  return s;
}
