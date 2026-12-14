// ============================================================================
//  @fuaran-ui/schema/emissionGrammar — shared protocol emission rules for
//  CSS custom properties and inline HTML srcDoc safety (Phase 3179, D80).
//
//  Mirrors Fuaran.UI/EmissionGrammar.fs byte-for-byte with zero regex
//  backtracking traps so decode, pre-emit validation, and client/server render
//  agree identically.
// ============================================================================

const cssForbiddenChars = [';', '{', '}', '\\'];
const cssForbiddenFunctions = ['url(', 'expression(', 'image-set(', 'src(', 'cross-fade('];

export const cssRefusalAttribute = 'data-fuaran-css-refused';

const asciiLower = (s: string): string => {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    out += code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : s[i]!;
  }
  return out;
};

const hasBalancedBrackets = (value: string): boolean => {
  const stack: string[] = [];
  for (const ch of value) {
    if (ch === '(') stack.push(')');
    else if (ch === '[') stack.push(']');
    else if (ch === '{') stack.push('}');
    else if (ch === ')' || ch === ']' || ch === '}') {
      if (stack.length === 0 || stack.pop() !== ch) return false;
    }
  }
  return stack.length === 0;
};

export const isSafeCssValue = (value: string | undefined): boolean => {
  if (value == null || value === '') return true;
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f || cssForbiddenChars.includes(ch)) return false;
  }
  if (value.includes('/*')) return false;
  if (!hasBalancedBrackets(value)) return false;
  const squashed = asciiLower(value.replace(/\s+/gu, ''));
  return !cssForbiddenFunctions.some((fn) => squashed.includes(fn));
};

export const isSafeStyleContentValue = (value: string): boolean =>
  typeof value === 'string' &&
  isSafeCssValue(value) &&
  !value.includes('<') &&
  !value.includes('>');

const FUARAN_CUSTOM_PROPERTY_RE = /^--fuaran-[a-z0-9-]+$/;

/**
 * `true` when `name` matches `^--fuaran-[a-z0-9-]+$`.
 */
export const isFuaranCustomPropertyName = (name: string): boolean =>
  typeof name === 'string' && FUARAN_CUSTOM_PROPERTY_RE.test(name);

/**
 * `true` when `value` is a non-whitespace string safe for stylesheet content
 * (no ';', '{', '}', '\\', '<', '>', control chars, '/*', or url/expression calls).
 */
export const isSafeThemeScopeValue = (value: string): boolean =>
  typeof value === 'string' && value.trim() !== '' && isSafeStyleContentValue(value);

const isAsciiLetter = (code: number): boolean =>
  (code >= 65 && code <= 90) || (code >= 97 && code <= 122);

const isHtmlSpace = (ch: string): boolean =>
  ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';

const isTagBoundary = (s: string, idx: number): boolean => {
  if (idx >= s.length) return true;
  const c = s[idx]!;
  return c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '/' || c === '>';
};

const lowerCharCode = (s: string, idx: number): number => {
  const c = s.charCodeAt(idx);
  return c >= 65 && c <= 90 ? c + 32 : c;
};

const startsAtFolded = (s: string, idx: number, lowerPat: string): boolean => {
  if (idx + lowerPat.length > s.length) return false;
  for (let k = 0; k < lowerPat.length; k++) {
    if (lowerCharCode(s, idx + k) !== lowerPat.charCodeAt(k)) return false;
  }
  return true;
};

/**
 * Scans inline HTML intended for `Embed.srcDoc` and returns the first pre-emit
 * violation reason (`<script>` element, inline `on*` event handler attribute, or
 * tag-interior `javascript:` / `vbscript:` URI), or `undefined` when clean.
 */
export const findSrcDocUnsafeReason = (html: string): string | undefined => {
  if (typeof html !== 'string' || html === '') return undefined;
  const n = html.length;
  let i = 0;

  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt < 0) break;

    if (startsAtFolded(html, lt, '<script') && isTagBoundary(html, lt + 7)) {
      return "contains a '<script>' element";
    }

    const nameAt = lt + 1 < n && html[lt + 1] === '/' ? lt + 2 : lt + 1;
    if (nameAt >= n || !isAsciiLetter(html.charCodeAt(nameAt))) {
      i = lt + 1;
      continue;
    }

    let k = nameAt;
    while (
      k < n &&
      !isHtmlSpace(html[k]!) &&
      html[k] !== '/' &&
      html[k] !== '>' &&
      html[k] !== '<'
    ) {
      k++;
    }

    while (k < n && html[k] !== '>' && html[k] !== '<') {
      while (k < n && (isHtmlSpace(html[k]!) || html[k] === '/')) k++;
      if (k >= n || html[k] === '>' || html[k] === '<') break;

      const attrStart = k;
      while (
        k < n &&
        !isHtmlSpace(html[k]!) &&
        html[k] !== '/' &&
        html[k] !== '>' &&
        html[k] !== '<' &&
        html[k] !== '='
      ) {
        k++;
      }
      const attrLen = k - attrStart;
      if (
        attrLen > 2 &&
        lowerCharCode(html, attrStart) === 111 /* o */ &&
        lowerCharCode(html, attrStart + 1) === 110 /* n */
      ) {
        return `contains an inline event-handler attribute '${html.slice(attrStart, k)}'`;
      }

      while (k < n && isHtmlSpace(html[k]!)) k++;
      if (k < n && html[k] === '=') {
        k++;
        while (k < n && isHtmlSpace(html[k]!)) k++;
        if (k < n && (html[k] === '"' || html[k] === "'")) {
          const quote = html[k]!;
          k++;
          while (k < n && html[k] !== quote && html[k] !== '<') {
            if (startsAtFolded(html, k, 'javascript:') || startsAtFolded(html, k, 'vbscript:')) {
              return "contains a 'javascript:' or 'vbscript:' URI inside a tag attribute";
            }
            k++;
          }
          if (k < n && html[k] === quote) k++;
        } else {
          while (k < n && !isHtmlSpace(html[k]!) && html[k] !== '>' && html[k] !== '<') {
            if (startsAtFolded(html, k, 'javascript:') || startsAtFolded(html, k, 'vbscript:')) {
              return "contains a 'javascript:' or 'vbscript:' URI inside a tag attribute";
            }
            k++;
          }
        }
      }
    }

    i = k < n && html[k] === '>' ? k + 1 : k;
  }

  for (const proto of ['javascript:', 'vbscript:']) {
    let pos = 0;
    while (pos <= n - proto.length) {
      if (startsAtFolded(html, pos, proto)) {
        let inside = false;
        for (let b = pos - 1; b >= 0; b--) {
          if (html[b] === '<') {
            inside = true;
            break;
          }
          if (html[b] === '>') break;
        }
        if (inside) return `contains a '${proto}' URI inside an HTML tag`;
        pos += proto.length;
      } else {
        pos++;
      }
    }
  }

  return undefined;
};
