// ============================================================================
//  @fuaran-ui/renderer/bindings — binding resolution + text / number / cell
//  formatting. Port of the F# reference renderer's BindingResolver module
//  plus the renderText / formatNumber / renderCellValue helpers from Render.fs.
//
//  Authors write `binding.query('totalRevenue', (r) => r.amount)`; the renderer
//  must produce a current value to feed a KPI. The typed surface lives here;
//  the data sources (query result cache, state store, filter / selection
//  registries) are supplied by the host via `BindingSources`.
// ============================================================================

import type {
  Binding,
  BindingContext,
  CapabilityInvoker,
  Cell,
  CellFormat,
  CellValue,
  ChartSpec,
  ColumnErased,
  ColumnSchema,
  DurationStyle,
  DurationUnit,
  Format,
  JsonValue,
  Node,
  CaptureSource,
  RelativeTimeUnit,
  SchemaEntry,
  SwitchCase,
  Table,
  TextSource,
  TrackEntry,
  TrackKind,
  TreeItem,
} from '@fuaran-ui/schema';
import {
  DecimalCell,
  MAX_NODE_DEPTH,
  epochSecondsOfInstant,
  sinceUnitAndCount,
  stateDefaultDeclared,
  truncateToGrain,
} from '@fuaran-ui/schema';
import {
  cellAt,
  columnLength,
  evalErrorString,
  evalPipelineWith,
  evalPipelineWithInEnv,
  isSourceRefusal,
  liveValueToTable,
  stepParams,
  substituteListParams,
  type SourceResolver,
  formatDecimal,
} from '@fuaran-ui/ops';

import { type FieldDecoder, decodeFieldBool } from './fieldValue.js';
import {
  getInternalTransformCache,
  siteChannelOf,
  type TransformCache,
  type TransformCacheSource,
} from './transformCache.js';

const preparedLiveSources = new WeakMap<object, ReturnType<typeof liveValueToTable>>();

/**
 * Phase 3060 — prepare a live tabular source value once per distinct JS object
 * identity (`WeakMap`), caching refusals alongside decoded `Table`s (mirroring
 * `.NET` `PreparedSources`). Primitives and `null` cannot key a `WeakMap` and
 * delegate straight to `liveValueToTable`.
 */
export const prepareLiveSource = (raw: unknown): ReturnType<typeof liveValueToTable> => {
  if ((typeof raw === 'object' && raw !== null) || typeof raw === 'function') {
    const cached = preparedLiveSources.get(raw);
    if (cached !== undefined) return cached;
    const converted = liveValueToTable(raw);
    preparedLiveSources.set(raw, converted);
    return converted;
  }
  return liveValueToTable(raw);
};

/**
 * Coerce a resolved scalar to a `Cell` for a `Transform` param env (Phase 424). Every numeric arm
 * yields `Float` (JS int/float are indistinguishable, keeping it cross-host-deterministic with the F#
 * resolver; DataFrame comparison treats `Int`/`Float` as numbers). Non-scalar → `undefined` (error).
 */
const objToCell = (v: unknown): Cell | undefined => {
  if (typeof v === 'string') return { kind: 'Str', value: v };
  if (typeof v === 'boolean') return { kind: 'Bool', value: v };
  if (typeof v === 'number') return { kind: 'Float', value: v };
  if (v === null) return { kind: 'Null' };
  return undefined;
};

/**
 * Coerce a resolved LIST to a `Cell[]` for a `Transform` LIST param (Phase 610) — a
 * multi-select chip's selection. Element coercion is `objToCell`'s, so a list scalar and a
 * scalar param cannot disagree about what a value means. A non-array, or an array holding a
 * non-scalar item, is `undefined` and stays the loud "non-scalar value" error.
 */
const objToCells = (v: unknown): Cell[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const cells: Cell[] = [];
  for (const item of v) {
    const c = objToCell(item);
    if (c === undefined) return undefined;
    cells.push(c);
  }
  return cells;
};

/**
 * Phase 3255 (D93) — a resolved value's one member, for a parameter that names a `field`.
 * No value, no such member, and a null in either place are all unset; a value that is no
 * object is `undefined` here, the caller's loud error.
 */
const memberOf = (
  field: string | undefined,
  resolved: Resolution<unknown>,
): Resolution<unknown> | undefined => {
  if (field === undefined || resolved.kind !== 'Resolved') return resolved;
  const { value } = resolved;
  if (value === null || value === undefined) return { kind: 'NotResolved' };
  if (typeof value !== 'object' || Array.isArray(value)) return undefined;
  const member = ownValue(value as Readonly<Record<string, unknown>>, field);
  return member === null || member === undefined
    ? { kind: 'NotResolved' }
    : { kind: 'Resolved', value: member };
};

/**
 * Data sources the renderer consults when it encounters a binding. Every field
 * is optional; an omitted field behaves as the empty source. Mirrors the F#
 * `BindingResolver.BindingSources` record. The host passes this via the
 * `<FuaranRenderer sources={...}>` prop; the default is `{}` (everything empty),
 * so a tree of `Binding.Static` values renders with no host plumbing.
 */
export interface BindingSources {
  readonly queryResults?: Readonly<Record<string, unknown>>;
  readonly state?: Readonly<Record<string, unknown>>;
  readonly filters?: Readonly<Record<string, unknown>>;
  readonly selections?: Readonly<Record<string, unknown>>;
  /**
   * The current instant the host furnishes for `Binding.Now` (Phase 765), as an
   * ISO-8601 UTC string. Resolve it ONCE per render pass; absent/empty resolves
   * NotResolved — deliberately loud, so a host that forgets to supply the clock
   * shows a placeholder rather than a plausible wrong date.
   */
  readonly now?: string;
  /**
   * Phase 137: a seed `BindingContext` for `Binding.Computed`. The resolver
   * always projects the live `state` bag (above) into the context it hands the
   * closure, so a `Computed` closure reads state via `ctx.tryGetState(key)` with
   * no extra wiring. This field lets a host inject *additional* keys not in
   * `state`; live `state` wins on a key clash.
   */
  readonly computedContext?: BindingContext;
  /** i18n catalog: keys → localised template strings (used by `TextSource.I18n`). */
  readonly i18n?: Readonly<Record<string, string>>;
  /** `Binding.I18n` resolver. Default returns the `[i18n:<key>]` debug placeholder. */
  readonly i18nResolver?: (key: string, args?: Readonly<Record<string, unknown>>) => string;
  /**
   * Phase 102: ambient locale (BCP-47 tag) for `Binding.Format` whose
   * `LocaleSource` is `Ambient`. Omitted (the default) means "use the runtime
   * default locale" (`Intl` with `undefined`). `LocaleSource.Explicit` pins its
   * own tag and ignores this.
   */
  readonly locale?: string;
  /**
   * Phase 282 — named columnar tables a `Binding.Transform` can reference as its
   * `source` (a `DataSource.Ref`) or in a `Join` / `Union` step. Keyed by ref
   * name. Omitted (the default) means embedded-only pipelines; a `Ref` to an
   * unknown name resolves to an `Errored` (the evaluator's `UnresolvedSource`).
   */
  readonly transformRefs?: Readonly<Record<string, Table>>;
  /**
   * Phase 283/284 — the host capability-dispatch seam. Given a `Binding.Invoke`'s
   * `capabilityId` + scalar `(addr, value)` args, returns the current `Deferred`
   * resolution of the invocation. The renderer maps `Pending` → `NotResolved`
   * (the node's `onLoading`), `Ready` → `Resolved`, `Error` → `Errored` (its
   * `onError`). Omitted (the default) behaves as `Pending`, so an `Invoke`
   * binding renders its loading state until a host wires real dispatch. A host
   * builds one from a capability registry + a host body via
   * `@fuaran-ui/ui`'s `makeCapabilityInvoker`. Mirrors the F#
   * `BindingResolver.BindingSources.CapabilityInvoker`.
   */
  readonly capabilityInvoker?: CapabilityInvoker;
  /**
   * Phase 1765 — bounded per-site `Binding.Transform` reuse store, keyed on the
   * effective pipeline closed over its bound parameters. `<FuaranRenderer>`
   * furnishes one per mounted instance when omitted; pass an explicit cache to
   * share or observe reuse across direct `resolve` calls.
   */
  readonly transformCache?: TransformCache;
}

export const emptySources: BindingSources = {};

/**
 * Phase 1931 — read ONE key off a host- or wire-keyed bag as an OWN property.
 *
 * Every bag the resolver reads is keyed by names a document chose (`$state.k`,
 * `$filters.k`, an i18n key, a Transform ref). Indexing one with `bag[key]`
 * walks the prototype chain, so `{"$type":"State","key":"constructor"}`
 * resolved to the `Object` function and rendered its source text, where the F#
 * host (a `Map`) answers "absent". `Object.hasOwn` makes an inherited name what
 * it is on every other host: unset.
 */
export const ownValue = <V>(
  bag: Readonly<Record<string, V>> | undefined,
  key: string,
): V | undefined => (bag !== undefined && Object.hasOwn(bag, key) ? bag[key] : undefined);

/** Phase 1931 — the ONE read of a `$state` slot; every state read routes here. */
export const readState = (sources: BindingSources, key: string): unknown =>
  ownValue(sources.state, key);

/**
 * Phase 1931 — the i18n template for `key`, or `undefined`. A catalog is the one
 * bag a host may legitimately build by prototype chaining (a locale over its
 * fallback via `Object.create`), so this does not demand an own key; it demands
 * a STRING, which is what a template is and what no `Object.prototype` member
 * is. `constructor` is then a missing translation, not a function's source.
 */
const i18nTemplate = (sources: BindingSources, key: string): string | undefined => {
  const t: unknown = sources.i18n?.[key];
  return typeof t === 'string' ? t : undefined;
};

/** An empty record with no prototype, so no key a document names is inherited. */
const nullProtoRecord = <V>(): Record<string, V> => Object.create(null) as Record<string, V>;

/**
 * Build a `BindingContext` over a module-state bag (Phase 137). The `tryGetState`
 * accessor returns the stored value cast to `T`, or `undefined` for a missing
 * key — never throws, so a `Binding.Computed` closure stays total.
 */
export const makeBindingContext = (state: Readonly<Record<string, unknown>>): BindingContext => ({
  state,
  tryGetState<T>(key: string): T | undefined {
    return Object.prototype.hasOwnProperty.call(state, key) ? (state[key] as T) : undefined;
  },
});

/** The not-provided sentinel `Binding.Query` name (mirrors @fuaran-ui/schema). */
const NOT_PROVIDED_SENTINEL = '__fuaran_not_provided__';

export type Resolution<T> =
  | { readonly kind: 'Resolved'; readonly value: T }
  | { readonly kind: 'NotResolved' }
  | { readonly kind: 'Errored'; readonly message: string }
  | { readonly kind: 'I18nUnresolved'; readonly key: string };

const defaultI18nResolver = (key: string): string => `[i18n:${key}]`;

/** Callback signature of a `Binding.I18n` resolver. */
export type I18nResolver = (key: string, args?: Readonly<Record<string, unknown>>) => string;

// ─── Pure i18n template formatting & pseudo-localisation (Phase 3351) ────────
// Mirrors `Fuaran.UI.Renderer.BindingResolver` byte-for-byte across .NET, Fable,
// and TypeScript. Zero external dependencies, no regex backtracking, pure ASCII
// number parsing for deterministic plural selection.

const isAsciiWs = (ch: string): boolean => ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n';

const findMatchingBrace = (s: string, openIdx: number): number => {
  let depth = 0;
  for (let i = openIdx; i < s.length; i++) {
    const c = s[i];
    if (c === '{') {
      depth++;
    } else if (c === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
};

const tryParseAsciiNumber = (raw: string): number | undefined => {
  let start = 0;
  let end = raw.length;
  while (start < end && isAsciiWs(raw[start]!)) start++;
  while (end > start && isAsciiWs(raw[end - 1]!)) end--;
  if (start >= end) return undefined;

  let i = start;
  if (raw[i] === '+' || raw[i] === '-') i++;
  const intStart = i;
  while (i < end && raw[i]! >= '0' && raw[i]! <= '9') i++;
  if (i === intStart) return undefined;

  if (i < end) {
    if (raw[i] !== '.') return undefined;
    i++;
    const fracStart = i;
    while (i < end && raw[i]! >= '0' && raw[i]! <= '9') i++;
    if (i === fracStart || i !== end) return undefined;
  }

  const n = Number(raw.slice(start, end));
  if (!Number.isFinite(n)) return undefined;
  return n === 0 ? 0 : n;
};

const formatNumberInvariant = (n: number): string => {
  if (!Number.isFinite(n)) return '';
  return String(n === 0 ? 0 : n);
};

const i18nArgObjToString = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return formatNumberInvariant(v);
  if (typeof v === 'bigint') return String(v);
  return JSON.stringify(v);
};

const tryExtractPluralNumber = (v: unknown): number | undefined => {
  if (v === null || v === undefined) return undefined;
  if (typeof v === 'number') return Number.isFinite(v) ? (v === 0 ? 0 : v) : undefined;
  if (typeof v === 'bigint') {
    const n = Number(v);
    return Number.isFinite(n) ? (n === 0 ? 0 : n) : undefined;
  }
  if (typeof v === 'string') return tryParseAsciiNumber(v);
  return undefined;
};

interface StructuredI18nBlock {
  readonly argName: string;
  readonly kind: 'plural' | 'select';
  readonly branches: ReadonlyArray<readonly [string, string]>;
}

const tryParseStructuredBlock = (inner: string): StructuredI18nBlock | undefined => {
  let comma1 = -1;
  let comma2 = -1;
  let depth = 0;
  for (let i = 0; i < inner.length && comma2 < 0; i++) {
    const c = inner[i];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === ',' && depth === 0) {
      if (comma1 < 0) comma1 = i;
      else comma2 = i;
    }
  }
  if (comma1 < 0 || comma2 < 0) return undefined;

  const argName = inner.slice(0, comma1).trim();
  const kind = inner.slice(comma1 + 1, comma2).trim();
  if (argName.length === 0 || (kind !== 'plural' && kind !== 'select')) return undefined;

  const rest = inner.slice(comma2 + 1);
  const branches: Array<readonly [string, string]> = [];
  let p = 0;
  while (p < rest.length) {
    while (p < rest.length && isAsciiWs(rest[p]!)) p++;
    if (p >= rest.length) break;

    const selStart = p;
    while (p < rest.length && !isAsciiWs(rest[p]!) && rest[p] !== '{' && rest[p] !== '}') p++;
    const selector = rest.slice(selStart, p);

    while (p < rest.length && isAsciiWs(rest[p]!)) p++;
    if (selector.length === 0 || p >= rest.length || rest[p] !== '{') return undefined;

    const closeIdx = findMatchingBrace(rest, p);
    if (closeIdx < 0) return undefined;
    branches.push([selector, rest.slice(p + 1, closeIdx)]);
    p = closeIdx + 1;
  }

  if (branches.length === 0) return undefined;
  return { argName, kind, branches };
};

const selectPluralBranch = (
  n: number | undefined,
  branches: ReadonlyArray<readonly [string, string]>,
): string => {
  if (n !== undefined) {
    for (const [sel, body] of branches) {
      if (sel.length > 1 && sel[0] === '=') {
        const exact = tryParseAsciiNumber(sel.slice(1));
        if (exact !== undefined && exact === n) return body;
      }
    }
  }

  let candidates: readonly string[];
  if (n !== undefined) {
    const absN = Math.abs(n);
    if (Math.floor(absN) === absN) {
      if (absN === 0) candidates = ['zero', 'other'];
      else if (absN === 1) candidates = ['one', 'other'];
      else if (absN === 2) candidates = ['two', 'few', 'other'];
      else if (absN >= 3 && absN <= 4) candidates = ['few', 'other'];
      else candidates = ['many', 'other'];
    } else {
      candidates = ['other'];
    }
  } else {
    candidates = ['other'];
  }

  for (const kw of candidates) {
    for (const [sel, body] of branches) {
      if (sel === kw) return body;
    }
  }
  return branches.length > 0 ? branches[branches.length - 1]![1] : '';
};

const selectChoiceBranch = (
  sel: string,
  branches: ReadonlyArray<readonly [string, string]>,
): string => {
  for (const [k, body] of branches) {
    if (k === sel) return body;
  }
  for (const [k, body] of branches) {
    if (k === 'other') return body;
  }
  return branches.length > 0 ? branches[branches.length - 1]![1] : '';
};

const hasOwnArg = (args: Readonly<Record<string, unknown>> | undefined, key: string): boolean =>
  args !== undefined && Object.prototype.hasOwnProperty.call(args, key);

const formatI18nTemplateInner = (
  template: string,
  args: Readonly<Record<string, unknown>> | undefined,
  pluralNumber: string | undefined,
): string => {
  let out = '';
  let i = 0;
  while (i < template.length) {
    const c = template[i]!;
    if (c === '#') {
      out += pluralNumber !== undefined ? pluralNumber : '#';
      i++;
    } else if (c === '{') {
      const closeIdx = findMatchingBrace(template, i);
      if (closeIdx < 0) {
        out += '{';
        i++;
      } else {
        const inner = template.slice(i + 1, closeIdx);
        const structured = tryParseStructuredBlock(inner);
        if (structured !== undefined) {
          const present = hasOwnArg(args, structured.argName);
          const raw = present ? args![structured.argName] : undefined;
          if (structured.kind === 'plural') {
            const n = present ? tryExtractPluralNumber(raw) : undefined;
            const numStr =
              n !== undefined ? formatNumberInvariant(n) : present ? i18nArgObjToString(raw) : '';
            const chosen = selectPluralBranch(n, structured.branches);
            out += formatI18nTemplateInner(chosen, args, numStr);
          } else {
            const sel = present ? i18nArgObjToString(raw) : '';
            const chosen = selectChoiceBranch(sel, structured.branches);
            out += formatI18nTemplateInner(chosen, args, pluralNumber);
          }
        } else if (inner.indexOf(',') < 0 && hasOwnArg(args, inner)) {
          out += i18nArgObjToString(args![inner]);
        } else {
          out += `{${inner}}`;
        }
        i = closeIdx + 1;
      }
    } else {
      out += c;
      i++;
    }
  }
  return out;
};

/**
 * Format an i18n template string with flat `{argName}` placeholders, lightweight
 * ICU-subset `{arg, plural, =0 {...} zero {...} one {...} two {...} few {...} many {...} other {...}}`
 * (with `#` number substitution), and `{arg, select, case {...} other {...}}`
 * blocks. Byte-identical to `Fuaran.UI.Renderer.BindingResolver.formatI18nTemplate`.
 */
export const formatI18nTemplate = (
  template: string,
  args?: Readonly<Record<string, unknown>>,
): string => formatI18nTemplateInner(template, args, undefined);

const ACCENT_MAP: Readonly<Record<string, string>> = {
  A: '\u00C5',
  B: '\u00DF',
  C: '\u00C7',
  D: '\u00D0',
  E: '\u00C9',
  F: '\u0191',
  G: '\u011C',
  H: '\u0124',
  I: '\u00CE',
  J: '\u0134',
  K: '\u0136',
  L: '\u013B',
  M: '\u1E40',
  N: '\u00D1',
  O: '\u00D6',
  P: '\u00DE',
  Q: '\u01EA',
  R: '\u0154',
  S: '\u0160',
  T: '\u0162',
  U: '\u00DB',
  V: '\u1E7C',
  W: '\u0174',
  X: '\u1E8C',
  Y: '\u00DD',
  Z: '\u017D',
  a: '\u00E5',
  b: '\u0180',
  c: '\u00E7',
  d: '\u00F0',
  e: '\u00E9',
  f: '\u0192',
  g: '\u011D',
  h: '\u0125',
  i: '\u00EE',
  j: '\u0135',
  k: '\u0137',
  l: '\u013C',
  m: '\u1E41',
  n: '\u00F1',
  o: '\u00F6',
  p: '\u00FE',
  q: '\u01EB',
  r: '\u0155',
  s: '\u0161',
  t: '\u0163',
  u: '\u00FB',
  v: '\u1E7D',
  w: '\u0175',
  x: '\u1E8D',
  y: '\u00FD',
  z: '\u017E',
};

const accentChar = (c: string): string =>
  Object.prototype.hasOwnProperty.call(ACCENT_MAP, c) ? ACCENT_MAP[c]! : c;

const makeExpansionFiller = (padLen: number): string => {
  let out = '';
  for (let k = 0; k < padLen; k++) {
    out += k > 0 && k < padLen - 1 && k % 5 === 0 ? ' ' : '~';
  }
  return out;
};

const pseudoLocalizeInner = (inPlural: boolean, s: string): readonly [string, number] => {
  let out = '';
  let litLen = 0;
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;
    if (c === '{') {
      const closeIdx = findMatchingBrace(s, i);
      if (closeIdx < 0) {
        out += '{';
        litLen++;
        i++;
      } else {
        const inner = s.slice(i + 1, closeIdx);
        const structured = tryParseStructuredBlock(inner);
        if (structured !== undefined) {
          out += `{${structured.argName}, ${structured.kind},`;
          let maxBranchLen = 0;
          const childInPlural = structured.kind === 'plural';
          for (const [sel, body] of structured.branches) {
            const [bText, bLen] = pseudoLocalizeInner(childInPlural, body);
            if (bLen > maxBranchLen) maxBranchLen = bLen;
            out += ` ${sel} {${bText}}`;
          }
          out += '}';
          litLen += maxBranchLen;
        } else {
          out += `{${inner}}`;
        }
        i = closeIdx + 1;
      }
    } else if (inPlural && c === '#') {
      out += '#';
      litLen++;
      i++;
    } else {
      out += accentChar(c);
      litLen++;
      i++;
    }
  }
  return [out, litLen];
};

/**
 * Pseudo-localise a template string with accented Latin characters, ~35% length
 * expansion, and `[... !]` truncation/clipping markers while preserving `{arg}`,
 * `#`, and `{arg, plural/select, ...}` placeholder syntax intact.
 */
export const pseudoLocalize = (text: string): string => {
  const [accented, litLen] = pseudoLocalizeInner(false, text);
  if (litLen === 0) return `[${accented} !]`;
  const padLen = Math.max(1, Math.floor((litLen * 35 + 99) / 100));
  return `[${accented} ${makeExpansionFiller(padLen)} !]`;
};

/**
 * Pseudo-RTL localise a template string by wrapping the expanded pseudo-localised
 * segment in Unicode bidirectional RTL isolate markers (`U+2067` RLI ... `U+2069` PDI).
 */
export const pseudoLocalizeRtl = (text: string): string => `\u2067${pseudoLocalize(text)}\u2069`;

const lookupCatalogTemplate = (
  catalog: Readonly<Record<string, string>>,
  key: string,
): string | undefined => {
  const t: unknown = catalog[key];
  return typeof t === 'string' ? t : undefined;
};

/**
 * Build a catalog-backed `I18nResolver` supporting flat `{argName}`,
 * `{arg, plural, ...}`, and `{arg, select, ...}` templates. Missing keys fall
 * through to `[i18n:<key>]`.
 */
export const makeI18nResolver =
  (catalog: Readonly<Record<string, string>>): I18nResolver =>
  (key, args) => {
    const template = lookupCatalogTemplate(catalog, key);
    return template === undefined ? `[i18n:${key}]` : formatI18nTemplate(template, args);
  };

/**
 * Build a pseudo-localisation `I18nResolver` over a catalog. Accents literal
 * text, applies ~35% length expansion, and wraps each segment in `[... !]`
 * markers while preserving `{arg}` and plural/select placeholders intact before
 * argument substitution. Missing keys fall through to `[i18n:<key>]`.
 */
export const pseudoI18nResolver =
  (catalog: Readonly<Record<string, string>>): I18nResolver =>
  (key, args) => {
    const template = lookupCatalogTemplate(catalog, key);
    return template === undefined
      ? `[i18n:${key}]`
      : formatI18nTemplate(pseudoLocalize(template), args);
  };

/**
 * Build a pseudo-RTL `I18nResolver` over a catalog. Wraps each pseudo-localised
 * expanded segment in Unicode RTL directional isolates (`U+2067` RLI ... `U+2069`
 * PDI) while preserving placeholders intact. Missing keys fall through to
 * `[i18n:<key>]`.
 */
export const pseudoRtlI18nResolver =
  (catalog: Readonly<Record<string, string>>): I18nResolver =>
  (key, args) => {
    const template = lookupCatalogTemplate(catalog, key);
    return template === undefined
      ? `[i18n:${key}]`
      : formatI18nTemplate(pseudoLocalizeRtl(template), args);
  };

/** Resolve a typed `Binding<T>` against the supplied sources. */
export const resolve = <T>(sources: BindingSources, binding: Binding<T>): Resolution<T> =>
  resolveAt(sources, binding, 1);

const resolveAt = <T>(
  sources: BindingSources,
  binding: Binding<T>,
  depth: number,
): Resolution<T> => {
  if (depth > MAX_NODE_DEPTH) {
    return {
      kind: 'Errored',
      message: `Binding nesting depth ${depth} exceeds MAX_NODE_DEPTH = ${MAX_NODE_DEPTH}`,
    };
  }
  switch (binding.kind) {
    case 'Static':
      return { kind: 'Resolved', value: binding.value };
    case 'Query': {
      if (binding.dependsOn !== undefined) {
        for (const dep of binding.dependsOn) ownValue(sources.filters, dep);
      }
      if (binding.name === NOT_PROVIDED_SENTINEL) return { kind: 'NotResolved' };
      const raw = ownValue(sources.queryResults, binding.name);
      if (raw === undefined) return { kind: 'NotResolved' };
      if (isSourceRefusal(raw)) {
        return { kind: 'Errored', message: `Query '${binding.name}' refused: ${raw.reason}` };
      }
      try {
        return { kind: 'Resolved', value: binding.accessor(raw) };
      } catch (ex) {
        return { kind: 'Errored', message: `Query '${binding.name}' accessor threw: ${msg(ex)}` };
      }
    }
    case 'Filter': {
      const raw = ownValue(sources.filters, binding.name);
      if (raw === undefined) {
        // 0.2.0 — the pre-selected-filter gap: an unwritten filter key
        // resolves to the binding's declared default.
        if (binding.defaultValue !== undefined)
          return { kind: 'Resolved', value: binding.defaultValue as T };
        return { kind: 'NotResolved' };
      }
      return { kind: 'Resolved', value: raw as T };
    }
    case 'Selection': {
      const raw = ownValue(sources.selections, binding.nodeId);
      if (raw === undefined) {
        // 0.2.9 (Phase 629) — the pre-selected-row gap: an unwritten selection
        // resolves to the binding's declared default (the projected scalar,
        // not a row) until the user first selects a row on `nodeId`.
        if (binding.defaultValue !== undefined)
          return { kind: 'Resolved', value: binding.defaultValue };
        return { kind: 'NotResolved' };
      }
      try {
        return { kind: 'Resolved', value: binding.accessor(raw) };
      } catch (ex) {
        return { kind: 'Errored', message: `Selection accessor threw: ${msg(ex)}` };
      }
    }
    case 'State': {
      // Phase 1690 (§24.8) — a bare `State`, one the document declared no
      // default for, is UNRESOLVED at an unwritten slot. `State` joins the two
      // arms §24.1 calls its mirrors: `Filter` and `Selection` above already
      // answer this way, and the ruling that made `State` resolve a DECLARED
      // default is the same ruling's other half.
      //
      // This arm used to return `{ Resolved, value: binding.defaultValue }`
      // unconditionally, which at a bare `State` is a RESOLVED `undefined` —
      // so `String(undefined)` reached the DOM as the literal text
      // `undefined`, and a numeric slot read it as a value rather than as
      // absence. `stateDefaultDeclared` is the encoder's own predicate,
      // shared rather than restated: `defaultValue` carries the slot's typed
      // placeholder whether or not the document said anything, so the value
      // alone cannot answer this (Phase 1656).
      const raw = readState(sources, binding.key);
      if (raw !== undefined) return { kind: 'Resolved', value: raw as T };
      if (stateDefaultDeclared(binding)) return { kind: 'Resolved', value: binding.defaultValue };
      return { kind: 'NotResolved' };
    }
    case 'Now': {
      // Phase 765 — the clock is never read here: `sources.now` was resolved
      // host-side once for the whole pass, which is what keeps replay exact.
      //
      // Phase 1533 — the declared GRAIN truncates the instant BEFORE the
      // projection sees it. Before, not after: the projection is the document's
      // cast onto its slot type, and a `Transform` param projecting to a string
      // would otherwise carry a full datetime into `dateDiffDays`, which reads
      // only the leading `YYYY-MM-DD`.
      if (sources.now === undefined || sources.now === '') return { kind: 'NotResolved' };
      const instant =
        binding.grain === undefined ? sources.now : truncateToGrain(binding.grain, sources.now);
      return { kind: 'Resolved', value: binding.project(instant) };
    }
    case 'Computed': {
      // Phase 137: hand the closure a context with typed read access to the
      // live state bag. `sources.state` is authoritative (the same map `State`
      // resolves against); any keys injected via `computedContext` are merged
      // underneath, live state winning on a clash.
      const merged = Object.assign(
        nullProtoRecord<unknown>(),
        sources.computedContext?.state,
        sources.state,
      );
      const ctx = makeBindingContext(merged);
      try {
        return { kind: 'Resolved', value: binding.compute(ctx) };
      } catch (ex) {
        // A DECODED `Computed` has no `fn` to run — the case's whole payload is
        // the closure and it crosses the wire as a sentinel — so its stand-in
        // throws, and the message is surfaced VERBATIM rather than wrapped in
        // "Computed binding threw": the reader needs the remedy, not the
        // mechanism, and the sentence already names the cases that do cross.
        //
        // Matched on `name` rather than `instanceof`: the class is declared in
        // @fuaran-ui/ops, which this package does not depend on, so an identity
        // check would be a check on which copy was loaded.
        if (ex instanceof Error && ex.name === 'WireSurvivabilityError') {
          return { kind: 'Errored', message: ex.message };
        }
        return { kind: 'Errored', message: `Computed binding threw: ${msg(ex)}` };
      }
    }
    case 'Local':
      // A `Binding.Local` resolves (for pure reads) to its initial-source
      // value; the per-field local buffer overlays it at the form layer.
      return resolveAt<T>(sources, binding.local.initialFrom, depth + 1);
    case 'I18n': {
      const resolver = sources.i18nResolver ?? defaultI18nResolver;
      let resolvedArgs: Record<string, unknown> | undefined;
      if (binding.args !== undefined) {
        const bag = nullProtoRecord<unknown>();
        for (const [k, argBinding] of Object.entries(binding.args)) {
          const argRes = resolveAt<unknown>(sources, argBinding as Binding<unknown>, depth + 1);
          if (argRes.kind === 'Resolved') {
            bag[k] = argRes.value;
          } else if (
            argRes.kind === 'Errored' &&
            argRes.message.startsWith('Binding nesting depth')
          ) {
            return argRes as Resolution<T>;
          } else {
            bag[k] = '';
          }
        }
        resolvedArgs = bag;
      }
      const resolved = resolver(binding.key, resolvedArgs);
      if (resolved === `[i18n:${binding.key}]`) return { kind: 'I18nUnresolved', key: binding.key };
      return { kind: 'Resolved', value: resolved as T };
    }
    case 'Format': {
      // Phase 102: resolve the numeric source, then project to a localised
      // string via the browser Intl APIs. Constrained to Binding<string> use.
      const inner = resolveAt<number>(sources, binding.source, depth + 1);
      if (inner.kind !== 'Resolved') return inner as Resolution<T>;
      if (!formatReads(binding.format, inner.value))
        return { kind: 'Errored', message: 'Format source did not resolve to a number' };
      const tag = binding.locale.kind === 'Explicit' ? binding.locale.tag : (sources.locale ?? '');
      // Phase 1533 — `Since` is the one `Format` case whose rendering is a
      // function of the HOST instant as well as of its source, so the delta is
      // taken HERE, where the instant lives, and `formatLocaleValue` stays a
      // pure projection of its arguments. An unset or unreadable instant is
      // `NotResolved`, for the reason `Now` gives above: a relative time taken
      // against an invented "now" is a plausible wrong answer, which is worse
      // than a visible placeholder.
      if (binding.format.kind === 'Since') {
        const nowEpoch = epochSecondsOfInstant(sources.now ?? '');
        if (nowEpoch === undefined) return { kind: 'NotResolved' };
        return {
          kind: 'Resolved',
          value: formatLocaleValue(tag, binding.format, inner.value - nowEpoch) as T,
        };
      }
      return { kind: 'Resolved', value: formatLocaleValue(tag, binding.format, inner.value) as T };
    }
    case 'Transform': {
      // Phase 282 — evaluate the dataframe pipeline client-side as data and
      // resolve to the transformed rows (plain row objects the data-bearing node
      // consumes). Embedded source is inline; a `Ref` (and Join/Union refs) come
      // from `sources.transformRefs`. The param/prune/eval machinery lives in
      // `evalTransformFrame` (extracted for Phase 632, shared with the scalar
      // path); a SCALAR slot (TextSource, Metric/LabelValueRow values) resolves
      // through `resolveScalarWith` instead.
      const frame = evalTransformFrame(sources, binding, depth);
      if (!frame.ok) return { kind: 'Errored', message: frame.error };
      const cache =
        sources.transformCache !== undefined
          ? getInternalTransformCache(sources.transformCache)
          : undefined;
      const rows =
        cache !== undefined ? cache.toRows(frame.value, tableToRows) : tableToRows(frame.value);
      return { kind: 'Resolved', value: rows as T };
    }
    case 'Expr': {
      // Phase 1534 - the scalar expression. This is the GENERIC arm, for a slot
      // that reached the resolver without a coercion; a slot that HAS one -
      // every text and numeric slot - goes through `resolveScalarWith` and gets
      // `cellToText` / `cellToFloat` / `cellToBool` instead. A NULL result is
      // `NotResolved`, matching what the scalar Transform path already does with
      // a null cell: the slot's empty state, not an error.
      const exprCell = evalExprCell(sources, binding, depth);
      if (!exprCell.ok) return { kind: 'Errored', message: exprCell.error };
      if (exprCell.value.kind === 'Null') return { kind: 'NotResolved' };
      return { kind: 'Resolved', value: cellToJsValue(exprCell.value) as T };
    }
    case 'Invoke': {
      // Phase 283/284 — dispatch a host-registered capability for a value. The
      // host invoker resolves (capabilityId, args) to a `Deferred`; map
      // `Pending` → `NotResolved` (the node's `onLoading`), `Ready` → `Resolved`,
      // `Error` → `Errored` (its `onError`) — reusing the `StateBehaviour`
      // surface, no new node. An absent invoker behaves as `Pending`, so the
      // binding shows its loading state until a host wires real dispatch.
      const invoker = sources.capabilityInvoker;
      if (invoker === undefined) return { kind: 'NotResolved' };
      const deferred = invoker(binding.capabilityId, binding.args);
      switch (deferred.kind) {
        case 'Pending':
          return { kind: 'NotResolved' };
        case 'Error':
          return { kind: 'Errored', message: deferred.message };
        case 'Ready':
          return { kind: 'Resolved', value: deferred.value as T };
      }
    }
  }
};

/**
 * The shared Transform evaluation (Phase 282/424 machinery, extracted in Phase
 * 632 so the rows path and the scalar path evaluate identically): resolve each
 * param's scalar `from` binding to a `Cell` and build the evaluation env; a
 * param whose source is `NotResolved` (an unset choice filter) is *unbound* —
 * every `filter` step referencing an unbound param is PRUNED (the one lenient
 * "unset filter ⇒ no constraint" rule — the evaluator stays strict), while a
 * *non-filter* step referencing an unbound param surfaces `UnboundParam`
 * loudly (never silent). A non-scalar / `Errored` param source, a missing
 * `Ref` source, and an evaluator error are all errors.
 *
 * Phase 610 — a param source that resolves to a LIST (a multi-select chip's
 * selection) is a LIST param. It never enters the scalar env: it resolves by
 * SUBSTITUTION through `substituteListParams` (`inParam` → the literal `in`
 * form) before the prune, which is how `fuaran-core#91` specifies a list param
 * rather than as a second evaluation env. An EMPTY selection is UNBOUND rather
 * than `items: []`: "nothing selected" is the absence of a constraint, not a
 * constraint no row satisfies — the same lenient rule an unset scalar chip
 * already gets, so deselecting everything shows the unfiltered table rather
 * than an empty one. A list bound to a name the pipeline reads as a scalar
 * `param` (or a scalar bound to one it reads as `in`/`param`) substitutes
 * nothing and reaches the evaluator's strict `UnboundParam` — loud, never a
 * silent wrong scoping.
 */
const evalTransformFrame = (
  sources: BindingSources,
  binding: Extract<Binding<unknown>, { kind: 'Transform' }>,
  depth = 1,
  useCache = true,
):
  | { readonly ok: true; readonly value: Table }
  | { readonly ok: false; readonly error: string } => {
  if (depth > MAX_NODE_DEPTH) {
    return {
      ok: false,
      error: `Binding nesting depth ${depth} exceeds MAX_NODE_DEPTH = ${MAX_NODE_DEPTH}`,
    };
  }
  const cache =
    useCache && sources.transformCache !== undefined
      ? getInternalTransformCache(sources.transformCache)
      : undefined;
  const refs = sources.transformRefs ?? {};
  const resolveRef: SourceResolver = (name) => {
    const t = ownValue(refs, name);
    return t !== undefined
      ? { ok: true, value: t }
      : { ok: false, error: { kind: 'UnresolvedSource', ref: name } };
  };
  // Phase 818 — a LIVE source resolves its preserved binding against the
  // stores and evaluates over the CURRENT data (row-major store values
  // transpose through the same 815 normalisation the decode-time snapshot
  // used); an unwritten store falls back to the decode-time `initial`, which
  // is what keeps output byte-identical to the snapshot era. Non-tabular live
  // values error loudly, never silently.
  let inputTable: Table | undefined;
  let cacheSource: TransformCacheSource;
  if (binding.source.kind === 'Live') {
    const live = binding.source;
    const r = resolveAt<JsonValue>(sources, live.binding, depth + 1);
    // Phase 1085 — an ABSENT resolved value is the initial snapshot, not an
    // error. A `State` binding with no `defaultValue` on a slot nothing has
    // seeded or written resolves to `undefined` rather than to `NotResolved`,
    // so without this the bare wire spelling `{"$type":"State","key":k}` — the
    // one this phase makes decodable, and the one FUARAN106's own remedy tells
    // an author to write — would refuse where `"defaultValue": []` renders the
    // empty table. Two spellings of "I read this key and carry no data of my
    // own" must resolve alike. Deliberately the quiet arm: FUARAN105 is the
    // pre-emit warning that names the resulting zero, where it can name the key
    // and the remedy, which a bare `undefined` at render time cannot.
    const resolvedAbsent = r.kind === 'Resolved' && (r.value === undefined || r.value === null);
    if (r.kind === 'NotResolved' || resolvedAbsent) {
      if (live.initial.kind !== 'Embedded') {
        return {
          ok: false,
          error: `Transform live source initial snapshot is a non-host-resolved 'ref' ('${live.initial.name}')`,
        };
      }
      inputTable = live.initial.table;
    } else if (r.kind === 'Resolved') {
      const t = prepareLiveSource(r.value);
      if (!t.ok) return { ok: false, error: `Transform live source: ${t.error}` };
      inputTable = t.value;
    } else if (r.kind === 'Errored') {
      return { ok: false, error: `Transform live source errored: ${r.message}` };
    } else {
      return { ok: false, error: `Transform live source is an unresolved i18n key '${r.key}'` };
    }
    cacheSource = {
      kind: 'Live',
      channel: siteChannelOf(live.binding),
      table: inputTable,
    };
  } else {
    const ds = binding.source.source;
    inputTable = ds.kind === 'Embedded' ? ds.table : ownValue(refs, ds.name);
    if (inputTable === undefined) {
      const refName = ds.kind === 'Ref' ? ds.name : '';
      return { ok: false, error: `Transform source ref '${refName}' not provided` };
    }
    cacheSource =
      ds.kind === 'Embedded'
        ? { kind: 'Embedded', table: inputTable }
        : { kind: 'Ref', name: ds.name, table: inputTable };
  }
  const params = binding.params ?? [];
  const env = nullProtoRecord<Cell>();
  const listEnv = nullProtoRecord<readonly Cell[]>();
  let hasListParam = false;
  const unbound = new Set<string>();
  for (const p of params) {
    const r = memberOf(p.field, resolveAt<unknown>(sources, p.from, depth + 1));
    if (r === undefined)
      return {
        ok: false,
        error: `Transform param '${p.name}' field '${p.field}' reads a value that is not an object`,
      };
    if (r.kind === 'Resolved') {
      const cell = objToCell(r.value);
      if (cell !== undefined) {
        env[p.name] = cell;
        continue;
      }
      const cells = objToCells(r.value);
      if (cells === undefined) {
        const whose = p.field === undefined ? '' : ` field '${p.field}'`;
        return {
          ok: false,
          error: `Transform param '${p.name}'${whose} resolved to a non-scalar value`,
        };
      }
      // The empty selection is UNBOUND, not an empty membership set (see above).
      if (cells.length === 0) {
        unbound.add(p.name);
      } else {
        listEnv[p.name] = cells;
        hasListParam = true;
      }
    } else if (r.kind === 'NotResolved') {
      unbound.add(p.name);
    } else if (r.kind === 'Errored') {
      return { ok: false, error: `Transform param '${p.name}' source errored: ${r.message}` };
    } else {
      return {
        ok: false,
        error: `Transform param '${p.name}' source is an unresolved i18n key '${r.key}'`,
      };
    }
  }
  // Bound LIST params substitute BEFORE the prune: a substituted step names no param at
  // all, while an unbound one still names its own, so the one `stepParams` prune below
  // covers both param kinds with no second rule.
  const substituted = hasListParam
    ? substituteListParams(listEnv, binding.pipeline)
    : binding.pipeline;
  const pipeline = substituted.filter(
    (step) => step.kind !== 'filter' || stepParams(step).every((pn) => !unbound.has(pn)),
  );
  const runUncached = ():
    | { readonly ok: true; readonly value: Table }
    | { readonly ok: false; readonly error: string } => {
    const out =
      params.length > 0
        ? evalPipelineWithInEnv(resolveRef, env, pipeline, inputTable)
        : evalPipelineWith(resolveRef, pipeline, inputTable);
    if (!out.ok)
      return { ok: false, error: `Transform evaluation failed: ${evalErrorString(out.error)}` };
    return { ok: true, value: out.value };
  };
  return cache !== undefined
    ? cache.evaluate(cacheSource, env, pipeline, refs, runUncached)
    : runUncached();
};

/**
 * Phase 1534 - evaluate a `Binding.Expr` to ONE cell.
 *
 * It is `evalTransformFrame` over a one-row frame and a two-step pipeline, and
 * that is the whole implementation on purpose: param resolution, the list-param
 * substitution, the unbound-name handling and the evaluator are then literally
 * the same code the pipeline runs, so an expression cannot mean one thing
 * inside a `derive` and another inside an `Expr`. A second evaluator here would
 * be a second thing to specify, certify on five hosts, and keep in step.
 *
 * The frame carries one column of one row so `derive` has a row to produce; the
 * expression never reads it (a `col` reference is refused at decode), and the
 * trailing `project` drops it so what comes back is 1x1 by construction rather
 * than by inspection.
 */
const evalExprCell = (
  sources: BindingSources,
  binding: Extract<Binding<unknown>, { kind: 'Expr' }>,
  depth = 1,
): { readonly ok: true; readonly value: Cell } | { readonly ok: false; readonly error: string } => {
  if (depth > MAX_NODE_DEPTH) {
    return {
      ok: false,
      error: `Binding nesting depth ${depth} exceeds MAX_NODE_DEPTH = ${MAX_NODE_DEPTH}`,
    };
  }
  const unitFrame: Table = {
    schema: [{ name: '__unit', type: 'bool' }],
    columns: [
      {
        name: '__unit',
        type: 'bool',
        data: { kind: 'Bools', values: Uint8Array.of(1), validity: { kind: 'AllValid' } },
      },
    ],
  };
  const asTransform: Extract<Binding<unknown>, { kind: 'Transform' }> = {
    kind: 'Transform',
    source: { kind: 'Data', source: { kind: 'Embedded', table: unitFrame } },
    pipeline: [
      { kind: 'derive', name: '__value', expr: binding.expr },
      { kind: 'project', cols: [{ a: '__value', b: '__value' }] },
    ],
    ...(binding.params !== undefined ? { params: binding.params } : {}),
  };
  const frame = evalTransformFrame(sources, asTransform, depth, false);
  if (!frame.ok) {
    // `evalTransformFrame`'s messages say "Transform"; an author looking at an
    // `Expr` binding has no Transform to look for.
    return {
      ok: false,
      error: frame.error
        .replace(/^Transform /, 'Expr ')
        .replace('Transform evaluation', 'Expr evaluation'),
    };
  }
  const col = frame.value.columns.find((c) => c.name === '__value');
  // The column is there by construction - `derive` writes it and `project`
  // keeps only it - so its ABSENCE is a broken invariant here, never a null
  // result. Defaulting to Null would render the invariant break as the slot's
  // ordinary empty state and hide it completely.
  if (col === undefined || columnLength(col) === 0) {
    const present = frame.value.columns.map((c) => c.name).join(', ');
    return {
      ok: false,
      error: `Expr evaluation produced no result column (columns present: ${present}) - a host defect, not a document one`,
    };
  }
  return { ok: true, value: cellAt(col, 0) };
};

/**
 * One `Cell` as its plain JS value - a `Null` becomes `null`. Hoisted out of
 * `tableToRows` by Phase 1534 so the scalar `Expr` path lowers a cell exactly as
 * a row cell does; two copies of this switch is how a host ends up rendering a
 * date one way inside a grid and another beside it.
 */
export const cellToJsValue = (c: Cell): unknown => {
  switch (c.kind) {
    case 'Int':
    case 'Float':
      return c.value;
    case 'Bool':
      return c.value;
    case 'Str':
    case 'Date':
    case 'Timestamp':
      return c.value;
    // Phase 2001 — an exact decimal stays its canonical TEXT: a JS number would round it.
    case 'Decimal':
      return c.value;
    case 'Null':
      return null;
  }
};

/**
 * One `Cell` as a ROW carries it. Phase 2006: the Transform schema typed this
 * column decimal, so the row keeps that type as a `DecimalCell` rather than a
 * bare string, and the grid, the formatter and the chart read an exact number
 * where they used to read text. Every other cell is `cellToJsValue`'s.
 */
const cellToRowValue = (c: Cell): unknown =>
  c.kind === 'Decimal' ? new DecimalCell(c.value) : cellToJsValue(c);

/**
 * Project an evaluated columnar `Table` into plain row objects (one per row,
 * `{ [columnName]: jsValue }`) - the shape a data-bearing node's source slot
 * consumes. A `Null` cell becomes `null`.
 */
export const tableToRows = (t: Table): Record<string, unknown>[] => {
  const n = t.columns.length > 0 ? columnLength(t.columns[0]!) : 0;
  const rows: Record<string, unknown>[] = [];
  for (let i = 0; i < n; i += 1) {
    const row = nullProtoRecord<unknown>();
    for (const col of t.columns) row[col.name] = cellToRowValue(cellAt(col, i));
    rows.push(row);
  }
  return rows;
};

// ─── Locale-aware formatting (Phase 102, mirrors F# Renderer.Formatting) ──────

const dateStyleLower = (s: string): Intl.DateTimeFormatOptions['dateStyle'] =>
  s.toLowerCase() as Intl.DateTimeFormatOptions['dateStyle'];

// Phase 1810 — the time-of-day half of the style pair, Intl's own spellings.
const timeStyleLower = (s: string): Intl.DateTimeFormatOptions['timeStyle'] =>
  s.toLowerCase() as Intl.DateTimeFormatOptions['timeStyle'];

const relUnitLower = (u: string): Intl.RelativeTimeFormatUnit =>
  u.toLowerCase() as Intl.RelativeTimeFormatUnit;

// ─── Duration / relative-time rendering (Phase 819) ──────────────────────────
//
// Mirrors the F# `Formatting.formatDuration` / `formatRelativeEnglish` exactly
// (shared hand-rolled implementations — a duration is deliberately
// LOCALE-INDEPENDENT, and the cell vocabulary has no locale dimension, so the
// English relative form IS the canonical cell rendering). Rounding is
// half-to-even, matching .NET `round`.

const roundHalfEven = (v: number): number => {
  const f = Math.floor(v);
  const diff = v - f;
  if (diff > 0.5) return f + 1;
  if (diff < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
};

const durationUnitSeconds = (u: DurationUnit): number =>
  u === 'Seconds' ? 1 : u === 'Minutes' ? 60 : 3600;

/** Render `value` (a signed count of `unit`s) per the bounded `DurationStyle`. */
export const formatDuration = (unit: DurationUnit, style: DurationStyle, value: number): string => {
  const totalSeconds = value * durationUnitSeconds(unit);
  const total = roundHalfEven(Math.abs(totalSeconds));
  const sign = totalSeconds < 0 && total > 0 ? '-' : '';
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  let body: string;
  switch (style) {
    case 'Compact':
      // Largest two grains, zero tails omitted: "1h 20m" / "2h" / "5m 30s" /
      // "42s"; zero -> "0s".
      if (hours >= 1) body = minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
      else if (minutes >= 1) body = seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
      else body = `${seconds}s`;
      break;
    case 'Clock':
      // "h:mm:ss" from one hour up, "m:ss" below it.
      body =
        hours >= 1
          ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
          : `${minutes}:${String(seconds).padStart(2, '0')}`;
      break;
    case 'Long': {
      // English words, singular/plural, zero components omitted; zero -> "0 minutes".
      const part = (n: number, word: string): string | undefined =>
        n === 0 ? undefined : n === 1 ? `1 ${word}` : `${n} ${word}s`;
      const parts = [part(hours, 'hour'), part(minutes, 'minute'), part(seconds, 'second')].filter(
        (p): p is string => p !== undefined,
      );
      body = parts.length === 0 ? '0 minutes' : parts.join(' ');
      break;
    }
  }
  return sign + body;
};

/**
 * English relative-time rendering over a signed count of `unit` — "in 2 hours"
 * / "3 minutes ago" / "this minute" (Phase 819).
 */
export const formatRelativeEnglish = (unit: RelativeTimeUnit, value: number): string => {
  const n = roundHalfEven(value);
  const unitWord = unit.toLowerCase();
  if (n === 0) return `this ${unitWord}`;
  const magnitude = Math.abs(n);
  const plural = magnitude === 1 ? unitWord : `${unitWord}s`;
  return n < 0 ? `${magnitude} ${plural} ago` : `in ${magnitude} ${plural}`;
};

// The digit counts a format may name, held to the range the platform takes, as the
// reference host holds them and `formatDecimal` does: `toFixed`, `toPrecision` and
// `Intl` throw a RangeError past it, and the wire carries any 32-bit integer.
const fractionDigits = (digits: number): number => Math.max(0, Math.min(100, digits));
const significantDigits = (digits: number): number => Math.max(1, Math.min(100, digits));

/** What a `DateTime` format shows for a number that is no instant, as the reference does. */
const UNREPRESENTABLE_INSTANT = '(error: not a representable instant)';

// Phase 3064 — bounded LRU caches for Intl formatter instances keyed by
// normalised (locale, options) so multi-row tables and dashboards reuse
// constructed formatters instead of calling `new Intl.*Format(...)` per cell.
const MAX_INTL_CACHE_ENTRIES = 256;

const numberFormatCache = new Map<string, Intl.NumberFormat>();
const dateTimeFormatCache = new Map<string, Intl.DateTimeFormat>();
const relativeTimeFormatCache = new Map<string, Intl.RelativeTimeFormat>();

const getCachedIntl = <T>(cache: Map<string, T>, key: string, create: () => T): T => {
  const hit = cache.get(key);
  if (hit !== undefined) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const created = create();
  if (cache.size >= MAX_INTL_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, created);
  return created;
};

/**
 * A relative time in the platform's own words for the locale. `Intl` throws a
 * RangeError for a count that is not finite, which reads as its own word instead.
 */
const relativeText = (loc: string | undefined, unit: RelativeTimeUnit, count: number): string =>
  Number.isFinite(Number(count))
    ? getCachedIntl(
        relativeTimeFormatCache,
        loc ?? '',
        () => new Intl.RelativeTimeFormat(loc, { numeric: 'auto' }),
      ).format(count, relUnitLower(unit))
    : String(count);

/**
 * Whether a `Format` binding's source can be formatted (Phase 3306). The rows of a
 * calculation cannot, nor can text that is no number where a time is asked for; both
 * threw. The wire's own spelling of a number that is not finite, `'NaN'`, is a number here.
 * Text that is no number still shows `NaN` in a figure, as it did.
 */
const formatReads = (fmt: Format, source: unknown): boolean =>
  !hasNoScalarReading(source) &&
  (typeof source !== 'string' ||
    source === 'NaN' ||
    !Number.isNaN(Number(source)) ||
    (fmt.kind !== 'DateTime' && fmt.kind !== 'RelativeTime' && fmt.kind !== 'Since'));

/** Format a numeric value per a bounded `Format` intent + BCP-47 locale tag. */
export const formatLocaleValue = (localeTag: string, fmt: Format, value: number): string => {
  const loc = localeTag === '' ? undefined : localeTag;
  const fixed = (decimals: number): Intl.NumberFormatOptions => {
    const d = fractionDigits(decimals);
    return {
      minimumFractionDigits: d,
      maximumFractionDigits: d,
    };
  };
  switch (fmt.kind) {
    case 'Number': {
      const d = fmt.decimals !== undefined ? fractionDigits(fmt.decimals) : undefined;
      const key = `${localeTag}|num|${d ?? ''}`;
      return getCachedIntl(
        numberFormatCache,
        key,
        () => new Intl.NumberFormat(loc, d !== undefined ? fixed(d) : {}),
      ).format(value);
    }
    case 'Currency': {
      // Phase 2499 — a present `decimals` overrides the currency's own digits.
      const d = fmt.decimals !== undefined ? fractionDigits(fmt.decimals) : undefined;
      const key = `${localeTag}|cur|${fmt.isoCode}|${d ?? ''}`;
      return getCachedIntl(numberFormatCache, key, () => {
        const opts: Intl.NumberFormatOptions = {
          style: 'currency',
          currency: fmt.isoCode,
          ...(d !== undefined ? fixed(d) : {}),
        };
        return new Intl.NumberFormat(loc, opts);
      }).format(value);
    }
    case 'Percent': {
      const d = fmt.decimals !== undefined ? fractionDigits(fmt.decimals) : undefined;
      const key = `${localeTag}|pct|${d ?? ''}`;
      return getCachedIntl(numberFormatCache, key, () => {
        const opts: Intl.NumberFormatOptions = {
          style: 'percent',
          ...(d !== undefined ? fixed(d) : {}),
        };
        return new Intl.NumberFormat(loc, opts);
      }).format(value);
    }
    case 'DateTime': {
      // Phase 1810 — the platform's own `dateStyle` / `timeStyle` pair: each
      // option rides only when declared, so `timeStyle` alone is a time of day
      // and both together a date-time. Mirrors F# `Formatting.format`.
      const instant = new Date(value * 1000);
      if (Number.isNaN(instant.getTime())) return UNREPRESENTABLE_INSTANT;
      const ds = fmt.dateStyle !== undefined ? dateStyleLower(fmt.dateStyle) : undefined;
      const ts = fmt.timeStyle !== undefined ? timeStyleLower(fmt.timeStyle) : undefined;
      const key = `${localeTag}|${ds ?? ''}|${ts ?? ''}`;
      return getCachedIntl(dateTimeFormatCache, key, () => {
        const opts: Intl.DateTimeFormatOptions = {
          ...(ds !== undefined ? { dateStyle: ds } : {}),
          ...(ts !== undefined ? { timeStyle: ts } : {}),
        };
        return new Intl.DateTimeFormat(loc, opts);
      }).format(instant);
    }
    case 'RelativeTime':
      return relativeText(loc, fmt.unit, value);
    case 'Duration':
      // Phase 819 — locale-independent by design (see formatDuration above):
      // the one Format case with exact cross-host parity.
      return formatDuration(fmt.unit, fmt.style, value);
    case 'Since': {
      // Phase 1533 — `value` is the signed delta in SECONDS the binding
      // resolver already took against the host instant. No clock is read here.
      const [unit, count] = sinceUnitAndCount(fmt.unit, value);
      return relativeText(loc, unit, count);
    }
  }
};

/** Best-effort resolve — returns the value for `Resolved`, otherwise `undefined`. */
export const tryResolve = <T>(sources: BindingSources, binding: Binding<T>): T | undefined => {
  const r = resolve(sources, binding);
  return r.kind === 'Resolved' ? r.value : undefined;
};

/**
 * Phase 3306 — whether a value has no reading as one text or one number: a record
 * with no prototype, which is a row of a calculation (`tableToRows`), or a list
 * that holds one. JavaScript throws on turning it into either.
 *
 * Every other value is left as it is, wrong type or not, so a page that draws keeps
 * its text: an empty table still reads as `''` or `0`, a number in a text field as
 * its digits.
 */
const hasNoScalarReading = (value: unknown): boolean =>
  Array.isArray(value)
    ? value.some(hasNoScalarReading)
    : typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === null;

/**
 * The value of a slot that holds anything but rows: a control's value or options, an
 * address, a colour, a step, a figure. It is `tryResolve`, with two differences.
 *
 * - A value stored under a `State` key reads through `decode`, the field's own payload
 *   decoder (`fieldValue.ts`), so a value of the wrong shape is the control's empty
 *   default. An unwritten key and every other binding resolve as `tryResolve` does.
 * - A calculation (`Binding.Transform`) is a table, which such a slot cannot hold: it is
 *   absent, as in the reference host (Phase 3306).
 *
 * A slot that shows the one cell of a calculation reads it with `tryResolveScalarText`
 * or `tryResolveScalarFloat` instead.
 */
export const tryResolveFieldValue = <T>(
  decode: FieldDecoder<T>,
  sources: BindingSources,
  binding: Binding<T>,
): T | undefined => {
  if (binding.kind === 'State') {
    const stored = readState(sources, binding.key);
    if (stored !== undefined) return decode(stored);
  }
  const value = tryResolve(sources, binding);
  // The one exception: the browser's checkbox and toggle show a calculation's rows as checked.
  // It is kept so that no page that draws today changes.
  return decode !== decodeFieldBool && hasNoScalarReading(value) ? undefined : value;
};

// ─── Scalar-slot resolution (Phase 632) ──────────────────────────────────────
//
// A `Binding.Transform` in a SCALAR slot (a `TextSource.Bound`, a Metric /
// LabelValueRow value) resolves to the lone cell of an exactly-1×1 pipeline
// result — the r42 shape (`filter → project [col] → limit 1`) and the global
// aggregate (`groupBy(keys: [], aggs: [one agg])`) are the two canonical
// terminals; no new wire vocabulary. The rule is LOUD on ambiguity (never a
// silent first cell) and renders absence for an empty result, except a
// trailing global single-`count` groupBy which resolves 0 (the count of
// nothing is 0 — the host completes the SQL global-aggregate semantic the
// strict fold leaves empty). This is a DISTINCT entry point wired at the
// scalar call sites rather than type-directed dispatch inside `resolve` — the
// rows list would otherwise silently render in a text slot. Mirror of the F#
// reference resolver's `resolveScalarWith` / `cellToText` / `cellToFloat`.

type CellCoerce<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

/** Coerce a result cell to a text-slot string (invariant number formatting). */
export const cellToText = (c: Cell): CellCoerce<string> => {
  switch (c.kind) {
    case 'Str':
    case 'Date':
    case 'Timestamp':
      return { ok: true, value: c.value };
    case 'Int':
    case 'Float':
      return { ok: true, value: String(c.value) };
    case 'Bool':
      return { ok: true, value: c.value ? 'true' : 'false' };
    // Phase 2001 — a decimal renders as its canonical text, every digit kept.
    case 'Decimal':
      return { ok: true, value: c.value };
    case 'Null':
      return { ok: false, error: 'Transform yielded a null cell in a text slot' };
  }
};

/** Coerce a result cell to a numeric-slot number. */
export const cellToFloat = (c: Cell): CellCoerce<number> => {
  switch (c.kind) {
    case 'Int':
    case 'Float':
      return { ok: true, value: c.value };
    case 'Str':
      return {
        ok: false,
        error: `Transform yielded a text cell ('${c.value}') in a numeric slot — project a numeric column, or aggregate with count / sum / mean`,
      };
    case 'Bool':
      return { ok: false, error: 'Transform yielded a bool cell in a numeric slot' };
    case 'Date':
    case 'Timestamp':
      return {
        ok: false,
        error: `Transform yielded a date cell ('${c.value}') in a numeric slot — project a numeric column, or aggregate with count / sum / mean`,
      };
    // Phase 2001 — a numeric slot holds a double: the decimal's nearest one, never an infinity.
    case 'Decimal': {
      const f = Number(c.value);
      return Number.isFinite(f)
        ? { ok: true, value: f }
        : {
            ok: false,
            error: `Transform yielded a decimal cell ('${c.value}') past the float range in a numeric slot`,
          };
    }
    case 'Null':
      return { ok: false, error: 'Transform yielded a null cell in a numeric slot' };
  }
};

/**
 * A scalar slot's resolution and the BOUND FIELD its value was read from (Phase
 * 2209, WIRE_FORMAT §3.6.27): a `Transform`'s result has one schema entry, read
 * from the same evaluation as the value, so a slot that shows the field's unit
 * evaluates the pipeline once. Every other binding case has no bound field.
 */
export interface ScalarWithField<T> {
  readonly resolution: Resolution<T>;
  readonly field: SchemaEntry | undefined;
}

/**
 * Resolve a binding in a SCALAR slot, and name the field it was read from:
 * `Binding.Transform` evaluates through the shared frame machinery and
 * interprets the result as one cell (see the section note above); every other
 * binding case resolves exactly as `resolve` and has no bound field. Mirror of
 * the F# reference's `resolveScalarWithField`.
 */
export const resolveScalarWithFieldWith = <T>(
  coerceCell: (c: Cell) => CellCoerce<T>,
  sources: BindingSources,
  binding: Binding<T>,
): ScalarWithField<T> => {
  if (binding.kind !== 'Transform') {
    return { resolution: resolveScalarWith(coerceCell, sources, binding), field: undefined };
  }
  const frame = evalTransformFrame(sources, binding);
  if (!frame.ok) return { resolution: { kind: 'Errored', message: frame.error }, field: undefined };
  const schema = frame.value.schema;
  return {
    resolution: scalarOfFrame(coerceCell, binding, frame.value),
    field: schema.length === 1 ? schema[0] : undefined,
  };
};

/**
 * Resolve a binding in a SCALAR slot: `Binding.Transform` evaluates through
 * the shared frame machinery and interprets the result as one cell (see the
 * section note above); every other binding case resolves exactly as `resolve`.
 */
export const resolveScalarWith = <T>(
  coerceCell: (c: Cell) => CellCoerce<T>,
  sources: BindingSources,
  binding: Binding<T>,
): Resolution<T> => {
  if (binding.kind === 'Expr') {
    // Phase 1534 - the scalar expression in a slot that has a coercion. `Null`
    // is `NotResolved` (the slot's empty state, exactly as a null cell out of a
    // scalar `Transform` is); an unbound param or a type error is `Errored`,
    // never a substituted default - a wrong number rendered confidently is
    // worse than a slot that says it could not be computed.
    const exprCell = evalExprCell(sources, binding);
    if (!exprCell.ok) return { kind: 'Errored', message: exprCell.error };
    if (exprCell.value.kind === 'Null') return { kind: 'NotResolved' };
    const c = coerceCell(exprCell.value);
    return c.ok ? { kind: 'Resolved', value: c.value } : { kind: 'Errored', message: c.error };
  }
  if (binding.kind === 'State') {
    const stored = stateScalar(coerceCell, binding.key, readState(sources, binding.key));
    if (stored !== undefined) return stored;
  }
  if (binding.kind !== 'Transform') return resolve<T>(sources, binding);
  const frame = evalTransformFrame(sources, binding);
  if (!frame.ok) return { kind: 'Errored', message: frame.error };
  return scalarOfFrame(coerceCell, binding, frame.value);
};

/**
 * A wire value written under a State key, read in a SCALAR slot. A form field's
 * seed and an `Action.SetState` write store JSON, and a display node may read
 * the same key: a scalar reads through the slot's own cell coercion, as a
 * Transform's cell does (so a boolean in a text slot is `"true"`, not a React
 * child that renders nothing); a null is the slot's empty state; a composite is
 * refused rather than handed on as an object. Mirror of the reference
 * resolver's `State` arm in `resolveScalarWithField`. `undefined` means "not a
 * wire value": an unwritten key, or a host's own value, resolves as before.
 */
const stateScalar = <T>(
  coerceCell: (c: Cell) => CellCoerce<T>,
  key: string,
  stored: unknown,
): Resolution<T> | undefined => {
  const cell = objToCell(stored);
  if (cell !== undefined) {
    if (cell.kind === 'Null') return { kind: 'NotResolved' };
    const c = coerceCell(cell);
    return c.ok
      ? { kind: 'Resolved', value: c.value }
      : { kind: 'Errored', message: `State '${key}': ${c.error}` };
  }
  if (Array.isArray(stored) || isJsonObject(stored)) {
    return {
      kind: 'Errored',
      message: `State '${key}' holds a composite value, which a scalar slot cannot show`,
    };
  }
  return undefined;
};

const isJsonObject = (v: unknown): boolean => {
  if (typeof v !== 'object' || v === null) return false;
  const proto: unknown = Object.getPrototypeOf(v);
  return proto === null || proto === Object.prototype;
};

/** The one cell a scalar slot reads off an evaluated `Transform` result (the section note above). */
const scalarOfFrame = <T>(
  coerceCell: (c: Cell) => CellCoerce<T>,
  binding: Extract<Binding<unknown>, { kind: 'Transform' }>,
  result: Table,
): Resolution<T> => {
  const colCount = result.columns.length;
  const rowCount = colCount > 0 ? columnLength(result.columns[0]!) : 0;
  if (rowCount === 1 && colCount === 1) {
    const cell = cellAt(result.columns[0]!, 0);
    if (cell.kind === 'Null') return { kind: 'NotResolved' };
    const v = coerceCell(cell);
    return v.ok ? { kind: 'Resolved', value: v.value } : { kind: 'Errored', message: v.error };
  }
  if (rowCount === 0) {
    // The count of nothing is 0: the strict groupBy fold yields zero groups
    // over an empty frame; a trailing global single-`count` aggregate
    // completes to 0 here. Every other empty result is the slot's empty state
    // ("filter matched nothing" renders as absence).
    const last = binding.pipeline[binding.pipeline.length - 1];
    if (
      last !== undefined &&
      last.kind === 'groupBy' &&
      last.keys.length === 0 &&
      last.aggs.length === 1 &&
      last.aggs[0]!.fn === 'count'
    ) {
      const v = coerceCell({ kind: 'Int', value: 0 });
      return v.ok ? { kind: 'Resolved', value: v.value } : { kind: 'Errored', message: v.error };
    }
    return { kind: 'NotResolved' };
  }
  return {
    kind: 'Errored',
    message: `Transform in a scalar slot must yield exactly one row × one column (got ${rowCount}×${colCount}) — end the pipeline with \`project\` to one column + \`limit\` 1 (a row-field lookup), or aggregate with \`groupBy\` keys [] + one agg (count / sum / mean / first)`,
  };
};

/**
 * Phase 1534 - the BOOLEAN coercion, the third of the trio beside `cellToText`
 * and `cellToFloat`. Strict: only a `Bool` cell is a boolean.
 *
 * No truthiness. Zero, the empty string and the text "false" are all refused
 * rather than read as `false`, because every language that has guessed at this
 * has guessed differently, and five hosts agreeing on a rendering is the whole
 * point of the corpus. The vocabulary already carries the total spellings -
 * `isNull` for presence, `=` for a value, `not` for negation - so refusing here
 * costs an author nothing but the explicit operator.
 */
export const cellToBool = (c: Cell): CellCoerce<boolean> => {
  switch (c.kind) {
    case 'Bool':
      return { ok: true, value: c.value };
    case 'Int':
    case 'Float':
    case 'Decimal':
      return {
        ok: false,
        error:
          'a numeric cell is not a boolean - compare it (=, >, isNull) rather than relying on a truthiness rule the hosts do not share',
      };
    case 'Str':
      return {
        ok: false,
        error: `a text cell ('${c.value}') is not a boolean - compare it (=, isNull) rather than relying on a truthiness rule the hosts do not share`,
      };
    case 'Date':
    case 'Timestamp':
      return { ok: false, error: `a date cell ('${c.value}') is not a boolean` };
    case 'Null':
      return { ok: false, error: 'a null cell is not a boolean - test presence with isNull' };
  }
};

/** Scalar-slot resolution for a text slot (`TextSource.Bound` and friends). */
export const resolveScalarText = (
  sources: BindingSources,
  binding: Binding<string>,
): Resolution<string> => resolveScalarWith(cellToText, sources, binding);

/** Scalar-slot resolution for a numeric slot (Metric / LabelValueRow values). */
export const resolveScalarFloat = (
  sources: BindingSources,
  binding: Binding<number>,
): Resolution<number> => resolveScalarWith(cellToFloat, sources, binding);

/**
 * Phase 1534 - scalar-slot resolution for a BOOLEAN slot. Completes the trio so
 * an `Expr` reaches a boolean slot through the same coercion seam a text or
 * numeric one does, rather than through the generic unbox.
 */
export const resolveScalarBool = (
  sources: BindingSources,
  binding: Binding<boolean>,
): Resolution<boolean> => resolveScalarWith(cellToBool, sources, binding);

/** Canonical columnar data (WIRE_FORMAT §3.6.25): an object whose `columns` is an object. */
const isColumnarData = (v: unknown): boolean =>
  typeof v === 'object' &&
  v !== null &&
  !Array.isArray(v) &&
  typeof (v as { readonly columns?: unknown }).columns === 'object' &&
  (v as { readonly columns?: unknown }).columns !== null &&
  !Array.isArray((v as { readonly columns?: unknown }).columns);

/**
 * Resolve a ROWS slot (a `DataGrid` / `Chart` `source`) together with the
 * result schema its columns are read from (Phase 2209). A `Binding.Transform`
 * evaluates ONCE, through the same frame machinery `resolve` uses, and its
 * result's schema rides beside the rows; every other binding case resolves
 * exactly as `resolve` does and has no fields. Mirror of the F# reference's
 * `resolveRowsWithFields`.
 */
export const resolveRowsWithFields = <T>(
  sources: BindingSources,
  binding: Binding<T>,
): { readonly resolution: Resolution<T>; readonly fields: ColumnSchema } => {
  if (binding.kind !== 'Transform') {
    const resolution = resolve(sources, binding);
    // Phase 2976 — a source whose value is a TABLE (canonical columnar data,
    // WIRE_FORMAT §3.6.25) is read as one: its rows are read off it, and its
    // schema — the column order its source states (§3.6.29) — rides beside them,
    // as a `Transform` result's does. Any other value resolves as before.
    if (resolution.kind === 'Resolved' && isColumnarData(resolution.value)) {
      const table = prepareLiveSource(resolution.value);
      if (table.ok) {
        return {
          resolution: { kind: 'Resolved', value: tableToRows(table.value) as T },
          fields: table.value.schema,
        };
      }
    }
    return { resolution, fields: [] };
  }
  const frame = evalTransformFrame(sources, binding);
  if (!frame.ok) return { resolution: { kind: 'Errored', message: frame.error }, fields: [] };
  return {
    resolution: { kind: 'Resolved', value: tableToRows(frame.value) as T },
    fields: frame.value.schema,
  };
};

// ─── A bound field's metadata at the read sites (Phase 2209) ─────────────────
//
// WIRE_FORMAT §3.6.27, stated once for both renderers: where a slot reads a
// value from a field that states a `label` or a `unit` (§3.6.26), the renderer
// shows them — a header reads "Payload mass (kg)", an axis names its unit, a KPI
// value carries it, and an accessible name says it. The tree's own text always
// wins; the field supplies only what the tree left unstated. Every clause fires
// only on a STATED label or unit, so a document whose fields state none renders
// byte-for-byte as it did before. Twin of the F# reference's
// `BindingResolver.FieldDisplay`; the two must not diverge.

/**
 * The unit text a renderer shows: the field's canonical unit text, unless it
 * states none or states the dimensionless `1` — a pure number, where "(1)"
 * beside it would tell a reader nothing.
 */
export const fieldUnitText = (field: SchemaEntry): string | undefined =>
  field.unit !== undefined && field.unit !== '1' ? field.unit : undefined;

/** The label when stated and non-empty, else the column name. */
export const fieldDisplayName = (field: SchemaEntry): string =>
  field.label !== undefined && field.label !== '' ? field.label : field.name;

/**
 * The column title — `Payload mass (kg)` — which EXISTS only when the field
 * states a non-empty label or has a unit text. `undefined` is the renderer's cue
 * to draw exactly what it drew before §3.6.27.
 */
export const fieldColumnTitle = (field: SchemaEntry): string | undefined => {
  const unit = fieldUnitText(field);
  if (unit !== undefined) return `${fieldDisplayName(field)} (${unit})`;
  return field.label !== undefined && field.label !== '' ? field.label : undefined;
};

const titleOf = (fields: ColumnSchema, name: string): string | undefined => {
  const field = fields.find((f) => f.name === name);
  return field === undefined ? undefined : fieldColumnTitle(field);
};

/**
 * Phase 1909 — the field a column's DATA is read through. `undefined` on an
 * ACTION column (cell kind `Button` / `ButtonGroup`), whose cell draws its own
 * label and never displays a field — an action column carries no field, and a
 * pre-existing tree that still declares one keeps rendering while sort ignores
 * it. Parity with the reference's `GridColumn.dataField`. (Here since Phase 2209,
 * where a header reads it too; `render/Visualisation.tsx` re-exports it.)
 */
export const dataFieldOf = <TMsg>(col: ColumnErased<TMsg>): string | undefined =>
  col.kind.kind === 'Button' || col.kind.kind === 'ButtonGroup' ? undefined : col.field;

/**
 * A grid spec with each EMPTY header of a data column replaced by its bound
 * field's column title. A non-empty `label` is the author's header and is kept
 * verbatim; an action column reads no field. With no fields — a source that is
 * not a `Transform` — the spec is returned as it came.
 */
export const withColumnHeaders = <
  TMsg,
  S extends { readonly columns: readonly ColumnErased<TMsg>[] },
>(
  fields: ColumnSchema,
  spec: S,
): S => {
  if (fields.length === 0) return spec;
  return {
    ...spec,
    columns: spec.columns.map((col) => {
      if (col.label !== '') return col;
      const name = dataFieldOf(col);
      const title = name === undefined ? undefined : titleOf(fields, name);
      return title === undefined ? col : { ...col, label: title };
    }),
  };
};

/**
 * A chart spec with each ABSENT axis title filled from its bound field's column
 * title: x from `xField`, y from the first of `yFields` (the field the
 * capitalised fallback names). A filled title is a STATED one, so it draws on a
 * temporal x axis too. A declared title, whatever its arm, wins.
 *
 * Phase 3126 — where the series are stated one by one, each value axis is named
 * from the first series read against it, whose own label wins as a title does. An
 * axis of shares measures no column, so none names it.
 */
export const withAxisTitles = <TMsg>(
  fields: ColumnSchema,
  spec: ChartSpec<TMsg>,
): ChartSpec<TMsg> => {
  if (fields.length === 0) return spec;
  const fill = (declared: TextSource | undefined, name: string | undefined) => {
    if (declared !== undefined || name === undefined) return declared;
    const title = titleOf(fields, name);
    return title === undefined ? undefined : ({ kind: 'Literal', value: title } as TextSource);
  };
  const firstOn = (secondary: boolean): string | undefined => {
    if (spec.series === undefined) return secondary ? undefined : spec.yFields[0];
    const first = spec.series.find((s) => (s.axis === 'Secondary') === secondary);
    return first?.label === undefined ? first?.field : undefined;
  };
  const xTitle = fill(spec.xTitle, spec.xField);
  const yTitle = fill(spec.yTitle, spec.normalized === true ? undefined : firstOn(false));
  const y2Title = fill(spec.y2Title, firstOn(true));
  return {
    ...spec,
    ...(xTitle !== undefined ? { xTitle } : {}),
    ...(yTitle !== undefined ? { yTitle } : {}),
    ...(y2Title !== undefined ? { y2Title } : {}),
  };
};

/**
 * The unit a read VALUE carries: the bound field's unit text, where the slot's
 * format does not state a unit of its own. `Currency`, `Percent`, `Duration`,
 * `RelativeTime` and `DateTime` already say what the figure is, and `Custom` is
 * the host's — a second unit would contradict or repeat.
 */
export const valueUnit = (
  format: CellFormat,
  field: SchemaEntry | undefined,
): string | undefined => {
  if (field === undefined) return undefined;
  switch (format.kind) {
    case 'None':
    case 'Number':
    case 'SignificantDigits':
      return fieldUnitText(field);
    case 'Currency':
    case 'Percent':
    case 'DateTime':
    case 'Duration':
    case 'RelativeTime':
    case 'Custom':
      return undefined;
  }
};

/** `text` followed by a space and `unit`, when there is one. */
export const withUnit = (unit: string | undefined, text: string): string =>
  unit === undefined ? text : `${text} ${unit}`;

/**
 * A caption the tree left EMPTY, filled with the bound field's display name when
 * the field states metadata (it has a column title). A non-empty caption is the
 * author's and is returned unchanged.
 */
export const fieldCaption = (field: SchemaEntry | undefined, explicitCaption: string): string =>
  explicitCaption !== '' || field === undefined || fieldColumnTitle(field) === undefined
    ? explicitCaption
    : fieldDisplayName(field);

// ─── Conditional presence and predicate branching (Phase 1535) ───────────────
//
// Two decisions a renderer takes BEFORE it draws anything. Both live here
// rather than in either render module because the client and the server must
// agree byte-for-byte on them: a node one draws and the other omits is a
// hydration mismatch, and the whole point of SSR parity is that neither gets to
// have its own opinion.

/**
 * The resolution of a node's `visible` predicate, or `undefined` when the node
 * declares none.
 *
 * `undefined` is NOT the same as an unresolved predicate. A node with no
 * `visible` slot has nothing to say and nothing to warn about; a node whose
 * predicate could not be resolved has a broken document behind it, and a host
 * may want to say so.
 */
export const nodeVisibility = (
  sources: BindingSources,
  node: Node<unknown>,
): Resolution<boolean> | undefined =>
  node.visible === undefined ? undefined : resolveScalarBool(sources, node.visible);

/**
 * THE rule for whether a node reaches the output at all.
 *
 * A node is removed ONLY on a resolved `false`. Absent, `NotResolved` and
 * `Errored` all render, and that asymmetry is the design rather than a leniency:
 * a `false` is an author saying "not now", and every other outcome is the
 * renderer failing to answer the question. Content that vanishes because a
 * source was missing is the one failure a reader cannot see, cannot report and
 * cannot work around.
 */
export const isNodeVisible = (sources: BindingSources, node: Node<unknown>): boolean => {
  const v = nodeVisibility(sources, node);
  return v === undefined || v.kind !== 'Resolved' || v.value;
};

/**
 * First-match-wins case selection for a `Switch`, over BOTH kinds of case: a
 * literal `match` compared against the already-resolved selector, and a `when`
 * predicate evaluated here.
 *
 * `selector` is the switch's resolved `on` value (`undefined` when it did not
 * resolve). A predicate case ignores it entirely — which is why a switch whose
 * cases are all predicates needs no selector at all.
 *
 * A predicate case is taken ONLY on a resolved `true`; `false`, `NotResolved`
 * and `Errored` all fall through to the next case and ultimately to `default`.
 * Note this is the OPPOSITE default from `isNodeVisible` above, and deliberately
 * so: falling through here lands on a `default` branch the author wrote, so no
 * content disappears — whereas a node with no `visible` verdict has no fallback.
 *
 * A case carrying neither `match` nor `when` can never be selected. The decoder
 * refuses that shape and FUARAN142 reports it pre-emit, so it is unreachable
 * from the wire; it is handled rather than asserted away because a tree built
 * in-process can still hold one.
 */
export const selectSwitchCase = <TMsg>(
  sources: BindingSources,
  selector: string | undefined,
  cases: readonly SwitchCase<TMsg>[],
): Node<TMsg> | undefined => {
  for (const c of cases) {
    if (c.match !== undefined) {
      if (selector !== undefined && c.match === selector) return c.child;
      continue;
    }
    if (c.when === undefined) continue;
    const r = resolveScalarBool(sources, c.when);
    if (r.kind === 'Resolved' && r.value) return c.child;
  }
  return undefined;
};

/** Best-effort scalar text resolution — the `tryResolve` twin for text slots. */
export const tryResolveScalarText = (
  sources: BindingSources,
  binding: Binding<string>,
): string | undefined => {
  const r = resolveScalarText(sources, binding);
  return r.kind === 'Resolved' ? r.value : undefined;
};

/** Best-effort scalar float resolution — the `tryResolve` twin for numeric slots. */
export const tryResolveScalarFloat = (
  sources: BindingSources,
  binding: Binding<number>,
): number | undefined => {
  const r = resolveScalarFloat(sources, binding);
  return r.kind === 'Resolved' ? r.value : undefined;
};

/**
 * Defensive array coercion. Collection-valued bindings (option lists, grid /
 * chart / map sources, tuples) wire-encode to an opaque sentinel — `<opaque>`
 * — because the value is a closure-backed accessor result, not serialisable
 * data. A decoded tree therefore resolves such a binding to a non-array
 * sentinel; the renderer treats anything that is not a real array as empty,
 * exactly as the F# renderer's `Option.defaultValue []` falls back. Authored
 * (non-decoded) trees carry real arrays and pass through unchanged.
 */
export const asArray = <T>(value: unknown): readonly T[] =>
  Array.isArray(value) ? (value as readonly T[]) : [];

/**
 * One resolved float SEQUENCE as readings, per WIRE_FORMAT.md §24.7 (Phase 1704).
 *
 * ONE READING PER ELEMENT, always. Each element is read by §7's rule for a float
 * — a JSON number, or one of the three quoted sentinels `"NaN"` / `"Infinity"` /
 * `"-Infinity"` — and an element that is neither reads as `NaN`, which says
 * "there is no number here" in the position where the number is not. A value
 * that is not a sequence at all resolves to the empty series, which is the
 * UNRESOLVED case and unchanged.
 *
 * This is deliberately NOT `asArray<number>`, and the difference is the whole
 * point of the rule. `asArray` hands the elements on with a type assertion, so a
 * store carrying `["3.5"]` reached the geometry as a string and JavaScript's own
 * arithmetic coercion decided what it meant — an accept set belonging to this
 * RUNTIME rather than to the format, which also takes `"0x10"` and the empty
 * string. Two consequences followed. The same store drew different pictures on
 * two conformant hosts. And it contradicted this tier's own decoder, which types
 * a float-sequence element and refuses exactly these spellings (`WRONG_TYPE`;
 * `reject/reject-spark-element-nonnumeric`, and
 * `reject/reject-spark-element-sentinel-case` for a mis-cased `"nan"`) — so the
 * two halves of one slot disagreed about what a number is.
 */
export const floatSeries = (value: unknown): readonly number[] =>
  Array.isArray(value)
    ? value.map((element) => {
        if (typeof element === 'number') return element;
        if (element === 'NaN') return Number.NaN;
        if (element === 'Infinity') return Number.POSITIVE_INFINITY;
        if (element === '-Infinity') return Number.NEGATIVE_INFINITY;
        return Number.NaN;
      })
    : [];

const msg = (ex: unknown): string => (ex instanceof Error ? ex.message : String(ex));

// ─── Text-source rendering ───────────────────────────────────────────────────

/** Render a `TextSource` to a plain string against the supplied sources. */
export const renderText = (sources: BindingSources, text: TextSource): string => {
  switch (text.kind) {
    case 'Literal':
      return text.value;
    case 'Bound':
      // Phase 632 — text slots resolve through the scalar path, so a
      // `Binding.Transform` yields its 1×1 result cell (never the rows list).
      return tryResolveScalarText(sources, text.binding) ?? '';
    case 'I18n': {
      const template = i18nTemplate(sources, text.key);
      if (template === undefined) return `[i18n:${text.key}]`;
      const entries = Object.entries(text.args);
      if (entries.length === 0) return formatI18nTemplate(template);
      const resolvedArgs = nullProtoRecord<unknown>();
      for (const [k, v] of entries) {
        resolvedArgs[k] = i18nArgText(sources, v);
      }
      return formatI18nTemplate(template, resolvedArgs);
    }
  }
};

/**
 * Phase 1661 — the display string ONE `TextSource.I18n` argument substitutes
 * into its template.
 *
 * A LITERAL argument — `Static` carrying a value, which is what the bare wire
 * form decodes to and what every pre-1661 document carries — projects through
 * exactly the rule this slot used before it was widened, so no existing caption
 * changes a character. Any other arm resolves through the same store-reading
 * path, and an unresolvable one substitutes the empty string rather than leaving
 * `{name}` visible in the sentence: the `Bound` arm's degradation one level down.
 */
const i18nArgText = (sources: BindingSources, arg: Binding<JsonValue>): string => {
  if (arg.kind === 'Static' && arg.value !== null && arg.value !== undefined) {
    return jsonToString(arg.value);
  }
  const r = resolve<unknown>(sources, arg as Binding<unknown>);
  return r.kind === 'Resolved' ? jsonToString(r.value as JsonValue) : '';
};

/**
 * Phase 1536 — resolve a `TextSource` for a slot where an UNRESOLVED source
 * must not degrade into a value; `undefined` when it does not resolve.
 *
 * `renderText` above is the RENDERING dispatch and its degradations are right
 * for rendering: an unresolved binding renders empty (an empty label, not a
 * broken page) and a missing translation renders the loud `[i18n:<key>]`
 * sentinel so it is visible in the UI. Both are the wrong answer for a
 * DESTINATION — navigating to `''` is navigating to the current document with
 * its query and fragment stripped, and `[i18n:route]` is a relative path a
 * permissive policy would fetch.
 *
 * It deliberately does not judge the resolved string: whether a destination is
 * permitted is `checkDestination`'s question, asked after this one and never
 * instead of it.
 */
export const tryResolveTextSource = (
  sources: BindingSources,
  text: TextSource,
): string | undefined => {
  switch (text.kind) {
    case 'Literal':
      return text.value;
    case 'Bound':
      return tryResolveScalarText(sources, text.binding);
    case 'I18n':
      return i18nTemplate(sources, text.key) === undefined ? undefined : renderText(sources, text);
  }
};

const jsonToString = (v: JsonValue): string => {
  if (v === null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return JSON.stringify(v);
};

// ─── Number / cell formatting (mirrors Render.fs formatNumber / renderCellValue)

/**
 * Phase 2490 — the `Format` case and resolved tag a figure's present `locale`
 * routes to; `undefined` for a figure without one and for every other case.
 * `Ambient` reads the render's ambient locale, as `Binding.Format` does.
 */
const figureLocale = (
  format: CellFormat,
  ambientLocale: string,
): { readonly tag: string; readonly fmt: Format } | undefined => {
  if (format.kind !== 'Number' && format.kind !== 'Currency' && format.kind !== 'Percent')
    return undefined;
  const loc = format.locale;
  if (loc === undefined) return undefined;
  const tag = loc.kind === 'Explicit' ? loc.tag : ambientLocale;
  switch (format.kind) {
    case 'Number':
      return {
        tag,
        fmt:
          format.decimals !== undefined
            ? { kind: 'Number', decimals: format.decimals }
            : { kind: 'Number' },
      };
    case 'Currency':
      return {
        tag,
        fmt:
          format.decimals !== undefined
            ? { kind: 'Currency', isoCode: format.code, decimals: format.decimals }
            : { kind: 'Currency', isoCode: format.code },
      };
    case 'Percent':
      return {
        tag,
        fmt:
          format.decimals !== undefined
            ? { kind: 'Percent', decimals: format.decimals }
            : { kind: 'Percent' },
      };
  }
};

/**
 * Format a numeric value per a `CellFormat`. A figure carrying a `locale` renders
 * through `formatLocaleValue` (Phase 2490); every other one is the locale-free
 * projection.
 */
export const formatNumber = (format: CellFormat, value: number, ambientLocale = ''): string => {
  const located = figureLocale(format, ambientLocale);
  if (located !== undefined) return formatLocaleValue(located.tag, located.fmt, value);
  switch (format.kind) {
    case 'None':
      return numToString(value);
    case 'Number':
      if (format.decimals !== undefined) return value.toFixed(fractionDigits(format.decimals));
      return Number.isInteger(value) ? value.toFixed(0) : numToString(value);
    case 'Currency':
      return `${format.code} ${value.toFixed(fractionDigits(format.decimals ?? 2))}`;
    case 'Percent':
      if (format.decimals !== undefined)
        return `${(value * 100).toFixed(fractionDigits(format.decimals))}%`;
      return `${(value * 100).toFixed(1)}%`;
    case 'SignificantDigits':
      return Number(value.toPrecision(significantDigits(format.digits))).toString();
    case 'DateTime':
      return numToString(value);
    case 'Duration':
      return formatDuration(format.unit, format.style, value);
    case 'RelativeTime':
      return formatRelativeEnglish(format.unit, value);
    case 'Custom':
      return format.format({ kind: 'Numeric', value });
  }
};

const numToString = (value: number): string => String(value);

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** Format a `CellValue` per its `CellFormat` (used by Grid cells). */
export const renderCellValue = (
  format: CellFormat,
  value: CellValue,
  ambientLocale = '',
): string => {
  if (format.kind === 'Custom') return format.format(value);
  switch (value.kind) {
    case 'Numeric':
      return formatNumber(format, value.value, ambientLocale);
    // Phase 2006 — from the digits, never through a number.
    case 'Decimal': {
      // Phase 2490 — a located figure's locale formatter takes a number, so the
      // canonical text converts once, here, at that boundary.
      const located = figureLocale(format, ambientLocale);
      return located !== undefined
        ? formatLocaleValue(located.tag, located.fmt, Number(value.value))
        : formatDecimal(format, value.value);
    }
    case 'Text':
      return value.value;
    case 'Bool':
      return value.value ? 'true' : 'false';
    case 'Date': {
      const d = value.value;
      return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    }
    case 'Empty':
      return '';
  }
};

// ─── Tree state (Phase 1120) ─────────────────────────────────────────────────
//
// The three readers and the two derivations a `Tree` needs, held HERE rather
// than in either render leg, because the server rendering and the client's
// first frame must agree on which rows are open, which row is focusable, and
// what "visible" means. A hydrating client that disagreed would replace the
// server's rows. Port of the F# `BindingResolver` tree helpers.

/**
 * The rows a `Tree` currently has OPEN, read off the named State key.
 *
 * The shape the specification fixes for that slot is a JSON ARRAY OF ROW IDS —
 * an array and not a per-row map, because the question the host asks is set
 * membership over a hierarchy it walks, and a set has one spelling where a map
 * of booleans has two for "closed".
 *
 * Every non-conforming shape reads as the EMPTY SET rather than as an error: a
 * key holding a number, an object, or an array with non-string members is a
 * host's state slot, not a wire document, so there is nothing here to refuse and
 * refusing would blank a tree over a value the reader never authored. Non-string
 * members are dropped individually for the same reason — `["a", 3, "b"]` still
 * says two true things.
 */
export const readExpandedItems = (
  sources: BindingSources,
  key: string | undefined,
): ReadonlySet<string> => {
  if (key === undefined) return new Set<string>();
  const raw = readState(sources, key);
  if (!Array.isArray(raw)) return new Set<string>();
  return new Set(raw.filter((v): v is string => typeof v === 'string'));
};

/**
 * The row a `Tree` currently has SELECTED, read off the named State key. The
 * fixed shape is a bare row-id STRING, so `undefined` covers both an unset key
 * and a key holding anything else, on `readExpandedItems`' reasoning.
 */
export const readSelectedItem = (
  sources: BindingSources,
  key: string | undefined,
): string | undefined => {
  if (key === undefined) return undefined;
  const raw = readState(sources, key);
  return typeof raw === 'string' && raw !== '' ? raw : undefined;
};

/**
 * Is this row's SUBTREE shown?
 *
 * A tree naming NO expansion key renders FULLY EXPANDED, and that is the
 * grid-behaviour rule read straight across rather than a special case: a grid
 * with no sort state key still honours its declared order, because an initial
 * presentation without interactive re-ordering is a legitimate shape.
 */
export const treeItemExpanded = (
  expandedKeyNamed: boolean,
  expanded: ReadonlySet<string>,
  item: TreeItem,
): boolean => item.children.length > 0 && (!expandedKeyNamed || expanded.has(item.id));

/**
 * Every row a reader can currently see, in document order: the roots, and the
 * descendants of every open row.
 */
export const visibleTreeItems = (
  expandedKeyNamed: boolean,
  expanded: ReadonlySet<string>,
  items: readonly TreeItem[],
): readonly TreeItem[] =>
  items.flatMap((item) => [
    item,
    ...(treeItemExpanded(expandedKeyNamed, expanded, item)
      ? visibleTreeItems(expandedKeyNamed, expanded, item.children)
      : []),
  ]);

/**
 * Which row carries `tabindex="0"`.
 *
 * The WAI-ARIA tree pattern is ONE tab stop, not one per row, so exactly one
 * visible row is in the sequential focus order and the arrow keys move within
 * the widget. That is the property no `List` + `Disclosure` composition has, and
 * it is computed off STATE alone so both legs put it on the same row.
 *
 * The selected row wins when it is visible; otherwise the first visible row
 * does. A selection scrolled out of view by its parent being closed is not a
 * focus target — tabbing into the widget must land somewhere the reader can see.
 */
export const focusableTreeItem = (
  expandedKeyNamed: boolean,
  expanded: ReadonlySet<string>,
  selected: string | undefined,
  items: readonly TreeItem[],
): string | undefined => {
  const visible = visibleTreeItems(expandedKeyNamed, expanded, items);
  if (selected !== undefined && visible.some((i) => i.id === selected)) return selected;
  return visible[0]?.id;
};

/**
 * Phase 1110 — which track entries keep their `default` election.
 *
 * At most ONE default per KIND survives, FIRST election wins. A document
 * electing two default captions tracks is legal bytes — the decoder does not
 * refuse it, because a lenient host would render it anyway and HTML leaves the
 * case undefined — so the HOST resolves it, and every host resolves it the same
 * way. The track is still emitted; only its claim on the menu is dropped.
 */
export const electedDefaultTracks = (tracks: readonly TrackEntry[]): readonly boolean[] => {
  const claimed = new Set<string>();
  return tracks.map((t) => {
    if (!t.default || claimed.has(t.kind)) return false;
    claimed.add(t.kind);
    return true;
  });
};

/** Phase 1110 — the lower-case HTML token for a wire `TrackKind`. */
export const trackKindToken = (kind: TrackKind): string => kind.toLowerCase();

/**
 * Phase 1116 — the HTML `capture` keyword for a wire `CaptureSource`.
 *
 * The keywords name a camera FACING, so the projection is `Camera` →
 * `environment` and `Microphone` → `user`: both are conforming keywords, the
 * facing constrains only a camera, and a host MUST NOT emit the device name
 * itself, which is not a keyword and is non-conforming markup.
 */
export const captureKeyword = (source: CaptureSource): string =>
  source === 'Camera' ? 'environment' : 'user';

// ─── Rating / Tokens / Colour models (Phases 1121, 1130) ─────────────────────
//
// The arithmetic and the projections a `Rating`, a `Tokens` field and a `Color`
// field need, held HERE rather than in either render leg. Both legs read them,
// so a static rendering and a hydrated one cannot disagree about which star is
// half-full or how a token list spells itself in a text box. Port of the F#
// `RatingModel` / `TokensModel` / `HexColor`.

/** The entry granularity: a half-star control moves by 0.5, a whole-star by 1. */
export const ratingStep = (allowHalf: boolean): number => (allowHalf ? 0.5 : 1);

/**
 * Hold a value inside `0 .. max`. NaN reads as 0 rather than propagating: a
 * rating is a magnitude, and there is no position on the scale that "not a
 * number" names.
 */
export const ratingClamp = (max: number, value: number): number =>
  Number.isNaN(value) ? 0 : value < 0 ? 0 : value > max ? max : value;

/** The nearest enterable position, clamped to the scale. */
export const ratingSnap = (allowHalf: boolean, max: number, value: number): number => {
  const s = ratingStep(allowHalf);
  return ratingClamp(max, Math.round(value / s) * s);
};

/**
 * How full each of the `max` positions is, in `0 .. 1`.
 *
 * A FRACTIONAL value renders as a partial position rather than rounding, and
 * that is normative: the commonest rating a reader sees is an AVERAGE arriving
 * through a `Query` binding, and rounding it would show the reader a figure the
 * document did not state.
 */
export const ratingFills = (max: number, value: number): readonly number[] => {
  const v = ratingClamp(max, value);
  return Array.from({ length: max }, (_, i) => {
    const filled = v - i;
    return filled <= 0 ? 0 : filled >= 1 ? 1 : filled;
  });
};

/**
 * The whole reading — "3.5 out of 5". `aria-valuetext` is the only ARIA member
 * that can announce a fraction at all, and it is what a display-only rating
 * carries as its accessible name.
 */
export const ratingValueText = (max: number, value: number): string => {
  const v = ratingClamp(max, value);
  const shown =
    Math.abs(v - Math.round(v)) < 1e-9 ? String(Math.round(v)) : String(Number(v.toFixed(2)));
  return `${shown} out of ${max}`;
};

/** The per-position class fragment: empty, full, or partially filled. */
export const ratingFillClass = (fill: number): string =>
  fill <= 0
    ? 'fuaran-rating-star-empty'
    : fill >= 1
      ? 'fuaran-rating-star-full'
      : 'fuaran-rating-star-partial';

/**
 * The token list as the static floor's single text input spells it.
 *
 * The separator lives here and not at the call site, so the projection and its
 * inverse cannot drift apart.
 */
export const tokensToCommaSeparated = (tokens: readonly string[]): string => tokens.join(', ');

/**
 * The inverse. Empty entries are dropped and duplicates collapse — a token list
 * the reader SEES as chips cannot honestly carry two identical ones, and the
 * text floor is the one place a reader can type them.
 */
export const tokensFromCommaSeparated = (text: string): readonly string[] => {
  const seen = new Set<string>();
  return text
    .split(',')
    .map((t) => t.trim())
    .filter((t) => t !== '' && !seen.has(t) && (seen.add(t), true));
};

/**
 * `true` for the canonical `#rrggbb` form and nothing else — six hex digits
 * after a `#`, either case.
 *
 * Deliberately STRICT. `<input type="color">` holds exactly this form: it cannot
 * carry `#fff`, `rebeccapurple`, `rgb(0 0 0)` or an alpha channel, and a control
 * that silently narrowed one of those would be answering a question the author
 * did not ask. Case is accepted and never rewritten — the browser lower-cases on
 * its own, at the DOM, where that is its business.
 */
export const isHexColor = (text: string): boolean => /^#[0-9a-fA-F]{6}$/.test(text);

/**
 * Can an omitted handler's write-back reach this value slot?
 *
 * A `State` or `Filter` binding is writable, so a control with no handler still
 * changes something; every other binding is read-only, and a control over one is
 * a DISPLAY. The rating floor turns on exactly this: a slider a reader can focus
 * and can never move is a fake affordance, and the honest markup for a picture of
 * a score is a picture.
 */
export const isWriteBackTarget = <T>(binding: Binding<T>): boolean =>
  binding.kind === 'State' || binding.kind === 'Filter';
