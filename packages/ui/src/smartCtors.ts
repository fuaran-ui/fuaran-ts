// ============================================================================
//  @fuaran-ui/ui — smart constructors (port of Fuaran.UI/Fuaran.fs).
//
//  The ergonomic author surface that distinguishes "a TS implementation of the
//  Fuaran contract" from "TS users hand-writing JSON". Mirrors the F# module
//  layout (§4c):
//   - Components live under the `fuaran` namespace (`fuaran.dashboard`,
//     `fuaran.metric`, `fuaran.tabs`, …) — names match the F# `Fuaran.X` surface
//     so AI_AUTHORING_GUIDE.md recipes translate mechanically.
//   - Cross-cutting helpers are top-level namespaces (`binding`, `action`,
//     `format`, `column`, `node`).
//
//  Every constructor is generic over the consumer's message type `TMsg` and
//  returns a typed `Node<TMsg>` directly. Unlike F#, no `obj`-erasure is needed
//  at the author surface — structural typing handles it — except the row-typed
//  grid, which erases to `unknown` at the tree level (mirroring the F# `obj`
//  boundary) because `Node<TMsg>` cannot carry the row type parameter.
//
//  Constructors take a single options object combining the node `id` with the
//  spec's fields, applying ergonomic coercions: a bare `string` becomes a
//  `TextSource.Literal`; a bare `number` becomes a `Binding.Static`. Fields the
//  author omits fall back to `defaults.*`.
// ============================================================================

import {
  apiEndpoint,
  defaults,
  fragmentId,
  iconSource,
  nodeId,
  projectSelectionField,
  withDefaults,
} from '@fuaran-ui/schema';
import type {
  CurveKnot,
  CurveMethod,
  CurveScale,
  Accessibility,
  Action,
  ApiEndpoint,
  Binding,
  BindingContext,
  BoxKey,
  BoxLayout,
  BoxRole,
  ButtonMenuItem,
  RowButton,
  CalloutSpec,
  CellFormat,
  CellValue,
  ChartKind,
  Column,
  ColumnErased,
  ColumnWidth,
  ContentHash,
  DataSource,
  DefaultSort,
  DateFieldConstraints,
  DateStyle,
  DateTimeVariant,
  DrawStyle,
  DrawingAxisBinding,
  DrawingHandle,
  DrawingManipulation,
  DrawingSpec,
  EffectClass,
  EmbedPermission,
  ImageAspect,
  ImageFit,
  ImageLoading,
  ImageVariant,
  LinkProtection,
  MathDisplay,
  ModalityKind,
  ScrollOrientation,
  InvokeArg,
  Emphasis,
  FontVoice,
  FragmentArg,
  StyleRole,
  Appearance,
  SurfaceRole,
  ErrorPayload,
  FileReadEncoding,
  FileRef,
  FileSelection,
  FilterSpec,
  Format,
  FormField,
  FormFieldKind,
  HoleDecl,
  IconSpec,
  JsonValue,
  KeyBinding,
  MetricSpec,
  LocalBinding,
  LocaleSource,
  LocalFlushTrigger,
  MapMarker,
  Motion,
  Node,
  NodeId,
  NodeKind,
  NumberFieldConstraints,
  Orientation,
  RelativeTimeUnit,
  Result,
  SelectOption,
  Shape,
  StyleWeight,
  TabHeader,
  TabsSpec,
  TextSource,
  TimeStyle,
  NavigateTarget,
  TrackEntry,
  TrackKind,
  TreeItem,
  ViewBox,
  CaptureSource,
  ToneVariant,
  TrendPolarity,
  Transform,
  TransformParam,
  MarkdownCitation,
  MetricComparison,
  TableCitation,
  Affordance,
  ChartAnnotation,
  ChartDataLabels,
  ChartHandle,
  ChartHandleMove,
  ChartLegendPosition,
  ChartRegion,
  ChartXScale,
  ChartYScale,
  SelectOptionGroup,
} from '@fuaran-ui/schema';

// ─── Ergonomic input coercions ───────────────────────────────────────────────

/** A `TextSource`, or a bare string that becomes a `TextSource.Literal`. */
export type TextInput = string | TextSource;

/** A `Binding<number>`, or a bare number that becomes a `Binding.Static`. */
export type NumberInput = number | Binding<number>;

/** A `Binding<string>`, or a bare string that becomes a `Binding.Static`. */
export type StringInput = string | Binding<string>;

const text = (input: TextInput): TextSource =>
  typeof input === 'string' ? { kind: 'Literal', value: input } : input;

/**
 * Project a `CellValue` into the `TextSource` the Pill cell renders as its
 * label. Mirrors the renderer's default (formatless) `CellValue` → string
 * mapping so a `withPill` column reads the same label the source column did.
 */
const cellValueToText = (cv: CellValue): TextSource => {
  switch (cv.kind) {
    case 'Text':
      return { kind: 'Literal', value: cv.value };
    case 'Numeric':
      return { kind: 'Literal', value: String(cv.value) };
    case 'Bool':
      return { kind: 'Literal', value: cv.value ? 'true' : 'false' };
    case 'Date':
      return { kind: 'Literal', value: cv.value.toISOString().slice(0, 10) };
    case 'Decimal':
      return { kind: 'Literal', value: cv.value };
    case 'Empty':
      return { kind: 'Literal', value: '' };
  }
};

const numberBinding = (input: NumberInput): Binding<number> =>
  typeof input === 'number' ? { kind: 'Static', value: input } : input;

const stringBinding = (input: StringInput): Binding<string> =>
  typeof input === 'string' ? { kind: 'Static', value: input } : input;

/**
 * Phase 1110 — one authored `<track>`. `default` omits at `false`, so the
 * shortest track declaration is the un-elected one.
 */
/**
 * Phase 1120 — one authored row. `children` is ALWAYS present on the record,
 * even when empty: the wire says an absent `children` is the empty list, so a
 * constructed item that left it off would disagree with a decoded one.
 */
const treeItem = (t: TreeItemInput): TreeItem => ({
  id: t.id,
  label: text(t.label),
  children: (t.children ?? []).map(treeItem),
  ...(t.icon !== undefined ? { icon: t.icon } : {}),
});

const trackEntry = (t: TrackInput): TrackEntry => ({
  kind: t.kind,
  src: stringBinding(t.src),
  srcLang: t.srcLang,
  label: text(t.label),
  default: t.default ?? false,
});

/** A `Binding<boolean>`, or a bare boolean that becomes a `Binding.Static`. */
export type BoolInput = boolean | Binding<boolean>;

const boolBinding = (input: BoolInput): Binding<boolean> =>
  typeof input === 'boolean' ? { kind: 'Static', value: input } : input;

const numberArrayBinding = (
  input: readonly number[] | Binding<readonly number[]>,
): Binding<readonly number[]> =>
  Array.isArray(input)
    ? { kind: 'Static', value: input as readonly number[] }
    : (input as Binding<readonly number[]>);

const stringArrayBinding = (
  input: readonly string[] | Binding<readonly string[]>,
): Binding<readonly string[]> =>
  Array.isArray(input)
    ? { kind: 'Static', value: input as readonly string[] }
    : (input as Binding<readonly string[]>);

/**
 * KPI value coercion. Accepts a `Binding<number>`, a bare number, or a display
 * string. A string is leniently parsed (non-numeric characters stripped) into
 * a `Binding.Static` — a convenience for prototypes like `value: '£42k'`; pass
 * a number or a `Binding` + `format` for precise control.
 */
const metricValue = (input: string | NumberInput): Binding<number> => {
  if (typeof input === 'number') return { kind: 'Static', value: input };
  if (typeof input === 'string') {
    const parsed = Number.parseFloat(input.replace(/[^0-9.eE+-]/g, ''));
    return { kind: 'Static', value: Number.isFinite(parsed) ? parsed : 0 };
  }
  return input;
};

// ─── Per-Node postfix modifiers (the `node` namespace) ───────────────────────

/**
 * `n` without the kept members under its envelope member `member`
 * (WIRE_FORMAT.md §15.8). A modifier that REPLACES a member's value takes the
 * entries that sat under the old value with it, and an authored value brings
 * none, as the apply engine's write does. A node-valued member (`fallback`, a
 * state placeholder) needs none of this: a child node holds its own.
 */
const dropKeptUnder = <TMsg>(member: string, n: Node<TMsg>): Node<TMsg> => {
  const kept = n.keptMembers;
  if (kept === undefined || !kept.entries.some((e) => e.path[0] === member)) return n;
  const entries = kept.entries.filter((e) => e.path[0] !== member);
  const { keptMembers: _replaced, ...rest } = n;
  return entries.length === 0
    ? rest
    : { ...rest, keptMembers: Object.freeze({ ...kept, entries: Object.freeze(entries) }) };
};

export const node = {
  onLoading<TMsg>(placeholder: Node<TMsg>, n: Node<TMsg>): Node<TMsg> {
    return { ...n, state: { ...n.state, onLoading: placeholder } };
  },
  onEmpty<TMsg>(placeholder: Node<TMsg>, n: Node<TMsg>): Node<TMsg> {
    return { ...n, state: { ...n.state, onEmpty: placeholder } };
  },
  onError<TMsg>(render: (payload: ErrorPayload) => Node<TMsg>, n: Node<TMsg>): Node<TMsg> {
    return { ...n, state: { ...n.state, onError: render } };
  },
  withTone<TMsg>(tone: ToneVariant, n: Node<TMsg>): Node<TMsg> {
    return { ...n, style: { ...n.style, tone } };
  },
  withWeight<TMsg>(weight: StyleWeight, n: Node<TMsg>): Node<TMsg> {
    return { ...n, style: { ...n.style, weight } };
  },
  withEmphasis<TMsg>(emphasis: Emphasis, n: Node<TMsg>): Node<TMsg> {
    return { ...n, style: { ...n.style, emphasis } };
  },
  /**
   * Phase 147 — tag the node with a semantic content role (`fuaran-role-{role}`).
   * `'None'` clears it; on a `Heading`, `'Eyebrow'` / `'Caption'` / `'Lede'` style the variant.
   */
  withRole<TMsg>(role: StyleRole, n: Node<TMsg>): Node<TMsg> {
    return { ...n, style: { ...n.style, role } };
  },
  /** Phase 147 — tag the node's font voice (`fuaran-voice-{voice}`); `'Default'` clears it. */
  withVoice<TMsg>(voice: FontVoice, n: Node<TMsg>): Node<TMsg> {
    return { ...n, style: { ...n.style, voice } };
  },
  /** Phase 3158 — set visual surface/chrome density (`fuaran-appearance-{appearance}`); `'Auto'` clears it. */
  withAppearance<TMsg>(appearance: Appearance, n: Node<TMsg>): Node<TMsg> {
    return { ...n, style: { ...n.style, appearance } };
  },
  /** Phase 3158 — set semantic surface-elevation / role context (`fuaran-surface-{surface}`); `'Auto'` clears it. */
  withSurface<TMsg>(surface: SurfaceRole, n: Node<TMsg>): Node<TMsg> {
    return { ...n, style: { ...n.style, surface } };
  },
  withAccessibility<TMsg>(a11y: Accessibility, n: Node<TMsg>): Node<TMsg> {
    return { ...dropKeptUnder('accessibility', n), accessibility: a11y };
  },

  /**
   * Attach the node-level tooltip trait (Phase 1112) -- a supplementary hint
   * ABOUT this node, revealed by the renderer's own hover / focus / long-press
   * affordance and announced through `aria-describedby`.
   *
   * A hint DESCRIBES; it does not NAME. On a control whose own text is empty --
   * an icon-only button is the case this was built for -- set
   * `withAccessibility` as well, or the element reaches a screen reader with a
   * description and no name at all.
   */
  withTooltip<TMsg>(hint: TextSource, n: Node<TMsg>): Node<TMsg> {
    return { ...dropKeptUnder('tooltip', n), tooltip: hint };
  },
  /**
   * Attach an author-declared fallback (Phase 1812) -- a full node a reader
   * BEHIND this node's kind renders in place of its labelled placeholder. A
   * current reader decodes it, preserves it and never renders it. Reach for it
   * sparingly and build it from kinds every reader has: a fallback carrying the
   * kind it stands in for is refused (`FUARAN156`), as is a fallback inside a
   * fallback (`FUARAN157`).
   */
  withFallback<TMsg>(fallback: Node<TMsg>, n: Node<TMsg>): Node<TMsg> {
    return { ...n, fallback };
  },
  withMotion<TMsg>(motion: Motion, n: Node<TMsg>): Node<TMsg> {
    return { ...n, motion };
  },
  /**
   * Consumer-side hatch for `data-*` / `aria-*` attributes. Non-conforming
   * keys are dropped (a warning is emitted to the console), mirroring the F#
   * `Node.withExtraAttribute` prefix policy.
   */
  withExtraAttribute<TMsg>(key: string, value: string, n: Node<TMsg>): Node<TMsg> {
    const trimmed = key.trim();
    if (!trimmed.startsWith('data-') && !trimmed.startsWith('aria-')) {
      // eslint-disable-next-line no-console
      console.warn(
        `[Fuaran] node.withExtraAttribute: rejected key '${trimmed}' — only data-* and aria-* prefixes are allowed.`,
      );
      return n;
    }
    return { ...n, extraAttributes: { ...(n.extraAttributes ?? {}), [trimmed]: value } };
  },
};

/** The `params` slot, which an empty list leaves out. */
const named = (
  params: readonly TransformParam[],
): { readonly params?: readonly TransformParam[] } => (params.length === 0 ? {} : { params });

// ─── Typed binding entry points (the `binding` namespace) ────────────────────

export const binding = {
  static<T>(value: T): Binding<T> {
    return { kind: 'Static', value };
  },
  query<TSource, T>(name: string, accessor: (source: TSource) => T): Binding<T> {
    return { kind: 'Query', name, accessor: (o: unknown) => accessor(o as TSource) };
  },
  filter<T>(name: string): Binding<T> {
    return { kind: 'Filter', name };
  },
  selection<TRow, T>(id: NodeId, accessor: (row: TRow) => T): Binding<T> {
    return { kind: 'Selection', nodeId: id, accessor: (o: unknown) => accessor(o as TRow) };
  },
  /**
   * A selection read with a default (0.2.9, Phase 629): yields `defaultValue`
   * until the user first selects a row on `nodeId`.
   */
  selectionWithDefault<TRow, T>(
    id: NodeId,
    accessor: (row: TRow) => T,
    defaultValue: T,
  ): Binding<T> {
    return {
      kind: 'Selection',
      nodeId: id,
      accessor: (o: unknown) => accessor(o as TRow),
      defaultValue,
    };
  },
  /**
   * A declarative row-field selection read (0.2.10, Phase 632): projects
   * `field` off the clicked row — the wire-expressible twin of a typed
   * accessor. `defaultValue` (the projected scalar, not a row) yields until
   * the user first selects a row on `nodeId`.
   */
  selectionField<T>(id: NodeId, field: string, defaultValue?: T): Binding<T> {
    return {
      kind: 'Selection',
      nodeId: id,
      accessor: projectSelectionField<T>(field),
      ...(defaultValue !== undefined ? { defaultValue } : {}),
      field,
    };
  },
  state<T>(key: string, defaultValue: T): Binding<T> {
    return { kind: 'State', key, defaultValue };
  },
  computed<T>(compute: (ctx: BindingContext) => T): Binding<T> {
    return { kind: 'Computed', compute };
  },
  i18n(key: string, args?: Readonly<Record<string, Binding<JsonValue>>>): Binding<string> {
    return args !== undefined ? { kind: 'I18n', key, args } : { kind: 'I18n', key };
  },
  /**
   * Phase 62: component-scoped local buffer for controlled inputs. The typed
   * `Action<TMsg>` `onCommit` returns is erased to `unknown` at the tree level
   * (the renderer recovers it at dispatch time), mirroring the F# `'T -> obj`
   * erasure.
   */
  local<T, TMsg>(
    initialFrom: Binding<T>,
    flushOn: LocalFlushTrigger,
    onCommit: (value: T) => Action<TMsg>,
    parse: (raw: string) => Result<T, string>,
    format?: (value: T) => string,
  ): Binding<T> {
    const local: LocalBinding<T> =
      format !== undefined
        ? { initialFrom, flushOn, onCommit: (t: T) => onCommit(t), parse, format }
        : { initialFrom, flushOn, onCommit: (t: T) => onCommit(t), parse };
    return { kind: 'Local', local };
  },
  /**
   * Phase 102: locale-aware formatted value. Wraps a numeric `source` binding
   * and projects it to a localised display string via the renderer's `Intl`
   * formatter. `fmt` is the bounded semantic intent (build with `localeFormat`);
   * `loc` selects the BCP-47 locale (build with `locale`). Returns a
   * `Binding<string>` — drop it into any `Binding<string>` slot.
   */
  format(source: Binding<number>, fmt: Format, loc: LocaleSource): Binding<string> {
    return { kind: 'Format', source, format: fmt, locale: loc };
  },
  /**
   * Phase 282 — a declarative dataframe transform. A `pipeline` (the v1 verb set)
   * over a columnar `source`, evaluated client-side as data by @fuaran-ui/ops.
   * Build the pipeline ergonomically with `df(source).…` from `@fuaran-ui/ui`.
   * Resolves to the transformed rows at a data-bearing node's source slot. `params` give the
   * pipeline's named parameters their values; see `param`.
   */
  transform<T>(
    source: DataSource,
    pipeline: readonly Transform[],
    params: readonly TransformParam[] = [],
  ): Binding<T> {
    return { kind: 'Transform', source: { kind: 'Data', source }, pipeline, ...named(params) };
  },
  /**
   * One parameter of a pipeline or an expression: `name` takes the value `from` resolves to,
   * or its one member `field`, such as the `from` of a date range control's pair (Phase 3255).
   */
  param(name: string, from: Binding<unknown>, field?: string): TransformParam {
    return { name, from, ...(field === undefined ? {} : { field }) };
  },
  /**
   * Phase 818 — a LIVE declarative dataframe transform (the reactive-derivation
   * first cut). `source` is a binding (typically `binding.state` carrying
   * initial rows in its default; a selection / query binding also works) the
   * runtime re-evaluates the pipeline against with subscription semantics — a
   * `SetState` on the key re-derives every reader. The resolver derives the
   * evaluation table from the binding's resolved value (its carried default
   * until the store is written), so the authoring-side `initial` snapshot
   * starts empty — the renderer never reads it for a resolvable source.
   */
  transformLive<T>(
    source: Binding<JsonValue>,
    pipeline: readonly Transform[],
    params: readonly TransformParam[] = [],
  ): Binding<T> {
    return {
      kind: 'Transform',
      source: {
        kind: 'Live',
        binding: source,
        initial: { kind: 'Embedded', table: { schema: [], columns: [] } },
      },
      pipeline,
      ...named(params),
    };
  },
  /**
   * Phase 283 — invoke a host-registered compute capability for a value.
   * `args` are scalar `(addr, value)` pairs; the body is host-provided, never on
   * the wire. (Resolves to a `Deferred<T>` once the Phase 283 runtime lands.)
   */
  invoke<T>(capabilityId: string, args: readonly InvokeArg[] = []): Binding<T> {
    return { kind: 'Invoke', capabilityId, args };
  },
};

// ─── Typed action entry points (the `action` namespace) ──────────────────────

export const action = {
  dispatch<TMsg>(msg: TMsg): Action<TMsg> {
    return { kind: 'Dispatch', msg };
  },
  call<TResult, TMsg>(
    endpoint: ApiEndpoint | string,
    onResult: (result: TResult) => TMsg,
  ): Action<TMsg> {
    return {
      kind: 'Call',
      endpoint: typeof endpoint === 'string' ? apiEndpoint(endpoint) : endpoint,
      onResult: (o: unknown) => onResult(o as TResult),
    };
  },
  /**
   * Declarative fetch (Phase 428): call the endpoint and write the response to
   * the `$state.<key>` slot — every `Binding.State key` reader re-renders on
   * completion (the closure-free shape an AI author emits).
   */
  callIntoState<TMsg>(endpoint: ApiEndpoint | string, key: string): Action<TMsg> {
    return {
      kind: 'Call',
      endpoint: typeof endpoint === 'string' ? apiEndpoint(endpoint) : endpoint,
      into: { kind: 'State', key },
    };
  },
  /**
   * Declarative fetch (Phase 428): call the endpoint and write the response to
   * the `queryResults` slot `<name>` — every `Binding.Query name` reader
   * re-renders on completion (data-preserving per the 421 identity accessor).
   */
  callIntoQuery<TMsg>(endpoint: ApiEndpoint | string, name: string): Action<TMsg> {
    return {
      kind: 'Call',
      endpoint: typeof endpoint === 'string' ? apiEndpoint(endpoint) : endpoint,
      into: { kind: 'Query', name },
    };
  },
  notify<TMsg>(channel: string, payload: JsonValue): Action<TMsg> {
    return { kind: 'Notify', channel, payload };
  },
  /**
   * Navigate to a literal `route` in the current browsing context — the
   * shortest spelling of the commonest intent, and unchanged in signature by
   * Phase 1536. `navigateTo` takes the general form: any `TextSource` (a
   * literal, a `Bound` value resolved at dispatch time, an i18n lookup) into a
   * named browsing context.
   */
  navigate<TMsg>(route: string): Action<TMsg> {
    return { kind: 'Navigate', route: { kind: 'Literal', value: route }, target: 'Self' };
  },
  /**
   * Phase 1536 — the general form. A `Bound` route is resolved at dispatch
   * time and only THEN egress-checked and gated, so the policy judges the
   * destination rather than the template; `'Blank'` opens a fresh context with
   * `noopener,noreferrer`.
   */
  navigateTo<TMsg>(route: TextSource, target: NavigateTarget = 'Self'): Action<TMsg> {
    return { kind: 'Navigate', route, target };
  },
  setState<TMsg>(key: string, value: JsonValue): Action<TMsg> {
    return { kind: 'SetState', key, value };
  },
  /**
   * Phase 818 — write a DERIVED value to the State channel: `source` is a
   * Binding evaluated at dispatch time inside the existing gate (value XOR
   * valueFrom on the wire). Closes "set state from what the user
   * clicked/typed" without closures — e.g.
   * `action.setStateFrom('chosen-id', binding.selectionField('grid', 'id'))`.
   */
  setStateFrom<TMsg>(key: string, source: Binding<JsonValue>): Action<TMsg> {
    return { kind: 'SetState', key, valueFrom: source };
  },
  aiTool<TMsg>(toolName: string, args: JsonValue): Action<TMsg> {
    return { kind: 'AiTool', toolName, args };
  },
  chain<TMsg>(actions: readonly Action<TMsg>[]): Action<TMsg> {
    return { kind: 'Chain', actions };
  },
  commitLocal<TMsg>(id: string): Action<TMsg> {
    return { kind: 'CommitLocal', nodeId: id };
  },
  /**
   * Phase 1126 — the payload is a `TextSource`, so a bound value the tree
   * computed can reach the clipboard and not only a literal typed at authoring
   * time. A bare string is still accepted and still encodes to the same bytes:
   * `Literal`'s canonical form IS the bare JSON string.
   *
   * Resolution happens at DISPATCH time, so what is copied is what the reader
   * was looking at.
   */
  writeToClipboard<TMsg>(payload: TextInput): Action<TMsg> {
    return { kind: 'WriteToClipboard', text: text(payload) };
  },
  /**
   * Phase 1124 — open the reader's own print dialogue. It takes nothing, and
   * the emptiness is the specification rather than an omission in it: every
   * printing parameter belongs either to the host's page setup or to the
   * dialogue the reader is looking at.
   *
   * Which subtrees stay whole on paper is a separate, independent statement —
   * `keepTogether` / `breakBefore` on a `Box` and `keepRowsTogether` /
   * `repeatHeader` on a grid — because a printed page must be correct with no
   * action having fired at all.
   */
  print<TMsg>(): Action<TMsg> {
    return { kind: 'Print' };
  },
  /**
   * Phase 1537 — ask the reader `prompt`, then dispatch `onConfirm` on
   * acceptance or `onCancel` (when given) on refusal.
   *
   * The prompt is a `TextSource`, so the question may name what the reader has
   * selected; a plain string is a `Literal` and encodes as the bare JSON string.
   *
   * The continuation is dispatched through the SAME gate every other action
   * meets, so a host that refuses navigation refuses it here too. A confirm is
   * not an authorisation either — the answer comes from the client — and
   * confirmation is bounded at one question: a `Confirm` inside a continuation
   * is refused when the tree is decoded.
   */
  confirm<TMsg>(
    prompt: TextSource | string,
    onConfirm: Action<TMsg>,
    onCancel?: Action<TMsg>,
  ): Action<TMsg> {
    return onCancel === undefined
      ? { kind: 'Confirm', prompt: text(prompt), onConfirm }
      : { kind: 'Confirm', prompt: text(prompt), onConfirm, onCancel };
  },
  /**
   * Phase 1537 — move keyboard focus to the node with id `nodeId`.
   *
   * A plain string and never a `TextSource`: it addresses a node in this
   * document, which the author wrote. What this does not claim: nothing about
   * scrolling, and nothing about selection.
   */
  focus<TMsg>(nodeId: string): Action<TMsg> {
    return { kind: 'Focus', nodeId };
  },
  /**
   * Phase 2107 — run `whenTrue` when `condition` reads the boolean `true` at
   * dispatch time, otherwise `whenFalse` (omitted: nothing happens). The
   * bounded program core's `Choose`; it runs on the bounded loop only.
   */
  choose<TMsg>(
    condition: Binding<JsonValue>,
    whenTrue: Action<TMsg>,
    whenFalse?: Action<TMsg>,
  ): Action<TMsg> {
    return whenFalse === undefined
      ? { kind: 'Choose', condition, whenTrue }
      : { kind: 'Choose', condition, whenTrue, whenFalse };
  },
  /**
   * Phase 2107 — stop the gesture here unless `condition` reads the boolean
   * `true` at dispatch time. The bounded program core's `Require`.
   */
  require<TMsg>(condition: Binding<JsonValue>): Action<TMsg> {
    return { kind: 'Require', condition };
  },
  /**
   * Phase 136 — read a previously-selected file's body in `encoding`, then
   * dispatch `onRead body`. `file` is the opaque `FileRef` handed to the
   * author on a `FileSelection`. Routes through `FuaranRuntime.readFileBody`
   * (browser fallback: `FileReader`) — no consumer-side interop.
   */
  readFileBody<TMsg>(
    file: FileRef,
    encoding: FileReadEncoding,
    onRead: (body: string) => TMsg,
  ): Action<TMsg> {
    return { kind: 'ReadFileBody', file, encoding, onRead };
  },
  /**
   * Phase 283 — invoke a host-registered compute capability as an effect (the
   * effectful sibling of `binding.invoke`). Same wire shape: `capabilityId` +
   * scalar `(addr, value)` args; the body never on the wire.
   */
  invoke<TMsg>(capabilityId: string, args: readonly InvokeArg[] = []): Action<TMsg> {
    return { kind: 'Invoke', capabilityId, args };
  },
};

// ─── Typed format entry points (the `format` namespace) ──────────────────────

export const format = {
  none(): CellFormat {
    return { kind: 'None' };
  },
  currency(code: string): CellFormat {
    return { kind: 'Currency', code };
  },
  percent(decimals?: number): CellFormat {
    return decimals !== undefined ? { kind: 'Percent', decimals } : { kind: 'Percent' };
  },
  number(decimals?: number): CellFormat {
    return decimals !== undefined ? { kind: 'Number', decimals } : { kind: 'Number' };
  },
  /**
   * Phase 2490 — the figure in `locale`: a `number` / `currency` / `percent` renders
   * through the locale formatter `binding.format` uses (grouped, symbol-led). Every
   * other case carries no locale and is returned unchanged.
   */
  inLocale(locale: LocaleSource, f: CellFormat): CellFormat {
    switch (f.kind) {
      case 'Number':
      case 'Currency':
      case 'Percent':
        return { ...f, locale };
      default:
        return f;
    }
  },
  /**
   * Phase 2499 — the figure at `decimals` fraction digits: a `number` / `currency` /
   * `percent` sets them on the locale-free projection and the locale formatter alike.
   * Every other case carries no `decimals` and is returned unchanged.
   */
  withDecimals(decimals: number, f: CellFormat): CellFormat {
    switch (f.kind) {
      case 'Number':
      case 'Currency':
      case 'Percent':
        return { ...f, decimals };
      default:
        return f;
    }
  },
  significantDigits(digits: number): CellFormat {
    return { kind: 'SignificantDigits', digits };
  },
  /** Phase 1811 — `dateTime` (was `date`): the format string renders a date, a time or both. */
  dateTime(fmt: string): CellFormat {
    return { kind: 'DateTime', format: fmt };
  },
};

// ─── Locale-aware Format / LocaleSource entry points (Phase 102) ─────────────
//
// The bounded, semantic formatting intent + locale selector carried by
// `binding.format`. Distinct from the `format` namespace above (which builds
// `CellFormat` for grid columns / KPIs) — these build the locale-aware `Format`
// DU. No raw Intl option-bag escape.

export const localeFormat = {
  number(decimals?: number): Format {
    return decimals !== undefined ? { kind: 'Number', decimals } : { kind: 'Number' };
  },
  currency(isoCode: string): Format {
    return { kind: 'Currency', isoCode };
  },
  /** Phase 2499 — a currency amount at `decimals` fraction digits, overriding the currency's own. */
  currencyDigits(isoCode: string, decimals: number): Format {
    return { kind: 'Currency', isoCode, decimals };
  },
  percent(decimals?: number): Format {
    return decimals !== undefined ? { kind: 'Percent', decimals } : { kind: 'Percent' };
  },
  /** An absolute date with no time of day — the pre-1810 signature, kept. */
  date(dateStyle: DateStyle): Format {
    return { kind: 'DateTime', dateStyle };
  },
  /**
   * Phase 1810 — an absolute date AND its time of day, each at its own
   * breadth (the platform formatter's `dateStyle` / `timeStyle` pair).
   */
  dateTime(dateStyle: DateStyle, timeStyle: TimeStyle): Format {
    return { kind: 'DateTime', dateStyle, timeStyle };
  },
  /**
   * Phase 1810 — a time of day ALONE: the display half of a `Time` form
   * field's value. The source is still whole Unix-epoch seconds.
   */
  time(timeStyle: TimeStyle): Format {
    return { kind: 'DateTime', timeStyle };
  },
  relativeTime(unit: RelativeTimeUnit): Format {
    return { kind: 'RelativeTime', unit };
  },
};

export const locale = {
  /** Defer to the host-supplied ambient locale. */
  ambient(): LocaleSource {
    return { kind: 'Ambient' };
  },
  /** Pin an explicit BCP-47 locale tag (e.g. "en-GB"). */
  explicit(tag: string): LocaleSource {
    return { kind: 'Explicit', tag };
  },
};

// ─── Column helpers (the `column` namespace) ─────────────────────────────────

export const column = {
  text<TRow, TMsg>(label: string, value: (row: TRow) => string): Column<TRow, TMsg> {
    return {
      ...defaults.column<TRow, TMsg>(),
      label,
      value: (r) => ({ kind: 'Text', value: value(r) }),
      kind: { kind: 'Text' },
    };
  },
  numeric<TRow, TMsg>(label: string, value: (row: TRow) => number): Column<TRow, TMsg> {
    return {
      ...defaults.column<TRow, TMsg>(),
      label,
      value: (r) => ({ kind: 'Numeric', value: value(r) }),
      kind: { kind: 'Numeric' },
    };
  },
  date<TRow, TMsg>(label: string, value: (row: TRow) => Date): Column<TRow, TMsg> {
    return {
      ...defaults.column<TRow, TMsg>(),
      label,
      value: (r) => ({ kind: 'Date', value: value(r) }),
      kind: { kind: 'Date' },
    };
  },
  bool<TRow, TMsg>(label: string, value: (row: TRow) => boolean): Column<TRow, TMsg> {
    return {
      ...defaults.column<TRow, TMsg>(),
      label,
      value: (r) => ({ kind: 'Bool', value: value(r) }),
      kind: { kind: 'Text' },
    };
  },
  editable<TRow, TMsg>(
    onEdit: (row: TRow, value: CellValue) => Action<TMsg>,
    col: Column<TRow, TMsg>,
  ): Column<TRow, TMsg> {
    return { ...col, kind: { kind: 'Editable', onEdit } };
  },
  /**
   * Postfix helper: render a column's value as a tone-bearing pill. Reuses the
   * column's existing value accessor for the pill label (projected to text) and
   * the supplied function for the per-row `ToneVariant`. The renderer already
   * ships the `Pill` cell — this is the author-surface entry point so grids
   * reach the pill idiom without hand-constructing the row-erased `kind: 'Pill'`.
   *
   * Mirrors the F# `Column.withPill`.
   */
  withPill<TRow, TMsg>(
    tone: (row: TRow) => ToneVariant,
    col: Column<TRow, TMsg>,
  ): Column<TRow, TMsg> {
    return {
      ...col,
      kind: { kind: 'Pill', label: (r) => cellValueToText(col.value(r)), tone },
    };
  },
  /**
   * Postfix helper: render a column's value as a tone-bearing pill whose tone comes from
   * a DECLARED value→tone map rather than a host closure (Phase 750). Unlike
   * {@link withPill} this survives the wire intact — the pill's label and tone key are
   * both the named row property, so a decoded grid renders the distinction with zero host
   * code, and an AI author can emit it.
   *
   * `defaultTone` covers a value the map does not mention; `'Default'` means "leave the
   * rest plain" (it is then omitted on the wire).
   *
   * Mirrors the F# `Column.withTonedPill`.
   */
  withTonedPill<TRow, TMsg>(
    field: string,
    map: Readonly<Record<string, ToneVariant>>,
    defaultTone: ToneVariant,
    col: Column<TRow, TMsg>,
  ): Column<TRow, TMsg> {
    return { ...col, kind: { kind: 'TonedPill', field, map, defaultTone } };
  },
  withFormat<TRow, TMsg>(fmt: CellFormat, col: Column<TRow, TMsg>): Column<TRow, TMsg> {
    return { ...col, format: fmt };
  },
  withWidth<TRow, TMsg>(width: ColumnWidth, col: Column<TRow, TMsg>): Column<TRow, TMsg> {
    return { ...col, width };
  },
  /** Erase a typed `Column<TRow, TMsg>` into the tree-level `ColumnErased<TMsg>`. */
  erase<TRow, TMsg>(col: Column<TRow, TMsg>): ColumnErased<TMsg> {
    const k = col.kind;
    let erased: ColumnErased<TMsg>['kind'];
    switch (k.kind) {
      case 'Text':
        erased = { kind: 'Text' };
        break;
      case 'Numeric':
        erased = { kind: 'Numeric' };
        break;
      case 'Date':
        erased = { kind: 'Date' };
        break;
      case 'Editable':
        erased = { kind: 'Editable', onEdit: (o, v) => k.onEdit(o as TRow, v) };
        break;
      case 'Checkbox':
        erased = {
          kind: 'Checkbox',
          get: (o) => k.get(o as TRow),
          onToggle: (o, b) => k.onToggle(o as TRow, b),
        };
        break;
      case 'Button':
        erased = {
          kind: 'Button',
          label: k.label,
          ...(k.onClick !== undefined ? { onClick: (o: unknown) => k.onClick!(o as TRow) } : {}),
          ...(k.whenField !== undefined ? { whenField: k.whenField } : {}),
          ...(k.whenEquals !== undefined ? { whenEquals: k.whenEquals } : {}),
          ...(k.disabledField !== undefined ? { disabledField: k.disabledField } : {}),
          ...(k.labelField !== undefined ? { labelField: k.labelField } : {}),
        };
        break;
      case 'ButtonGroup':
        erased = {
          kind: 'ButtonGroup',
          buttons: k.buttons.map((entry) =>
            Array.isArray(entry)
              ? ([entry[0], (o: unknown) => entry[1](o as TRow)] as const)
              : {
                  label: (entry as RowButton<TRow, TMsg>).label,
                  ...((entry as RowButton<TRow, TMsg>).onClick !== undefined
                    ? {
                        onClick: (o: unknown) =>
                          (entry as RowButton<TRow, TMsg>).onClick!(o as TRow),
                      }
                    : {}),
                  ...((entry as RowButton<TRow, TMsg>).whenField !== undefined
                    ? { whenField: (entry as RowButton<TRow, TMsg>).whenField }
                    : {}),
                  ...((entry as RowButton<TRow, TMsg>).whenEquals !== undefined
                    ? { whenEquals: (entry as RowButton<TRow, TMsg>).whenEquals }
                    : {}),
                  ...((entry as RowButton<TRow, TMsg>).disabledField !== undefined
                    ? { disabledField: (entry as RowButton<TRow, TMsg>).disabledField }
                    : {}),
                  ...((entry as RowButton<TRow, TMsg>).labelField !== undefined
                    ? { labelField: (entry as RowButton<TRow, TMsg>).labelField }
                    : {}),
                },
          ),
        };
        break;
      case 'Link':
        erased = {
          kind: 'Link',
          href: (o) => k.href(o as TRow),
          label: (o) => k.label(o as TRow),
        };
        break;
      case 'Pill':
        erased = {
          kind: 'Pill',
          label: (o) => k.label(o as TRow),
          tone: (o) => k.tone(o as TRow),
        };
        break;
      // Phase 750 — nothing to erase: the declarative pill holds no row accessor, so the
      // typed and erased forms are the same three values.
      case 'TonedPill':
        erased = { kind: 'TonedPill', field: k.field, map: k.map, defaultTone: k.defaultTone };
        break;
      case 'Progress': {
        const labelFn = k.label;
        erased = {
          kind: 'Progress',
          fraction: (o) => k.fraction(o as TRow),
          ...(labelFn !== undefined ? { label: (o: unknown) => labelFn(o as TRow) } : {}),
        };
        break;
      }
      case 'Custom':
        erased = {
          kind: 'Custom',
          render: (jsonOf: (row: unknown) => JsonValue) => k.render((r: TRow) => jsonOf(r)),
        };
        break;
    }
    return {
      label: col.label,
      value: (o) => col.value(o as TRow),
      format: col.format,
      kind: erased,
      width: col.width,
    };
  },
};

// ─── FormFieldKind / FilterKind smart constructors ───────────────────────────

export const formFieldKind = {
  rangedNumber<TMsg>(
    value: Binding<number>,
    onChange: (value: number) => Action<TMsg>,
    constraints?: NumberFieldConstraints,
  ): FormFieldKind<TMsg> {
    return { kind: 'RangedNumber', value, onChange, constraints: constraints ?? {} };
  },
  numberStepped<TMsg>(
    value: Binding<number>,
    onChange: (value: number) => Action<TMsg>,
    step: number,
  ): FormFieldKind<TMsg> {
    return { kind: 'RangedNumber', value, onChange, constraints: { step } };
  },
  /** Phase 3180 (D81) — single-thumb bounded scalar slider. */
  slider<TMsg>(
    min: number,
    max: number,
    onChange: (value: number) => Action<TMsg>,
    value: Binding<number>,
    step?: number,
    unit?: string,
  ): FormFieldKind<TMsg> {
    return {
      kind: 'Slider',
      min,
      max,
      onChange,
      value,
      ...(step !== undefined ? { step } : {}),
      ...(unit !== undefined ? { unit } : {}),
    };
  },
  segmentedChoice<TMsg>(
    options: Binding<readonly SelectOption[]>,
    value: Binding<string | undefined>,
    onChange: (value: string | undefined) => Action<TMsg>,
    orientation: Orientation = 'Horizontal',
  ): FormFieldKind<TMsg> {
    return { kind: 'SegmentedChoice', options, value, onChange, orientation };
  },
  /**
   * `Combobox` (Phase 1113) - the typeahead / autocomplete control: the same
   * triple `choice` takes plus the free-text admission, in `segmentedChoice`'s
   * call shape (the discriminator last). A `Query`-bound `options` gives an
   * asynchronous suggestion source with no coordination vocabulary of its own.
   * `allowFreeText` defaults to `false` - the constrained form - so the
   * shortest call admits only the listed values.
   */
  combobox<TMsg>(
    options: Binding<readonly SelectOption[]>,
    value: Binding<string | undefined>,
    onChange: (value: string | undefined) => Action<TMsg>,
    allowFreeText = false,
  ): FormFieldKind<TMsg> {
    return { kind: 'Combobox', allowFreeText, options, value, onChange };
  },
  /**
   * `Tokens` (Phase 1121) — SEVERAL values accumulated as removable chips, over
   * a suggestion set that may be open, searchable, asynchronous, or absent.
   *
   * `allowFreeText` defaults to `true`, the OPPOSITE of `combobox`'s default and
   * the wire's own polarity: this control's suggestion source is optional, so
   * "open" is its resting state. A closed field with no `suggestions` is refused
   * by the decoder — it admits nothing typed and offers nothing to pick — so
   * pass one whenever you pass `false`.
   */
  tokens<TMsg>(
    value: Binding<readonly string[]>,
    onChange: (value: readonly string[]) => Action<TMsg>,
    allowFreeText = true,
    suggestions?: Binding<readonly SelectOption[]>,
  ): FormFieldKind<TMsg> {
    return {
      kind: 'Tokens',
      allowFreeText,
      value,
      onChange,
      ...(suggestions !== undefined ? { suggestions } : {}),
    };
  },
  /**
   * `Curve` (Phase 2755) — a response curve the reader SHAPES by moving its
   * knots; the value is the knot list an `Interpolate` expression reads through
   * a named list parameter. Use `rangedNumber` for one quantity the reader
   * drags, and a `Chart` for a curve the reader only reads.
   *
   * `x` and `y` are the declared domain and range (`min` below `max`); the
   * knots hold to `Interpolate`'s rule — at least two, `x` strictly increasing.
   */
  curve<TMsg>(
    x: CurveScale,
    y: CurveScale,
    value: Binding<readonly CurveKnot[]>,
    onChange: (value: readonly CurveKnot[]) => Action<TMsg>,
    method: CurveMethod = 'linear',
  ): FormFieldKind<TMsg> {
    return { kind: 'Curve', method, value, x, y, onChange };
  },
  /**
   * `Rating` (Phase 1130) — a SUBJECTIVE SCORE on a small ordinal scale. Use
   * `rangedNumber` for a numeric QUANTITY the reader reports; a rating is a
   * judgement they give.
   *
   * `max` is the scale and must be at least 1. `allowHalf` governs ENTRY only —
   * a bound average renders at its true fraction whatever it says.
   */
  rating<TMsg>(
    max: number,
    value: Binding<number>,
    onChange: (value: number) => Action<TMsg>,
    allowHalf = false,
  ): FormFieldKind<TMsg> {
    return { kind: 'Rating', max, allowHalf, value, onChange };
  },
  /**
   * `Color` (Phase 1130) — the platform's own colour picker. The value is
   * `#rrggbb` and nothing else; a literal outside that shape is refused by the
   * decoder rather than narrowed.
   */
  color<TMsg>(
    value: Binding<string>,
    onChange: (value: string) => Action<TMsg>,
  ): FormFieldKind<TMsg> {
    return { kind: 'Color', value, onChange };
  },
  /** Phase 1811 — `dateTime` (was `date`): a date, a time of day or both, per `variant`. */
  dateTime<TMsg>(
    value: Binding<string>,
    onChange: (value: string) => Action<TMsg>,
    variant: DateTimeVariant = 'Date',
    constraints?: DateFieldConstraints,
  ): FormFieldKind<TMsg> {
    return { kind: 'DateTime', value, onChange, variant, constraints: constraints ?? {} };
  },
  /**
   * Phase 725 — single-control date range. `value` is the ordered `(from, to)`
   * ISO-8601 pair; `constraints` bound BOTH ends.
   */
  dateTimeRange<TMsg>(
    value: Binding<readonly [string, string]>,
    onChange: (value: readonly [string, string]) => Action<TMsg>,
    variant: DateTimeVariant = 'Date',
    constraints?: DateFieldConstraints,
  ): FormFieldKind<TMsg> {
    return { kind: 'DateTimeRange', value, onChange, variant, constraints: constraints ?? {} };
  },

  // ── Handler-free (declarative) ctors — Phase 426, the control write-back
  //    default. Each omits the handler, the shape an AI author uses: the
  //    renderer writes the changed value back to the field's own `value`
  //    binding when that binding is directly `State` / `Filter` (any other
  //    shape is inert — FUARAN069). Mirrors the F# `FormFieldKind.*Declarative`
  //    family.

  /** Handler-free `Text` — writes the typed string back to the value slot. */
  textDeclarative<TMsg>(value: Binding<string>): FormFieldKind<TMsg> {
    return { kind: 'Text', value };
  },
  /** Handler-free `Number` — writes the typed number back to the value slot. */
  numberDeclarative<TMsg>(value: Binding<number>): FormFieldKind<TMsg> {
    return { kind: 'Number', value };
  },
  /** Handler-free `Checkbox` — writes the toggled bool back to the value slot. */
  checkboxDeclarative<TMsg>(value: Binding<boolean>): FormFieldKind<TMsg> {
    return { kind: 'Checkbox', value };
  },
  /** Handler-free `Choice` — writes the chosen option back; a cleared choice clears the slot. */
  choiceDeclarative<TMsg>(
    options: Binding<readonly SelectOption[]>,
    value: Binding<string | undefined>,
  ): FormFieldKind<TMsg> {
    return { kind: 'Choice', options, value };
  },
  /** Handler-free `TextArea` — writes the typed string back to the value slot. */
  textAreaDeclarative<TMsg>(value: Binding<string>, rows: number): FormFieldKind<TMsg> {
    return { kind: 'TextArea', value, rows };
  },
  /** Handler-free `RangedNumber` — writes the typed number back to the value slot. */
  rangedNumberDeclarative<TMsg>(
    value: Binding<number>,
    constraints?: NumberFieldConstraints,
  ): FormFieldKind<TMsg> {
    return { kind: 'RangedNumber', value, constraints: constraints ?? {} };
  },
  /** Handler-free `Slider` (Phase 3180, D81) — writes the numeric value back to the value slot. */
  sliderDeclarative<TMsg>(
    min: number,
    max: number,
    value: Binding<number>,
    step?: number,
    unit?: string,
  ): FormFieldKind<TMsg> {
    return {
      kind: 'Slider',
      min,
      max,
      value,
      ...(step !== undefined ? { step } : {}),
      ...(unit !== undefined ? { unit } : {}),
    };
  },
  /** Handler-free `SegmentedChoice` — writes the chosen option back to the value slot. */
  segmentedChoiceDeclarative<TMsg>(
    options: Binding<readonly SelectOption[]>,
    value: Binding<string | undefined>,
    orientation: Orientation = 'Horizontal',
  ): FormFieldKind<TMsg> {
    return { kind: 'SegmentedChoice', options, value, orientation };
  },
  /** Handler-free `Combobox` (Phase 1113) - writes the chosen or typed value
   *  back to the value slot; a cleared entry clears the slot. */
  comboboxDeclarative<TMsg>(
    options: Binding<readonly SelectOption[]>,
    value: Binding<string | undefined>,
    allowFreeText = false,
  ): FormFieldKind<TMsg> {
    return { kind: 'Combobox', allowFreeText, options, value };
  },
  /** Handler-free `Tokens` (Phase 1121) — writes the WHOLE list back on every
   *  add and every remove, never a delta, which is what keeps the reader's
   *  order with no host code. */
  tokensDeclarative<TMsg>(
    value: Binding<readonly string[]>,
    allowFreeText = true,
    suggestions?: Binding<readonly SelectOption[]>,
  ): FormFieldKind<TMsg> {
    return {
      kind: 'Tokens',
      allowFreeText,
      value,
      ...(suggestions !== undefined ? { suggestions } : {}),
    };
  },
  /** Handler-free `Curve` (Phase 2755) — writes the WHOLE knot list back on
   *  every move, the shape a pipeline's knot parameter reads. */
  curveDeclarative<TMsg>(
    x: CurveScale,
    y: CurveScale,
    value: Binding<readonly CurveKnot[]>,
    method: CurveMethod = 'linear',
  ): FormFieldKind<TMsg> {
    return { kind: 'Curve', method, value, x, y };
  },
  /** Handler-free `Rating` (Phase 1130) — writes the chosen score back to the
   *  value slot. A rating over a slot the write-back cannot reach is a DISPLAY,
   *  and both renderers emit it as one. */
  ratingDeclarative<TMsg>(
    max: number,
    value: Binding<number>,
    allowHalf = false,
  ): FormFieldKind<TMsg> {
    return { kind: 'Rating', max, allowHalf, value };
  },
  /** Handler-free `Color` (Phase 1130) — writes the chosen `#rrggbb` back to
   *  the value slot. */
  colorDeclarative<TMsg>(value: Binding<string>): FormFieldKind<TMsg> {
    return { kind: 'Color', value };
  },
  /** Handler-free `DateTime` — writes the ISO-8601 string back to the value slot. */
  dateTimeDeclarative<TMsg>(
    value: Binding<string>,
    variant: DateTimeVariant = 'Date',
    constraints?: DateFieldConstraints,
  ): FormFieldKind<TMsg> {
    return { kind: 'DateTime', value, variant, constraints: constraints ?? {} };
  },
  /** Handler-free `DateTimeRange` — writes the changed (from, to) pair back to the value slot. */
  dateTimeRangeDeclarative<TMsg>(
    value: Binding<readonly [string, string]>,
    variant: DateTimeVariant = 'Date',
    constraints?: DateFieldConstraints,
  ): FormFieldKind<TMsg> {
    return { kind: 'DateTimeRange', value, variant, constraints: constraints ?? {} };
  },
};

// 0.2.0 filters-unification: a chip's control is an ordinary `FormFieldKind`
// auto-bound to its own filter key — mirror of the F# `FilterField` module.
export const filterField = {
  /** Text chip bound to its own filter key. */
  text<TMsg>(name: string): FormFieldKind<TMsg> {
    return { kind: 'Text', value: { kind: 'Filter', name } };
  },
  /** Dropdown choice chip bound to its own filter key. */
  choice<TMsg>(name: string, options: Binding<readonly SelectOption[]>): FormFieldKind<TMsg> {
    return { kind: 'Choice', options, value: { kind: 'Filter', name } };
  },
  /** Segmented choice chip bound to its own filter key. */
  segmented<TMsg>(
    name: string,
    options: Binding<readonly SelectOption[]>,
    orientation: Orientation = 'Horizontal',
  ): FormFieldKind<TMsg> {
    return { kind: 'SegmentedChoice', options, value: { kind: 'Filter', name }, orientation };
  },
  /** Typeahead chip bound to its own filter key (Phase 1113) - the searchable
   *  form of `choice`, for a filter over a set too large to scan. */
  combobox<TMsg>(
    name: string,
    options: Binding<readonly SelectOption[]>,
    allowFreeText = false,
  ): FormFieldKind<TMsg> {
    return { kind: 'Combobox', allowFreeText, options, value: { kind: 'Filter', name } };
  },
  /** Token chip bound to its own filter key (Phase 1121) — several values over
   *  an open or suggested set, where `choice` takes one from a closed one. */
  tokens<TMsg>(
    name: string,
    allowFreeText = true,
    suggestions?: Binding<readonly SelectOption[]>,
  ): FormFieldKind<TMsg> {
    return {
      kind: 'Tokens',
      allowFreeText,
      value: { kind: 'Filter', name },
      ...(suggestions !== undefined ? { suggestions } : {}),
    };
  },
  /** Curve chip bound to its own filter key (Phase 2755) — a response curve a
   *  pipeline reads as its knots. */
  curve<TMsg>(
    name: string,
    x: CurveScale,
    y: CurveScale,
    method: CurveMethod = 'linear',
  ): FormFieldKind<TMsg> {
    return { kind: 'Curve', method, value: { kind: 'Filter', name }, x, y };
  },
  /** Rating chip bound to its own filter key (Phase 1130) — "at least this
   *  many stars". */
  rating<TMsg>(name: string, max: number, allowHalf = false): FormFieldKind<TMsg> {
    return { kind: 'Rating', max, allowHalf, value: { kind: 'Filter', name } };
  },
  /** Colour-swatch chip bound to its own filter key (Phase 1130). */
  color<TMsg>(name: string): FormFieldKind<TMsg> {
    return { kind: 'Color', value: { kind: 'Filter', name } };
  },
  /** Dual-thumb range chip bound to its own filter key. */
  range<TMsg>(name: string): FormFieldKind<TMsg> {
    return { kind: 'Range', value: { kind: 'Filter', name } };
  },
  /** Single-thumb slider chip bound to its own filter key (Phase 3180, D81). */
  slider<TMsg>(
    name: string,
    min: number,
    max: number,
    step?: number,
    unit?: string,
  ): FormFieldKind<TMsg> {
    return {
      kind: 'Slider',
      min,
      max,
      ...(step !== undefined ? { step } : {}),
      ...(unit !== undefined ? { unit } : {}),
      value: { kind: 'Filter', name },
    };
  },
  /** Date-time-range chip bound to its own filter key (Phase 725; `dateRange` until Phase 1811). */
  dateTimeRange<TMsg>(name: string, variant: DateTimeVariant = 'Date'): FormFieldKind<TMsg> {
    return { kind: 'DateTimeRange', value: { kind: 'Filter', name }, variant, constraints: {} };
  },
};

// ─── Components — the `fuaran` author surface ────────────────────────────────

// Author surface accepts a bare `string` for any node id and brands it to
// `NodeId` here — mirroring the F# `Fuaran.X` surface, whose ids are plain
// string literals. A pre-branded `NodeId` is still accepted (it is a `string`
// subtype), so this is a backward-compatible widening.
const buildNode = <TMsg>(
  id: NodeId | string,
  kind: NodeKind<TMsg>,
  accessibility?: Accessibility,
): Node<TMsg> => {
  const base: Node<TMsg> = {
    id: nodeId(id),
    kind,
    state: defaults.stateBehaviour<TMsg>(),
    style: defaults.style,
  };
  return accessibility !== undefined ? { ...base, accessibility } : base;
};

// Option object shapes -------------------------------------------------------

export interface BoxOptions<TMsg> extends PrintBreakOptions {
  readonly id: NodeId | string;
  readonly layout: BoxLayout;
  readonly role?: BoxRole;
  readonly heading?: TextInput;
  readonly children?: readonly Node<TMsg>[];
  readonly themeScope?: Readonly<Record<string, string>>;
}

export interface SectionOptions<TMsg> extends PrintBreakOptions {
  readonly id: NodeId | string;
  readonly heading?: TextInput;
  readonly children?: readonly Node<TMsg>[];
}

export interface DashboardOptions<TMsg> extends PrintBreakOptions {
  readonly id: NodeId | string;
  readonly children?: readonly Node<TMsg>[];
}

export interface StackOptions<TMsg> extends PrintBreakOptions {
  readonly id: NodeId | string;
  readonly orientation?: Orientation;
  readonly children?: readonly Node<TMsg>[];
  readonly wrap?: boolean;
}

export interface GridLayoutOptions<TMsg> extends PrintBreakOptions {
  readonly id: NodeId | string;
  readonly cols?: number;
  readonly children?: readonly Node<TMsg>[];
  readonly templateColumns?: string;
}

/**
 * Options for the column-fill container (WIRE_FORMAT §3.6.7). No
 * `templateColumns` twin: the multi-column model realising masonry has no track
 * list for a `grid-template-columns` sizing function to name, and the omission
 * is what keeps the case bounded.
 */
export interface MasonryLayoutOptions<TMsg> extends PrintBreakOptions {
  readonly id: NodeId | string;
  readonly cols?: number;
  readonly gap?: number;
  readonly children?: readonly Node<TMsg>[];
}

export interface SplitPanelOptions<TMsg> {
  readonly id: NodeId | string;
  readonly weight?: number;
  readonly weightStateKey?: string;
  readonly collapsedStateKey?: string;
  readonly minWeight?: number;
  readonly maxWeight?: number;
  readonly children?: readonly Node<TMsg>[];
}

export interface TabsOptions<TMsg> {
  readonly id: NodeId | string;
  readonly orientation?: Orientation;
  readonly children?: readonly Node<TMsg>[];
  readonly activeIndex?: Binding<number>;
  readonly onSelect?: (index: number) => Action<TMsg>;
  readonly tabHeaders?: readonly TabHeader[];
  readonly tabTags?: readonly string[];
  readonly activeTag?: Binding<string>;
  readonly onSelectTag?: (tag: string) => Action<TMsg>;
}

export interface CardOptions<TMsg> extends PrintBreakOptions {
  readonly id: NodeId | string;
  readonly heading?: TextInput;
  readonly children?: readonly Node<TMsg>[];
}

export interface StepperOptions<TMsg> {
  readonly id: NodeId | string;
  readonly activeStep?: Binding<number>;
  readonly children?: readonly Node<TMsg>[];
  /** Step-header click dispatch (defaults to a no-op `Chain []`). */
  readonly onSelect?: (index: number) => Action<TMsg>;
}

export interface SummaryListOptions<TMsg> {
  readonly id: NodeId | string;
  readonly heading?: TextInput;
  readonly children?: readonly Node<TMsg>[];
}

export interface DisclosureOptions<TMsg> {
  readonly id: NodeId | string;
  readonly heading?: TextInput;
  readonly open?: Binding<boolean>;
  readonly onToggle?: (open: boolean) => Action<TMsg>;
  readonly children?: readonly Node<TMsg>[];
  readonly defaultOpen?: boolean;
}

export interface MetricOptions {
  readonly id: NodeId | string;
  readonly label: TextInput;
  readonly value: string | NumberInput;
  readonly format?: CellFormat;
  readonly trend?: NumberInput;
  readonly trendFormat?: CellFormat;
  /** Phase 867 - which direction of this quantity is GOOD; defaults to `HigherIsBetter`. */
  readonly trendPolarity?: TrendPolarity;
  /**
   * Phase 2472 - further comparisons, each one more trend line under `trend` with
   * its own label, glyph and polarity (a figure against last week AND last year).
   */
  readonly comparisons?: readonly MetricComparisonOptions[];
  readonly icon?: string;
  readonly subtext?: TextInput;
}

/** Phase 2472 - one further comparison on a metric. */
export interface MetricComparisonOptions {
  readonly label: TextInput;
  readonly value: NumberInput;
  /** Omitted on the wire at `None`. */
  readonly format?: CellFormat;
  /** Defaults to `HigherIsBetter`, omitted on the wire. */
  readonly polarity?: TrendPolarity;
}

export interface HeadingOptions {
  readonly id: NodeId | string;
  readonly text: TextInput;
  readonly level?: number;
}

export interface LabelValueRowOptions {
  readonly id: NodeId | string;
  readonly label: TextInput;
  readonly value: NumberInput;
  readonly format?: CellFormat;
  readonly help?: TextInput;
}

export interface FactOptions {
  readonly id: NodeId | string;
  readonly label: TextInput;
  readonly value: TextInput;
  readonly help?: TextInput;
  /** Phase 2694 — an icon name beside the label; absent ⇒ none. */
  readonly icon?: string;
  /**
   * Phase 2694 — the citation this figure carries (fuaran#2593): an opaque
   * reference a narrative cites the fact by. Absent ⇒ an uncited fact.
   */
  readonly reference?: string;
}

export interface BadgeOptions {
  readonly id: NodeId | string;
  readonly label: TextInput;
}

export interface LinkOptions {
  readonly id: NodeId | string;
  readonly href: StringInput;
  readonly label: TextInput;
  readonly rel?: string;
  readonly target?: string;
  readonly download?: boolean;
  /** Phase 812 — anti-scraper render strategy (`'email'` for a protected `mailto:`). */
  readonly protection?: LinkProtection;
}

export interface ImageOptions {
  readonly id: NodeId | string;
  readonly src: StringInput;
  readonly alt: TextInput;
  readonly variant?: ImageVariant;
  /** Phase 1077 — how the pixels fill the box; omitted ⇒ `'Natural'` (no `object-fit`). */
  readonly fit?: ImageFit;
  /** Phase 1077 — the box reserved before the image loads; omitted ⇒ `'Natural'` (no reservation). */
  readonly aspectRatio?: ImageAspect;
  /** Phase 1077 — fetch timing; omitted ⇒ `'Eager'` (no attribute, the browser default). */
  readonly loading?: ImageLoading;
  /**
   * Phase 1078 — an optional caption. Present, the image renders inside a
   * `<figure>` with the resolved text in a `<figcaption>`; omitted, the
   * emission is the bare `<img>`. A full `TextSource`, so it is i18n-capable.
   */
  readonly caption?: TextInput;
  /**
   * Phase 1080 — alternate renditions of the same picture at declared intrinsic
   * pixel widths. Omitted (or empty) emits no `srcset` at all. Authored order is
   * free: the renderers emit candidates ascending by width, and the wire keeps
   * whatever order you wrote.
   */
  readonly srcSet?: readonly SrcSetEntryInput[];
  /**
   * Phase 1079 — whether the full-size asset is reachable from the rendered
   * image. Set, the renderers wrap the `<img>` in a real `<a href>` to the
   * source and mark it `data-fuaran-expandable`: the link works with no script,
   * and an enhancement tier upgrades it in place into an in-page overlay.
   * Omitted ⇒ `false`, the bare `<img>`.
   */
  readonly expandable?: boolean;
}

/**
 * Phase 1080 — one candidate rendition in `ImageOptions.srcSet`. `width` is the
 * `w` descriptor and must be a positive integer; the wire refuses zero and
 * negative widths. `src` passes the same URL floor the primary source does — a
 * candidate that fails it is dropped from the emitted list rather than served.
 */
export interface SrcSetEntryInput {
  readonly src: StringInput;
  readonly width: number;
}

/**
 * Phase 1076 — a video playback surface. `label` is a REQUIRED option, not an
 * optional tail: it is the accessible name, a transport has no decorative case,
 * and a constructor that let it be omitted would make the easiest thing to write
 * the thing the pre-emit validator refuses.
 */
export interface VideoOptions {
  readonly id: NodeId | string;
  readonly src: StringInput;
  readonly label: TextInput;
  /** Omitted ⇒ `true` — the accessible value. Only `false` costs a wire key. */
  readonly controls?: boolean;
  /** Omitted ⇒ `false`. */
  readonly loop?: boolean;
  /**
   * Omitted ⇒ `false`. Set, the renderers emit `autoplay` together with
   * `muted`, always — there is no separate muted option because the pairing is
   * not a default to override.
   */
  readonly autoplay?: boolean;
  /**
   * An optional poster frame. It passes the same URL floor the source does, and
   * a refused one is dropped rather than emitted.
   */
  readonly poster?: StringInput;
  /**
   * Phase 1110 — the timed-text tracks, in AUTHORED order. Omitted ⇒ none. The
   * order is preserved end to end: a reader picks a track from a menu the user
   * agent builds in document order, so sorting it would be rewriting someone
   * else's menu.
   */
  readonly tracks?: readonly TrackInput[];
  /**
   * Phase 1110 — the text alternative, rendered as a disclosure BESIDE the
   * transport. Omitted ⇒ none, which is a different statement from an empty one.
   */
  readonly transcript?: TextInput;
}

/**
 * Phase 1110 — one timed-text track. Four of the five members are required, the
 * strictest record in the format: `srcLang` is required on EVERY kind, where
 * HTML makes it mandatory only on subtitles, because a track with no language is
 * one nothing downstream can route.
 */
export interface TrackInput {
  readonly kind: TrackKind;
  readonly src: StringInput;
  readonly srcLang: string;
  readonly label: TextInput;
  /** Omitted ⇒ `false`. At most one default per KIND survives to the emission,
   *  first election wins — the host resolves a document that elects two. */
  readonly default?: boolean;
}

/**
 * Phase 1076 — an audio playback surface. Note what is ABSENT: no autoplay and
 * no poster, because `MediaKind.Audio` carries neither slot. That is the design
 * rather than an omission — a slot that defaults to off is one a caller can
 * switch on, and a page that begins making sound unbidden is a defect shape.
 */
export interface AudioOptions {
  readonly id: NodeId | string;
  readonly src: StringInput;
  readonly label: TextInput;
  readonly controls?: boolean;
  readonly loop?: boolean;
  /** Phase 1110 — the timed-text tracks, in authored order. */
  readonly tracks?: readonly TrackInput[];
  /**
   * Phase 1110 — the text alternative. It lives on the SPEC rather than on the
   * video variant precisely so an audio surface can carry one: a recording with
   * no visual channel has nowhere else to put its words.
   */
  readonly transcript?: TextInput;
}

/**
 * Phase 1111 — the sandboxed third-party embed.
 *
 * `permissions` is deliberately optional and defaults to the EMPTY list, which
 * is total denial: the shortest call is the fully-sandboxed one, and every
 * relaxation is something a caller names.
 */
export interface EmbedOptions {
  readonly id: NodeId | string;
  /** Must be `https` — mutually exclusive with `srcDoc`. */
  readonly src?: StringInput;
  /** Inline HTML document rendered via `srcdoc` with strictly locked `sandbox=""`. */
  readonly srcDoc?: string;
  /** The frame's accessible name. Mandatory: a browsing context has no
   *  decorative case. */
  readonly title: TextInput;
  readonly aspectRatio?: ImageAspect;
  readonly permissions?: readonly EmbedPermission[];
}

export interface ListOptions {
  readonly id: NodeId | string;
  readonly items: readonly TextInput[];
  readonly ordered?: boolean;
}

export interface DividerOptions {
  readonly id: NodeId | string;
  readonly orientation?: Orientation;
  readonly label?: TextInput;
}

export interface ToastOptions {
  readonly id: NodeId | string;
  readonly message: TextInput;
  readonly open?: BoolInput;
  readonly dismissable?: boolean;
}

export interface ModalOptions<TMsg> {
  readonly id: NodeId | string;
  readonly open?: BoolInput;
  readonly heading?: TextInput;
  readonly dismissable?: boolean;
  readonly children?: readonly Node<TMsg>[];
  readonly onDismiss?: Action<TMsg>;
  /** Which overlay this is (Phase 1119; default `'Modal'`). */
  readonly modality?: ModalityKind;
  /** The id of the node a `'Popover'` is positioned against (Phase 1119). */
  readonly anchor?: string;
}

export interface CodeBlockOptions {
  readonly id: NodeId | string;
  readonly code: string;
  readonly language?: string;
  readonly lineNumbers?: boolean;
  readonly highlightLines?: readonly number[];
  readonly copyable?: boolean;
}

export interface MathOptions {
  readonly id: NodeId | string;
  readonly source: string;
  readonly display?: MathDisplay;
}

export interface ScrollAreaOptions<TMsg> {
  readonly id: NodeId | string;
  readonly orientation?: ScrollOrientation;
  readonly children?: readonly Node<TMsg>[];
  readonly maxHeight?: number;
  readonly maxWidth?: number;
  readonly followEnd?: boolean;
}

export interface SparklineOptions {
  readonly id: NodeId | string;
  readonly source: readonly number[] | Binding<readonly number[]>;
}

/** Phase 3076–3077 — options for `fuaran.drawing`. */
export interface DrawingOptions {
  readonly id: NodeId | string;
  readonly viewBox: ViewBox;
  readonly shapes?: readonly Shape[];
  readonly style?: DrawStyle;
  readonly title?: TextInput;
  readonly description?: TextInput;
  readonly handles?: readonly DrawingHandle[];
  readonly manipulation?: DrawingManipulation;
}

export interface CalloutOptions {
  readonly id: NodeId | string;
  readonly body: TextInput;
  readonly heading?: TextInput;
  readonly icon?: string;
  readonly dismissable?: boolean;
}

export interface ProgressOptions {
  readonly id: NodeId | string;
  readonly fraction: NumberInput;
  readonly label?: TextInput;
  readonly caveat?: TextInput;
  readonly indeterminate?: boolean;
}

/** Phase 3341 (D118) — one secondary action item in `ButtonOptions.menu`. */
export interface ButtonMenuItemOptions<TMsg> {
  readonly label: TextInput;
  readonly action: Action<TMsg>;
  readonly icon?: string;
  readonly disabled?: boolean;
  readonly tone?: ToneVariant;
}

export interface ButtonOptions<TMsg> {
  readonly id: NodeId | string;
  readonly label: TextInput;
  readonly onClick?: Action<TMsg>;
  readonly icon?: string;
  readonly tooltip?: TextInput;
  /** Phase 129 — optional bound disabled-state; absent means always enabled. */
  readonly disabled?: Binding<boolean>;
  /** Phase 2694 — the control's declared affordance (WIRE_FORMAT §31.1); absent ⇒ none. */
  readonly affordance?: Affordance;
  /** Phase 3341 (D118) — optional bounded secondary action items (at most 32). */
  readonly menu?: readonly ButtonMenuItemOptions<TMsg>[];
}

export interface SelectOptions<TMsg> {
  readonly id: NodeId | string;
  readonly label: TextInput;
  readonly source: Binding<readonly SelectOption[]>;
  /**
   * The single-select value binding. Optional since Phase 1962: a multi-select
   * carries `values` and no `value`, so it is ignored when `multiple` is set; a
   * single-select without one gets the empty `Static` ("no selection").
   */
  readonly value?: Binding<string | undefined>;
  /** Phase 426 — optional; omitted arms the `value` write-back default. */
  readonly onChange?: (value: string | undefined) => Action<TMsg>;
  readonly placeholder?: TextInput;
  /** Phase 130 — optional bound disabled-state; absent means always enabled. */
  readonly disabled?: Binding<boolean>;
  /** Phase 291 — multi-select flag; absent/false is single-select. */
  readonly multiple?: boolean;
  /** Phase 291 — the multi-select value binding (the selected-value list). */
  readonly values?: readonly string[] | Binding<readonly string[]>;
  /** Phase 426 — optional multi handler; omitted arms the `values` write-back default. */
  readonly onChangeMulti?: (values: readonly string[]) => Action<TMsg>;
  /**
   * Phase 2694 — option groups (WIRE_FORMAT §3.6.30, fuaran#2571): each names
   * options of this select by `value`; options no group names render after the
   * groups, ungrouped. Absent and `[]` are one fact and both omit the member.
   */
  readonly groups?: readonly SelectOptionGroup[];
  /** Phase 2694 — the control's declared affordance (WIRE_FORMAT §31.1); absent ⇒ none. */
  readonly affordance?: Affordance;
}

export interface FormOptions<TMsg> {
  readonly id: NodeId | string;
  readonly fields: readonly FormField<TMsg>[];
  readonly onSubmit: Action<TMsg>;
  readonly submitLabel?: TextInput;
  /** Phase 130 — optional bound disabled-state; absent means always enabled. */
  readonly disabled?: Binding<boolean>;
}

export interface FileUploadOptions<TMsg> {
  readonly id: NodeId | string;
  readonly label: TextInput;
  /** Phase 1962 — optional: a declarative upload declares no handler and the wire omits the key. */
  readonly onSelect?: (files: readonly FileSelection[]) => Action<TMsg>;
  readonly accept?: readonly string[];
  readonly multiple?: boolean;
  /** Phase 130 — optional bound disabled-state; absent means always enabled. */
  readonly disabled?: Binding<boolean>;
  /** Phase 1115 — render a drop zone; absent means the plain picker. */
  readonly dropTarget?: boolean;
  /** Phase 1115 — accept a file-bearing paste; absent means the plain picker. */
  readonly acceptPaste?: boolean;
  /**
   * Phase 1116 — open one of the reader's own recording devices in place of the
   * file browser. Absent is the ordinary picker, which is a state of its own
   * rather than a default either device wears.
   *
   * `capture` and `accept` are ONE statement: WHICH device the platform opens is
   * decided by `accept`, and nothing synthesises one from the other.
   */
  readonly capture?: CaptureSource;
  /**
   * Phase 1117 — the host-registered destination selected files stream to. A
   * NAME and never an address: it is an id the host has registered with its own
   * upload sink, and nothing is ever fetched from it or joined to a base. The
   * empty string is refused by the decoder rather than read as absence.
   */
  readonly destination?: string;
  /**
   * Phase 1548 — the largest single file this control accepts, in bytes. PER
   * FILE, not per selection; absent declares no ceiling, which is the control
   * this was before the member existed. Positive-only, and a signed 32-bit
   * integer like every typed integer slot on this wire.
   */
  readonly maxBytes?: number;
  /**
   * Phase 1548 — how many files this control accepts in one selection. Absent
   * declares no ceiling. Meaningful only alongside `multiple`: a single-file
   * upload admits one file by construction, so a ceiling there is inert.
   * Positive-only.
   */
  readonly maxFiles?: number;
}

export interface ChartOptions<TMsg> {
  readonly id: NodeId | string;
  readonly source: Binding<readonly unknown[]>;
  readonly xField: string;
  /** The value columns, one series each on most kinds. Phase 3130 — four kinds read them by
   * position: a `BoxPlot` its minimum, first quartile, median, third quartile and maximum;
   * a `RangeBar` its start and end; a `Treemap` its value; and a `Sankey`, whose `xField`
   * is the source, its target and value. A `Choropleth` (Phase 3131) reads its one value. */
  readonly yFields: readonly string[];
  readonly kind?: ChartKind;
  readonly title?: TextInput;
  readonly onPointClick?: (point: unknown) => Action<TMsg>;
  readonly stacked?: boolean;
  // Phase 2694 — the presentation members the wire already carries; each is an
  // ordinary optional, so a chart declaring none encodes to the bytes it always did.
  /** How the value axis and tooltips format a figure. */
  readonly valueFormat?: Format;
  readonly xTitle?: TextInput;
  readonly yTitle?: TextInput;
  readonly subtitle?: TextInput;
  readonly legendPosition?: ChartLegendPosition;
  readonly dataLabels?: ChartDataLabels;
  readonly xScale?: ChartXScale;
  /** Reference lines, range bands and event markers drawn over the plot. */
  readonly annotations?: readonly ChartAnnotation[];
  /** Phase 3127 — how the value axis is scaled; other than from zero, on lines, points, boxes
   * and spans only, and as dates or instants on a `RangeBar` alone. */
  readonly yScale?: ChartYScale;
  /** How a line or an area runs between its points. */
  readonly curve?: CurveMethod;
  /** Mark every point of a line or an area; one with no neighbour is always marked. */
  readonly markers?: boolean;
  /** A `Donut`'s hole as a share of its radius, between 0 and 1. */
  readonly innerRadius?: number;
  /** What the total in a `Donut`'s hole measures. */
  readonly centreLabel?: TextInput;
  /** The column holding where each of a `Histogram`'s bins ends; `xField` is where it starts. */
  readonly binEndField?: string;
  /** Phase 3130 — the column of a `BoxPlot`'s outliers, one a row. */
  readonly outlierField?: string;
  /** The column of the group each of a `Treemap`'s tiles stands in. */
  readonly groupField?: string;
  /** Phase 3131 — the regions a `Choropleth` colours, in the order a reader walks them. A
   * row's `xField` holds the key of the region it is about. */
  readonly regions?: readonly ChartRegion[];
  /** Phase 2656 (D106) — statistical and comparison chart members. */
  readonly series2?: string;
  readonly stages?: readonly string[];
  readonly funnelBase?: 'Reach' | 'Conversion';
  readonly steps?: readonly {
    readonly key: string;
    readonly kind: 'Start' | 'Delta' | 'Subtotal' | 'Total';
  }[];
  readonly moverThreshold?: number;
  readonly rowField?: string;
  readonly columnField?: string;
  readonly inertia?: readonly number[];
  /** Which way a `Bar`, a `BoxPlot` or a `RangeBar` runs. */
  readonly orientation?: Orientation;
  /** Phase 3128 — the State key the drawn stretch of the x axis is held under. Charts
   * sharing one zoom together, and their crosshairs move together. */
  readonly viewportStateKey?: string;
  /** The State key a reader's selection on the plot is held under, for a `Transform`'s
   * parameters to read. */
  readonly brushStateKey?: string;
  /** Draw the whole axis under the plot with the window on it. */
  readonly showNavigator?: boolean;
  /** Phase 3129 — the values a reader drags on the chart, each a number or a date under a State
   * key of its own, so a slider or a `Transform`'s parameter on the key shares it. */
  readonly handles?: readonly ChartHandle[];
}

export interface TableOptions<TMsg> {
  readonly id: NodeId | string;
  readonly headers: readonly TextInput[];
  readonly rows: readonly (readonly TextInput[])[];
  readonly onRowClick?: (index: number) => Action<TMsg>;
  /**
   * Phase 2592 — the cells that cite their figures, by zero-based `row` and `column` into
   * `rows`. Omitted when empty; decode refuses a coordinate naming no cell.
   */
  readonly citations?: readonly TableCitation[];
  /**
   * Phase 2549 (D105) — optional per-row action buttons (one entry per row in `rows`),
   * rendered as the table's trailing column. Omitted means no action column.
   */
  readonly rowAction?: readonly {
    readonly label: TextInput;
    readonly action: Action<TMsg>;
  }[];
  /**
   * Phase 2473 — how the cells render, read by POSITION: `columns[j]` describes every
   * row's cell `j`, and a static row reads as each column's `field` mapped to its cell's
   * text. A `TonedPill` column draws its cells as pills toned by the map, keeping each
   * cell's text. Omitted ⇒ `columns: []`, the pre-2473 table byte-for-byte.
   */
  readonly columns?: readonly ColumnErased<TMsg>[];
  /**
   * Phase 2474 — the declared column whose cell identifies each row. When it names
   * one of `columns`, the table is SELECTABLE: a row click publishes the row's record
   * under the table's id, so a `Selection` on the table with a `field` reads that cell
   * of the selected row. Omitted ⇒ the table is not selectable, byte-for-byte as before.
   */
  readonly rowKeyField?: string;
}

export interface MapOptions<TMsg> {
  readonly id: NodeId | string;
  readonly source: Binding<readonly MapMarker[]>;
  readonly centreLatitude?: number;
  readonly centreLongitude?: number;
  readonly zoom?: number;
  readonly onMarkerClick?: (marker: MapMarker) => Action<TMsg>;
}

/**
 * Phase 2698 — the DataGrid's INTERACTIVE mode at the wire's own level: columns are
 * the erased `ColumnErased` (a `field` names the row property a cell reads, so the
 * grid needs no host code once decoded), and every declarative grid behaviour the
 * wire carries is a member. The static-rows mode is `fuaran.table`'s; its members
 * are refused here by type, so one options value cannot describe both modes.
 *
 * `rowKey` and `onRowClick` are the closure overrides; each crosses the wire only as
 * the closure sentinel, so a grid that must survive decode names `rowKeyField`.
 */
export interface DataGridOptions<TRow, TMsg> {
  readonly id: NodeId | string;
  readonly source: Binding<readonly TRow[]>;
  readonly columns: readonly ColumnErased<TMsg>[];
  /** Phase 425 — the row property whose value identifies each row. */
  readonly rowKeyField?: string;
  readonly rowKey?: (row: TRow) => string;
  readonly onRowClick?: (row: TRow) => Action<TMsg>;
  readonly editable?: boolean;
  /** Phase 863 — the State key an edit commits the whole updated rows value to. */
  readonly editStateKey?: string;
  /**
   * Phase 2750 — the edit RECORD key: the State key to which the renderer writes
   * each committed cell edit as its `GridEdit` payload, beside the whole-rows
   * write. Written only where the edit destination is the grid's own `State`
   * source. Omitted when absent.
   */
  readonly editOpKey?: string;
  /** Phase 818 — the State key carrying `{"column", "direction"}`; sortable headers. */
  readonly sortStateKey?: string;
  /** Phase 861 — the initial order while the sort key carries nothing. */
  readonly defaultSort?: DefaultSort;
  /** Phase 862 — rows per page; with `pageStateKey` the renderer draws a pager. */
  readonly pageSize?: number;
  /** Phase 862 — the State key carrying `{"page": <1-based int>}`. */
  readonly pageStateKey?: string;
  // Phase 934 — declarative row reorder; absent means off, as `editable`.
  readonly reorderable?: boolean;
  /**
   * Phase 1125 — this grid's rows are the reader's to take. Absent means off.
   * Nothing else is named: not the file format, not the file name, not the
   * control, not the gesture, and not which rows.
   */
  readonly exportable?: boolean;
  /** Phase 1473 — no row of this grid is split across a page boundary. */
  readonly keepRowsTogether?: boolean;
  /** Phase 1473 — the column headers repeat on every page the grid continues onto. */
  readonly repeatHeader?: boolean;
  /**
   * Phase 1123 — the two sides of ONE shared State key. A grid declaring
   * `transferOutKey` K may RELEASE rows onto K; one declaring `transferInKey` K
   * ACCEPTS rows arriving on it. Two members and not one symmetric key, because
   * the one-way ends are ordinary.
   */
  readonly transferOutKey?: string;
  readonly transferInKey?: string;
  /**
   * Phase 1892 — the State key carrying the row window `{"offset", "count"}`
   * the renderer writes as the viewport moves, and the declared size of the
   * whole result set for a grid whose host slices it.
   */
  readonly windowStateKey?: string;
  readonly rowTotal?: NumberInput;
  /** Phase 3340 (D117) — row property naming each row's parent row key in a hierarchical treegrid. */
  readonly parentKeyField?: string;
  /** Phase 3340 (D117) — user-space State key holding the array of open parent row keys. */
  readonly expandedStateKey?: string;
  // The static-rows mode's members — `fuaran.table`'s — are not this mode's.
  readonly headers?: never;
  readonly rows?: never;
  readonly citations?: never;
  readonly staticRows?: never;
}

/**
 * The typed grid: `fuaran.dataGrid`'s members, with the columns and the row key
 * typed by the row. `fuaran.grid` erases them and builds through `fuaran.dataGrid`.
 */
export interface GridOptions<TRow, TMsg> extends Omit<
  DataGridOptions<TRow, TMsg>,
  'columns' | 'rowKey'
> {
  readonly rowKey: (row: TRow) => string;
  readonly columns: readonly Column<TRow, TMsg>[];
}

/**
 * Phase 1120 — a hierarchy of ROWS and, optionally, the names of the two State
 * slots through which a reader opens rows and selects one.
 *
 * There is no `expandable` and no `selectable` flag, and none is coming: a
 * behaviour the reader drives is declared as a named State key the host both
 * writes and reads, and a flag with no key behind it is a decorative control
 * writing state nothing reads.
 */
export interface TreeOptions<TMsg> {
  readonly id: NodeId | string;
  readonly items: readonly TreeItemInput[];
  /**
   * Names a State slot holding a JSON ARRAY OF ROW IDS. ABSENT means the tree
   * renders FULLY EXPANDED and does not toggle — an initial presentation with no
   * reader-driven affordance, and the only reading under which such a tree shows
   * its content at all.
   */
  readonly expandedStateKey?: string;
  /**
   * Names a State slot holding a bare ROW-ID STRING. Absent means the tree does
   * not select, and emits no `aria-selected`.
   */
  readonly selectionStateKey?: string;
  readonly onSelect?: (id: string) => Action<TMsg>;
}

/**
 * Phase 1120 — one authored row. `children` defaults to none, so a leaf is two
 * members and nothing else.
 */
export interface TreeItemInput {
  readonly id: string;
  readonly label: TextInput;
  readonly children?: readonly TreeItemInput[];
  readonly icon?: string;
}

export interface CustomOptions {
  readonly id: NodeId | string;
  readonly moduleId: string;
  readonly componentId: string;
  readonly props?: Readonly<Record<string, JsonValue>>;
  readonly contentHash?: ContentHash;
  readonly exposedNodeIds?: readonly NodeId[];
}

export interface ErrorBoundaryOptions<TMsg> {
  readonly id: NodeId | string;
  readonly child: Node<TMsg>;
  readonly fallback: Node<TMsg>;
}

/** Options for {@link fuaran.switch} (Phase 392). */
export interface SwitchOptions<TMsg> {
  readonly id: NodeId | string;
  /** The reactive state key whose value selects the case. */
  readonly stateKey: string;
  /** Ordered `{ match, child }` cases; first match on the state value's string form wins. */
  readonly cases: readonly { readonly match: string; readonly child: Node<TMsg> }[];
  /** Rendered when no case matches (and the SSR / first-paint surface). */
  readonly default: Node<TMsg>;
  /**
   * Phase 1122 — advance to the next case every this-many milliseconds. Absent
   * means no timer, which is what every switch written before this member said.
   *
   * A DURATION, never a flag: "advances" with no interval is not renderable, and
   * two hosts inventing different periods is exactly the divergence the corpus
   * exists to prevent. A non-positive or fractional value is refused by the
   * decoder rather than canonicalised.
   */
  readonly autoAdvanceMs?: number;
}

export interface FragmentDeclOptions<TMsg> {
  readonly id: NodeId | string;
  readonly name: string;
  readonly body: Node<TMsg>;
  /** Phase 180 — declared holes (value params + tree slots). Defaults to none (fixed-body). */
  readonly holes?: readonly HoleDecl[];
  /** Phase 180 — declared effect class. Defaults to pure-deterministic. */
  readonly effect?: EffectClass;
}

export interface FragmentRefOptions<TMsg> {
  readonly id: NodeId | string;
  readonly name: string;
  /** Phase 180 — bound arguments (value scalars + slot subtrees). Defaults to none. */
  readonly args?: Readonly<Record<string, FragmentArg<TMsg>>>;
}

export interface FiltersOptions<TMsg> {
  readonly id: NodeId | string;
  readonly filters: readonly FilterSpec<TMsg>[];
}

/**
 * Phase 1473 — the two paged-medium declarations every container-emitting ctor
 * accepts. Both default to `false` and both omit at it on the wire, so a call
 * that names neither produces the bytes it always did.
 *
 * They are conditional statements about a PAGED rendering that may never happen:
 * nothing about a screen rendering changes, and a surface with no paged medium
 * at all satisfies them vacuously.
 */
export interface PrintBreakOptions {
  /** This container and its whole subtree stay on one page. */
  readonly keepTogether?: boolean;
  /** This container starts at the top of a fresh page. */
  readonly breakBefore?: boolean;
}

const printBreak = (
  o: PrintBreakOptions,
): { keepTogether: boolean | undefined; breakBefore: boolean | undefined } => ({
  keepTogether: o.keepTogether,
  breakBefore: o.breakBefore,
});

const movable = (
  label: TextInput,
  stateKey: string,
  step: number | undefined,
  moves: ChartHandleMove,
): ChartHandle => ({
  label: text(label),
  stateKey,
  ...(step !== undefined ? { step } : {}),
  moves,
});

export const fuaran = {
  // ─── Layout ────────────────────────────────────────────────────────────
  // Phase 390 + Phase 3159 (D78) — unified `Box` container with orthogonal
  // landmark `role` (`Group | Section | Main | Navigation | Aside | Header | Footer`)
  // and `layout` (`Flex | Grid | Masonry | Auto`).
  box<TMsg>(o: BoxOptions<TMsg>): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Layout',
      layout: {
        kind: 'Box',
        spec: withDefaults('Box', {
          layout: o.layout,
          ...(o.role !== undefined ? { role: o.role } : {}),
          ...(o.heading !== undefined ? { heading: text(o.heading) } : {}),
          ...(o.themeScope !== undefined ? { themeScope: { ...o.themeScope } } : {}),
          children: o.children ?? [],
          ...printBreak(o),
        }),
      },
    });
  },
  section<TMsg>(o: SectionOptions<TMsg>): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Layout',
      layout: {
        kind: 'Box',
        spec: withDefaults('Box', {
          layout: { kind: 'Auto' },
          role: 'Section',
          ...(o.heading !== undefined ? { heading: text(o.heading) } : {}),
          children: o.children ?? [],
          ...printBreak(o),
        }),
      },
    });
  },
  dashboard<TMsg>(o: DashboardOptions<TMsg>): Node<TMsg> {
    return buildNode(
      o.id,
      {
        kind: 'Layout',
        layout: {
          kind: 'Box',
          spec: withDefaults('Box', {
            layout: { kind: 'Auto' },
            role: 'Section',
            children: o.children ?? [],
            ...printBreak(o),
          }),
        },
      },
      defaults.accessibility.dashboard,
    );
  },
  stack<TMsg>(o: StackOptions<TMsg>): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Layout',
      layout: {
        kind: 'Box',
        spec: withDefaults('Box', {
          layout: { kind: 'Flex', direction: o.orientation ?? 'Vertical', wrap: o.wrap ?? false },
          role: 'Group',
          children: o.children ?? [],
          ...printBreak(o),
        }),
      },
    });
  },
  gridLayout<TMsg>(o: GridLayoutOptions<TMsg>): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Layout',
      layout: {
        kind: 'Box',
        spec: withDefaults('Box', {
          layout: {
            kind: 'Grid',
            cols: o.cols ?? 12,
            ...(o.templateColumns !== undefined ? { templateColumns: o.templateColumns } : {}),
          },
          role: 'Group',
          children: o.children ?? [],
          ...printBreak(o),
        }),
      },
    });
  },
  /**
   * Phase 1082: the masonry hang — children fill DOWN each column rather than
   * across each row, so children of unequal height pack without the whitespace
   * a row-aligned grid leaves under its shorter cells. `cols` defaults to 3
   * rather than the grid's 12: a masonry column is a real column of content,
   * not a track slot to subdivide, so 12 would render as near-empty ribbons.
   * Prefer `gridLayout` when the children are similarly proportioned, or when
   * they must be read in sequence — multi-column fill puts document order down
   * each column, not across the page.
   */
  masonryLayout<TMsg>(o: MasonryLayoutOptions<TMsg>): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Layout',
      layout: {
        kind: 'Box',
        spec: withDefaults('Box', {
          layout: {
            kind: 'Masonry',
            cols: o.cols ?? 3,
            ...(o.gap !== undefined ? { gap: o.gap } : {}),
          },
          role: 'Group',
          children: o.children ?? [],
          ...printBreak(o),
        }),
      },
    });
  },
  /** Phase 67: irregular-grid ctor; pre-populates `templateColumns`. */
  gridLayoutTemplated<TMsg>(o: GridLayoutOptions<TMsg> & { templateColumns: string }): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Layout',
      layout: {
        kind: 'Box',
        spec: withDefaults('Box', {
          layout: { kind: 'Grid', cols: o.cols ?? 12, templateColumns: o.templateColumns },
          role: 'Group',
          children: o.children ?? [],
          ...printBreak(o),
        }),
      },
    });
  },
  splitPanel<TMsg>(o: SplitPanelOptions<TMsg>): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Layout',
      layout: {
        kind: 'SplitPanel',
        spec: {
          weight: o.weight ?? 0.5,
          children: o.children ?? [],
          ...(o.weightStateKey !== undefined ? { weightStateKey: o.weightStateKey } : {}),
          ...(o.collapsedStateKey !== undefined ? { collapsedStateKey: o.collapsedStateKey } : {}),
          ...(o.minWeight !== undefined ? { minWeight: o.minWeight } : {}),
          ...(o.maxWeight !== undefined ? { maxWeight: o.maxWeight } : {}),
        },
      },
    });
  },
  tabs<TMsg>(o: TabsOptions<TMsg>): Node<TMsg> {
    return buildNode(
      o.id,
      { kind: 'Layout', layout: { kind: 'Tabs', spec: buildTabsSpec(o) } },
      defaults.accessibility.tabs,
    );
  },
  /**
   * Phase 69: tabs ctor for the typed-tag overlay. Requires both `tabHeaders`
   * and `tabTags` — the "I'm using the typed overlay" contract; throws otherwise.
   */
  tabsTagged<TMsg>(o: TabsOptions<TMsg>): Node<TMsg> {
    if (o.tabHeaders === undefined || o.tabTags === undefined) {
      throw new Error(
        'fuaran.tabsTagged requires both tabHeaders and tabTags; use fuaran.tabs for the integer-indexed shape.',
      );
    }
    return buildNode(
      o.id,
      { kind: 'Layout', layout: { kind: 'Tabs', spec: buildTabsSpec(o) } },
      defaults.accessibility.tabs,
    );
  },
  card<TMsg>(o: CardOptions<TMsg>): Node<TMsg> {
    const built = buildNode(
      o.id,
      {
        kind: 'Layout',
        layout: {
          kind: 'Box',
          spec: withDefaults('Box', {
            layout: { kind: 'Flex', direction: 'Vertical', wrap: false },
            role: 'Section',
            children: o.children ?? [],
            ...printBreak(o),
            ...(o.heading !== undefined ? { heading: text(o.heading) } : {}),
          }),
        },
      },
      defaults.accessibility.card,
    );
    return {
      ...built,
      style: { ...built.style, surface: 'Region', appearance: 'Outline' },
    };
  },
  stepper<TMsg>(o: StepperOptions<TMsg>): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Layout',
      layout: {
        kind: 'Stepper',
        spec: {
          activeStep: o.activeStep ?? { kind: 'Static', value: 0 },
          children: o.children ?? [],
          // Phase 1962: omitted by default — the write-back default against a
          // writable `activeStep`, as `tabs`; a present handler rides as the sentinel.
          ...(o.onSelect !== undefined ? { onSelect: o.onSelect } : {}),
        },
      },
    });
  },
  summaryList<TMsg>(o: SummaryListOptions<TMsg>): Node<TMsg> {
    return buildNode(
      o.id,
      {
        kind: 'Layout',
        layout: {
          kind: 'SummaryList',
          spec: {
            children: o.children ?? [],
            ...(o.heading !== undefined ? { heading: text(o.heading) } : {}),
          },
        },
      },
      defaults.accessibility.summaryList,
    );
  },
  disclosure<TMsg>(o: DisclosureOptions<TMsg>): Node<TMsg> {
    return buildNode(
      o.id,
      {
        kind: 'Layout',
        layout: {
          kind: 'Disclosure',
          spec: {
            heading: text(o.heading ?? ''),
            open: o.open ?? { kind: 'Static', value: false },
            // Phase 426: omitted by default — the `open` write-back default.
            ...(o.onToggle !== undefined ? { onToggle: o.onToggle } : {}),
            children: o.children ?? [],
            defaultOpen: o.defaultOpen ?? false,
          },
        },
      },
      defaults.accessibility.disclosure,
    );
  },
  modal<TMsg>(o: ModalOptions<TMsg>): Node<TMsg> {
    return buildNode(
      o.id,
      {
        kind: 'Layout',
        layout: {
          kind: 'Modal',
          spec: withDefaults('Modal', {
            open: boolBinding(o.open ?? false),
            dismissable: o.dismissable ?? false,
            children: o.children ?? [],
            // Phase 426: omitted by default — dismiss writes `false` to a
            // writable `open` binding (the write-back default).
            ...(o.onDismiss !== undefined ? { onDismiss: o.onDismiss } : {}),
            ...(o.heading !== undefined ? { heading: text(o.heading) } : {}),
            // Phase 1119: `Modal` is the wire identity, so the shortest call
            // still emits the pre-1119 bytes and a popover is asked for by name.
            modality: o.modality,
            ...(o.anchor !== undefined ? { anchor: o.anchor } : {}),
          }),
        },
      },
      defaults.accessibility.modal,
    );
  },
  scrollArea<TMsg>(o: ScrollAreaOptions<TMsg>): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Layout',
      layout: {
        kind: 'ScrollArea',
        spec: withDefaults('ScrollArea', {
          orientation: o.orientation ?? 'Vertical',
          children: o.children ?? [],
          ...(o.maxHeight !== undefined ? { maxHeight: o.maxHeight } : {}),
          ...(o.maxWidth !== undefined ? { maxWidth: o.maxWidth } : {}),
          ...(o.followEnd !== undefined ? { followEnd: o.followEnd } : {}),
        }),
      },
    });
  },

  // ─── Display ───────────────────────────────────────────────────────────
  metric<TMsg>(o: MetricOptions): Node<TMsg> {
    const spec: MetricSpec = {
      ...defaults.metric,
      label: text(o.label),
      value: metricValue(o.value),
      ...(o.format !== undefined ? { format: o.format } : {}),
      ...(o.trend !== undefined ? { trend: numberBinding(o.trend) } : {}),
      ...(o.trendFormat !== undefined ? { trendFormat: o.trendFormat } : {}),
      ...(o.trendPolarity !== undefined ? { trendPolarity: o.trendPolarity } : {}),
      ...(o.comparisons !== undefined
        ? {
            comparisons: o.comparisons.map(
              (c): MetricComparison => ({
                label: text(c.label),
                value: numberBinding(c.value),
                format: c.format ?? { kind: 'None' },
                polarity: c.polarity ?? 'HigherIsBetter',
              }),
            ),
          }
        : {}),
      ...(o.icon !== undefined ? { icon: iconSource(o.icon) } : {}),
      ...(o.subtext !== undefined ? { subtext: text(o.subtext) } : {}),
    };
    return buildNode(
      o.id,
      { kind: 'Display', display: { kind: 'Metric', spec } },
      defaults.accessibility.metric,
    );
  },
  heading<TMsg>(o: HeadingOptions): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Display',
      display: {
        kind: 'Heading',
        spec: { level: o.level ?? 2, text: text(o.text) },
      },
    });
  },
  labelValueRow<TMsg>(o: LabelValueRowOptions): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Display',
      display: {
        kind: 'LabelValueRow',
        spec: withDefaults('LabelValueRow', {
          label: text(o.label),
          value: numberBinding(o.value),
          format: o.format,
          ...(o.help !== undefined ? { help: text(o.help) } : {}),
        }),
      },
    });
  },
  fact<TMsg>(o: FactOptions): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Display',
      display: {
        kind: 'Fact',
        spec: withDefaults('Fact', {
          label: text(o.label),
          value: text(o.value),
          ...(o.help !== undefined ? { help: text(o.help) } : {}),
          // Phase 2694: ordinary optionals, so an uncited fact is byte-unchanged.
          ...(o.icon !== undefined ? { icon: iconSource(o.icon) } : {}),
          ...(o.reference !== undefined ? { reference: o.reference } : {}),
        }),
      },
    });
  },
  /**
   * `citations` (Phase 2591) are the figures the body cites, each placed by a link whose
   * destination is `cite:<name>`; the display text is the link's own.
   */
  markdown<TMsg>(
    id: NodeId | string,
    body: string,
    citations: readonly MarkdownCitation[] = [],
  ): Node<TMsg> {
    return buildNode(id, {
      kind: 'Display',
      display: { kind: 'Markdown', spec: { citations, text: { kind: 'Literal', value: body } } },
    });
  },
  markdownSpec<TMsg>(id: NodeId | string, content: TextInput): Node<TMsg> {
    return buildNode(id, {
      kind: 'Display',
      display: { kind: 'Markdown', spec: { citations: [], text: text(content) } },
    });
  },
  badge<TMsg>(o: BadgeOptions): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Display',
      display: { kind: 'Badge', spec: { label: text(o.label) } },
    });
  },
  link<TMsg>(o: LinkOptions): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Display',
      display: {
        kind: 'Link',
        spec: {
          href: stringBinding(o.href),
          label: text(o.label),
          download: o.download ?? false,
          ...(o.rel !== undefined ? { rel: o.rel } : {}),
          ...(o.target !== undefined ? { target: o.target } : {}),
          ...(o.protection !== undefined ? { protection: o.protection } : {}),
        },
      },
    });
  },
  image<TMsg>(o: ImageOptions): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Display',
      display: {
        kind: 'Image',
        spec: withDefaults('Image', {
          src: stringBinding(o.src),
          alt: text(o.alt),
          variant: o.variant ?? 'Default',
          fit: o.fit,
          aspectRatio: o.aspectRatio,
          loading: o.loading,
          // Phase 1080 — ALWAYS present on the spec, even when empty: the wire
          // says an absent `srcSet` is `[]`, so a constructed spec that left the
          // field off would disagree with what a decoded one carries.
          srcSet: o.srcSet?.map((e) => ({ src: stringBinding(e.src), width: e.width })),
          // Phase 1079 — ALWAYS present on the spec, for the reason `srcSet` is:
          // the wire says an absent `expandable` is `false`, so a constructed
          // spec that left the field off would disagree with a decoded one.
          expandable: o.expandable,
          ...(o.caption !== undefined ? { caption: text(o.caption) } : {}),
        }),
      },
    });
  },
  /**
   * Phase 1120 — a hierarchy of rows with tree semantics: ONE tab stop, the
   * arrow keys moving within the widget, and `aria-expanded` only on rows that
   * have children. That single tab stop is the property no `List` +
   * `Disclosure` composition has, and it is why the kind exists.
   */
  tree<TMsg>(o: TreeOptions<TMsg>): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Display',
      display: {
        kind: 'Tree',
        spec: {
          items: o.items.map(treeItem),
          ...(o.expandedStateKey !== undefined ? { expandedStateKey: o.expandedStateKey } : {}),
          ...(o.selectionStateKey !== undefined ? { selectionStateKey: o.selectionStateKey } : {}),
          ...(o.onSelect !== undefined ? { onSelect: o.onSelect } : {}),
        },
      },
    });
  },
  video<TMsg>(o: VideoOptions): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Display',
      display: {
        kind: 'Media',
        spec: withDefaults('Media', {
          src: stringBinding(o.src),
          label: text(o.label),
          // ALWAYS present on the spec, and note the DEFAULT IS TRUE: the wire
          // says an absent `controls` is `true`, so a constructed spec that
          // omitted it — or defaulted it to false — would disagree with what a
          // decoded one carries.
          controls: o.controls,
          loop: o.loop,
          kind: {
            $type: 'Video',
            autoplay: o.autoplay ?? false,
            ...(o.poster !== undefined ? { poster: stringBinding(o.poster) } : {}),
          },
          // Phase 1110 — ALWAYS present on the spec, even when empty: the wire
          // says an absent `tracks` is `[]`, so a constructed spec that left the
          // field off would disagree with what a decoded one carries.
          tracks: o.tracks?.map(trackEntry),
          ...(o.transcript !== undefined ? { transcript: text(o.transcript) } : {}),
        }),
      },
    });
  },
  audio<TMsg>(o: AudioOptions): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Display',
      display: {
        kind: 'Media',
        spec: withDefaults('Media', {
          src: stringBinding(o.src),
          label: text(o.label),
          controls: o.controls,
          loop: o.loop,
          kind: { $type: 'Audio' },
          tracks: o.tracks?.map(trackEntry),
          ...(o.transcript !== undefined ? { transcript: text(o.transcript) } : {}),
        }),
      },
    });
  },
  embed<TMsg>(o: EmbedOptions): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Display',
      display: {
        kind: 'Embed',
        spec: withDefaults('Embed', {
          ...(o.src !== undefined ? { src: stringBinding(o.src) } : {}),
          ...(o.srcDoc !== undefined ? { srcDoc: o.srcDoc } : {}),
          title: text(o.title),
          // Both ALWAYS present on the spec, for the reason `srcSet` and
          // `expandable` are: the wire says an absent `aspectRatio` is
          // `Natural` and an absent `permissions` is `[]`, so a constructed
          // spec that omitted either would disagree with a decoded one. The
          // empty permission list is TOTAL DENIAL, which makes the default
          // here the locked one rather than merely the unset one.
          aspectRatio: o.aspectRatio,
          permissions: o.permissions,
        }),
      },
    });
  },
  /** Phase 3179 (D80) — inline-HTML sandboxed embed (`<iframe sandbox="" srcdoc="...">`). */
  embedHtml<TMsg>(o: {
    readonly id: NodeId | string;
    readonly srcDoc: string;
    readonly title: TextInput;
    readonly aspectRatio?: ImageAspect;
  }): Node<TMsg> {
    return fuaran.embed<TMsg>({
      id: o.id,
      srcDoc: o.srcDoc,
      title: o.title,
      ...(o.aspectRatio !== undefined ? { aspectRatio: o.aspectRatio } : {}),
    });
  },
  list<TMsg>(o: ListOptions): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Display',
      display: {
        kind: 'List',
        spec: { items: o.items.map(text), ordered: o.ordered ?? false },
      },
    });
  },
  /**
   * Leaf visual divider (`DisplayKind.Divider`, Phase 3159, D78) with optional
   * `orientation` (omitted at `'Horizontal'`) and optional accessible `label`.
   */
  divider<TMsg>(o: DividerOptions): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Display',
      display: {
        kind: 'Divider',
        spec: withDefaults('Divider', {
          ...(o.orientation !== undefined ? { orientation: o.orientation } : {}),
          ...(o.label !== undefined ? { label: text(o.label) } : {}),
        }),
      },
    });
  },
  toast<TMsg>(o: ToastOptions): Node<TMsg> {
    return buildNode(
      o.id,
      {
        kind: 'Display',
        display: {
          kind: 'Toast',
          spec: withDefaults('Toast', {
            message: text(o.message),
            open: boolBinding(o.open ?? false),
            dismissable: o.dismissable,
          }),
        },
      },
      defaults.accessibility.toast,
    );
  },
  codeBlock<TMsg>(o: CodeBlockOptions): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Display',
      display: {
        kind: 'CodeBlock',
        spec: {
          code: o.code,
          language: o.language ?? '',
          lineNumbers: o.lineNumbers ?? false,
          highlightLines: o.highlightLines ?? [],
          copyable: o.copyable ?? false,
        },
      },
    });
  },
  math<TMsg>(o: MathOptions): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Display',
      display: {
        kind: 'Math',
        spec: { source: o.source, display: o.display ?? 'Inline' },
      },
    });
  },
  sparkline<TMsg>(o: SparklineOptions): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Display',
      display: { kind: 'Sparkline', spec: { source: numberArrayBinding(o.source) } },
    });
  },
  /** Phase 3076–3077 — construct a `Drawing` node with optional declarative 2D manipulation and handles. */
  drawing<TMsg>(o: DrawingOptions): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Display',
      display: {
        kind: 'Drawing',
        spec: {
          viewBox: o.viewBox,
          shapes: o.shapes ?? [],
          style: o.style ?? defaults.drawStyle,
          handles: o.handles ?? [],
          ...(o.title !== undefined ? { title: text(o.title) } : {}),
          ...(o.description !== undefined ? { description: text(o.description) } : {}),
          ...(o.manipulation !== undefined ? { manipulation: o.manipulation } : {}),
        },
      },
    });
  },
  drawingSpec<TMsg>(id: NodeId | string, spec: DrawingSpec): Node<TMsg> {
    return buildNode(id, { kind: 'Display', display: { kind: 'Drawing', spec } });
  },
  /** Phase 3076 — construct a `DrawingAxisBinding` targeting `stateKey`. */
  drawingAxis(
    stateKey: string,
    overrides?: Omit<DrawingAxisBinding, 'stateKey'>,
  ): DrawingAxisBinding {
    return overrides === undefined ? { stateKey } : { stateKey, ...overrides };
  },
  /** Phase 3077 — construct a `DrawingHandle` with `id`, accessible `label`, and optional axis/bound overrides. */
  drawingHandle(
    id: string,
    label: TextInput,
    overrides?: Omit<DrawingHandle, 'id' | 'label'>,
  ): DrawingHandle {
    const resolvedLabel = text(label);
    return overrides === undefined
      ? { id, label: resolvedLabel }
      : { id, label: resolvedLabel, ...overrides };
  },
  /** Phase 3076 — attach declarative 2D manipulation to a `Drawing` node. */
  withManipulation<TMsg>(manipulation: DrawingManipulation, target: Node<TMsg>): Node<TMsg> {
    if (target.kind.kind !== 'Display' || target.kind.display.kind !== 'Drawing') return target;
    return {
      ...target,
      kind: {
        kind: 'Display',
        display: {
          kind: 'Drawing',
          spec: { ...target.kind.display.spec, manipulation },
        },
      },
    };
  },
  /** Phase 3077 — attach declarative 2D draggable handles to a `Drawing` node. */
  withHandles<TMsg>(handles: readonly DrawingHandle[], target: Node<TMsg>): Node<TMsg> {
    if (target.kind.kind !== 'Display' || target.kind.display.kind !== 'Drawing') return target;
    return {
      ...target,
      kind: {
        kind: 'Display',
        display: {
          kind: 'Drawing',
          spec: { ...target.kind.display.spec, handles },
        },
      },
    };
  },
  /** Phase 3179 (D80) — attach container-scoped `--fuaran-*` CSS overrides to a `Box` node. */
  withThemeScope<TMsg>(
    overrides: Readonly<Record<string, string>>,
    target: Node<TMsg>,
  ): Node<TMsg> {
    if (target.kind.kind !== 'Layout' || target.kind.layout.kind !== 'Box') return target;
    const keys = Object.keys(overrides);
    if (keys.length === 0) {
      const { themeScope: _removed, ...rest } = target.kind.layout.spec;
      return {
        ...target,
        kind: {
          kind: 'Layout',
          layout: { kind: 'Box', spec: rest },
        },
      };
    }
    return {
      ...target,
      kind: {
        kind: 'Layout',
        layout: {
          kind: 'Box',
          spec: { ...target.kind.layout.spec, themeScope: { ...overrides } },
        },
      },
    };
  },
  /** Phase 3180 (D81) — attach bounded keyboard action bindings to a `Box` node. */
  withKeyBindings<TMsg>(bindings: readonly KeyBinding<TMsg>[], target: Node<TMsg>): Node<TMsg> {
    if (target.kind.kind !== 'Layout' || target.kind.layout.kind !== 'Box') return target;
    return {
      ...target,
      kind: {
        kind: 'Layout',
        layout: {
          kind: 'Box',
          spec: { ...target.kind.layout.spec, keyBindings: [...bindings] },
        },
      },
    };
  },
  callout<TMsg>(o: CalloutOptions): Node<TMsg> {
    return buildNode(
      o.id,
      {
        kind: 'Display',
        display: {
          kind: 'Callout',
          spec: withDefaults('Callout', {
            body: text(o.body),
            dismissable: o.dismissable,
            ...(o.heading !== undefined ? { heading: text(o.heading) } : {}),
            ...(o.icon !== undefined ? { icon: iconSource(o.icon) } : {}),
          }),
        },
      },
      defaults.accessibility.callout,
    );
  },
  progress<TMsg>(o: ProgressOptions): Node<TMsg> {
    return buildNode(
      o.id,
      {
        kind: 'Display',
        display: {
          kind: 'Progress',
          spec: withDefaults('Progress', {
            fraction: numberBinding(o.fraction),
            indeterminate: o.indeterminate,
            ...(o.label !== undefined ? { label: text(o.label) } : {}),
            ...(o.caveat !== undefined ? { caveat: text(o.caveat) } : {}),
          }),
        },
      },
      defaults.accessibility.progress,
    );
  },
  skeleton<TMsg>(id: NodeId | string, rows: number): Node<TMsg> {
    return buildNode(id, { kind: 'Display', display: { kind: 'Skeleton', spec: { rows } } });
  },
  /** Phase 821 — the standalone icon-only display kind, decorative form
   * (no label ⇒ `aria-hidden`). Full record form via `iconSpec`. */
  icon<TMsg>(id: NodeId | string, name: string): Node<TMsg> {
    return buildNode(id, {
      kind: 'Display',
      display: { kind: 'Icon', spec: withDefaults('Icon', { icon: name }) },
    });
  },
  iconSpec<TMsg>(id: NodeId | string, spec: IconSpec): Node<TMsg> {
    return buildNode(id, { kind: 'Display', display: { kind: 'Icon', spec } });
  },

  // ─── Input ─────────────────────────────────────────────────────────────
  button<TMsg>(o: ButtonOptions<TMsg>): Node<TMsg> {
    const menuItems: readonly ButtonMenuItem<TMsg>[] | undefined =
      o.menu !== undefined && o.menu.length > 0
        ? o.menu.map((item) => ({
            label: text(item.label),
            action: item.action,
            ...(item.icon !== undefined ? { icon: iconSource(item.icon) } : {}),
            ...(item.disabled === true ? { disabled: true } : {}),
            ...(item.tone !== undefined && item.tone !== 'Default' ? { tone: item.tone } : {}),
          }))
        : undefined;
    return buildNode(
      o.id,
      {
        kind: 'Input',
        input: {
          kind: 'Button',
          spec: {
            label: text(o.label),
            ...(o.onClick !== undefined
              ? { onClick: o.onClick }
              : menuItems === undefined
                ? { onClick: action.chain<TMsg>([]) }
                : {}),
            ...(o.icon !== undefined ? { icon: iconSource(o.icon) } : {}),
            ...(o.tooltip !== undefined ? { tooltip: text(o.tooltip) } : {}),
            ...(o.disabled !== undefined ? { disabled: o.disabled } : {}),
            ...(o.affordance !== undefined ? { affordance: o.affordance } : {}),
            ...(menuItems !== undefined ? { menu: menuItems } : {}),
          },
        },
      },
      defaults.accessibility.button,
    );
  },
  /** Phase 3341 (D118) — pure secondary action-menu button (`onClick` omitted). */
  menuButton<TMsg>(
    id: NodeId | string,
    label: TextInput,
    menu: readonly ButtonMenuItemOptions<TMsg>[],
  ): Node<TMsg> {
    return fuaran.button({ id, label, menu });
  },
  /** Phase 3341 (D118) — split primary-plus-chevron button (`onClick` + `menu`). */
  splitButton<TMsg>(
    id: NodeId | string,
    label: TextInput,
    onClick: Action<TMsg>,
    menu: readonly ButtonMenuItemOptions<TMsg>[],
  ): Node<TMsg> {
    return fuaran.button({ id, label, onClick, menu });
  },
  /** Ergonomic `Primary` button constructor (D79): sets `tone: 'Brand'` + `appearance: 'Solid'`. */
  primaryButton<TMsg>(o: ButtonOptions<TMsg>): Node<TMsg> {
    return node.withAppearance('Solid', node.withTone('Brand', fuaran.button(o)));
  },
  /** Ergonomic `Secondary` button constructor (D79): sets `appearance: 'Outline'`. */
  secondaryButton<TMsg>(o: ButtonOptions<TMsg>): Node<TMsg> {
    return node.withAppearance('Outline', fuaran.button(o));
  },
  /** Ergonomic `Tertiary` button constructor (D79): sets `tone: 'Brand'` + `appearance: 'Plain'`. */
  tertiaryButton<TMsg>(o: ButtonOptions<TMsg>): Node<TMsg> {
    return node.withAppearance('Plain', node.withTone('Brand', fuaran.button(o)));
  },
  /** Ergonomic `Destructive` button constructor (D79): sets `tone: 'Critical'` + `appearance: 'Solid'`. */
  destructiveButton<TMsg>(o: ButtonOptions<TMsg>): Node<TMsg> {
    return node.withAppearance('Solid', node.withTone('Critical', fuaran.button(o)));
  },
  select<TMsg>(o: SelectOptions<TMsg>): Node<TMsg> {
    return buildNode(
      o.id,
      {
        kind: 'Input',
        input: {
          kind: 'Select',
          spec: {
            label: text(o.label),
            source: o.source,
            // Phase 1962: a multi-select carries `values` and no `value`.
            ...(o.multiple
              ? {}
              : { value: o.value ?? { kind: 'Static' as const, value: undefined } }),
            // Phase 426: omitted by default — the `value` write-back default.
            ...(o.onChange !== undefined ? { onChange: o.onChange } : {}),
            ...(o.placeholder !== undefined ? { placeholder: text(o.placeholder) } : {}),
            ...(o.disabled !== undefined ? { disabled: o.disabled } : {}),
            // Phase 2413: `multiple` omits at its default (`false`), as the encoder does.
            ...(o.multiple === true ? { multiple: true } : {}),
            ...(o.values !== undefined ? { values: stringArrayBinding(o.values) } : {}),
            ...(o.onChangeMulti !== undefined ? { onChangeMulti: o.onChangeMulti } : {}),
            // Phase 2694: `groups` omits at its default (`[]`), as the encoder does.
            ...(o.groups !== undefined && o.groups.length > 0 ? { groups: o.groups } : {}),
            ...(o.affordance !== undefined ? { affordance: o.affordance } : {}),
          },
        },
      },
      defaults.accessibility.select,
    );
  },
  form<TMsg>(o: FormOptions<TMsg>): Node<TMsg> {
    return buildNode(
      o.id,
      {
        kind: 'Input',
        input: {
          kind: 'Form',
          spec: {
            fields: o.fields,
            onSubmit: o.onSubmit,
            submitLabel: text(o.submitLabel ?? 'Submit'),
            ...(o.disabled !== undefined ? { disabled: o.disabled } : {}),
          },
        },
      },
      defaults.accessibility.form,
    );
  },
  filters<TMsg>(o: FiltersOptions<TMsg>): Node<TMsg> {
    return buildNode(o.id, { kind: 'Input', input: { kind: 'Filters', specs: o.filters } });
  },
  fileUpload<TMsg>(o: FileUploadOptions<TMsg>): Node<TMsg> {
    return buildNode(
      o.id,
      {
        kind: 'Input',
        input: {
          kind: 'FileUpload',
          spec: withDefaults('FileUpload', {
            label: text(o.label),
            accept: o.accept ?? [],
            multiple: o.multiple ?? false,
            // Phase 1962: an optional closure slot — a declarative upload omits it.
            ...(o.onSelect !== undefined ? { onSelect: o.onSelect } : {}),
            ...(o.disabled !== undefined ? { disabled: o.disabled } : {}),
            // Phase 1115 — both default `false`, so the shortest call is the
            // plain picker and each ingress route is asked for by name.
            dropTarget: o.dropTarget,
            acceptPaste: o.acceptPaste,
            // Phase 1116 / 1117 — ordinary optionals: absent is the pre-member
            // control in both cases, so the shortest call is unchanged.
            ...(o.capture !== undefined ? { capture: o.capture } : {}),
            ...(o.destination !== undefined ? { destination: o.destination } : {}),
            // Phase 1548 — the two declared ceilings, ordinary optionals on the
            // same terms: absent declares no ceiling, so the shortest call is
            // unchanged and encodes to the bytes it always did.
            ...(o.maxBytes !== undefined ? { maxBytes: o.maxBytes } : {}),
            ...(o.maxFiles !== undefined ? { maxFiles: o.maxFiles } : {}),
          }),
        },
      },
      defaults.accessibility.fileUpload,
    );
  },

  // ─── Visualisation ───────────────────────────────────────────────────────
  chart<TMsg>(o: ChartOptions<TMsg>): Node<TMsg> {
    return buildNode(
      o.id,
      {
        kind: 'Visualisation',
        visualisation: {
          kind: 'Chart',
          spec: withDefaults('Chart', {
            source: o.source,
            kind: o.kind ?? 'Line',
            xField: o.xField,
            yFields: o.yFields,
            stacked: o.stacked,
            ...(o.title !== undefined ? { title: text(o.title) } : {}),
            ...(o.onPointClick !== undefined ? { onPointClick: o.onPointClick } : {}),
            ...(o.valueFormat !== undefined ? { valueFormat: o.valueFormat } : {}),
            ...(o.xTitle !== undefined ? { xTitle: text(o.xTitle) } : {}),
            ...(o.yTitle !== undefined ? { yTitle: text(o.yTitle) } : {}),
            ...(o.subtitle !== undefined ? { subtitle: text(o.subtitle) } : {}),
            ...(o.legendPosition !== undefined ? { legendPosition: o.legendPosition } : {}),
            ...(o.dataLabels !== undefined ? { dataLabels: o.dataLabels } : {}),
            ...(o.xScale !== undefined ? { xScale: o.xScale } : {}),
            ...(o.annotations !== undefined ? { annotations: o.annotations } : {}),
            ...(o.yScale !== undefined ? { yScale: o.yScale } : {}),
            ...(o.curve !== undefined ? { curve: o.curve } : {}),
            ...(o.markers !== undefined ? { markers: o.markers } : {}),
            ...(o.innerRadius !== undefined ? { innerRadius: o.innerRadius } : {}),
            ...(o.centreLabel !== undefined ? { centreLabel: text(o.centreLabel) } : {}),
            ...(o.binEndField !== undefined ? { binEndField: o.binEndField } : {}),
            ...(o.outlierField !== undefined ? { outlierField: o.outlierField } : {}),
            ...(o.groupField !== undefined ? { groupField: o.groupField } : {}),
            regions: o.regions ?? [],
            ...(o.series2 !== undefined ? { series2: o.series2 } : {}),
            ...(o.stages !== undefined ? { stages: o.stages } : {}),
            ...(o.funnelBase !== undefined ? { funnelBase: o.funnelBase } : {}),
            ...(o.steps !== undefined ? { steps: o.steps } : {}),
            ...(o.moverThreshold !== undefined ? { moverThreshold: o.moverThreshold } : {}),
            ...(o.rowField !== undefined ? { rowField: o.rowField } : {}),
            ...(o.columnField !== undefined ? { columnField: o.columnField } : {}),
            ...(o.inertia !== undefined ? { inertia: o.inertia } : {}),
            orientation: o.orientation,
            ...(o.viewportStateKey !== undefined ? { viewportStateKey: o.viewportStateKey } : {}),
            ...(o.brushStateKey !== undefined ? { brushStateKey: o.brushStateKey } : {}),
            showNavigator: o.showNavigator,
            handles: o.handles,
          }),
        },
      },
      defaults.accessibility.chart,
    );
  },
  /** Phase 3129 — a line across a chart that a reader may drag between two values, resting at
   * `value`; the number is held under `stateKey`. */
  movableLine(
    label: TextInput,
    stateKey: string,
    between: readonly [number, number],
    value: number,
    step?: number,
  ): ChartHandle {
    return movable(label, stateKey, step, {
      kind: 'ReferenceLine',
      min: between[0],
      max: between[1],
      value,
    });
  },
  /** Phase 3129 — as `movableLine`, on a numeric x axis. */
  movableLineX(
    label: TextInput,
    stateKey: string,
    between: readonly [number, number],
    value: number,
    step?: number,
  ): ChartHandle {
    return movable(label, stateKey, step, {
      kind: 'ReferenceLineX',
      min: between[0],
      max: between[1],
      value,
    });
  },
  /** Phase 3129 — a marker a reader may drag between two dates or instants, resting `at` one;
   * the date is held under `stateKey` as text. A step is in days, or on an `Instant` axis in
   * seconds. */
  movableMarker(
    label: TextInput,
    stateKey: string,
    between: readonly [string, string],
    at: string,
    step?: number,
  ): ChartHandle {
    return movable(label, stateKey, step, {
      kind: 'EventMarker',
      at,
      min: between[0],
      max: between[1],
    });
  },
  /** Phase 3129 — one plotted value a reader may drag between two: the bar's cap, the line's
   * knot or the point of `series` at the x cell `x`. */
  movablePoint(
    label: TextInput,
    stateKey: string,
    between: readonly [number, number],
    series: string,
    x: string,
    step?: number,
  ): ChartHandle {
    return movable(label, stateKey, step, {
      kind: 'Point',
      min: between[0],
      max: between[1],
      series,
      x,
    });
  },
  table<TMsg>(o: TableOptions<TMsg>): Node<TMsg> {
    // Phase 393 — a static read-only table lowers into the `staticRows` mode of `Grid`
    // (one tabular kind); the renderer emits semantic <table> markup. `onRowClick` on the
    // retired TableSpec was host-only and is not carried (the mode is non-interactive). The
    // empty Static source encodes to {"$type":"Static","value":[]} under the fuaran#665
    // typed row-source encoding — byte-identical to the F# static grid's
    // `Binding.Static Seq.empty`.
    return buildNode(
      o.id,
      {
        kind: 'Visualisation',
        visualisation: {
          kind: 'Grid',
          spec: {
            source: { kind: 'Static', value: [] },
            columns: o.columns ?? [],
            ...(o.rowKeyField !== undefined ? { rowKeyField: o.rowKeyField } : {}),
            editable: false,
            reorderable: false,
            // Phase 1125 / 1473 — all three omit at `false`, so a table that
            // declares none is byte-identical to what it was before they existed.
            exportable: false,
            keepRowsTogether: false,
            repeatHeader: false,
            staticRows: {
              citations: o.citations ?? [],
              headers: o.headers.map(text),
              ...(o.rowAction !== undefined
                ? {
                    rowAction: o.rowAction.map((ra) => ({
                      action: ra.action,
                      label: text(ra.label),
                    })),
                  }
                : {}),
              rows: o.rows.map((row) => row.map(text)),
            },
          },
        },
      },
      defaults.accessibility.table,
    );
  },
  /**
   * Phase 2698 — the interactive DataGrid, beside `table`'s static one: a bound row
   * source, erased columns and the grid's declarative behaviours (sort, page, edit,
   * reorder, transfer, export, window, print breaks). Each optional member rides the
   * wire only when declared, so a grid naming none encodes the pre-member bytes.
   */
  dataGrid<TRow, TMsg>(o: DataGridOptions<TRow, TMsg>): Node<TMsg> {
    const rowKey = o.rowKey;
    const onRowClick = o.onRowClick;
    return buildNode(
      o.id,
      {
        kind: 'Visualisation',
        visualisation: {
          kind: 'Grid',
          spec: {
            source: eraseSource(o.source),
            columns: o.columns,
            ...(rowKey !== undefined ? { rowKey: (row: unknown) => rowKey(row as TRow) } : {}),
            ...(o.rowKeyField !== undefined ? { rowKeyField: o.rowKeyField } : {}),
            editable: o.editable ?? false,
            ...(o.editStateKey !== undefined ? { editStateKey: o.editStateKey } : {}),
            ...(o.editOpKey !== undefined ? { editOpKey: o.editOpKey } : {}),
            ...(o.sortStateKey !== undefined ? { sortStateKey: o.sortStateKey } : {}),
            ...(o.defaultSort !== undefined ? { defaultSort: o.defaultSort } : {}),
            ...(o.pageSize !== undefined ? { pageSize: o.pageSize } : {}),
            ...(o.pageStateKey !== undefined ? { pageStateKey: o.pageStateKey } : {}),
            // Phase 934 — declarative row reorder; absent means off, as `editable`.
            reorderable: o.reorderable ?? false,
            // Phase 1125 — the export declaration; absent means off. It writes
            // NOTHING, which is why it names no State key where every other
            // grid-behaviour member does.
            exportable: o.exportable ?? false,
            // Phase 1473 — the grid's two paged-medium declarations, on the
            // container pair's terms and separate from them because they name
            // boundaries INSIDE this element.
            keepRowsTogether: o.keepRowsTogether ?? false,
            repeatHeader: o.repeatHeader ?? false,
            // Phase 1123 — the two ends of one shared transfer key; each rides
            // only when declared.
            ...(o.transferOutKey !== undefined ? { transferOutKey: o.transferOutKey } : {}),
            ...(o.transferInKey !== undefined ? { transferInKey: o.transferInKey } : {}),
            // Phase 1892 — the row window and the declared total; each rides
            // only when declared.
            ...(o.windowStateKey !== undefined ? { windowStateKey: o.windowStateKey } : {}),
            ...(o.rowTotal !== undefined ? { rowTotal: numberBinding(o.rowTotal) } : {}),
            // Phase 3340 (D117) — hierarchical expandable multi-column treegrid fields.
            ...(o.parentKeyField !== undefined ? { parentKeyField: o.parentKeyField } : {}),
            ...(o.expandedStateKey !== undefined ? { expandedStateKey: o.expandedStateKey } : {}),
            ...(onRowClick !== undefined
              ? { onRowClick: (row: unknown) => onRowClick(row as TRow) }
              : {}),
          },
        },
      },
      defaults.accessibility.grid,
    );
  },
  map<TMsg>(o: MapOptions<TMsg>): Node<TMsg> {
    return buildNode(
      o.id,
      {
        kind: 'Visualisation',
        visualisation: {
          kind: 'Map',
          spec: {
            source: o.source,
            centreLatitude: o.centreLatitude ?? 0,
            centreLongitude: o.centreLongitude ?? 0,
            zoom: o.zoom ?? 4,
            ...(o.onMarkerClick !== undefined ? { onMarkerClick: o.onMarkerClick } : {}),
          },
        },
      },
      defaults.accessibility.map,
    );
  },
  /**
   * Typed grid. Erases the row-typed `GridSpecOf<TRow, TMsg>` author surface
   * into the tree-level `GridSpec<TMsg>` (row = `unknown`), mirroring the F#
   * `Fuaran.grid` `obj`-erasure: the columns erase, and the rest is
   * `fuaran.dataGrid`'s (Phase 2698), so the two builders spell one wire.
   */
  grid<TRow, TMsg>(o: GridOptions<TRow, TMsg>): Node<TMsg> {
    return fuaran.dataGrid<TRow, TMsg>({ ...o, columns: o.columns.map((c) => column.erase(c)) });
  },

  // ─── Custom / ErrorBoundary / Fragment ─────────────────────────────────
  custom<TMsg>(o: CustomOptions): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Custom',
      moduleId: o.moduleId,
      componentId: o.componentId,
      props: o.props ?? {},
      exposedNodeIds: o.exposedNodeIds ?? [],
      ...(o.contentHash !== undefined ? { contentHash: o.contentHash } : {}),
    });
  },
  errorBoundary<TMsg>(o: ErrorBoundaryOptions<TMsg>): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'ErrorBoundary',
      spec: { child: o.child, fallback: o.fallback },
    });
  },
  /** State-bound conditional child (Phase 392) — render one of several child
   * subtrees based on a reactive state key. See {@link SwitchOptions}. */
  switch<TMsg>(o: SwitchOptions<TMsg>): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'Switch',
      spec: {
        // Phase 768 — the spec selector is any Binding; the authoring surface
        // keeps the compact stateKey string and wraps it in the State form,
        // which the encoder collapses back to the `stateKey` wire spelling.
        on: { kind: 'State', key: o.stateKey, defaultValue: undefined as unknown as string },
        cases: o.cases.map((c) => ({ match: c.match, child: c.child })),
        default: o.default,
        // Phase 1122 — omitted when absent, so every pre-1122 switch is
        // byte-identical.
        ...(o.autoAdvanceMs !== undefined ? { autoAdvanceMs: o.autoAdvanceMs } : {}),
      },
    });
  },
  fragmentDecl<TMsg>(o: FragmentDeclOptions<TMsg>): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'FragmentDecl',
      spec: withDefaults('FragmentDecl', {
        name: fragmentId(o.name),
        body: o.body,
        holes: o.holes,
        effect: o.effect,
      }),
    });
  },
  fragmentRef<TMsg>(o: FragmentRefOptions<TMsg>): Node<TMsg> {
    return buildNode(o.id, {
      kind: 'FragmentRef',
      spec: { name: fragmentId(o.name), args: o.args ?? {} },
    });
  },
};

// ─── Internal grid-erasure helpers ───────────────────────────────────────────

const buildTabsSpec = <TMsg>(o: TabsOptions<TMsg>): TabsSpec<TMsg> =>
  withDefaults('Tabs', {
    orientation: o.orientation,
    children: o.children ?? [],
    activeIndex: o.activeIndex,
    // `onSelect` omitted by default (Phase 426): the write-back default — a
    // State/Filter-bound `activeIndex` gets the clicked index written back.
    ...(o.onSelect !== undefined ? { onSelect: o.onSelect } : {}),
    ...(o.tabHeaders !== undefined ? { tabHeaders: o.tabHeaders } : {}),
    ...(o.tabTags !== undefined ? { tabTags: o.tabTags } : {}),
    ...(o.activeTag !== undefined ? { activeTag: o.activeTag } : {}),
    ...(o.onSelectTag !== undefined ? { onSelectTag: o.onSelectTag } : {}),
  });

/**
 * Erase a typed row-sequence binding to a `Binding<readonly unknown[]>`.
 * `Binding<T>` is invariant in `T` (its `Local` case has `T` in input
 * positions), so the erasure is an explicit double cast — the renderer
 * recovers the row type at resolution time, exactly as the F# tier does.
 */
const eraseSource = <TRow>(source: Binding<readonly TRow[]>): Binding<readonly unknown[]> =>
  source as unknown as Binding<readonly unknown[]>;
