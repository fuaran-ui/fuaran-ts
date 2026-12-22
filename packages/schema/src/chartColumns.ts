// What a chart's columns are drawn as (Phase 3127, D91) — the twin of the reference
// host's `ChartColumns` and `ChartBins`. The pre-emit validator asks these of a tree and
// the lowering of the chart it is given, so what one refuses the other never draws.

import type { ChartKind, ChartSpec } from './types.js';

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
  if (spec.kind === 'Scatter') return undefined;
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
