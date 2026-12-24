// ============================================================================
//  @fuaran-ui/schema — the Compute-layer typed contract (Phase 282 / 284).
//
//  A shape-for-shape port of the Fuaran.Core columnar + dataframe-algebra
//  contract (the `Fuaran.Core.Column` and `Fuaran.Core.DataFrame` strands): the
//  `Cell` / `ColumnType` / `Table` / `DataSource` columnar model and the
//  serialisable `Transform` + `ColExpr` transform algebra. The host `Binding`
//  carries a `Transform` case (a columnar `source` + a `pipeline`) that the
//  renderer evaluates client-side *as data* — no closure on the wire.
//
//  This file owns only the typed contract; the canonical-JSON codec lives in
//  @fuaran-ui/ops and the native-JS columnar evaluator alongside it. The wire
//  shape is declared language-neutrally in fuaran-dotnet/docs/WIRE_FORMAT.md §3.3; the
//  codec is verified byte-for-byte against the workspace wire-format-fixtures
//  corpus (`nodes/grid-transform.json` is the worked Transform reference).
//
//  PORTING CONVENTIONS (consistent with types.ts):
//   - F# discriminated unions become TS tagged unions discriminated by a
//     `kind: '<wireTag>'` literal. For the columnar/algebra DUs the wire tag is
//     the *lower-camel* discriminator the canonical codec emits (`'col'`,
//     `'binary'`, `'filter'`, `'groupBy'`, …) — stored verbatim in-memory so the
//     codec is a pure structural projection with no tag-table indirection.
//   - The bare-string operator/function enums (`BinOp` / `ScalarFn` / `AggFn` /
//     `JoinKind` / `WindowFn` / `SortDir`) are their canonical wire tags, so they
//     drop straight onto the wire as plain JSON strings.
//   - F# `option` / absent ⟺ a field omitted; never `null`.
// ============================================================================

import type { HoleValueSpace, HostEffect } from './types.js';

// ─── Columnar model (port of Fuaran.Core.Column) ─────────────────────────────

/**
 * The fixed, Arrow-compatible scalar type set a column ranges over. Closed by
 * intent — these are the canonical wire tags (`ColumnType.tag` in F#).
 *
 * `decimal` (Phase 2001, porting fuaran-core Phase 276) is the EXACT number: a
 * column of canonical decimal text, never a host float. Its arrival widened this
 * closed union — a breaking addition for an exhaustive consumer (STABILITY.md).
 */
export type ColumnType =
  | 'int'
  | 'float'
  | 'bool'
  | 'string'
  | 'date'
  | 'timestamp'
  | 'decimal'
  | 'timestamp_ms'
  | 'timestamp_us'
  | 'timestamp_ns';

/**
 * The full closed set of column-type tags, in canonical (encode) order. The
 * three sub-second timestamp units (Phase 2206, fuaran-core#422) come after
 * `decimal`, so the list keeps its earlier prefix in its earlier order.
 */
export const COLUMN_TYPES: readonly ColumnType[] = [
  'int',
  'float',
  'bool',
  'string',
  'date',
  'timestamp',
  'decimal',
  'timestamp_ms',
  'timestamp_us',
  'timestamp_ns',
];

/**
 * The timestamp family (Phase 2206, WIRE_FORMAT §3.6.25): each tag's unit as
 * the fraction digits it holds — `timestamp` whole seconds, `timestamp_ms` /
 * `_us` / `_ns` three, six and nine. Every timestamp tag carries one canonical
 * instant text per instant; a coarser unit widens into a finer one.
 */
export const TIMESTAMP_UNIT_DIGITS: Readonly<Partial<Record<ColumnType, number>>> = {
  timestamp: 0,
  timestamp_ms: 3,
  timestamp_us: 6,
  timestamp_ns: 9,
};

/** True for a timestamp tag of any unit. */
export const isTimestampType = (t: ColumnType): boolean => TIMESTAMP_UNIT_DIGITS[t] !== undefined;

/**
 * A single realized scalar cell. Null/NA is a first-class case (`Null`), never a
 * sentinel buried in the data — the in-memory form of the wire's validity mask.
 * `Date` / `Timestamp` carry their canonical ISO-8601 string so the model needs
 * no host `Date` dependency and stays byte-identical across hosts.
 */
export type Cell =
  | { readonly kind: 'Int'; readonly value: number }
  | { readonly kind: 'Float'; readonly value: number }
  | { readonly kind: 'Bool'; readonly value: boolean }
  | { readonly kind: 'Str'; readonly value: string }
  | { readonly kind: 'Date'; readonly value: string }
  | { readonly kind: 'Timestamp'; readonly value: string }
  // Phase 2001 — an exact decimal, carried as its CANONICAL text (`-?[0-9]+(\.[0-9]+)?`, no
  // leading zero, no trailing fraction zero, no point on a whole number, no sign on zero). Never a
  // JS number: the type exists to be exact, and a double is not.
  | { readonly kind: 'Decimal'; readonly value: string }
  | { readonly kind: 'Null' };

/**
 * A schema entry — the column order of a table follows the schema. `name` and `type` say what the
 * column IS; since Phase 2207 (WIRE_FORMAT §3.6.26, the reference's `Field`) four optional members
 * say what it MEANS. A member the entry does not state is absent, never `''`: a stated empty label is
 * a statement and differs from no label. An entry stating none is exactly the `{name, type}` it was.
 */
export interface SchemaEntry {
  readonly name: string;
  readonly type: ColumnType;
  /**
   * The unit the column's values are measured in, as the CANONICAL text of the unit algebra
   * (`m/s2`, `c[GBP]`, `1`). The decoder canonicalises what it reads (`s-1.m` is held as `m/s`) and
   * refuses a text the algebra does not parse; the guarded encode refuses a non-canonical text.
   */
  readonly unit?: string;
  /** A short display name for the column. */
  readonly label?: string;
  /** A sentence saying what the column holds. */
  readonly description?: string;
  /**
   * Namespaced extension members (`vendor.key` by convention), preserved verbatim and interpreted
   * by no host. A map, so any key — `__proto__` included — is held as written. Empty states nothing:
   * the decoder leaves an empty `ext` absent and the encoder never writes one.
   */
  readonly ext?: ReadonlyMap<string, string>;
}

/** The ordered table schema. */
export type ColumnSchema = readonly SchemaEntry[];

/**
 * Which rows of a column are present (fuaran-core#420): `AllValid`, holding
 * nothing, or a `Mask` of one byte per row, `1` present and `0` absent. The
 * builders normalise, so a column with no absent row always carries `AllValid`.
 */
export type Validity =
  | { readonly kind: 'AllValid' }
  | { readonly kind: 'Mask'; readonly present: Uint8Array };

/**
 * A column's storage (Phase 2205, the twin of Core's `ColumnData` from 1.0.0,
 * fuaran-core#417): one typed vector of values and the `Validity` beside it. An
 * absent row's slot holds the type's zero and is never read as a value.
 *
 * - `int` is an `Int32Array`; `float` a `Float64Array`; `bool` a `Uint8Array`
 *   of `0` / `1`; `string` an array of strings.
 * - `date` is an `Int32Array` of days since 1970-01-01 (fuaran-core#422).
 * - every timestamp unit is a `Float64Array` of whole epoch seconds plus the
 *   fraction of the second scaled to the column's unit (`timestamp_ms` counts
 *   milliseconds, …) — `undefined` for a `timestamp` column, or where every
 *   fraction is zero (WIRE_FORMAT §3.6.25).
 * - `decimal` is an array of decimal texts.
 *
 * Build one with `columnOfCells` (or the decoder), read one with `cellAt` /
 * `columnCells`; both are exported by `@fuaran-ui/ops`.
 */
export type ColumnData =
  | { readonly kind: 'Ints'; readonly values: Int32Array; readonly validity: Validity }
  | { readonly kind: 'Floats'; readonly values: Float64Array; readonly validity: Validity }
  | { readonly kind: 'Bools'; readonly values: Uint8Array; readonly validity: Validity }
  | { readonly kind: 'Strs'; readonly values: readonly string[]; readonly validity: Validity }
  | { readonly kind: 'Dates'; readonly values: Int32Array; readonly validity: Validity }
  | {
      readonly kind: 'Timestamps';
      readonly seconds: Float64Array;
      readonly fraction: Int32Array | undefined;
      readonly validity: Validity;
    }
  | { readonly kind: 'Decimals'; readonly values: readonly string[]; readonly validity: Validity };

/**
 * A typed, null-aware column: its name, its type and its typed storage (Phase
 * 2205; it held a `Cell[]` before). The storage's length is the table's row
 * count. Named `DataColumn` to avoid a clash with the grid `Column<TRow, TMsg>`
 * in types.ts.
 */
export interface DataColumn {
  readonly name: string;
  readonly type: ColumnType;
  readonly data: ColumnData;
}

/** An embedded columnar table: its schema + the columns (column order follows the schema). */
export interface Table {
  readonly schema: ColumnSchema;
  readonly columns: readonly DataColumn[];
}

/**
 * A data source: embedded columns, or a host-resolved named `Ref`. The evaluator
 * resolves a `Ref` through a caller-supplied resolver; the wire carries the name,
 * never the rows. (An `Embedded` wire also always carries the schema; a `Ref`
 * wire carries an empty schema array + the `ref` name — mirrors the F# codec.)
 */
export type DataSource =
  | { readonly kind: 'Embedded'; readonly table: Table }
  | { readonly kind: 'Ref'; readonly name: string };

// ─── Transform algebra (port of Fuaran.Core.DataFrame) ───────────────────────

/** A binary operator (arithmetic / comparison / logical) — its canonical wire tag. */
export type BinOp =
  | 'add'
  | 'sub'
  | 'mul'
  | 'div'
  | 'mod'
  | 'eq'
  | 'ne'
  | 'lt'
  | 'le'
  | 'gt'
  | 'ge'
  | 'and'
  | 'or'
  // fuaran-core#90 — Ordinal substring predicates (Str x Str -> Bool, null-propagating).
  | 'contains'
  | 'startsWith'
  | 'endsWith';

/** The fixed scalar-function set a `ColExpr.apply` may name — its canonical wire tag. */
export type ScalarFn =
  | 'abs'
  | 'round'
  | 'floor'
  | 'ceil'
  | 'length'
  | 'lower'
  | 'upper'
  | 'substr'
  | 'datePart'
  // fuaran-core#90 — string building + the pinned day-delta.
  | 'concat'
  | 'trim'
  | 'replace'
  | 'dateDiffDays'
  // Phase 2400 — the power functions (the reference's D43): an integer exponent is exact on every
  // host, a float exponent, `exp`, `ln` and `log10` are host-rounded within a stated ulp bound.
  | 'pow'
  | 'exp'
  | 'ln'
  | 'log10'
  // Phase 2208 — SQL LEAST / GREATEST (the reference's fuaran-core#101): the smallest / largest of
  // the variadic arguments by the pinned cell ordering, the winning cell returned; a null propagates.
  | 'least'
  | 'greatest';

/** A group/window aggregate function — its canonical wire tag. */
export type AggFn =
  | 'sum'
  | 'mean'
  | 'min'
  | 'max'
  | 'count'
  | 'median'
  | 'stddev'
  | 'first'
  | 'last'
  // The number of DISTINCT present values (nulls skipped) under the cell identity token.
  | 'countDistinct';

/**
 * How an exact value is brought to a stated number of decimal places (Phase
 * 2001, porting fuaran-core Phase 277) — the seven modes of the well-known set,
 * as their canonical wire spellings. Ties: `half-even` to the even neighbour,
 * `half-up` away from zero, `half-down` toward zero. Directed: `up` away from
 * zero, `down` toward zero, `ceiling` toward +infinity, `floor` toward
 * -infinity.
 */
export type RoundingMode =
  | 'half-even'
  | 'half-up'
  | 'half-down'
  | 'up'
  | 'down'
  | 'ceiling'
  | 'floor';

/** Every rounding mode, in canonical order. */
export const ROUNDING_MODES: readonly RoundingMode[] = [
  'half-even',
  'half-up',
  'half-down',
  'up',
  'down',
  'ceiling',
  'floor',
];

/**
 * A rounding policy: a `scale` (decimal places; refused by name at evaluation
 * outside `0 .. 1000`) and a `mode`. Wire: `{"mode":"half-even","scale":4}`.
 */
export interface Rounding {
  readonly mode: RoundingMode;
  readonly scale: number;
}

/** A join kind — its canonical wire tag. */
export type JoinKind = 'inner' | 'left' | 'right' | 'outer';

/** A window function — its canonical wire tag. */
export type WindowFn = 'rowNumber' | 'rank' | 'lag' | 'lead' | 'cumulSum' | 'rollingMean';

/** A sort direction — its canonical wire tag. */
export type SortDir = 'asc' | 'desc';

/**
 * A `(from, to)` ordered string pair. The canonical wire shape is `{"a":…,"b":…}` — `a` and `b`
 * name a POSITION in a pair rather than a column, which is why 0.28.0's spell-it-out rule does
 * not reach them. For a `project` step's `columns` list, `a` is the source column and `b` the
 * output name; for `join` `on` keys, `a` is the left column and `b` the right column.
 */
export interface ColPair {
  readonly a: string;
  readonly b: string;
}

/** A scalar expression over a row's columns + literals — the `ColExpr` algebra. */
export type ColExpr =
  | { readonly kind: 'col'; readonly name: string }
  | { readonly kind: 'lit'; readonly cell: Cell }
  // A named parameter resolved per-evaluation from the host's binding environment (fuaran-core#77).
  | { readonly kind: 'param'; readonly name: string }
  | { readonly kind: 'binary'; readonly op: BinOp; readonly left: ColExpr; readonly right: ColExpr }
  | { readonly kind: 'not'; readonly expr: ColExpr }
  | { readonly kind: 'coalesce'; readonly exprs: readonly ColExpr[] }
  | {
      readonly kind: 'case';
      readonly cases: readonly CaseBranch[];
      readonly else: ColExpr;
    }
  | { readonly kind: 'cast'; readonly type: ColumnType; readonly expr: ColExpr }
  | { readonly kind: 'apply'; readonly fn: ScalarFn; readonly args: readonly ColExpr[] }
  // fuaran-core#90 — SQL three-valued membership over a literal item list.
  | { readonly kind: 'in'; readonly expr: ColExpr; readonly items: readonly ColExpr[] }
  // fuaran-core#90 — the honest presence test: total, always Bool.
  | { readonly kind: 'isNull'; readonly expr: ColExpr }
  // fuaran-core#91 — a LIST-valued named param membership test (multi-select-chip binding).
  // Same `in` wire tag as the literal form, with `param` in place of `items`.
  | { readonly kind: 'inParam'; readonly expr: ColExpr; readonly param: string }
  // Phase 2001 — the quotient of two EXACT operands (decimal or int), correctly rounded once to
  // `rounding`; a zero divisor answers null, a float operand is refused naming the cast.
  | {
      readonly kind: 'quotient';
      readonly dividend: ColExpr;
      readonly divisor: ColExpr;
      readonly rounding: Rounding;
    }
  // Phase 2001 — an exact operand brought to `rounding`: the one general place a decimal loses
  // digits. `round` / `floor` / `ceil` over a decimal are its scale-0 forms.
  | { readonly kind: 'rounded'; readonly expr: ColExpr; readonly rounding: Rounding }
  // Phase 2208 (fuaran-core#429) — the operand brought to `unit`, the CANONICAL text of the unit
  // algebra: the one explicit conversion between two units of one dimension, and the one way to give
  // a literal or a column stating no unit a unit. Its value is a float.
  | { readonly kind: 'convert'; readonly expr: ColExpr; readonly unit: string };

/** One `when → then` branch of a `ColExpr.case`. */
export interface CaseBranch {
  readonly when: ColExpr;
  readonly then: ColExpr;
}

/** One aggregate in a `groupBy` — an output `name`, the aggregate `fn`, over column `of`. */
export interface Agg {
  readonly name: string;
  readonly fn: AggFn;
  readonly of: string;
}

/**
 * One sort/order key: a column + a direction. The wire shape is `{"column":…,"dir":…}` since
 * 0.28.0, which spells a column-naming member out in full; `col` remains a decode alias and is
 * never emitted. The MODEL field below deliberately keeps the name `col`: this is a wire rename,
 * and renaming a published interface member would break every consumer for no gain on the wire.
 */
export interface SortKey {
  readonly col: string;
  readonly dir: SortDir;
}

/** A window step's specification. */
export interface WindowSpec {
  readonly partitionBy: readonly string[];
  readonly orderBy: readonly SortKey[];
  readonly fn: WindowFn;
  readonly of: string;
  readonly as: string;
}

/** A pivot step's specification. */
export interface PivotSpec {
  readonly index: readonly string[];
  readonly on: string;
  readonly values: string;
  readonly agg: AggFn;
}

/**
 * One transform step — the full v1 verb set. A pipeline is an ordered
 * `readonly Transform[]` over a `DataSource`.
 */
export type Transform =
  | { readonly kind: 'filter'; readonly pred: ColExpr }
  // `cols` is the MODEL field; the wire member is `columns` since 0.28.0 (`cols` decodes as an
  // alias and is never emitted). See `SortKey` above for why the model name is left alone.
  | { readonly kind: 'project'; readonly cols: readonly ColPair[] }
  | { readonly kind: 'derive'; readonly name: string; readonly expr: ColExpr }
  | { readonly kind: 'groupBy'; readonly keys: readonly string[]; readonly aggs: readonly Agg[] }
  | {
      readonly kind: 'join';
      readonly source: DataSource;
      readonly on: readonly ColPair[];
      readonly how: JoinKind;
    }
  | { readonly kind: 'window'; readonly spec: WindowSpec }
  | { readonly kind: 'pivot'; readonly spec: PivotSpec }
  | {
      readonly kind: 'unpivot';
      readonly idVars: readonly string[];
      readonly valueVars: readonly string[];
    }
  | { readonly kind: 'sort'; readonly by: readonly SortKey[] }
  | { readonly kind: 'distinct' }
  | { readonly kind: 'limit'; readonly n: number; readonly offset: number }
  | { readonly kind: 'union'; readonly source: DataSource }
  // Keep the left rows whose FULL row also appears in `source` (SQL `INTERSECT ALL`): the left's
  // order and duplicate multiplicity survive, and row identity is the cell identity token, so a
  // null matches a null.
  | { readonly kind: 'intersect'; readonly source: DataSource }
  // `intersect`'s complement: keep the left rows whose full row does NOT appear (`EXCEPT ALL`).
  | { readonly kind: 'except'; readonly source: DataSource };

// ─── Capability invocation (Phase 283 wire surface) ─────────────────────────

/**
 * One scalar `(addr, value)` argument of a capability invocation — the wire shape
 * is `{"addr":…,"value":…}`. Shared by `Binding.Invoke` and `Action.Invoke`. The
 * capability body is host-provided and never on the wire (Phase 283); the
 * renderer's dispatch seam + the `Deferred` async-value states are gated on the
 * Phase 283 capability runtime.
 */
export interface InvokeArg {
  readonly addr: string;
  readonly value: string;
}

/**
 * The async-value envelope a capability invocation resolves to (Phase 283/284) —
 * a shape-for-shape port of the F# `Fuaran.UI.Types.Deferred<'T>`
 * (`Pending | Ready of 'T | Error of message`). The renderer maps it onto the
 * binding `Resolution` surface — `Pending` → `NotResolved` (the node's
 * `onLoading` subtree), `Ready` → `Resolved`, `Error` → `Errored` (its
 * `onError`) — so an `Invoke` binding flows through the existing
 * `StateBehaviour` states with no new node. A genuinely-async host returns
 * `Pending` from its body until the realized value arrives.
 */
export type Deferred<T> =
  | { readonly kind: 'Pending' }
  | { readonly kind: 'Ready'; readonly value: T }
  | { readonly kind: 'Error'; readonly message: string };

/**
 * The host capability-dispatch seam (Phase 284) — given a `Binding.Invoke`'s /
 * `Action.Invoke`'s `capabilityId` + scalar `(addr, value)` args, return the
 * current `Deferred` resolution of the invocation. Port of the F#
 * `BindingResolver.CapabilityInvoker` (`string -> (string*string) list ->
 * Deferred<obj>`). A host builds one from a capability registry + a host-body
 * resolver (see `@fuaran-ui/ui`'s `makeCapabilityInvoker`) and threads it into
 * the renderer via `BindingSources.capabilityInvoker`; the default (an absent
 * seam) behaves as `Pending`, so an unwired `Invoke` shows its loading state.
 */
export type CapabilityInvoker = (
  capabilityId: string,
  args: readonly InvokeArg[],
) => Deferred<unknown>;

// ─── Capability declaration (port of Fuaran.Core.Function) ───────────────────
//
// The DECLARATION half of the capability contract, beside the invocation half
// above. It lives here rather than in the author surface because two packages
// need it and neither may depend on the other: `@fuaran-ui/ui` owns the
// capability RUNTIME (validate / invocationKey / registry / invoker) and
// `@fuaran-ui/ops` owns the canonical DECLARATION CODEC, and a codec whose
// types sit in the author package would need a dependency that inverts this
// workspace's layering. Both already depend on this package, so the shared
// shape belongs here — the same reason `HoleValueSpace` and `HostEffect` are
// in `types.ts` rather than beside the runtime that ranges over them.
// `@fuaran-ui/ui` re-exports all five, so its published surface is unchanged.

/**
 * One signature entry — the introspectable projection of a capability hole. A
 * `value` / `repeat` hole carries its value-`space`; a `slot` hole carries its
 * `slotKind` constraint (and no scalar space). Port of F# `SigEntry`; the value
 * space reuses `HoleValueSpace` (the same five cases), plus the tree space
 * `SlotTree` (fuaran-core#229): an argument that is a wire document whose
 * `"kind"` satisfies `slotKind` (any kind when absent). The reference writes an
 * explicit `SlotTree` space only when a slot's space disagrees with its
 * constraint, or a non-slot hole ranges over trees. It is a CAPABILITY space
 * only — the UI wire's `HoleValueSpace` does not carry it.
 */
export interface CapabilitySigEntry {
  readonly addr: string;
  readonly name: string;
  readonly kind: 'value' | 'slot' | 'repeat';
  readonly space?: HoleValueSpace | { readonly kind: 'SlotTree'; readonly slotKind?: string };
  readonly slotKind?: string;
  readonly required: boolean;
}

/**
 * One atomic source of non-determinism a capability body may read beyond its
 * explicit inputs. Port of F# `DeterminismFactor`; the case order is the
 * canonical order a determinism label renders a set in.
 */
export type DeterminismFactor = 'ClockFactor' | 'RandomFactor' | 'NetworkFactor';

/**
 * A capability's determinism axis: the SET of factors its body reads, joined by
 * union; the empty set is deterministic. Port of F# `DeterminismSource`, which
 * became `Set<DeterminismFactor>` at Core 0.33.0 (fuaran-core Phase 319). It is
 * a capability type only: the UI wire's fragment `EffectClass` keeps the
 * `DeterminismSource` its IDL declares.
 */
export type DeterminismSet = ReadonlySet<DeterminismFactor>;

/** A capability's total two-axis effect class: the host axis and the determinism set. */
export interface CapabilityEffectClass {
  readonly hostEffect: HostEffect;
  readonly determinism: DeterminismSet;
}

/** A capability's derived signature: which holes, what spaces, and its effect class. */
export interface CapabilitySignature {
  readonly name: string;
  readonly holes: readonly CapabilitySigEntry[];
  readonly effect: CapabilityEffectClass;
}

/** Which client-island runtime a `ClientIsland` capability's body runs in. */
export type IslandKind = 'pyodide' | 'fable' | 'js';

/** Where a capability's body runs (spec §5) — a typed, portable placement contract. */
export type Placement =
  | { readonly kind: 'BuildTime' }
  | { readonly kind: 'Server' }
  | { readonly kind: 'ClientDeclarative' }
  | { readonly kind: 'ClientIsland'; readonly island: IslandKind }
  | { readonly kind: 'Precomputed' };

/**
 * What a capability answers (Core 0.43.0, fuaran-core Phase 642): a value in a
 * space, or nothing. It is stated in the vocabulary a hole is, so a result that
 * is a tree of a kind is `{ kind: 'Value', space: { kind: 'SlotTree', slotKind } }`.
 * "Returns nothing" has one spelling here and one wire document,
 * `{"$type":"nothing"}`. Port of F# `Returns`.
 */
export type Returns =
  | { readonly kind: 'Nothing' }
  | { readonly kind: 'Value'; readonly space: NonNullable<CapabilitySigEntry['space']> };

/**
 * A registrable, invocable runtime capability. `signature` (incl. its effect) is
 * the artifact-function projection; `result` says what it answers (Core 0.43.0);
 * `determinism` is the capture-keying axis (always `= signature.effect.determinism`,
 * enforced by `createCapability`); `placement` routes the host body. The wire
 * carries this declaration + a typed invocation, never the body. Port of F#
 * `Capability`.
 */
export interface Capability {
  readonly id: string;
  readonly signature: CapabilitySignature;
  readonly result: Returns;
  readonly determinism: DeterminismSet;
  readonly placement: Placement;
}

// ─── Evaluator error envelope (port of Fuaran.Core.EvalError) ────────────────

/**
 * The reference evaluator's recoverable error envelope — names the failure,
 * enumerates the alternatives where a closed set is expected. Returned by the
 * @fuaran-ui/ops evaluator (it never throws).
 */
export type EvalError =
  | { readonly kind: 'UnknownColumn'; readonly name: string; readonly available: readonly string[] }
  | { readonly kind: 'TypeError'; readonly detail: string }
  | { readonly kind: 'AggError'; readonly detail: string }
  | { readonly kind: 'JoinError'; readonly detail: string }
  // Phases 2444, 3265 — an integer result outside the int32 band, or an aggregate over finite
  // values outside the float range.
  | { readonly kind: 'OverflowError'; readonly detail: string }
  | {
      readonly kind: 'ArityError';
      readonly fn: string;
      readonly expected: number;
      readonly got: number;
    }
  | { readonly kind: 'UnresolvedSource'; readonly ref: string }
  // fuaran-core#77 — a `ColExpr.param` referenced no binding in the evaluation env; names the missing
  // param + enumerates the bound names (strict: the evaluator never guesses a default).
  | { readonly kind: 'UnboundParam'; readonly name: string; readonly bound: readonly string[] }
  // Phase 2208 (fuaran-core#429) — two units met where the rule requires one: `step` names the step,
  // `expr` the expression they met in, `left` and `right` the units by their canonical text.
  | {
      readonly kind: 'UnitMismatch';
      readonly step: string;
      readonly expr: ColExpr;
      readonly left: string;
      readonly right: string;
    };
