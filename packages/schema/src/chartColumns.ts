// What a chart's columns are drawn as (Phase 3127, D91) — the twin of the reference
// host's `ChartColumns` and `ChartBins`. The pre-emit validator asks these of a tree and
// the lowering of the chart it is given, so what one refuses the other never draws.

import { instantIsZoned, scaleHasPlaceFor } from './drawingScales.js';
import type { ScaleBounds } from './drawingScales.js';
import { isoDayNumber, isoInstantMs } from './instant.js';
import type {
  ChartHandle,
  ChartHandleMove,
  ChartKind,
  ChartRegion,
  ChartSpec,
  ChartYScale,
  DrawingScaleKind,
} from './types.js';

type ChartSeriesSpec = NonNullable<ChartSpec<unknown>['series']>[number];
type SeriesKind = NonNullable<ChartSeriesSpec['kind']>;

/** The members these questions read. */
export interface ChartSeriesMembers {
  readonly kind: ChartKind;
  readonly yFields: readonly string[];
  readonly series?: readonly ChartSeriesSpec[];
  readonly normalized?: boolean;
}

/** The mark a stated series is drawn with: its own, else the chart's. */
export const chartSeriesKind = (chart: ChartKind, series: ChartSeriesSpec): SeriesKind =>
  series.kind ??
  (chart === 'Bar' || chart === 'Histogram' ? 'Bar' : chart === 'Area' ? 'Area' : 'Line');

/** Whether a kind draws bars, lines or areas, the marks a series may choose from. */
export const chartDrawsSeries = (kind: ChartKind): boolean =>
  kind === 'Bar' || kind === 'Line' || kind === 'Area';

/** The series of such a chart as `(column, mark, on the right axis)`. */
const marksOf = (spec: ChartSeriesMembers): (readonly [string, SeriesKind, boolean])[] =>
  spec.series !== undefined
    ? spec.series.map((s) => [s.field, chartSeriesKind(spec.kind, s), s.axis === 'Secondary'])
    : (spec.yFields.length === 0 ? [''] : spec.yFields).map((field) => [
        field,
        chartSeriesKind(spec.kind, { field }),
        false,
      ]);

/**
 * What a value axis must start at zero for: the first series read against it that is a
 * bar or an area, whose length or height IS its value, or the shares of a normalized
 * chart. `undefined` where every mark on the axis is a line or a scatter point, so the
 * axis may take any scale. The pair is the series' column, empty for one the chart does
 * not name, and what it is.
 */
export const chartZeroBased = (
  spec: ChartSeriesMembers,
  secondary: boolean,
): readonly [string, string] | undefined => {
  // A box, a span, a dumbbell, a slope and a correspondence map stand where their ends are and measure nothing from zero.
  if (
    spec.kind === 'Scatter' ||
    spec.kind === 'BoxPlot' ||
    spec.kind === 'RangeBar' ||
    spec.kind === 'Dumbbell' ||
    spec.kind === 'Slope' ||
    spec.kind === 'CorrespondenceMap'
  )
    return undefined;
  if (spec.kind === 'Treemap') return ['', 'a tile'];
  if (spec.kind === 'Sankey') return ['', 'a flow'];
  if (spec.kind === 'Choropleth') return ['', 'a region'];
  if (spec.kind === 'Fan') return ['', 'a fan wedge'];
  if (spec.kind === 'NestedFunnel') return ['', 'a funnel stage'];
  if (spec.kind === 'Waterfall') return ['', 'a waterfall step'];
  if (spec.kind === 'Pie' || spec.kind === 'Donut') return ['', 'a slice'];
  if (spec.kind === 'Heatmap') return ['', 'a cell'];
  if (spec.kind === 'Histogram') return ['', 'a bar'];
  if ((spec.normalized ?? false) && !secondary) return ['', 'a share of a total'];
  const found = marksOf(spec).find(([, mark, right]) => right === secondary && mark !== 'Line');
  return found === undefined ? undefined : [found[0], found[1] === 'Bar' ? 'a bar' : 'an area'];
};

/** Whether a mark of the chart is a line or an area, which is what a curve, a marker and
 * a name beside a line's end are drawn on. */
export const chartDrawsLines = (spec: ChartSeriesMembers): boolean =>
  chartDrawsSeries(spec.kind) && marksOf(spec).some(([, mark]) => mark !== 'Bar');

/** Whether EVERY mark of the chart is one, so that each series has a last point for its
 * name to stand beside. */
export const chartOnlyLines = (spec: ChartSeriesMembers): boolean =>
  chartDrawsLines(spec) && marksOf(spec).every(([, mark]) => mark !== 'Bar');

/**
 * The members of the one object a chart's window or brush is held as, under the declared
 * key itself (D93): the pair a range control keeps, so the two may share a key and a
 * `Transform` parameter reads either's end by its `field`.
 */
export const CHART_WINDOW_MEMBER = {
  /** The two ends: a numeric control's names on an axis of numbers, a date control's on
   * any other. */
  ends: (onNumbers: boolean): readonly [string, string] =>
    onNumbers ? ['min', 'max'] : ['from', 'to'],
  /** The names inside the window on a category axis, for an `in` filter. */
  values: 'values',
  yMin: 'yMin',
  yMax: 'yMax',
} as const;

/** Whether the chart's x axis is one of numbers, whatever its rows hold. */
export const chartHasNumberAxis = (spec: { readonly kind: ChartKind }): boolean =>
  spec.kind === 'Scatter' || spec.kind === 'Histogram' || spec.kind === 'CorrespondenceMap';

/** Why a chart has no x axis for a window or a brush to lie along, or `undefined` where
 * it has one. */
export const chartNoWindow = (spec: {
  readonly kind: ChartKind;
  readonly facetField?: string | undefined;
  readonly orientation?: ChartSpec<unknown>['orientation'] | undefined;
}): string | undefined => {
  if (spec.kind === 'Pie') return 'a pie has no x axis';
  if (spec.kind === 'Donut') return 'a donut has no x axis';
  if (spec.kind === 'Heatmap') return 'a heatmap is a grid of cells';
  if (spec.kind === 'BoxPlot') return "a box plot's groups are no stretch of an axis";
  if (spec.kind === 'RangeBar') return "a range bar's rows are no stretch of an axis";
  if (spec.kind === 'Treemap') return 'a treemap has no x axis';
  if (spec.kind === 'Sankey') return 'a flow diagram has no x axis';
  if (spec.kind === 'Choropleth') return 'a map has no x axis';
  if (spec.kind === 'Fan') return 'a fan has no x axis';
  if (spec.kind === 'NestedFunnel') return 'a funnel has no x axis';
  if (spec.kind === 'Dumbbell') return "a dumbbell's categories are no stretch of an axis";
  if (spec.kind === 'Waterfall') return "a waterfall's steps are no stretch of an axis";
  if (spec.kind === 'Slope') return "a slope chart's entities are no stretch of an axis";
  if (spec.kind === 'CorrespondenceMap')
    return 'a correspondence map is a shared two-dimensional plane';
  if (spec.facetField !== undefined) return 'a faceted chart has an x axis in every panel';
  if (spec.kind === 'Bar' && spec.orientation === 'Horizontal')
    return "a horizontal chart's categories run down it";
  return undefined;
};

// ─── Boxes, spans, tiles, flows, regions and promoted statistical kinds ──────
//
// What a `BoxPlot`, a `RangeBar`, a `Treemap`, a `Sankey`, a `Choropleth` and Phase 2656's
// six promoted statistical and comparison kinds name: each reads `yFields` by position.
// What their rows hold is read by `./chartMarks.ts`.

/** The members that say what one of the mark kinds reads. */
export interface ChartMarkMembers {
  readonly kind: ChartKind;
  readonly xField: string;
  readonly yFields: readonly string[];
  readonly yScale?: ChartYScale | undefined;
  readonly outlierField?: string | undefined;
  readonly groupField?: string | undefined;
  readonly regions?: readonly ChartRegion[] | undefined;
  readonly interval?: { readonly low: string; readonly high: string } | undefined;
  readonly pathField?: string | undefined;
  readonly series2?: string | undefined;
  readonly stages?: readonly string[] | undefined;
  readonly funnelBase?: 'Reach' | 'Conversion' | undefined;
  readonly steps?:
    | readonly { readonly key: string; readonly kind: 'Start' | 'Delta' | 'Subtotal' | 'Total' }[]
    | undefined;
  readonly moverThreshold?: number | undefined;
  readonly rowField?: string | undefined;
  readonly columnField?: string | undefined;
  readonly inertia?: readonly number[] | undefined;
}

/** Whether a kind is one of the mark kinds. */
export const chartDrawsMarks = (kind: ChartKind): boolean => MARK_COLUMNS[kind] !== undefined;

/** The columns that say which mark a row is, in the order a table reads them: a withheld
 * row still says these. */
export const chartMarkNames = (spec: ChartMarkMembers): readonly string[] =>
  spec.kind === 'Treemap' && spec.groupField !== undefined
    ? [spec.groupField, spec.xField]
    : spec.kind === 'Sankey'
      ? [spec.xField, ...spec.yFields.slice(0, 1)]
      : spec.kind === 'CorrespondenceMap'
        ? [spec.rowField, spec.columnField].filter((s): s is string => s !== undefined && s !== '')
        : [spec.xField];

/** The columns that hold what a mark is worth, in the same order. */
export const chartMarkValues = (spec: ChartMarkMembers): readonly string[] => {
  const iv = spec.interval === undefined ? [] : [spec.interval.low, spec.interval.high];
  const s2 = spec.series2 === undefined ? [] : [spec.series2];
  return spec.kind === 'Sankey'
    ? spec.yFields.slice(1)
    : spec.kind === 'BoxPlot' && spec.outlierField !== undefined
      ? [...spec.yFields, spec.outlierField]
      : spec.kind === 'Fan' || spec.kind === 'NestedFunnel'
        ? [...spec.yFields, ...s2]
        : spec.kind === 'Dumbbell' || spec.kind === 'Slope'
          ? [...spec.yFields, ...s2, ...iv]
          : spec.kind === 'CorrespondenceMap'
            ? [
                spec.xField,
                ...spec.yFields,
                ...(spec.pathField === undefined ? [] : [spec.pathField]),
              ]
            : spec.yFields;
};

/** Whether a range bar's two ends are dates or instants: its value axis is declared so, as
 * an x axis is by `xScale`. */
export const chartEndsOnTime = (spec: Pick<ChartMarkMembers, 'kind' | 'yScale'>): boolean =>
  spec.kind === 'RangeBar' && (spec.yScale?.kind === 'Temporal' || spec.yScale?.kind === 'Instant');

/** How many value columns each mark kind reads, and what they are. */
const MARK_COLUMNS: Partial<Record<ChartKind, readonly [number, string]>> = {
  BoxPlot: [
    5,
    'a box is five numbers, so name the columns of its lowest value, first quartile, median, third quartile and highest, in that order',
  ],
  RangeBar: [2, 'a span has two ends, so name the columns of its start and its end, in that order'],
  Treemap: [1, 'a tile has one size, so name the one column that holds its value'],
  Sankey: [
    2,
    'a flow has an end and a size, so name the columns of its target and its value, in that order',
  ],
  Choropleth: [1, 'a region has one fill, so name the one column that holds its value'],
  Fan: [
    1,
    'a fan compares two series across its vertical, so name the clockwise column in yFields and the mirrored column in series2',
  ],
  NestedFunnel: [
    1,
    'a funnel measures one primary stage series in yFields (and an optional reference outline in series2)',
  ],
  Dumbbell: [
    1,
    'a dumbbell joins two series per category, so name the primary column in yFields and the paired column in series2',
  ],
  Waterfall: [
    1,
    'a waterfall decomposes one value column step by step, so name that one column in yFields',
  ],
  Slope: [
    1,
    'a slope chart joins two periods per entity, so name the first period in yFields and the second in series2',
  ],
  CorrespondenceMap: [
    1,
    'a correspondence map plots Dimension 1 from xField and Dimension 2 from one column in yFields',
  ],
};

/** What is wrong with the columns one of the five names, in words that follow "the
 * chart", or `undefined`. */
export const chartMarkFieldProblem = (spec: ChartMarkMembers): string | undefined => {
  const reads = MARK_COLUMNS[spec.kind];
  const named = spec.yFields.length;
  return reads === undefined || named === reads[0]
    ? undefined
    : `names ${named} value ${named === 1 ? 'column' : 'columns'}; ${reads[1]}`;
};

// ─── The values a reader drags (Phase 3129, D94) ─────────────────────────────

/** The members that say what a chart's handles may move. */
export interface ChartHandleMembers extends ChartSeriesMembers {
  readonly xScale?: ChartSpec<unknown>['xScale'] | undefined;
  readonly yScale?: ChartYScale | undefined;
  readonly y2Scale?: ChartYScale | undefined;
  readonly stacked?: boolean;
  readonly orientation?: ChartSpec<unknown>['orientation'] | undefined;
  readonly facetField?: string | undefined;
  readonly viewportStateKey?: string | undefined;
  readonly brushStateKey?: string | undefined;
  readonly handles?: readonly ChartHandle[] | undefined;
}

/** Whether the chart's x axis is a continuous run of dates or of instants. A slice has no
 * axis, a bin has its own, and a horizontal chart's categories are never one. */
export const chartHasTimeAxis = (
  spec: Pick<ChartHandleMembers, 'kind' | 'xScale' | 'orientation'>,
): boolean =>
  spec.kind !== 'Pie' &&
  spec.kind !== 'Donut' &&
  spec.kind !== 'Histogram' &&
  spec.kind !== 'Heatmap' &&
  !chartDrawsMarks(spec.kind) &&
  !(spec.kind === 'Bar' && spec.orientation === 'Horizontal') &&
  (spec.xScale === 'Temporal' || spec.xScale === 'Instant');

/** Where a time axis puts a date, in its own units: a day on a `Temporal` axis, which
 * discards the time of day, and a millisecond on an `Instant` one, which keeps it. */
export const chartTimePlace = (
  spec: Pick<ChartHandleMembers, 'xScale'>,
  iso: string,
): number | undefined => (spec.xScale === 'Instant' ? isoInstantMs(iso) : isoDayNumber(iso));

/** The two ends a chart's handle moves between, in its axis's own units; `NaN` for a date
 * the axis cannot place. */
export const chartHandleEnds = (
  spec: Pick<ChartHandleMembers, 'xScale'>,
  { moves }: Pick<ChartHandle, 'moves'>,
): ScaleBounds =>
  moves.kind === 'EventMarker'
    ? [chartTimePlace(spec, moves.min) ?? NaN, chartTimePlace(spec, moves.max) ?? NaN]
    : [moves.min, moves.max];

const statedSeries = (spec: ChartSeriesMembers, field: string): ChartSeriesSpec | undefined =>
  spec.series?.find((s) => s.field === field);

/** What the axis a handle moves along is written in. */
export const chartHandleKind = (
  spec: ChartHandleMembers,
  { moves }: Pick<ChartHandle, 'moves'>,
): DrawingScaleKind => {
  if (moves.kind === 'ReferenceLineX') return { kind: 'Linear' };
  if (moves.kind === 'EventMarker')
    return spec.xScale === 'Instant'
      ? { kind: 'Instant', zoned: instantIsZoned(moves.at) }
      : { kind: 'Day' };
  const scale =
    moves.kind === 'Point' && statedSeries(spec, moves.series)?.axis === 'Secondary'
      ? spec.y2Scale
      : spec.yScale;
  return scale?.kind === 'Log10' || scale?.kind === 'SymLog' ? scale : { kind: 'Linear' };
};

/**
 * Why the chart's `index`th handle cannot be dragged, in words that follow "handles[n]", or
 * `undefined` where it can. The validator refuses what this names (FUARAN217) and the
 * lowering draws no handle for it, so the two agree.
 */
export const chartHandleProblem = (spec: ChartHandleMembers, index: number): string | undefined => {
  const handles = spec.handles ?? [];
  const { label, moves, stateKey, step } = handles[index]!;
  const [least, most] = chartHandleEnds(spec, { moves });
  const between = (v: number): boolean => v >= least && v <= most;
  const earlier = (same: (move: ChartHandleMove, key: string) => boolean): number | undefined => {
    const at = handles.slice(0, index).findIndex((h) => same(h.moves, h.stateKey));
    return at < 0 ? undefined : at;
  };
  const noPlaceBelow = (): string | undefined =>
    scaleHasPlaceFor(chartHandleKind(spec, { moves }), least) || !Number.isFinite(least)
      ? undefined
      : 'moves down to zero or below, which a logarithmic axis has no place for';

  if (spec.kind === 'Pie') return 'has nothing to move on a pie';
  if (spec.kind === 'Donut') return 'has nothing to move on a donut';
  if (spec.kind === 'Heatmap') return 'has nothing to move on a heatmap';
  if (spec.kind === 'BoxPlot') return 'has nothing to move on a box plot';
  if (spec.kind === 'RangeBar') return 'has nothing to move on a range bar';
  if (spec.kind === 'Treemap') return 'has nothing to move on a treemap';
  if (spec.kind === 'Sankey') return 'has nothing to move on a flow diagram';
  if (spec.kind === 'Choropleth') return 'has nothing to move on a map';
  if (spec.kind === 'Fan') return 'has nothing to move on a fan';
  if (spec.kind === 'NestedFunnel') return 'has nothing to move on a funnel';
  if (spec.kind === 'Dumbbell') return 'has nothing to move on a dumbbell';
  if (spec.kind === 'Waterfall') return 'has nothing to move on a waterfall';
  if (spec.kind === 'Slope') return 'has nothing to move on a slope chart';
  if (spec.kind === 'CorrespondenceMap') return 'has nothing to move on a correspondence map';
  if (spec.facetField !== undefined)
    return 'cannot move on a faceted chart, which has an axis in every panel';

  const onAxis = ((): string | undefined => {
    switch (moves.kind) {
      case 'ReferenceLine':
        return noPlaceBelow();
      case 'ReferenceLineX':
        return chartHasNumberAxis(spec) && !chartHasTimeAxis(spec)
          ? undefined
          : 'moves a line along a numeric x axis, which this chart has not';
      case 'EventMarker':
        return chartHasTimeAxis(spec)
          ? undefined
          : 'moves a marker along an x axis of dates or instants, which this chart has not';
      case 'Point': {
        if (spec.kind === 'Histogram')
          return "moves a histogram's bar, whose value belongs to its bin";
        const { series, x } = moves;
        const one = statedSeries(spec, series);
        const derived = spec.series === undefined && spec.yFields.length === 0;
        if (
          !derived &&
          one === undefined &&
          !(spec.series === undefined && spec.yFields.includes(series))
        )
          return `moves a point of '${series}', which is no series of the chart`;
        const stacked = spec.stacked ?? false;
        if (
          one === undefined
            ? stacked && (spec.kind === 'Bar' || spec.kind === 'Area')
            : (chartSeriesKind(spec.kind, one) !== 'Line' &&
                (stacked || one.stackGroup !== undefined)) ||
              ((spec.normalized ?? false) && one.axis !== 'Secondary')
        )
          return `moves a point of '${series}', which is drawn as a part of a stack`;
        const taken = earlier((m) => m.kind === 'Point' && m.series === series && m.x === x);
        return (
          noPlaceBelow() ??
          (taken === undefined ? undefined : `moves the point handles[${taken}] moves`)
        );
      }
    }
  })();
  if (onAxis !== undefined) return onAxis;

  if (!(least < most)) return 'moves between two ends that are not in order; min must be below max';
  const rest =
    moves.kind === 'EventMarker'
      ? (chartTimePlace(spec, moves.at) ?? NaN)
      : moves.kind === 'Point'
        ? least
        : moves.value;
  if (!between(rest)) return 'rests outside the two ends it moves between';

  if (label.kind === 'Literal' && label.value.trim() === '')
    return 'has an empty label, which is the name a reader is told';
  if (stateKey.trim() === '')
    return 'declares an empty stateKey; name the State key its value is held under';
  if (stateKey.startsWith('host.'))
    return `declares stateKey '${stateKey}'; a key under 'host.' is the host's own, so a reader's gesture would be refused`;
  if (spec.viewportStateKey === stateKey || spec.brushStateKey === stateKey)
    return `holds its value under '${stateKey}', where the chart holds a stretch of its x axis`;
  if (step !== undefined && !(step > 0.0 && step < Infinity))
    return 'declares a step that is not above zero';
  if (
    step !== undefined &&
    moves.kind === 'EventMarker' &&
    spec.xScale === 'Temporal' &&
    !Number.isInteger(step)
  )
    return 'declares a step that is not a whole number of days';
  const other = earlier((_, key) => key === stateKey);
  return other === undefined
    ? undefined
    : `holds its value under '${stateKey}', as handles[${other}] does; give each its own key`;
};

// ─── A histogram's bins ───────────────────────────────────────────────────────
//
// A bin holds its start and not its end; the bins come in ascending order, do not
// overlap, and are all one width, so a bar's height alone says how many a bin holds.

/** What is wrong with a bin: a bound that is no finite number, an end at or before its
 * start, a start before the bin ahead starts or before it ends, or a width that is not
 * the first bin's. */
export type ChartBinProblem = 'unbounded' | 'empty' | 'out-of-order' | 'overlapping' | 'unequal';

const BIN_WORDS: Readonly<Record<ChartBinProblem, string>> = {
  unbounded: 'has a bound that is not a number',
  empty: 'ends at or before its start',
  'out-of-order': 'starts before the bin ahead of it',
  overlapping: 'overlaps the bin ahead of it',
  unequal: 'is not as wide as the first bin',
};

/** What the bin does, to follow "bin 3". */
export const chartBinWords = (problem: ChartBinProblem): string => BIN_WORDS[problem];

/**
 * The first bin that is wrong, by its place in the rows, and what is wrong with it. Two
 * bounds that differ by a millionth of a bin are the same bound: adding a width up
 * leaves `0.30000000000000004` beside `0.3`.
 */
export const firstBinProblem = (
  bins: readonly (readonly [number | undefined, number | undefined])[],
): readonly [number, ChartBinProblem] | undefined => {
  const finite = (v: number | undefined): v is number => v !== undefined && Number.isFinite(v);
  const whole = bins.find(([a, b]) => finite(a) && finite(b) && b > a);
  const width = whole === undefined ? undefined : whole[1]! - whole[0]!;
  const slack = 0.000001 * (width ?? 0.0);
  const problemAt = (i: number): ChartBinProblem | undefined => {
    const [a, b] = bins[i]!;
    if (!finite(a) || !finite(b)) return 'unbounded';
    if (b <= a) return 'empty';
    const [pa, pb] = i === 0 ? [undefined, undefined] : bins[i - 1]!;
    if (finite(pa) && a < pa) return 'out-of-order';
    if (finite(pb) && a < pb - slack) return 'overlapping';
    return width !== undefined && (b - a > width + slack || b - a < width - slack)
      ? 'unequal'
      : undefined;
  };
  for (let i = 0; i < bins.length; i++) {
    const problem = problemAt(i);
    if (problem !== undefined) return [i, problem];
  }
  return undefined;
};
