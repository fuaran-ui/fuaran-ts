// @fuaran-ui/charts — a chart's series, stated one by one (Phase 3126, D90,
// WIRE_FORMAT §3.6.47).
//
// A chart names its series in `yFields` or states them in `series`. The lowering
// reads one form: `settledSpec` settles a stated list once, on the way in, and
// `plottedSeries` gives every chart's series as the same records, a `yFields`
// column being a series with nothing else said about it. No stage after them asks
// which of the two the author wrote.

import type { ChartSeriesSpec, ChartYScale, DrawStyle, TextSource } from '@fuaran-ui/schema';
import {
  chartDrawsLines,
  chartDrawsSeries,
  chartOnlyLines,
  chartSeriesKind,
  chartZeroBased,
} from '@fuaran-ui/schema';

import { AREA_FILL_OPACITY } from './layout.js';
import { styleFill, styleFillOpacity, styleStroke } from './shapes.js';
import type { ChartLowerSpec, ChartRow } from './spec.js';
import { intervalApplies, isWithheldRow, presentValueOf } from './spec.js';

// ─── How a role is painted (the reference host's `ChartStyle`) ────────────────

/** The dash of a `Forecast` line: lengths of ink and of gap, in turn. */
const FORECAST_DASH: readonly number[] = [6.0, 6.0];
/** The opacity of a `Forecast` bar, and the share of an area's own fill opacity a
 * `Forecast` area takes. No stroke is added. */
const FORECAST_OPACITY = 0.5;
/** The opacity of a `Comparison` mark, on the same terms, its line included. */
const COMPARISON_OPACITY = 0.5;

// ─── The series ───────────────────────────────────────────────────────────────

type SeriesKind = NonNullable<ChartSeriesSpec['kind']>;

/** One series as every stage reads it. */
export interface PlottedSeries {
  readonly field: string;
  /** The author's label, where there is one. */
  readonly label: TextSource | undefined;
  /** The series in words: its label where that is literal text, else its column,
   * then its role and its axis where either needs saying. What the tip, the
   * summary, the data table and the legend call it. */
  readonly words: string;
  /** What `words` says after the name: ` (forecast, right axis)`, or nothing. */
  readonly qualifier: string;
  readonly kind: SeriesKind;
  readonly secondary: boolean;
  readonly role: NonNullable<ChartSeriesSpec['role']>;
  readonly stacked: boolean;
  readonly stackGroup: string | undefined;
  readonly interval: { readonly low: string; readonly high: string } | undefined;
  readonly factField: string | undefined;
}

/**
 * The chart with Phase 3127's members (D91) kept only where they are drawn, and
 * otherwise as if they had not been stated: a scale nothing on the axis can be read on
 * (FUARAN212), a curve, markers or names at the ends where no mark is a line
 * (FUARAN172), and a hole or a centre that is not one (FUARAN214). A `RangeBar`'s axis
 * fits its spans where it states no scale (Phase 3130, D95), and is the one axis of values
 * that may be of dates.
 */
const appliedMembers = (spec: ChartLowerSpec): ChartLowerSpec => {
  const {
    yScale,
    y2Scale,
    curve,
    markers,
    legendPosition,
    xScale,
    innerRadius,
    centreLabel,
    binEndField,
    ...kept
  } = spec;
  const spans = spec.kind === 'RangeBar';
  const fits = spans || spec.kind === 'Dumbbell' || spec.kind === 'Slope';
  const scale = (declared: ChartYScale | undefined, secondary: boolean): ChartYScale | undefined =>
    declared === undefined ||
    declared.kind === 'IncludeZero' ||
    ((declared.kind === 'Temporal' || declared.kind === 'Instant') && (!spans || secondary)) ||
    (declared.kind === 'SymLog' &&
      !(declared.linearThreshold > 0.0 && Number.isFinite(declared.linearThreshold))) ||
    chartZeroBased(spec, secondary) !== undefined
      ? undefined
      : declared;
  const left = scale(yScale ?? (fits ? { kind: 'FitData' } : undefined), false);
  const right = scale(y2Scale, true);
  const lines = chartDrawsLines(spec);
  const ends = chartOnlyLines(spec) && spec.facetField === undefined;
  const donut = spec.kind === 'Donut';
  const fan = spec.kind === 'Fan';
  const histogram = spec.kind === 'Histogram';
  return {
    ...kept,
    ...(left !== undefined ? { yScale: left } : {}),
    ...(right !== undefined ? { y2Scale: right } : {}),
    ...(lines && curve !== undefined ? { curve } : {}),
    ...(lines && markers === true ? { markers } : {}),
    ...(legendPosition !== undefined && (ends || legendPosition !== 'EndsWithSeries')
      ? { legendPosition }
      : {}),
    ...(xScale !== undefined && !histogram ? { xScale } : {}),
    ...(innerRadius !== undefined && donut && innerRadius > 0.0 && innerRadius < 1.0
      ? { innerRadius }
      : {}),
    ...(centreLabel !== undefined && (donut || fan) ? { centreLabel } : {}),
    ...(binEndField !== undefined && histogram ? { binEndField } : {}),
  };
};

/**
 * The chart with its stated series settled, and `yFields` their columns: one series
 * a column, and what the reference validator refuses by name neutralised rather
 * than drawn in part. `series` is read on a Bar, Line or Area alone; the chart's own
 * `interval` belongs to `yFields`; the right axis is drawn beside a left one and
 * never in a facet grid.
 */
export const settledSpec = (spec: ChartLowerSpec): ChartLowerSpec =>
  appliedMembers(statedSeries(spec));

const statedSeries = (spec: ChartLowerSpec): ChartLowerSpec => {
  if (spec.series === undefined) return spec;
  const { series: stated, interval, ...kept } = spec;
  if (!chartDrawsSeries(spec.kind)) return interval === undefined ? kept : { ...kept, interval };
  const series = stated.filter((s, i) => stated.findIndex((t) => t.field === s.field) === i);
  const oneAxis = spec.facetField !== undefined || series.every((s) => s.axis === 'Secondary');
  return {
    ...kept,
    yFields: series.map((s) => s.field),
    series: oneAxis ? series.map(({ axis: _axis, ...s }) => s) : series,
  };
};

/** The chart's series in the order it states them. On a Pie, a Scatter or a Heatmap
 * the `kind` is not read. */
export const plottedSeries = (spec: ChartLowerSpec): PlottedSeries[] => {
  const stated: readonly ChartSeriesSpec[] =
    spec.series ??
    spec.yFields.map((field) => ({
      field,
      ...(spec.interval !== undefined && intervalApplies(spec) ? { interval: spec.interval } : {}),
    }));
  return stated.map((s) => {
    const kind = chartSeriesKind(spec.kind, s);
    const role = s.role ?? 'Actual';
    const secondary = s.axis === 'Secondary';
    const stacked =
      kind !== 'Line' &&
      chartDrawsSeries(spec.kind) &&
      ((spec.stacked ?? false) || s.stackGroup !== undefined);
    const said = [
      ...(role === 'Actual' ? [] : [role === 'Forecast' ? 'forecast' : 'comparison']),
      ...(secondary ? ['right axis'] : []),
    ];
    const qualifier = said.length === 0 ? '' : ` (${said.join(', ')})`;
    const name =
      s.label !== undefined && s.label.kind === 'Literal' && s.label.value !== ''
        ? s.label.value
        : s.field;
    return {
      field: s.field,
      label: s.label,
      words: name + qualifier,
      qualifier,
      kind,
      secondary,
      role,
      stacked,
      stackGroup: s.stackGroup,
      // A stacked mark ends at a running sum, so an interval of the series' own
      // value would be drawn away from it.
      interval: spec.series !== undefined && stacked ? undefined : s.interval,
      factField: s.factField ?? spec.factField,
    };
  });
};

/** Whether the left axis measures SHARES: `normalized` on a chart whose every
 * left-axis series is stacked, with nothing stacked on the right. Anywhere else the
 * chart is drawn as if the member were absent. */
export const normalizedApplies = (
  spec: ChartLowerSpec,
  plotted: readonly PlottedSeries[],
): boolean =>
  (spec.normalized ?? false) &&
  chartDrawsSeries(spec.kind) &&
  plotted.length > 0 &&
  plotted.every((s) => s.stacked !== s.secondary);

/** How many released, stacked values of a chart of shares are below zero: a share of
 * a total is read off values that add up to it, so a chart holding one is refused,
 * never drawn. */
export const negativeShares = (spec: ChartLowerSpec, rows: readonly ChartRow[]): number => {
  const plotted = plottedSeries(spec);
  if (!normalizedApplies(spec, plotted)) return 0;
  const released = rows.filter((r) => !isWithheldRow(spec.withheldField, r));
  return plotted
    .filter((s) => s.stacked)
    .reduce(
      (count, s) => count + released.filter((r) => (presentValueOf(r, s.field) ?? 0) < 0).length,
      0,
    );
};

// ─── Its paint ────────────────────────────────────────────────────────────────

const roleOpacity = (s: PlottedSeries): number | undefined =>
  s.role === 'Actual' ? undefined : s.role === 'Forecast' ? FORECAST_OPACITY : COMPARISON_OPACITY;

/** A bar's paint, and a legend square's. */
export const fillStyle = (s: PlottedSeries, colour: string): DrawStyle => {
  const opacity = roleOpacity(s);
  return opacity === undefined ? styleFill(colour) : styleFillOpacity(colour, opacity);
};

/** An area's paint: its role takes its share of the opacity every area has. */
export const washStyle = (s: PlottedSeries, colour: string): DrawStyle =>
  styleFillOpacity(colour, AREA_FILL_OPACITY * (roleOpacity(s) ?? 1.0));

/** A line's stroke, and an area's edge: a forecast is dashed at full strength, a
 * comparison is faint and whole. */
export const lineStyle = (s: PlottedSeries, colour: string): DrawStyle => {
  const stroke = styleStroke(colour, 2.0);
  return s.role === 'Forecast'
    ? { ...stroke, strokeDash: FORECAST_DASH }
    : s.role === 'Comparison'
      ? { ...stroke, opacity: { kind: 'Static', value: COMPARISON_OPACITY } }
      : stroke;
};
