// ============================================================================
//  @fuaran-ui/renderer/sanitize — render-time injection-safety contract.
//
//  Shape-for-shape port of the F# `Fuaran.UI.Renderer.Sanitize` module
//  (Phase 56). Every string the renderer pours into a DOM attribute, URL
//  prop, or raw-HTML sink (`dangerouslySetInnerHTML`) first passes through
//  one of these functions, so the tree-emission layer is not the only gate.
//  Pure, dependency-free, testable in isolation — the XSS-payload corpus
//  lives in test/sanitize.test.ts.
//
//  Threat model (see fuaran-dotnet/SANITIZATION.md for the full doc):
//    1. extraAttributes — drop `on*` event handlers, `style`, anything
//       outside data-* / aria-*. Reject keys/values containing `<`, `>`,
//       or C0 control bytes (defence in depth — React's encoder already
//       escapes, but we treat custom-attribute emission as "verbatim").
//    2. URL props — block `javascript:` / `vbscript:` / `file:` / raw
//       `data:` schemes. Allow http/https/mailto/tel/ftp/sftp + relative.
//    3. Markdown raw-HTML — strip `<script>` / `<iframe>` / `<object>` /
//       `<embed>` / `<form>` / `<link>` / `<meta>` element blocks + inline
//       `on*=` handlers + `javascript:` / `vbscript:` URLs before the HTML
//       reaches `dangerouslySetInnerHTML`.
//
//  The NodeKind.Custom registered renderer is a HOST trust boundary, not an
//  AI-emission surface — the host's component is expected to do its own
//  escaping; this module does not police it.
// ============================================================================

// ─── extraAttributes key / value sanitization ───────────────────────────────

/**
 * Positive character allowlist for an HTML attribute NAME: ASCII letters, digits
 * and `-`. Everything else — `=`, quotes, backtick, `<`, `>`, `/`, space, tab,
 * newline, C0 controls, and any non-ASCII byte — is rejected.
 *
 * This is a REJECTION gate, not an escape, because HTML has no escape for an
 * illegal character in an attribute name: a space inside a name simply starts a
 * NEW attribute, and an `=` starts its value. So `data-x=1 onmouseover=alert(1) z`
 * is not a mangled attribute name — it is three attributes, one of them a live
 * event handler. The server renderer writes names verbatim (values are escaped,
 * names are not), so dropping the entry is the only sound response.
 *
 * Exported so the emission site can re-check it as defence in depth rather than
 * trusting upstream validation alone.
 */
export const isSafeAttributeName = (name: string): boolean => {
  if (name == null || name === '') return false;
  for (const ch of name) {
    const ok =
      (ch >= 'a' && ch <= 'z') ||
      (ch >= 'A' && ch <= 'Z') ||
      (ch >= '0' && ch <= '9') ||
      ch === '-';
    if (!ok) return false;
  }
  return true;
};

/**
 * Allowlist predicate for an extra-attribute key: the data-* / aria-* rule, with
 * explicit rejection of `on*` event handlers and `style`, plus
 * `isSafeAttributeName` over the whole trimmed key.
 *
 * Without that last check a key like `data-x=1 onmouseover=alert(1) z` satisfies
 * the `data-` prefix and smuggles a live event handler into server-rendered HTML.
 *
 * The predicate answers "is this key admissible", judged on its TRIMMED form; a
 * caller using it directly must trim before emission too.
 */
export const isAllowedExtraAttributeKey = (key: string): boolean => {
  if (key == null) return false;
  const trimmed = key.trim();
  if (trimmed === '') return false;
  if (trimmed.toLowerCase().startsWith('on')) return false;
  if (trimmed.toLowerCase() === 'style') return false;
  if (!isSafeAttributeName(trimmed)) return false;
  return trimmed.startsWith('data-') || trimmed.startsWith('aria-');
};

/**
 * Reject values carrying C0 control bytes (except tab) or angle brackets —
 * attribute-injection vectors under a verbatim-emission contract.
 */
export const isSafeExtraAttributeValue = (value: string): boolean => {
  if (value == null) return false;
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 && ch !== '\t') return false;
    if (ch === '<' || ch === '>') return false;
  }
  return true;
};

/**
 * Filter a candidate extra-attributes map down to the entries that pass both
 * predicates. Returns a key-sorted record so emission order is deterministic
 * across re-renders (mirrors the F# `Map.toList` natural ordering).
 */
export const sanitizeExtraAttributes = (
  attrs: Readonly<Record<string, string>>,
): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const key of Object.keys(attrs).sort()) {
    const value = attrs[key];
    if (
      value !== undefined &&
      isAllowedExtraAttributeKey(key) &&
      isSafeExtraAttributeValue(value)
    ) {
      // The re-key is load-bearing: the predicate judges `key.trim()`, so emitting
      // the untrimmed key would emit something the gate never inspected.
      out[key.trim()] = value;
    }
  }
  return out;
};

// ─── URL-scheme sanitization ─────────────────────────────────────────────────

const allowedUrlSchemes = new Set(['http', 'https', 'mailto', 'tel', 'ftp', 'sftp']);
const rejectedUrlSchemes = new Set(['javascript', 'vbscript', 'file']);

/**
 * ASCII-only lowercase — length-preserving by construction, which
 * `String.prototype.toLowerCase` is NOT (U+0130 LATIN CAPITAL LETTER I WITH DOT
 * ABOVE folds to a two-code-unit sequence). Every place below that searches a
 * case-folded COPY and then splices indices back into the ORIGINAL depends on
 * the two strings staying index-aligned; a locale-aware fold silently shifts
 * the removal window and leaves a fragment of the element it meant to remove.
 * The scheme/tag/protocol vocabulary this module matches is ASCII, so an
 * ASCII-only fold loses no matches.
 */
const asciiLower = (s: string): string =>
  s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));

/**
 * A protocol-relative URL: `//host/path`, plus the backslash forms browsers
 * normalise to it. WHATWG URL parsing treats `\` as `/` for special schemes,
 * so `\\host`, `/\host` and `\/host` all resolve exactly as `//host` does.
 *
 * These carry no scheme, so the schemeless branch of `sanitizeUrl` would
 * otherwise admit them — but the browser resolves them against the CURRENT
 * page's scheme and lands on an OFF-ORIGIN host, defeating the same-origin
 * intent that makes a schemeless URL safe in the first place. On an `href`
 * that is off-origin navigation; on an `img src` it is an off-origin request
 * that leaks the Referer.
 */
const isProtocolRelative = (url: string): boolean => {
  if (url.length < 2) return false;
  const c0 = url[0];
  const c1 = url[1];
  return (c0 === '/' || c0 === '\\') && (c1 === '/' || c1 === '\\');
};

/**
 * Split a URL into `[scheme | undefined, rest]`. A URL without a `:` before
 * any `/`, `?`, or `#` returns `[undefined, url]` (relative / fragment).
 * ASCII whitespace + C0 controls are stripped from the scheme candidate so
 * `java\tscript:`, ` javascript:`, `JAVASCRIPT:` all classify as `javascript`.
 */
const extractScheme = (url: string): [string | undefined, string] => {
  if (url == null) return [undefined, ''];
  let colonIdx = -1;
  let slashIdx = -1;
  for (let i = 0; i < url.length && colonIdx < 0 && slashIdx < 0; i++) {
    const ch = url[i];
    if (ch === ':') colonIdx = i;
    else if (ch === '/' || ch === '?' || ch === '#') slashIdx = i;
  }
  if (colonIdx < 0 || (slashIdx >= 0 && slashIdx < colonIdx)) return [undefined, url];
  const raw = url.substring(0, colonIdx);
  let cleaned = '';
  for (const ch of raw) {
    if ((ch.codePointAt(0) ?? 0) > 0x20) cleaned += ch;
  }
  return [cleaned.trim().toLowerCase(), url];
};

/**
 * §19 rule 1 — normalise a URL string exactly as the WHATWG URL Standard's basic
 * URL parser does before it parses anything, ASCII-exact, in this order:
 *
 *   1. remove leading and trailing C0 control or space — ALL of U+0000–U+0020,
 *      not merely the whitespace subset;
 *   2. remove every U+0009 / U+000A / U+000D from anywhere in what remains.
 *
 * This is deliberately NOT `String.prototype.trim()`. A native trim answers a
 * different question in every language — Python's `strip` also removes
 * U+001C–U+001F where JS, .NET, Go and Rust do not; JS alone keeps U+0085 NEL
 * where the other four drop it — and all of them remove non-ASCII whitespace
 * (U+00A0, U+2028, …) that the parser keeps. The floor's whole purpose is that a
 * tree vetted on one host is safe on another, so the normalisation has to be
 * defined by the parser that will actually consume the string rather than by the
 * host's standard library.
 *
 * Step 2 is those three code points ONLY: the parser removes U+000B and U+000C at
 * the edges (step 1) and KEEPS them in the interior, so `/<VT>/host/x` is an
 * ordinary same-origin path and must stay one.
 */
const normalizeUrlForFloor = (url: string): string => {
  let lo = 0;
  let hi = url.length - 1;
  while (lo <= hi && url.charCodeAt(lo) <= 0x20) lo++;
  while (hi >= lo && url.charCodeAt(hi) <= 0x20) hi--;
  let out = '';
  for (let i = lo; i <= hi; i++) {
    const c = url.charCodeAt(i);
    if (c === 0x09 || c === 0x0a || c === 0x0d) continue;
    out += url[i];
  }
  return out;
};

/**
 * Returns the sanitized URL, or `undefined` if the scheme is rejected.
 * Empty string passes through (a valid same-page href). `data:` is rejected
 * by default (SVG data-URL XSS vector); unknown schemes are rejected
 * conservatively. Protocol-relative URLs (`//host`, and the `\\` / `/\` / `\/`
 * forms browsers normalise to it) are rejected despite carrying no scheme —
 * see `isProtocolRelative`.
 *
 * The input is first normalised per §19 rule 1 (see `normalizeUrlForFloor`), and
 * that normalised form is also what is EMITTED on acceptance — so an accepted URL
 * carrying an interior tab loses it, which is what the browser would have parsed
 * anyway.
 */
export const sanitizeUrl = (url: string): string | undefined => {
  if (url == null) return undefined;
  const trimmed = normalizeUrlForFloor(url);
  if (trimmed === '') return trimmed;
  const [scheme] = extractScheme(trimmed);
  if (scheme === undefined) {
    if (isProtocolRelative(trimmed)) return undefined; // off-origin despite having no scheme
    return trimmed; // relative / fragment / same-origin
  }
  if (rejectedUrlSchemes.has(scheme)) return undefined;
  if (allowedUrlSchemes.has(scheme)) return trimmed;
  return undefined; // unknown scheme — reject by default
};

/**
 * Returns the URL itself if accepted, or `"about:blank"` if rejected. Used by
 * renderer call sites that must emit *some* href to keep the element valid.
 */
export const sanitizeUrlOrBlank = (url: string): string => sanitizeUrl(url) ?? 'about:blank';

/**
 * Phase 1111 — the `embed` SCHEME floor. §19-class, and deliberately NOT §19.
 *
 * `https` is the only accepted scheme, and the two exclusions worth naming are
 * the ones §19 accepts. `http`, because an embed is fetched and then EXECUTED,
 * so a document delivered over a channel any intermediary can rewrite is an
 * intermediary's script running in a frame this page created. And a SCHEMELESS
 * reference, because it names a same-origin document — which is exactly where
 * `AllowSameOrigin` together with `AllowScripts` lets the framed document reach
 * its own frame element and remove the sandbox attribute.
 *
 * One accepted scheme and NO positional test, which is the second reason this
 * is its own function rather than a parameter on the §19 floor: rule 5's
 * protocol-relative check exists because a schemeless reference is otherwise
 * admitted, and a class that admits none cannot inherit its evasion surface.
 * Rule 1's normalisation is still shared — it is what makes the scheme
 * extraction see the string the parser will see.
 *
 * `undefined` means REFUSED, and the caller drops the attribute rather than
 * substituting anything: an `<iframe>` with no `src` is a well-defined empty
 * frame that fetches nothing.
 */
export const sanitizeEmbedSrc = (url: string): string | undefined => {
  if (url == null) return undefined;
  const normalized = normalizeUrlForFloor(url);
  if (normalized === '') return undefined;
  const [scheme] = extractScheme(normalized);
  return scheme === 'https' ? normalized : undefined;
};

// ─── Markdown raw-HTML sanitization ──────────────────────────────────────────

const dangerousElements = ['script', 'iframe', 'object', 'embed', 'form', 'link', 'meta'];
const dangerousProtocols = ['javascript:', 'vbscript:'];

/**
 * Strip dangerous element blocks (`<script>` etc.), inline `on*=` event
 * handlers, and `javascript:` / `vbscript:` URLs from a chunk of HTML before
 * it reaches `dangerouslySetInnerHTML`. Approximate — NOT a full HTML parser,
 * but the render path constrains the input to a markdown library's output (a
 * known shape), so the substring sweep is sufficient defence in depth on top
 * of the parser's own escaping. Hosts needing DOMPurify-level sanitization
 * layer it consumer-side; this is the floor, not the ceiling.
 */
export const sanitizeMarkdownHtml = (html: string): string => {
  if (html == null || html === '') return '';
  let result = html;

  // Remove balanced dangerous element blocks; iterate for nested / siblings.
  for (const tag of dangerousElements) {
    const openTag = '<' + tag;
    const closeTag = '</' + tag + '>';
    let keepGoing = true;
    while (keepGoing) {
      const i = indexOfElementOpen(result, openTag);
      if (i < 0) {
        keepGoing = false;
      } else {
        const j = indexOfCI(result, closeTag, i);
        if (j >= 0) {
          result = result.slice(0, i) + result.slice(j + closeTag.length);
        } else {
          const endBracket = result.indexOf('>', i);
          if (endBracket >= 0) {
            result = result.slice(0, i) + result.slice(endBracket + 1);
          } else {
            result = result.slice(0, i);
            keepGoing = false;
          }
        }
      }
    }
  }

  result = stripEventHandlers(result);

  result = stripDangerousProtocols(result);

  return result;
};

/**
 * Rewrite `javascript:` / `vbscript:` URLs to `about:blank` — TAG-INTERIOR
 * ANCHORED, the same discipline `stripEventHandlers` already keeps and for the
 * same reason.
 *
 * Unanchored, this sweep rewrote VISIBLE PROSE. The markdown source
 * `` Never write `javascript:` in an href `` renders to a `<code>` element whose
 * TEXT is the literal token, and the scan replaced it with `about:blank` — so a
 * document explaining the hazard could not state it, and the reader was shown a
 * sentence the author never wrote. The same applies to any body text mentioning
 * the scheme: a security changelog, a code sample, a refusal message quoted back
 * to a user.
 *
 * A real `javascript:` URL can only do harm as the VALUE of an attribute —
 * `href`, `src`, `action`, `formaction`, `xlink:href`, `data`, `poster`. Every
 * one of those sits inside a `<…>` tag, so restricting the scan to tag interiors
 * is not a heuristic narrowing: it is the precise set of positions where the
 * token is a URL rather than a word. Outside a tag the token is text, and the
 * markdown renderer has already escaped that text by construction — which is
 * what makes leaving it alone safe as well as correct.
 *
 * The interior test is the same single backward scan the F# twin runs: from the
 * match, the nearest preceding `<` means the interior is open, the nearest
 * preceding `>` (or the start of the document) means it is not. That is
 * approximate on arbitrary HTML — a `>` inside a quoted attribute value ends the
 * interior early — and sound on this function's documented input, the
 * deterministic GFM renderer's output. Erring early SKIPS a rewrite, the
 * direction of error that leaves prose intact.
 *
 * Parity-locked with the F# `Sanitize.sanitizeMarkdownHtml`.
 */
const stripDangerousProtocols = (input: string): string => {
  let result = input;
  for (const proto of dangerousProtocols) {
    let searchFrom = 0;
    let keepGoing = true;
    while (keepGoing) {
      const lower = asciiLower(result);
      const i = lower.indexOf(proto, searchFrom);
      if (i < 0) {
        keepGoing = false;
      } else {
        let j = i - 1;
        let insideTag = false;
        let settled = false;
        while (j >= 0 && !settled) {
          if (lower[j] === '<') {
            insideTag = true;
            settled = true;
          } else if (lower[j] === '>') {
            settled = true;
          } else {
            j -= 1;
          }
        }
        if (insideTag) {
          result = result.slice(0, i) + 'about:blank' + result.slice(i + proto.length);
          searchFrom = i + 'about:blank'.length;
        } else {
          // Body text — left exactly as the author wrote it. Advancing is what
          // keeps the loop terminating now that a match no longer always
          // shortens the string.
          searchFrom = i + proto.length;
        }
      }
    }
  }
  return result;
};

const indexOfCI = (haystack: string, needle: string, from: number): number =>
  asciiLower(haystack).indexOf(asciiLower(needle), from);

/**
 * An HTML tag name ends at whitespace, `/` or `>`, so a match on the bare prefix
 * is a match on a DIFFERENT element: `<metadata>` is not `<meta>`, and
 * `<linearGradient>` is not `<link>`. Both are real SVG elements, and since
 * Phase 1546 this sweep runs over the renderer's SVG payloads as well as its
 * markdown (it is the Trusted Types policy's `createHTML` body), where the bare
 * prefix stripped the opening tag of a provenance `<metadata>` element.
 *
 * Requiring the boundary narrows only false positives: no spelling of a real
 * `<meta>` element survives it, because the name has to be delimited for a
 * parser to read it as that element in the first place. End of input counts as a
 * boundary, so a truncated `…<script` is still stripped.
 *
 * Parity-locked with the F# `Sanitize.sanitizeMarkdownHtml`.
 */
const isTagNameBoundary = (s: string, index: number): boolean => {
  if (index >= s.length) return true;
  const c = s[index];
  return c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '/' || c === '>';
};

const indexOfElementOpen = (s: string, openTag: string): number => {
  let from = 0;
  while (from <= s.length - openTag.length) {
    const i = indexOfCI(s, openTag, from);
    if (i < 0) return -1;
    if (isTagNameBoundary(s, i + openTag.length)) return i;
    from = i + 1;
  }
  return -1;
};

/**
 * Strip inline `on*` event-handler attributes, by reading attribute NAMES.
 *
 * Phase 2804. The previous sweep matched any whitespace-led `on<letter>` run
 * inside a `<...>` interior, attribute values included, so a chart whose series
 * was named "online" lost the word (and the value's closing quote) from its SVG
 * `aria-label`: ` online"` read as a boolean attribute. This pass tokenizes each
 * tag the way the HTML tokenizer does and decides on the attribute name alone.
 *
 *  - A tag opens only at `<` followed by an ASCII letter (or `</` and a letter),
 *    which is where the HTML tokenizer opens one. Any other `<` is text, as it is
 *    to the browser, and text is never rewritten.
 *  - Inside a tag, attributes are separated by whitespace and `/`, a name runs to
 *    whitespace, `/`, `>` or `=` (a leading `=` belongs to the name), and a value
 *    is double-quoted, single-quoted or unquoted. A quoted value may be followed
 *    directly by the next attribute, with no whitespace.
 *  - An attribute whose name begins with `on` (ASCII case-insensitive) and is
 *    longer than `on` is removed together with its value. That class is wider
 *    than the event-handler set, never narrower: no handler name falls outside it.
 *  - A quoted value that reaches a `<` before its closing quote is NOT trusted to
 *    be a value. The scan ends the attribute there and reads on from the `<` as
 *    markup, so a context this tokenizer does not model (a comment, raw text, a
 *    stray quote) can make it strip more than a browser would, never less: every
 *    tag the browser could see inside such a value starts with a `<` the scan
 *    then reads.
 *
 * The output is the input with the removed attributes cut out: everything else,
 * separators included, is copied byte for byte.
 */
const stripEventHandlers = (s: string): string => {
  const n = s.length;
  let out = '';
  let i = 0;
  while (i < n) {
    const lt = s.indexOf('<', i);
    if (lt < 0) {
      out += s.slice(i);
      break;
    }
    const nameAt = s[lt + 1] === '/' ? lt + 2 : lt + 1;
    if (!isAsciiLetter(s[nameAt])) {
      out += s.slice(i, lt + 1);
      i = lt + 1;
      continue;
    }
    out += s.slice(i, lt);
    i = scanTag(s, lt, nameAt, (chunk) => {
      out += chunk;
    });
  }
  return out;
};

const isAsciiLetter = (ch: string | undefined): boolean =>
  ch !== undefined && ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z'));

const isHtmlSpace = (ch: string | undefined): boolean =>
  ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';

const isHandlerName = (name: string): boolean =>
  name.length > 2 && (name[0] === 'o' || name[0] === 'O') && (name[1] === 'n' || name[1] === 'N');

/**
 * Emit one tag starting at `lt`, minus its handler attributes, and return the
 * index the caller resumes from: just past the closing `>`, the end of input, or
 * the `<` at which a quoted value was abandoned.
 */
const scanTag = (s: string, lt: number, nameAt: number, emit: (chunk: string) => void): number => {
  const n = s.length;
  let i = nameAt;
  while (i < n && !isHtmlSpace(s[i]) && s[i] !== '/' && s[i] !== '>') i++;
  emit(s.slice(lt, i));
  // Separators seen since the last emitted attribute. When an attribute is
  // dropped, the separator before it goes with it, and the next kept attribute
  // is given one space if it would otherwise touch what precedes it.
  let pending = '';
  let needSeparator = false;
  while (i < n) {
    const c = s[i];
    if (isHtmlSpace(c) || c === '/') {
      pending += c;
      i++;
      continue;
    }
    if (c === '>') {
      emit(pending + '>');
      return i + 1;
    }
    const start = i;
    i++; // the first name character, which may be `=`
    while (i < n && !isHtmlSpace(s[i]) && s[i] !== '/' && s[i] !== '>' && s[i] !== '=') i++;
    const name = s.slice(start, i);
    let k = i;
    while (k < n && isHtmlSpace(s[k])) k++;
    let resumeAt = -1;
    if (s[k] === '=') {
      k++;
      while (k < n && isHtmlSpace(s[k])) k++;
      const q = s[k];
      if (q === '"' || q === "'") {
        const close = s.indexOf(q, k + 1);
        const lt2 = s.indexOf('<', k + 1);
        if (lt2 >= 0 && (close < 0 || lt2 < close)) {
          i = lt2;
          resumeAt = lt2;
        } else {
          i = close < 0 ? n : close + 1;
        }
      } else {
        while (k < n && !isHtmlSpace(s[k]) && s[k] !== '>') k++;
        i = k;
      }
    }
    if (isHandlerName(name)) {
      if (pending !== '') needSeparator = true;
    } else {
      emit((pending === '' && needSeparator ? ' ' : pending) + s.slice(start, i));
      needSeparator = false;
    }
    pending = '';
    if (resumeAt >= 0) return resumeAt;
  }
  emit(pending);
  return n;
};

// ─── Emission grammar for string-typed slots ─────────────────────────────────
//
// The TypeScript host's copy of the rule the F# tier declares in
// `Fuaran.UI.EmissionGrammar`, beside the URL floor above because it is the
// same KIND of rule and reaches the same sinks: a value the type says is a
// `string` and the document says is CSS, a paint, or an anchor token.
//
// WHY EVERY HOST NEEDS ITS OWN COPY AND WHY THEY MUST AGREE. `templateColumns`
// is a free string on the wire, and four server renderers concatenated it into
// `style="grid-template-columns:…"` with no rule at all — so a value carrying
// `;background:url(https://collector/?d=…)` closed the declaration, opened a
// second one the document never wrote, and fetched on RENDER, with no user act,
// outside the egress policy that governs every href and src in the same
// document. A React client assigns a style OBJECT and the browser drops the
// identical value silently. Same tree, exfiltration channel there, inert here —
// and that DISAGREEMENT is the defect, because a refusal visible on one host and
// absent on another is a refusal no reader can rely on.
//
// The rules are DENY-shaped for CSS and ALLOW-shaped for paints and tokens. A
// CSS value's grammar is genuinely open (the property and function sets grow,
// and a positive list would refuse `clamp()` the day CSS shipped it) while the
// set of characters that let a value leave its declaration is small, stable and
// enumerable. A colour and an anchor token set are genuinely closed — every
// member is named in a specification, and a member nobody named is a member
// nobody vetted.

const cssForbiddenChars = [';', '{', '}', '\\'];
const cssForbiddenFunctions = ['url(', 'expression(', 'image-set(', 'src(', 'cross-fade('];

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

/**
 * The attribute an emission site attaches beside a refused CSS value, so the
 * refusal is visible in the DOCUMENT and not only in a log. It carries the SLOT
 * name and never the value, the same discipline the egress refusal marker keeps
 * and for the same reason: a refused value is the payload.
 */
export const cssRefusalAttribute = 'data-fuaran-css-refused';

/**
 * Is this string safe to concatenate into a CSS declaration?
 *
 * What each refused character buys an attacker inside `style="<prop>:<value>"`:
 * `;` ends the declaration, so everything after it is a NEW property the author
 * never wrote; `{` and `}` end or open a RULE, reachable wherever the value
 * lands in a stylesheet; a backslash is CSS's own escape introducer, so an
 * escaped semicolon is one a character scan would otherwise never see —
 * refusing the introducer is what makes the rest of the list total; C0 controls
 * and DEL are parser-differential fodder and never meaningful in a value.
 *
 * `url(` and `expression(` are refused by NAME rather than by character,
 * because their harm is not in their punctuation: `url(` fetches, which is the
 * finding, and `expression(` executes on legacy engines.
 *
 * What this does NOT promise: it is not a CSS parser and says nothing about
 * whether the surviving string is a VALID value for the property it lands in.
 * An invalid value is dropped by the browser's own parser — a rendering defect,
 * not a security one. This bounds what a value can REACH.
 *
 * An empty or absent value is SAFE: it contributes nothing to the declaration,
 * and refusing it would make an absent value indistinguishable from a hostile
 * one.
 */
export const isSafeCssValue = (value: string | undefined): boolean => {
  if (value == null || value === '') return true;
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f || cssForbiddenChars.includes(ch)) return false;
  }
  if (value.includes('/*')) return false;
  if (!hasBalancedBrackets(value)) return false;
  // Case-insensitive and whitespace-tolerant on the CSS side: `URL (` and a
  // newline between the ident and the paren are one token to a CSS tokenizer,
  // so a scan for the literal lowercase spelling alone is one a payload walks
  // past.
  const squashed = asciiLower(value.replace(/\s+/gu, ''));
  return !cssForbiddenFunctions.some((fn) => squashed.includes(fn));
};

/**
 * The CSS value to emit: the value when it passes, the empty string when it
 * does not.
 *
 * Empty rather than a substitute: an empty declaration value is dropped by
 * every CSS parser, so the element falls back to the stylesheet's own rule,
 * which is what an author who wrote nothing would have got. A substitute would
 * be the renderer inventing a layout the document never declared.
 */
export const sanitizeCssValue = (value: string | undefined): string =>
  isSafeCssValue(value) ? (value ?? '') : '';

/**
 * The CSS value plus the refusal attributes to spread, given the SLOT name the
 * value came from.
 */
export const sanitizeCssValueForSlot = (
  slot: string,
  value: string | undefined,
): [string, Array<[string, string]>] =>
  isSafeCssValue(value) ? [value ?? '', []] : ['', [[cssRefusalAttribute, slot]]];

/**
 * Is this value safe to write into raw `<style>` element CONTENT?
 *
 * Two gates, and the second is the one this sink adds. `isSafeCssValue` is the
 * shared emission grammar every host agrees on: it denies `;`, `{`, `}`, `\`
 * and the C0 range, which stops a value closing its own declaration or its
 * rule. It does NOT deny `<`, and deliberately so — in an ATTRIBUTE value `<`
 * is escaped, so it can neither open a tag nor end one.
 *
 * A `<style>` element's content is not escaped, and the HTML parser looks for
 * `</style` inside it BEFORE any CSS parser sees the text. So a value carrying
 * that sequence would end the element and put the remainder of the stylesheet
 * into the document as markup. `<` and `>` are therefore refused here on top of
 * the shared grammar.
 *
 * Both raw-`<style>` producers read this one rule: the strict-CSP collector
 * (`@fuaran-ui/renderer-server`'s `isCollectableValue`) and the theme
 * stylesheet (`themeToCss`).
 */
export const isSafeStyleContentValue = (value: string): boolean =>
  isSafeCssValue(value) && !value.includes('<') && !value.includes('>');

const colourFunctions = [
  'rgb(',
  'rgba(',
  'hsl(',
  'hsla(',
  'oklch(',
  'oklab(',
  'lch(',
  'lab(',
  'color(',
];

/**
 * Is this a bare CSS IDENT — an ASCII letter or `-` followed by ASCII letters,
 * digits, `-` and `_`?
 *
 * This is what admits the 148 named colours (`red`, `steelblue`,
 * `rebeccapurple`), the universal keywords (`none`, `transparent`,
 * `currentColor`), the inheritance keywords, the SVG2 paint keywords
 * (`context-fill`, `context-stroke`) and every colour keyword CSS has not
 * shipped yet — as ONE rule rather than as a list somebody has to keep.
 *
 * Enumerating the keywords instead is wrong, because the two ways of being
 * wrong here are not symmetric. A missing keyword produces no error an author
 * can see: the paint is replaced by `none`, so a document that was correct
 * yesterday silently renders a differently-coloured picture. Meanwhile an ident
 * buys an attacker nothing at all — it cannot fetch, cannot leave its
 * declaration and cannot name a paint server, because every one of those needs
 * punctuation this test refuses.
 */
const isCssIdent = (value: string): boolean => /^[A-Za-z-][A-Za-z0-9_-]*$/u.test(value);

const isSingleClosedCall = (t: string, openIdx: number): boolean => {
  if (openIdx < 0 || openIdx >= t.length || t[openIdx] !== '(') return false;
  let depth = 0;
  for (let i = openIdx; i < t.length; i++) {
    const ch = t[i];
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0 || (depth === 0 && i < t.length - 1)) return false;
    }
  }
  return depth === 0;
};

const isFuaranPaintPropertyName = (name: string): boolean => /^--fuaran-[a-z0-9-]+$/u.test(name);

const isLiteralColourTrimmed = (t: string): boolean => {
  if (t === '') return false;
  if (t.startsWith('#')) {
    const digits = t.slice(1);
    return [3, 4, 6, 8].includes(digits.length) && [...digits].every((c) => /[0-9a-fA-F]/u.test(c));
  }
  if (isCssIdent(t)) return true;
  const lower = asciiLower(t);
  if (lower.replace(/\s+/gu, '').includes('var(')) return false;
  const fn = colourFunctions.find((f) => lower.startsWith(f));
  return fn !== undefined && isSingleClosedCall(t, fn.length - 1) && isSafeCssValue(t);
};

const isFuaranVarColourTrimmed = (t: string): boolean => {
  if (t.length < 6 || asciiLower(t.slice(0, 4)) !== 'var(') return false;
  if (!isSingleClosedCall(t, 3) || !isSafeCssValue(t)) return false;
  const inner = t.slice(4, -1);
  let depth = 0;
  let commaIdx = -1;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    else if (ch === ',' && depth === 0) {
      if (commaIdx >= 0) return false;
      commaIdx = i;
    }
  }
  if (commaIdx < 0) return isFuaranPaintPropertyName(inner.trim());
  const propName = inner.slice(0, commaIdx).trim();
  const fallback = inner.slice(commaIdx + 1).trim();
  return isFuaranPaintPropertyName(propName) && fallback !== '' && isLiteralColourTrimmed(fallback);
};

/**
 * Is this a CSS colour in the closed grammar — a `#rgb` / `#rrggbb` /
 * `#rrggbbaa` hex, a bare ident, a single closed call to one of the named
 * colour functions, or a closed `var(--fuaran-<ident>)` paint reference (with
 * at most one optional non-`var` literal `isColourValue` fallback)?
 *
 * A paint slot needs a POSITIVE grammar where a generic CSS value needs only a
 * denylist, and that asymmetry is the finding: a `url(…)` paint contains no
 * forbidden character, and in an SVG `fill` it names a paint server the user
 * agent FETCHES. Only naming what a colour may BE excludes it.
 */
export const isColourValue = (value: string | undefined): boolean => {
  if (value == null) return false;
  const t = value.trim();
  return isLiteralColourTrimmed(t) || isFuaranVarColourTrimmed(t);
};

/**
 * The SVG paint to emit: the value when it is a colour, `"none"` when it is not.
 *
 * `"none"` rather than the empty string, because an EMPTY `fill` / `stroke`
 * INHERITS the enclosing group's paint instead of clearing it — so an empty
 * refusal would silently paint the shape with whatever the enclosing group
 * declared, which is a different picture rather than an absent one.
 */
export const sanitizePaintValue = (value: string): string =>
  isColourValue(value) ? value.trim() : 'none';

/**
 * The two `target` values a Fuaran link may carry.
 *
 * `_parent` and `_top` are meaningful only when the document is FRAMED, and a
 * framed document navigating its embedder is frame-busting the embedding host
 * did not consent to. A NAMED frame addresses a browsing context BY NAME, so a
 * decoded tree can navigate a window it did not create and whose contents it
 * cannot see, and the name is a free string with no way for a host to enumerate
 * what it might hit.
 */
const allowedLinkTargets = new Set(['_self', '_blank']);

/**
 * The closed `rel` token set. Every member describes THIS link's relationship
 * to its destination and changes nothing about the opener's capabilities in the
 * wrong direction. The one deliberate absence is the finding: `opener`
 * RE-ENABLES `window.opener` on a `_blank` link, handing the opened document a
 * live reference to the opening one — the capability `noopener` exists to
 * remove, and one no rendered tree has any reason to ask for.
 */
const allowedLinkRelTokens = new Set([
  'alternate',
  'author',
  'bookmark',
  'external',
  'help',
  'license',
  'next',
  'nofollow',
  'noopener',
  'noreferrer',
  'prev',
  'privacy-policy',
  'search',
  'tag',
  'terms-of-service',
  'ugc',
]);

/**
 * The `target` to emit, or `undefined` to omit the attribute.
 *
 * An unrecognised value degrades to omission rather than to `_self`: the two
 * are the same navigation, and omitting says truthfully that the document
 * declared nothing this renderer could honour, where substituting would put a
 * value in the DOM the author never wrote.
 */
export const sanitizeLinkTarget = (target: string | undefined): string | undefined => {
  if (typeof target !== 'string') return undefined;
  const t = target.trim().toLowerCase();
  return allowedLinkTargets.has(t) ? t : undefined;
};

/**
 * The `rel` tokens to emit, given the declared value and the SANITISED target:
 * surviving declared tokens first in declared order, then `noopener` and
 * `noreferrer` FORCED when the target is `_blank`.
 *
 * The forcing is what closes the finding. Browsers imply `noopener` there,
 * which is exactly why the omission is dangerous rather than untidy: the
 * behaviour is a user-agent DEFAULT, an explicit `rel="opener"` overrides it,
 * and no document can know its reader's version floor. Emitting the tokens
 * makes the property a fact about the document rather than about the user
 * agent.
 *
 * The ORDER is fixed so two hosts given one document emit one byte sequence.
 */
export const sanitizeLinkRel = (
  rel: string | undefined,
  sanitizedTarget: string | undefined,
): string[] => {
  const declared: string[] = [];
  if (typeof rel === 'string') {
    for (const token of rel.split(/\s+/u)) {
      const lowered = token.toLowerCase();
      if (lowered !== '' && allowedLinkRelTokens.has(lowered) && !declared.includes(lowered)) {
        declared.push(lowered);
      }
    }
  }
  if (sanitizedTarget === '_blank') {
    for (const forced of ['noopener', 'noreferrer']) {
      if (!declared.includes(forced)) declared.push(forced);
    }
  }
  return declared;
};

/**
 * The two anchor attributes, resolved TOGETHER — target first, then `rel`,
 * because the `rel` rule DEPENDS on the sanitised target. A site that sanitised
 * them independently would get the dependency wrong in exactly the case that
 * matters. Either result may be `undefined` to omit its attribute.
 */
export const sanitizeLinkAnchor = (
  target: string | undefined,
  rel: string | undefined,
): [string | undefined, string | undefined] => {
  const safeTarget = sanitizeLinkTarget(target);
  const tokens = sanitizeLinkRel(rel, safeTarget);
  return [safeTarget, tokens.length > 0 ? tokens.join(' ') : undefined];
};
