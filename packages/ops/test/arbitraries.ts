// ============================================================================
//  Phase 101 — fast-check arbitraries for the wire-format fuzzer (TS side).
//
//  Mirrors the F# FsCheck generators (fuaran-dotnet/src/Fuaran.UI.JsonDecode.Tests/
//  Generators.fs) so both conformant hosts fuzz the same generated tree-space.
//  Feeds the within-host idempotence property (idempotence.test.ts):
//
//      encode(decode(encode x)) === encode x        (WIRE_FORMAT.md §1)
//
//  Values stay in the round-trip-faithful AND cross-host-safe subspace:
//   - Binding.State defaults use the per-type placeholder (0 / '' / false) —
//     the value both hosts round-trip identically.
//   - Opaque-collection Static slots use non-empty collections (→ "<opaque>").
//   - LocalBinding.format is omitted (the decoder restores it absent).
//   - JsonValue payloads are primitives.
//   - Floats stay in the plain-decimal int53 range (no exponent notation), the
//     range where the .NET "R" and JS shortest-round-trip forms agree byte-for-
//     byte (WIRE_FORMAT §5) — so the SAME arbitraries feed the cross-host
//     parity harness. NaN / ±Infinity sentinels are cross-host-safe and kept.
// ============================================================================

import fc from 'fast-check';

import type {
  Accessibility,
  Action,
  AriaRole,
  Binding,
  CellFormat,
  ChartHandle,
  ChartRegion,
  ChartSeriesSpec,
  ChartYScale,
  ColumnErased,
  CellKindErased,
  DisplayKind,
  FilterSpec,
  FormField,
  InputKind,
  JsonValue,
  LayoutKind,
  LocalFlushTrigger,
  Node,
  NodeId,
  NodeKind,
  SelectOption,
  SemanticStyle,
  StateBehaviour,
  TextSource,
  VisKind,
} from '@fuaran-ui/schema';
import { apiEndpoint, fragmentId, iconSource, nodeId } from '@fuaran-ui/schema';
import type { StyleDelta, TreeOp } from '../src/treeOp.js';

type N = Node<unknown>;

const noopAction = (): Action<unknown> => ({ kind: 'Chain', actions: [] });

// ─── Primitives ──────────────────────────────────────────────────────────────

// Chars biased toward the JSON-escaping edges (quotes, backslash, slash,
// control chars → \uXXXX) plus a spread of non-ASCII that passes through.
const charArb: fc.Arbitrary<string> = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.constantFrom(...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJ0123456789 .,-_:'.split('')),
  },
  {
    weight: 2,
    arbitrary: fc.oneof(
      fc.constantFrom('"', '\\', '/'),
      fc.integer({ min: 0, max: 31 }).map((c) => String.fromCharCode(c)),
    ),
  },
  { weight: 1, arbitrary: fc.constantFrom('é', 'ü', 'ñ', '中', '日', '€', '£', '✓', 'λ') },
);

const strArb: fc.Arbitrary<string> = fc.array(charArb, { maxLength: 12 }).map((cs) => cs.join(''));
const nonEmptyStrArb: fc.Arbitrary<string> = fc
  .array(charArb, { minLength: 1, maxLength: 12 })
  .map((cs) => cs.join(''));

const nodeIdArb: fc.Arbitrary<NodeId> = nonEmptyStrArb.map(nodeId);

const boolArb = fc.boolean();
const intArb = fc.integer({ min: -100000, max: 100000 });

// Cross-host-safe floats: plain-decimal int53 range (no exponent notation)
// plus the NaN / ±Infinity sentinels.
const finiteFloatArb: fc.Arbitrary<number> = fc.oneof(
  { weight: 5, arbitrary: fc.integer({ min: -100000000, max: 100000000 }).map((i) => i / 100) },
  { weight: 2, arbitrary: fc.constantFrom(0, -0, 1, -1, 0.5, 100, 3.141592653589793) },
);
const floatArb: fc.Arbitrary<number> = fc.oneof(
  { weight: 7, arbitrary: finiteFloatArb },
  { weight: 1, arbitrary: fc.constantFrom(NaN, Infinity, -Infinity) },
);

const smallArr = <T>(arb: fc.Arbitrary<T>): fc.Arbitrary<T[]> => fc.array(arb, { maxLength: 3 });

// ─── Enums ─────────────────────────────────────────────────────────────────

const orientationArb = fc.constantFrom('Vertical', 'Horizontal') as fc.Arbitrary<
  'Vertical' | 'Horizontal'
>;
const toneArb = fc.constantFrom(
  'Default',
  'Subdued',
  'Brand',
  'Success',
  'Warning',
  'Critical',
  'Info',
);
const weightArb = fc.constantFrom('Compact', 'Standard', 'Spacious');
const emphasisArb = fc.constantFrom('Quiet', 'Normal', 'Loud');
// Phase 867 - both polarities, so the omitted-at-default encode leg AND the
// emitted `LowerIsBetter` leg are exercised by the generative round-trip.
const trendPolarityArb = fc.constantFrom('HigherIsBetter', 'LowerIsBetter');
// Phase 147 — vary role/voice so the generative round-trip exercises the
// optional-emit wire path (omitted at default, present otherwise).
const styleRoleArb = fc.constantFrom('None', 'Eyebrow', 'Data', 'Lede', 'Caption');
const fontVoiceArb = fc.constantFrom('Default', 'Display', 'Structural');
const appearanceArb = fc.constantFrom('Auto', 'Plain', 'Subtle', 'Outline', 'Solid');
const surfaceRoleArb = fc.constantFrom('Auto', 'Canvas', 'Region', 'Sunken', 'Chrome', 'Overlay');
const ariaRoleArb: fc.Arbitrary<AriaRole> = fc.oneof(
  fc.constantFrom(
    'button',
    'link',
    'dialog',
    'alert',
    'status',
    'banner',
    'navigation',
    'main',
    'form',
    'region',
    'heading',
    'progressbar',
    'tab',
    'tablist',
    'tabpanel',
  ),
  nonEmptyStrArb,
) as fc.Arbitrary<AriaRole>;
const liveRegionArb = fc.constantFrom('polite', 'assertive', 'off');

// ─── JsonValue (primitive subset) ────────────────────────────────────────────

const jsonValueArb: fc.Arbitrary<JsonValue> = fc.oneof(strArb, finiteFloatArb, boolArb);
const jsonValueMapArb: fc.Arbitrary<Record<string, JsonValue>> = fc
  .array(fc.tuple(nonEmptyStrArb, jsonValueArb), { maxLength: 3 })
  .map((pairs) => Object.fromEntries(pairs));

// ─── CellFormat / ColumnWidth ────────────────────────────────────────────────

const cellFormatArb: fc.Arbitrary<CellFormat> = fc.oneof(
  fc.constant({ kind: 'None' } as CellFormat),
  fc.option(intArb, { nil: undefined }).map((d) => ({ kind: 'Number', decimals: d }) as CellFormat),
  nonEmptyStrArb.map((code) => ({ kind: 'Currency', code }) as CellFormat),
  fc
    .option(intArb, { nil: undefined })
    .map((d) => ({ kind: 'Percent', decimals: d }) as CellFormat),
  intArb.map((digits) => ({ kind: 'SignificantDigits', digits }) as CellFormat),
  nonEmptyStrArb.map((format) => ({ kind: 'DateTime', format }) as CellFormat),
  fc.constant({ kind: 'Custom', format: () => '<custom>' } as CellFormat),
);

// Deterministic spread covering every CellFormat arm.
const allCellFormats: CellFormat[] = [
  { kind: 'None' },
  { kind: 'Number', decimals: 2 },
  { kind: 'Currency', code: 'GBP' },
  { kind: 'Percent' },
  { kind: 'SignificantDigits', digits: 3 },
  { kind: 'DateTime', format: 'yyyy-MM-dd' },
  { kind: 'Custom', format: () => '<custom>' },
];

// ─── Flush trigger ───────────────────────────────────────────────────────────

const flushTriggerArb: fc.Arbitrary<LocalFlushTrigger> = fc.oneof(
  fc.constant({ kind: 'OnBlur' } as LocalFlushTrigger),
  fc.constant({ kind: 'OnSubmit' } as LocalFlushTrigger),
  fc.constant({ kind: 'OnCommitAction' } as LocalFlushTrigger),
  fc
    .integer({ min: 0, max: 5000 })
    .map((ms) => ({ kind: 'OnDebounce', milliseconds: ms }) as LocalFlushTrigger),
);

// ─── Typed Binding arbitraries ───────────────────────────────────────────────
//
// Every arm. State uses the per-type placeholder default. Local uses a faithful
// Static initialFrom and omits `format`.

const bindingOf = <T>(staticArb: fc.Arbitrary<T>, placeholder: T): fc.Arbitrary<Binding<T>> =>
  fc.oneof(
    staticArb.map((value) => ({ kind: 'Static', value }) as Binding<T>),
    nonEmptyStrArb.map(
      (name) => ({ kind: 'Query', name, accessor: () => placeholder }) as Binding<T>,
    ),
    nonEmptyStrArb.map((name) => ({ kind: 'Filter', name }) as Binding<T>),
    nodeIdArb.map(
      (id) => ({ kind: 'Selection', nodeId: id, accessor: () => placeholder }) as Binding<T>,
    ),
    nonEmptyStrArb.map((key) => ({ kind: 'State', key, defaultValue: placeholder }) as Binding<T>),
    fc.constant({ kind: 'Computed', compute: () => placeholder } as Binding<T>),
    nonEmptyStrArb.map((key) => ({ kind: 'I18n', key }) as Binding<T>),
    fc.tuple(staticArb, flushTriggerArb).map(
      ([init, flushOn]) =>
        ({
          kind: 'Local',
          local: {
            initialFrom: { kind: 'Static', value: init },
            flushOn,
            onCommit: () => undefined,
            parse: (raw: string) => ({ ok: true, value: placeholder }),
          },
        }) as Binding<T>,
    ),
  );

const bindingNumArb = bindingOf<number>(floatArb, 0);
const bindingFiniteNumArb = bindingOf<number>(finiteFloatArb, 0);
const bindingStrArb = bindingOf<string>(strArb, '');
const bindingBoolArb = bindingOf<boolean>(boolArb, false);
const bindingIntArb = bindingOf<number>(intArb, 0);

// ─── TextSource / SelectOption ───────────────────────────────────────────────

// Phase 1661 — a `TextSource.I18n` argument bag. A `Static` argument carrying a
// value IS the literal wire form (it encodes bare); the two store-reading arms
// carry their own `$type` object. Drawing from both means a generated bag
// exercises each side of the discriminate-by-inspection codec, which is the only
// place a one-sided generator could hide a divergence.
const i18nArgMapArb: fc.Arbitrary<Record<string, Binding<JsonValue>>> = fc
  .array(
    fc.tuple(
      nonEmptyStrArb,
      fc.oneof(
        jsonValueArb.map((value) => ({ kind: 'Static', value }) as Binding<JsonValue>),
        // No declared default, which is what the decoder yields for
        // `{"$type":"State","key":k}` — so the generated shape is the decoded
        // one and the round-trip is byte-stable. The double cast is needed
        // because `defaultValue` is typed `T` and this arm carries none.
        nonEmptyStrArb.map(
          (key) =>
            ({
              kind: 'State',
              key,
              defaultValue: undefined,
              defaultDeclared: false,
            }) as unknown as Binding<JsonValue>,
        ),
        nonEmptyStrArb.map((name) => ({ kind: 'Filter', name }) as Binding<JsonValue>),
      ),
    ),
    { maxLength: 3 },
  )
  .map((pairs) => Object.fromEntries(pairs));

const textSourceArb: fc.Arbitrary<TextSource> = fc.oneof(
  strArb.map((value) => ({ kind: 'Literal', value }) as TextSource),
  bindingStrArb.map((binding) => ({ kind: 'Bound', binding }) as TextSource),
  fc
    .tuple(nonEmptyStrArb, i18nArgMapArb)
    .map(([key, args]) => ({ kind: 'I18n', key, args }) as TextSource),
);

const selectOptionArb: fc.Arbitrary<SelectOption> = fc.record({
  value: strArb,
  label: textSourceArb,
});

// Opaque-collection Static slots — non-empty so the box → "<opaque>".
const bindingSelectOptionsArb: fc.Arbitrary<Binding<readonly SelectOption[]>> = fc.oneof(
  fc
    .array(selectOptionArb, { minLength: 1, maxLength: 3 })
    .map((value) => ({ kind: 'Static', value }) as Binding<readonly SelectOption[]>),
  nonEmptyStrArb.map((name) => ({ kind: 'Filter', name }) as Binding<readonly SelectOption[]>),
);

const bindingStrOptArb: fc.Arbitrary<Binding<string | undefined>> = fc.oneof(
  strArb.map((value) => ({ kind: 'Static', value }) as Binding<string | undefined>),
  fc.constant({ kind: 'Static', value: undefined } as Binding<string | undefined>),
  nonEmptyStrArb.map((name) => ({ kind: 'Filter', name }) as Binding<string | undefined>),
);

// ─── Accessibility / style ───────────────────────────────────────────────────

const semanticStyleArb: fc.Arbitrary<SemanticStyle> = fc.record({
  tone: toneArb,
  weight: weightArb,
  emphasis: emphasisArb,
  role: styleRoleArb,
  voice: fontVoiceArb,
  appearance: appearanceArb,
  surface: surfaceRoleArb,
}) as fc.Arbitrary<SemanticStyle>;

// Phase 2291 — a `PatchStyle` delta: every member optional, at least one set
// (an empty delta is refused at decode, so it never round-trips).
const styleDeltaArb: fc.Arbitrary<StyleDelta> = fc
  .record(
    {
      appearance: appearanceArb,
      direction: fc.constantFrom('auto', 'ltr', 'rtl'),
      emphasis: emphasisArb,
      role: styleRoleArb,
      surface: surfaceRoleArb,
      tone: toneArb,
      voice: fontVoiceArb,
      weight: weightArb,
    },
    { requiredKeys: [] },
  )
  .filter((d) => Object.keys(d).length > 0) as fc.Arbitrary<StyleDelta>;

const accessibilityArb: fc.Arbitrary<Accessibility> = fc.record(
  {
    label: bindingStrArb,
    labelledBy: nodeIdArb,
    describedBy: nodeIdArb,
    role: ariaRoleArb,
    liveRegion: liveRegionArb as fc.Arbitrary<Accessibility['liveRegion']>,
    hidden: bindingBoolArb,
  },
  { requiredKeys: [] },
) as fc.Arbitrary<Accessibility>;

// ─── Display specs ───────────────────────────────────────────────────────────

const displayKindArb: fc.Arbitrary<DisplayKind> = fc.oneof(
  fc
    .record(
      {
        orientation: orientationArb,
        label: textSourceArb,
      },
      { requiredKeys: ['orientation'] },
    )
    .map((spec) => ({ kind: 'Divider', spec }) as DisplayKind),
  fc
    .record({
      level: fc.integer({ min: 1, max: 6 }),
      text: textSourceArb,
    })
    .map((spec) => ({ kind: 'Heading', spec }) as DisplayKind),
  textSourceArb.map((text) => ({ kind: 'Markdown', spec: { citations: [], text } }) as DisplayKind),
  fc
    .record(
      {
        label: textSourceArb,
        value: bindingNumArb,
        format: cellFormatArb,
        trend: bindingNumArb,
        trendFormat: cellFormatArb,
        trendPolarity: trendPolarityArb,
        comparisons: fc.constant([] as readonly never[]),
        icon: nonEmptyStrArb.map(iconSource),
        subtext: textSourceArb,
      },
      {
        requiredKeys: ['label', 'value', 'format', 'trendPolarity', 'comparisons'],
      },
    )
    .map((spec) => ({ kind: 'Metric', spec }) as DisplayKind),
  fc
    .record({
      label: textSourceArb,
    })
    .map((spec) => ({ kind: 'Badge', spec }) as DisplayKind),
  fc
    .array(finiteFloatArb, { minLength: 1, maxLength: 4 })
    .map(
      (value) =>
        ({ kind: 'Sparkline', spec: { source: { kind: 'Static', value } } }) as DisplayKind,
    ),
  fc
    .record(
      {
        heading: textSourceArb,
        body: textSourceArb,
        icon: nonEmptyStrArb.map(iconSource),
        dismissable: boolArb,
      },
      { requiredKeys: ['body', 'dismissable'] },
    )
    .map((spec) => ({ kind: 'Callout', spec }) as DisplayKind),
  fc
    .record(
      {
        fraction: bindingNumArb,
        label: textSourceArb,
        caveat: textSourceArb,
        indeterminate: boolArb,
      },
      { requiredKeys: ['fraction', 'indeterminate'] },
    )
    .map((spec) => ({ kind: 'Progress', spec }) as DisplayKind),
  fc
    .integer({ min: 0, max: 12 })
    .map((rows) => ({ kind: 'Skeleton', spec: { rows } }) as DisplayKind),
  fc
    .record(
      {
        label: textSourceArb,
        value: bindingNumArb,
        format: cellFormatArb,
        help: textSourceArb,
      },
      { requiredKeys: ['label', 'value', 'format'] },
    )
    .map((spec) => ({ kind: 'LabelValueRow', spec }) as DisplayKind),
);

// ─── Action ──────────────────────────────────────────────────────────────────

const actionArb: fc.Arbitrary<Action<unknown>> = fc.oneof(
  fc.constant({ kind: 'Dispatch', msg: '<msg>' } as Action<unknown>),
  nonEmptyStrArb.map(
    (ep) => ({ kind: 'Call', endpoint: apiEndpoint(ep), onResult: () => '<r>' }) as Action<unknown>,
  ),
  fc
    .tuple(nonEmptyStrArb, jsonValueArb)
    .map(([channel, payload]) => ({ kind: 'Notify', channel, payload }) as Action<unknown>),
  nonEmptyStrArb.map(
    (route) =>
      ({
        kind: 'Navigate',
        route: { kind: 'Literal', value: route },
        target: 'Self',
      }) as Action<unknown>,
  ),
  fc
    .tuple(nonEmptyStrArb, jsonValueArb)
    .map(([key, value]) => ({ kind: 'SetState', key, value }) as Action<unknown>),
  fc
    .tuple(nonEmptyStrArb, jsonValueArb)
    .map(([toolName, args]) => ({ kind: 'AiTool', toolName, args }) as Action<unknown>),
  nonEmptyStrArb.map((id) => ({ kind: 'CommitLocal', nodeId: id }) as Action<unknown>),
  // Phase 1126 — the payload is a `TextSource`, so the generator walks the whole
  // source vocabulary (Literal / Bound / I18n) rather than a bare string.
  textSourceArb.map((text) => ({ kind: 'WriteToClipboard', text }) as Action<unknown>),
  // Phase 1124 — the payload-free arm.
  fc.constant({ kind: 'Print' } as Action<unknown>),
  nonEmptyStrArb.map(
    (id) =>
      ({
        kind: 'ReadFileBody',
        file: { id },
        encoding: 'Base64',
        onRead: () => '<r>',
      }) as Action<unknown>,
  ),
  smallArr(nonEmptyStrArb).map(
    (routes) =>
      ({
        kind: 'Chain',
        actions: routes.map((route) => ({
          kind: 'Navigate',
          route: { kind: 'Literal', value: route },
          target: 'Self' as const,
        })),
      }) as Action<unknown>,
  ),
);

// Deterministic chain covering all ten Action arms — a form's onSubmit.
const allActionsChain: Action<unknown> = {
  kind: 'Chain',
  actions: [
    { kind: 'Dispatch', msg: '<msg>' },
    { kind: 'Call', endpoint: apiEndpoint('/api'), onResult: () => '<r>' },
    { kind: 'Notify', channel: 'ch', payload: 'p' },
    { kind: 'Navigate', route: { kind: 'Literal', value: '/route' }, target: 'Self' },
    { kind: 'SetState', key: 'k', value: 'v' },
    { kind: 'AiTool', toolName: 'tool', args: 'a' },
    { kind: 'Chain', actions: [] },
    { kind: 'CommitLocal', nodeId: 'node' },
    { kind: 'WriteToClipboard', text: { kind: 'Literal', value: 'text' } },
    // Phase 1124 — placed BESIDE a sibling deliberately: a bare `Print`
    // exercises the case, where a `Print` in a list exercises what a memberless
    // object can actually break.
    { kind: 'Print' },
    { kind: 'ReadFileBody', file: { id: 'file:0' }, encoding: 'Base64', onRead: () => '<r>' },
  ],
};

// ─── Input specs (containers emit every sub-arm) ─────────────────────────────

const formFieldsArb: fc.Arbitrary<readonly FormField<unknown>[]> = fc
  .record({
    label: textSourceArb,
    sText: bindingStrArb,
    sNum: bindingNumArb,
    sBool: bindingBoolArb,
    sOpts: bindingSelectOptionsArb,
    sVal: bindingStrOptArb,
    rows: fc.integer({ min: 1, max: 8 }),
    orientation: orientationArb,
    mn: fc.option(finiteFloatArb, { nil: undefined }),
    mx: fc.option(finiteFloatArb, { nil: undefined }),
    st: fc.option(finiteFloatArb, { nil: undefined }),
  })
  .map((r) => {
    const mk = (id: string, kind: FormField<unknown>['kind']): FormField<unknown> => ({
      id,
      label: r.label,
      kind,
      required: false,
    });
    const constraints = {
      ...(r.mn !== undefined ? { min: r.mn } : {}),
      ...(r.mx !== undefined ? { max: r.mx } : {}),
      ...(r.st !== undefined ? { step: r.st } : {}),
    };
    // Phase 864 — the declared-rule slot. Attached to two of the seven fields on
    // purpose: the fuzzer has to see BOTH a field carrying a rule and a field
    // carrying none, because `rule` is Optional rather than omit-default and the
    // byte-stability claim is about the absence as much as the presence. Both
    // shapes below are well-formed (the decoder refuses an empty rule and an
    // inverted length pair, so a generated defect would be a decode error rather
    // than a round-trip failure — those two live in the corpus reject family).
    const formatRule = { format: 'email' as const };
    const compareRule = {
      compare: {
        op: 'gte' as const,
        against: { kind: 'State' as const, key: 'f-text', defaultValue: undefined },
      },
      message: r.label,
    };
    return [
      mk('f-text', { kind: 'Text', value: r.sText, onChange: noopAction }),
      {
        ...mk('f-email', { kind: 'Text', value: r.sText, onChange: noopAction }),
        rule: formatRule,
      },
      {
        ...mk('f-compare', { kind: 'Text', value: r.sText, onChange: noopAction }),
        rule: compareRule,
      },
      mk('f-number', { kind: 'Number', value: r.sNum, onChange: noopAction }),
      mk('f-checkbox', { kind: 'Checkbox', value: r.sBool, onChange: noopAction }),
      mk('f-choice', { kind: 'Choice', options: r.sOpts, value: r.sVal, onChange: noopAction }),
      mk('f-textarea', { kind: 'TextArea', value: r.sText, onChange: noopAction, rows: r.rows }),
      mk('f-ranged', { kind: 'RangedNumber', value: r.sNum, onChange: noopAction, constraints }),
      mk('f-segmented', {
        kind: 'SegmentedChoice',
        options: r.sOpts,
        value: r.sVal,
        onChange: noopAction,
        orientation: r.orientation,
      }),
      // Phase 1121 — BOTH polarities of `allowFreeText`, because it omits at
      // `true` here and at `false` on `Combobox`: a generator carrying only one
      // would leave the byte-stability claim resting on the arm that omits.
      mk('f-tokens-open', {
        kind: 'Tokens',
        allowFreeText: true,
        value: { kind: 'Static', value: ['deu', 'fra'] },
        onChange: noopAction,
      }),
      mk('f-tokens-closed', {
        kind: 'Tokens',
        allowFreeText: false,
        value: { kind: 'Static', value: [] },
        suggestions: r.sOpts,
      }),
      // Phase 1130 — `allowHalf` in both states, and a FRACTIONAL value on the
      // whole-star control, which is the shape the float slot exists for.
      mk('f-rating', {
        kind: 'Rating',
        max: 5,
        allowHalf: false,
        value: { kind: 'Static', value: 4.3 },
        onChange: noopAction,
      }),
      mk('f-rating-half', {
        kind: 'Rating',
        max: 10,
        allowHalf: true,
        value: r.sNum,
      }),
      // Phase 1130 — UPPER-CASE hex, which is what pins that case is preserved
      // rather than normalised.
      mk('f-color', {
        kind: 'Color',
        value: { kind: 'Static', value: '#FFAA00' },
        onChange: noopAction,
      }),
    ];
  });

const filtersArb: fc.Arbitrary<readonly FilterSpec<unknown>[]> = fc
  .record({
    label: textSourceArb,
    sText: bindingStrArb,
    sOpts: bindingSelectOptionsArb,
    sVal: bindingStrOptArb,
    orientation: orientationArb,
  })
  .map((r) => {
    const mk = (name: string, field: FilterSpec<unknown>['field']): FilterSpec<unknown> => ({
      name,
      label: r.label,
      field,
    });
    return [
      // 0.2.0 filters-unification: chips carry FormFieldKind controls.
      // Cover closure + declarative shapes; `ft-auto` covers the auto
      // Filter(name) binding the minimal wire synthesizes; `ft-range-typed`
      // carries the authorable {min,max} static pair. Mirror of the F# gen.
      mk('ft-text', { kind: 'Text', value: r.sText, onChange: noopAction }),
      mk('ft-choice', { kind: 'Choice', options: r.sOpts, value: r.sVal, onChange: noopAction }),
      mk('ft-range', {
        kind: 'Range',
        value: { kind: 'Static', value: [0, 0] },
        onChange: noopAction,
      }),
      mk('ft-seg', {
        kind: 'SegmentedChoice',
        options: r.sOpts,
        value: r.sVal,
        onChange: noopAction,
        orientation: r.orientation,
      }),
      mk('ft-auto', { kind: 'Text', value: { kind: 'Filter', name: 'ft-auto' } }),
      mk('ft-text-decl', { kind: 'Text', value: { kind: 'Filter', name: 'q' } }),
      mk('ft-choice-decl', { kind: 'Choice', options: r.sOpts, value: r.sVal }),
      mk('ft-range-typed', { kind: 'Range', value: { kind: 'Static', value: [1, 9] } }),
      mk('ft-seg-decl', {
        kind: 'SegmentedChoice',
        options: r.sOpts,
        value: r.sVal,
        orientation: r.orientation,
      }),
    ];
  });

const inputKindArb: fc.Arbitrary<InputKind<unknown>> = fc.oneof(
  formFieldsArb.map(
    (fields) =>
      ({
        kind: 'Form',
        spec: {
          fields,
          onSubmit: allActionsChain,
          submitLabel: { kind: 'Literal', value: 'Save' },
        },
      }) as InputKind<unknown>,
  ),
  filtersArb.map((specs) => ({ kind: 'Filters', specs }) as InputKind<unknown>),
  fc
    .tuple(
      fc.constantFrom(0, 1, 2),
      textSourceArb,
      actionArb,
      fc.array(
        fc.record(
          {
            label: nonEmptyStrArb.map((s) => ({
              kind: 'Literal' as const,
              value: s.trim() === '' ? 'item' : s,
            })),
            action: actionArb,
            icon: nonEmptyStrArb.map((s) => iconSource(s.trim() === '' ? 'star' : s)),
            disabled: boolArb,
            tone: toneArb,
          },
          { requiredKeys: ['label', 'action'] },
        ),
        { minLength: 1, maxLength: 3 },
      ),
      fc.option(
        nonEmptyStrArb.map((s) => iconSource(s.trim() === '' ? 'star' : s)),
        { nil: undefined },
      ),
      fc.option(textSourceArb, { nil: undefined }),
      fc.option(bindingBoolArb, { nil: undefined }),
    )
    .map(([mode, label, onClick, menuItems, icon, tooltip, disabled]) => {
      const spec = {
        label,
        ...(mode !== 2 ? { onClick } : {}),
        ...(mode !== 0 ? { menu: menuItems } : {}),
        ...(icon !== undefined ? { icon } : {}),
        ...(tooltip !== undefined ? { tooltip } : {}),
        ...(disabled !== undefined ? { disabled } : {}),
      };
      return { kind: 'Button', spec } as InputKind<unknown>;
    }),
  fc
    // Phase 1115 — the two ingress gestures are generated, so the round-trip
    // property exercises the omit-at-`false` encoder arms in both states rather
    // than only the omitted one.
    .record(
      {
        label: textSourceArb,
        accept: smallArr(nonEmptyStrArb),
        multiple: boolArb,
        dropTarget: boolArb,
        acceptPaste: boolArb,
        // Phase 1548 — both ceilings optional and POSITIVE by construction. The
        // generator stays inside the wire's own rule deliberately: a non-positive
        // ceiling is a decode refusal, and this property exercises the round trip
        // of documents the wire admits. The refusal is pinned by the corpus's four
        // reject vectors, which is where a rule belongs.
        maxBytes: fc.integer({ min: 1, max: 1073741824 }),
        maxFiles: fc.integer({ min: 1, max: 64 }),
      },
      { requiredKeys: ['label', 'accept', 'multiple', 'dropTarget', 'acceptPaste'] },
    )
    .map(
      (r) => ({ kind: 'FileUpload', spec: { ...r, onSelect: noopAction } }) as InputKind<unknown>,
    ),
  fc
    .record(
      {
        label: textSourceArb,
        source: bindingSelectOptionsArb,
        value: bindingStrOptArb,
        placeholder: textSourceArb,
      },
      { requiredKeys: ['label', 'source', 'value'] },
    )
    .map(
      (spec) => ({ kind: 'Select', spec: { ...spec, onChange: noopAction } }) as InputKind<unknown>,
    ),
);

// ─── Visualisation specs ─────────────────────────────────────────────────────

const gridColumnsArb: fc.Arbitrary<readonly ColumnErased<unknown>[]> = textSourceArb.map(
  (btnLabel) => {
    const kinds: CellKindErased<unknown>[] = [
      { kind: 'Text' },
      { kind: 'Numeric' },
      { kind: 'Date' },
      { kind: 'Editable', onEdit: noopAction },
      { kind: 'Checkbox', get: () => false, onToggle: noopAction },
      { kind: 'Button', label: btnLabel, onClick: noopAction },
      { kind: 'ButtonGroup', buttons: [[btnLabel, noopAction]] },
      { kind: 'Link', href: () => '/href', label: () => ({ kind: 'Literal', value: 'link' }) },
      { kind: 'Pill', label: () => ({ kind: 'Literal', value: 'pill' }), tone: () => 'Brand' },
      // Phase 750 — the declarative pill. `defaultTone: 'Subdued'` is deliberately
      // NON-identity so the fuzz exercises the emitted `default` key; the identity case
      // (omitted) is covered by the corpus fixture's second TonedPill column.
      { kind: 'TonedPill', field: 'status', map: { Delayed: 'Warning' }, defaultTone: 'Subdued' },
      { kind: 'Progress', fraction: () => 0.5, label: () => ({ kind: 'Literal', value: 'p' }) },
      {
        kind: 'Custom',
        render: () => leafNode('cell-custom'),
      },
    ];
    return kinds.map((kind, i) => ({
      label: `col${i}`,
      value: () => ({ kind: 'Empty' }) as const,
      format: allCellFormats[i % allCellFormats.length] as CellFormat,
      kind,
      width: { kind: 'Auto' } as const,
    }));
  },
);

const chartSeriesArb: fc.Arbitrary<ChartSeriesSpec> = fc.record(
  {
    field: nonEmptyStrArb,
    label: textSourceArb,
    kind: fc.constantFrom('Bar' as const, 'Line' as const, 'Area' as const),
    axis: fc.constantFrom('Primary' as const, 'Secondary' as const),
    stackGroup: nonEmptyStrArb,
    interval: fc.record({ low: nonEmptyStrArb, high: nonEmptyStrArb }),
    role: fc.constantFrom('Actual' as const, 'Forecast' as const, 'Comparison' as const),
    factField: nonEmptyStrArb,
  },
  { requiredKeys: ['field'] },
);

const chartYScaleArb: fc.Arbitrary<ChartYScale> = fc.oneof(
  fc.constantFrom<ChartYScale>(
    { kind: 'IncludeZero' },
    { kind: 'FitData' },
    { kind: 'Log10' },
    { kind: 'Temporal' },
    { kind: 'Instant' },
  ),
  fc
    .constantFrom(0.5, 10, 1000)
    .map((linearThreshold) => ({ kind: 'SymLog' as const, linearThreshold })),
);

const handleEndArb = fc.constantFrom(-12.5, 0, 0.1, 40, 1e6);
const handleDateArb = fc.constantFrom('2026-01-05', '2026-03-01T09:30', '2026-03-01T09:30:15.250Z');

const chartHandleArb: fc.Arbitrary<ChartHandle> = fc.record(
  {
    label: textSourceArb,
    stateKey: nonEmptyStrArb,
    step: fc.constantFrom(0.5, 1, 900),
    moves: fc.oneof(
      fc.record({
        kind: fc.constantFrom('ReferenceLine' as const, 'ReferenceLineX' as const),
        max: handleEndArb,
        min: handleEndArb,
        value: handleEndArb,
      }),
      fc.record({
        kind: fc.constant('EventMarker' as const),
        at: handleDateArb,
        max: handleDateArb,
        min: handleDateArb,
      }),
      fc.record({
        kind: fc.constant('Point' as const),
        max: handleEndArb,
        min: handleEndArb,
        series: nonEmptyStrArb,
        x: nonEmptyStrArb,
      }),
    ),
  },
  { requiredKeys: ['label', 'stateKey', 'moves'] },
);

/** Phase 3131 — one region of a map. */
const chartRegionArb: fc.Arbitrary<ChartRegion> = fc.record(
  {
    key: nonEmptyStrArb,
    label: textSourceArb,
    outline: smallArr(smallArr(finiteFloatArb)),
    labelAt: fc.record({ x: finiteFloatArb, y: finiteFloatArb }),
  },
  { requiredKeys: ['key', 'outline'] },
);

const visKindArb: fc.Arbitrary<VisKind<unknown>> = fc.oneof(
  fc.record({ columns: gridColumnsArb, editable: boolArb }).map(
    (r) =>
      ({
        kind: 'Grid',
        spec: {
          source: { kind: 'Static', value: [] },
          rowKey: () => '<rk>',
          columns: r.columns,
          editable: r.editable,
          reorderable: false,
          exportable: false,
          keepRowsTogether: false,
          repeatHeader: false,
        },
      }) as VisKind<unknown>,
  ),
  fc
    .record(
      {
        kind: fc.constantFrom(
          'Line',
          'Bar',
          'Area',
          'Pie',
          'Scatter',
          'Heatmap',
          'Donut',
          'Histogram',
          'BoxPlot',
          'RangeBar',
          'Treemap',
          'Sankey',
          'Choropleth',
          'Fan',
          'NestedFunnel',
          'Dumbbell',
          'Waterfall',
          'Slope',
          'CorrespondenceMap',
        ),
        xField: nonEmptyStrArb,
        yFields: smallArr(nonEmptyStrArb),
        title: textSourceArb,
        stacked: boolArb,
        orientation: fc.constantFrom('Vertical', 'Horizontal'),
        facetField: nonEmptyStrArb,
        // Phase 3126 — a stated list, and what is read beside it.
        series: fc.array(chartSeriesArb, { minLength: 1, maxLength: 3 }),
        normalized: boolArb,
        y2Title: textSourceArb,
        y2Format: fc.constant({ kind: 'Percent' }),
        factField: nonEmptyStrArb,
        // Phase 3127 — the value scales, the lines' curve and markers, a donut's hole
        // and a histogram's bin end.
        yScale: chartYScaleArb,
        y2Scale: chartYScaleArb,
        curve: fc.constantFrom('linear' as const, 'step' as const, 'monotoneCubic' as const),
        markers: boolArb,
        innerRadius: fc.constantFrom(0.4, 0.62),
        centreLabel: textSourceArb,
        binEndField: nonEmptyStrArb,
        outlierField: nonEmptyStrArb,
        groupField: nonEmptyStrArb,
        // Phase 3128 — where a reader's window and selection are held.
        viewportStateKey: nonEmptyStrArb,
        brushStateKey: nonEmptyStrArb,
        showNavigator: boolArb,
        // Phase 3129 — the values a reader drags.
        handles: smallArr(chartHandleArb),
        // Phase 3131 — the regions a map colours.
        regions: smallArr(chartRegionArb),
        // Phase 2656 — statistical and comparison chart members.
        series2: nonEmptyStrArb,
        stages: smallArr(nonEmptyStrArb),
        funnelBase: fc.constantFrom('Reach' as const, 'Conversion' as const),
        steps: smallArr(
          fc.record({
            key: nonEmptyStrArb,
            kind: fc.constantFrom(
              'Start' as const,
              'Delta' as const,
              'Subtotal' as const,
              'Total' as const,
            ),
          }),
        ),
        moverThreshold: fc.constantFrom(0, 2.5, 10),
        rowField: nonEmptyStrArb,
        columnField: nonEmptyStrArb,
        inertia: fc.constant([0.62, 0.24]),
        exportable: boolArb,
      },
      {
        requiredKeys: [
          'kind',
          'xField',
          'yFields',
          'stacked',
          'orientation',
          'normalized',
          'markers',
          'handles',
          'regions',
          'exportable',
        ],
      },
    )
    .map(
      (spec) =>
        ({
          kind: 'Chart',
          spec: { ...spec, source: { kind: 'Static', value: [] } },
        }) as VisKind<unknown>,
    ),
  // Phase 393 — `Table` is retired; a static read-only table is the `staticRows` mode of Grid.
  fc.record({ headers: smallArr(textSourceArb), rows: smallArr(smallArr(textSourceArb)) }).map(
    (sr) =>
      ({
        kind: 'Grid',
        spec: {
          source: { kind: 'Static', value: [] },
          columns: [],
          editable: false,
          reorderable: false,
          exportable: false,
          keepRowsTogether: false,
          repeatHeader: false,
          staticRows: { citations: [], ...sr },
        },
      }) as VisKind<unknown>,
  ),
  fc
    .record({
      centreLatitude: finiteFloatArb,
      centreLongitude: finiteFloatArb,
      zoom: fc.integer({ min: 0, max: 20 }),
    })
    .map(
      (spec) =>
        ({
          kind: 'Map',
          spec: { ...spec, source: { kind: 'Static', value: [] } },
        }) as VisKind<unknown>,
    ),
);

// ─── Custom / fragments ──────────────────────────────────────────────────────

const customArb: fc.Arbitrary<NodeKind<unknown>> = fc
  .record(
    {
      moduleId: nonEmptyStrArb,
      componentId: nonEmptyStrArb,
      props: jsonValueMapArb,
      contentHash: fc.record({
        algorithm: fc.constant('SHA256'),
        hash: nonEmptyStrArb,
        strictness: fc.constantFrom('StrictReplay', 'AdvisoryWarning'),
      }),
      exposedNodeIds: smallArr(nodeIdArb),
    },
    { requiredKeys: ['moduleId', 'componentId', 'props', 'exposedNodeIds'] },
  )
  .map((r) => ({ kind: 'Custom', ...r }) as NodeKind<unknown>);

// ─── Node recursion ──────────────────────────────────────────────────────────

function leafNode(id: string): N {
  return {
    id: nodeId(id),
    kind: {
      kind: 'Display',
      display: { kind: 'Markdown', spec: { citations: [], text: { kind: 'Literal', value: 'x' } } },
    },
    state: {},
    style: { tone: 'Default', weight: 'Standard', emphasis: 'Normal' },
  };
}

function childrenArb(depth: number): fc.Arbitrary<readonly N[]> {
  return fc.array(nodeArb(depth), { maxLength: 3 });
}

function layoutKindArb(depth: number): fc.Arbitrary<LayoutKind<unknown>> {
  const kids = childrenArb(depth - 1);
  return fc.oneof(
    // Phase 390 — the unified Box container, covering the four canonical corners
    // the retired kinds occupied: Auto/Dashboard, Flex/Group (Stack),
    // Grid/Group (GridLayout), Flex/Card (Card).
    kids.map(
      (children) =>
        ({
          kind: 'Box',
          spec: {
            layout: { kind: 'Auto' },
            role: 'Section',
            keepTogether: false,
            breakBefore: false,
            keyBindings: [],
            children,
          },
        }) as LayoutKind<unknown>,
    ),
    fc.tuple(orientationArb, kids, boolArb).map(
      ([direction, children, wrap]) =>
        ({
          kind: 'Box',
          spec: {
            layout: { kind: 'Flex', direction, wrap },
            role: 'Group',
            keepTogether: false,
            breakBefore: false,
            keyBindings: [],
            children,
          },
        }) as LayoutKind<unknown>,
    ),
    fc
      .record(
        { cols: fc.integer({ min: 1, max: 12 }), children: kids, templateColumns: nonEmptyStrArb },
        { requiredKeys: ['cols', 'children'] },
      )
      .map(
        ({ cols, children, templateColumns }) =>
          ({
            kind: 'Box',
            spec: {
              layout: { kind: 'Grid', cols, ...(templateColumns ? { templateColumns } : {}) },
              role: 'Group',
              keepTogether: false,
              breakBefore: false,
              keyBindings: [],
              children,
            },
          }) as LayoutKind<unknown>,
      ),
    fc
      .record(
        {
          heading: textSourceArb,
          children: kids,
          role: fc.constantFrom(
            'Group',
            'Section',
            'Main',
            'Navigation',
            'Aside',
            'Header',
            'Footer',
          ),
        },
        { requiredKeys: ['children', 'role'] },
      )
      .map(
        ({ heading, children, role }) =>
          ({
            kind: 'Box',
            spec: {
              layout: { kind: 'Flex', direction: 'Vertical', wrap: false },
              role,
              keepTogether: false,
              breakBefore: false,
              keyBindings: [],
              ...(heading !== undefined ? { heading } : {}),
              children,
            },
          }) as LayoutKind<unknown>,
      ),
    fc
      .tuple(
        finiteFloatArb,
        kids,
        fc.option(fc.constant('split.weight'), { nil: undefined }),
        fc.option(fc.constant('split.collapsed'), { nil: undefined }),
        fc.boolean(),
      )
      .map(
        ([weight, children, weightStateKey, collapsedStateKey, withBounds]) =>
          ({
            kind: 'SplitPanel',
            spec: {
              weight,
              children,
              ...(weightStateKey !== undefined ? { weightStateKey } : {}),
              ...(collapsedStateKey !== undefined ? { collapsedStateKey } : {}),
              ...(withBounds ? { minWeight: 0.2, maxWeight: 0.8 } : {}),
            },
          }) as LayoutKind<unknown>,
      ),
    fc.tuple(orientationArb, kids, bindingIntArb).map(
      ([orientation, children, activeIndex]) =>
        ({
          kind: 'Tabs',
          spec: { orientation, children, activeIndex, onSelect: noopAction },
        }) as LayoutKind<unknown>,
    ),
    fc.tuple(bindingIntArb, kids).map(
      ([activeStep, children]) =>
        ({
          kind: 'Stepper',
          spec: { activeStep, children, onSelect: noopAction },
        }) as LayoutKind<unknown>,
    ),
    fc
      .record({ heading: textSourceArb, children: kids }, { requiredKeys: ['children'] })
      .map((spec) => ({ kind: 'SummaryList', spec }) as LayoutKind<unknown>),
    fc.tuple(textSourceArb, bindingBoolArb, kids, boolArb).map(
      ([heading, open, children, defaultOpen]) =>
        ({
          kind: 'Disclosure',
          spec: { heading, open, onToggle: noopAction, children, defaultOpen },
        }) as LayoutKind<unknown>,
    ),
  );
}

function nodeKindArb(depth: number): fc.Arbitrary<NodeKind<unknown>> {
  const leaves: fc.Arbitrary<NodeKind<unknown>>[] = [
    displayKindArb.map((display) => ({ kind: 'Display', display }) as NodeKind<unknown>),
    inputKindArb.map((input) => ({ kind: 'Input', input }) as NodeKind<unknown>),
    visKindArb.map(
      (visualisation) => ({ kind: 'Visualisation', visualisation }) as NodeKind<unknown>,
    ),
    customArb,
    nonEmptyStrArb.map(
      (name) =>
        ({ kind: 'FragmentRef', spec: { name: fragmentId(name), args: {} } }) as NodeKind<unknown>,
    ),
  ];
  if (depth <= 0) return fc.oneof(...leaves);
  const branches: fc.Arbitrary<NodeKind<unknown>>[] = [
    layoutKindArb(depth).map((layout) => ({ kind: 'Layout', layout }) as NodeKind<unknown>),
    fc
      .tuple(nodeArb(depth - 1), nodeArb(depth - 1))
      .map(
        ([child, fallback]) =>
          ({ kind: 'ErrorBoundary', spec: { child, fallback } }) as NodeKind<unknown>,
      ),
    fc.tuple(nonEmptyStrArb, nodeArb(depth - 1)).map(
      ([name, body]) =>
        ({
          kind: 'FragmentDecl',
          spec: {
            name: fragmentId(name),
            body,
            holes: [],
            effect: { hostEffect: 'Pure', determinism: 'Deterministic' },
          },
        }) as NodeKind<unknown>,
    ),
  ];
  return fc.oneof(...leaves, ...branches);
}

function stateBehaviourArb(depth: number): fc.Arbitrary<StateBehaviour<unknown>> {
  const errNode = leafNode('err');
  if (depth <= 0) {
    return boolArb.map((onErr) => (onErr ? { onError: () => errNode } : {}));
  }
  return fc
    .tuple(
      fc.option(nodeArb(depth - 1), { nil: undefined }),
      fc.option(nodeArb(depth - 1), { nil: undefined }),
      boolArb,
    )
    .map(([onLoading, onEmpty, onErr]) => ({
      ...(onLoading !== undefined ? { onLoading } : {}),
      ...(onEmpty !== undefined ? { onEmpty } : {}),
      ...(onErr ? { onError: () => errNode } : {}),
    }));
}

function nodeArb(depth: number): fc.Arbitrary<N> {
  return fc
    .record(
      {
        id: nodeIdArb,
        kind: nodeKindArb(depth),
        state: stateBehaviourArb(depth),
        style: semanticStyleArb,
        accessibility: accessibilityArb,
      },
      { requiredKeys: ['id', 'kind', 'state', 'style'] },
    )
    .map((r) => r as N);
}

/** Top-level Node arbitrary — depth capped at 4. */
export const arbNode: fc.Arbitrary<N> = nodeArb(4);

// ─── TreeOp ──────────────────────────────────────────────────────────────────

function opArbAt(depth: number): fc.Arbitrary<TreeOp<unknown>> {
  const nonBatch: fc.Arbitrary<TreeOp<unknown>>[] = [
    fc
      .tuple(nodeIdArb, nodeKindArb(2))
      .map(([target, newKind]) => ({ kind: 'EditNode', target, newKind }) as TreeOp<unknown>),
    fc
      .tuple(nodeIdArb, nonEmptyStrArb, jsonValueArb)
      .map(
        ([target, path, value]) => ({ kind: 'UpdateProp', target, path, value }) as TreeOp<unknown>,
      ),
    fc
      .tuple(nodeIdArb, nonEmptyStrArb, bindingFiniteNumArb)
      .map(
        ([target, slot, binding]) =>
          ({ kind: 'ReplaceBinding', target, slot, binding }) as TreeOp<unknown>,
      ),
    fc
      .tuple(nodeIdArb, semanticStyleArb)
      .map(([target, style]) => ({ kind: 'UpdateStyle', target, style }) as TreeOp<unknown>),
    fc
      .tuple(nodeIdArb, styleDeltaArb)
      .map(([target, style]) => ({ kind: 'PatchStyle', target, style }) as TreeOp<unknown>),
    fc
      .tuple(nodeIdArb, stateBehaviourArb(1))
      .map(([target, state]) => ({ kind: 'UpdateState', target, state }) as TreeOp<unknown>),
    fc
      .tuple(nodeIdArb, accessibilityArb)
      .map(
        ([target, accessibility]) =>
          ({ kind: 'UpdateAccessibility', target, accessibility }) as TreeOp<unknown>,
      ),
    fc.tuple(nodeIdArb, fc.option(textSourceArb, { nil: undefined })).map(
      ([target, tooltip]) =>
        ({
          kind: 'UpdateTooltip',
          target,
          ...(tooltip !== undefined ? { tooltip } : {}),
        }) as TreeOp<unknown>,
    ),
    fc
      .tuple(nodeIdArb, fc.string({ maxLength: 32 }))
      .map(([target, delta]) => ({ kind: 'AppendText', target, delta }) as TreeOp<unknown>),
    fc
      .tuple(nodeIdArb, nodeArb(2))
      .map(([parentId, child]) => ({ kind: 'InsertChild', parentId, child }) as TreeOp<unknown>),
    nodeIdArb.map((target) => ({ kind: 'RemoveNode', target }) as TreeOp<unknown>),
    fc
      .tuple(nodeIdArb, nodeIdArb)
      .map(
        ([target, newParentId]) => ({ kind: 'MoveNode', target, newParentId }) as TreeOp<unknown>,
      ),
    fc
      .tuple(nodeIdArb, smallArr(nodeIdArb))
      .map(
        ([parentId, newOrder]) =>
          ({ kind: 'ReorderChildren', parentId, newOrder }) as TreeOp<unknown>,
      ),
  ];
  if (depth <= 0) return fc.oneof(...nonBatch);
  return fc.oneof(
    ...nonBatch,
    fc
      .array(opArbAt(depth - 1), { maxLength: 3 })
      .map((ops) => ({ kind: 'Batch', ops }) as TreeOp<unknown>),
  );
}

export const arbOp: fc.Arbitrary<TreeOp<unknown>> = opArbAt(2);
