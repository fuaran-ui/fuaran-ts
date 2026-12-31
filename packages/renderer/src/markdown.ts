// ============================================================================
//  @fuaran-ui/renderer/markdown — deterministic GFM markdown → HTML (Phase 292).
//
//  A faithful port of the F# reference renderer (Fuaran.UI.Renderer.Markdown.toHtml
//  in Fuaran.UI.Renderer.Core): the output is byte-identical to the F# and Python
//  hosts, verified against the shared corpus at
//  ../../../wire-format-fixtures/markdown/corpus.json. Replaces the old npm
//  `marked` dependency (and the .NET-side Markdig) with one deterministic
//  renderer, so SSR'd markdown matches client markdown byte-for-byte.
//
//  Targets the GFM spec (github.github.com/gfm) at the common-case bar. Buckets
//  (see ../../../fuaran-dotnet/docs/MARKDOWN.md):
//   IN  — CommonMark core + GFM tables / strikethrough / task lists / bare URLs.
//   OUT — raw/inline HTML escaped (no passthrough); math + Mermaid live as a
//         Custom node / client-only pass (they would break byte-parity).
//   DEFERRED — emoji / footnotes / heading anchors / sub-sup / definition lists /
//         the full named-entity table render escaped-literal until added.
//
//  Escapes by construction (no raw-HTML passthrough; URLs pass the scheme
//  floor); the result still passes through sanitizeMarkdownHtml as defence in
//  depth.
//
//  DESTINATION POLICY (WIRE_FORMAT 14.1). The scheme floor answers "is this URL
//  safe to have"; it does not answer "is this destination one the composition
//  declared". `toHtmlWithEgress` consults an `EgressPolicy` for every link
//  (`hyperlink`) and image (`media`) destination, and a refused one renders the
//  refusal shape: the inert `about:blank#fuaran-egress-refused` plus a
//  `data-fuaran-egress-refused` marker naming the class and the host, never the
//  path or the query.
//
//  `toHtml` SURVIVES AS THE PERMISSIVE CASE — `toHtmlWithEgress(permissiveEgress,
//  source)`, byte-for-byte. The corpus is a cross-host byte-parity contract, so
//  flipping the pure function's default would rewrite existing fixtures in five
//  hosts in one act, and a mass churn is exactly where a real divergence hides.
//  What makes the guarantee ambient is the RENDERER call sites passing a policy
//  whose default denies — not this function's default.
//
//  THE SCHEME FLOOR'S OWN ANSWER IS UNCHANGED. A URL the floor rejects still
//  renders the bare `about:blank` it rendered before, with no marker — see
//  `markdownDestination`.
// ============================================================================

import { MAX_MARKDOWN_DEPTH } from '@fuaran-ui/schema';
import {
  checkDestination,
  egressRefusalAttribute,
  egressRefusalMarker,
  egressRefusalUrl,
  permissiveEgress,
  type EgressClass,
  type EgressPolicy,
} from './egress.js';
import { sanitizeMarkdownHtml } from './sanitize.js';

/**
 * The `href` / `src` a markdown destination emits under `policy`, plus the
 * refusal markers to splice in as trailing attributes.
 *
 * Three verdict groups, and the middle one is a decision rather than an
 * oversight:
 *
 *  - ALLOWED — the normalised URL, no marker. Identical to what
 *    `sanitizeUrlOrBlank` returned before this seam existed, so a permissive
 *    render is byte-for-byte what it always was.
 *  - UNSAFE (the SCHEME FLOOR refused) — the bare `about:blank`, no marker. The
 *    floor's answer is a different fact from a policy refusal, it has been
 *    spelled that way in every conformant host since Phase 292, and it is pinned
 *    by the shared sanitization corpus. Re-spelling it here would churn that
 *    corpus inside a change about EGRESS, which is where a genuine divergence
 *    hides.
 *  - REFUSED BY POLICY — the inert `about:blank#fuaran-egress-refused` plus a
 *    marker naming the class and, where there is one, the host. Never the path
 *    or the query: the query string of a refused exfiltration attempt is the
 *    payload itself.
 */
const markdownDestination = (
  policy: EgressPolicy,
  cls: EgressClass,
  url: string,
): [string, Array<[string, string]>] => {
  const verdict = checkDestination(policy, cls, url);
  if (verdict.kind === 'allowed') return [verdict.url, []];
  if (verdict.kind === 'unsafeUrl') return ['about:blank', []];
  const marker = egressRefusalMarker(verdict);
  return [egressRefusalUrl, marker === undefined ? [] : [marker]];
};

/**
 * Render refusal markers as trailing HTML attributes. Emitted LAST on the
 * element so an adopting host's diff against the previous bytes is a pure
 * suffix — every attribute that was there is still where it was.
 */
const egressAttrs = (markers: Array<[string, string]>): string => {
  let out = '';
  for (const [k, v] of markers) out += ' ' + k + '="' + escapeHtml(v) + '"';
  return out;
};

// ─── Host-parity primitives ──────────────────────────────────────────────────
// Explicit whitespace/digit classes (NOT \s / isDigit) so F#, TS, and Python
// classify identically — their Unicode sets differ at the edges, a parity
// hazard. This fixed ASCII set is the cross-host contract.

const repeatChar = (c: string, n: number): string => (n <= 0 ? '' : c.repeat(n));
// space (32) + tab/LF/VT/FF/CR (9-13) — the cross-host whitespace set.
const isWs = (c: string): boolean => {
  const n = c.charCodeAt(0);
  return c === ' ' || (n >= 9 && n <= 13);
};
const isDigit = (c: string): boolean => c >= '0' && c <= '9';
const isAsciiPunct = (c: string): boolean =>
  (c >= '!' && c <= '/') ||
  (c >= ':' && c <= '@') ||
  (c >= '[' && c <= '`') ||
  (c >= '{' && c <= '~');

// Match the F# escape set exactly: & < > " (and NOT ').
const escapeHtml = (s: string): string =>
  !s
    ? ''
    : s
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;');

const trimStartChars = (s: string, chars: string): string => {
  let i = 0;
  while (i < s.length && chars.includes(s[i]!)) i++;
  return s.slice(i);
};
const trimEndChars = (s: string, chars: string): string => {
  let j = s.length;
  while (j > 0 && chars.includes(s[j - 1]!)) j--;
  return s.slice(0, j);
};
const trimChars = (s: string, chars: string): string =>
  trimEndChars(trimStartChars(s, chars), chars);
const indexOfAny = (s: string, chars: string): number => {
  for (let i = 0; i < s.length; i++) if (chars.includes(s[i]!)) return i;
  return -1;
};

// ─── Entity decoding (common subset; the rest is DEFERRED) ────────────────────

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '©',
  reg: '®',
  trade: '™',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  deg: '°',
  plusmn: '±',
  times: '×',
  divide: '÷',
  frac12: '½',
  frac14: '¼',
  frac34: '¾',
  sup2: '²',
  sup3: '³',
  middot: '·',
  bull: '•',
  dagger: '†',
  euro: '€',
  pound: '£',
  cent: '¢',
  yen: '¥',
  sect: '§',
  para: '¶',
};

const tryDecodeEntity = (text: string, i: number): [string, number] | null => {
  const limit = Math.min(text.length, i + 36);
  let semi = -1;
  for (let k = i + 1; k < limit; k++) {
    const ch = text[k]!;
    if (ch === ';') {
      semi = k;
      break;
    }
    if (ch === '<' || ch === '\n' || ch === '\r' || isWs(ch)) return null;
  }
  if (semi < 0 || semi === i + 1) return null;
  const body = text.slice(i + 1, semi);
  if (body.startsWith('#')) {
    const isHex = body.length > 1 && (body[1] === 'x' || body[1] === 'X');
    const digits = isHex ? body.slice(2) : body.slice(1);
    if (digits === '') return null;
    let code = 0;
    let ok = true;
    for (const ch of digits) {
      const cc = ch.charCodeAt(0);
      if (isHex) {
        if (ch >= '0' && ch <= '9') code = code * 16 + (cc - 48);
        else if (ch >= 'a' && ch <= 'f') code = code * 16 + (cc - 97 + 10);
        else if (ch >= 'A' && ch <= 'F') code = code * 16 + (cc - 65 + 10);
        else ok = false;
      } else if (ch >= '0' && ch <= '9') code = code * 10 + (cc - 48);
      else ok = false;
    }
    if (!ok) return null;
    const cp = code === 0 || code > 0x10ffff ? 0xfffd : code;
    return [String.fromCodePoint(cp), semi + 1];
  }
  const s = NAMED_ENTITIES[body];
  return s !== undefined ? [s, semi + 1] : null;
};

// ─── Inline AST ───────────────────────────────────────────────────────────────

type Inline =
  | { k: 'text'; v: string }
  | { k: 'raw'; v: string }
  | { k: 'emph'; c: Inline[] }
  | { k: 'strong'; c: Inline[] }
  | { k: 'strike'; c: Inline[] }
  | { k: 'soft' }
  | { k: 'hard' };

type Refs = Map<string, [string, string | null]>;

// ASCII-only case fold (NOT String.toLowerCase) so the F#, TS, and Python hosts
// case-fold reference labels identically — the JS Unicode casing table and the
// .NET invariant-culture table disagree at edge code points, which would resolve a
// reference link on one host and not another. ASCII A–Z → a–z is the cross-host
// contract (workspace roadmap Phase 299).
const asciiLower = (ch: string): string => {
  const c = ch.charCodeAt(0);
  return c >= 65 && c <= 90 ? String.fromCharCode(c + 32) : ch;
};

const normLabel = (s: string): string => {
  let out = '';
  let inWs = false;
  for (const ch of s.trim()) {
    if (isWs(ch)) inWs = true;
    else {
      if (inWs) out += ' ';
      inWs = false;
      out += asciiLower(ch);
    }
  }
  return out;
};

/**
 * Lazy O(N) pre-computed inline index avoiding quadratic rescans across
 * backtick runs, nested brackets, inline destinations, autolinks, and titles.
 */
class InlineIndex {
  private backtickDone = false;
  private backtickRunLens = new Map<number, number>();
  private backtickMatches = new Map<number, number>();
  private bracketDone = false;
  private bracketClose: Int32Array | null = null;
  private destDone = false;
  private nextWsArr: Int32Array | null = null;
  private nextGtArr: Int32Array | null = null;
  private nextDqArr: Int32Array | null = null;
  private nextSqArr: Int32Array | null = null;
  private urlParenCloseArr: Int32Array | null = null;

  constructor(private readonly text: string) {}

  private ensureBackticks(): void {
    if (this.backtickDone) return;
    this.backtickDone = true;
    const text = this.text;
    const n = text.length;
    const runs: Array<{ start: number; len: number }> = [];
    let i = 0;
    while (i < n) {
      if (text[i] === '`') {
        let j = i;
        while (j < n && text[j] === '`') j++;
        const len = j - i;
        runs.push({ start: i, len });
        this.backtickRunLens.set(i, len);
        i = j;
      } else i++;
    }
    const nextByLen = new Map<number, number>();
    for (let k = runs.length - 1; k >= 0; k--) {
      const r = runs[k]!;
      const close = nextByLen.get(r.len);
      if (close !== undefined) this.backtickMatches.set(r.start, close);
      nextByLen.set(r.len, r.start);
    }
  }

  scanCodeSpan(i: number): { ok: true; node: Inline; next: number } | { ok: false; next: number } {
    this.ensureBackticks();
    const len = this.backtickRunLens.get(i) ?? 1;
    const closeStart = this.backtickMatches.get(i);
    if (closeStart === undefined) return { ok: false, next: i + len };
    const raw = this.text.slice(i + len, closeStart);
    let collapsed = raw.replaceAll('\r\n', ' ').replaceAll('\n', ' ').replaceAll('\r', ' ');
    if (
      collapsed.length >= 2 &&
      collapsed[0] === ' ' &&
      collapsed[collapsed.length - 1] === ' ' &&
      collapsed.trim() !== ''
    )
      collapsed = collapsed.slice(1, collapsed.length - 1);
    return {
      ok: true,
      node: { k: 'raw', v: '<code>' + escapeHtml(collapsed) + '</code>' },
      next: closeStart + len,
    };
  }

  private ensureBrackets(): void {
    if (this.bracketDone) return;
    this.bracketDone = true;
    this.ensureBackticks();
    const text = this.text;
    const n = text.length;
    const arr = new Int32Array(n).fill(-1);
    const stack: number[] = [];
    let i = 0;
    while (i < n) {
      const c = text[i];
      if (c === '\\' && i + 1 < n) i += 2;
      else if (c === '`') {
        const len = this.backtickRunLens.get(i) ?? 1;
        const closeStart = this.backtickMatches.get(i);
        i = closeStart !== undefined ? closeStart + len : i + len;
      } else if (c === '[') {
        stack.push(i);
        i++;
      } else if (c === ']') {
        const open = stack.pop();
        if (open !== undefined) arr[open] = i;
        i++;
      } else i++;
    }
    this.bracketClose = arr;
  }

  matchBracket(open0: number): number {
    this.ensureBrackets();
    return open0 >= 0 && open0 < this.text.length ? this.bracketClose![open0]! : -1;
  }

  private ensureDestArrays(): void {
    if (this.destDone) return;
    this.destDone = true;
    const text = this.text;
    const n = text.length;
    const nextWs = new Int32Array(n);
    const nextGt = new Int32Array(n);
    const nextDq = new Int32Array(n);
    const nextSq = new Int32Array(n);
    let ws = n;
    let gt = -1;
    let dq = -1;
    let sq = -1;
    for (let k = n - 1; k >= 0; k--) {
      const ch = text[k]!;
      if (ch === ' ' || ch === '\t' || ch === '\n') ws = k;
      if (ch === '>') gt = k;
      if (ch === '"') dq = k;
      if (ch === "'") sq = k;
      nextWs[k] = ws;
      nextGt[k] = gt;
      nextDq[k] = dq;
      nextSq[k] = sq;
    }
    const urlParenClose = new Int32Array(n).fill(-1);
    const waiters = new Map<number, number[]>();
    let depth = 0;
    let k = 0;
    while (k < n) {
      const ch = text[k]!;
      if (ch === ' ' || ch === '\t' || ch === '\n') {
        waiters.clear();
        depth = 0;
        k++;
        continue;
      }
      let bucket = waiters.get(depth);
      if (bucket === undefined) {
        bucket = [];
        waiters.set(depth, bucket);
      }
      bucket.push(k);
      if (ch === '(') {
        depth++;
        k++;
      } else if (ch === ')') {
        const popped = waiters.get(depth);
        if (popped !== undefined) {
          for (const pos of popped) urlParenClose[pos] = k;
          waiters.delete(depth);
        }
        depth--;
        k++;
      } else if (ch === '\\' && k + 1 < n && isAsciiPunct(text[k + 1]!)) {
        k += 2;
      } else {
        k++;
      }
    }
    this.nextWsArr = nextWs;
    this.nextGtArr = nextGt;
    this.nextDqArr = nextDq;
    this.nextSqArr = nextSq;
    this.urlParenCloseArr = urlParenClose;
  }

  nextGt(i: number): number {
    this.ensureDestArrays();
    return i >= 0 && i < this.text.length ? this.nextGtArr![i]! : -1;
  }

  scanInlineDestination(start: number): [string, string | null, number] | null {
    this.ensureDestArrays();
    const text = this.text;
    const n = text.length;
    let i = start;
    while (i < n && (text[i] === ' ' || text[i] === '\n' || text[i] === '\t')) i++;
    if (i >= n) return null;
    let url = '';
    if (text[i] === '<') {
      const close = this.nextGtArr![i]!;
      if (close < 0) return null;
      url = text.slice(i + 1, close);
      i = close + 1;
    } else {
      const directClose = this.urlParenCloseArr![i]!;
      if (directClose >= 0) {
        let buf = '';
        let p = i;
        while (p < directClose) {
          const c = text[p]!;
          if (c === '\\' && p + 1 < directClose && isAsciiPunct(text[p + 1]!)) {
            buf += text[p + 1]!;
            p += 2;
          } else {
            buf += c;
            p++;
          }
        }
        return [buf, null, directClose + 1];
      }
      const ws = this.nextWsArr![i]!;
      if (ws >= n) return null;
      let buf = '';
      let p = i;
      while (p < ws) {
        const c = text[p]!;
        if (c === '\\' && p + 1 < ws && isAsciiPunct(text[p + 1]!)) {
          buf += text[p + 1]!;
          p += 2;
        } else {
          buf += c;
          p++;
        }
      }
      url = buf;
      i = ws;
    }
    let title: string | null = null;
    let j = i;
    while (j < n && (text[j] === ' ' || text[j] === '\t' || text[j] === '\n')) j++;
    if (j < n && (text[j] === '"' || text[j] === "'")) {
      const q = text[j]!;
      const tClose =
        j + 1 < n ? (q === '"' ? this.nextDqArr![j + 1]! : this.nextSqArr![j + 1]!) : -1;
      if (tClose >= 0) {
        title = text.slice(j + 1, tClose);
        i = tClose + 1;
        while (i < n && (text[i] === ' ' || text[i] === '\t' || text[i] === '\n')) i++;
      }
    }
    if (i < n && text[i] === ')') return [url, title, i + 1];
    return null;
  }
}

const isSchemeChar = (c: string): boolean =>
  (c >= 'a' && c <= 'z') ||
  (c >= 'A' && c <= 'Z') ||
  (c >= '0' && c <= '9') ||
  c === '+' ||
  c === '.' ||
  c === '-';

const scanAutolink = (
  idx: InlineIndex,
  policy: EgressPolicy,
  text: string,
  i: number,
): [Inline, number] | null => {
  const close = idx.nextGt(i + 1);
  if (close < 0) return null;
  const body = text.slice(i + 1, close);
  if (body === '' || body.includes(' ') || body.includes('<')) return null;
  const colon = body.indexOf(':');
  const looksUri =
    colon >= 2 &&
    colon <= 32 &&
    [...body.slice(0, colon)].every(isSchemeChar) &&
    ((body[0]! >= 'a' && body[0]! <= 'z') || (body[0]! >= 'A' && body[0]! <= 'Z'));
  const looksEmail =
    !looksUri && body.includes('@') && !body.includes(':') && body.indexOf('@') > 0;
  if (looksUri) {
    const [safe, markers] = markdownDestination(policy, 'hyperlink', body);
    return [
      {
        k: 'raw',
        v:
          '<a href="' +
          escapeHtml(safe) +
          '"' +
          egressAttrs(markers) +
          '>' +
          escapeHtml(body) +
          '</a>',
      },
      close + 1,
    ];
  }
  if (looksEmail) {
    // An email autolink has no URL of its own — the `mailto:` is the
    // renderer's, so the policy is asked about the destination the renderer is
    // about to emit. On acceptance the ORIGINAL bytes are emitted rather than
    // the normalised form, so a permissive render is unchanged to the byte.
    const verdict = checkDestination(policy, 'hyperlink', 'mailto:' + body);
    if (verdict.kind === 'allowed')
      return [
        { k: 'raw', v: '<a href="mailto:' + escapeHtml(body) + '">' + escapeHtml(body) + '</a>' },
        close + 1,
      ];
    const marker = egressRefusalMarker(verdict);
    return [
      {
        k: 'raw',
        v:
          '<a href="' +
          escapeHtml(egressRefusalUrl) +
          '"' +
          egressAttrs(marker === undefined ? [] : [marker]) +
          '>' +
          escapeHtml(body) +
          '</a>',
      },
      close + 1,
    ];
  }
  return null;
};

type RenderInlinesFrame =
  | { readonly t: 'nodes'; readonly list: Inline[]; idx: number }
  | { readonly t: 'close'; readonly tag: string };

function renderInlines(nodes: Inline[]): string {
  const parts: string[] = [];
  const stack: RenderInlinesFrame[] = [{ t: 'nodes', list: nodes, idx: 0 }];
  while (stack.length > 0) {
    const top = stack[stack.length - 1]!;
    if (top.t === 'close') {
      stack.pop();
      parts.push(top.tag);
      continue;
    }
    if (top.idx >= top.list.length) {
      stack.pop();
      continue;
    }
    const node = top.list[top.idx++]!;
    switch (node.k) {
      case 'text':
        parts.push(escapeHtml(node.v));
        break;
      case 'raw':
        parts.push(node.v);
        break;
      case 'emph':
        parts.push('<em>');
        stack.push({ t: 'close', tag: '</em>' });
        stack.push({ t: 'nodes', list: node.c, idx: 0 });
        break;
      case 'strong':
        parts.push('<strong>');
        stack.push({ t: 'close', tag: '</strong>' });
        stack.push({ t: 'nodes', list: node.c, idx: 0 });
        break;
      case 'strike':
        parts.push('<del>');
        stack.push({ t: 'close', tag: '</del>' });
        stack.push({ t: 'nodes', list: node.c, idx: 0 });
        break;
      case 'soft':
        parts.push('\n');
        break;
      case 'hard':
        parts.push('<br />\n');
        break;
    }
  }
  return parts.join('');
}

function plainText(nodes: Inline[]): string {
  const parts: string[] = [];
  const stack: Array<{ list: Inline[]; idx: number }> = [{ list: nodes, idx: 0 }];
  while (stack.length > 0) {
    const top = stack[stack.length - 1]!;
    if (top.idx >= top.list.length) {
      stack.pop();
      continue;
    }
    const node = top.list[top.idx++]!;
    if (node.k === 'text') parts.push(node.v);
    else if (node.k === 'emph' || node.k === 'strong' || node.k === 'strike')
      stack.push({ list: node.c, idx: 0 });
    else if (node.k === 'soft' || node.k === 'hard') parts.push(' ');
  }
  return parts.join('');
}

const scanBareAutolink = (
  policy: EgressPolicy,
  text: string,
  i: number,
): [Inline, number] | null => {
  const n = text.length;
  const starts = (p: string): boolean => text.slice(i, i + p.length) === p;
  if (!starts('https://') && !starts('http://') && !starts('www.')) return null;
  let j = i;
  while (j < n && !isWs(text[j]!) && text[j] !== '<') j++;
  while (j > i && '.,;:!?)"\''.includes(text[j - 1]!)) j--;
  if (j <= i + 4) return null;
  const raw = text.slice(i, j);
  const href = raw.startsWith('www.') ? 'http://' + raw : raw;
  const [safe, markers] = markdownDestination(policy, 'hyperlink', href);
  return [
    {
      k: 'raw',
      v:
        '<a href="' +
        escapeHtml(safe) +
        '"' +
        egressAttrs(markers) +
        '>' +
        escapeHtml(raw) +
        '</a>',
    },
    j,
  ];
};

type Tok =
  | { kind: 'node'; node: Inline }
  | {
      kind: 'delim';
      ch: string;
      count: number;
      canOpen: boolean;
      canClose: boolean;
      active: boolean;
    };

/**
 * Phase 2591 (WIRE_FORMAT.md §3.6.32) — one figure a text cites, its label already resolved
 * to a string.
 */
export interface Citation {
  readonly name: string;
  readonly reference: string;
  readonly label?: string | undefined;
}

/**
 * The span a cited figure draws, in the line of text. The label is visually hidden by the
 * reference stylesheet, so it reaches a screen reader without being printed in the sentence.
 */
const citedSpan = (citation: Citation, titleAttr: string, inner: string): string =>
  '<span class="fuaran-cited" data-fact="' +
  escapeHtml(citation.reference) +
  '"' +
  titleAttr +
  '>' +
  (citation.label
    ? '<span class="fuaran-cited-label">' + escapeHtml(citation.label) + ' </span>'
    : '') +
  inner +
  '</span>';

function tokenize(
  depth: number,
  refs: Refs,
  policy: EgressPolicy,
  citations: readonly Citation[],
  text: string,
): Tok[] {
  const toks: Tok[] = [];
  const n = text.length;
  const idx = new InlineIndex(text);
  const hasRefs = refs.size > 0;
  let i = 0;
  let pending = '';

  const flush = (): void => {
    if (pending !== '') {
      toks.push({ kind: 'node', node: { k: 'text', v: pending } });
      pending = '';
    }
  };
  const prevChar = (): string => (i === 0 ? ' ' : text[i - 1]!);

  const makeImage = (labelText: string, url: string, titleOpt: string | null): void => {
    flush();
    const alt = plainText(parseInlinesAt(depth + 1, refs, policy, citations, labelText));
    const [safe, markers] = markdownDestination(policy, 'media', url);
    const titleAttr = titleOpt !== null ? ' title="' + escapeHtml(titleOpt) + '"' : '';
    toks.push({
      kind: 'node',
      node: {
        k: 'raw',
        v:
          '<img src="' +
          escapeHtml(safe) +
          '" alt="' +
          escapeHtml(alt) +
          '"' +
          titleAttr +
          egressAttrs(markers) +
          ' />',
      },
    });
  };
  const makeLink = (labelText: string, url: string, titleOpt: string | null): void => {
    flush();
    const inner = renderInlines(parseInlinesAt(depth + 1, refs, policy, citations, labelText));
    const titleAttr = titleOpt !== null ? ' title="' + escapeHtml(titleOpt) + '"' : '';
    const citation = citations.find((c) => 'cite:' + c.name === url);
    if (citation !== undefined) {
      toks.push({ kind: 'node', node: { k: 'raw', v: citedSpan(citation, titleAttr, inner) } });
      return;
    }
    const [safe, markers] = markdownDestination(policy, 'hyperlink', url);
    toks.push({
      kind: 'node',
      node: {
        k: 'raw',
        v:
          '<a href="' +
          escapeHtml(safe) +
          '"' +
          titleAttr +
          egressAttrs(markers) +
          '>' +
          inner +
          '</a>',
      },
    });
  };

  while (i < n) {
    const c = text[i];
    if (c === '\\' && i + 1 < n && text[i + 1] === '\n') {
      flush();
      toks.push({ kind: 'node', node: { k: 'hard' } });
      i += 2;
    } else if (c === '\\' && i + 1 < n && isAsciiPunct(text[i + 1]!)) {
      pending += text[i + 1];
      i += 2;
    } else if (c === '`') {
      const cs = idx.scanCodeSpan(i);
      if (cs.ok) {
        flush();
        toks.push({ kind: 'node', node: cs.node });
        i = cs.next;
      } else {
        pending += repeatChar('`', cs.next - i);
        i = cs.next;
      }
    } else if (c === '&') {
      const ent = tryDecodeEntity(text, i);
      if (ent) {
        pending += ent[0];
        i = ent[1];
      } else {
        pending += c;
        i++;
      }
    } else if (c === '<' && depth < MAX_MARKDOWN_DEPTH) {
      const al = scanAutolink(idx, policy, text, i);
      if (al) {
        flush();
        toks.push({ kind: 'node', node: al[0] });
        i = al[1];
      } else {
        pending += c;
        i++;
      }
    } else if (c === '!' && depth < MAX_MARKDOWN_DEPTH && i + 1 < n && text[i + 1] === '[') {
      const close = idx.matchBracket(i + 1);
      if (close === -1) {
        pending += c;
        i++;
      } else if (close + 1 < n && text[close + 1] === '(') {
        const dest = idx.scanInlineDestination(close + 2);
        if (dest) {
          makeImage(text.slice(i + 2, close), dest[0], dest[1]);
          i = dest[2];
        } else {
          pending += c;
          i++;
        }
      } else if (hasRefs) {
        const labelText = text.slice(i + 2, close);
        let refLabel = labelText;
        let consumedTo = close + 1;
        if (close + 1 < n && text[close + 1] === '[') {
          const r2 = idx.matchBracket(close + 1);
          if (r2 > 0) {
            const inner = text.slice(close + 2, r2);
            refLabel = inner.trim() === '' ? labelText : inner;
            consumedTo = r2 + 1;
          }
        }
        const found = refs.get(normLabel(refLabel));
        if (found !== undefined) {
          makeImage(labelText, found[0], found[1]);
          i = consumedTo;
        } else {
          pending += c;
          i++;
        }
      } else {
        pending += c;
        i++;
      }
    } else if (c === '[' && depth < MAX_MARKDOWN_DEPTH) {
      const close = idx.matchBracket(i);
      if (close === -1) {
        pending += c;
        i++;
      } else if (close + 1 < n && text[close + 1] === '(') {
        const dest = idx.scanInlineDestination(close + 2);
        if (dest) {
          makeLink(text.slice(i + 1, close), dest[0], dest[1]);
          i = dest[2];
        } else {
          pending += c;
          i++;
        }
      } else if (hasRefs) {
        const labelText = text.slice(i + 1, close);
        let refLabel = labelText;
        let consumedTo = close + 1;
        if (close + 1 < n && text[close + 1] === '[') {
          const r2 = idx.matchBracket(close + 1);
          if (r2 > 0) {
            const inner = text.slice(close + 2, r2);
            refLabel = inner.trim() === '' ? labelText : inner;
            consumedTo = r2 + 1;
          }
        }
        const found = refs.get(normLabel(refLabel));
        if (found !== undefined) {
          makeLink(labelText, found[0], found[1]);
          i = consumedTo;
        } else {
          pending += c;
          i++;
        }
      } else {
        pending += c;
        i++;
      }
    } else if (c === '*' || c === '_' || c === '~') {
      let j = i;
      while (j < n && text[j] === c) j++;
      const runLen = j - i;
      const before = prevChar();
      const after = j < n ? text[j]! : ' ';
      const beforeWs = isWs(before);
      const afterWs = isWs(after);
      const beforePunct = isAsciiPunct(before);
      const afterPunct = isAsciiPunct(after);
      const leftFlank = !afterWs && (!afterPunct || beforeWs || beforePunct);
      const rightFlank = !beforeWs && (!beforePunct || afterWs || afterPunct);
      let canOpen: boolean;
      let canClose: boolean;
      if (c === '_') {
        canOpen = leftFlank && (!rightFlank || beforePunct);
        canClose = rightFlank && (!leftFlank || afterPunct);
      } else {
        canOpen = leftFlank;
        canClose = rightFlank;
      }
      flush();
      if (c === '~' && runLen !== 2) {
        toks.push({ kind: 'node', node: { k: 'text', v: repeatChar(c, runLen) } });
      } else {
        toks.push({ kind: 'delim', ch: c, count: runLen, canOpen, canClose, active: true });
      }
      i = j;
    } else if (c === '\n') {
      const s = pending;
      const trimmedEnd = trimEndChars(s, ' ');
      const hard = s.length - trimmedEnd.length >= 2;
      pending = trimmedEnd;
      flush();
      toks.push({ kind: 'node', node: hard ? { k: 'hard' } : { k: 'soft' } });
      i++;
    } else if (
      depth < MAX_MARKDOWN_DEPTH &&
      (c === 'h' || c === 'w') &&
      (i === 0 || isWs(prevChar()) || '(*_~'.includes(prevChar()))
    ) {
      const ba = scanBareAutolink(policy, text, i);
      if (ba) {
        flush();
        toks.push({ kind: 'node', node: ba[0] });
        i = ba[1];
      } else {
        pending += c;
        i++;
      }
    } else {
      pending += c;
      i++;
    }
  }
  flush();
  return toks;
}

interface EmphNode {
  inline: Inline | null;
  delim: { ch: string; count: number; canOpen: boolean; canClose: boolean; active: boolean } | null;
  prev: number;
  next: number;
  dPrev: number;
  dNext: number;
}

function processEmphasis(toks: Tok[]): Inline[] {
  if (toks.length === 0) return [];
  const nodes: EmphNode[] = [];
  let head = -1;
  let tail = -1;
  let dHead = -1;
  let dTail = -1;
  for (const tok of toks) {
    const idx = nodes.length;
    const nd: EmphNode =
      tok.kind === 'node'
        ? { inline: tok.node, delim: null, prev: tail, next: -1, dPrev: -1, dNext: -1 }
        : {
            inline: null,
            delim: {
              ch: tok.ch,
              count: tok.count,
              canOpen: tok.canOpen,
              canClose: tok.canClose,
              active: tok.active,
            },
            prev: tail,
            next: -1,
            dPrev: dTail,
            dNext: -1,
          };
    nodes.push(nd);
    if (tail >= 0) nodes[tail]!.next = idx;
    else head = idx;
    tail = idx;
    if (nd.delim !== null) {
      if (dTail >= 0) nodes[dTail]!.dNext = idx;
      else dHead = idx;
      dTail = idx;
    }
  }
  const unlinkDelim = (i: number): void => {
    const nd = nodes[i]!;
    if (nd.dPrev >= 0) nodes[nd.dPrev]!.dNext = nd.dNext;
    else if (dHead === i) dHead = nd.dNext;
    if (nd.dNext >= 0) nodes[nd.dNext]!.dPrev = nd.dPrev;
    else if (dTail === i) dTail = nd.dPrev;
    nd.delim = null;
  };
  const unlinkNode = (i: number): void => {
    const nd = nodes[i]!;
    if (nd.prev >= 0) nodes[nd.prev]!.next = nd.next;
    else if (head === i) head = nd.next;
    if (nd.next >= 0) nodes[nd.next]!.prev = nd.prev;
    else if (tail === i) tail = nd.prev;
    if (nd.delim !== null) unlinkDelim(i);
  };
  const bottomBucket = (ch: string, canOpen: boolean, len: number): number => {
    const charSlot = ch === '*' ? 0 : ch === '_' ? 1 : 2;
    return charSlot * 6 + (canOpen ? 3 : 0) + (len % 3);
  };
  const openersBottom = new Int32Array(18).fill(-1);
  let cur = dHead;
  while (cur >= 0) {
    const cd = nodes[cur]!.delim;
    if (cd === null || !cd.canClose || !cd.active || cd.count <= 0) {
      cur = nodes[cur]!.dNext;
      continue;
    }
    const bucket = bottomBucket(cd.ch, cd.canOpen, cd.count);
    const floor = openersBottom[bucket]!;
    let op = nodes[cur]!.dPrev;
    let found = -1;
    while (op >= 0 && op !== floor && found < 0) {
      const od = nodes[op]!.delim;
      if (od !== null && od.ch === cd.ch && od.canOpen && od.active && od.count > 0) {
        const sumOk =
          (od.canClose || cd.canOpen) && cd.ch !== '~'
            ? (od.count + cd.count) % 3 !== 0 || (od.count % 3 === 0 && cd.count % 3 === 0)
            : true;
        if (sumOk) found = op;
        else op = nodes[op]!.dPrev;
      } else op = nodes[op]!.dPrev;
    }
    if (found < 0) {
      openersBottom[bucket] = nodes[cur]!.dPrev;
      const nextCur = nodes[cur]!.dNext;
      if (!cd.canOpen) {
        nodes[cur]!.inline = { k: 'text', v: repeatChar(cd.ch, cd.count) };
        unlinkDelim(cur);
      }
      cur = nextCur;
      continue;
    }
    const od = nodes[found]!.delim!;
    const useCount = cd.ch === '~' ? 2 : od.count >= 2 && cd.count >= 2 ? 2 : 1;
    const inner: Inline[] = [];
    let scan = nodes[found]!.next;
    while (scan >= 0 && scan !== cur) {
      const nxt = nodes[scan]!.next;
      const sn = nodes[scan]!;
      if (sn.inline !== null) inner.push(sn.inline);
      else if (sn.delim !== null && sn.delim.count > 0)
        inner.push({ k: 'text', v: repeatChar(sn.delim.ch, sn.delim.count) });
      unlinkNode(scan);
      scan = nxt;
    }
    const wrapped: Inline =
      cd.ch === '~'
        ? { k: 'strike', c: inner }
        : useCount === 2
          ? { k: 'strong', c: inner }
          : { k: 'emph', c: inner };
    const wrapIdx = nodes.length;
    const beforeCur = nodes[cur]!.prev;
    const wrapNode: EmphNode = {
      inline: wrapped,
      delim: null,
      prev: beforeCur,
      next: cur,
      dPrev: -1,
      dNext: -1,
    };
    nodes.push(wrapNode);
    if (beforeCur >= 0) nodes[beforeCur]!.next = wrapIdx;
    else head = wrapIdx;
    nodes[cur]!.prev = wrapIdx;
    od.count -= useCount;
    cd.count -= useCount;
    if (od.count <= 0) {
      unlinkNode(found);
    }
    if (cd.count <= 0) {
      const nextCur = nodes[cur]!.dNext;
      unlinkNode(cur);
      cur = nextCur;
    }
  }
  const result: Inline[] = [];
  let p = head;
  while (p >= 0) {
    const nd = nodes[p]!;
    if (nd.inline !== null) result.push(nd.inline);
    else if (nd.delim !== null && nd.delim.count > 0)
      result.push({ k: 'text', v: repeatChar(nd.delim.ch, nd.delim.count) });
    p = nd.next;
  }
  return result;
}

function parseInlinesAt(
  depth: number,
  refs: Refs,
  policy: EgressPolicy,
  citations: readonly Citation[],
  text: string,
): Inline[] {
  return processEmphasis(tokenize(depth, refs, policy, citations, text));
}

function parseInlines(
  refs: Refs,
  policy: EgressPolicy,
  citations: readonly Citation[],
  text: string,
): Inline[] {
  return parseInlinesAt(0, refs, policy, citations, text);
}

const renderInline = (
  refs: Refs,
  policy: EgressPolicy,
  citations: readonly Citation[],
  text: string,
): string => renderInlines(parseInlines(refs, policy, citations, text));

// ─── Block parsing ─────────────────────────────────────────────────────────

interface ListItem {
  task: boolean | null;
  blocks: Block[];
}
type Block =
  | { t: 'heading'; level: number; text: string }
  | { t: 'paragraph'; text: string }
  | { t: 'hr' }
  | { t: 'fenced'; lang: string; content: string }
  | { t: 'indented'; content: string }
  | { t: 'blockquote'; blocks: Block[] }
  | { t: 'bullet'; tight: boolean; items: ListItem[] }
  | { t: 'ordered'; start: number; tight: boolean; items: ListItem[] }
  | { t: 'table'; headers: string[]; aligns: string[]; rows: string[][] };

const leadingIndent = (s: string): number => {
  let n = 0;
  let i = 0;
  while (i < s.length) {
    if (s[i] === ' ') {
      n++;
      i++;
    } else if (s[i] === '\t') {
      n += 4 - (n % 4);
      i++;
    } else break;
  }
  return n;
};
const isBlank = (s: string): boolean => s.trim() === '';
const isThematicBreak = (line: string): boolean => {
  const t = line.trim().replaceAll(' ', '').replaceAll('\t', '');
  return (
    t.length >= 3 &&
    ([...t].every((c) => c === '-') ||
      [...t].every((c) => c === '*') ||
      [...t].every((c) => c === '_'))
  );
};

const tryAtxHeading = (line: string): [number, string] | null => {
  if (leadingIndent(line) >= 4) return null;
  const t = trimStartChars(line, ' ');
  let lvl = 0;
  while (lvl < t.length && lvl < 7 && t[lvl] === '#') lvl++;
  if (lvl === 0 || lvl > 6) return null;
  if (lvl < t.length && t[lvl] !== ' ' && t[lvl] !== '\t') return null;
  const body = t.slice(lvl).trim();
  const stripped = trimEndChars(trimEndChars(body, '#'), ' \t');
  const final = body !== '' && [...body].every((c) => c === '#') ? '' : stripped;
  return [lvl, final];
};

const parseAlignRow = (line: string): string[] | null => {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return null;
  const body = trimChars(trimmed, '|');
  const cells = body.split('|').map((s) => s.trim());
  if (cells.length === 0) return null;
  const aligns: string[] = [];
  for (const core of cells) {
    if (core === '') return null;
    const left = core.startsWith(':');
    const right = core.endsWith(':');
    const dashes = trimChars(core, ':');
    if (dashes === '' || ![...dashes].every((c) => c === '-')) return null;
    aligns.push(left && right ? 'center' : left ? 'left' : right ? 'right' : 'none');
  }
  return aligns;
};

const splitTableRow = (line: string): string[] => {
  const t = line.trim();
  const body = t.startsWith('|') ? t.slice(1) : t;
  const body2 = body.endsWith('|') && !body.endsWith('\\|') ? body.slice(0, body.length - 1) : body;
  const cells: string[] = [];
  let buf = '';
  let i = 0;
  while (i < body2.length) {
    const c = body2[i];
    if (c === '\\' && i + 1 < body2.length && body2[i + 1] === '|') {
      buf += '|';
      i += 2;
    } else if (c === '|') {
      cells.push(buf.trim());
      buf = '';
      i++;
    } else {
      buf += c;
      i++;
    }
  }
  cells.push(buf.trim());
  return cells;
};

const splitWs = (s: string): string[] => {
  const idx = indexOfAny(s, ' \t');
  return idx < 0 ? [s] : [s.slice(0, idx), s.slice(idx + 1)];
};

const extractRefDefs = (lines: string[]): [Refs, string[]] => {
  const refs: Refs = new Map();
  const kept: string[] = [];
  for (const line of lines) {
    const t = line.trim();
    let handled = false;
    if (t.startsWith('[') && leadingIndent(line) < 4) {
      const close = t.indexOf(']');
      if (close > 1 && close + 1 < t.length && t[close + 1] === ':') {
        const label = t.slice(1, close);
        const rest = t.slice(close + 2).trim();
        if (rest !== '' && !label.includes(']')) {
          const spaceIdx = indexOfAny(rest, ' \t');
          const url = spaceIdx < 0 ? rest : rest.slice(0, spaceIdx);
          const titlePart = spaceIdx < 0 ? '' : rest.slice(spaceIdx).trim();
          const urlClean =
            url.startsWith('<') && url.endsWith('>') ? url.slice(1, url.length - 1) : url;
          let title: string | null = null;
          if (titlePart.length >= 2 && (titlePart[0] === '"' || titlePart[0] === "'")) {
            const q = titlePart[0];
            const tc = titlePart.indexOf(q, 1);
            if (tc > 0) title = titlePart.slice(1, tc);
          }
          refs.set(normLabel(label), [urlClean, title]);
          handled = true;
        }
      }
    }
    if (!handled) kept.push(line);
  }
  return [refs, kept];
};

const isListMarker = (s: string): boolean => {
  if (s === '') return false;
  if ('-*+'.includes(s[0]!) && s.length >= 2 && (s[1] === ' ' || s[1] === '\t')) return true;
  let k = 0;
  while (k < s.length && k < 9 && isDigit(s[k]!)) k++;
  return (
    k > 0 &&
    k + 1 < s.length &&
    (s[k] === '.' || s[k] === ')') &&
    (s[k + 1] === ' ' || s[k + 1] === '\t')
  );
};

function parseBlocks(depth: number, lines: string[]): Block[] {
  const blocks: Block[] = [];
  const n = lines.length;
  let i = 0;
  while (i < n) {
    const line = lines[i]!;
    if (isBlank(line)) {
      i++;
      continue;
    }
    if (isThematicBreak(line) && tryAtxHeading(line) === null) {
      blocks.push({ t: 'hr' });
      i++;
      continue;
    }
    const atx = tryAtxHeading(line);
    if (atx !== null) {
      blocks.push({ t: 'heading', level: atx[0], text: atx[1] });
      i++;
      continue;
    }
    const indent = leadingIndent(line);
    const trimmedStart = trimStartChars(line, ' \t');
    if (trimmedStart.startsWith('```') || trimmedStart.startsWith('~~~')) {
      const fence = trimmedStart.startsWith('```') ? '```' : '~~~';
      const info = trimmedStart.slice(3).trim();
      const lang = info === '' ? '' : splitWs(info)[0]!;
      const content: string[] = [];
      let j = i + 1;
      let closed = false;
      while (j < n && !closed) {
        const ln = lines[j]!;
        if (
          trimStartChars(ln, ' \t').startsWith(fence) &&
          trimEndChars(ln.trim(), fence[0]!) === ''
        ) {
          closed = true;
          j++;
        } else {
          content.push(ln);
          j++;
        }
      }
      blocks.push({ t: 'fenced', lang, content: content.join('\n') });
      i = j;
    } else if (indent >= 4) {
      const content: string[] = [];
      let j = i;
      while (j < n && (leadingIndent(lines[j]!) >= 4 || isBlank(lines[j]!))) {
        const ln = lines[j]!;
        content.push(isBlank(ln) ? '' : ln.slice(Math.min(4, ln.length)));
        j++;
      }
      while (content.length > 0 && content[content.length - 1] === '') content.pop();
      blocks.push({ t: 'indented', content: content.join('\n') });
      i = j;
    } else if (depth < MAX_MARKDOWN_DEPTH && trimmedStart.startsWith('>')) {
      const inner: string[] = [];
      let j = i;
      while (j < n && trimStartChars(lines[j]!, ' \t').startsWith('>')) {
        const ln = trimStartChars(lines[j]!, ' \t').slice(1);
        inner.push(ln.startsWith(' ') ? ln.slice(1) : ln);
        j++;
      }
      blocks.push({ t: 'blockquote', blocks: parseBlocks(depth + 1, inner) });
      i = j;
    } else if (
      line.includes('|') &&
      i + 1 < n &&
      parseAlignRow(lines[i + 1]!) !== null &&
      parseAlignRow(lines[i + 1]!)!.length === splitTableRow(line).length
    ) {
      const headers = splitTableRow(line);
      const aligns = parseAlignRow(lines[i + 1]!)!;
      const rows: string[][] = [];
      let j = i + 2;
      while (j < n && !isBlank(lines[j]!) && lines[j]!.includes('|')) {
        rows.push(splitTableRow(lines[j]!));
        j++;
      }
      blocks.push({ t: 'table', headers, aligns, rows });
      i = j;
    } else if (depth < MAX_MARKDOWN_DEPTH && isListMarker(trimmedStart)) {
      const [listBlock, nxt] = parseList(depth, lines, i);
      blocks.push(listBlock);
      i = nxt;
    } else {
      const para: string[] = [];
      let j = i;
      let stop = false;
      let setext = 0;
      while (j < n && !stop) {
        const ln = lines[j]!;
        if (isBlank(ln)) stop = true;
        else if (
          j > i &&
          leadingIndent(ln) < 4 &&
          ln.trim() !== '' &&
          ([...ln.trim()].every((c) => c === '=') || [...ln.trim()].every((c) => c === '-'))
        ) {
          setext = ln.trim()[0] === '=' ? 1 : 2;
          stop = true;
          j++;
        } else if (
          j > i &&
          (isThematicBreak(ln) ||
            tryAtxHeading(ln) !== null ||
            (depth < MAX_MARKDOWN_DEPTH &&
              (trimStartChars(ln, ' ').startsWith('>') || isListMarker(trimStartChars(ln, ' \t')))))
        ) {
          stop = true;
        } else {
          para.push(trimStartChars(ln, ' \t'));
          j++;
        }
      }
      const text = trimEndChars(para.join('\n'), ' \t\n');
      if (setext > 0 && text !== '') blocks.push({ t: 'heading', level: setext, text });
      else if (text !== '') blocks.push({ t: 'paragraph', text });
      i = j;
    }
  }
  return blocks;
}

function parseList(depth: number, lines: string[], start: number): [Block, number] {
  const n = lines.length;
  const first = trimStartChars(lines[start]!, ' \t');
  const ordered = isDigit(first[0]!);
  let startNum = 1;
  if (ordered) {
    let k = 0;
    while (k < first.length && isDigit(first[k]!)) k++;
    const parsed = parseInt(first.slice(0, k), 10);
    startNum = Number.isNaN(parsed) ? 1 : parsed;
  }
  const markerWidth = (s: string): number => {
    if (!ordered) return 2;
    let k = 0;
    while (k < s.length && isDigit(s[k]!)) k++;
    return k + 2;
  };
  const items: ListItem[] = [];
  let i = start;
  let tight = true;
  let sawBlankBetween = false;
  let go = true;
  while (go && i < n) {
    const raw = lines[i]!;
    const trimmed = trimStartChars(raw, ' \t');
    const baseIndent = leadingIndent(raw);
    if (isBlank(raw)) {
      sawBlankBetween = true;
      i++;
    } else if (isListMarker(trimmed) && ordered === isDigit(trimmed[0]!) && baseIndent < 4) {
      if (sawBlankBetween && items.length > 0) tight = false;
      sawBlankBetween = false;
      const contentOffset = baseIndent + markerWidth(trimmed);
      const mw = markerWidth(trimmed);
      const afterMarker = trimmed.length > mw ? trimmed.slice(mw) : '';
      let task: boolean | null;
      let firstContent: string;
      if (afterMarker.startsWith('[ ]')) {
        task = false;
        firstContent = trimStartChars(afterMarker.slice(3), ' ');
      } else if (afterMarker.startsWith('[x]') || afterMarker.startsWith('[X]')) {
        task = true;
        firstContent = trimStartChars(afterMarker.slice(3), ' ');
      } else {
        task = null;
        firstContent = afterMarker;
      }
      const itemLines: string[] = [firstContent];
      i++;
      let inItem = true;
      while (inItem && i < n) {
        const ln = lines[i]!;
        if (isBlank(ln)) {
          itemLines.push('');
          i++;
        } else if (leadingIndent(ln) >= contentOffset) {
          itemLines.push(ln.slice(Math.min(contentOffset, ln.length)));
          i++;
        } else if (isListMarker(trimStartChars(ln, ' \t')) && leadingIndent(ln) < 4) {
          inItem = false;
        } else if (leadingIndent(ln) > 0 && !isListMarker(trimStartChars(ln, ' \t'))) {
          itemLines.push(ln.trim());
          i++;
        } else {
          inItem = false;
        }
      }
      while (itemLines.length > 0 && itemLines[itemLines.length - 1] === '') {
        itemLines.pop();
        sawBlankBetween = true;
      }
      if (itemLines.some((ln) => ln === '')) tight = false;
      items.push({ task, blocks: parseBlocks(depth + 1, itemLines) });
    } else {
      go = false;
    }
  }
  const block: Block = ordered
    ? { t: 'ordered', start: startNum, tight, items }
    : { t: 'bullet', tight, items };
  return [block, i];
}

// ─── Block rendering ────────────────────────────────────────────────────────

const alignAttr = (a: string): string =>
  a === 'left'
    ? ' align="left"'
    : a === 'center'
      ? ' align="center"'
      : a === 'right'
        ? ' align="right"'
        : '';

function renderBlocks(
  refs: Refs,
  policy: EgressPolicy,
  citations: readonly Citation[],
  blocks: Block[],
): string {
  let out = '';
  for (const b of blocks) out += renderBlock(refs, policy, citations, b);
  return out;
}

function renderBlock(
  refs: Refs,
  policy: EgressPolicy,
  citations: readonly Citation[],
  b: Block,
): string {
  switch (b.t) {
    case 'hr':
      return '<hr />\n';
    case 'heading':
      return (
        '<h' +
        b.level +
        '>' +
        renderInline(refs, policy, citations, b.text) +
        '</h' +
        b.level +
        '>\n'
      );
    case 'paragraph':
      return '<p>' + renderInline(refs, policy, citations, b.text) + '</p>\n';
    case 'fenced': {
      const cls = b.lang === '' ? '' : ' class="language-' + escapeHtml(b.lang) + '"';
      return '<pre><code' + cls + '>' + escapeHtml(b.content) + '\n</code></pre>\n';
    }
    case 'indented':
      return '<pre><code>' + escapeHtml(b.content) + '\n</code></pre>\n';
    case 'blockquote':
      return '<blockquote>\n' + renderBlocks(refs, policy, citations, b.blocks) + '</blockquote>\n';
    case 'table': {
      let out = '<table class="fuaran-table"><thead><tr>';
      b.headers.forEach((h, idx) => {
        const a = idx < b.aligns.length ? b.aligns[idx]! : 'none';
        out +=
          '<th class="fuaran-table-header"' +
          alignAttr(a) +
          '>' +
          renderInline(refs, policy, citations, h) +
          '</th>';
      });
      out += '</tr></thead><tbody>';
      for (const row of b.rows) {
        out += '<tr class="fuaran-table-row">';
        for (let idx = 0; idx < b.headers.length; idx++) {
          const cell = idx < row.length ? row[idx]! : '';
          const a = idx < b.aligns.length ? b.aligns[idx]! : 'none';
          out +=
            '<td class="fuaran-table-cell"' +
            alignAttr(a) +
            '>' +
            renderInline(refs, policy, citations, cell) +
            '</td>';
        }
        out += '</tr>';
      }
      out += '</tbody></table>\n';
      return out;
    }
    case 'bullet':
      return '<ul>\n' + renderItems(refs, policy, citations, b.tight, b.items) + '</ul>\n';
    case 'ordered': {
      const startAttr = b.start === 1 ? '' : ' start="' + b.start + '"';
      return (
        '<ol' +
        startAttr +
        '>\n' +
        renderItems(refs, policy, citations, b.tight, b.items) +
        '</ol>\n'
      );
    }
  }
}

function renderItems(
  refs: Refs,
  policy: EgressPolicy,
  citations: readonly Citation[],
  tight: boolean,
  items: ListItem[],
): string {
  let out = '';
  for (const item of items) {
    let checkbox: string;
    if (item.task === null) checkbox = '';
    else if (item.task === false)
      checkbox = '<input class="fuaran-task-checkbox" disabled="" type="checkbox" /> ';
    else
      checkbox = '<input class="fuaran-task-checkbox" checked="" disabled="" type="checkbox" /> ';
    const liClass = item.task !== null ? ' class="fuaran-task-item"' : '';
    if (tight) {
      let inner = '';
      for (const blk of item.blocks) {
        if (blk.t === 'paragraph') inner += renderInline(refs, policy, citations, blk.text);
        else inner += '\n' + renderBlock(refs, policy, citations, blk);
      }
      out += '<li' + liClass + '>' + checkbox + inner + '</li>\n';
    } else {
      out +=
        '<li' +
        liClass +
        '>\n' +
        checkbox +
        renderBlocks(refs, policy, citations, item.blocks) +
        '</li>\n';
    }
  }
  return out;
}

// ─── Streaming-tail stabilisation (WIRE_FORMAT §14.2, Phase 3349) ────────────

/**
 * Render-time policy controlling whether `Markdown` nodes stabilise incomplete
 * trailing blocks while streaming (WIRE_FORMAT §14.2). Default is `'Off'`,
 * leaving non-streaming renders byte-identical to `toHtmlCited`.
 */
export type MarkdownStreamingPolicy =
  | 'Off'
  | 'Always'
  | { readonly activeNodes: ReadonlySet<string> };

/** Whether `nodeId` is currently open for streaming-tail stabilisation. */
export const isMarkdownStreaming = (
  policy: MarkdownStreamingPolicy | undefined,
  nodeId: string,
): boolean => {
  if (policy === undefined || policy === 'Off') return false;
  if (policy === 'Always') return true;
  return policy.activeNodes.has(nodeId);
};

/** Mark `nodeId` as having an open text stream (e.g. on `TreeOp.AppendText`). */
export const markMarkdownStreaming = (
  policy: MarkdownStreamingPolicy | undefined,
  nodeId: string,
): MarkdownStreamingPolicy => {
  if (policy === 'Always') return 'Always';
  const next = new Set<string>(policy !== undefined && policy !== 'Off' ? policy.activeNodes : []);
  next.add(nodeId);
  return { activeNodes: next };
};

/** Close the text stream for `nodeId` so subsequent renders settle verbatim. */
export const closeMarkdownStream = (
  policy: MarkdownStreamingPolicy | undefined,
  nodeId: string,
): MarkdownStreamingPolicy => {
  if (policy === undefined || policy === 'Off') return 'Off';
  if (policy === 'Always') return 'Always';
  const next = new Set<string>(policy.activeNodes);
  next.delete(nodeId);
  return next.size === 0 ? 'Off' : { activeNodes: next };
};

/** Structural subset of `TreeOp` needed to activate streaming on `AppendText`. */
export interface StreamingOpLike {
  readonly kind: string;
  readonly target?: string;
  readonly ops?: readonly StreamingOpLike[];
}

/**
 * Activate streaming-tail stabilisation for every node targeted by an in-flight
 * `AppendText` op (including nested inside a `Batch`). Other ops leave the
 * policy untouched.
 */
export const trackStreamingOp = (
  policy: MarkdownStreamingPolicy | undefined,
  op: StreamingOpLike,
): MarkdownStreamingPolicy => {
  let current: MarkdownStreamingPolicy = policy ?? 'Off';
  if (op.kind === 'AppendText' && typeof op.target === 'string') {
    return markMarkdownStreaming(current, op.target);
  }
  if (op.kind === 'Batch' && Array.isArray(op.ops)) {
    for (const child of op.ops) current = trackStreamingOp(current, child);
  }
  return current;
};

interface StreamEmphEntry {
  readonly ch: string;
  count: number;
  readonly origCount: number;
  readonly canClose: boolean;
  pos: number;
}

interface StreamBracketEntry {
  readonly isImage: boolean;
  readonly openPos: number;
  readonly labelStart: number;
}

const streamLineIndent = (s: string, lineStart: number, contentEnd: number): [number, number] => {
  let indent = 0;
  let k = lineStart;
  while (k < contentEnd && (s[k] === ' ' || s[k] === '\t')) {
    indent += s[k] === '\t' ? 4 : 1;
    k++;
  }
  return [indent, k];
};

const streamTrimEndWs = (s: string, start: number, endIdx: number): number => {
  let k = endIdx;
  while (k > start && (s[k - 1] === ' ' || s[k - 1] === '\t')) k--;
  return k;
};

const streamTryFenceOpener = (
  s: string,
  firstNonWs: number,
  trimmedEnd: number,
): [string, number] | null => {
  if (firstNonWs >= trimmedEnd) return null;
  const c = s[firstNonWs]!;
  if (c !== '`' && c !== '~') return null;
  let j = firstNonWs;
  while (j < trimmedEnd && s[j] === c) j++;
  const runLen = j - firstNonWs;
  if (runLen < 3) return null;
  if (c === '`') {
    for (let k = j; k < trimmedEnd; k++) {
      if (s[k] === '`') return null;
    }
  }
  return [c, runLen];
};

const streamIsFenceCloser = (
  s: string,
  firstNonWs: number,
  trimmedEnd: number,
  fenceChar: string,
  fenceLen: number,
): boolean => {
  if (trimmedEnd - firstNonWs < fenceLen) return false;
  for (let k = firstNonWs; k < trimmedEnd; k++) {
    if (s[k] !== fenceChar) return false;
  }
  return true;
};

const streamIsPartialFenceCloser = (
  s: string,
  firstNonWs: number,
  trimmedEnd: number,
  fenceChar: string,
  fenceLen: number,
): boolean => {
  const count = trimmedEnd - firstNonWs;
  if (count < 1 || count >= fenceLen) return false;
  for (let k = firstNonWs; k < trimmedEnd; k++) {
    if (s[k] !== fenceChar) return false;
  }
  return true;
};

const streamIsCompleteAtxHeading = (s: string, firstNonWs: number, trimmedEnd: number): boolean => {
  let j = firstNonWs;
  while (j < trimmedEnd && s[j] === '#') j++;
  const lvl = j - firstNonWs;
  return lvl >= 1 && lvl <= 6 && (j === trimmedEnd || s[j] === ' ' || s[j] === '\t');
};

const streamIsCompleteThematicBreak = (
  s: string,
  firstNonWs: number,
  trimmedEnd: number,
): boolean => {
  if (firstNonWs >= trimmedEnd) return false;
  const c = s[firstNonWs]!;
  if (c !== '-' && c !== '*' && c !== '_') return false;
  let count = 0;
  for (let k = firstNonWs; k < trimmedEnd; k++) {
    const ch = s[k]!;
    if (ch === c) count++;
    else if (ch !== ' ' && ch !== '\t') return false;
  }
  return count >= 3;
};

const streamIsAmbiguousTrailingBlockOpener = (
  s: string,
  firstNonWs: number,
  trimmedEnd: number,
): boolean => {
  const tLen = trimmedEnd - firstNonWs;
  if (tLen <= 0) return false;
  const first = s[firstNonWs]!;
  if (first === '#') {
    if (tLen > 6) return false;
    for (let k = firstNonWs; k < trimmedEnd; k++) {
      if (s[k] !== '#') return false;
    }
    return true;
  }
  if (tLen === 1 && (first === '-' || first === '*' || first === '+' || first === '>')) return true;
  if (
    tLen === 2 &&
    ((first === '-' && s[firstNonWs + 1] === '-') || (first === '*' && s[firstNonWs + 1] === '*'))
  ) {
    return true;
  }
  if (isDigit(first)) {
    const last = s[trimmedEnd - 1]!;
    if (tLen >= 2 && tLen <= 10 && (last === '.' || last === ')')) {
      for (let k = firstNonWs; k < trimmedEnd - 1; k++) {
        if (!isDigit(s[k]!)) return false;
      }
      return true;
    }
    return false;
  }
  if (first === '`' || first === '~') {
    if (tLen === 1 || (tLen === 2 && s[firstNonWs + 1] === first)) return true;
    return streamTryFenceOpener(s, firstNonWs, trimmedEnd) !== null;
  }
  return false;
};

const stabiliseInlineTail = (tail: string): string => {
  const n = tail.length;
  let openCodeTicks = 0;
  let codeSpanStart = 0;
  let codeSpanContentStart = 0;
  const emphStack: StreamEmphEntry[] = [];
  const bracketStack: StreamBracketEntry[] = [];
  let unclosedLink: {
    readonly isImage: boolean;
    readonly openPos: number;
    readonly labelStart: number;
    readonly closeBracketPos: number;
  } | null = null;
  let trailingBareOpenerStart = -1;
  let trailingLoneBackslash = false;
  let i = 0;

  while (i < n) {
    const c = tail[i]!;
    if (openCodeTicks > 0) {
      if (c === '`') {
        let j = i;
        while (j < n && tail[j] === '`') j++;
        const runLen = j - i;
        i = j;
        if (runLen === openCodeTicks) openCodeTicks = 0;
      } else {
        i++;
      }
    } else if (c === '\\') {
      if (i + 1 < n && isAsciiPunct(tail[i + 1]!)) {
        i += 2;
      } else if (i + 1 === n) {
        trailingLoneBackslash = true;
        i++;
      } else {
        i++;
      }
    } else if (c === '`') {
      let j = i;
      while (j < n && tail[j] === '`') j++;
      openCodeTicks = j - i;
      codeSpanStart = i;
      codeSpanContentStart = j;
      i = j;
    } else if (c === '!' && i + 1 < n && tail[i + 1] === '[') {
      bracketStack.push({ isImage: true, openPos: i, labelStart: i + 2 });
      i += 2;
    } else if (c === '[') {
      bracketStack.push({ isImage: false, openPos: i, labelStart: i + 1 });
      i++;
    } else if (c === ']') {
      const b = bracketStack.pop();
      if (b !== undefined && i + 1 < n && tail[i + 1] === '(') {
        let j = i + 2;
        let parenDepth = 1;
        while (j < n && parenDepth > 0) {
          const dc = tail[j]!;
          if (dc === '\\' && j + 1 < n && isAsciiPunct(tail[j + 1]!)) {
            j += 2;
          } else if (dc === '(') {
            parenDepth++;
            j++;
          } else if (dc === ')') {
            parenDepth--;
            j++;
          } else {
            j++;
          }
        }
        if (parenDepth === 0) {
          while (emphStack.length > 0 && emphStack[emphStack.length - 1]!.pos >= b.openPos) {
            emphStack.pop();
          }
          i = j;
        } else {
          unclosedLink = {
            isImage: b.isImage,
            openPos: b.openPos,
            labelStart: b.labelStart,
            closeBracketPos: i,
          };
          i = n;
        }
      } else {
        i++;
      }
    } else if (c === '*' || c === '_' || c === '~') {
      const runStart = i;
      let j = i;
      while (j < n && tail[j] === c) j++;
      const runEnd = j;
      const origRunLen = runEnd - runStart;
      const before = runStart > 0 ? tail[runStart - 1]! : ' ';
      const after = runEnd < n ? tail[runEnd]! : ' ';
      const beforeWs = isWs(before);
      const afterWs = isWs(after);
      const beforePunct = isAsciiPunct(before);
      const afterPunct = isAsciiPunct(after);
      const leftFlank = !afterWs && (!afterPunct || beforeWs || beforePunct);
      const rightFlank = !beforeWs && (!beforePunct || afterWs || afterPunct);
      const canOpen = c === '_' ? leftFlank && (!rightFlank || beforePunct) : leftFlank;
      const canClose = c === '_' ? rightFlank && (!leftFlank || afterPunct) : rightFlank;

      if (c === '~') {
        if (origRunLen === 2) {
          let matched = false;
          if (canClose) {
            for (let k = emphStack.length - 1; k >= 0; k--) {
              if (emphStack[k]!.ch === '~') {
                emphStack.length = k;
                matched = true;
                break;
              }
            }
          }
          if (!matched) {
            if (canOpen) {
              emphStack.push({ ch: '~', count: 2, origCount: 2, canClose, pos: runStart });
            } else if (runEnd === n && (beforeWs || beforePunct)) {
              trailingBareOpenerStart = runStart;
            }
          }
        } else if (origRunLen === 1 && runEnd === n) {
          if (rightFlank) {
            for (let k = emphStack.length - 1; k >= 0; k--) {
              if (emphStack[k]!.ch === '~') {
                emphStack.length = k + 1;
                emphStack[k]!.count = 1;
                break;
              }
            }
          } else if (beforeWs || beforePunct) {
            trailingBareOpenerStart = runStart;
          }
        }
      } else {
        let rem = origRunLen;
        if (canClose) {
          while (rem > 0) {
            let found = -1;
            for (let k = emphStack.length - 1; k >= 0; k--) {
              const opener = emphStack[k]!;
              if (opener.ch === c) {
                const sumOk =
                  opener.canClose || canOpen
                    ? (opener.origCount + origRunLen) % 3 !== 0 ||
                      (opener.origCount % 3 === 0 && origRunLen % 3 === 0)
                    : true;
                if (sumOk) {
                  found = k;
                  break;
                }
              }
            }
            if (found >= 0) {
              emphStack.length = found + 1;
              const opener = emphStack[found]!;
              const useCount = Math.min(rem, opener.count);
              opener.count -= useCount;
              rem -= useCount;
              if (opener.count === 0) emphStack.pop();
            } else {
              break;
            }
          }
        }
        if (rem > 0) {
          if (canOpen) {
            emphStack.push({ ch: c, count: rem, origCount: origRunLen, canClose, pos: runStart });
          } else if (runEnd === n && !canClose && (beforeWs || beforePunct) && rem <= 3) {
            trailingBareOpenerStart = runStart;
          }
        }
      }
      i = runEnd;
    } else {
      i++;
    }
  }

  let baseTail: string;
  if (unclosedLink !== null) {
    if (unclosedLink.isImage) {
      while (emphStack.length > 0 && emphStack[emphStack.length - 1]!.pos >= unclosedLink.openPos) {
        emphStack.pop();
      }
      baseTail = tail.slice(0, unclosedLink.openPos);
    } else {
      for (const entry of emphStack) {
        if (entry.pos > unclosedLink.openPos) entry.pos -= 1;
      }
      baseTail =
        tail.slice(0, unclosedLink.openPos) +
        tail.slice(unclosedLink.labelStart, unclosedLink.closeBracketPos);
    }
  } else {
    baseTail = tail;
  }

  let closedCodeSpan = false;
  if (openCodeTicks > 0) {
    if (codeSpanContentStart === baseTail.length) {
      baseTail = baseTail.slice(0, codeSpanStart);
    } else {
      const pad = baseTail.length > 0 && baseTail[baseTail.length - 1] === '`' ? ' ' : '';
      baseTail = baseTail + pad + repeatChar('`', openCodeTicks);
      closedCodeSpan = true;
    }
  } else if (trailingBareOpenerStart >= 0) {
    baseTail = baseTail.slice(0, trailingBareOpenerStart);
  }

  if (emphStack.length === 0) return baseTail;
  if (closedCodeSpan) {
    let closers = '';
    for (let k = emphStack.length - 1; k >= 0; k--) {
      const e = emphStack[k]!;
      closers += repeatChar(e.ch, e.count);
    }
    return baseTail + closers;
  }

  let wsStart = baseTail.length;
  while (wsStart > 0 && isWs(baseTail[wsStart - 1]!)) wsStart--;
  let cutEnd = wsStart;
  let keepWs = true;

  if (trailingLoneBackslash && cutEnd === baseTail.length && cutEnd > 0) {
    cutEnd -= 1;
    keepWs = false;
  }

  while (
    emphStack.length > 0 &&
    emphStack[emphStack.length - 1]!.pos + emphStack[emphStack.length - 1]!.origCount >= cutEnd
  ) {
    const popped = emphStack.pop()!;
    cutEnd = popped.pos;
    keepWs = false;
    while (cutEnd > 0 && isWs(baseTail[cutEnd - 1]!)) cutEnd--;
  }

  if (emphStack.length === 0) {
    return keepWs ? baseTail.slice(0, cutEnd) + baseTail.slice(wsStart) : baseTail.slice(0, cutEnd);
  }

  let closers = '';
  for (let k = emphStack.length - 1; k >= 0; k--) {
    const e = emphStack[k]!;
    closers += repeatChar(e.ch, e.count);
  }
  const trailingWs = keepWs && wsStart < baseTail.length ? baseTail.slice(wsStart) : '';
  return baseTail.slice(0, cutEnd) + closers + trailingWs;
};

/**
 * Pure, regex-free, linear single-pass streaming-tail normaliser
 * (WIRE_FORMAT §14.2, Phase 3349).
 *
 * When `streamOpen === false`, returns `markdown` verbatim (settled identity
 * law). When `streamOpen === true`, leaves all preceding closed blocks
 * untouched, holds back ambiguous trailing block openers on the final
 * incomplete line, and synthesises temporary closing delimiters on the active
 * trailing block.
 */
export const stabiliseStreamingTail = (markdown: string, streamOpen: boolean): string => {
  if (!streamOpen) return markdown;
  if (!markdown) return '';

  const len = markdown.length;
  let pos = 0;
  let activeBlockStart = 0;
  let inFence = false;
  let fenceChar = ' ';
  let fenceLen = 0;
  let lastLineStart = 0;
  let lastLineHasNewline = true;
  let lastLineIndent = 0;
  let lastLineFirstNonWs = 0;
  let lastLineTrimmedEnd = 0;
  let lastLineClosedFence = false;

  while (pos < len) {
    const lineStart = pos;
    let lineEnd = pos;
    while (lineEnd < len && markdown[lineEnd] !== '\n') lineEnd++;
    const hasNewline = lineEnd < len;
    const contentEnd =
      lineEnd > lineStart && markdown[lineEnd - 1] === '\r' ? lineEnd - 1 : lineEnd;
    const [indent, firstNonWs] = streamLineIndent(markdown, lineStart, contentEnd);
    const trimmedEnd = streamTrimEndWs(markdown, firstNonWs, contentEnd);

    lastLineStart = lineStart;
    lastLineHasNewline = hasNewline;
    lastLineIndent = indent;
    lastLineFirstNonWs = firstNonWs;
    lastLineTrimmedEnd = trimmedEnd;
    lastLineClosedFence = false;

    if (inFence) {
      if (
        indent < 4 &&
        streamIsFenceCloser(markdown, firstNonWs, trimmedEnd, fenceChar, fenceLen)
      ) {
        inFence = false;
        lastLineClosedFence = true;
        activeBlockStart = hasNewline ? lineEnd + 1 : len;
      }
    } else if (firstNonWs === trimmedEnd) {
      if (hasNewline) activeBlockStart = lineEnd + 1;
    } else if (indent < 4) {
      const opener = streamTryFenceOpener(markdown, firstNonWs, trimmedEnd);
      if (opener !== null) {
        if (hasNewline) {
          inFence = true;
          fenceChar = opener[0];
          fenceLen = opener[1];
          activeBlockStart = lineStart;
        }
      } else if (
        hasNewline &&
        (streamIsCompleteAtxHeading(markdown, firstNonWs, trimmedEnd) ||
          streamIsCompleteThematicBreak(markdown, firstNonWs, trimmedEnd))
      ) {
        activeBlockStart = lineEnd + 1;
      }
    }
    pos = hasNewline ? lineEnd + 1 : len;
  }

  if (inFence) {
    const closingFence = repeatChar(fenceChar, fenceLen);
    if (
      !lastLineHasNewline &&
      lastLineIndent < 4 &&
      streamIsPartialFenceCloser(
        markdown,
        lastLineFirstNonWs,
        lastLineTrimmedEnd,
        fenceChar,
        fenceLen,
      )
    ) {
      return markdown.slice(0, lastLineStart) + closingFence;
    }
    return markdown[len - 1] === '\n' ? markdown + closingFence : markdown + '\n' + closingFence;
  }

  const holdBackLastLine =
    !lastLineHasNewline &&
    !lastLineClosedFence &&
    lastLineIndent < 4 &&
    streamIsAmbiguousTrailingBlockOpener(markdown, lastLineFirstNonWs, lastLineTrimmedEnd);

  if (holdBackLastLine && lastLineStart === 0) return '';

  const effectiveEnd = holdBackLastLine
    ? lastLineStart - 1 > 0 && markdown[lastLineStart - 2] === '\r'
      ? lastLineStart - 2
      : lastLineStart - 1
    : len;
  const effective = effectiveEnd === len ? markdown : markdown.slice(0, effectiveEnd);
  if (activeBlockStart >= effective.length) return effective;

  const tail = effective.slice(activeBlockStart);
  let firstNl = 0;
  while (firstNl < tail.length && tail[firstNl] !== '\n') firstNl++;
  const firstContentEnd = firstNl > 0 && tail[firstNl - 1] === '\r' ? firstNl - 1 : firstNl;
  const [tailIndent] = streamLineIndent(tail, 0, firstContentEnd);
  if (tailIndent >= 4) return effective;

  const stabilised = stabiliseInlineTail(tail);
  return activeBlockStart === 0 ? stabilised : effective.slice(0, activeBlockStart) + stabilised;
};

// ─── Public entry point ─────────────────────────────────────────────────────

/**
 * Render GFM markdown `source` to deterministic, cross-host HTML, consulting
 * `policy` for every link (`hyperlink`) and image (`media`) destination.
 *
 * Byte-identical to every other conformant host under the same policy (verified
 * against the shared markdown corpus). Escaped by construction; the result still
 * passes through `sanitizeMarkdownHtml`.
 *
 * **This is the entry point a host rendering a DECODED tree wants**, with
 * `denyNonLocalEgress` or its own declaration.
 */
export const toHtmlCited = (
  policy: EgressPolicy,
  citations: readonly Citation[],
  source: string,
): string => {
  if (!source) return '';
  const normalized = source.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
  const rawLines = normalized.split('\n');
  const [refs, lines] = extractRefDefs(rawLines);
  const blocks = parseBlocks(0, lines);
  const html = renderBlocks(refs, policy, citations, blocks);
  return sanitizeMarkdownHtml(html);
};

/** `toHtmlCited` for a text that declares no citation: every link is a link. */
export const toHtmlWithEgress = (policy: EgressPolicy, source: string): string =>
  toHtmlCited(policy, [], source);

/**
 * Render GFM markdown `source` under the PERMISSIVE destination policy — every
 * destination the scheme floor accepts is emitted as authored.
 *
 * This is the pure `source -> html` function the corpus has pinned since Phase
 * 292, unchanged to the byte, and it is the correct entry point for a
 * HAND-AUTHORED body where the author is the trust boundary. For a DECODED body
 * it is not: reach `toHtmlWithEgress` with a policy. Naming the permissive
 * posture rather than defaulting to it is what makes an unpolicied render
 * visible in the host's own source.
 */
export const toHtml = (source: string): string => toHtmlWithEgress(permissiveEgress, source);
