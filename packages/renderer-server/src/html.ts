// ============================================================================
//  @fuaran-ui/renderer-server/html — a tiny string-HTML builder + escaping floor.
//
//  The server renderer emits HTML *strings* — no DOM, no React, no template
//  engine. This module is the single seam where a string becomes HTML, so the
//  escaping floor lives here (mirroring the React-escaping floor the client
//  renderer leans on; see fuaran-dotnet/SANITIZATION.md "React's escaping floor"). It
//  is the TypeScript analogue of the Python host's `html.py`.
//
//  Attribute *values* are escaped here; attribute *keys* the caller passes are
//  renderer-controlled (the class vocabulary, data-* markers, ARIA keys) — the
//  untrusted seams (ExtraAttributes, URLs) are filtered upstream by the
//  @fuaran-ui/renderer/sanitize functions before they reach this module, and
//  re-checked at untrusted emission seams by `isSafeAttributeName`.
// ============================================================================

/** An attribute pair. `true` → bare attribute (`disabled`); `false`/`undefined` → omitted. */
export type Attr = readonly [name: string, value: string | number | boolean | undefined];

/** Escape a string for HTML *text* content (the `prop.text` floor) in one slice pass. */
export const escapeText = (value: string): string => {
  let out = '';
  let last = 0;
  const len = value.length;
  for (let i = 0; i < len; i++) {
    const code = value.charCodeAt(i);
    let esc: string;
    if (code === 38) esc = '&amp;';
    else if (code === 60) esc = '&lt;';
    else if (code === 62) esc = '&gt;';
    else continue;
    if (last < i) out += value.slice(last, i);
    out += esc;
    last = i + 1;
  }
  if (last === 0) return value;
  if (last < len) out += value.slice(last);
  return out;
};

/** Single-pass 5-character HTML/XML escaper parameterised on the single-quote entity. */
const escapeFive = (value: string, aposEntity: string): string => {
  let out = '';
  let last = 0;
  const len = value.length;
  for (let i = 0; i < len; i++) {
    const code = value.charCodeAt(i);
    let esc: string;
    if (code === 38) esc = '&amp;';
    else if (code === 60) esc = '&lt;';
    else if (code === 62) esc = '&gt;';
    else if (code === 34) esc = '&quot;';
    else if (code === 39) esc = aposEntity;
    else continue;
    if (last < i) out += value.slice(last, i);
    out += esc;
    last = i + 1;
  }
  if (last === 0) return value;
  if (last < len) out += value.slice(last);
  return out;
};

/** Escape a string for an HTML double-quoted *attribute* value (`'` -> `&#x27;`). */
export const escapeAttr = (value: string): string => escapeFive(value, '&#x27;');

/**
 * Escape bound-grid text content in one pass, including quotes (`'` -> `&apos;`),
 * matching the reference server renderer's `Markup.escape` byte-for-byte.
 */
export const escapeGridText = (value: string): string => escapeFive(value, '&apos;');

/**
 * Positive character allowlist for an attribute NAME: ASCII letters, digits, `-`.
 */
export const isSafeAttributeName = (name: string): boolean => {
  const len = name.length;
  if (len === 0) return false;
  for (let i = 0; i < len; i++) {
    const c = name.charCodeAt(i);
    const ok =
      (c >= 97 && c <= 122) || // a-z
      (c >= 65 && c <= 90) || // A-Z
      (c >= 48 && c <= 57) || // 0-9
      c === 45; // -
    if (!ok) return false;
  }
  return true;
};

/**
 * Append an attribute list (validating every attribute name via
 * `isSafeAttributeName` and escaping every value via `escapeAttr`) into `out`.
 */
export const pushAttrs = (out: string[], attrs: readonly Attr[]): void => {
  for (let i = 0; i < attrs.length; i++) {
    const [name, value] = attrs[i]!;
    if (value === undefined || value === false) continue;
    if (!isSafeAttributeName(name)) continue;
    if (value === true) {
      out.push(' ', name);
    } else {
      out.push(' ', name, '="', escapeAttr(String(value)), '"');
    }
  }
};

/**
 * Append attributes whose names are renderer-hardcoded static `[A-Za-z0-9-]`
 * literals directly into `out`, escaping every value via `escapeAttr`.
 * Never pass untrusted / `extraAttributes` names here — use `pushAttrs` for
 * any dynamic attribute-name seam.
 */
export const pushStaticNamedAttrs = (out: string[], attrs: readonly Attr[]): void => {
  for (let i = 0; i < attrs.length; i++) {
    const [name, value] = attrs[i]!;
    if (value === undefined || value === false) continue;
    if (value === true) {
      out.push(' ', name);
    } else {
      out.push(' ', name, '="', escapeAttr(String(value)), '"');
    }
  }
};

const attrString = (attrs: readonly Attr[]): string => {
  if (attrs.length === 0) return '';
  let out = '';
  for (let i = 0; i < attrs.length; i++) {
    const [name, value] = attrs[i]!;
    if (value === undefined || value === false) continue;
    // Drop, never escape — see `isSafeAttributeName`.
    if (!isSafeAttributeName(name)) continue;
    if (value === true) {
      out += ` ${name}`;
    } else {
      out += ` ${name}="${escapeAttr(String(value))}"`;
    }
  }
  return out;
};

// HTML void elements — no closing tag, no children (WHATWG §12.1.2).
const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
]);

/** Render a non-void element with pre-escaped / pre-rendered `inner` HTML. */
export const el = (tag: string, attrs: readonly Attr[] = [], inner = ''): string =>
  `<${tag}${attrString(attrs)}>${inner}</${tag}>`;

/** Render a void element (`input` / `img` / …) — self-closing, no children. */
export const voidEl = (tag: string, attrs: readonly Attr[] = []): string => {
  if (!VOID_ELEMENTS.has(tag)) throw new Error(`voidEl called with non-void tag '${tag}'`);
  return `<${tag}${attrString(attrs)} />`;
};

/** Render an element whose only child is escaped text content. */
export const textEl = (tag: string, attrs: readonly Attr[], text: string): string =>
  `<${tag}${attrString(attrs)}>${escapeText(text)}</${tag}>`;
