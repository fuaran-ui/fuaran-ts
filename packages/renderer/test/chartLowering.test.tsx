// ============================================================================
//  @fuaran-ui/renderer — Chart first-party lowering (Phase 534 tail).
//
//  A `Chart` node whose data source resolves to embedded rows lowers to a
//  canonical `Drawing` subtree via `@fuaran-ui/charts` and renders as real
//  first-party inline SVG — NOT the client-hydration placeholder. This closes
//  the TS renderer's asymmetry with the Python host, whose `render.py` `_chart`
//  arm already lowers (see fuaran-py `test_headless_chart_renders_real_inline_svg`).
//  Only Bar/Line lower; other kinds + unresolved sources keep the placeholder.
// ============================================================================

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import type { ChartHandle, ChartSpec, ColumnSchema, Node } from '@fuaran-ui/schema';
import { defaults, nodeId } from '@fuaran-ui/schema';

import { decodeNode } from '@fuaran-ui/ops';

import { FuaranRenderer, chartLowerSpecOf } from '../src/index.js';

// A Chart node carrying its data inline as a resolved `Static` source — the
// shape the renderer lowers (mirrors the Python test's directly-built model,
// since the `<opaque>` wire sentinel never carries real rows through decode).
const chartNode = (
  kind: 'Bar' | 'Line' | 'Heatmap',
  rows: readonly Record<string, unknown>[],
): Node<never> => ({
  id: nodeId('chart-demo'),
  kind: {
    kind: 'Visualisation',
    visualisation: {
      kind: 'Chart',
      spec: {
        source: { kind: 'Static', value: rows },
        kind,
        xField: 'quarter',
        yFields: ['revenue'],
        title: { kind: 'Literal', value: 'Revenue by quarter' },
        stacked: false,
        orientation: 'Vertical',
        normalized: false,
        markers: false,
        showNavigator: false,
        handles: [],
        regions: [],
        exportable: false,
      },
    },
  },
  state: defaults.stateBehaviour<never>(),
  style: defaults.style,
});

const revenueRows = [
  { quarter: 'Q1', revenue: 120 },
  { quarter: 'Q2', revenue: 150 },
];

describe('Chart first-party lowering (Phase 534 tail)', () => {
  it('renders a Bar chart with resolved rows as lowered inline SVG, not a placeholder', () => {
    const html = renderToStaticMarkup(<FuaranRenderer tree={chartNode('Bar', revenueRows)} />);
    expect(html).toContain('<svg');
    expect(html).toContain('fuaran-drawing');
    // The literal title folded into the drawing's a11y <title>.
    expect(html).toContain('Revenue by quarter');
    // A series bar rectangle from the geometry (palette index 0) made it in.
    expect(html).toContain('#1a86ac');
    // Not the adapter-less fallback.
    expect(html).not.toContain('fuaran-chart-placeholder');
  });

  it('renders a Line chart with resolved rows as lowered inline SVG', () => {
    const html = renderToStaticMarkup(<FuaranRenderer tree={chartNode('Line', revenueRows)} />);
    expect(html).toContain('<svg');
    expect(html).toContain('fuaran-drawing');
    expect(html).not.toContain('fuaran-chart-placeholder');
  });

  it('lowers a Heatmap first-party too — no kind keeps the placeholder (Phase 2655)', () => {
    // Phase 636/637/638 lowered Area / Scatter / Pie; Phase 2655 gave Heatmap,
    // the last placeholder kind, its cell-grid arm.
    const html = renderToStaticMarkup(<FuaranRenderer tree={chartNode('Heatmap', revenueRows)} />);
    expect(html).toContain('<svg');
    expect(html).not.toContain('fuaran-chart-placeholder');
  });

  it('keeps the placeholder when the source resolves to no rows', () => {
    const html = renderToStaticMarkup(<FuaranRenderer tree={chartNode('Bar', [])} />);
    expect(html).toContain('fuaran-chart-placeholder');
    expect(html).not.toContain('<svg');
  });
});

// ============================================================================
//  The node → lowering BRIDGE, field by field.
//
//  Every semantic field `ChartSpec` declares has to reach the lowering, or the
//  picture silently contradicts the tree. The whole class survived five phases
//  (876 / 878 / 880 / 881 / 882 — seven fields, since 878 landed three)
//  precisely because nothing asserted the bridge:
//  the fields decoded, the wire round-tripped, the summary described the
//  reduced spec it was handed — and the chart drew the wrong thing.
//
//  Two guards, because either alone is escapable:
//    1. a COMPILE-TIME disposition map over `keyof ChartSpec`, so a newly
//       declared field cannot be added to the wire type without someone
//       writing down whether it crosses (a missing key fails `pnpm typecheck`);
//    2. a RUNTIME per-field assertion that setting the field changes both the
//       projected lower spec and the rendered picture, so "declared threaded"
//       and "actually threaded" cannot diverge.
// ============================================================================

/**
 * What each `ChartSpec` field is, as far as the lowering bridge is concerned.
 * Typed as a total record over `keyof ChartSpec`, so adding a field to the wire
 * type breaks this file until its disposition is stated.
 */
type BridgeDisposition =
  // Crosses as-is (an enum or a structural format record).
  | 'threaded'
  // A `TextSource` field: crosses UNRESOLVED, whichever arm it carries — the
  // Phase 1143 text contract (see `src/chartLowerSpec.ts`).
  | 'threaded-text-source'
  // Not a lowering input: a host concern (the data source, an event handler).
  | 'not-a-lowering-input';

const BRIDGE_DISPOSITIONS: Record<keyof ChartSpec<never>, BridgeDisposition> = {
  source: 'not-a-lowering-input',
  onPointClick: 'not-a-lowering-input',
  // Phase 2768 — the export declaration is the renderer's control, never the
  // lowering's: the drawing is the same whether or not the reader may take it.
  exportable: 'not-a-lowering-input',
  kind: 'threaded',
  xField: 'threaded',
  yFields: 'threaded',
  stacked: 'threaded',
  title: 'threaded-text-source',
  xTitle: 'threaded-text-source',
  yTitle: 'threaded-text-source',
  subtitle: 'threaded-text-source',
  valueFormat: 'threaded',
  legendPosition: 'threaded',
  dataLabels: 'threaded',
  xScale: 'threaded',
  // Phase 1490 — the data-addressed annotations. `threaded` rather than a fifth
  // disposition: the list crosses as-is, and the `TextSource` inside each
  // member's `label` rides the same carry-unresolved rule the four
  // `threaded-text-source` fields do — the bridge does not reach into it, and
  // the lowering's fit gate is confined to the `Literal` arm precisely so it
  // never has to.
  annotations: 'threaded',
  // Phase 2655 — a heatmap's declared colour scale crosses as-is.
  scale: 'threaded',
  // Phase 2809 — the withheld flag column crosses as-is.
  withheldField: 'threaded',
  // Phase 2654 — the mark channels cross as declared.
  interval: 'threaded',
  sizeField: 'threaded',
  sortBy: 'threaded',
  pathField: 'threaded',
  orientation: 'threaded',
  facetField: 'threaded',
  // Phase 3126 — the series stated one by one cross as declared, a series' label
  // unresolved as an annotation's is.
  series: 'threaded',
  normalized: 'threaded',
  y2Title: 'threaded-text-source',
  y2Format: 'threaded',
  factField: 'threaded',
  // Phase 3127 — the scales, the curve, the markers, a donut's hole and a bin's end.
  yScale: 'threaded',
  y2Scale: 'threaded',
  curve: 'threaded',
  markers: 'threaded',
  innerRadius: 'threaded',
  centreLabel: 'threaded-text-source',
  binEndField: 'threaded',
  // Phase 3128 — read by the renderer, which turns the state under them into the view it
  // asks the lowering for.
  viewportStateKey: 'not-a-lowering-input',
  brushStateKey: 'not-a-lowering-input',
  showNavigator: 'not-a-lowering-input',
  // Phase 3130 — a box plot's outliers and a treemap's groups cross as declared.
  outlierField: 'threaded',
  groupField: 'threaded',
  // Phase 3131 — a map's regions cross as declared.
  regions: 'threaded',
  // Phase 2656 (D106) — six statistical and comparison chart kinds cross as declared.
  series2: 'threaded',
  stages: 'threaded',
  funnelBase: 'threaded',
  steps: 'threaded',
  moverThreshold: 'threaded',
  rowField: 'threaded',
  columnField: 'threaded',
  inertia: 'threaded',
  // Phase 3129 — the values a reader drags cross as declared, a label unresolved as an
  // annotation's is, with the two keys above, which no handle may take.
  handles: 'threaded',
};

const target: ChartHandle = {
  label: { kind: 'Literal', value: 'Target' },
  stateKey: 'target',
  moves: { kind: 'ReferenceLine', min: 0, max: 20000000, value: 10000000 },
};

const currencyRows = [
  { quarter: 'Q1', revenue: 12500000, cost: 8100000 },
  { quarter: 'Q2', revenue: 15200000, cost: 9400000 },
];

const temporalRows = [
  { day: '2026-01-05', sessions: 1200 },
  { day: '2026-01-26', sessions: 1580 },
];

const baseSpec: ChartSpec<never> = {
  source: { kind: 'Static', value: currencyRows },
  kind: 'Bar',
  xField: 'quarter',
  yFields: ['revenue', 'cost'],
  stacked: false,
  orientation: 'Vertical',
  normalized: false,
  markers: false,
  showNavigator: false,
  handles: [],
  regions: [],
  exportable: false,
};

const nodeOf = (spec: ChartSpec<never>): Node<never> => ({
  id: nodeId('chart-bridge'),
  kind: { kind: 'Visualisation', visualisation: { kind: 'Chart', spec } },
  state: defaults.stateBehaviour<never>(),
  style: defaults.style,
});

// The drawing alone: these tests read what the picture carries, and the chart's
// data table (Phase 2804, on by default) states the values the picture may not.
const renderSpec = (spec: ChartSpec<never>): string =>
  renderToStaticMarkup(<FuaranRenderer tree={nodeOf(spec)} chartTable="Off" />);

const onTwoAxes = [
  { field: 'revenue' },
  { field: 'cost', kind: 'Line', axis: 'Secondary' },
] as const;

/** One case per declared, lowering-bound field: the spec override that sets it,
 * and the key it must appear under in the projected `ChartLowerSpec`. */
const REGIONS = [{ key: 'Q1', outline: [[0, 0, 4, 0, 4, 3, 0, 3]] }];

const fieldCases: ReadonlyArray<
  readonly [keyof ChartSpec<never>, Partial<ChartSpec<never>>, unknown]
> = [
  [
    'title',
    { title: { kind: 'Literal', value: 'Revenue by quarter' } },
    { kind: 'Literal', value: 'Revenue by quarter' },
  ],
  [
    'xTitle',
    { xTitle: { kind: 'Literal', value: 'Trading quarter' } },
    { kind: 'Literal', value: 'Trading quarter' },
  ],
  [
    'yTitle',
    { yTitle: { kind: 'Literal', value: 'Money in' } },
    { kind: 'Literal', value: 'Money in' },
  ],
  [
    'subtitle',
    { subtitle: { kind: 'Literal', value: 'Millions of £' } },
    { kind: 'Literal', value: 'Millions of £' },
  ],
  [
    'valueFormat',
    { valueFormat: { kind: 'Currency', isoCode: 'GBP' } },
    { kind: 'Currency', isoCode: 'GBP' },
  ],
  ['legendPosition', { legendPosition: 'Bottom' }, 'Bottom'],
  ['dataLabels', { dataLabels: 'Ends' }, 'Ends'],
  ['xScale', { xScale: 'Temporal' }, 'Temporal'],
  [
    // Phase 1490 — one labelled reference line. A LABELLED one deliberately: an
    // unlabelled line changes the picture too, but a label is the half that has
    // to survive the bridge unresolved, and the "visibly changes the rendered
    // picture" leg below is the assertion that would catch a bridge dropping it.
    'annotations',
    {
      annotations: [
        { kind: 'ReferenceLine', value: 14000000, label: { kind: 'Literal', value: 'Target' } },
      ],
    },
    [{ kind: 'ReferenceLine', value: 14000000, label: { kind: 'Literal', value: 'Target' } }],
  ],
  [
    // Phase 2655 — a scale is read by a Heatmap alone, so the case declares one:
    // the picture leg below is then trivially met by the kind, and the dedicated
    // Heatmap assertion further down is the one that pins the scale itself.
    'scale',
    {
      kind: 'Heatmap',
      yFields: ['cost', 'revenue'],
      scale: { kind: 'Diverging', midpoint: 14000000 },
    },
    { kind: 'Diverging', midpoint: 14000000 },
  ],
  [
    // Phase 2809 — the flag column names rows, so the case carries one withheld
    // row: its bars become placeholders, which is the picture leg below.
    'withheldField',
    {
      source: {
        kind: 'Static',
        value: [
          { ...currencyRows[0]!, suppressed: false },
          { ...currencyRows[1]!, suppressed: true },
        ],
      },
      withheldField: 'suppressed',
    },
    'suppressed',
  ],
  // Phase 2654 — the mark channels. The interval rides one series; the size and
  // the path are read by a Scatter; the declared order reorders the bars.
  [
    'interval',
    { yFields: ['revenue'], interval: { low: 'cost', high: 'revenue' } },
    { low: 'cost', high: 'revenue' },
  ],
  [
    'sizeField',
    { kind: 'Scatter', xField: 'revenue', yFields: ['cost'], sizeField: 'revenue' },
    'revenue',
  ],
  [
    'outlierField',
    { kind: 'BoxPlot', yFields: Array(5).fill('cost'), outlierField: 'revenue' },
    'revenue',
  ],
  ['groupField', { kind: 'Treemap', yFields: ['cost'], groupField: 'quarter' }, 'quarter'],
  ['regions', { kind: 'Choropleth', yFields: ['cost'], regions: REGIONS }, REGIONS],
  ['series2', { kind: 'Fan', yFields: ['revenue'], series2: 'cost' }, 'cost'],
  ['stages', { kind: 'NestedFunnel', yFields: ['revenue'], stages: ['Q2', 'Q1'] }, ['Q2', 'Q1']],
  [
    'funnelBase',
    {
      kind: 'NestedFunnel',
      yFields: ['revenue'],
      stages: ['Q2', 'Q1'],
      funnelBase: 'Conversion',
    },
    'Conversion',
  ],
  [
    'steps',
    {
      kind: 'Waterfall',
      yFields: ['revenue'],
      steps: [
        { key: 'Q1', kind: 'Delta' },
        { key: 'Q2', kind: 'Total' },
      ],
    },
    [
      { key: 'Q1', kind: 'Delta' },
      { key: 'Q2', kind: 'Total' },
    ],
  ],
  [
    'moverThreshold',
    { kind: 'Slope', yFields: ['revenue'], series2: 'cost', moverThreshold: 1000000 },
    1000000,
  ],
  [
    'rowField',
    {
      kind: 'CorrespondenceMap',
      xField: 'revenue',
      yFields: ['cost'],
      rowField: 'quarter',
      columnField: 'col',
    },
    'quarter',
  ],
  [
    'columnField',
    {
      kind: 'CorrespondenceMap',
      xField: 'revenue',
      yFields: ['cost'],
      rowField: 'row',
      columnField: 'quarter',
    },
    'quarter',
  ],
  [
    'inertia',
    {
      kind: 'CorrespondenceMap',
      xField: 'revenue',
      yFields: ['cost'],
      rowField: 'quarter',
      columnField: 'col',
      inertia: [0.62, 0.24],
    },
    [0.62, 0.24],
  ],
  [
    'sortBy',
    { sortBy: { field: 'revenue', direction: 'desc' } },
    { field: 'revenue', direction: 'desc' },
  ],
  [
    'pathField',
    { kind: 'Scatter', xField: 'revenue', yFields: ['cost'], pathField: 'revenue' },
    'revenue',
  ],
  // Phase 2843 — the layout members.
  ['orientation', { orientation: 'Horizontal' }, 'Horizontal'],
  ['facetField', { facetField: 'quarter' }, 'quarter'],
  // Phase 3126 — the series stated one by one, and what reads against them.
  ['series', { yFields: [], series: onTwoAxes }, onTwoAxes],
  ['normalized', { stacked: true, normalized: true }, true],
  [
    'y2Title',
    { yFields: [], series: onTwoAxes, y2Title: { kind: 'Literal', value: 'Spend' } },
    { kind: 'Literal', value: 'Spend' },
  ],
  [
    'y2Format',
    { yFields: [], series: onTwoAxes, y2Format: { kind: 'Currency', isoCode: 'GBP' } },
    { kind: 'Currency', isoCode: 'GBP' },
  ],
  ['factField', { factField: 'quarter' }, 'quarter'],
  // Phase 3127 — each on a kind that draws it.
  ['yScale', { kind: 'Line', yScale: { kind: 'Log10' } }, { kind: 'Log10' }],
  [
    'y2Scale',
    { kind: 'Line', yFields: [], series: onTwoAxes, y2Scale: { kind: 'FitData' } },
    { kind: 'FitData' },
  ],
  ['curve', { kind: 'Line', curve: 'step' }, 'step'],
  ['markers', { kind: 'Line', markers: true }, true],
  ['innerRadius', { kind: 'Donut', yFields: ['revenue'], innerRadius: 0.4 }, 0.4],
  [
    'centreLabel',
    {
      kind: 'Donut',
      yFields: ['revenue'],
      centreLabel: { kind: 'Literal', value: 'Total' },
    },
    { kind: 'Literal', value: 'Total' },
  ],
  [
    'binEndField',
    { kind: 'Histogram', xField: 'cost', yFields: ['revenue'], binEndField: 'revenue' },
    'revenue',
  ],
  // Phase 3129 — a line a reader drags is drawn where it rests.
  ['handles', { kind: 'Line', handles: [target] }, [target]],
];

describe('the node → lowering bridge threads every declared chart field', () => {
  it('states a disposition for every field `ChartSpec` declares', () => {
    // The compile-time guard is the `Record<keyof ChartSpec<never>, …>` above;
    // this asserts the two guards agree on WHICH fields the runtime cases cover.
    const declaredThreaded = Object.entries(BRIDGE_DISPOSITIONS)
      .filter(([, d]) => d !== 'not-a-lowering-input')
      .map(([k]) => k)
      .sort();
    const covered = [
      ...new Set([
        ...fieldCases.map(([field]) => field as string),
        'kind',
        'xField',
        'yFields',
        'stacked',
      ]),
    ].sort();
    expect(covered).toEqual(declaredThreaded);
  });

  it('projects the four structural fields unconditionally', () => {
    const lowered = chartLowerSpecOf(baseSpec);
    expect(lowered.kind).toBe('Bar');
    expect(lowered.xField).toBe('quarter');
    expect(lowered.yFields).toEqual(['revenue', 'cost']);
    expect(lowered.stacked).toBe(false);
  });

  it.each(fieldCases)('projects `%s` into the lowering spec', (field, override, expected) => {
    const lowered = chartLowerSpecOf({ ...baseSpec, ...override }) as unknown as Record<
      string,
      unknown
    >;
    expect(lowered[field as string]).toEqual(expected);
  });

  it.each(fieldCases)('omits `%s` when the spec does not declare it', (field) => {
    // Absent must stay ABSENT, not `undefined`: the lowering's documented
    // default applies, so a tree authored before the field existed lowers
    // byte-for-byte as it did.
    expect(Object.hasOwn(chartLowerSpecOf(baseSpec), field as string)).toBe(false);
  });

  it.each(fieldCases)('`%s` visibly changes the rendered picture', (_field, override) => {
    // The assertion that would have caught the original defect: it is not
    // enough for the field to decode — the drawing has to differ.
    const withField = renderSpec({ ...baseSpec, ...override });
    expect(withField).not.toEqual(renderSpec(baseSpec));
  });
});

describe('the threaded fields reach the drawing with their declared meaning', () => {
  it('bins a Heatmap under its declared scale (Phase 2655)', () => {
    const heatmap: ChartSpec<never> = {
      ...baseSpec,
      kind: 'Heatmap',
      yFields: ['cost', 'revenue'],
    };
    const sequential = renderSpec(heatmap);
    const diverging = renderSpec({ ...heatmap, scale: { kind: 'Diverging', midpoint: 14000000 } });
    expect(sequential).toContain('#e8f2f7');
    expect(diverging).not.toEqual(sequential);
    expect(diverging).toContain('#f2f2f0');
  });

  it('renders the declared currency unit on the value axis (Phase 876)', () => {
    const html = renderSpec({ ...baseSpec, valueFormat: { kind: 'Currency', isoCode: 'GBP' } });
    expect(html).toContain('£');
    expect(renderSpec(baseSpec)).not.toContain('£');
  });

  it('renders the declared axis titles and subtitle (Phase 878)', () => {
    const html = renderSpec({
      ...baseSpec,
      xTitle: { kind: 'Literal', value: 'Trading quarter' },
      yTitle: { kind: 'Literal', value: 'Money in' },
      subtitle: { kind: 'Literal', value: 'Millions of £' },
    });
    expect(html).toContain('Trading quarter');
    expect(html).toContain('Money in');
    expect(html).toContain('Millions of £');
  });

  it('suppresses the legend entirely at the declared `None` (Phase 880)', () => {
    // A legend entry draws the series name as its own label text node; the
    // per-mark <title>s and the accessible summary also mention the series, so
    // the assertion is on the LABEL, not on the name appearing anywhere.
    const legendEntry = '>revenue<';
    expect(renderSpec(baseSpec)).toContain(legendEntry);
    expect(renderSpec({ ...baseSpec, legendPosition: 'None' })).not.toContain(legendEntry);
  });

  it('names each value axis from the first series read against it (Phase 3126)', () => {
    const named = renderSpec({
      ...baseSpec,
      yFields: [],
      series: [
        { field: 'revenue' },
        { field: 'cost', axis: 'Secondary', label: { kind: 'Literal', value: 'Spend' } },
      ],
    });
    expect(named).toContain('>Revenue<');
    expect(named).toContain('>Spend<');
    // An axis of shares measures no column, so none names it.
    const shares = renderSpec({ ...baseSpec, stacked: true, normalized: true });
    expect(shares).toContain('>Share of total<');
    expect(shares).toContain('>100%<');
    expect(shares).not.toContain('>Revenue<');
  });

  it('puts the fact id on each mark, escaped, and on none that has no fact (Phase 3126)', () => {
    const html = renderSpec({
      ...baseSpec,
      yFields: ['revenue'],
      source: {
        kind: 'Static',
        value: [{ ...currencyRows[0]!, fact: 'a"b<c&d' }, currencyRows[1]!],
      },
      factField: 'fact',
    });
    expect(html).toContain('data-fuaran-mark="revenue|Q1" data-fuaran-fact="a&quot;b&lt;c&amp;d"');
    expect(html.match(/data-fuaran-fact/g)).toHaveLength(1);
  });

  it('reads the x column on a temporal scale when declared (Phase 882)', () => {
    const asCategories: ChartSpec<never> = {
      source: { kind: 'Static', value: temporalRows },
      kind: 'Line',
      xField: 'day',
      yFields: ['sessions'],
      stacked: false,
      orientation: 'Vertical',
      normalized: false,
      markers: false,
      showNavigator: false,
      handles: [],
      regions: [],
      exportable: false,
    };
    // A temporal axis draws its own calendar tick format; a category band axis
    // labels itself with the raw ISO cell strings.
    expect(renderSpec(asCategories)).toContain('2026-01-05');
    expect(renderSpec({ ...asCategories, xScale: 'Temporal' })).not.toContain('2026-01-05');
  });
});

describe('the `TextSource` rule — every arm crosses, unresolved (Phase 1143)', () => {
  // The four TextSource-typed fields cross whichever arm they carry, and the
  // bridge resolves nothing: resolution is the renderer's, at render time. The
  // bridge DROPPED the non-literal arms until Phase 1143, which is how an
  // authored `I18n` title came to vanish from a localised chart. See
  // `src/chartLowerSpec.ts` for the reasoning and the reference host's
  // `docs/CHART-LOWERING-TEXT-CONTRACT.md` for the cross-host contract.
  const bound = {
    kind: 'Bound',
    binding: { kind: 'State', key: 'chartTitle', defaultValue: 'from state' },
  } as const;
  const i18n = { kind: 'I18n', key: 'chart.title', args: {} } as const;

  it('crosses a Literal title', () => {
    expect(chartLowerSpecOf({ ...baseSpec, title: { kind: 'Literal', value: 'Q' } }).title).toEqual(
      { kind: 'Literal', value: 'Q' },
    );
  });

  it.each([
    ['Bound', bound],
    ['I18n', i18n],
  ] as const)('crosses a %s title unresolved', (_arm, source) => {
    expect(chartLowerSpecOf({ ...baseSpec, title: source }).title).toEqual(source);
  });

  it.each([
    ['Bound', bound],
    ['I18n', i18n],
  ] as const)('crosses a %s axis title, so the fallback is not reached', (_arm, source) => {
    const lowered = chartLowerSpecOf({ ...baseSpec, xTitle: source, yTitle: source });
    expect(lowered.xTitle).toEqual(source);
    expect(lowered.yTitle).toEqual(source);
    // The capitalised-field-name fallback answers ABSENCE only (contract
    // clause 5): a declared arm is never replaced by it. The bound title
    // resolves at render time, so what draws is the state default.
    const markup = renderSpec({ ...baseSpec, xTitle: bound });
    expect(markup).toContain('from state');
    expect(markup).not.toContain('>Quarter<');
  });

  it('leaves the axis nameless-proofing intact when nothing is declared', () => {
    expect(chartLowerSpecOf(baseSpec).xTitle).toBeUndefined();
    expect(renderSpec(baseSpec)).toContain('Quarter');
  });
});

// Phase 2976 — a derived chart draws its series in the column order its source
// states (WIRE_FORMAT §3.6.29): rows read off a table — a `Transform` result, or
// a `Query` whose host-fed value is canonical columnar data — keep the table's
// column order through the bridge (`chartLowerSpecOf`'s `columns`), and rows
// supplied as row objects stay Ordinal.
describe('a derived chart follows the order its source states (Phase 2976)', () => {
  const table =
    '{"columns":{"day":{"validity":[true,true],"values":["2026-10-29","2026-10-30"]},' +
    '"store-a":{"validity":[true,true],"values":[76,90]},' +
    '"store-b":{"validity":[true,true],"values":[52,61]},' +
    '"store-c":{"validity":[true,true],"values":[132,128]}},' +
    '"schema":[{"name":"day","type":"string"},{"name":"store-c","type":"float"},' +
    '{"name":"store-a","type":"float"},{"name":"store-b","type":"float"}]}';

  const derived = (source: string): Node<never> => {
    const decoded = decodeNode(
      `{"id":"trend","kind":{"$type":"Chart","kind":"Line","source":${source},` +
        `"title":"Revenue by store","xField":"day","yFields":[]}}`,
    );
    if (!decoded.ok) throw new Error(JSON.stringify(decoded.error));
    return decoded.value as Node<never>;
  };

  const order = (html: string): string[] =>
    ['store-a', 'store-b', 'store-c'].sort((a, b) => html.indexOf(a) - html.indexOf(b));

  it('a Transform over a table draws its series in the schema order', () => {
    const html = renderToStaticMarkup(
      <FuaranRenderer tree={derived(`{"$type":"Transform","pipeline":[],"source":${table}}`)} />,
    );
    expect(html).toContain('<svg');
    expect(order(html)).toEqual(['store-c', 'store-a', 'store-b']);
  });

  it('a Query whose host-fed value is a table draws its series in the schema order', () => {
    const html = renderToStaticMarkup(
      <FuaranRenderer
        tree={derived('{"$type":"Query","name":"trend"}')}
        sources={{ queryResults: { trend: JSON.parse(table) } }}
      />,
    );
    expect(order(html)).toEqual(['store-c', 'store-a', 'store-b']);
  });

  it('the bridge hands the schema order across only when the chart derives its series', () => {
    const fields: ColumnSchema = [
      { name: 'day', type: 'string' },
      { name: 'store-c', type: 'float' },
    ];
    const spec: ChartSpec<never> = { ...baseSpec, yFields: [] };
    expect(chartLowerSpecOf(spec, fields).columns).toEqual(['day', 'store-c']);
    expect(Object.hasOwn(chartLowerSpecOf(spec), 'columns')).toBe(false);
    expect(
      Object.hasOwn(chartLowerSpecOf({ ...spec, yFields: ['store-c'] }, fields), 'columns'),
    ).toBe(false);
  });
});
