// ============================================================================
//  @fuaran-ui/schema — the TypeScript shape of the Fuaran §4b record contract.
//
//  This is a shape-for-shape port of the F# reference type contract
//  (Fuaran.UI/Types.fs). It is one conformant host of the canonical wire
//  format declared language-neutrally in fuaran-dotnet/docs/WIRE_FORMAT.md; the F#
//  tier is the other. Phase 76 (@fuaran-ui/ops) verifies the JSON codec built
//  on these types against the workspace ../wire-format-fixtures/ corpus
//  byte-for-byte. This file owns only the typed contract — smart constructors
//  + pre-emit validation live in @fuaran-ui/ui.
//
//  PORTING CONVENTIONS (see Phase 75 of the workspace roadmap):
//   - F# discriminated unions become TS tagged unions discriminated by a
//     `kind: '<CaseName>'` literal, where `<CaseName>` is the F# case name
//     verbatim (PascalCase). The codec maps `kind` to the wire `$type`.
//   - F# records become readonly object types.
//   - F# `option` becomes an optional property (`field?: T`). An ABSENT key
//     is the in-memory representation of `None`; this matches the wire
//     format's "None / null fields are EXCLUDED from object output" rule
//     (WIRE_FORMAT.md §2 rule 4) — `undefined`, never `null`.
//   - Single-case F# wrappers (`NodeId of string`) become branded primitives.
//   - F# `'Msg` flows through as a generic `TMsg`; the smart-ctor layer in
//     @fuaran-ui/ui returns `Node<TMsg>` directly (no `obj` erasure needed at
//     the author surface — structural typing handles it). The row-typed grid
//     surface still erases to `unknown` at the tree level, mirroring the F#
//     `obj`-erasure boundary, because `Node<TMsg>` cannot carry the row type.
//
//  NOT PORTED HERE: the Phase 12.K `Theme` record family (Tones, Spacing,
//  FontScale, ColorVar, Interaction, …). Theme is a renderer-tier CSS-variable
//  surface with its own toJson / fromJson serialisation distinct from the
//  Node / TreeOp wire format this package mirrors; it ships with
//  @fuaran-ui/renderer (Phase 77), not the typed-contract core.
// ============================================================================

import type { Result } from './result.js';
import type { ColExpr, DataSource, InvokeArg, Transform } from './compute.js';
import {
  KIND_CATEGORIES,
  KINDS_BY_CATEGORY,
  NODE_KINDS,
  UNION_CASES,
  type EnumCase,
  type KindCategory,
  type NodeKindName,
  type EnumName,
  type RecordName,
  type KIND_FIELDS,
  type RECORD_FIELDS,
} from './generated.js';
import type { FieldRow } from './idl.js';
import type { CurveKnot, CurveScale } from './knots.js';

// ─── Branded primitives ─────────────────────────────────────────────────────
//
// The standard TS branding trick: an intersection with a phantom field that
// no plain string carries, so a bare string is not assignable to the brand
// without an explicit cast (`'root' as NodeId`) or the helper constructor.

/** A node's stable, addressable identity. Port of F# `NodeId of string`. */
export type NodeId = string & { readonly __brand: 'NodeId' };

/** Wire-shaped name a fragment is addressed by. Port of F# `FragmentId of string`. */
export type FragmentId = string & { readonly __brand: 'FragmentId' };

/** API endpoint handle. Port of F# `ApiEndpoint of string`. */
export type ApiEndpoint = string & { readonly __brand: 'ApiEndpoint' };

/** Icon reference. Port of F# `IconSource of string`. */
export type IconSource = string & { readonly __brand: 'IconSource' };

/** Brand a raw string as a `NodeId`. */
export const nodeId = (value: string): NodeId => value as NodeId;
/** Brand a raw string as a `FragmentId`. */
export const fragmentId = (value: string): FragmentId => value as FragmentId;
/** Brand a raw string as an `ApiEndpoint`. */
export const apiEndpoint = (value: string): ApiEndpoint => value as ApiEndpoint;
/** Brand a raw string as an `IconSource`. */
export const iconSource = (value: string): IconSource => value as IconSource;

// ─── JSON value (the `JsonValue` placeholder) ────────────────────────────────
//
// Port of F# `JsonValue of obj`, but given a real recursive JSON type rather
// than an opaque box — used in NodeKind.Custom props, Action.Notify / SetState
// / AiTool payloads, and TextSource.I18n args.

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

// ─── Bare-string enums (WIRE_FORMAT.md §3.5) ─────────────────────────────────
//
// These DUs encode as a bare JSON string on the wire. In-memory they are TS
// string-literal unions discriminated structurally by value.

export type Orientation = EnumCase<'Orientation'>;
export type ToggleAppearance = EnumCase<'ToggleAppearance'>;

/** `DisplayKind.Image` presentation variant (Phase 287). Bare-string enum. */
export type ImageVariant = EnumCase<'ImageVariant'>;

/**
 * `DisplayKind.Image.fit` — how the decoded pixels fill the box the layout
 * gives the element (Phase 1077). `Natural` is the pre-phase behaviour: the
 * intrinsic aspect with no `object-fit` rule at all. Bare-string enum,
 * omitted-when-`Natural` on both boundaries.
 */
export type ImageFit = EnumCase<'ImageFit'>;

/**
 * `LayoutKind.Modal.modality` — WHICH overlay the node is (Phase 1119). The
 * axis is whether the surface BLOCKS the page, and it has two answers:
 * `Modal` is the blocking task surface (scrim, focus trap, `aria-modal`);
 * `Popover` is the transient anchored one (no scrim, no trap, light dismiss),
 * positioned against `ModalSpec.anchor`. Omitted on the wire at `Modal`.
 */
export type ModalityKind = EnumCase<'ModalityKind'>;

/**
 * Which browsing context an `Action.Navigate` lands in (Phase 1536). `Self` is
 * the default and is omitted on the wire; `Blank` is opened with
 * `noopener,noreferrer` — the renderer's obligation on every host, because a
 * property every host must remember to apply is owned by nobody.
 */
export type NavigateTarget = EnumCase<'NavigateTarget'>;

/**
 * `DisplayKind.Image.aspectRatio` — the box the element reserves BEFORE the
 * image arrives (Phase 1077); the cumulative-layout-shift slot. A closed set of
 * TOKENS, never a CSS ratio: a numeric pair would reach a style attribute,
 * which is the free-form escape this language does not have. Bare-string enum,
 * omitted-when-`Natural` on both boundaries.
 */
export type ImageAspect = EnumCase<'ImageAspect'>;

/**
 * Phase 1111 — one deliberate relaxation of an embed's sandbox. Closed at four,
 * and the DEFAULT is to declare none, which is total denial.
 *
 * Three map to HTML `sandbox` tokens and `AllowFullscreen` to a
 * permissions-policy directive; the case names the RELAXATION, never the
 * attribute. What is absent is as much the design as what is here: there is no
 * top-level-navigation case (a framed document navigating the page that framed
 * it is the drive-by redirect) and no downloads case, and neither is reserved.
 */
export type EmbedPermission = EnumCase<'EmbedPermission'>;

/**
 * `DisplayKind.Image.loading` — whether the browser fetches during the initial
 * load or defers until the element nears the viewport (Phase 1077). `Eager` is
 * the default deliberately: deferring an above-the-fold image is a regression,
 * and only the author knows where the image sits. Bare-string enum,
 * omitted-when-`Eager` on both boundaries.
 */
export type ImageLoading = EnumCase<'ImageLoading'>;

/** `LayoutKind.ScrollArea` scroll axis (Phase 289). Bare-string enum. */
export type ScrollOrientation = EnumCase<'ScrollOrientation'>;

/**
 * `FormFieldKind.DateTime` / `DateTimeRange` temporal breadth (Phase 288). Bare-string enum.
 * Phase 1811 renamed it from `DateVariant` so the type says what the fields accept — a date,
 * a time of day, or both; the three cases did not move.
 */
export type DateTimeVariant = EnumCase<'DateTimeVariant'>;

/**
 * `FormFieldKind.Curve`'s interpolation (Phase 2755): `linear` | `step` | `monotoneCubic`, the
 * compute layer's own `Interpolate` `kind` tags. Bare-string enum, omitted on the wire at `linear`.
 */
export type CurveMethod = EnumCase<'CurveMethod'>;

/**
 * `DisplayKind.Math` presentation mode (Phase 293). `Inline` flows the equation
 * within surrounding text (a `<span>`); `Block` is a centred display equation on
 * its own line (a `<div>`). Bare-string enum (WIRE_FORMAT.md §3.5).
 */
export type MathDisplay = EnumCase<'MathDisplay'>;

export type ToneVariant = EnumCase<'ToneVariant'>;

export type StyleWeight = EnumCase<'StyleWeight'>;

export type Emphasis = EnumCase<'Emphasis'>;

/**
 * Phase 867 - which direction of a `Metric`'s measured quantity is GOOD.
 * A property of the QUANTITY (permanent, every reading), where `tone` is a
 * property of THIS READING - so the two are never the same statement, and a
 * host derives neither from the other. Defaults to `HigherIsBetter` and is
 * omitted on the wire at that default, so every pre-867 document keeps the
 * reading it already had. `Neutral` is reserved, not admitted.
 */
export type TrendPolarity = EnumCase<'TrendPolarity'>;

/**
 * Phase 147 — the bounded, additive-only semantic content-role vocabulary.
 * The AI emits a role as intent; the renderer projects a stable
 * `fuaran-role-{role}` class. `'None'` (the default) emits nothing and is
 * omitted from the wire, so a tree authored before the field existed renders +
 * round-trips byte-identically. Generalises headings' eyebrow/caption
 * variants to a role any node can carry.
 */
export type StyleRole = EnumCase<'StyleRole'>;

/**
 * Phase 147 — the bounded, additive-only font-voice vocabulary: the
 * display-vs-structural split. Projects a `fuaran-voice-{voice}` class;
 * `'Default'` emits nothing (byte-identical default).
 */
export type FontVoice = EnumCase<'FontVoice'>;
/** Visual surface/chrome density along an orthogonal axis to {@link ToneVariant} and {@link StyleWeight} (Phase 3158). */
export type Appearance = EnumCase<'Appearance'>;
/** Surface-elevation / role context on a container or region (Phase 3158). */
export type SurfaceRole = EnumCase<'SurfaceRole'>;

export type ChartKind = EnumCase<'ChartKind'>;

/**
 * Phase 880 — which edge of the chart the series legend occupies, or `'None'`,
 * which suppresses it entirely.
 *
 * A WIRE vocabulary on the same side of the line as `ChartSpec.title`: WHERE an
 * author wants the legend is their meaning; the geometry that puts it there —
 * column widths, pitches, how the plot shrinks — stays the host's. The lowering
 * carries the DEFAULT (`Right`); an explicit `ChartSpec.legendPosition` beats it.
 */
export type ChartLegendPosition = EnumCase<'ChartLegendPosition'>;

/**
 * Phase 881 — whether a chart writes its values directly onto the picture,
 * and where.
 *
 * A WIRE vocabulary on the semantic side of the line: whether the reader is
 * meant to READ THE NUMBERS or read the shape is the author's meaning; the
 * type size, the offsets and the fit rule that realise it stay the host's.
 *
 * THE CASE SET IS TWO, AND THAT IS THE POINT. There is deliberately no
 * all-points value: a number on every interior point is the clutter this
 * vocabulary exists to avoid, so no shape of this type can request one.
 * `'Ends'` names the selective placements that read — a bar's cap, a line's
 * last point — and the set is closed there.
 */
export type ChartDataLabels = EnumCase<'ChartDataLabels'>;

/**
 * Phase 3127 (D91) — how a value axis is scaled. `IncludeZero`, which is what an
 * absent member means, is linear from zero; `FitData` is linear over the data's own
 * range; `Log10` is logarithmic, and holds no value at or below zero; `SymLog` is
 * logarithmic either side of zero and linear within `linearThreshold` of it. Those
 * three are read where every mark on the axis is a line, a point, a box or a span.
 * `Temporal` and `Instant` (Phase 3130, D95) say that a `RangeBar`'s two ends are dates or
 * timestamps, as `xScale` says it of an x column, and no other kind reads them.
 */
export type ChartYScale =
  | { readonly kind: 'IncludeZero' }
  | { readonly kind: 'FitData' }
  | { readonly kind: 'Log10' }
  | { readonly kind: 'SymLog'; readonly linearThreshold: number }
  | { readonly kind: 'Temporal' }
  | { readonly kind: 'Instant' };

/**
 * Phase 882 — what a chart's x axis MEANS: the scale its x column is read on.
 *
 * A WIRE vocabulary on the semantic side of the line: whether a column is a set
 * of CATEGORIES or a run of DATES is a fact about the data the author is
 * declaring, not an appearance choice. Where the ticks land, how they are
 * formatted and how much margin they need stay the host's.
 *
 * DECLARED, NOT INFERRED, and that is the point of the field. A chart's data
 * schema is statically known only for an embedded table with an empty pipeline,
 * so an inferred axis would make one wire tree draw a band axis or a temporal
 * one depending on where its rows came from; and sniffing the cell strings for
 * an ISO-8601 shape is a guess dressed as a rule. Declaring it lets the pre-emit
 * validator GROUND the claim instead (`FUARAN097` refuses a temporal axis over a
 * non-date column) — the author says what the column is, and the language
 * refuses to be wrong about it quietly.
 *
 * `'Instant'` (Phase 3127) reads the column as moments: whole milliseconds in UTC,
 * where `'Temporal'` reads whole days and discards the time of day.
 *
 * `'Category'` is the shipped default and what an absent field means, so every
 * pre-882 chart is byte-unchanged on the wire AND in the picture.
 */
export type ChartXScale = EnumCase<'ChartXScale'>;

/**
 * Phase 1491 — an annotation's X ADDRESS (§4l "The three addressing forms"), in
 * the two forms the x axis already distinguishes: a `Category` key naming a
 * band, and an ISO-8601 `Date` read under `xScale: 'Temporal'`.
 *
 * Its own type rather than two inline fields, because Phase 1492's range band
 * addresses an x-axis interval with a PAIR of these.
 */
export type ChartAnnotationX =
  | { readonly kind: 'Category'; readonly key: string }
  | { readonly kind: 'Date'; readonly iso: string };

/**
 * Phase 1492 — a `RangeBand`'s PAIR (§4l "The three addressing forms", third
 * row): two of the same address form, on one axis.
 *
 * THE AXIS IS THE CASE. §4l requires a band to declare which axis it sits on;
 * carrying that as a separate flag beside an untyped pair would admit a
 * document declaring the value axis and addressing it with two category keys.
 * The union tag declares the axis AND types the pair with it, so that document
 * cannot be written by any conformant emitter.
 *
 * `ValueRange` is two floats in the VALUE axis's own units; `XRange` is two
 * `ChartAnnotationX`. Both ends enter the domain before the axis is nice-d
 * (§4l rule 3), and an UNORDERED pair is refused rather than silently
 * normalised — a band written backwards is an author's mistake about their own
 * data, and swapping the ends would draw a picture they did not describe.
 */
export type ChartAnnotationRange =
  | { readonly kind: 'ValueRange'; readonly from: number; readonly to: number }
  | { readonly kind: 'XRange'; readonly from: ChartAnnotationX; readonly to: ChartAnnotationX };

/**
 * Phase 1490 — a chart's data-addressed annotations (§4l of
 * `docs/CHARTS-DRAWING-PRIMITIVE-DESIGN.md`): one closed union carried in
 * `ChartSpec.annotations`, so a further member is a case rather than a further
 * widening of `ChartSpec`.
 *
 * An annotation names a place in the DATA's coordinates and, optionally, a
 * label; it carries no geometry and no style at all — every pixel and every
 * drop of ink comes from the host's own chart-style record. That is what makes
 * it survive a data change, a theme flip, a restyle and a resize.
 *
 * `ReferenceLine` is a horizontal line at `value` in the VALUE axis's own
 * units; the value ENTERS the value domain before the axis is nice-d, so a
 * threshold above every bar is still drawn and the axis says so.
 * `EventMarker` is a VERTICAL line at an x address — a policy change, a launch,
 * a shock — and is the mirror of `ReferenceLine` across the axes.
 * `RangeBand` is a shaded interval on either axis, addressed by a PAIR that
 * carries the axis; it is the one member that draws BEHIND every series.
 *
 * Every label rides the Phase 1143 text contract — carried, never resolved.
 */
export type ChartAnnotation =
  | { readonly kind: 'ReferenceLine'; readonly value: number; readonly label?: TextSource }
  | { readonly kind: 'EventMarker'; readonly at: ChartAnnotationX; readonly label?: TextSource }
  | {
      readonly kind: 'RangeBand';
      readonly range: ChartAnnotationRange;
      readonly label?: TextSource;
    }
  // Phase 2654 — a vertical line at a NUMERIC x on a continuous (Scatter) x
  // axis: the `ReferenceLine` mirrored onto x. A category or a date on x is
  // `EventMarker`'s address.
  | { readonly kind: 'ReferenceLineX'; readonly value: number; readonly label?: TextSource };

/**
 * Phase 3129 (D94) — what a chart's handle moves: a line on the value axis, a line across a
 * numeric x axis, a marker on an axis of dates, or one plotted value. Each has the two ends
 * it moves between, which the axis reaches from the start; the first three state where they
 * rest, and a point rests at its row's own value.
 */
export type ChartHandleMove =
  | {
      readonly kind: 'ReferenceLine';
      readonly max: number;
      readonly min: number;
      readonly value: number;
    }
  | {
      readonly kind: 'ReferenceLineX';
      readonly max: number;
      readonly min: number;
      readonly value: number;
    }
  | {
      readonly kind: 'EventMarker';
      readonly at: string;
      readonly max: string;
      readonly min: string;
    }
  | {
      readonly kind: 'Point';
      readonly max: number;
      readonly min: number;
      readonly series: string;
      readonly x: string;
    };

/** Phase 3129 (D94) — a value a reader drags on a chart (`ChartSpec.handles`), held as one
 * number or one date under `stateKey`. `step` is in the axis's units: days on a `Temporal`
 * axis and seconds on an `Instant` one. */
export interface ChartHandle extends IdlRecord<'ChartHandle'> {}

/**
 * Phase 3131 (D96) — one region of a `Choropleth`: the key a row names it by, and its
 * outline as rings of `x, y, x, y`, already projected, with y running down. A ring inside
 * another is a hole.
 */
export interface ChartRegion extends IdlRecord<'ChartRegion'> {}

/** Phase 2656 (D106) — whether a `NestedFunnel` draws cumulative share of stage 0 (`Reach`)
 * or step-to-step conversion from the preceding stage (`Conversion`). */
export type FunnelBase = EnumCase<'FunnelBase'>;

/** Phase 2656 (D106) — role of a step in a `Waterfall` bridge. */
export type WaterfallStepKind = EnumCase<'WaterfallStepKind'>;

/** Phase 2656 (D106) — one step role declaration of a `Waterfall` bridge (`ChartSpec.steps`). */
export interface WaterfallStep extends IdlRecord<'WaterfallStep'> {}

/** Phase 2654 (D39) — a chart's INTERVAL channel (`ChartSpec.interval`): the
 * columns holding each datum's low and high ends, on the single series. */
export interface ChartInterval {
  readonly low: string;
  readonly high: string;
}

/** Phase 2654 (D39) — a chart's declared row ORDER (`ChartSpec.sortBy`): the
 * column whose numeric value orders the rows before layout, and the direction. */
export interface ChartSort {
  readonly field: string;
  readonly direction: SortDirection;
}

/** Phase 3126 (D90) — one series of a chart that states them one by one
 * (`ChartSpec.series`): its column, and, where they differ from the chart's, its
 * label, mark, axis, stack, interval, role and fact column. */
export interface ChartSeriesSpec extends IdlRecord<'ChartSeriesSpec'> {}

/**
 * Phase 2655 — a chart's DECLARED colour scale (`ChartSpec.scale`), closing the
 * "Gap 6" deferral as a scale rather than a per-cell colour. `Sequential` runs
 * light to dark from `min` to `max`; `Diverging` meets at a light neutral
 * `midpoint` (absent: zero). Every absent bound is the data's own extent. No
 * colour crosses the wire: the lowering picks the ramp. Meaningful on `Heatmap`
 * and a `Choropleth`'s (Phase 3131); any other kind carrying it is refused pre-emit (FUARAN169).
 */
export type ChartScale =
  | { readonly kind: 'Sequential'; readonly min?: number; readonly max?: number }
  | {
      readonly kind: 'Diverging';
      readonly midpoint?: number;
      readonly min?: number;
      readonly max?: number;
    };

/** `aria-live` politeness. Wire form is lower-case (WIRE_FORMAT.md §3.5). */
export type LiveRegionKind = EnumCase<'LiveRegionKind'>;

/**
 * ARIA role. The F# `AriaRole` DU enumerates the common roles plus a
 * `Custom of string` escape; the wire emits the raw ARIA string either way.
 * The TS analogue is a string-literal union with a `(string & {})` tail that
 * keeps autocomplete for the named roles while accepting any custom role
 * string — the structural equivalent of the `Custom` case.
 */
export type AriaRole =
  | 'button'
  | 'link'
  | 'dialog'
  | 'alert'
  | 'status'
  | 'banner'
  | 'navigation'
  | 'main'
  | 'form'
  | 'region'
  | 'heading'
  | 'progressbar'
  | 'tab'
  | 'tablist'
  | 'tabpanel'
  // eslint-disable-next-line @typescript-eslint/ban-types
  | (string & {});

/**
 * Per-Node animation token (Phase 12.F). Wire-omitted (WIRE_FORMAT.md §9) —
 * this is a consumer-authored in-memory trait the renderer projects to a
 * `fuaran-motion-{token}` class.
 */
export type Motion = EnumCase<'Motion'>;

export type ErrorKind =
  | 'NotFound'
  | 'Forbidden'
  | 'Server'
  | 'Network'
  | 'Timeout'
  | 'BindingResolution';

/** Hash-mismatch handling for a `NodeKind.Custom` body (Phase 70). */
export type HashStrictness = EnumCase<'HashStrictness'>;

// ─── Content hash (Phase 70) ─────────────────────────────────────────────────

/** Content-identity envelope for a `NodeKind.Custom` body. */
export interface ContentHash {
  readonly algorithm: string;
  readonly hash: string;
  readonly strictness: HashStrictness;
}

// ─── Bindings (§4k Q3.1) ─────────────────────────────────────────────────────
//
// Typed at author, stringly-typed at wire. Query / Selection / Computed carry
// accessor closures that wire-encode to the `"<closure>"` sentinel.

/**
 * The read-only context handed to a `Binding.Computed` closure. Port of F#
 * `BindingContext` (Phase 137): typed read access over the live module-state
 * bag the renderer projects from the host state store, so a `Computed` closure
 * can derive a value from a `Binding.State` slot (e.g. label text that depends
 * on a `"busy"` flag).
 *
 * `tryGetState` never throws: a missing key returns `undefined`, so the closure
 * stays total. As in the F# Fable pipeline, the value is returned as-is (the
 * state bag is structurally erased) — callers read the type they stored.
 *
 * Reactivity caveat (mirrors the F# tier): a `Computed`-over-state binding does
 * not auto-re-render on state change (the closure's reads are opaque to static
 * state-key analysis). Prefer `binding.state` for reactive text; reach for a
 * `Computed` projection only when the derivation can't be a direct read.
 */
export interface BindingContext {
  /** The live module-state bag (same erasure as `BindingSources.state`). */
  readonly state: Readonly<Record<string, unknown>>;
  /** Read the value at `key`, cast to `T`. `undefined` for a missing key. */
  tryGetState<T>(key: string): T | undefined;
}

/**
 * One parameter of a `Binding.Transform` (Phase 424) — binds a `ColExpr.Param` `name` the pipeline
 * references to a scalar `from` binding source. Wire shape
 * `{"field"?:<string>,"from":<Binding>,"name":<string>}`.
 */
export interface TransformParam {
  readonly name: string;
  readonly from: Binding<unknown>;
  /**
   * Phase 3255 (D93) — the one member of the source's value this parameter takes, such as
   * the `from` of a date range control's pair. A member's name, never a path. Absent takes
   * the value itself; a value without the member leaves the parameter unset.
   */
  readonly field?: string;
}

export type Binding<T> =
  | { readonly kind: 'Static'; readonly value: T }
  | {
      readonly kind: 'Query';
      readonly name: string;
      readonly accessor: (source: unknown) => T;
      // Phase 421 — the declared filter dependency edge: which filters scope this consumer. The tree
      // owns the edge (AI-authorable, validator-visible); the accessor still owns the predicate.
      // Optional (omitted-when-empty), byte-stable for the degenerate case.
      readonly dependsOn?: readonly string[];
    }
  | {
      readonly kind: 'Filter';
      readonly name: string;
      /**
       * 0.2.0 — the value the resolver yields (and the renderer seeds the
       * store with) before the filter is first written. Closes the
       * pre-selected-filter gap. Absent = today's behaviour.
       */
      readonly defaultValue?: unknown;
    }
  | {
      readonly kind: 'Selection';
      readonly nodeId: NodeId;
      readonly accessor: (row: unknown) => T;
      /**
       * 0.2.9 (Phase 629) — the value the resolver yields when no row has been
       * selected on `nodeId` yet; the default stops applying after the first
       * real selection (the `Filter.defaultValue` law, replayed for the
       * selection channel). Absent = prior behaviour: unselected resolves to
       * nothing.
       */
      readonly defaultValue?: T;
      /**
       * 0.2.10 (Phase 632) — the declarative row-field projection: a decoded
       * Selection's accessor projects this named field off the clicked row
       * (the grid writes the full row; the identity accessor yields the row
       * itself). Carried alongside the accessor because the closure cannot be
       * re-serialised: the encoder writes `field` back from here. Absent = the
       * identity accessor, pre-632 bytes unchanged.
       */
      readonly field?: string;
    }
  | {
      readonly kind: 'State';
      readonly key: string;
      readonly defaultValue: T;
      /**
       * Phase 1656 — the WIRE fact, kept apart from the RESOLUTION default
       * beside it, because they are two different things and one field cannot
       * carry both.
       *
       * `defaultValue` is what an unwritten key resolves to (§3.3): the slot's
       * typed default, which at a numeric slot is `0`, at a bool one `false`
       * and at an untyped one `null`. `defaultDeclared` is whether the DOCUMENT
       * actually carried a `defaultValue`, which is what §5's absent-default
       * posture turns on: absence omits the member, so a decoder that had only
       * the value re-encoded the slot's default as a declaration nobody wrote.
       *
       * Set by the DECODER, so it is decode provenance rather than part of the
       * authoring surface: an AUTHORED binding leaves it absent, and the
       * encoder then falls back to reading the value (`undefined` / `null` ⇒
       * omit), which is what every authoring call site has always relied on.
       * The reference host expresses the same pair as a `'T option` plus its
       * generic `defaultof<'T>`; the sibling Rust host carries it as this
       * explicit second field, for exactly this reason.
       */
      readonly defaultDeclared?: boolean;
    }
  | { readonly kind: 'Computed'; readonly compute: (ctx: BindingContext) => T }
  /**
   * The host-furnished current instant, as an ISO-8601 UTC string
   * (`2026-08-02T06:59:24Z`).
   *
   * The wire form is `{"$type":"Now"}` — no fields. The clock lives in the
   * HOST, resolved once per render pass, never on the wire and never read
   * during resolution: that is what keeps a tree a pure value and lets a
   * replayed op-stream reproduce its original render rather than drift to
   * replay-time "now". The ISO-8601 form composes with the core
   * `dateDiffDays`, which reads the leading `YYYY-MM-DD`.
   */
  | { readonly kind: 'Now'; readonly project: (iso: string) => T; readonly grain?: TimeGrain }
  | {
      readonly kind: 'I18n';
      readonly key: string;
      readonly args?: Readonly<Record<string, Binding<JsonValue>>>;
    }
  | { readonly kind: 'Local'; readonly local: LocalBinding<T> }
  | {
      // Phase 102: locale-aware formatted value. Wraps a numeric `source`
      // binding and projects it to a localised display string via the browser
      // `Intl` APIs. `format` is the bounded semantic intent (NOT a raw Intl
      // option bag); `locale` selects the BCP-47 locale (Ambient defers to the
      // host's ambient locale). Constrained to `Binding<string>` use.
      readonly kind: 'Format';
      readonly source: Binding<number>;
      readonly format: Format;
      readonly locale: LocaleSource;
    }
  | {
      // Phase 282 — the Compute layer. A declarative `Fuaran.Core.DataFrame`
      // pipeline (the full v1 verb set) over a columnar `DataSource`, evaluated
      // client-side **as data** — no closure on the wire. Semantically
      // constrained to a data-bearing slot (`Grid` / `Chart` / `Table`): the
      // @fuaran-ui/ops evaluator runs the pipeline and the result rows resolve as
      // the node's data source. Structurally independent of `T` (the case carries
      // no typed payload), mirroring the F# `Binding.Transform` case.
      // Phase 818 — the source slot widened from `DataSource` to the host
      // `TransformSource` union so a binding-shaped wire source (State /
      // Selection / Query) is PRESERVED for live re-evaluation instead of
      // being snapshotted at decode (the Phase-815 leniency's semantics
      // upgrade).
      readonly kind: 'Transform';
      readonly source: TransformSource;
      readonly pipeline: readonly Transform[];
      // Phase 424 — bind each `ColExpr.Param` name the pipeline references to a scalar `Binding`
      // source (`Filter` / `State` / `Static` / `Selection`). Optional (omitted-when-empty), so a
      // param-free Transform is byte-identical to the Phase 282 shape.
      readonly params?: readonly TransformParam[];
    }
  | {
      // Phase 1534 — scalar logic over bound values. `Binding.Transform`'s
      // sibling with the ROW removed: one `ColExpr` evaluated against the param
      // environment alone, yielding one cell. It mints NO operator — the
      // algebra is `Fuaran.Core`'s existing `ColExpr`, reused in its own
      // encoding, so an expression means the same thing here as inside a
      // `derive` step. Two decode refusals, both because an `Expr` has no row:
      // a `col` reference (remedy: `Binding.Transform`, which has a frame) and
      // a `param` this binding's own `params` does not bind. Structurally
      // independent of `T`.
      readonly kind: 'Expr';
      readonly expr: ColExpr;
      // The SAME slot `Transform` carries, deliberately, and omitted-when-empty.
      readonly params?: readonly TransformParam[];
    }
  | {
      // Phase 283 — invoke a host-registered compute capability for a value.
      // `capabilityId` references a host registry entry; `args` are scalar
      // `(addr, value)` pairs validated against the capability signature before
      // dispatch. The body is host-provided, never on the wire; resolves to a
      // `Deferred<T>` at a data-bearing node. Structurally independent of `T`.
      // (Wire codec ships here; the renderer dispatch seam + `Deferred` states
      // are gated on the Phase 283 capability runtime.)
      readonly kind: 'Invoke';
      readonly capabilityId: string;
      readonly args: readonly InvokeArg[];
    };

/**
 * Phase 818 — a `Binding.Transform`'s source slot (mirror of the F#
 * `TransformSource` DU). `Data` is the canonical columnar / `ref` source (the
 * pre-818 shape, byte-identical on the wire). `Live` preserves a
 * binding-shaped source (State / Selection / Query) verbatim so a runtime
 * re-evaluates the Transform when the binding's channel changes; `initial` is
 * the decode-time snapshot table derived from the binding's carried default
 * data (never encoded — the binding IS the wire form), which SSR / diagnostic
 * evaluation reads, byte-identical to the Phase-815 snapshot for the same
 * input.
 */
export type TransformSource =
  | { readonly kind: 'Data'; readonly source: DataSource }
  | {
      readonly kind: 'Live';
      readonly binding: Binding<JsonValue>;
      readonly initial: DataSource;
    };

/** Phase 62: when a `Binding.Local` flushes its buffered value to the model. */
export type LocalFlushTrigger =
  | { readonly kind: 'OnBlur' }
  | { readonly kind: 'OnSubmit' }
  | { readonly kind: 'OnDebounce'; readonly milliseconds: number }
  | { readonly kind: 'OnCommitAction' };

/**
 * Phase 62: the body of a `Binding.Local`. `onCommit` returns the
 * consumer's action erased to `unknown` (mirrors the F# `'T -> obj` tree-level
 * erasure); the smart-ctor `binding.local` boxes a typed `Action<TMsg>` into
 * it. `parse` is mandatory; `format` is optional.
 */
export interface LocalBinding<T> {
  readonly initialFrom: Binding<T>;
  readonly flushOn: LocalFlushTrigger;
  /**
   * The host closure a flush runs. OPTIONAL since the wire-complete cut: a
   * declarative buffer names `commitTo` instead, and the two are mutually
   * exclusive — a document carrying both is a decode refusal, because the wire
   * cannot carry the closure and two hosts would write to different places from
   * identical bytes.
   */
  readonly onCommit?: (value: T) => unknown;
  readonly format?: (value: T) => string;
  readonly parse: (raw: string) => Result<T, string>;
  /**
   * The declared edit-buffer codec: how the buffered value is rendered into the
   * input and read back out of it. A decoding host builds `format` and `parse`
   * FROM it; a host closure supplied in process still wins.
   *
   * Only `Format.Number` is admitted — the one case with a total,
   * locale-independent inverse. Every other case is a decode refusal, because a
   * codec that renders through a locale cannot parse back what the reader typed.
   * See WIRE_FORMAT.md Section 3.3.3.
   */
  readonly codec?: Format;
  /** The State key a flush writes the parsed value to. */
  readonly commitTo?: string;
}

// ─── Actions (effect-typed) ──────────────────────────────────────────────────

/**
 * `Action.Call`'s declarative result target (Phase 428): where the endpoint
 * response lands so consumers can read it. `State` writes the `$state.<key>`
 * slot (`Binding.State` readers); `Query` writes the `queryResults` slot
 * `<name>` (`Binding.Query` readers — data-preserving on the decoded path per
 * the Phase 421 identity accessor). Wire: `"into":{"$type":"State","key":…}` /
 * `{"$type":"Query","name":…}`, omitted when absent.
 */
export type CallResultTarget =
  | { readonly kind: 'State'; readonly key: string }
  | { readonly kind: 'Query'; readonly name: string };

export type Action<TMsg> =
  | { readonly kind: 'Dispatch'; readonly msg: TMsg }
  | {
      /**
       * Call a host-registered endpoint. `onResult` (a closure, `"<closure>"`
       * on the wire) wins when present; `into` (Phase 428) is the declarative
       * result target the AI-authored / decoded shape uses. Both absent is a
       * fire-and-forget command call. The endpoint set + the default-deny
       * dispatch gate are unchanged — `into` adds no new capability, only a
       * destination.
       */
      readonly kind: 'Call';
      readonly endpoint: ApiEndpoint;
      readonly onResult?: (result: unknown) => TMsg;
      readonly into?: CallResultTarget;
    }
  | { readonly kind: 'Notify'; readonly channel: string; readonly payload: JsonValue }
  /**
   * Navigate the reader to `route`, in the browsing context `target` names.
   *
   * Phase 1536 — the route is a `TextSource`, not a bare string, so a tree can
   * say "open the selected order" (`/orders/{selection.id}`) rather than only
   * naming a route the author typed. The wire does not move for a literal
   * route: `TextSource.Literal`'s canonical form IS the bare JSON string.
   *
   * `target` is omitted at `Self`. It is a closed enum where `LinkSpec.target`
   * is a free string, deliberately: `_parent` and `_top` are frame-busting
   * gestures a hosted tree must not be able to ask for.
   */
  | { readonly kind: 'Navigate'; readonly route: TextSource; readonly target: NavigateTarget }
  // Phase 818 — `valueFrom` (a Binding evaluated at dispatch time inside the
  // existing gate) is a SIBLING of the literal `value`; decode enforces
  // value XOR valueFrom. `value` became optional in the same change so the
  // valueFrom-only wire shape is representable without a placeholder.
  | {
      readonly kind: 'SetState';
      readonly key: string;
      readonly value?: JsonValue;
      readonly valueFrom?: Binding<JsonValue>;
    }
  | { readonly kind: 'AiTool'; readonly toolName: string; readonly args: JsonValue }
  | { readonly kind: 'Chain'; readonly actions: readonly Action<TMsg>[] }
  | { readonly kind: 'CommitLocal'; readonly nodeId: string }
  | {
      /**
       * Phase 1126 — the payload is a `TextSource`, not a bare string, so the
       * reader may be given a value the tree computed and not only a literal
       * the author typed. `TextSource.Literal`'s canonical form IS the bare
       * JSON string (§3.6's first 0.2.0 exception), so the widening is
       * source-breaking for construction sites and WIRE-NEUTRAL: every document
       * written before it carries bytes the encoder still emits.
       *
       * Resolution happens at DISPATCH time, through the same binding
       * resolution the host renders text slots with, so what is copied is what
       * the reader was looking at.
       */
      readonly kind: 'WriteToClipboard';
      readonly text: TextSource;
    }
  | {
      /**
       * Phase 1124 — open the reader's own print dialogue. The format's first
       * payload-free `Action` case, and the emptiness is the specification
       * rather than an omission in it: every printing parameter belongs either
       * to the host's page setup or to the dialogue the reader is looking at.
       *
       * It is the one `Action` arm that is STRICT about unrecognised members —
       * a member beside `$type` is `WRONG_TYPE` at that member's own path —
       * because here there is nothing to learn, and a host that accepted
       * `{"$type":"Print","pageRange":"1-3"}` would leave the emitter believing
       * it had constrained a printing it had not.
       */
      readonly kind: 'Print';
    }
  | {
      /**
       * Phase 1537 — ask the reader `prompt`, then dispatch `onConfirm` on
       * acceptance or `onCancel` (when present) on refusal.
       *
       * The SECOND recursive case in this union after `Chain`, and the first
       * that recurses into NAMED members rather than a list — a host that
       * special-cased `actions` and nothing else will not have this shape.
       *
       * `onCancel` is omitted when absent, and an absent cancel branch means
       * *nothing happens*: a host must not substitute one.
       *
       * Confirmation is bounded at DEPTH ONE — a `Confirm` reachable from
       * either continuation, through a `Chain` included, is refused at decode.
       * And the continuation is not a route around the dispatch gate: the
       * dialogue is gated, and on acceptance the branch re-enters the ordinary
       * dispatch entry so it meets its own gate and its own egress check.
       *
       * A confirmation is never an authorisation — the answer comes from the
       * client, and a hostile client answers yes without asking anyone.
       */
      readonly kind: 'Confirm';
      readonly prompt: TextSource;
      readonly onConfirm: Action<TMsg>;
      readonly onCancel?: Action<TMsg>;
    }
  | {
      /**
       * Phase 1537 — move keyboard focus to the node addressed by `nodeId`.
       *
       * A bare string and never a `TextSource`: it addresses a node in this
       * document, which the author wrote, so there is nothing for a binding to
       * compute. What is not claimed: nothing about scrolling, and nothing
       * about selection.
       */
      readonly kind: 'Focus';
      readonly nodeId: string;
    }
  | {
      /**
       * Phase 2107 — the bounded program core's SELECTION, spelled with its own
       * name (WIRE_FORMAT.md §3.6.34). `condition` resolves at dispatch time;
       * the boolean `true` runs `whenTrue`, anything else `whenFalse` (absent:
       * nothing happens). `exit` is the core's optional exit assertion.
       *
       * Runs on the bounded path only: an interpreter without it refuses a
       * gesture reaching this case WHOLE rather than evaluating it a second way.
       */
      readonly kind: 'Choose';
      readonly condition: Binding<JsonValue>;
      readonly whenTrue: Action<TMsg>;
      readonly whenFalse?: Action<TMsg>;
      readonly exit?: Binding<JsonValue>;
    }
  | {
      /**
       * Phase 2107 — the bounded program core's halting GUARD. `condition`
       * resolves at dispatch time; anything but the boolean `true` halts the
       * gesture. Bounded path only, as `Choose`.
       */
      readonly kind: 'Require';
      readonly condition: Binding<JsonValue>;
    }
  | {
      /**
       * Phase 136 — read a previously-selected file's body in `encoding`, then
       * dispatch `onRead body`. Mirrors `Call`'s return-channel shape: only
       * `file.id` + `encoding` cross the wire (the blob is host-held on
       * `file.handle`); `onRead` is unobservable (closure sentinel). Routes
       * through `FuaranRuntime.readFileBody`, so the consumer never touches
       * `FileReader` directly.
       */
      readonly kind: 'ReadFileBody';
      readonly file: FileRef;
      readonly encoding: FileReadEncoding;
      readonly onRead: (body: string) => TMsg;
    }
  | {
      // Phase 283 — invoke a host-registered compute capability as an effect (the
      // effectful sibling of `Binding.Invoke` / `Action.Call`). Same wire shape:
      // `capabilityId` + scalar `(addr, value)` args; the body never on the wire.
      // (Wire codec ships here; the renderer dispatch seam is gated on the Phase
      // 283 capability runtime.)
      readonly kind: 'Invoke';
      readonly capabilityId: string;
      readonly args: readonly InvokeArg[];
    };

// ─── Text sources (bindable, i18n-aware) ─────────────────────────────────────

export type TextSource =
  | { readonly kind: 'Literal'; readonly value: string }
  | { readonly kind: 'Bound'; readonly binding: Binding<string> }
  | {
      /**
       * Phase 1661 — an argument is a `Binding<JsonValue>`, not a bare value, so
       * `"{count} items left"` takes its count from the same slot the list beside
       * it reads. The wire carries no tag saying which of the two an argument is:
       * an object carrying `$type` is the binding arm, any other JSON value the
       * literal arm, and a literal encodes BARE (WIRE_FORMAT.md §5) — which is
       * why every literal-args document ever emitted is byte-identical across
       * the widening.
       *
       * `args` stays REQUIRED here and OPTIONAL on `Binding.I18n`: the two slots
       * carry the same argument type and differ in presence, because each one's
       * canonical form is pinned by what already shipped on it (§5).
       */
      readonly kind: 'I18n';
      readonly key: string;
      readonly args: Readonly<Record<string, Binding<JsonValue>>>;
    };

// ─── Cell value / format / width (§4k Q3.2 / Q3.3) ───────────────────────────

/**
 * Phase 2006 — `Decimal` is an EXACT number carried as the canonical decimal
 * text (never a JS number, which would round it): it sorts by numeric order,
 * formats from its digits, and becomes a number only where a chart maps it to a
 * screen coordinate.
 */
export type CellValue =
  | { readonly kind: 'Numeric'; readonly value: number }
  | { readonly kind: 'Text'; readonly value: string }
  | { readonly kind: 'Bool'; readonly value: boolean }
  | { readonly kind: 'Date'; readonly value: Date }
  | { readonly kind: 'Decimal'; readonly value: string }
  | { readonly kind: 'Empty' };

const DECIMAL_CELL = Symbol.for('@fuaran-ui/schema.DecimalCell');

/**
 * An exact decimal as a ROW carries it (Phase 2006): the value a typed
 * row-producing path (a `Transform` over a decimal column) puts in a row's
 * cell, so the row projection can tell an exact number from text. `text` is
 * the canonical decimal text, the same text the cell crosses the wire as: the
 * row encoder writes it as that string, and its string form (`String(v)`,
 * `JSON.stringify`) IS that text, so a reader that only wants the cell's text
 * reads exactly what it read before. Recognise one with `isDecimalCell`, which
 * holds across two copies of this package; never `instanceof`.
 */
export class DecimalCell {
  readonly [DECIMAL_CELL] = true;
  constructor(readonly text: string) {}
  toString(): string {
    return this.text;
  }
  toJSON(): string {
    return this.text;
  }
}

/** True when `v` is a row's `DecimalCell` (Phase 2006). */
export const isDecimalCell = (v: unknown): v is DecimalCell =>
  typeof v === 'object' &&
  v !== null &&
  (v as { readonly [DECIMAL_CELL]?: unknown })[DECIMAL_CELL] === true;

/** Duration grain for `CellFormat.Duration` / `Format.Duration` (Phase 819) —
 * the numeric source counts this unit (Seconds = 1, Minutes = 60, Hours = 3600). */
export type DurationUnit = EnumCase<'DurationUnit'>;

/** Duration presentation for `CellFormat.Duration` / `Format.Duration`
 * (Phase 819): `Compact` "1h 20m", `Clock` "1:20:00", `Long` "1 hour 20 minutes". */
export type DurationStyle = EnumCase<'DurationStyle'>;

export type CellFormat =
  | { readonly kind: 'None' }
  // Phase 2490 — the three figure cases carry an optional `locale`: absent, the
  // figure is the locale-free projection; present, it renders through the
  // locale formatter `Binding.Format` uses for the matching `Format` case.
  | { readonly kind: 'Number'; readonly decimals?: number; readonly locale?: LocaleSource }
  // Phase 2499 — `Currency` carries the optional `decimals` too.
  | {
      readonly kind: 'Currency';
      readonly code: string;
      readonly decimals?: number;
      readonly locale?: LocaleSource;
    }
  | { readonly kind: 'Percent'; readonly decimals?: number; readonly locale?: LocaleSource }
  | { readonly kind: 'SignificantDigits'; readonly digits: number }
  // Phase 1811 — `DateTime` (was `Date`): the format string renders a date, a time or both.
  | { readonly kind: 'DateTime'; readonly format: string }
  | { readonly kind: 'Duration'; readonly unit: DurationUnit; readonly style: DurationStyle }
  | { readonly kind: 'RelativeTime'; readonly unit: RelativeTimeUnit }
  | { readonly kind: 'Custom'; readonly format: (value: CellValue) => string };

export type ColumnWidth =
  | { readonly kind: 'Auto' }
  | { readonly kind: 'Fixed'; readonly pixels: number }
  | { readonly kind: 'Flex'; readonly weight: number };

// ─── Locale-aware formatting (Phase 102) ─────────────────────────────────────

/** Date-presentation breadth for `Format.DateTime` (maps to Intl `dateStyle`; unchanged by Phase 1811 — it styles only the date part). */
export type DateStyle = EnumCase<'DateStyle'>;

/**
 * Time-of-day breadth for `Format.DateTime` (Phase 1810; maps to Intl `timeStyle`).
 * The other half of the platform formatter's `dateStyle` / `timeStyle` pair:
 * `timeStyle` alone displays a time of day, both together a date-time.
 */
export type TimeStyle = EnumCase<'TimeStyle'>;

/** Relative-time grain for `Format.RelativeTime` (maps to Intl `unit`). */
export type RelativeTimeUnit = EnumCase<'RelativeTimeUnit'>;

/**
 * Phase 1533 — the resolution a `Binding.Now` declares for the host-furnished
 * instant. Absent means `Second`, and `Second` is omitted on the wire, so a
 * grain-less `Now` is the bare `{"$type":"Now"}` it has always been.
 *
 * FOUR members and not `RelativeTimeUnit`'s seven, deliberately: this is a
 * TRUNCATION of a calendar instant, and a week, a month or a year has no
 * truncation every host agrees on (which weekday starts a week; which
 * calendar). The four here truncate the canonical ISO-8601 form by prefix and
 * nothing else.
 */
export type TimeGrain = EnumCase<'TimeGrain'>;

/**
 * Bounded, semantic locale-aware formatting intent carried by `Binding.Format`.
 * The numeric source is read as a plain number (`Number` / `Currency` /
 * `Percent` — `Percent` a ratio), whole Unix-epoch seconds (`Date`), or a
 * signed count of the unit (`RelativeTime` / `Duration` — Phase 819; Duration
 * renders locale-independently, see `DurationStyle`), or an INSTANT in whole
 * Unix-epoch seconds whose delta is taken against the host's own instant
 * (`Since` — Phase 1533). No raw Intl option-bag escape.
 */
export type Format =
  | { readonly kind: 'Number'; readonly decimals?: number }
  // Phase 2499 — an optional `decimals`: the formatter's fraction digits.
  | { readonly kind: 'Currency'; readonly isoCode: string; readonly decimals?: number }
  | { readonly kind: 'Percent'; readonly decimals?: number }
  /**
   * Phase 1810 — BOTH styles are optional so that a time of day can be
   * displayed alone (`timeStyle` only) beside the date-only and date-time
   * shapes. Neither present decodes structurally and is refused by the
   * validator (FUARAN155), never by the codec.
   */
  // Phase 1811 — `DateTime` (was `Date`): an honest name once 1810 made it render a time.
  | { readonly kind: 'DateTime'; readonly dateStyle?: DateStyle; readonly timeStyle?: TimeStyle }
  | { readonly kind: 'RelativeTime'; readonly unit: RelativeTimeUnit }
  | { readonly kind: 'Duration'; readonly unit: DurationUnit; readonly style: DurationStyle }
  /**
   * Phase 1533 — the INSTANT-reading twin of `RelativeTime`. `RelativeTime`'s
   * source is a signed COUNT of its unit, already computed by whoever produced
   * it; this one's source is an instant in whole Unix-epoch seconds (`Date`'s
   * convention) and the count is the delta the HOST takes against its own
   * furnished instant.
   *
   * `unit` absent is NOT a default — it is the auto-selection request, resolved
   * from the fixed threshold ladder in WIRE_FORMAT.md §4b.
   */
  | { readonly kind: 'Since'; readonly unit?: RelativeTimeUnit };

/**
 * Locale selector for `Binding.Format`. `Ambient` defers to the host-supplied
 * ambient locale; `Explicit` pins a BCP-47 locale tag (e.g. "en-GB").
 */
export type LocaleSource =
  | { readonly kind: 'Ambient' }
  | { readonly kind: 'Explicit'; readonly tag: string };

// ─── State behaviour + style + accessibility ─────────────────────────────────

export interface ErrorPayload {
  readonly kind: ErrorKind;
  readonly message: string;
  readonly correlationId: string;
}

export interface StateBehaviour<TMsg> {
  readonly onLoading?: Node<TMsg>;
  readonly onEmpty?: Node<TMsg>;
  readonly onError?: (payload: ErrorPayload) => Node<TMsg>;
}

export interface SemanticStyle {
  readonly tone: ToneVariant;
  readonly weight: StyleWeight;
  readonly emphasis: Emphasis;
  /**
   * Phase 147 — named content role. Optional: an absent field is the default
   * (`'None'`), per the wire contract (absent ⟺ default). `'None'` emits no
   * class + is omitted from the wire. `defaults.style` populates it as `'None'`.
   */
  readonly role?: StyleRole;
  /**
   * Phase 147 — font voice (display vs structural). Optional: absent ⟺ default
   * (`'Default'`); emits no class + is omitted from the wire.
   */
  readonly voice?: FontVoice;
  /**
   * Phase 1472 — the declared base direction of THIS node's own run. Optional:
   * absent ⟺ `'auto'`, the identity, so a document that declares nothing is
   * byte-identical to what it was before this member existed.
   *
   * The only member of this record that is not presentational. `emphasis`,
   * `role`, `tone`, `voice` and `weight` are statements a host may ignore and
   * still render a document that says the same thing; this one is a
   * CORRECTNESS statement — a value declared `'ltr'` inside right-to-left prose
   * is reordered by the Unicode bidirectional algorithm unless the run is
   * isolated, and the reader then reads its digits back in the wrong order
   * (WCAG 1.3.2). A host that drops it renders a document that says something
   * else.
   *
   * An unrecognised token is REFUSED, never coerced to the default: a document
   * that meant `'rtl'` and misspelled it would otherwise render as reordered
   * digits with nothing said anywhere.
   */
  readonly direction?: TextDirection;
  /**
   * Phase 3158 — orthogonal visual chrome density. Optional: absent ⟺ `'Auto'`,
   * emits no class + is omitted from the wire.
   */
  readonly appearance?: Appearance;
  /**
   * Phase 3158 — semantic surface-elevation / role context. Optional: absent ⟺
   * `'Auto'`, emits no class + is omitted from the wire.
   */
  readonly surface?: SurfaceRole;
}

/**
 * Phase 1472 — the closed, LOWER-CASE direction vocabulary, spelled in the
 * values the isolation is ultimately expressed in (the `liveRegion` posture).
 * `'auto'` is the identity and is omitted at it on the wire.
 */
export type TextDirection = EnumCase<'TextDirection'>;

export interface Accessibility {
  readonly label?: Binding<string>;
  readonly labelledBy?: NodeId;
  readonly describedBy?: NodeId;
  readonly role?: AriaRole;
  readonly liveRegion?: LiveRegionKind;
  readonly hidden?: Binding<boolean>;
  /**
   * The node's SPOKEN rendering for a voice surface (Phase 1812) — a
   * `TextSource` like `tooltip` (authored, translated content). Inert to every
   * visual renderer: it never reaches `aria-label` (the accessible NAME is
   * `label`) and changes no visual or ARIA output. Its consumer is the speech
   * projection.
   */
  readonly speak?: TextSource;
}

// ─── Kept members (WIRE_FORMAT.md §15.8; Phase 2881) ─────────────────────────

/** One step of a kept member's place: a member name, or an index into an array. */
export type KeptPathSegment = string | number;

/**
 * A member that its object's shape does not declare, kept on re-encode
 * (WIRE_FORMAT.md §15.8, the ruling of 2026-11-28). `path` is its place inside
 * the node (or decoded op) that holds it: the steps to its object, then its own
 * name. `value` is its JSON, re-encoded canonically; it never holds a null.
 */
export interface KeptMember {
  readonly path: readonly KeptPathSegment[];
  readonly value: JsonValue;
}

declare const keptMembersBrand: unique symbol;

/**
 * The host-only slot of a node's (or a decoded op's) kept members. Only the
 * decoder fills one, and the apply engine carries it: the type has no public
 * way to add an entry, so the typed authoring surface stays closed. Nothing
 * reads, renders, resolves or binds a kept member; the encoder writes each back
 * at its ordinal place.
 */
export interface KeptMembers {
  readonly [keptMembersBrand]: true;
  /** The kept members, in canonical path order. */
  readonly entries: readonly KeptMember[];
}

// ─── The tree ────────────────────────────────────────────────────────────────

export interface Node<TMsg> {
  readonly id: NodeId;
  readonly kind: NodeKind<TMsg>;
  readonly state: StateBehaviour<TMsg>;
  readonly style: SemanticStyle;
  readonly accessibility?: Accessibility;
  readonly motion?: Motion;
  readonly extraAttributes?: Readonly<Record<string, string>>;
  /**
   * The members of this node's own JSON that their objects' shapes do not
   * declare (WIRE_FORMAT.md §15.8), kept on re-encode; stops at child nodes,
   * which hold their own. Host-only: never a wire member of its own. Absent is
   * the empty slot, so an authored node has none.
   */
  readonly keptMembers?: KeptMembers;
  /**
   * The node-level tooltip trait (Phase 1112) — a supplementary HINT about this
   * node, revealed by the renderer's own hover / focus / long-press affordance
   * and announced through `aria-describedby`.
   *
   * A `TextSource` rather than a `Binding<string>` because a hint is CONTENT:
   * authored, translated, and covered for the runtime case by `Bound`. The
   * GESTURE is deliberately absent from the wire — a document says what the hint
   * is and never how it appears.
   *
   * It DESCRIBES; it does not NAME. `accessibility.label` names the element; an
   * icon-only control needs both, saying different things.
   */
  readonly tooltip?: TextSource;

  /**
   * Conditional presence (Phase 1535) — a `Binding<boolean>` whose resolved
   * `false` removes this node from the rendered output ENTIRELY: no element, no
   * placeholder, no `aria-hidden`, nothing in the layout and nothing in the
   * accessibility tree.
   *
   * It is NOT `accessibility.hidden`, which is `aria-hidden` over a node that IS
   * rendered and DOES occupy space. WIRE_FORMAT.md §3.1 carries the side-by-side
   * table and the one-line rule for which to emit.
   *
   * Absence, an unresolved predicate and an errored one all RENDER. A missing
   * source silently hiding content is the one failure a reader cannot see,
   * cannot report and cannot work around.
   */
  readonly visible?: Binding<boolean>;

  /**
   * The AUTHOR-DECLARED FALLBACK (Phase 1812) — a full node that a reader
   * BEHIND this node's kind (one whose decoder meets the kind as a transport-only
   * `Unknown`, WIRE_FORMAT.md §15.3) renders in place of its labelled
   * placeholder. It sits on the envelope, not in the kind's spec, because a
   * reader that does not understand the kind cannot open the spec.
   *
   * A CURRENT reader — this decoder, which knows the kind — decodes it, preserves
   * it (it re-encodes byte-for-byte) and never renders it. A behind reader lifts
   * it out of the preserved payload (`liftFallback` in `@fuaran-ui/ops`) without
   * removing it from the bytes. Emit it sparingly, from kinds every reader has:
   * the validator refuses a fallback that carries the kind it stands in for
   * (`FUARAN156`) and a fallback inside a fallback (`FUARAN157`); its ids share
   * the document's one id space (§8.1).
   */
  readonly fallback?: Node<TMsg>;
}

export type NodeKind<TMsg> =
  | { readonly kind: 'Layout'; readonly layout: LayoutKind<TMsg> }
  | { readonly kind: 'Display'; readonly display: DisplayKind<TMsg> }
  | { readonly kind: 'Input'; readonly input: InputKind<TMsg> }
  | { readonly kind: 'Visualisation'; readonly visualisation: VisKind<TMsg> }
  | {
      readonly kind: 'Custom';
      readonly moduleId: string;
      readonly componentId: string;
      readonly props: Readonly<Record<string, JsonValue>>;
      readonly contentHash?: ContentHash;
      readonly exposedNodeIds: readonly NodeId[];
    }
  | { readonly kind: 'ErrorBoundary'; readonly spec: ErrorBoundarySpec<TMsg> }
  | { readonly kind: 'Switch'; readonly spec: SwitchSpec<TMsg> }
  | { readonly kind: 'FragmentDecl'; readonly spec: FragmentDeclSpec<TMsg> }
  | { readonly kind: 'FragmentRef'; readonly spec: FragmentRefSpec<TMsg> }
  | { readonly kind: 'Mount'; readonly spec: MountSpec<TMsg> };

/**
 * The hint group each IDL kind category is listed under. The four behavioural
 * categories (WIRE_FORMAT.md §3.2) are named primitive families; the IDL's
 * `Meta` kinds are the structural group, listed bare at the hint's tail. Typed
 * over every category the IDL declares, so a new category fails to compile here
 * until it is given a group.
 */
const GROUP_LABEL: Readonly<Record<KindCategory, string>> = {
  Layout: 'Layout',
  Display: 'Display',
  Input: 'Input',
  Visualisation: 'Visualisation',
  Meta: 'Structural',
};

/**
 * The emittable NodeKind vocabulary, grouped by the four behavioural categories
 * (WIRE_FORMAT.md §3.2) plus the structural kinds — a PROJECTION of the IDL's
 * kind rows (`KINDS_BY_CATEGORY`, Phase 2073): `NODE_KIND_NAMES` flattens it,
 * and `@fuaran-ui/ops` projects the `WRONG_NODE_KIND` decoder hint from it, so
 * a kind the IDL gains reaches both on regeneration and no hand-kept list can
 * fall behind the kind set. The kinds of a group are in IDL order, which is the
 * order the sibling hosts' generated hints use.
 */
export const NODE_KIND_GROUPS: readonly {
  readonly label: string;
  readonly kinds: readonly NodeKindName[];
}[] = KIND_CATEGORIES.map((category) => ({
  label: GROUP_LABEL[category],
  kinds: KINDS_BY_CATEGORY[category],
}));

/**
 * The emittable NodeKind vocabulary — one entry per wire `kind.$type` name a
 * conformant host encodes/decodes, flattened from `NODE_KIND_GROUPS` (so in
 * group order). Pinned against the generated `wire-format-fixtures` manifest
 * `kinds` enumeration by the corpus test suite (Phase 548 cross-host kind-set
 * attestation). (`DataGrid` is the wire name of the grid kind — the `Grid`
 * discriminator is a `BoxLayout` case, not a NodeKind.)
 */
export const NODE_KIND_NAMES: readonly string[] = NODE_KIND_GROUPS.flatMap((g) => g.kinds);

/**
 * The IDL kind name a `NodeKind` carries — the wire `$type` (Phase 2073). The
 * two spellings this host keeps for itself are folded back: the grid kind is
 * `Grid` here and `DataGrid` on the wire; the four primitive families are
 * flattened.
 */
export const idlKindName = (kind: NodeKind<unknown>): NodeKindName => {
  switch (kind.kind) {
    case 'Layout':
      return kind.layout.kind;
    case 'Display':
      return kind.display.kind;
    case 'Input':
      return kind.input.kind;
    case 'Visualisation':
      return kind.visualisation.kind === 'Grid' ? 'DataGrid' : kind.visualisation.kind;
    default:
      return kind.kind;
  }
};

/**
 * The spec record a `NodeKind` carries, read as its IDL field table's rows —
 * `undefined` for the two kinds that carry no spec record on this host
 * (`Custom` holds its members inline; `Filters` holds its chips).
 */
export const kindSpec = (
  kind: NodeKind<unknown>,
): Readonly<Record<string, unknown>> | undefined => {
  const members = (spec: object): Readonly<Record<string, unknown>> =>
    spec as Readonly<Record<string, unknown>>;
  switch (kind.kind) {
    case 'Layout':
      return members(kind.layout.spec);
    case 'Display':
      return members(kind.display.spec);
    case 'Input':
      return kind.input.kind === 'Filters' ? undefined : members(kind.input.spec);
    case 'Visualisation':
      return members(kind.visualisation.spec);
    case 'Custom':
      return undefined;
    default:
      return members(kind.spec);
  }
};

export interface ErrorBoundarySpec<TMsg> extends IdlSpec<'ErrorBoundary', TMsg> {}

/**
 * State-bound conditional-child primitive (Phase 392). `stateKey` names the
 * reactive StateStore key that selects the case; `cases` is an ordered list of
 * `{ match, child }` pairs (first-match-wins on the state value's string form);
 * `default` renders when no case matches (and is the SSR / first-paint surface
 * before any `SetState`). State transitions arrive as ordinary `Action.SetState`
 * through the existing policy gate — no new dispatch path. Port of F#
 * `Fuaran.UI.Types.SwitchSpec`. Wire:
 * `{ "$type":"Switch", "cases":[{"child":<Node>,"match":<string>},…],
 *    "default":<Node>, "stateKey":<string> }`.
 */
export interface SwitchSpec<TMsg> extends IdlSpec<'Switch', TMsg> {
  /**
   * The branch selector — any Binding (Phase 768): a `State` selector keeps the
   * Phase 392 behaviour; a `Selection` selector lets the branch follow the
   * clicked row with no writer. The State form keeps its compact `stateKey`
   * spelling on the wire (the encoder collapses `State(key)` back to it); any
   * other binding encodes as `on`.
   */
  readonly on: Binding<string>;
  /**
   * Phase 1122 — advance to the next case every this-many milliseconds. Optional
   * and omitted at absence, so a document that does not declare it is
   * byte-identical to what it was before this member existed.
   *
   * It declares the one fact a host cannot recover from the tree: every other
   * half of a carousel is already composable (the stage is a `Box`, the panels
   * the `cases`, the position the bound key, the arrows ordinary controls
   * writing it), and nothing in any arrangement of those says a timer exists.
   *
   * A DURATION, never a flag — "advances" with no interval is not renderable.
   * A non-positive or FRACTIONAL value is `WRONG_TYPE` and is never
   * canonicalised: `0` is what an emitter reaches for to mean "off" and the
   * language already has a spelling for off (an absent key), while a decoder
   * truncating a fraction where another rounded would leave two hosts
   * disagreeing about a document neither refused.
   */
  readonly autoAdvanceMs?: number;
}

/**
 * One case in a {@link SwitchSpec}. EXACTLY ONE of `match` and `when` is
 * present — both together and neither at all are decode errors, the Phase 818
 * `value` / `valueFrom` shape.
 *
 * `match` renders `child` when the selector's string form equals it; `when`
 * (Phase 1535) renders `child` when the predicate resolves `true`, consulting
 * no selector at all. The two interleave freely in one ordered array and
 * first-match-wins runs over the AUTHORED order.
 */
export interface SwitchCase<TMsg> {
  readonly match?: string;
  readonly when?: Binding<boolean>;
  readonly child: Node<TMsg>;
}

// ─── Parameterised-fragment surface (Phase 180) ──────────────────────────────
//
// A saved tree behaves as a FUNCTION of declared holes (the artifact-function
// abstraction). A zero-hole decl with a pure-deterministic effect is the
// degenerate Phase-61 fixed-body fragment (both fields omitted on the wire, so
// that shape stays byte-identical). Port of F# `Fuaran.UI.Types` /
// `Fuaran.UI.Fragment`.

/** A hole's value-space — the type domain of a value argument. */
export type HoleValueSpace =
  | { readonly kind: 'IntRange'; readonly min: number; readonly max: number }
  | { readonly kind: 'FloatRange'; readonly min: number; readonly max: number }
  | { readonly kind: 'StringLen'; readonly minLen: number; readonly maxLen: number }
  | { readonly kind: 'Enum'; readonly choices: readonly string[] }
  | { readonly kind: 'AnyString' };

/**
 * A self-describing boxed scalar (a value default or a value argument). The
 * `kind` tag preserves the F# CLR shape (`int` vs `float`) the wire `$type`
 * encodes — so a decoded scalar re-encodes to the same `$type` byte-for-byte.
 */
export type FragmentScalar =
  | { readonly kind: 'int'; readonly value: number }
  | { readonly kind: 'float'; readonly value: number }
  | { readonly kind: 'bool'; readonly value: boolean }
  | { readonly kind: 'str'; readonly value: string };

/** A declared hole on a parameterised fragment. */
export type HoleDecl =
  | {
      readonly kind: 'Value';
      readonly name: string;
      readonly space: HoleValueSpace;
      readonly default?: FragmentScalar;
    }
  | { readonly kind: 'Slot'; readonly name: string; readonly kindConstraint?: string }
  | { readonly kind: 'Repeat'; readonly name: string; readonly countSpace: HoleValueSpace };

/** The host-effect axis: does the fragment read or write host state? */
export type HostEffect = EnumCase<'HostEffect'>;

/** The determinism-source axis (mirrors Calc's `Volatility`). */
export type DeterminismSource = EnumCase<'DeterminismSource'>;

/** A total two-axis effect class. Defaults to pure-deterministic. */
export interface EffectClass {
  readonly hostEffect: HostEffect;
  readonly determinism: DeterminismSource;
}

/** One bound argument at a `FragmentRef` — a value scalar or a slot subtree. */
export type FragmentArg<TMsg> =
  | { readonly kind: 'value'; readonly value: FragmentScalar }
  | { readonly kind: 'slot'; readonly tree: Node<TMsg> };

export interface FragmentDeclSpec<TMsg> extends IdlSpec<'FragmentDecl', TMsg> {}

export interface FragmentRefSpec<TMsg> extends IdlSpec<'FragmentRef', TMsg> {
  /** Optional on the wire; always present here — an absent `args` decodes to the empty map. */
  readonly args: Readonly<Record<string, FragmentArg<TMsg>>>;
}

// ─── Mount — isolation/embedding boundary (Phase 265, §4o) ───────────────────
//
// The named primitive for embedding an isolated guest subtree at a point in a
// host tree (iframe-like composition). Port of F# `Fuaran.UI.Types.MountSpec`.
// The runtime, stateful, scoped counterpart to `FragmentRefSpec`: `inputs`
// reuses the FragmentArg hole-binding shape (config + initial host→guest state);
// the guest's own render tree is NOT carried here — only a scope reference — so
// the boundary interior is opaque (like `Custom`).

/** The direction a Mount's guest channel permits (§4o.4). `OutOnly` (default,
 * safe for untrusted guests) forbids host→guest push; `TwoWay` permits it. */
export type ChannelDirection = EnumCase<'ChannelDirection'>;

/** The declared out-channel of a Mount (§4o.4). `messageShape` optionally names
 * the guest message shape for validation + the capability gate; omitted at None. */
export interface GuestChannel {
  readonly direction: ChannelDirection;
  readonly messageShape?: string;
}

/** A per-Mount capability tag (§4o.4) — e.g. `"notify"`, `"call:reports.*"`. The
 * boundary's default-deny gate consults these; an empty list denies every
 * host-affecting guest action. */
export type CapabilityTag = string;

/**
 * The isolation/embedding boundary spec (Phase 265, §4o). `onBubble` (the host
 * handler for a guest-bubbled `Action<obj>`) is an optional closure: present, it
 * rides the wire as the `"<closure>"` sentinel; absent, the key is omitted
 * (Phase 2328).
 */
export interface MountSpec<TMsg> extends IdlSpec<'Mount', TMsg> {
  /** Optional on the wire; always present here — an absent `inputs` decodes to the empty map. */
  readonly inputs: Readonly<Record<string, FragmentArg<TMsg>>>;
}

// ─── Layout — semantic intent, not pixel-pushing ─────────────────────────────

export type LayoutKind<TMsg> =
  // Phase 390 — the unified container primitive. Absorbs the retired
  // `Dashboard` / `Stack` / `Grid` (GridLayout) / `Card` near-synonyms into one
  // `Box` whose layout mode names how children arrange and whose role names what
  // the container means. The author-facing `DashboardSpec` / `StackSpec` /
  // `GridLayoutSpec` / `CardSpec` records survive as smart-ctor inputs; only the
  // wire vocabulary consolidates. Byte-exact wire is `{"$type":"Box", …}`.
  | { readonly kind: 'Box'; readonly spec: BoxSpec<TMsg> }
  | { readonly kind: 'SplitPanel'; readonly spec: SplitPanelSpec<TMsg> }
  | { readonly kind: 'Tabs'; readonly spec: TabsSpec<TMsg> }
  | { readonly kind: 'Stepper'; readonly spec: StepperSpec<TMsg> }
  | { readonly kind: 'SummaryList'; readonly spec: SummaryListSpec<TMsg> }
  | { readonly kind: 'Disclosure'; readonly spec: DisclosureSpec<TMsg> }
  | { readonly kind: 'Modal'; readonly spec: ModalSpec<TMsg> }
  | { readonly kind: 'ScrollArea'; readonly spec: ScrollAreaSpec<TMsg> };

// ─── Box — the unified container primitive (Phase 390) ───────────────────────
//
// Port of F# `BoxSpec` / `BoxLayout` / `BoxRole`. `layout` names how children
// arrange (Flex | Grid | Auto); `role` names what the container means (drives
// the emitted element + ARIA landmark + `fuaran-*` chrome). `heading` is the
// retired Card heading, emitted only when set.

/** How a `Box` arranges its children (port of F# `BoxLayout`). */
export type BoxLayout =
  // Flex flow — the retired Stack. `direction` is the main axis; `wrap` allows
  // children to wrap. `gap` is the canonical inter-child spacing control
  // (omitted on the wire when absent — byte-identical for existing trees).
  | {
      readonly kind: 'Flex';
      readonly direction: Orientation;
      readonly wrap: boolean;
      readonly gap?: number;
    }
  // Explicit grid — the retired GridLayout. `cols` fixed count, or
  // `templateColumns` verbatim `grid-template-columns` (present ⇒ `cols` ignored).
  | {
      readonly kind: 'Grid';
      readonly cols: number;
      readonly gap?: number;
      readonly templateColumns?: string;
    }
  // Column-FILL, where `Grid` is row-fill (WIRE_FORMAT §3.6.7). Children flow
  // down each column in turn rather than across each row, so children of
  // unequal height pack without the whitespace a row-aligned grid leaves under
  // its shorter cells. `cols` must be POSITIVE. There is deliberately no
  // `templateColumns` twin: that field is a verbatim `grid-template-columns`
  // sizing function, and the multi-column model realising this has no track
  // list for one to name — which is what keeps the case bounded.
  | {
      readonly kind: 'Masonry';
      readonly cols: number;
      readonly gap?: number;
    }
  // Responsive auto-tile — the retired Dashboard's defining behaviour. The
  // renderer owns the tiling; no author-supplied column count.
  | { readonly kind: 'Auto' };

/**
 * What a `Box` means — orthogonal ARIA/HTML5 landmark role (`Group | Section |
 * Main | Navigation | Aside | Header | Footer`, D78). Drives ONLY the emitted
 * HTML element, ARIA landmark, and `.fuaran-box-{role}` CSS class; EVERY
 * `BoxRole` honours EVERY `BoxLayout` (`Flex | Grid | Masonry | Auto`). The
 * default is `'Group'` (omitted on the wire). Leaf dividers live in
 * `DisplayKind.Divider`.
 */
export type BoxRole = EnumCase<'BoxRole'>;

/**
 * Phase 3180 (D81) — closed vocabulary of navigational / action keys a `Box`
 * container can bind deterministically on the wire.
 */
export type BoxKey = EnumCase<'BoxKey'>;

/**
 * Phase 3180 (D81) — one bounded key-to-action binding attached to a `Box`
 * container. Keys are unique per container (enforced on decode and in
 * `preEmitValidate`).
 */
export interface KeyBinding<TMsg> {
  readonly key: BoxKey;
  readonly action: Action<TMsg>;
}

/** The unified container spec (Phase 390). Port of F# `BoxSpec`. */
export interface BoxSpec<TMsg> extends IdlSpec<'Box', TMsg> {
  /** Optional container heading (the retired Card heading). Emitted only when set. */
  readonly heading?: TextSource;
  /**
   * Phase 1473 — this container and its whole subtree stay on one page when the
   * rendering is PAGED. Omitted on the wire at `false`.
   *
   * It declares the one fact a host cannot recover from a rendering: a
   * formatter laying out pages sees boxes, and nothing in the rendering carries
   * back that the three lines of a totals block are ONE THING that reads wrong
   * when halved. Scoped to the paged medium — a screen rendering is unchanged.
   */
  readonly keepTogether: boolean;
  /**
   * Phase 1473 — this container starts at the top of a fresh page when the
   * rendering is PAGED. Omitted on the wire at `false`. There is deliberately no
   * break-AFTER twin anywhere: a break after this container is a break before
   * the next one.
   */
  readonly breakBefore: boolean;
  /**
   * Phase 3179 (D80) — optional container-scoped `--fuaran-*` CSS custom-property
   * overrides inherited by descendants of this box without leaking outside.
   */
  readonly themeScope?: Readonly<Record<string, string>>;
}

// ── Author-facing container spec records — retained as smart-ctor inputs
//    (the authoring vocabulary is unchanged; only the wire consolidates). Each
//    `fuaran.*` ctor emits a `Box`; these shape the ctor options + defaults.

export interface DashboardSpec<TMsg> {
  readonly children: readonly Node<TMsg>[];
}

export interface StackSpec<TMsg> {
  readonly orientation: Orientation;
  readonly children: readonly Node<TMsg>[];
  readonly wrap: boolean;
}

export interface GridLayoutSpec<TMsg> {
  readonly cols: number;
  readonly children: readonly Node<TMsg>[];
  /** Phase 67: verbatim `grid-template-columns` escape; overrides `cols` when present. */
  readonly templateColumns?: string;
}

export interface SplitPanelSpec<TMsg> extends IdlSpec<'SplitPanel', TMsg> {}

export interface TabsSpec<TMsg> extends IdlSpec<'Tabs', TMsg> {
  /**
   * Optional since Phase 426 (the control write-back default): omitted, a tab
   * click writes the clicked index back to a writable `activeIndex` binding
   * (`State` / `Filter`); a present handler dispatches exactly as before.
   */
  readonly onSelect?: (index: number) => Action<TMsg>;
  /** Phase 69: explicit per-tab headers; align 1:1 with `children` (FUARAN047). */
  readonly tabHeaders?: readonly TabHeader[];
  /** Phase 69: typed tab-tag overlay; align 1:1 with `children` (FUARAN048). */
  readonly tabTags?: readonly string[];
  /**
   * Phase 426: omitted with a populated `tabTags` overlay, a tab click writes
   * the clicked tag back to a writable `activeTag` binding.
   */
  readonly onSelectTag?: (tag: string) => Action<TMsg>;
}

export interface TabHeader {
  readonly label: TextSource;
  readonly icon?: IconSource;
  readonly disabled?: Binding<boolean>;
}

export interface CardSpec<TMsg> {
  readonly heading?: TextSource;
  readonly children: readonly Node<TMsg>[];
}

export interface StepperSpec<TMsg> extends IdlSpec<'Stepper', TMsg> {
  /**
   * Dispatch when the user clicks a step header. The renderer calls this with
   * the clicked step index; the host typically dispatches a `SelectStep i`
   * message and the model-driven `activeStep` binding picks up the new value
   * on the next render. Optional (Phase 1962, as the IDL and §3.2 table have
   * had it since the handler sweep): omitted, the renderer writes the clicked
   * index back to a writable `activeStep` binding — the write-back default,
   * exactly as `TabsSpec.onSelect`; present, it rides the wire as the
   * `"<closure>"` sentinel. Mirrors `TabsSpec.onSelect`.
   */
  readonly onSelect?: (index: number) => Action<TMsg>;
}

export interface SummaryListSpec<TMsg> extends IdlSpec<'SummaryList', TMsg> {}

export interface DisclosureSpec<TMsg> extends IdlSpec<'Disclosure', TMsg> {
  /**
   * Optional since Phase 426 (the control write-back default): omitted, a
   * toggle writes the new open value back to a writable `open` binding.
   */
  readonly onToggle?: (open: boolean) => Action<TMsg>;
}

// §4n — the declarative, SSR-rendered modal overlay (Phase 289). `open` is the
// controlled visibility binding; `dismissable` adds a close affordance; `heading`
// captions the dialog when set. `onDismiss` is a full wire-survivable `Action`
// (encoded via the Action codec, NOT a closure sentinel) fired on backdrop /
// close-button click. Renders inline (no React portal), positioned by CSS;
// closed = the `hidden` attribute — so SSR and CSR are byte-identical.
export interface ModalSpec<TMsg> extends IdlSpec<'Modal', TMsg> {
  /**
   * Optional since Phase 426 (the control write-back default): omitted, a
   * dismiss writes `false` back to a writable `open` binding — a decoded
   * dismissable modal closes itself with zero host code.
   */
  readonly onDismiss?: Action<TMsg>;
  /**
   * Which overlay this is (Phase 1119). Required in the type and omitted at
   * `'Modal'` on the wire, matching the F# record — the shortest document is
   * still the blocking dialog every pre-1119 emission produced.
   */
  readonly modality: ModalityKind;
  /**
   * The id of the node a `Popover` is positioned against (Phase 1119).
   * Meaningful for `'Popover'` only; on a `'Modal'` it is a dead declaration
   * the validator reports rather than a decode failure.
   */
  readonly anchor?: string;
}

// An overflow / scroll container (Phase 289). `orientation` selects the scroll
// axis (CSS owns `overflow`); optional `maxHeight` / `maxWidth` (pixels) bound
// the viewport via inline `max-height` / `max-width`.
export interface ScrollAreaSpec<TMsg> extends IdlSpec<'ScrollArea', TMsg> {}

// ─── Display — presentation ──────────────────────────────────────────────────
//
// The F# `DisplayKind<'Msg>` is generic, and this port carried no type
// parameter for as long as no case referenced `'Msg`. Phase 1120's `Tree`
// carries an `onSelect`, so the parameter is restored — WITH A DEFAULT of
// `unknown`, so every existing bare `DisplayKind` reference (the decoder, both
// renderers, the generative arbitraries) keeps its meaning unchanged and a
// decoded tree, which is `Node<unknown>`, reads exactly as it did.

export type DisplayKind<TMsg = unknown> =
  | { readonly kind: 'Heading'; readonly spec: HeadingSpec }
  | { readonly kind: 'Markdown'; readonly spec: MarkdownSpec }
  | { readonly kind: 'Text'; readonly spec: TextSpec }
  | { readonly kind: 'Metric'; readonly spec: MetricSpec }
  | { readonly kind: 'Badge'; readonly spec: BadgeSpec }
  | { readonly kind: 'Sparkline'; readonly spec: SparklineSpec }
  | { readonly kind: 'Callout'; readonly spec: CalloutSpec<TMsg> }
  | { readonly kind: 'Progress'; readonly spec: ProgressSpec }
  | { readonly kind: 'Skeleton'; readonly spec: SkeletonSpec }
  | { readonly kind: 'Icon'; readonly spec: IconSpec }
  | { readonly kind: 'LabelValueRow'; readonly spec: LabelValueRowSpec }
  | { readonly kind: 'Fact'; readonly spec: FactSpec }
  | { readonly kind: 'Link'; readonly spec: LinkSpec }
  | { readonly kind: 'Image'; readonly spec: ImageSpec }
  | { readonly kind: 'Media'; readonly spec: MediaSpec }
  | { readonly kind: 'Tree'; readonly spec: TreeSpec<TMsg> }
  | { readonly kind: 'Embed'; readonly spec: EmbedSpec }
  | { readonly kind: 'List'; readonly spec: ListSpec }
  | { readonly kind: 'Toast'; readonly spec: ToastSpec }
  | { readonly kind: 'CodeBlock'; readonly spec: CodeBlockSpec }
  | { readonly kind: 'Math'; readonly spec: MathSpec }
  | { readonly kind: 'Drawing'; readonly spec: DrawingSpec }
  | { readonly kind: 'Divider'; readonly spec: DividerSpec };

/** Leaf visual separator (`Orientation` optional/omitted at Horizontal + optional `label`). */
export interface DividerSpec extends IdlSpec<'Divider'> {}

export interface HeadingSpec extends IdlSpec<'Heading'> {}

export interface MarkdownSpec extends IdlSpec<'Markdown'> {}

/** Phase 2536 — running text with no parse (WIRE_FORMAT 3.6.38). */
export interface TextSpec extends IdlSpec<'Text'> {}

export interface MetricSpec extends IdlSpec<'Metric'> {
  // 0.2.0 rename law: the scalar displayed value is `value` across
  // Metric / LabelValueRow / Fact; `source` is reserved for collection feeds.
  readonly value: Binding<number>;
}

/**
 * Phase 2472 — one further comparison on a `MetricSpec`: a figure measured
 * against a second (or third) period at once, rendered as one more trend line
 * under `trend` with its own glyph, sentiment and label. `label` and `value` are
 * required; `format` omits at `None` and `polarity` at `HigherIsBetter`, so a
 * decoder restores both. The list itself (`MetricSpec.comparisons`) is omitted
 * when empty.
 */
export interface MetricComparison {
  readonly label: TextSource;
  readonly value: Binding<number>;
  readonly format: CellFormat;
  readonly polarity: TrendPolarity;
}

/**
 * Phase 2591 (WIRE_FORMAT.md §3.6.32) — one figure a `Markdown` text cites, placed by a
 * `cite:<name>` link. `reference` is opaque, as on `Fact`; `label` is for a screen reader and
 * is never printed. The list itself (`MarkdownSpec.citations`) is omitted when empty.
 */
export interface MarkdownCitation {
  readonly name: string;
  readonly reference: string;
  readonly label?: TextSource;
}

/**
 * Phase 2592 (WIRE_FORMAT.md §3.6.33) — one cell of a static table that cites its figure, by
 * zero-based `row` and `column` into `staticRows.rows`. `reference` is opaque, as on `Fact`;
 * `label` is for a screen reader and is never printed. The list is omitted when empty.
 */
export interface TableCitation {
  readonly column: number;
  readonly label?: TextSource;
  readonly reference: string;
  readonly row: number;
}

export interface BadgeSpec extends IdlSpec<'Badge'> {}

// A crawlable hyperlink primitive (Phase 139). Renders a real `<a href>` in
// both the client and server renderers — followable with JavaScript disabled
// and visible to crawlers — distinct from `Button` + `Action.Navigate` (the
// SPA client-routing gesture). `href` is a `Binding<string>` (static or
// data-bound); the renderer routes it through the URL sanitizer. `rel` /
// `target` emit the matching anchor attributes when set; `download` emits a
// bare `download` attribute.
export interface LinkSpec extends IdlSpec<'Link'> {}

// Anti-scraper render strategy for a `Link` (Phase 812). `email` marks a
// `mailto:` link whose address must not appear in plaintext in emitted HTML —
// the renderers own the emission strategy (the server renderer emits href +
// label entity-encoded per character; the client sets the decoded href).
// Omitted on the wire when absent, so every pre-existing tree is
// byte-identical.
export type LinkProtection = EnumCase<'LinkProtection'>;

// A crawlable `<img>` primitive (Phase 287). `src` is a `Binding<string>`
// routed through the URL sanitizer at render time (like `Link.href`); `alt` is
// mandatory; `variant` appends an Avatar / Rounded class.
// Phase 1077 adds the three presentation slots. Each is omitted-when-default
// on both boundaries, so a pre-phase document decodes and re-encodes to the
// bytes it already had; together they close the two real defects of an
// image-heavy page — layout shift and eager-loading everything.
// Phase 1078 adds `caption`, the one slot here that is CONTENT rather than
// presentation — so it is an ordinary optional field (absent when unauthored)
// rather than an identity default: there is no default caption the way there is
// a default fit. Present, the renderers wrap the `<img>` in `<figure>` /
// `<figcaption>`; absent, the emission is the bare `<img>` it always was.
// Phase 1080 adds `srcSet`, the first REPEATED slot here. It is omitted-at-
// default like the presentation tokens, but its identity is the EMPTY ARRAY
// rather than a token — so an ABSENT `srcSet` decodes to `[]`, never to
// `undefined` or `null` (the missing-list-field decode class), and an empty one
// encodes to no key at all.
// Phase 1079 adds `expandable`, the plainest omit-at-default of the six and the
// only one that declares an INTERACTION. It composes with the other two
// additions rather than replacing them: `srcSet` sizes the THUMBNAIL, the
// primary `src` behind the expansion is the full asset, and a `caption` sits
// outside the link target.
export interface ImageSpec extends IdlSpec<'Image'> {
  /**
   * Phase 1078 — an optional caption. A full `TextSource`, NOT a string: a
   * caption is i18n-capable on exactly the terms every other authored text slot
   * is, and narrowing it here is the shortcut that costs nothing until somebody
   * needs a locale.
   */
  readonly caption?: TextSource;
  /**
   * Phase 1080 — alternate renditions of the same picture at declared intrinsic
   * pixel widths, from which a client picks one.
   *
   * NOT optional in the type, and that is deliberate: an absent `srcSet` on the
   * wire decodes to `[]`, so making the field `?` here would let a decoder
   * legally hand a consumer `undefined` for a slot the wire says is empty. The
   * encoder omits the key when the array is empty, which is the same fact from
   * the other side.
   */
  readonly srcSet: readonly SrcSetEntry[];
  /**
   * Phase 1079 — whether the full-size asset is reachable from the rendered
   * image. The only slot on this record that declares an INTERACTION rather
   * than a picture, and what it declares is REACHABILITY, not a lightbox: a
   * rendering host wraps the `<img>` in a real `<a href>` to the source and
   * marks it `data-fuaran-expandable`, so the affordance works with no script
   * at all, and an enhancement tier may upgrade that link into an in-page
   * overlay. Nothing crosses the dispatch gate.
   *
   * NOT optional in the type, for the reason `srcSet` is not: an absent
   * `expandable` on the wire decodes to `false`, so a `?` here would let a
   * decoder hand a consumer `undefined` for a slot the wire says is `false`.
   * The encoder omits the key at `false`, which is the same fact from the
   * other side.
   */
  readonly expandable: boolean;
}

// Phase 1080 — one candidate rendition in `ImageSpec.srcSet`. `width` is the
// intrinsic pixel width of THIS candidate (the `w` descriptor a client selects
// on) and MUST be positive — a floor the decoder and the published schema state,
// because the type system cannot. `src` is a full `Binding<string>` for the same
// reason the primary `src` is, and it passes the same URL floor: a srcset entry
// is not a sanitization bypass.
export interface SrcSetEntry {
  readonly src: Binding<string>;
  readonly width: number;
}

// Phase 1076 — the media playback surface. ONE kind carrying a `MediaKind`
// variant, never a `Video` kind beside an `Audio` kind: everything the two
// surfaces share lives here, and only the video-only slots live in the variant.
//
// `label` is REQUIRED, and that is where this record parts company with
// `ImageSpec`. An image can be decorative and say so with an empty `alt`; a
// media element is a TRANSPORT, so it is always an interactive control, and an
// unnamed one is announced as "video" and nothing more.
export interface MediaSpec extends IdlSpec<'Media'> {
  /**
   * The accessible name, emitted as `aria-label`. Mandatory — there is no
   * decorative case for a transport, so unlike `ImageSpec.alt` there is no
   * branch a renderer takes when it resolves to nothing.
   */
  readonly label: TextSource;
  /**
   * Whether the browser's own transport is shown.
   *
   * NOT optional in the type, and the DEFAULT IS `true` — the second
   * omit-at-TRUE slot in the vocabulary (`ToastSpec.dismissable` is the first).
   * An absent key on the wire decodes to `true`, so a `?` here would let a
   * decoder hand a consumer `undefined` for a slot the wire says is on. The
   * encoder omits the key at `true`, which is the same fact from the other
   * side, and the polarity is deliberate: a media element with no transport
   * cannot be paused or muted by a keyboard user, so taking it away is what
   * costs a key.
   */
  readonly controls: boolean;
  /** Whether playback repeats. Omitted from the wire at `false`. */
  readonly loop: boolean;
  /**
   * Phase 1110 — the element's timed-text tracks, in AUTHORED order.
   *
   * Omitted on the wire when EMPTY — an absent list and an empty one denote the
   * same document — so a decoder restores the empty list, never a null. The
   * order is preserved and never re-sorted: this is the OPPOSITE of `srcSet`'s
   * ascending rule and the difference is not an inconsistency — a browser picks
   * ONE candidate from a srcset by an algorithm, so ordering it is
   * canonicalisation, while a reader picks a track from a menu the user agent
   * builds in DOCUMENT order, so ordering it would be rewriting someone else's
   * menu.
   */
  readonly tracks: readonly TrackEntry[];
  /**
   * Phase 1110 — the element's text alternative. On the SPEC rather than on
   * `MediaKind.Video`, and that placement is the one worth explaining: a
   * transcript is the accessibility affordance an AUDIO surface needs most,
   * because a recording with no visual channel has nowhere else to put its
   * words.
   *
   * An ordinary optional: absent means the document offers no transcript, which
   * is a different statement from offering an empty one. It renders as a
   * disclosure BESIDE the transport, never inside it — `<video>` and `<audio>`
   * admit only source-ish children.
   */
  readonly transcript?: TextSource;
}

/**
 * Phase 1110 — one timed-text track on a `MediaSpec`.
 *
 * Four of the five members are REQUIRED, which makes it the strictest record on
 * the wire; `default` is the one omitted-at-`false` slot. `srcLang` is required
 * on EVERY kind, where HTML makes `srclang` mandatory only on subtitles: the
 * extra strictness costs an author one value and buys a menu a user agent can
 * order, a speech engine can pronounce, and a reader can tell apart.
 */
export interface TrackEntry {
  readonly kind: TrackKind;
  readonly src: Binding<string>;
  readonly srcLang: string;
  readonly label: TextSource;
  /**
   * Whether this track is the elected default for its kind. Omitted at `false`.
   *
   * At most ONE `default` per KIND survives to the emission, first election
   * wins — a document electing two default captions tracks is legal bytes (the
   * decoder does not refuse it, because a lenient host would render it anyway
   * and HTML leaves the case undefined), so the HOST resolves it, and every
   * host resolves it the same way.
   */
  readonly default: boolean;
}

/**
 * Phase 1110 — a track's kind, a BARE enum on the wire carrying the lower-case
 * HTML token at emission time.
 *
 * `metadata` is NOT a track kind, and its absence is the design: its cues are
 * rendered by no user agent and read only by script, so a declarative document
 * naming it would state an intent no conformant host could honour. The set is
 * closed at four; a fifth is an addition, not a spelling a decoder may guess at.
 */
export type TrackKind = EnumCase<'TrackKind'>;

/**
 * Phase 1120 — a hierarchy of ROWS and, optionally, the names of the two State
 * slots through which a reader opens rows and selects one.
 *
 * This kind carries NO `expandable` and NO `selectable` boolean, and none is
 * coming: a behaviour the reader drives is declared as a named State key the
 * host both writes and reads, and a flag with no key behind it is a decorative
 * control writing state nothing reads.
 */
export interface TreeSpec<TMsg> extends IdlSpec<'Tree', TMsg> {
  /**
   * Names a State slot holding a JSON ARRAY OF ROW IDS — the rows currently
   * open. An array rather than a map of booleans, because the question a host
   * asks is set membership, and a set has one spelling where a map has two for
   * "closed".
   *
   * ABSENT means the tree renders FULLY EXPANDED and does not toggle. That is
   * the same reading that lets a grid honour a declared initial order while
   * offering no interactive sorting, and it is the only reading under which
   * such a tree shows its content at all.
   *
   * A value of any other shape reads as EMPTY rather than as an error: this is
   * a host's own state slot, not a wire document, so there is nothing here to
   * refuse, and refusing would blank a tree over a value the reader never
   * authored.
   */
  readonly expandedStateKey?: string;
  /**
   * Names a State slot holding a bare ROW-ID STRING — the selected row. Absent
   * means the tree does not select, and emits no `aria-selected`: a tree that
   * never selects must not declare a selectable widget with nothing selected.
   */
  readonly selectionStateKey?: string;
  /**
   * Optional selection handler. Emitted only when present (rule 4); the value
   * is the `"<closure>"` sentinel.
   */
  readonly onSelect?: (id: string) => Action<TMsg>;
}

/**
 * Phase 1120 — one row of a {@link TreeSpec}. `children` is a list of the SAME
 * record, which makes this the format's first SELF-REFERENTIAL shape.
 *
 * `children` omits at the EMPTY LIST and `icon` when absent, so a leaf carries
 * two keys and nothing else — which is most of a real hierarchy, and a host
 * emitting an empty `children` on a leaf produces different bytes for most of a
 * file listing.
 *
 * `id` is required because it is what the two State slots NAME. `label` is a
 * `TextSource` because it is content — authored, translated, bindable.
 *
 * Row ids MUST be unique within one tree, and that is an EMIT-side obligation
 * rather than a decode refusal: duplicate detection is a whole-tree property, a
 * decoder streaming a document is not required to carry the id set, and there
 * is no error code for it.
 */
export interface TreeItem {
  readonly id: string;
  readonly label: TextSource;
  readonly children: readonly TreeItem[];
  readonly icon?: string;
}

/**
 * Phase 1111 — a third-party document rendered inside a maximally-sandboxed
 * browsing context.
 *
 * A NEW kind rather than a `Mount` variant. `Mount` composes a COOPERATING
 * guest — a scope id, a declared message channel, a capability request list, a
 * host-side loader — and a third-party page has none of those; widening `Mount`
 * to admit an uncooperative third party would weaken every guarantee it makes.
 * It is equally not a `Media` variant: `Media` fetches an asset and DISPLAYS it,
 * `Embed` fetches a document and lets it EXECUTE.
 */
export interface EmbedSpec extends IdlSpec<'Embed'> {
  /**
   * The external document to embed (mutually exclusive with `srcDoc`). Routed
   * at RENDER time through the `embed` egress class, which admits `https` and
   * nothing else — not `http`, and not a schemeless relative reference either,
   * because a same-origin frame is exactly where `AllowSameOrigin` plus
   * `AllowScripts` lets the framed document remove its own sandbox. A refused
   * source omits the attribute.
   *
   * The DECODER does not inspect this string: as everywhere else in §19, a
   * document naming a URL the floor refuses is still a valid wire document.
   */
  readonly src?: Binding<string>;
  /**
   * Inline HTML document rendered via `<iframe sandbox="" srcdoc="...">`
   * (Phase 3179, D80). Mutually exclusive with `src` and incompatible with
   * non-empty `permissions`.
   */
  readonly srcDoc?: string;
  /**
   * The frame's accessible name, emitted as `title`. Mandatory, on
   * `MediaSpec.label`'s argument one kind over: a frame is a focus container a
   * reader tabs into, so it is never decorative, and an unnamed one is
   * announced as "frame" and nothing more.
   */
  readonly title: TextSource;
  /**
   * The box the frame reserves. REUSES `ImageAspect` rather than a parallel
   * enum with identical cases — a ratio is a ratio, and the wire carries bare
   * strings, so the type name reaches no document.
   *
   * NOT optional in the type, and the default is `'Natural'`: an absent key on
   * the wire decodes to `Natural`, so a `?` here would hand a consumer
   * `undefined` for a slot the wire says has a value. Omit-at-`Natural` rather
   * than an optional for the same reason on the wire side — an option over an
   * enum that already contains `Natural` would give one fact two spellings.
   */
  readonly aspectRatio: ImageAspect;
  /**
   * The relaxations granted to the framed document. EMPTY is TOTAL DENIAL, and
   * that polarity is the point rather than an accident of the omit rule: the
   * document that says nothing grants nothing.
   *
   * NOT optional in the type, for the reason `ImageSpec.srcSet` is not: an
   * absent key on the wire is the empty array, so `undefined` would be a value
   * the wire does not describe and this package's own encoder could not
   * round-trip.
   */
  readonly permissions: readonly EmbedPermission[];
}

/**
 * Phase 1076 — which media surface a `MediaSpec` is. `$type`-discriminated on
 * the wire, so an unknown case reports at `<path>.$type`.
 *
 * `Audio` carries NO fields, and that is the design rather than a stub. A
 * poster frame is a still of a moving picture, and an audio surface that starts
 * itself is a defect shape — so the autoplay knob DOES NOT EXIST on that case
 * rather than existing and defaulting to off. A slot that defaults to off is
 * one a document can switch on.
 */
export type MediaKind =
  | {
      readonly $type: 'Video';
      /**
       * Whether playback starts by itself. Omitted from the wire at `false`,
       * and NOT optional in the type for the reason `controls` is not.
       *
       * A rendering host emits `autoplay` ONLY together with a muted
       * attribute. There is deliberately no separate `muted` slot: the pairing
       * is not a default a caller overrides, it is what the declaration means,
       * and a second knob would be free to disagree with the first.
       */
      readonly autoplay: boolean;
      /**
       * An optional poster frame. It passes the same URL floor `src` does, and
       * a refused one is DROPPED rather than emitted — a `<video>` with no
       * poster shows its first frame, which is a working rendering.
       */
      readonly poster?: Binding<string>;
    }
  | { readonly $type: 'Audio' };

// An ordered (`<ol>`) / unordered (`<ul>`) list of item texts (Phase 287).
export interface ListSpec extends IdlSpec<'List'> {}

// A declarative, in-tree, SSR-rendered notification surface (Phase 289). `open`
// is the controlled visibility binding (resolves `true` → shown); `tone`
// selects the status colour; `dismissable` adds a close affordance. Renders
// inline (no portal), positioned by CSS, with `role="status"` + an `aria-live`
// region — see the overlay render-fidelity contract.
export interface ToastSpec extends IdlSpec<'Toast'> {}

// A deterministic `<pre><code>` source block (Phase 290). `code` is the raw
// source text (HTML-escaped at render time, NO markdown library); `language` is
// the language hint the client-only syntax-highlighting enhancement keys off via
// the `language-{x}` class; `lineNumbers` toggles a CSS-counter gutter;
// `highlightLines` is the (possibly empty) set of 1-based lines to emphasise
// (the `data-highlight-lines` attribute the enhancement reads); `copyable` adds
// a copy affordance. All five fields are required + carry plain values (no
// bindings) — syntax highlighting is explicitly outside the parity output.
export interface CodeBlockSpec extends IdlSpec<'CodeBlock'> {}

// A deterministic math primitive (Phase 293). `source` is the LaTeX source the
// renderer emits verbatim (escaped) in a known container; `display` selects
// inline (`<span>`) vs block (`<div>`) presentation. KaTeX upgrades it
// client-only post-hydration (targets `.fuaran-math-source`), outside parity.
export interface MathSpec extends IdlSpec<'Math'> {}

export interface SparklineSpec extends IdlSpec<'Sparkline'> {}

// ─── Drawing (Phase 524) ─────────────────────────────────────────────────────
//
// A bounded, typed vector-graphics primitive — the shared render target every
// `Chart` lowers to (Phase 526) and the substrate for maps/diagrams. Geometry
// is static (a Drawing is a resolved artefact); only `DrawStyle` carries
// bindings. The `Shape` DU is closed + typed — no raw SVG / `Path` / `d` string.

// The user-space coordinate box (SVG `viewBox` semantics).
export interface ViewBox {
  readonly minX: number;
  readonly minY: number;
  readonly width: number;
  readonly height: number;
}

export interface DrawPoint {
  readonly x: number;
  readonly y: number;
}

// SVG `text-anchor` for `Shape.Label` — Start | Middle | End (→ start/middle/end).
export type TextAnchor = EnumCase<'TextAnchor'>;

// Fill/stroke bindings; every field optional (omitted → inherits the renderer
// default). `fill`/`stroke` are colour strings; `strokeWidth`/`opacity` numbers.
// The text-only fields (Phase 528.1) style `Shape.Label`: alignment, font-family,
// font-size (px), and weight (reusing `Emphasis` → 300/400/700). Omitted-when-unset,
// so non-text shapes and pre-528.1 fixtures are byte-unchanged.
export interface DrawStyle {
  readonly fill?: Binding<string>;
  readonly stroke?: Binding<string>;
  readonly strokeWidth?: Binding<number>;
  readonly opacity?: Binding<number>;
  readonly textAnchor?: TextAnchor;
  readonly fontSize?: number;
  readonly emphasis?: Emphasis;
  readonly fontFamily?: string;
  /**
   * Phase 642 — a derivation-based mark identity for a data-bearing shape
   * (object constancy): the chart lowering stamps `series-field|category-key`
   * so a mark's identity survives row reorder, data refresh, and the wire —
   * the anchor every future attachment addresses, never an ordinal index.
   * Renderers emit it as `data-fuaran-mark`. Omitted-when-unset: chrome shapes
   * and hand-authored drawings are byte-unchanged.
   */
  readonly markId?: string;
  /**
   * Phase 3126 — the fact the shape draws, as the chart's `factField` names it: an
   * identifier from the data, so a reader or a tool can go from the mark to its
   * source. Renderers emit it as `data-fuaran-fact`, straight after
   * `data-fuaran-mark`. The chart lowering puts it on marks that are one datum each.
   */
  readonly factId?: string;
  /**
   * Phase 3126 — the stroke's dash: one to eight lengths above zero, of ink and of
   * gap in turn, in the drawing's units. Renderers emit `stroke-dasharray`; any
   * other list is painted as a solid stroke.
   */
  readonly strokeDash?: readonly number[];
  /**
   * Phase 877 — clockwise text rotation in DEGREES about the label's own
   * anchor point (`Shape.Label`'s `x` / `y`). Renderers emit
   * `transform="rotate(θ x y)"` on the `<text>` element, so the anchor is the
   * pivot and `textAnchor` keeps its meaning in the rotated frame.
   *
   * Like the other text fields it applies only to `Label` and is ignored on
   * every other shape — and here that is load-bearing rather than cosmetic:
   * SVG's `transform` on a `<rect>` would MOVE GEOMETRY, so emitting it off
   * `Label` would make this the one text field with side-effects elsewhere.
   *
   * Omitted-when-unset, so every pre-877 drawing is byte-unchanged. Note that
   * `0` is a legitimate PRESENT value and is not the same wire shape as
   * absent — encode with an `!== undefined` test, never a truthiness test.
   *
   * Rounding (2 dp, round-half-up) is an authoring discipline applied by the
   * producing tier; the wire value is taken as-authored and no host re-rounds
   * on decode.
   */
  readonly rotation?: number;
  /**
   * Phase 883 — the mark's hover-readable text. Renderers emit it as an SVG
   * `<title>` element that is the FIRST CHILD of that shape's own element:
   * the native browser tooltip and the element's accessible name, with no
   * script, so a statically-served page carries the readout too.
   *
   * Unlike the Phase 528.1 text cluster and `rotation`, this applies to EVERY
   * shape, not just `Label` — the marks a reader hovers are bars, wedges and
   * points, and a `<title>` child is inert geometry-wise everywhere.
   *
   * The emission consequence to get right: a TIPPED shape cannot be emitted
   * self-closing — `<rect …/>` becomes `<rect …><title>…</title></rect>`. An
   * absent tip leaves the emitted bytes unchanged, self-closing tag included.
   *
   * Omitted-when-unset. Note that an EMPTY STRING tip is a legitimate PRESENT
   * value and is not the same wire shape as absent — encode with a
   * `!== undefined` test, never a truthiness test, exactly as for `rotation`'s
   * explicit `0`.
   */
  readonly tip?: TextSource;
}

// The typed drawing-command list for `Shape.Curve` — the `Path`/`d`-string
// replacement (there is no `Path` shape). Internal discriminant is `kind`; the
// wire discriminator is `$type`.
export type CurveCommand =
  | { readonly kind: 'MoveTo'; readonly to: DrawPoint }
  | { readonly kind: 'LineTo'; readonly to: DrawPoint }
  | {
      readonly kind: 'CubicTo';
      readonly control1: DrawPoint;
      readonly control2: DrawPoint;
      readonly to: DrawPoint;
    }
  | { readonly kind: 'QuadraticTo'; readonly control: DrawPoint; readonly to: DrawPoint }
  | { readonly kind: 'Close' };

// The closed, typed shape vocabulary. `Rectangle` (not `Rect`), `Label` (not
// `Text`) — chosen for the data-science audience.
export type Shape =
  | { readonly kind: 'Group'; readonly children: readonly Shape[]; readonly style: DrawStyle }
  | {
      readonly kind: 'Rectangle';
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
      readonly cornerRadius?: number;
      readonly style: DrawStyle;
    }
  | {
      readonly kind: 'Line';
      readonly x1: number;
      readonly y1: number;
      readonly x2: number;
      readonly y2: number;
      readonly style: DrawStyle;
    }
  | { readonly kind: 'Polyline'; readonly points: readonly DrawPoint[]; readonly style: DrawStyle }
  | { readonly kind: 'Polygon'; readonly points: readonly DrawPoint[]; readonly style: DrawStyle }
  | {
      readonly kind: 'Curve';
      readonly commands: readonly CurveCommand[];
      readonly style: DrawStyle;
    }
  | {
      readonly kind: 'Circle';
      readonly cx: number;
      readonly cy: number;
      readonly r: number;
      readonly style: DrawStyle;
    }
  | {
      readonly kind: 'Ellipse';
      readonly cx: number;
      readonly cy: number;
      readonly rx: number;
      readonly ry: number;
      readonly style: DrawStyle;
    }
  | {
      readonly kind: 'Label';
      readonly x: number;
      readonly y: number;
      readonly text: TextSource;
      readonly style: DrawStyle;
    };

/**
 * Phase 3077 — one declarative 2D draggable control point in `viewBox` user
 * space on `DrawingSpec.handles`. Binds at least one of `xStateKey` or
 * `yStateKey` to a reactive numeric `State` key; every drag or keyboard nudge
 * dispatches strictly through `Action.SetState` / `Action.Chain`.
 */
export interface DrawingHandle extends IdlRecord<'DrawingHandle'> {}

/** Phase 3129 (D94) — how the values of a handle's axis are spaced and what state holds
 * them as: a number, a day (`YYYY-MM-DD`) or an instant, ending in `Z` where `zoned`. */
export type DrawingScaleKind =
  | { readonly kind: 'Linear' }
  | { readonly kind: 'Log10' }
  | { readonly kind: 'SymLog'; readonly linearThreshold: number }
  | { readonly kind: 'Day' }
  | { readonly kind: 'Instant'; readonly zoned: boolean };

/** Phase 3129 (D94) — what a place along a handle's axis means: two places in the drawing
 * and the value at each. */
export interface DrawingScale extends IdlRecord<'DrawingScale'> {}

/**
 * Phase 3076 — one declarative 2D delta- or factor-driven numeric channel
 * bound to a reactive `State` key on `DrawingSpec.manipulation`.
 */
export interface DrawingAxisBinding extends IdlRecord<'DrawingAxisBinding'> {}

/**
 * Phase 3076 — declarative 2D surface manipulation capability slot on
 * `DrawingSpec`: optional primary drag (`x`, `y`), secondary pan (`panX`,
 * `panY`), bounded scalar `zoom`, and `reset` capability. Every gesture writes
 * strictly through `Action.SetState` / `Action.Chain`.
 */
export interface DrawingManipulation extends IdlRecord<'DrawingManipulation'> {}

export interface DrawingSpec extends IdlSpec<'Drawing'> {}

export interface SkeletonSpec extends IdlSpec<'Skeleton'> {}

/** Icon glyph size for the standalone `Icon` display kind (Phase 821). */
export type IconSize = EnumCase<'IconSize'>;

/**
 * Phase 821 — the standalone icon-only display kind: a decorative or labelled
 * glyph with no Button / Image envelope. `icon` names a glyph from the existing
 * icon vocabulary (the `data-icon` hook); `label` absent is decorative
 * (`aria-hidden="true"`), present is meaningful (`role="img"` + `aria-label`).
 */
export interface IconSpec extends IdlSpec<'Icon'> {}

export interface CalloutSpec<TMsg = unknown> extends IdlSpec<'Callout', TMsg> {}

export interface ProgressSpec extends IdlSpec<'Progress'> {}

export interface LabelValueRowSpec extends IdlSpec<'LabelValueRow'> {}

/**
 * A labeled TEXT fact — "Patient: Alice Smith". The complementary kind to the
 * numeric `Metric`/`LabelValueRow` (2026-07-17: the launch eval showed every
 * frontier model forcing text facts into Metric's numeric source — the missing
 * kind was the defect, not the type error). `value` is a TextSource, so
 * static / Bound / I18n values ride the label vocabulary.
 */
export interface FactSpec extends IdlSpec<'Fact'> {}

// ─── Input — interactive, carries Msg via Action<TMsg> ───────────────────────

export type InputKind<TMsg> =
  | { readonly kind: 'Form'; readonly spec: FormSpec<TMsg> }
  | { readonly kind: 'Filters'; readonly specs: readonly FilterSpec<TMsg>[] }
  | { readonly kind: 'Button'; readonly spec: ButtonSpec<TMsg> }
  | { readonly kind: 'Toggle'; readonly spec: ToggleSpec<TMsg> }
  | { readonly kind: 'FileUpload'; readonly spec: FileUploadSpec<TMsg> }
  | { readonly kind: 'Select'; readonly spec: SelectSpec<TMsg> };

export interface ToggleSpec<TMsg = unknown> extends Omit<IdlSpec<'Toggle', TMsg>, 'onChange'> {
  readonly onChange?: (value: boolean) => Action<TMsg>;
}

/**
 * Phase 3341 (D118) — one secondary action item in `ButtonSpec.menu`
 * (WIRE_FORMAT §3.6.54, bounded by `MAX_BUTTON_MENU_ITEMS = 32` per §21.13).
 * `disabled` omits on the wire at `false` and `tone` omits at `'Default'`;
 * this host spells both defaults as optional so callers omit them when at default.
 */
export interface ButtonMenuItem<TMsg = unknown> extends Omit<
  IdlRecord<'ButtonMenuItem', TMsg>,
  'disabled' | 'tone'
> {
  readonly disabled?: boolean;
  readonly tone?: ToneVariant;
}

export interface ButtonSpec<TMsg> extends Omit<IdlSpec<'Button', TMsg>, 'menu'> {
  readonly tooltip?: TextSource;
  /**
   * Optional bound disabled-state. Absent (the default) means the button is
   * always enabled; when present, the button is disabled whenever the bound
   * `boolean` resolves `true` — the canonical "disabled while a calc is in
   * flight" shape. The renderer emits the HTML `disabled` attribute when the
   * binding resolves `true` and omits it otherwise. ReplaceBinding-able +
   * introspectable under the slot name `Disabled` (mirrors `MetricSpec.trend`
   * / `TabsSpec.activeTag`).
   */
  readonly disabled?: Binding<boolean>;
  /**
   * Phase 3341 (D118) — optional bounded secondary action items (WIRE_FORMAT §3.6.54,
   * at most `MAX_BUTTON_MENU_ITEMS = 32` per §21.13). The IDL declares the member
   * omit-at-default (`[]`); this host spells the default as ABSENT, so every
   * `ButtonSpec` written before the member existed still type-checks. Absent and
   * `[]` are one fact and encode identically (the member is omitted).
   */
  readonly menu?: readonly ButtonMenuItem<TMsg>[];
}

export interface SelectSpec<TMsg> extends Omit<
  IdlSpec<'Select', TMsg>,
  'value' | 'groups' | 'multiple'
> {
  /**
   * Phase 2571 — option groups (WIRE_FORMAT §3.6.30). The IDL declares the member
   * omit-at-default (`[]`); this host spells the default as ABSENT, so every
   * `SelectSpec` written before the member existed still type-checks. Absent and
   * `[]` are one fact and encode identically (the member is omitted).
   */
  readonly groups?: readonly SelectOptionGroup[];
  /**
   * The single-select selection. The IDL types it `Binding<string>`; this host
   * widens the payload to `string | undefined` because an unselected control is
   * a `Static` binding carrying NO value (Phase 677: absence is structural — the
   * key is omitted on the wire, never `null`), which `Binding<string>` cannot
   * spell. Optional since Phase 1962: a single-select carries it (required on
   * the wire); a multi-select (`multiple: true`) carries `values` instead and
   * omits `value`.
   */
  readonly value?: Binding<string | undefined>;
  /**
   * Optional since Phase 426 (the control write-back default): omitted, the
   * renderer writes the chosen option back to a writable `value` binding
   * (`State` / `Filter`; a cleared choice clears the slot); a present handler
   * dispatches exactly as before (`"onChange":"<closure>"`, byte-stable).
   */
  readonly onChange?: (value: string | undefined) => Action<TMsg>;
  /**
   * Optional bound disabled-state (Phase 130 — the interactive-state class-fix
   * generalising `ButtonSpec.disabled`). Absent (the default) means the select
   * is always enabled; when present, the `<select>` is disabled whenever the
   * bound `boolean` resolves `true`. ReplaceBinding-able + introspectable under
   * the slot name `Disabled`.
   */
  readonly disabled?: Binding<boolean>;
  /**
   * Multi-select flag (Phase 291). `false`/absent (the default) is
   * single-select — `value` / `onChange` carry the chosen option. The field is
   * omit-at-default (Phase 2413): absent stays absent on the wire (the
   * degenerate case stays byte-identical to pre-multi-select fixtures) and an
   * explicit `false` decodes and re-encodes without the member. Like `groups`, this
   * host spells the default as ABSENT, so the member stays optional in the type and
   * absent and `false` are one fact. When `true`, the renderer emits a
   * `<select multiple>` and the selection is carried by `values` (a list).
   */
  readonly multiple?: boolean;
  /**
   * The multi-select value binding (Phase 291). Absent for single-select
   * (omitted on the wire); present when `multiple` — resolves to the list of
   * selected option values. ReplaceBinding-able + introspectable under the
   * slot name `Values`.
   */
  readonly values?: Binding<readonly string[]>;
  /**
   * The multi-select change handler (Phase 426): rides the wire as its own
   * `"onChangeMulti":"<closure>"` sentinel when present; omitted, a change
   * writes the selected list back to a writable `values` binding.
   */
  readonly onChangeMulti?: (values: readonly string[]) => Action<TMsg>;
}

export interface SelectOption {
  readonly value: string;
  readonly label: TextSource;
}

/**
 * Phase 2571 — a named group of a `Select`'s options (WIRE_FORMAT §3.6.30).
 * `values` names options of the same `Select` by their `value`; options no group
 * names render after the groups, ungrouped. `SelectSpec.groups` is
 * omit-at-default: absent and `[]` are one fact (no grouping).
 */
export interface SelectOptionGroup extends IdlRecord<'SelectOptionGroup'> {}

export interface FormSpec<TMsg> extends IdlSpec<'Form', TMsg> {
  /**
   * Optional bound form-level disabled-state (Phase 130 — the interactive-state
   * class-fix generalising `ButtonSpec.disabled`). Absent (the default) leaves
   * the form enabled; when present, the renderer wraps the fields + submit in a
   * `<fieldset disabled>` (native HTML cascade) so every descendant control is
   * disabled whenever the bound `boolean` resolves `true`. ReplaceBinding-able +
   * introspectable under the slot name `Disabled`.
   */
  readonly disabled?: Binding<boolean>;
}

/**
 * The named input format a `FieldRule` accepts (Phase 864) — lower-case on the wire.
 * Three cases and no more: the other HTML input types (`password`, `search`, `number`,
 * `color`) carry no demand evidence, and `number` would collide with `RangedNumber`.
 *
 * Distinct from `Format`, which is a `Binding` case about OUTPUT presentation. This is
 * about which values are ACCEPTED on input.
 */
export type TextFormat = EnumCase<'TextFormat'>;

/** The comparison a cross-field `CompareRule` makes (Phase 864) — lower-case on the wire. */
export type CompareOp = EnumCase<'CompareOp'>;

/**
 * The cross-field predicate (Phase 864), and the reason it needed almost no new
 * vocabulary. `against` is a `Binding` — that is the whole mechanism rather than an
 * accident of typing: any read slot may take a Binding, and the auto-bind rule already
 * puts every form field's value in State under the field's own id, so
 * `{"$type":"State","key":"<sibling id>"}` reads the sibling with no addressing syntax.
 *
 * Six operators, one operand, and deliberately nothing else — no boolean combinators, no
 * arithmetic, no nesting. Ordering follows the `DateRange` precedent: same-variant
 * ISO-8601 strings compare lexicographically in chronological order, so a date comparison
 * is an ordinal string compare with no parsing and no locale. A comparison between values
 * of different shapes is UNMET rather than an error — a half-filled form is a normal state.
 */
export interface CompareRule {
  readonly op: CompareOp;
  readonly against: Binding<unknown>;
}

/**
 * A field's declared constraint (Phase 864): the ACCEPTED SET, where `FormFieldKind` names
 * the CONTROL. Every slot is optional and the whole record is optional on `FormField`, so
 * a form authored before the addition is byte-identical on the wire.
 *
 * **It carries no numeric or temporal bound.** `RangedNumber` already carries `min`/`max`
 * and `Date` already carries `min`/`max`; the rule slot never duplicates a bound the
 * control already carries, because two sources for one bound are free to disagree.
 *
 * What a declared rule OBLIGES is a normative host obligation stated as a semantic
 * invariant rather than DOM parity: a host that draws a submit affordance must not submit
 * while a rule is unmet, and must show which field is unmet. It is **not** a security
 * boundary — client enforcement is an affordance, and a server re-check is where the trust
 * floor sits.
 *
 * A rule that constrains nothing is refused at decode: `message` alone is the prose shown
 * when some other slot is unmet, not a constraint of its own.
 */
export interface FieldRule {
  readonly format?: TextFormat;
  readonly pattern?: string;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly compare?: CompareRule;
  readonly message?: TextSource;
}

export interface FormField<TMsg> {
  readonly id: string;
  readonly label: TextSource;
  readonly kind: FormFieldKind<TMsg>;
  readonly required: boolean;
  readonly help?: TextSource;
  /** Phase 864 — the declared constraint. Absent means unconstrained beyond `required`. */
  readonly rule?: FieldRule;
  /** Phase 2517 — the field's operable surface (WIRE_FORMAT §31.1). Absent at `undefined`. */
  readonly affordance?: Affordance;
  /** Phase 3364 (D108) — optional reactive disabled binding. Absent at `undefined`. */
  readonly disabled?: Binding<boolean>;
}

/**
 * Phase 2517 — the affordance a `Select`, `Button` or form field declares
 * (WIRE_FORMAT §31.1): further set / read phrasings, spoken aliases, a
 * description, `clearable` and the `neverControllable` opt-out. Every member is
 * omit-at-default, so `{}` declares nothing beyond the node itself.
 */
export interface Affordance extends IdlRecord<'Affordance'> {}

/** Phase 2517 — a spoken `alias` resolving to the canonical option `value`. */
export interface AffordanceAlias extends IdlRecord<'AffordanceAlias'> {}

// Every handler is optional (Phase 426 — the control write-back default, the Phase 423
// filter-chip mechanics generalised; a chip's control is a FormFieldKind, so this is its slot).
// A present handler dispatches exactly as before (`"<closure>"` sentinel on the wire); omitted —
// the AI-authored / decoded shape — the renderer writes the typed change back
// to the field's own `value` binding when that binding is directly
// `State`/`Filter` (any other shape is inert — FUARAN069).
export type FormFieldKind<TMsg> =
  | {
      readonly kind: 'Text';
      readonly value: Binding<string>;
      readonly onChange?: (value: string) => Action<TMsg>;
    }
  | {
      readonly kind: 'Number';
      readonly value: Binding<number>;
      readonly onChange?: (value: number) => Action<TMsg>;
    }
  | {
      readonly kind: 'Checkbox';
      readonly value: Binding<boolean>;
      readonly onChange?: (value: boolean) => Action<TMsg>;
    }
  /**
   * The on/off SWITCH affordance. Identical data to `Checkbox` — a boolean with
   * the same write-back — but a different control and, the part that matters, a
   * different a11y contract: `role="switch"` + `aria-checked`, announced as
   * on/off rather than checked.
   */
  | {
      readonly kind: 'Toggle';
      readonly value: Binding<boolean>;
      readonly onChange?: (value: boolean) => Action<TMsg>;
    }
  | {
      readonly kind: 'Choice';
      readonly options: Binding<readonly SelectOption[]>;
      readonly value: Binding<string | undefined>;
      readonly onChange?: (value: string | undefined) => Action<TMsg>;
    }
  | {
      readonly kind: 'TextArea';
      readonly value: Binding<string>;
      readonly onChange?: (value: string) => Action<TMsg>;
      readonly rows: number;
    }
  | {
      // 0.2.0 — dual-thumb numeric range (absorbed FilterKind.RangeFilter).
      readonly kind: 'Range';
      readonly value: Binding<readonly [number, number]>;
      readonly onChange?: (value: readonly [number, number]) => Action<TMsg>;
      readonly constraints?: NumberFieldConstraints;
    }
  | {
      readonly kind: 'RangedNumber';
      readonly value: Binding<number>;
      readonly onChange?: (value: number) => Action<TMsg>;
      readonly constraints: NumberFieldConstraints;
    }
  | {
      readonly kind: 'SegmentedChoice';
      readonly options: Binding<readonly SelectOption[]>;
      readonly value: Binding<string | undefined>;
      readonly onChange?: (value: string | undefined) => Action<TMsg>;
      readonly orientation: Orientation;
    }
  | {
      // Phase 288 — native date / time / datetime control. The bound `value` is
      // an ISO-8601 string; `variant` chooses the native input; optional `min` /
      // `max` are ISO strings, `step` is seconds. Mirrors `RangedNumber`'s
      // omit-when-undefined discipline for the bound fields.
      // Phase 1811 — `DateTime` (was `Date`): the field already took a date, a time of
      // day or both via `variant`; the name now says so.
      readonly kind: 'DateTime';
      readonly value: Binding<string>;
      readonly onChange?: (value: string) => Action<TMsg>;
      readonly variant: DateTimeVariant;
      readonly constraints: DateFieldConstraints;
    }
  | {
      // Phase 725 — single-control date range: `Range`'s pair mechanics with
      // `Date`'s value conventions. The bound value is the ordered `(from, to)`
      // pair, each end an ISO-8601 string in the `variant`'s shape; it rides
      // the wire as the bare `{from, to}` object (no `Static` envelope — the
      // `Range` posture) and is held in memory as a two-element tuple (also the
      // `Range` precedent). A LITERAL pair must satisfy `from <= to` by ordinal
      // compare — the decoder rejects an inverted one (`WRONG_TYPE`); a bound
      // pair's ordering is a runtime concern. `variant` chooses the native
      // input; the optional `min` / `max` (ISO strings) + `step` (seconds)
      // bound BOTH ends, mirroring `Date`'s omit-when-undefined discipline.
      readonly kind: 'DateTimeRange';
      readonly value: Binding<readonly [string, string]>;
      readonly onChange?: (value: readonly [string, string]) => Action<TMsg>;
      readonly variant: DateTimeVariant;
      readonly constraints: DateFieldConstraints;
    }
  | {
      // Phase 1113 — the typeahead / autocomplete control. `Choice` is a bounded
      // menu the reader scans; `Combobox` is a searchable one it FILTERS, which
      // is what makes a two-hundred-option source usable rather than merely
      // valid. The option source is an ordinary binding, so a `Query`-bound one
      // IS the asynchronous suggestion feed — no coordination vocabulary is
      // minted for it. `allowFreeText` omits at `false` on the wire, which makes
      // the shortest document the CONSTRAINED one. The value slot and handler
      // are `Choice`'s, deliberately: the constrained combobox is a searchable
      // select, so the two must not differ at a call site that migrates between
      // them.
      readonly kind: 'Combobox';
      readonly allowFreeText: boolean;
      readonly options: Binding<readonly SelectOption[]>;
      readonly value: Binding<string | undefined>;
      readonly onChange?: (value: string | undefined) => Action<TMsg>;
    }
  | {
      // Phase 1121 — SEVERAL values accumulated as removable chips, over a
      // suggestion set that may be open, searchable, asynchronous, or absent
      // entirely. Recipients, labels, skills.
      //
      // THE TRIANGLE, which is the line an emitter has to hold: a CLOSED set
      // small enough to scan is a `Select` with `multiple`; ONE value from a
      // large or asynchronous set is a `Combobox`; SEVERAL values over a set
      // that is open, or that the document does not enumerate at all, is this.
      // A `Combobox` PER ITEM is not a smaller version of this control — it is
      // N single-value fields with N ids, no gesture that removes the third
      // entry, and a submission shaped like `tag1`, `tag2`, `tag3` rather than
      // one list.
      //
      // Every member is OPTIONAL on the wire, so the bare discriminator is a
      // complete, useful document — the plain open token box, which is the
      // commonest shape this control takes.
      readonly kind: 'Tokens';
      // `allowFreeText` omits at TRUE, the OPPOSITE polarity to `Combobox`'s,
      // and this is the one thing about the case a host is most likely to get
      // wrong. The two differ because their sets differ: `Combobox.options` is
      // REQUIRED so "constrained" is its resting state, where `suggestions`
      // here is optional so "open" is this one's. The default follows the
      // required-ness of the set — one rule, not two habits.
      readonly allowFreeText: boolean;
      // The ORDERED list, and the order is the READER'S: chips appear where they
      // were added. A host MUST NOT sort or de-duplicate it — both would rewrite
      // a fact the reader can see, and de-duplication would silently repair a
      // document the specification says is wrong.
      readonly value: Binding<readonly string[]>;
      // Optional, which is the difference from `Combobox.options`. An ABSENT
      // source and an EMPTY one are different facts: absent means the control
      // has no candidate set at all, resolved-empty means it has one that is
      // currently empty — which is also every asynchronous source's first frame.
      // A `Binding.Query` here IS the async feed; nothing names a request, a
      // debounce or a minimum query length.
      readonly suggestions?: Binding<readonly SelectOption[]>;
      // The WHOLE list on every add and every remove, never a delta, which is
      // what lets the declarative write-back rewrite the slot and keep the order
      // with no host code.
      readonly onChange?: (value: readonly string[]) => Action<TMsg>;
    }
  | {
      // Phase 1130 — a SUBJECTIVE SCORE on a small ordinal scale. The line an
      // emitter has to hold is one sentence: a rating is a judgement a person
      // GIVES, a `RangedNumber` is a measurement they REPORT. Both carry a
      // floating-point value and a ceiling, which is exactly why the sentence is
      // written down rather than left to be inferred from the shapes.
      readonly kind: 'Rating';
      // The scale, and the case's only REQUIRED member: it is what the control
      // announces as `aria-valuemax`, and a rating with no declared ceiling is
      // not a scale. A `max` below 1 is `WRONG_TYPE` and is REFUSED, not
      // clamped — a scale with no positions has nothing to draw, nothing to
      // announce and no keystroke that could change anything.
      readonly max: number;
      // Omits at `false`, and the polarity is load-bearing: the SHORTEST rating
      // document is the WHOLE-STAR one. It governs ENTRY, never DISPLAY — the
      // granularity of a keystroke and of a pointer commit — and a host MUST NOT
      // quantise a resolved value to it.
      readonly allowHalf: boolean;
      // A FLOAT even where nothing can type a fraction, and this is normative
      // rather than incidental: the commonest rating a reader sees is an
      // AVERAGE arriving through a `Query` binding, and an integer slot could
      // not carry it. A host MUST render a fractional value as a partial
      // position rather than rounding it.
      readonly value: Binding<number>;
      readonly onChange?: (value: number) => Action<TMsg>;
    }
  | {
      // Phase 1130 — the platform's own colour picker. Note what it is NOT: a
      // CONTROL, and not a `rule.format` — a format constrains the text a reader
      // types into a text box, where this is a swatch that opens the operating
      // system's colour picker.
      //
      // Both members are optional, so the bare discriminator is a complete,
      // auto-bound colour field.
      readonly kind: 'Color';
      // `#rrggbb` and nothing else — six hexadecimal digits after a `#`, either
      // case. That is the one form a native colour input can hold or return, so
      // it is the wire form too rather than a wider colour syntax the control
      // would silently narrow. A `Static` literal outside that shape is
      // `WRONG_TYPE` and is refused, not coerced. CASE IS PRESERVED, never
      // normalised: browsers normalise at the DOM, which is their business and
      // not the wire's.
      readonly value: Binding<string>;
      readonly onChange?: (value: string) => Action<TMsg>;
    }
  | {
      // Phase 2755 — a response curve the reader SHAPES by moving its knots,
      // whose value is the knot list an `Interpolate` expression reads through a
      // named list parameter. The line an emitter has to hold: a curve the reader
      // shapes is a `Curve`; a curve the reader only reads is a `Chart`; one
      // quantity the reader drags is a `RangedNumber` (WIRE_FORMAT.md §3.6.39).
      readonly kind: 'Curve';
      // Omits at `linear`. The tokens are `Interpolate`'s own `kind` tags, so the
      // control and the pipeline reading its value name one method one way.
      readonly method: CurveMethod;
      // `[[x, y], …]` in the document's own order — at least two knots, every
      // coordinate finite, `x` strictly increasing. A `Static` literal that
      // breaks the rule is `WRONG_TYPE` at the value slot and is refused.
      readonly value: Binding<readonly CurveKnot[]>;
      // The declared domain and range, both REQUIRED: a control that draws needs
      // its two scales, and a scale read off the knots would move under the drag.
      readonly x: CurveScale;
      readonly y: CurveScale;
      // The WHOLE knot list on every move.
      readonly onChange?: (value: readonly CurveKnot[]) => Action<TMsg>;
    }
  | {
      // Phase 3180 (D81) — single-thumb bounded scalar slider (`<input type="range">`).
      // Finite `min < max` and positive finite `step` (when present) are enforced at
      // decode (`WRONG_TYPE`) and `preEmitValidate` (`FUARAN205`).
      readonly kind: 'Slider';
      readonly min: number;
      readonly max: number;
      readonly step?: number;
      readonly unit?: string;
      readonly value: Binding<number>;
      readonly onChange?: (value: number) => Action<TMsg>;
    };

/**
 * The emittable `FormFieldKind` vocabulary — one entry per wire `kind.$type` a
 * conformant host encodes/decodes in a control position. ONE vocabulary, two
 * carriers: a `Form` spec's `fields[]` and a `Filters` spec's `items[]`
 * (WIRE_FORMAT.md §11.2).
 *
 * This is the SINGLE enumeration, on the `NODE_KIND_NAMES` pattern: `@fuaran-ui/ops`
 * projects the control decoder's `UNKNOWN_DU_CASE` hint from it, and the corpus
 * suite pins it against the generated manifest `formFieldKinds` array — so a case
 * added here reaches both, and neither can fall behind the other. Before this
 * existed the vocabulary was a hand-typed hint string per host, which is how
 * `DateRange` shipped into the corpus and sat unadopted in four hosts with every
 * gate green.
 *
 * The order is the IDL's (it is the hint's order), which the sibling hosts'
 * generated hints share; the list is a projection of `UNION_CASES` (Phase 2073).
 */
export const FORM_FIELD_KIND_NAMES: readonly string[] = Object.keys(UNION_CASES.FormFieldKind);

export interface NumberFieldConstraints {
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
}

/** Optional date/time-field bounds (Phase 288). `min` / `max` are ISO-8601
 *  strings; `step` is seconds. Absent ⇒ the renderer omits the HTML attribute. */
export interface DateFieldConstraints {
  readonly min?: string;
  readonly max?: string;
  readonly step?: number;
}

/**
 * 0.2.0 filters-unification: the chip's control is an ordinary
 * `FormFieldKind` — one control vocabulary for forms and filter strips.
 * A control whose `value` binding is omitted on the wire decodes to
 * `Filter(name)` (the item's declared name IS the store key). The old
 * parallel FilterKind family is retired (pre-launch clean break).
 */
export interface FilterSpec<TMsg> {
  readonly name: string;
  readonly label: TextSource;
  readonly field: FormFieldKind<TMsg>;
  /** Phase 3364 (D108) — optional reactive disabled binding. Absent at `undefined`. */
  readonly disabled?: Binding<boolean>;
}

export interface FileUploadSpec<TMsg> extends IdlSpec<'FileUpload', TMsg> {
  /**
   * The selection handler. Optional (Phase 1962, as the IDL and §3.2 table have
   * had it since the handler sweep): a declarative upload carries none and the
   * wire omits the key; present, it rides as the `"<closure>"` sentinel. An
   * upload with no handler reads its selection and runs nothing — the host that
   * wants the files declares the handler.
   */
  readonly onSelect?: (files: readonly FileSelection[]) => Action<TMsg>;
  /**
   * Optional bound disabled-state (Phase 130 — the interactive-state class-fix
   * generalising `ButtonSpec.disabled`). Absent (the default) leaves the upload
   * control enabled; when present, the `<input type=file>` is disabled whenever
   * the bound `boolean` resolves `true`. ReplaceBinding-able + introspectable
   * under the slot name `Disabled`.
   */
  readonly disabled?: Binding<boolean>;
  /**
   * Phase 1115 — the control renders a drop zone. Omitted on the wire when
   * `false`, so an upload that says nothing is the plain picker.
   *
   * This names an INGRESS ROUTE, not a gesture: the drag-over, the drop and the
   * visible drop state are the renderer's affordance, and a dropped file
   * resolves through the same `onSelect` / `FileSelection` path a picked one
   * does, filtered by `accept` and bounded by `multiple` exactly as a picked one
   * is. The drop zone is ADDITIONAL — the picker and its label are always
   * emitted, because there is no keyboard equivalent of a drag.
   */
  readonly dropTarget: boolean;
  /**
   * Phase 1115 — a paste carrying files or images, on the focused control,
   * resolves through the same selection path. Omitted on the wire when `false`.
   *
   * It admits no clipboard-READING capability: what a host attaches is a
   * `paste` listener, which fires only on the reader's own paste and carries
   * only what the reader pasted.
   */
  readonly acceptPaste: boolean;
  /**
   * Phase 1116 — WHICH of the reader's own recording devices the platform
   * should open in place of the file browser. The THIRD ingress route, and the
   * only one that PRODUCES a file rather than moving one that already exists.
   *
   * OPTIONAL, not omit-at-default, and the distinction is real: "say nothing"
   * is a state of its own — an upload naming no device asks for the ordinary
   * file browser, which is not one of the two devices wearing a default. A
   * present value outside the set is `UNKNOWN_DU_CASE` at the member's own path
   * (a BARE enum, so no `.$type` suffix) and MUST NOT fall back to either
   * device.
   *
   * `capture` and `accept` are ONE statement and a host emits both exactly as
   * declared: a host MUST NOT synthesise an `accept` from the declared device.
   */
  readonly capture?: CaptureSource;
  /**
   * Phase 1117 — the host-registered destination an upload streams its selected
   * files to. The fourth thing added to this control and the only one about what
   * happens AFTER the selection: the other three are ingress routes, this is
   * egress.
   *
   * It is a NAME, and it is a name because it must never be an ADDRESS. The
   * string is an id the host has registered with its own upload sink; it is not
   * a URL, not a path, not a template, and nothing on this member is ever
   * fetched or joined to a base. A wire document comes from an arbitrary
   * emitter, and a URL here would let that emitter choose where a reader's file
   * goes.
   *
   * Optional; the EMPTY STRING is REFUSED (`WRONG_TYPE`) rather than read as
   * absence — it is a name no host registers, so a document carrying it
   * describes an upload that can never stream, and reading it as absence
   * silently turns an upload the author meant to stream into a client-only one.
   * An UNREGISTERED non-empty id is NOT a decode refusal: whether an id is
   * registered is a fact about the host, not about the document.
   */
  readonly destination?: string;
  /**
   * Phase 1548 — the largest single file this control accepts, in bytes. PER
   * FILE, not per selection: it bounds each file the reader picks, which is what
   * makes it the quantity the `file-read` route can be measured against and what
   * makes it meaningful on a single-file upload. A control bounding a whole
   * multiple selection states both members, and the total it declares is
   * `maxBytes * maxFiles`.
   *
   * Optional; absent declares no ceiling, which is the pre-1548 control and the
   * wire identity. A present value must be a POSITIVE integer — `0` and below
   * are `WRONG_TYPE` at the member's own path, because a ceiling of zero is not
   * a small ceiling but a control that can accept nothing.
   *
   * 32-BIT, per WIRE_FORMAT §7.1: every typed integer slot this format declares
   * is a signed 32-bit integer, so the largest declarable ceiling is
   * `2147483647`. A larger value is a `WRONG_TYPE` naming the slot's range,
   * never a number silently wrapped.
   */
  readonly maxBytes?: number;
  /**
   * Phase 1548 — how many files this control accepts in one selection. Optional;
   * absent declares no ceiling. Meaningful only alongside `multiple`: a
   * single-file upload admits one file by construction, so a ceiling there is
   * INERT rather than wrong — not refused, deliberately, since the bytes
   * describe a control every host renders identically with or without it.
   *
   * Positive-only on the same terms as `maxBytes`.
   */
  readonly maxFiles?: number;
}

/**
 * Phase 1116 — the recording device a `FileUpload` asks the platform to open.
 * A BARE enum on the wire (no `$type`), so an unknown token reports at the
 * member's own path.
 *
 * There is no display-capture case and there will not be one by widening this:
 * a screen capture reaches every window the reader has open rather than one
 * device behind the picker, so it is a different class of thing.
 */
export type CaptureSource = EnumCase<'CaptureSource'>;

/**
 * Requested encoding for `Action.ReadFileBody` (Phase 136). The renderer's
 * default browser impl maps each to a `FileReader` projection. Encodes as a
 * bare-string enum on the wire (WIRE_FORMAT §3.5).
 *  - `Text`    → `readAsText` (CSV / JSON / plain text)
 *  - `Base64`  → the file's bytes base64-encoded with no data-URL prefix
 *  - `DataUrl` → the full `data:<mime>;base64,…` string
 */
export type FileReadEncoding = EnumCase<'FileReadEncoding'>;

/**
 * An opaque, host-held reference to a user-selected file's blob (Phase 136).
 * `id` is a renderer-assigned token — the ONLY part that serialises (a blob
 * cannot cross the wire). `handle` carries the actual browser `File` on
 * browser hosts so `Action.ReadFileBody` can read it without consumer-side
 * `FileReader` interop; it is absent on non-browser hosts and on decoded trees.
 */
export interface FileRef {
  readonly id: string;
  readonly handle?: unknown;
}

export interface FileSelection {
  readonly name: string;
  readonly size: number;
  readonly mimeType: string;
  /**
   * Phase 136 — opaque handle to the selected file's blob, so `onSelect` can
   * chain `Action.ReadFileBody` to ingest the body. Carries the browser `File`
   * on `ref.handle` browser-side; only `ref.id` ever serialises.
   */
  readonly ref: FileRef;
}

// ─── Visualisation — data-bound, complex ─────────────────────────────────────

export type VisKind<TMsg> =
  | { readonly kind: 'Grid'; readonly spec: GridSpec<TMsg> }
  | { readonly kind: 'Chart'; readonly spec: ChartSpec<TMsg> }
  // Phase 393 — the `Table` case is retired; static read-only tables are the
  // `GridSpec.staticRows` mode of `Grid`. A legacy `Table` wire tag decode-upgrades
  // into a read-only `Grid` (never re-encodes as `Table`).
  | { readonly kind: 'Map'; readonly spec: MapSpec<TMsg> };

/**
 * Tree-level grid spec. Row-typed fields are erased to `unknown` (the TS
 * analogue of the F# `obj`-erasure boundary) because `Node<TMsg>` cannot
 * carry the row type parameter. The author surface is the typed
 * `GridSpecOf<TRow, TMsg>`, which `fuaran.grid` erases into this shape.
 */
export interface GridSpec<TMsg> extends IdlSpec<'DataGrid', TMsg> {
  // Phase 425 — `rowKey` (closure) is optional; `rowKeyField` names a row property for the key. A
  // decoded grid uses the field for stable identity with zero host code. Closure wins when both present.
  readonly rowKey?: (row: unknown) => string;
  // Phase 818 — the grid-sort header affordance for a DATA-BOUND grid: names
  // the State key carrying the sort descriptor
  // `{"column": <index>, "direction": "asc"|"desc"}`. When set, the runtime
  // renders sortable column headers (a header click writes the toggled
  // descriptor via the SetState path) and sorts its resolved rows by the
  // state-carried descriptor before rendering. Sorting keys off the clicked
  // column's `field` — a field-less closure column renders without the
  // affordance. Omitted on the wire when absent; `staticRows`' own Phase-801
  // sort intent is untouched.
  readonly sortStateKey?: string;
  // Phase 862 — declarative pagination, the second instance of the
  // grid-behaviour rule (Phase 860's charter): a behaviour the user drives
  // names the State key the grid both writes and reads. `pageStateKey` carries
  // the descriptor `{"page": <1-based int>}`; `pageSize` is how many rows a
  // page holds. When both are set the runtime renders a pager and shows one
  // page at a time; the pager is renderer-owned, so a decorative pager (a
  // button writing state nothing reads) cannot be authored. Where the source is
  // a `Query` whose `dependsOn` names the page key, the HOST pages and the grid
  // does not slice. Both omitted on the wire when absent.
  readonly pageSize?: number;
  // Phase 1892 — the row window, the fourth instance of the same rule.
  // `windowStateKey` names the State key carrying `{"offset": <int >= 0>,
  // "count": <int >= 1>}`, which the renderer writes as the viewport moves and
  // reads back to present only that slice of the rows. `rowTotal` is the
  // DECLARED size of the whole result set for a grid whose host slices it (a
  // `Query` whose `dependsOn` names the window or page key); it is read only
  // there. Both omitted on the wire when absent.
  readonly windowStateKey?: string;
  // Phase 861 — the bound path's declared INITIAL order, reusing the same
  // `DefaultSort` record and field name `staticRows` carries (Phase 801): same
  // behaviour, same spelling, no twin. It applies while the sort state key
  // carries nothing; once the user has sorted, the state wins. A grid may
  // declare it with no `sortStateKey` at all — an initial order without
  // interactive re-sorting.
  readonly defaultSort?: DefaultSort;
  // Phase 863 — the DECLARED edit destination: the State key an edited cell's
  // whole updated rows value commits to. Absent keeps Phase 663's shipped
  // behaviour (write back to the grid's own State `source`). Present, it names
  // the destination explicitly — what census row #27 asked for, since the only
  // previous spelling was a closure erasing to "<closure>".
  readonly editStateKey?: string;
  // Phase 2750 — the edit RECORD: the State key to which the renderer writes
  // each committed cell edit as its `GridEdit` payload, beside the whole-rows
  // write to the edit destination, which does not change. Written only where
  // the destination is the grid's own `State` source (the op addresses the
  // table that key holds). Not `-StateKey`: the grid writes it and never reads
  // it. Omitted on the wire when absent; any other type is WRONG_TYPE.
  readonly editOpKey?: string;
  // Phase 934 — declarative row reorder. Omit-when-false, matching `editable`:
  // for an affordance flag "not stated" and "explicitly off" are the same
  // state. The reordered rows commit to the same destination an edit does
  // (`editStateKey`, else the Phase-663 State-source floor) — a reorder IS a
  // write of the whole updated rows value, so it mints no second key.
  readonly reorderable: boolean;
  // Phase 1123 — the two sides of ONE shared State key, and between them they
  // say exactly one thing: THESE GRIDS EXCHANGE ROWS. A grid declaring
  // `transferOutKey` K may RELEASE rows onto K; one declaring `transferInKey` K
  // ACCEPTS rows arriving on it; one declaring both with one K does each.
  // Nothing else is named — not the drag, not the drop, not the drag image, not
  // the keyboard route, not the visible drop state.
  //
  // TWO members and not one symmetric key, because the one-way ends are
  // ordinary: an archive column that accepts and never releases, a Done column
  // that releases nothing back. Neither carries the `-StateKey` suffix the
  // sibling behaviour fields do, deliberately: that suffix marks a key a grid
  // both writes AND READS to change its own presentation, and neither end reads
  // this one for its own presentation. Both omitted on the wire when absent; a
  // present member of any other type is WRONG_TYPE and is never coerced.
  readonly transferOutKey?: string;
  // Phase 1125 — this grid's rows are the reader's to take. Omitted at `false`.
  // The grid-behaviour rule reached by a node that writes NOTHING: every other
  // member of that family names a State key because the behaviour it declares
  // writes something the grid reads back, and an export writes nothing, so
  // there is no key it could name and no reader of that key to disappoint. The
  // boolean is the whole declaration — not the format, not the file name, not
  // the control, not the gesture, and not which rows.
  readonly exportable: boolean;
  // Phase 1473 — no row of this grid is split across a page boundary. Omitted at
  // `false`; scoped to the paged medium. It applies to the grid's ROWS, not to
  // the grid as a whole.
  readonly keepRowsTogether: boolean;
  // Phase 1473 — the column headers repeat at the top of every page the grid
  // continues onto. Omitted at `false`; scoped to the paged medium.
  readonly repeatHeader: boolean;
  // Phase 3340 (D117) — hierarchical expandable multi-column treegrid fields.
  readonly parentKeyField?: string;
  readonly expandedStateKey?: string;
  readonly onRowClick?: (row: unknown) => Action<TMsg>;
  // Phase 393 — the static read-only mode. When present, this grid is a static text table
  // folded in from the retired `Table`: the renderer emits semantic `<table>` markup from
  // these `TextSource` cells and ignores `source` / `columns`. Absent for a data-bound grid,
  // so every existing grid fixture stays byte-identical. A legacy `Table` document
  // decode-upgrades into a grid with this field set.
  // Phase 801 — `sortable` / `defaultSort` are the declarative sort intent. Both optional;
  // both absent is the pre-801 wire byte-for-byte. `sortable` declares what the table
  // INVITES, not what a host guarantees; `defaultSort` is an initial presentation order,
  // distinct from the transform pipeline's data `sort`.
  readonly staticRows?: StaticRows<TMsg>;
}

/** A per-row action button on a static table (Phase 2549, D105). */
export interface RowAction<TMsg = unknown> {
  readonly action: Action<TMsg>;
  readonly label: TextSource;
}

/** A static read-only table's rows (the `GridSpec.staticRows` mode, Phase 393; sort intent Phase 801; rowAction Phase 2549). */
export interface StaticRows<TMsg = unknown> extends IdlRecord<'StaticRows', TMsg> {}

/**
 * A static table's declared initial order (Phase 801). `column` is a NON-NEGATIVE index
 * into `staticRows.headers`; `direction` is the closed two-value wire enum. An index past
 * the end of `headers` is deliberately not a decode error — it is a relation between two
 * sibling values, which a per-object codec does not judge.
 */
export interface DefaultSort {
  readonly column: number;
  readonly direction: SortDirection;
}

/** Sort direction on a `DefaultSort` (Phase 801) — lower-case on the wire. */
export type SortDirection = EnumCase<'SortDirection'>;

/** Typed author-facing facade for `GridSpec`. `fuaran.grid` erases it. */
export interface GridSpecOf<TRow, TMsg> {
  readonly source: Binding<readonly TRow[]>;
  readonly rowKey: (row: TRow) => string;
  readonly columns: readonly Column<TRow, TMsg>[];
  readonly onRowClick?: (row: TRow) => Action<TMsg>;
  readonly editable: boolean;
  readonly parentKeyField?: string;
  readonly expandedStateKey?: string;
}

export interface Column<TRow, TMsg> {
  readonly label: string;
  readonly value: (row: TRow) => CellValue;
  readonly format: CellFormat;
  readonly kind: CellKind<TRow, TMsg>;
  readonly width: ColumnWidth;
}

/** Tree-level row-erased `Column`. `column.erase` boxes a typed `Column`. */
export interface ColumnErased<TMsg> {
  readonly label: string;
  // Phase 425 — `value` (closure) is optional; `field` names a row property projected to the cell.
  // A decoded column renders from `field` with zero host code. Closure wins when both present.
  readonly value?: (row: unknown) => CellValue;
  readonly field?: string;
  // Phase 861 — per-column sort NARROWING on the bound path (Phase 860's
  // charter rule: a column flag narrows a behaviour, never widens it). Absent =
  // inherit, i.e. sortable iff the column has a `field` and the grid declares
  // `sortStateKey`. `false` opts this column out. `true` is the inherited
  // default made explicit and is an ERROR where the grid declares no
  // `sortStateKey`. Omitted on the wire when absent.
  readonly sortable?: boolean;
  // Phase 863 — per-column EDITABILITY narrowing, the same rule on the write
  // side. Absent = inherit the grid-level `editable`. `false` makes this column
  // read-only under a grid-level `true` — the declaration "read-only implied by
  // omission" could not express. `true` under a non-editable grid is an ERROR:
  // a column narrows, never widens. Omitted on the wire when absent.
  readonly editable?: boolean;
  readonly format: CellFormat;
  readonly kind: CellKindErased<TMsg>;
  readonly width: ColumnWidth;
}

/** Phase 3363 (D107) — one declarative row-varying action button on a typed `DataGrid` column. */
export interface RowButton<TRow, TMsg> {
  readonly label: TextSource;
  readonly onClick?: (row: TRow) => Action<TMsg>;
  readonly whenField?: string;
  readonly whenEquals?: string;
  readonly disabledField?: string;
  readonly labelField?: string;
}

/** Phase 3363 (D107) — one row-erased button in a `CellKindErased.ButtonGroup`. */
export interface ButtonGroupItem<TMsg> {
  readonly label: TextSource;
  readonly onClick?: (row: unknown) => Action<TMsg>;
  readonly whenField?: string;
  readonly whenEquals?: string;
  readonly disabledField?: string;
  readonly labelField?: string;
}

/** Backward-compatible entry of `CellKind.ButtonGroup`: either a legacy `[label, onClick]` tuple or a `RowButton` object. */
export type ButtonGroupEntry<TRow, TMsg> =
  | readonly [TextSource, (row: TRow) => Action<TMsg>]
  | RowButton<TRow, TMsg>;

/** Backward-compatible entry of `CellKindErased.ButtonGroup`: either a legacy `[label, onClick]` tuple or a `ButtonGroupItem` object. */
export type ButtonGroupEntryErased<TMsg> =
  | readonly [TextSource, (row: unknown) => Action<TMsg>]
  | ButtonGroupItem<TMsg>;

/** Normalise a `ButtonGroupEntryErased` (tuple or object) into a `ButtonGroupItem`. */
export const normalizeButtonGroupItem = <TMsg>(
  entry: ButtonGroupEntryErased<TMsg>,
): ButtonGroupItem<TMsg> =>
  Array.isArray(entry) ? { label: entry[0], onClick: entry[1] } : (entry as ButtonGroupItem<TMsg>);

export type CellKind<TRow, TMsg> =
  | { readonly kind: 'Text' }
  | { readonly kind: 'Numeric' }
  | { readonly kind: 'Date' }
  | { readonly kind: 'Editable'; readonly onEdit: (row: TRow, value: CellValue) => Action<TMsg> }
  | {
      readonly kind: 'Checkbox';
      readonly get: (row: TRow) => boolean;
      readonly onToggle: (row: TRow, value: boolean) => Action<TMsg>;
    }
  | {
      readonly kind: 'Button';
      readonly label: TextSource;
      readonly onClick?: (row: TRow) => Action<TMsg>;
      readonly whenField?: string;
      readonly whenEquals?: string;
      readonly disabledField?: string;
      readonly labelField?: string;
    }
  | {
      readonly kind: 'ButtonGroup';
      readonly buttons: readonly ButtonGroupEntry<TRow, TMsg>[];
    }
  | {
      readonly kind: 'Link';
      readonly href: (row: TRow) => string;
      readonly label: (row: TRow) => TextSource;
    }
  | {
      readonly kind: 'Pill';
      readonly label: (row: TRow) => TextSource;
      readonly tone: (row: TRow) => ToneVariant;
    }
  /**
   * Phase 750 — the declarative twin of `Pill`, and the only cell kind carrying no
   * closure: `field` names the row property that supplies both the pill's label and
   * the tone-map key, `map` gives the tone for each value it mentions, and
   * `defaultTone` tones a value it does not (omitted on the wire at `Default`).
   * Row-type-free by construction, which is why it survives the wire where `Pill`
   * erases to two sentinels.
   */
  | {
      readonly kind: 'TonedPill';
      readonly field: string;
      readonly map: Readonly<Record<string, ToneVariant>>;
      readonly defaultTone: ToneVariant;
    }
  | {
      readonly kind: 'Progress';
      readonly fraction: (row: TRow) => number;
      readonly label?: (row: TRow) => TextSource;
    }
  | { readonly kind: 'Custom'; readonly render: (jsonOf: (row: TRow) => JsonValue) => Node<TMsg> };

export type CellKindErased<TMsg> =
  | { readonly kind: 'Text' }
  | { readonly kind: 'Numeric' }
  | { readonly kind: 'Date' }
  | { readonly kind: 'Editable'; readonly onEdit: (row: unknown, value: CellValue) => Action<TMsg> }
  | {
      readonly kind: 'Checkbox';
      readonly get: (row: unknown) => boolean;
      readonly onToggle: (row: unknown, value: boolean) => Action<TMsg>;
    }
  | {
      readonly kind: 'Button';
      readonly label: TextSource;
      readonly onClick?: (row: unknown) => Action<TMsg>;
      readonly whenField?: string;
      readonly whenEquals?: string;
      readonly disabledField?: string;
      readonly labelField?: string;
    }
  | {
      readonly kind: 'ButtonGroup';
      readonly buttons: readonly ButtonGroupEntryErased<TMsg>[];
    }
  | {
      readonly kind: 'Link';
      readonly href: (row: unknown) => string;
      readonly label: (row: unknown) => TextSource;
    }
  | {
      readonly kind: 'Pill';
      readonly label: (row: unknown) => TextSource;
      readonly tone: (row: unknown) => ToneVariant;
    }
  /**
   * Phase 750 — the declarative twin of `Pill`, and the only cell kind carrying no
   * closure: `field` names the row property that supplies both the pill's label and
   * the tone-map key, `map` gives the tone for each value it mentions, and
   * `defaultTone` tones a value it does not (omitted on the wire at `Default`).
   * Row-type-free by construction, which is why it survives the wire where `Pill`
   * erases to two sentinels.
   */
  | {
      readonly kind: 'TonedPill';
      readonly field: string;
      readonly map: Readonly<Record<string, ToneVariant>>;
      readonly defaultTone: ToneVariant;
    }
  | {
      readonly kind: 'Progress';
      readonly fraction: (row: unknown) => number;
      readonly label?: (row: unknown) => TextSource;
    }
  | {
      readonly kind: 'Custom';
      readonly render: (jsonOf: (row: unknown) => JsonValue) => Node<TMsg>;
    };

export interface ChartSpec<TMsg> extends IdlSpec<'Chart', TMsg> {
  // Phase 876 — the VALUE axis's number format, reusing the existing `Format`
  // vocabulary. A semantic declaration ("these numbers are pounds / a ratio"),
  // which is why it is a wire field where the chart STYLE is not. Absent means
  // no declared meaning — the lowering still applies its canonical default
  // rendering (thousands separators + step-derived decimals).
  readonly valueFormat?: Format;
  // Phase 878 — the axis NAMES and the muted subtitle. Wire fields for the same
  // reason `title` is one and the chart STYLE is not: what an axis is CALLED is
  // the author's meaning; where and how it is drawn is the host's appearance.
  //
  // Absent is the ORDINARY shape, not an opt-out — each axis title falls back to
  // its capitalised field name, so an axis is never nameless. An explicit
  // `subtitle` additionally SUPPRESSES the lowering's own display-unit label:
  // the author has stated the units, so the machine does not repeat them.
  readonly xTitle?: TextSource;
  // Phase 880 — WHERE the legend sits, and whether it sits anywhere at all.
  // Semantic for the same reason the titles above are: the edge an author wants
  // the legend on is their meaning; the column widths and pitches that realise
  // it are the host's.
  //
  // Absent means "the host's default" (`Right`) — NOT "no legend"; suppression
  // is the explicit `'None'`. So absence stays the ordinary shape and is omitted
  // on the wire, and an author who wants no legend says so.
  readonly legendPosition?: ChartLegendPosition;
  // Phase 881 — whether the values are written onto the picture. Semantic in
  // the same way: whether a reader is meant to read the NUMBERS or the shape
  // is the author's meaning; the type size, the offsets and the fit rule that
  // decide whether a given label draws are the host's.
  //
  // Absent means `'Off'`, and `'Off'` is also the default — the one place this
  // differs from `legendPosition`, deliberately: a legend is chrome an author
  // opts OUT of, where a data label is ink an author opts IN to. So an absent
  // field is byte-identical to the pre-881 wire AND to the pre-881 picture.
  readonly dataLabels?: ChartDataLabels;
  // Phase 882 — what the x column MEANS: discrete categories, or dates on a
  // continuous temporal scale. Semantic in the same way: whether a column is a
  // set of categories or a run of dates is a fact about the data; the tick
  // ladder, the label format and the margins that realise it are the host's.
  //
  // Absent means `'Category'`, which is also the shipped default, so an absent
  // field is byte-identical to the pre-882 wire AND to the pre-882 picture.
  // `'Temporal'` is a DECLARATION the pre-emit validator grounds against the
  // column type (`FUARAN097`) — never an inference from the data, which would
  // make the same tree draw differently depending on where its rows came from.
  readonly xScale?: ChartXScale;
  // Phase 1490 — the data-addressed annotations (§4l): reference lines, event
  // markers and range bands, one closed union so a further member is a case
  // rather than a further widening of this record. Semantic in the same way the
  // fields above are: WHERE in the data a threshold or an episode sits is the
  // author's meaning; the stroke weights, opacities and label offsets that draw
  // it are the host's.
  //
  // Absent OMITS on the wire, so every pre-1490 chart is byte-identical on the
  // wire AND in the picture. An EMPTY list is a DIFFERENT document from an
  // absent field and round-trips as `"annotations":[]` — it is what an author
  // who declared a list and then removed its last member wrote.
  readonly annotations?: readonly ChartAnnotation[];
  // Phase 2655 — a heatmap's declared colour scale. Absent OMITS on the wire, so
  // every pre-2655 chart is byte-identical; any kind but `Heatmap` carrying it is
  // refused pre-emit (FUARAN169).
  readonly scale?: ChartScale;
  // Phase 3127 (D91) — how each value axis is scaled. Absent is linear from zero.
  readonly yScale?: ChartYScale;
  readonly y2Scale?: ChartYScale;
  // Phase 2809 (D38) — the column whose boolean `true` marks a row WITHHELD by a
  // disclosure gate: the row draws a placeholder, never its value and never a
  // zero. Absent OMITS on the wire, so every pre-2809 chart is byte-identical.
  readonly withheldField?: string;
  // Phase 2654 (D39) — the mark channels: an interval on the single series, a
  // Scatter point's size, the rows' declared order and a Scatter series' path.
  // Each absent OMITS on the wire, so every pre-2654 chart is byte-identical;
  // which kinds read each is the validator's (FUARAN172-FUARAN174).
  readonly interval?: ChartInterval;
  readonly sizeField?: string;
  readonly sortBy?: ChartSort;
  readonly pathField?: string;
  readonly onPointClick?: (point: unknown) => Action<TMsg>;
}

export interface TableSpec<TMsg> {
  readonly headers: readonly TextSource[];
  readonly rows: readonly (readonly TextSource[])[];
  readonly onRowClick?: (index: number) => Action<TMsg>;
  // Phase 801 — the declared sort intent, carried through from `GridSpec.staticRows` so the
  // renderer can surface it as data attributes. Both optional; both absent renders as before.
  readonly sortable?: boolean;
  readonly defaultSort?: DefaultSort;
  // Phase 2592 — the cells that cite their figures.
  readonly citations?: readonly TableCitation[];
  // Phase 2549 (D105) — optional per-row action buttons (one entry per row).
  readonly rowAction?: readonly RowAction<TMsg>[];
}

export interface MapSpec<TMsg> extends IdlSpec<'Map', TMsg> {
  readonly onMarkerClick?: (marker: MapMarker) => Action<TMsg>;
}

export interface MapMarker {
  readonly latitude: number;
  readonly longitude: number;
  readonly label: TextSource;
}

// ============================================================================
//  The field tables as TYPES (Phase 2073).
//
//  `generated.ts` projects `idl.json` into one field table per kind, record,
//  union case and op. `IdlSpec<K>` / `IdlRecord<N>` read a table back as the
//  TypeScript object type it describes, so a spec interface that EXTENDS its
//  `IdlSpec` gains a member the IDL gains on regeneration, with no hand edit;
//  the hand-written interface keeps only its documentation (a documented member
//  is re-declared with the same type) and what the IDL leaves to the host.
//
//  Three things are the host's, by design, and are declared ONCE each here:
//    - closure members (`fn`, `"<closure>"` on the wire) and `hostOnly` members
//      are not derived — their TypeScript signatures live on the interfaces;
//    - a `hosted` payload's representation is named per site in `HostedTypes`;
//    - a record or union the IDL names resolves through `RecordTypes` /
//      `UnionTypes`, which are typed over EVERY name the IDL declares, so a new
//      record or union fails to compile here until this host names its shape.
// ============================================================================

/** This host's type for each IDL record, by the IDL's name. */
export interface RecordTypes<TMsg> {
  readonly Accessibility: Accessibility;
  readonly Affordance: Affordance;
  readonly AffordanceAlias: AffordanceAlias;
  /** Phase 3363 — one item in a `CellKindErased.ButtonGroup`. */
  readonly ButtonGroupItem: ButtonGroupItem<TMsg>;
  /** Phase 3341 (D118) — one secondary action item in `ButtonSpec.menu`. */
  readonly ButtonMenuItem: ButtonMenuItem<TMsg>;
  readonly ChartHandle: ChartHandle;
  readonly ChartRegion: ChartRegion;
  readonly ChartInterval: ChartInterval;
  readonly ChartSeriesSpec: ChartSeriesSpec;
  readonly ChartSort: ChartSort;
  readonly ColumnErased: ColumnErased<TMsg>;
  readonly CompareRule: CompareRule;
  readonly ContentHash: ContentHash;
  /** Spelt as the `[from, to]` pair `FormFieldKind.DateTimeRange` carries. */
  readonly DateTimeRangePair: readonly [string, string];
  readonly DefaultSort: DefaultSort;
  readonly DrawPoint: DrawPoint;
  readonly DrawStyle: DrawStyle;
  readonly DrawingAxisBinding: DrawingAxisBinding;
  readonly DrawingHandle: DrawingHandle;
  readonly DrawingManipulation: DrawingManipulation;
  readonly DrawingScale: DrawingScale;
  readonly EffectClass: EffectClass;
  readonly FieldRule: FieldRule;
  readonly FilterSpec: FilterSpec<TMsg>;
  readonly FormField: FormField<TMsg>;
  readonly GuestChannel: GuestChannel;
  readonly InvokeArg: InvokeArg;
  readonly KeyBinding: KeyBinding<TMsg>;
  readonly MapMarker: MapMarker;
  readonly MetricComparison: MetricComparison;
  readonly MarkdownCitation: MarkdownCitation;
  readonly TableCitation: TableCitation;
  /** Spelt as the `[low, high]` pair `FormFieldKind.Range` carries. */
  readonly RangePair: readonly [number, number];
  readonly RowAction: RowAction<TMsg>;
  readonly SelectOption: SelectOption;
  readonly SelectOptionGroup: SelectOptionGroup;
  readonly SemanticStyle: SemanticStyle;
  readonly SrcSetEntry: SrcSetEntry;
  readonly StateBehaviour: StateBehaviour<TMsg>;
  readonly StaticRows: StaticRows<TMsg>;
  /** The `PatchStyle` op's payload; this host models it beside the op, in `@fuaran-ui/ops`. */
  readonly StyleDelta: unknown;
  readonly SwitchCase: SwitchCase<TMsg>;
  readonly TabHeader: TabHeader;
  readonly TrackEntry: TrackEntry;
  readonly TransformParam: TransformParam;
  readonly TreeItem: TreeItem;
  readonly ViewBox: ViewBox;
  readonly WaterfallStep: WaterfallStep;
}

/** This host's type for each non-generic IDL union, by the IDL's name (`Binding<T>` is read structurally). */
export interface UnionTypes<TMsg> {
  readonly Action: Action<TMsg>;
  readonly BoxLayout: BoxLayout;
  readonly CallResultTarget: CallResultTarget;
  readonly CellFormat: CellFormat;
  readonly CellKindErased: CellKindErased<TMsg>;
  readonly ChartAnnotation: ChartAnnotation;
  readonly ChartAnnotationRange: ChartAnnotationRange;
  readonly ChartAnnotationX: ChartAnnotationX;
  readonly ChartHandleMove: ChartHandleMove;
  readonly ChartScale: ChartScale;
  readonly ChartYScale: ChartYScale;
  readonly ColumnWidth: ColumnWidth;
  readonly CurveCommand: CurveCommand;
  readonly DrawingScaleKind: DrawingScaleKind;
  readonly FormFieldKind: FormFieldKind<TMsg>;
  readonly Format: Format;
  readonly FragmentArg: FragmentArg<TMsg>;
  readonly HoleDecl: HoleDecl;
  readonly HoleValueSpace: HoleValueSpace;
  readonly LocalFlushTrigger: LocalFlushTrigger;
  readonly LocaleSource: LocaleSource;
  readonly MediaKind: MediaKind;
  readonly Scalar: FragmentScalar;
  readonly Shape: Shape;
  readonly TextSource: TextSource;
}

/**
 * The members this host represents differently from what their IDL type
 * implies, keyed `<owner>.<member>` — the one declared overlay on the derived
 * types: a `hosted` payload's representation (a payload whose wire form is
 * JSON and whose host type the IDL leaves open), and the branded strings this
 * host narrows a `str` to. A site named here wins over the IDL type in `Infer`.
 */
export interface FieldOverlay {
  readonly 'DataGrid.source': Binding<readonly unknown[]>;
  readonly 'Chart.source': Binding<readonly unknown[]>;
  readonly 'Accessibility.role': AriaRole;
  readonly 'Button.icon': IconSource;
  readonly 'ButtonMenuItem.icon': IconSource;
  readonly 'Callout.icon': IconSource;
  readonly 'Fact.icon': IconSource;
  readonly 'Metric.icon': IconSource;
  readonly 'FragmentDecl.name': FragmentId;
  readonly 'FragmentRef.name': FragmentId;
}

/** The TypeScript type an IDL type descriptor denotes (a `hosted` payload has none: its site names it in `FieldOverlay`). */
export type ValueOf<T, TMsg> = T extends { readonly $type: 'str' }
  ? string
  : T extends { readonly $type: 'int' | 'float' }
    ? number
    : T extends { readonly $type: 'bool' }
      ? boolean
      : T extends { readonly $type: 'node' }
        ? Node<TMsg>
        : T extends { readonly $type: 'json' }
          ? JsonValue
          : T extends { readonly $type: 'kind' }
            ? NodeKind<TMsg>
            : T extends { readonly $type: 'list'; readonly of: infer U }
              ? readonly ValueOf<U, TMsg>[]
              : T extends { readonly $type: 'map'; readonly values: infer U }
                ? Readonly<Record<string, ValueOf<U, TMsg>>>
                : T extends { readonly $type: 'enum'; readonly name: infer N extends EnumName }
                  ? EnumCase<N>
                  : T extends {
                        readonly $type: 'record';
                        readonly name: infer N extends RecordName;
                      }
                    ? RecordTypes<TMsg>[N]
                    : T extends {
                          readonly $type: 'union';
                          readonly name: 'Binding';
                          readonly args: readonly [infer A];
                        }
                      ? Binding<ValueOf<A, TMsg>>
                      : T extends {
                            readonly $type: 'union';
                            readonly name: infer N extends keyof UnionTypes<TMsg>;
                          }
                        ? UnionTypes<TMsg>[N]
                        : never;

/** The rows a host derives: every wire member that is not a closure. */
type DerivedRow<R> = R extends
  | { readonly opt: 'hostOnly' }
  | { readonly type: { readonly $type: 'fn' } }
  ? never
  : R;

/** The type of one member: its overlay entry when the site has one, else what its IDL type denotes. */
type MemberType<
  Owner extends string,
  R extends FieldRow,
  TMsg,
> = `${Owner}.${R['name']}` extends keyof FieldOverlay
  ? FieldOverlay[`${Owner}.${R['name']}`]
  : ValueOf<R['type'], TMsg>;

/**
 * A field table read as the object type it describes: a `required` or
 * `omitDefault` member is present (an omitted default is restored on decode);
 * an `optional` member may be absent.
 */
export type Infer<Owner extends string, Rows extends readonly FieldRow[], TMsg> = {
  readonly [R in DerivedRow<Rows[number]> as R extends { readonly opt: 'optional' }
    ? never
    : R['name']]: MemberType<Owner, R, TMsg>;
} & {
  readonly [R in DerivedRow<Rows[number]> as R extends { readonly opt: 'optional' }
    ? R['name']
    : never]?: MemberType<Owner, R, TMsg>;
};

/** The structural type of a kind's spec — its IDL field table, read as a type. */
export type IdlSpec<K extends NodeKindName, TMsg = unknown> = Infer<
  K,
  (typeof KIND_FIELDS)[K],
  TMsg
>;

/** The structural type of a record — its IDL field table, read as a type. */
export type IdlRecord<N extends RecordName, TMsg = unknown> = Infer<
  N,
  (typeof RECORD_FIELDS)[N],
  TMsg
>;
