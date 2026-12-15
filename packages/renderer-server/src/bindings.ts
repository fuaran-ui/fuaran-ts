// ============================================================================
//  @fuaran-ui/renderer-server/bindings — binding resolution + text / number /
//  cell formatting.
//
//  The behavioural twin of @fuaran-ui/renderer's bindings module (React-free,
//  but only reachable through the React barrel). Kept local so the server
//  renderer carries no React dependency. The server resolves bindings exactly as
//  the client does: `Static` bindings resolve to their value; `Query` / `Filter`
//  / `Selection` resolve from host-supplied sources or fall back; `State`
//  resolves to its default. Locale-aware `Intl` formatting matches the client.
//
//  A hand twin drifts, and this one did (Phase 1931: list params and the
//  `WireSurvivabilityError` text). `test/bindingsParity.test.ts` now resolves
//  every binding of every corpus node fixture through BOTH modules and fails on
//  any difference, so "matches the client" is asserted rather than claimed.
// ============================================================================

import type {
  Binding,
  BindingContext,
  CapabilityInvoker,
  Cell,
  CellFormat,
  CellValue,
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
  evalPipelineWith,
  evalPipelineWithInEnv,
  liveValueToTable,
  stepParams,
  substituteListParams,
  type SourceResolver,
  formatDecimal,
} from '@fuaran-ui/ops';
import type { FieldDecoder } from '@fuaran-ui/renderer';

/**
 * Coerce a resolved scalar to a `Cell` for a `Transform` param env (Phase 424).
 * Every numeric arm yields `Float` (JS int/float are indistinguishable, keeping
 * it cross-host-deterministic with the F# resolver). Non-scalar → `undefined`.
 */
const objToCell = (v: unknown): Cell | undefined => {
  if (typeof v === 'string') return { kind: 'Str', value: v };
  if (typeof v === 'boolean') return { kind: 'Bool', value: v };
  if (typeof v === 'number') return { kind: 'Float', value: v };
  if (v === null) return { kind: 'Null' };
  return undefined;
};

/**
 * Coerce a resolved LIST to a `Cell[]` for a `Transform` LIST param (Phase 610)
 * — a multi-select chip's selection. Element coercion is `objToCell`'s; a
 * non-array, or an array holding a non-scalar item, is `undefined` and stays the
 * loud "non-scalar value" error. Ported by Phase 1931: this tier used to refuse
 * every list param, so a chip-filtered table painted an error on first paint and
 * the table after hydration.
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

/** Data sources the renderer consults when it encounters a binding. */
export interface BindingSources {
  readonly queryResults?: Readonly<Record<string, unknown>>;
  readonly state?: Readonly<Record<string, unknown>>;
  readonly filters?: Readonly<Record<string, unknown>>;
  readonly selections?: Readonly<Record<string, unknown>>;
  /**
   * The current instant the host furnishes for `Binding.Now` (Phase 765), as an
   * ISO-8601 UTC string. Absent/empty resolves NotResolved — loud by design.
   */
  readonly now?: string;
  readonly computedContext?: BindingContext;
  readonly i18n?: Readonly<Record<string, string>>;
  readonly i18nResolver?: (key: string, args?: Readonly<Record<string, unknown>>) => string;
  readonly locale?: string;
  /** Phase 282 — named tables a `Binding.Transform` Ref / Join / Union resolves against. */
  readonly transformRefs?: Readonly<Record<string, Table>>;
  /**
   * Phase 283/284 — the host capability-dispatch seam (SSR twin of the client
   * renderer's). A server-placed capability (`Server` / `BuildTime` placement)
   * can resolve to `Ready` at SSR time → rendered; an absent seam (or a
   * client-placed capability) behaves as `Pending` → the node's `onLoading`. The
   * `Action.Invoke` effect side falls back to client hydration (the resume
   * disposition), mirroring the F# `Resume.disposition` Invoke → Fallback.
   */
  readonly capabilityInvoker?: CapabilityInvoker;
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

/** Build a `BindingContext` over a module-state bag. */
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
      if (binding.name === NOT_PROVIDED_SENTINEL) return { kind: 'NotResolved' };
      const raw = ownValue(sources.queryResults, binding.name);
      if (raw === undefined) return { kind: 'NotResolved' };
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
        // resolves to the binding's declared default until the first real
        // selection (parity-locked with the client renderer).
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
      // Phase 1690 (§24.8) — parity-locked with the client renderer's arm; see
      // its comment for the reasoning. A bare `State` at an unwritten slot is
      // UNRESOLVED, so the literal text `undefined` can no longer reach the
      // markup and a numeric slot renders its absence placeholder. Both tiers
      // move together or SSR and hydration disagree.
      const raw = readState(sources, binding.key);
      if (raw !== undefined) return { kind: 'Resolved', value: raw as T };
      if (stateDefaultDeclared(binding)) return { kind: 'Resolved', value: binding.defaultValue };
      return { kind: 'NotResolved' };
    }
    case 'Now': {
      // Phase 765 — host-furnished, resolved once per render pass; never a
      // clock read here, so SSR output is reproducible for a pinned instant.
      //
      // Phase 1533 — the declared GRAIN truncates the instant BEFORE the
      // projection sees it, through the ONE shared implementation in
      // `@fuaran-ui/schema`: this renderer's markup and the client renderer's
      // hydration must agree about what "now" was, so they cannot each carry
      // their own truncation.
      if (sources.now === undefined || sources.now === '') return { kind: 'NotResolved' };
      const instant =
        binding.grain === undefined ? sources.now : truncateToGrain(binding.grain, sources.now);
      return { kind: 'Resolved', value: binding.project(instant) };
    }
    case 'Computed': {
      const merged = Object.assign(
        nullProtoRecord<unknown>(),
        sources.computedContext?.state,
        sources.state,
      );
      const ctx = makeBindingContext(merged);
      try {
        return { kind: 'Resolved', value: binding.compute(ctx) };
      } catch (ex) {
        // A DECODED `Computed`'s stand-in throws a `WireSurvivabilityError`
        // whose message is the remedy: surfaced VERBATIM, as the client does,
        // so the two tiers show one text for one tree (Phase 1931). Matched on
        // `name`, never `instanceof`, so which copy of @fuaran-ui/ops loaded
        // cannot change the answer.
        if (ex instanceof Error && ex.name === 'WireSurvivabilityError') {
          return { kind: 'Errored', message: ex.message };
        }
        return { kind: 'Errored', message: `Computed binding threw: ${msg(ex)}` };
      }
    }
    case 'Local':
      return resolveAt<T>(sources, binding.local.initialFrom, depth + 1);
    case 'I18n': {
      const resolver = sources.i18nResolver ?? defaultI18nResolver;
      const resolved = resolver(binding.key);
      if (resolved === `[i18n:${binding.key}]`) return { kind: 'I18nUnresolved', key: binding.key };
      return { kind: 'Resolved', value: resolved as T };
    }
    case 'Format': {
      const inner = resolveAt<number>(sources, binding.source, depth + 1);
      if (inner.kind !== 'Resolved') return inner as Resolution<T>;
      const tag = binding.locale.kind === 'Explicit' ? binding.locale.tag : (sources.locale ?? '');
      // Phase 1533 — `Since` is the one `Format` case whose rendering is a
      // function of the HOST instant as well as of its source, so the delta is
      // taken here, where the instant lives, and `formatLocaleValue` stays a
      // pure projection of its arguments.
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
      // Phase 282 — evaluate the dataframe pipeline as data (matches the
      // client). The param/prune/eval machinery lives in `evalTransformFrame`
      // (extracted for Phase 632, shared with the scalar path); a SCALAR slot
      // resolves through `resolveScalarWith` instead — parity-locked with the
      // client renderer's Transform arm.
      const frame = evalTransformFrame(sources, binding, depth);
      if (!frame.ok) return { kind: 'Errored', message: frame.error };
      return { kind: 'Resolved', value: tableToRows(frame.value) as T };
    }
    case 'Expr': {
      // Phase 1534 - the scalar expression, parity-locked with the client
      // renderer's arm. The GENERIC path, for a slot with no coercion; a text or
      // numeric slot goes through `resolveScalarWith` below. A NULL result is
      // `NotResolved` - the slot's empty state, not an error.
      const exprCell = evalExprCell(sources, binding, depth);
      if (!exprCell.ok) return { kind: 'Errored', message: exprCell.error };
      if (exprCell.value.kind === 'Null') return { kind: 'NotResolved' };
      return { kind: 'Resolved', value: cellToJsValue(exprCell.value) as T };
    }
    case 'Invoke': {
      // Phase 283/284 — dispatch a host-registered capability for a value. Maps
      // the `Deferred` onto the resolution surface exactly as the client
      // renderer does: `Pending` → `NotResolved` (onLoading), `Ready` →
      // `Resolved`, `Error` → `Errored` (onError). An absent invoker behaves as
      // `Pending`, so SSR renders the loading state for a client-placed
      // capability.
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
 * 632 so the rows path and the scalar path evaluate identically) — the twin of
 * the client renderer's `evalTransformFrame`, list params (Phase 610) included:
 * a param resolving to a LIST substitutes through `substituteListParams` before
 * the prune, and an EMPTY selection is unbound. See the client's note for the
 * full rule.
 */
const evalTransformFrame = (
  sources: BindingSources,
  binding: Extract<Binding<unknown>, { kind: 'Transform' }>,
  depth = 1,
):
  | { readonly ok: true; readonly value: Table }
  | { readonly ok: false; readonly error: string } => {
  if (depth > MAX_NODE_DEPTH) {
    return {
      ok: false,
      error: `Binding nesting depth ${depth} exceeds MAX_NODE_DEPTH = ${MAX_NODE_DEPTH}`,
    };
  }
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
  // is what keeps SSR byte-identical to the snapshot era. Non-tabular live
  // values error loudly, never silently.
  let inputTable: Table | undefined;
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
      const t = liveValueToTable(r.value);
      if (!t.ok) return { ok: false, error: `Transform live source: ${t.error}` };
      inputTable = t.value;
    } else if (r.kind === 'Errored') {
      return { ok: false, error: `Transform live source errored: ${r.message}` };
    } else {
      return { ok: false, error: `Transform live source is an unresolved i18n key '${r.key}'` };
    }
  } else {
    const ds = binding.source.source;
    inputTable = ds.kind === 'Embedded' ? ds.table : ownValue(refs, ds.name);
    if (inputTable === undefined) {
      const refName = ds.kind === 'Ref' ? ds.name : '';
      return { ok: false, error: `Transform source ref '${refName}' not provided` };
    }
  }
  const params = binding.params ?? [];
  const env = nullProtoRecord<Cell>();
  const listEnv = nullProtoRecord<readonly Cell[]>();
  let hasListParam = false;
  const unbound = new Set<string>();
  for (const p of params) {
    const r = resolveAt<unknown>(sources, p.from, depth + 1);
    if (r.kind === 'Resolved') {
      const cell = objToCell(r.value);
      if (cell !== undefined) {
        env[p.name] = cell;
        continue;
      }
      const cells = objToCells(r.value);
      if (cells === undefined)
        return { ok: false, error: `Transform param '${p.name}' resolved to a non-scalar value` };
      // The empty selection is UNBOUND, not an empty membership set.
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
  const substituted = hasListParam
    ? substituteListParams(listEnv, binding.pipeline)
    : binding.pipeline;
  const pipeline = substituted.filter(
    (step) => step.kind !== 'filter' || stepParams(step).every((pn) => !unbound.has(pn)),
  );
  const out =
    params.length > 0
      ? evalPipelineWithInEnv(resolveRef, env, pipeline, inputTable)
      : evalPipelineWith(resolveRef, pipeline, inputTable);
  if (!out.ok) return { ok: false, error: `Transform evaluation failed: ${out.error.kind}` };
  return { ok: true, value: out.value };
};

/**
 * One `Cell` as its plain JS value (`Null` => `null`). Hoisted out of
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

/** Project an evaluated columnar `Table` into plain row objects (`Null` ⇒ `null`). */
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

// ─── Locale-aware formatting ──────────────────────────────────────────────────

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

/** Format a numeric value per a bounded `Format` intent + BCP-47 locale tag. */
export const formatLocaleValue = (localeTag: string, fmt: Format, value: number): string => {
  const loc = localeTag === '' ? undefined : localeTag;
  switch (fmt.kind) {
    case 'Number': {
      const opts: Intl.NumberFormatOptions =
        fmt.decimals !== undefined
          ? { minimumFractionDigits: fmt.decimals, maximumFractionDigits: fmt.decimals }
          : {};
      return new Intl.NumberFormat(loc, opts).format(value);
    }
    case 'Currency': {
      // Phase 2499 — a present `decimals` overrides the currency's own digits.
      const opts: Intl.NumberFormatOptions =
        fmt.decimals !== undefined
          ? {
              style: 'currency',
              currency: fmt.isoCode,
              minimumFractionDigits: fmt.decimals,
              maximumFractionDigits: fmt.decimals,
            }
          : { style: 'currency', currency: fmt.isoCode };
      return new Intl.NumberFormat(loc, opts).format(value);
    }
    case 'Percent': {
      const opts: Intl.NumberFormatOptions =
        fmt.decimals !== undefined
          ? {
              style: 'percent',
              minimumFractionDigits: fmt.decimals,
              maximumFractionDigits: fmt.decimals,
            }
          : { style: 'percent' };
      return new Intl.NumberFormat(loc, opts).format(value);
    }
    case 'DateTime': {
      // Phase 1810 — the platform's own `dateStyle` / `timeStyle` pair: each
      // option rides only when declared, so `timeStyle` alone is a time of day
      // and both together a date-time. Mirrors F# `Formatting.format`.
      const opts: Intl.DateTimeFormatOptions = {
        ...(fmt.dateStyle !== undefined ? { dateStyle: dateStyleLower(fmt.dateStyle) } : {}),
        ...(fmt.timeStyle !== undefined ? { timeStyle: timeStyleLower(fmt.timeStyle) } : {}),
      };
      return new Intl.DateTimeFormat(loc, opts).format(new Date(value * 1000));
    }
    case 'RelativeTime':
      return new Intl.RelativeTimeFormat(loc, { numeric: 'auto' }).format(
        value,
        relUnitLower(fmt.unit),
      );
    case 'Duration':
      // Phase 819 — locale-independent by design (see formatDuration above):
      // the one Format case with exact cross-host parity.
      return formatDuration(fmt.unit, fmt.style, value);
    case 'Since': {
      // Phase 1533 — `value` is the signed delta in SECONDS the binding resolver
      // already took against the host instant. No clock is read here.
      const [unit, count] = sinceUnitAndCount(fmt.unit, value);
      return new Intl.RelativeTimeFormat(loc, { numeric: 'auto' }).format(
        count,
        relUnitLower(unit),
      );
    }
  }
};

/** Best-effort resolve — returns the value for `Resolved`, otherwise `undefined`. */
export const tryResolve = <T>(sources: BindingSources, binding: Binding<T>): T | undefined => {
  const r = resolve(sources, binding);
  return r.kind === 'Resolved' ? r.value : undefined;
};

/**
 * A form control's value: `tryResolve`, except that a value stored under a
 * `State` key reads through the field's own payload decoder, so a value of the
 * wrong shape serves the control's empty default rather than its printed form.
 * Twin of the client renderer's `tryResolveFieldValue`, over the same decoders.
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
  return tryResolve(sources, binding);
};

// ─── Scalar-slot resolution (Phase 632) — twin of the client renderer ─────────
//
// A `Binding.Transform` in a SCALAR slot (a `TextSource.Bound`, a Metric /
// LabelValueRow value) resolves to the lone cell of an exactly-1×1 pipeline
// result; >1 row/col is a loud didactic, an empty result renders absence
// except a trailing global single-`count` groupBy which resolves 0. See the
// client renderer's section note for the full law statement.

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
 * Phase 1534 - evaluate a `Binding.Expr` to ONE cell. The twin of the client
 * renderer's `evalExprCell`, and a wrapper over `evalTransformFrame` for the
 * same reason it is there: param resolution, list-param substitution and the
 * evaluator are then literally the same code the pipeline runs, so SSR and
 * hydration cannot reach different values for one expression.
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
  const frame = evalTransformFrame(sources, asTransform, depth);
  if (!frame.ok) {
    return {
      ok: false,
      error: frame.error
        .replace(/^Transform /, 'Expr ')
        .replace('Transform evaluation', 'Expr evaluation'),
    };
  }
  const col = frame.value.columns.find((c) => c.name === '__value');
  // There by construction; its ABSENCE is a broken invariant, never a null
  // result, and defaulting to Null here would hide it as the slot's empty state.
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
 * A scalar slot's resolution and its BOUND FIELD (Phase 2209, WIRE_FORMAT
 * §3.6.27) — twin of the client's `resolveScalarWithFieldWith`: a `Transform`'s
 * one result schema entry, read from the same evaluation as the value.
 */
export const resolveScalarWithFieldWith = <T>(
  coerceCell: (c: Cell) => CellCoerce<T>,
  sources: BindingSources,
  binding: Binding<T>,
): { readonly resolution: Resolution<T>; readonly field: SchemaEntry | undefined } => {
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

/** Canonical columnar data (WIRE_FORMAT §3.6.25): an object whose `columns` is an object. */
const isColumnarData = (v: unknown): boolean =>
  typeof v === 'object' &&
  v !== null &&
  !Array.isArray(v) &&
  typeof (v as { readonly columns?: unknown }).columns === 'object' &&
  (v as { readonly columns?: unknown }).columns !== null &&
  !Array.isArray((v as { readonly columns?: unknown }).columns);

/**
 * A ROWS slot's resolution and the schema its columns are read from (Phase
 * 2209) — twin of the client's `resolveRowsWithFields`: one evaluation.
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
      const table = liveValueToTable(resolution.value);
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

/** Resolve a binding in a SCALAR slot — twin of the client's `resolveScalarWith`. */
export const resolveScalarWith = <T>(
  coerceCell: (c: Cell) => CellCoerce<T>,
  sources: BindingSources,
  binding: Binding<T>,
): Resolution<T> => {
  if (binding.kind === 'Expr') {
    // Phase 1534 - the scalar expression in a slot that has a coercion.
    // Parity-locked with the client renderer.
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
 * A wire value written under a State key, read in a SCALAR slot — twin of the
 * client's `stateScalar`, parity-locked with it: a scalar reads through the
 * slot's cell coercion, a null is the empty state, a composite is refused, and
 * `undefined` (an unwritten key, or a host's own value) resolves as before.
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

/** The one cell a scalar slot reads off an evaluated `Transform` result — twin of the client's. */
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
    // The count of nothing is 0 (the trailing global single-`count` law).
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
 * Phase 1534 - the BOOLEAN coercion, the third of the trio, parity-locked with
 * the client renderer. Strict: only a `Bool` cell is a boolean, and there is no
 * truthiness rule - five hosts agreeing on a rendering is the whole point, and
 * the only truthiness rule they can all agree on is none.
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

/** Phase 1534 - scalar-slot resolution for a BOOLEAN slot. */
export const resolveScalarBool = (
  sources: BindingSources,
  binding: Binding<boolean>,
): Resolution<boolean> => resolveScalarWith(cellToBool, sources, binding);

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

/** Defensive array coercion — anything that is not a real array becomes empty. */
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
      let acc = template;
      for (const [k, v] of Object.entries(text.args)) {
        acc = acc.split(`{${k}}`).join(i18nArgText(sources, v));
      }
      return acc;
    }
  }
};

/**
 * Phase 1661 — the display string ONE `TextSource.I18n` argument substitutes
 * into its template. A LITERAL argument (`Static` carrying a value — what the
 * bare wire form decodes to, and what every pre-1661 document carries) projects
 * exactly as the slot's value did before the widening; any other arm resolves
 * through the store, and an unresolvable one substitutes the empty string rather
 * than leaving `{name}` in the sentence. Byte-for-byte with the client renderer
 * beside it, which is what SSR parity means here.
 */
const i18nArgText = (sources: BindingSources, arg: Binding<JsonValue>): string => {
  if (arg.kind === 'Static' && arg.value !== null && arg.value !== undefined) {
    return jsonToString(arg.value);
  }
  const r = resolve<unknown>(sources, arg as Binding<unknown>);
  return r.kind === 'Resolved' ? jsonToString(r.value as JsonValue) : '';
};

const jsonToString = (v: JsonValue): string => {
  if (v === null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return JSON.stringify(v);
};

// ─── Number / cell formatting ─────────────────────────────────────────────────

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
      if (format.decimals !== undefined) return value.toFixed(format.decimals);
      return Number.isInteger(value) ? value.toFixed(0) : numToString(value);
    case 'Currency':
      return `${format.code} ${value.toFixed(format.decimals ?? 2)}`;
    case 'Percent':
      if (format.decimals !== undefined) return `${(value * 100).toFixed(format.decimals)}%`;
      return `${(value * 100).toFixed(1)}%`;
    case 'SignificantDigits':
      return Number(value.toPrecision(format.digits)).toString();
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
