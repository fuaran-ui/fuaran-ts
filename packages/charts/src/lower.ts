// @fuaran-ui/charts — the Chart → Drawing lowering.
//
// One module of the package split along its section boundaries (Phase 2076); the
// package entry (index.ts) re-exports the public surface unchanged.

import type {
  ChartAnnotation,
  ChartAnnotationRange,
  ChartAnnotationX,
  ChartLegendPosition,
  ChartYScale,
  CurveCommand,
  DrawPoint,
  DrawStyle,
  DrawingHandle,
  DrawingScale,
  DrawingScaleKind,
  DrawingSpec,
  Format,
  Node,
  Shape,
  TextAnchor,
  TextSource,
} from '@fuaran-ui/schema';
import {
  chartDrawsMarks,
  chartEndsOnTime,
  chartHandleKind,
  chartHasNumberAxis,
  chartNoWindow,
  chartOnlyLines,
  chartTimePlace,
  defaults,
  nodeId,
} from '@fuaran-ui/schema';

import {
  ANNOTATION_LABEL_FONT_SIZE,
  ANNOTATION_LABEL_NUDGE_Y,
  ANNOTATION_LABEL_OFFSET_X,
  ANNOTATION_LABEL_PADDING,
  AXIS_LABEL_PADDING,
  AXIS_OPACITY,
  AXIS_TITLE_BOTTOM_OFFSET,
  BAND_OPACITY,
  BAR_MAX_THICKNESS,
  CATEGORY_LABEL_OFFSET_Y,
  CENTRE_VALUE_FONT_SIZE,
  DATA_LABEL_END_NUDGE_Y,
  DATA_LABEL_END_OFFSET_X,
  DATA_LABEL_FONT_SIZE,
  DATA_LABEL_OFFSET_Y,
  DATA_LABEL_PADDING,
  DONUT_INNER_RATIO,
  EVENT_OPACITY,
  EVENT_STROKE_WIDTH,
  GRID_OPACITY,
  H,
  HISTOGRAM_BAR_GAP,
  INK,
  LABEL_OPACITY,
  LABEL_TILT_DEGREES,
  LEGEND_BAND_MAX_ROWS,
  LEGEND_COLUMN_GAP,
  LEGEND_COLUMN_MAX_SHARE,
  LEGEND_ENTRY_GAP,
  LEGEND_LABEL_BASELINE_DY,
  LEGEND_LABEL_OFFSET_X,
  LEGEND_POSITION,
  LEGEND_ROW_PITCH_Y,
  LEGEND_SWATCH_SIZE,
  MARGIN_BOTTOM,
  MARGIN_BOTTOM_MAX_SHARE,
  MARGIN_LEFT,
  MARGIN_LEFT_MAX_SHARE,
  MARGIN_RIGHT,
  REFERENCE_OPACITY,
  REFERENCE_STROKE_WIDTH,
  SCATTER_POINT_RADIUS,
  SERIES_END_LEADER_OPACITY,
  STACK_SEGMENT_GAP,
  SUBTITLE_BASELINE_Y,
  SUBTITLE_FONT_SIZE,
  TARGET_TICK_COUNT,
  TEXT_LINE_HEIGHT_FACTOR,
  TICK_FONT_SIZE,
  TICK_LABEL_GAP,
  TICK_MARK_LENGTH,
  VERTICAL_TILT_DEGREES,
  W,
  WEDGE_GAP_DEGREES,
  Y_AXIS_TITLE_DEGREES,
  Y_AXIS_TITLE_OFFSET_X,
  colourFor,
  formatNum,
  niceDomain,
  r2,
} from './layout.js';
import type { Domain } from './layout.js';
import {
  DEG_TO_RAD,
  ELLIPSIS,
  textFitsBox,
  textLineHeight,
  textWidth,
  truncateToWidth,
} from './textMetrics.js';
import type { ChartAxisUnitMode } from './numberFormat.js';
import {
  DISPLAY_UNIT_MIN_EXPONENT,
  NO_DISPLAY_UNIT,
  decadeTickText,
  dpsOfStep,
  exactValueText,
  formatValue,
  formatValueScale,
  resolveDisplayUnit,
} from './numberFormat.js';
import { admittedMarks, refusalOf, tooManySeries } from './admission.js';
import type { Canvas } from './canvas.js';
import { DEFAULT_CANVAS, boundText, onCanvas, titleBlock } from './canvas.js';
import {
  chooseInstantStep,
  exactInstantText,
  instantDayText,
  instantDomain,
  instantLabel,
  instantTicks,
  instantTimeText,
} from './instants.js';
import {
  chooseTemporalStep,
  dayText,
  extentOf,
  nominalDays,
  temporalDomain,
  temporalLabel,
  temporalTicks,
} from './temporalAxis.js';
import {
  TIP_SEPARATOR,
  circle,
  label,
  line,
  literal,
  polyline,
  rectangle,
  styleFill,
  styleFillOpacity,
  styleStroke,
  styleStrokeInk,
  textStyle,
  withFact,
  withMark,
  withSeriesMark,
  withTip,
  withheldStyle,
  withheldTip,
} from './shapes.js';
import type { ChartLoweringResult, Lowered, Lowering } from './diagnostics.js';
import {
  diagnosticsOf,
  facetedMeasures,
  refusalShapes,
  refused,
  sharedMeasures,
  truncatedCount,
  verticalMeasures,
} from './diagnostics.js';
import type {
  ChartLegendBox,
  ChartReadout,
  ChartReadoutEntry,
  ChartReadoutSeries,
  ChartReadoutStop,
  ChartStop,
  ChartView,
  ChartWindow,
  Span,
} from './exploration.js';
import { WHOLE_VIEW, cutToX, resolveWindow, stoplessReadout } from './exploration.js';
import type { DrawnHandle } from './handles.js';
import {
  drawingHandles,
  drawnHandles,
  lineHandles,
  movedCells,
  movedRows,
  rowsNamed,
  withHandleLines,
} from './handles.js';
import { lowerHeatmap } from './heatmap.js';
import { unfacetedMarkKeyOf } from './markIds.js';
import type { LaneFrame } from './marks.js';
import { lowerMarks } from './marks.js';
import type { PlottedSeries } from './series.js';
import {
  fillStyle,
  lineStyle,
  normalizedApplies,
  plottedSeries,
  settledSpec,
  washStyle,
} from './series.js';
import type { ChartLowerSpec, ChartLowerStyle, ChartRow } from './spec.js';
import {
  drawsTimeAxis,
  facetApplies,
  facetKeysOf,
  horizontalApplies,
  isTimeScale,
  INTERVAL_BAND_OPACITY,
  INTERVAL_CAP_WIDTH,
  INTERVAL_DASH,
  INTERVAL_WORD,
  MISSING_WORDS,
  derivesSeries,
  factOf,
  SCATTER_MAX_RADIUS,
  SCATTER_MIN_RADIUS,
  WITHHELD_MARK_SIZE,
  WITHHELD_WORD,
  capitalise,
  isWithheldRow,
  presentValueOf,
  scatterChannel,
  seriesFieldsOf,
  sortApplies,
  sortedRows,
  stringOf,
} from './spec.js';
import {
  SUMMARY_MAX_ANNOTATIONS_NAMED,
  SUMMARY_MAX_NAME_CHARS,
  SUMMARY_MAX_SERIES_NAMED,
  clampText,
  scaleClauses,
  summaryKindWords,
  summaryOf,
  withheldClause,
} from './summary.js';
import type { Trace } from './trace.js';
import { pairwise, traceBand, traceBandOn, traceLine, tracePieces, traceThrough } from './trace.js';
import { isLogarithmic, placeOn, scaleDomain } from './valueScale.js';

// ─── The lowering ─────────────────────────────────────────────────────────────

/**
 * Lower a resolved chart spec + data rows to a canonical `DrawingSpec`.
 * Lowered arms: `Bar` (grouped + stacked), `Line`, `Area` (overlaid + stacked),
 * `Scatter` (linear numeric x), `Pie` and `Donut` (polar, single-series),
 * `Histogram` (rows that are bins already, Phase 3127), `Heatmap`
 * (Phase 2655 — a cell grid under a declared scale, `heatmap.ts`), and `BoxPlot`,
 * `RangeBar`, `Treemap`, `Sankey` and `Choropleth` (`marks.ts`).
 * `stacked: true` on a kind where stacking is meaningless (`Line`, `Scatter`,
 * `Pie`) is ignored — the flag only changes `Bar` / `Area` geometry.
 * An EMPTY `yFields` reads the series off the rows — every numeric column but
 * `xField`, named by column, in the order `columns` states and else Ordinal
 * (Phases 2568 and 2976, WIRE_FORMAT §3.6.29) — and then lowers exactly as the chart naming those columns would.
 * More derived series than {@link MAX_DERIVED_SERIES} is a typed refusal (the
 * refusal drawing), never a truncation.
 * Wrap the result in a node with {@link lowerNode}.
 */
export const lower = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  style?: ChartLowerStyle,
): DrawingSpec => lowering(spec, rows, style).drawing;

/**
 * {@link lower}, and what that lowering measured of its own legibility (Phase
 * 3124, WIRE_FORMAT §3.6.46): the same drawing from the same one pass. A chart
 * the cost caps refuse has no layout, so it answers with its refusal beside the
 * refusal drawing.
 */
export const tryLowerWithDiagnostics = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  style?: ChartLowerStyle,
): ChartLoweringResult => {
  const lowered = lowering(spec, rows, style);
  return 'refusal' in lowered
    ? lowered
    : { drawing: lowered.drawing, diagnostics: diagnosticsOf(lowered.measure()) };
};

const lowering = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  style: ChartLowerStyle | undefined,
): Lowering => {
  if (spec.kind === 'Heatmap') return lowerHeatmap(spec, rows);
  const settled = settledSpec(spec);
  return loweringOf(
    settled,
    derivesSeries(settled) ? seriesFieldsOf(settled, rows) : undefined,
    rows,
    style,
    WHOLE_VIEW,
  );
};

/** Phase 3059 — the lowering of a settled spec in a reader's `view` (Phase 3128), whose
 * derived series `fields` are already read (`seriesFieldsOf`; `undefined` where it states
 * them): past {@link MAX_DERIVED_SERIES} the refusal drawing. `rows` may be in the
 * declared order already (`sortedRows`): the order is stable, so ordering them again
 * leaves them as they are. */
export const loweringOf = (
  spec: ChartLowerSpec,
  fields: readonly string[] | undefined,
  rows: readonly ChartRow[],
  style: ChartLowerStyle | undefined,
  view: ChartView,
): Lowering => {
  if (spec.kind === 'Heatmap') return lowerHeatmap(spec, rows);
  if (chartDrawsMarks(spec.kind)) {
    const sorted = sortedRows(spec, rows);
    const read = admittedMarks(spec, rows, sorted);
    return 'refusal' in read
      ? refused(spec, read)
      : lowerMarks(
          spec,
          sorted,
          read,
          (names, values, extra) => laneFrame(spec, names, values, style, extra),
          (lo, hi) => {
            const d = scaleDomain(spec.yScale, lo, hi);
            const ax = axisOver(
              {
                axisUnitMode: style?.axisUnitMode ?? 'Words',
                minUnitExponent: style?.displayUnitMinExponent ?? DISPLAY_UNIT_MIN_EXPONENT,
              },
              spec.valueFormat,
              false,
              spec.yScale,
              d,
            );
            return {
              ticks: d.ticks.map((t) => [t, ax.yTickText(t)] as const),
              niceLo: ax.niceLo,
              niceHi: ax.niceHi,
              place: ax.place,
              words: ax.tipValueText,
            };
          },
        );
  }
  if (fields === undefined) return lowerAdmitted(spec, rows, style, view);
  return fields.length > MAX_DERIVED_SERIES
    ? refused(spec, tooManySeries(fields.length, MAX_DERIVED_SERIES))
    : lowerAdmitted({ ...spec, yFields: [...fields] }, rows, style, view);
};

/** An admitted series chart: what it is refused for (`refusalOf`), and never drawn in
 * part; faceted, the grid (Phase 2843); else one chart. */
const lowerAdmitted = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  style: ChartLowerStyle | undefined,
  view: ChartView,
): Lowering => {
  const refusal = refusalOf(spec, rows);
  if (refusal !== undefined) return refused(spec, refusal);
  const field = facetApplies(spec);
  return field === undefined
    ? lowerSeries(
        spec,
        rows,
        style,
        chartNoWindow(spec) === undefined ? view : { ...view, window: undefined },
        undefined,
        layoutClausesOf(spec),
      )
    : lowerFaceted(spec, field, rows, style, view.muted);
};

/**
 * The series cap a derived list is held to — the reference host's
 * `ChartLimits.defaults.MaxSeries`. 32 exceeds any legible categorical palette,
 * so a chart past it is already unreadable.
 */
export const MAX_DERIVED_SERIES = 32;

/** Phase 2809 — the maximal runs of consecutive indices `0 .. n-1` for which
 * `present` holds, as `[first, last]` pairs in order. A Line or an Area draws
 * each run exactly as it drew a whole series before. */
const presentRuns = (n: number, present: (i: number) => boolean): (readonly [number, number])[] => {
  const runs: (readonly [number, number])[] = [];
  let start = -1;
  for (let i = 0; i <= n; i++) {
    if (i < n && present(i)) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      runs.push([start, i - 1] as const);
      start = -1;
    }
  }
  return runs;
};

// Stage 1 (the reference's `seriesData`) — the rows read into series, the stacking
// rule, the annotation members and the value extent.
const seriesData = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  style: ChartLowerStyle | undefined,
  mutedSeries: readonly number[],
  /** The row each handle names (`rowsNamed`). */
  named: readonly number[] = [],
) => {
  const axisUnitMode: ChartAxisUnitMode = style?.axisUnitMode ?? 'Words';
  const minUnitExponent = style?.displayUnitMinExponent ?? DISPLAY_UNIT_MIN_EXPONENT;
  const categories = rows.map((r) => stringOf(r, spec.xField));
  const n = rows.length;

  // Phase 2809 (D38) — a withheld row's values are never read, so they join the
  // missing ones as `undefined` here and every reader below treats them alike;
  // only the placeholder marks and the summary ask which of the two it was.
  const withheld = rows.map((r) => isWithheldRow(spec.withheldField, r));
  const plotted = plottedSeries(spec);
  const normalized = normalizedApplies(spec, plotted);
  /** Phase 3128 (D92) — whether a reader has muted each series. A muted one keeps its
   * slot, its colour and its legend entry, and has no value anywhere. */
  const muted = plotted.map((_, j) => mutedSeries.includes(j));
  const readSeries = (s: PlottedSeries): (number | undefined)[] =>
    rows.map((r, i) => (withheld[i] ? undefined : presentValueOf(r, s.field)));
  const series: (number | undefined)[][] = plotted.map((s, j) =>
    muted[j] ? rows.map(() => undefined) : readSeries(s),
  );
  const m = series.length;

  // Stacking applies to bars and areas only (Phase 637), and a stack is one
  // mark's, on one axis, in one group (Phase 3126): series that name no group
  // share the unnamed one. Values stack as-is by plain cumulative sum per
  // category — deterministic and total; a negative value simply lowers the
  // running sum (mixed-sign stacks are a validation concern, not a lowering one).
  const stacks: number[][] = [];
  /** The bar slots of a category, in first-appearance order: the series of one
   * stack share one, and any other bar series has its own. */
  const slots: number[][] = [];
  const stackOf = new Map<string, number[]>();
  plotted.forEach((s, j) => {
    const key = JSON.stringify([s.kind, s.secondary, s.stackGroup ?? null]);
    const held = s.stacked ? stackOf.get(key) : undefined;
    if (held !== undefined) {
      held.push(j);
      return;
    }
    const members = [j];
    if (s.stacked) {
      stackOf.set(key, members);
      stacks.push(members);
    }
    if (s.kind === 'Bar') slots.push(members);
  });

  /** Where each value is drawn from and to: `0` to the value, or its stack's
   * running sums either side of it, a share of the stack's total under
   * `normalized`. `undefined` draws nothing: a value missing or withheld, and a
   * share of a total of zero. */
  const spans: (readonly [number, number] | undefined)[][] = series.map((values) =>
    values.map((v) => (v === undefined ? undefined : ([0.0, v] as const))),
  );
  /** The number each value is read out as: itself, or its share. */
  const shown: (number | undefined)[][] = series.map((values) => [...values]);

  // Per stack and category, the running sums across its series, from 0. A missing
  // or withheld value adds nothing (Phase 2809): the stack is a sum of what is
  // drawn. Under `normalized` every sum is taken over the stack's total, so the
  // last is 1 exactly, and a total of zero has no shares to draw.
  for (const stack of stacks)
    for (let i = 0; i < n; i++) {
      const sums = [0.0];
      for (const j of stack) sums.push(sums[sums.length - 1]! + (series[j]![i] ?? 0.0));
      const total = sums[stack.length]!;
      stack.forEach((j, k) => {
        const v = series[j]![i];
        if (v === undefined) return;
        if (!normalized) spans[j]![i] = [sums[k]!, sums[k + 1]!];
        else {
          spans[j]![i] = total > 0.0 ? [sums[k]! / total, sums[k + 1]! / total] : undefined;
          shown[j]![i] = total > 0.0 ? v / total : undefined;
        }
      });
    }

  // Hoisted here (Phase 1490): the annotation slots below are neutralised on the
  // polar arm, so the answer is needed before the value domain rather than after
  // it.
  const isPie = spec.kind === 'Pie' || spec.kind === 'Donut';

  /** Phase 3127 (D91) — each `Histogram` bin's start and end; empty for any other kind. */
  const { binEndField } = spec;
  const bins: (readonly [number, number])[] =
    binEndField === undefined
      ? []
      : rows.map((r) => [
          presentValueOf(r, spec.xField) ?? NaN,
          presentValueOf(r, binEndField) ?? NaN,
        ]);
  /** What each category is called in words: its key, or a bin's two bounds. */
  const names =
    binEndField === undefined
      ? categories
      : categories.map((c, i) => `${c}${INTERVAL_DASH}${stringOf(rows[i]!, binEndField)}`);

  // ── Data-addressed annotations (Phase 1490 — §4l) ──────────────────────────
  //
  // The reference lines, in DOCUMENT ORDER, which is what `<n>` in the mark id
  // `annotation|reference|<n>` indexes. The index is per CASE, so a later member
  // of a different case never renumbers one of these.
  //
  // PIE IS EXCLUDED, and neutralised rather than half-applied: the polar arm has
  // no value axis, so a value-axis address names nothing there.
  //
  // A NON-FINITE VALUE IS DROPPED HERE, and the lowering stays TOTAL. It cannot
  // arrive from the wire (the decoder refuses it) and it is refused pre-emit on
  // the authoring path, so this filter is the third gate and not the first: what
  // it buys is that a lowering handed one anyway draws the chart it can rather
  // than taking the nice-domain, every gridline and every mark to NaN. Phase 3126
  // — an axis of shares runs from 0 to 1, so an address outside it names no place
  // on the chart and is dropped with the non-finite ones.
  const addressable = (v: number): boolean =>
    Number.isFinite(v) &&
    (!normalized || (v >= 0.0 && v <= 1.0)) &&
    (spec.yScale?.kind !== 'Log10' || v > 0.0);
  const annotationsDeclared = spec.annotations ?? [];
  const linesOf = (
    annotations: readonly ChartAnnotation[],
  ): readonly (readonly [number, TextSource | undefined])[] =>
    isPie
      ? []
      : annotations.flatMap((a) =>
          a.kind === 'ReferenceLine' && addressable(a.value) ? [[a.value, a.label] as const] : [],
        );
  const referenceLines = linesOf(annotationsDeclared);
  /** Phase 3129 (D94) — how many of those the chart states itself. The rest are its handles'
   * own, which `withHandleLines` put after them and a reader may move to the top of the
   * axis, so their labels need somewhere to go there. */
  const statedLines = linesOf(
    annotationsDeclared.slice(0, annotationsDeclared.length - lineHandles(spec).length),
  ).length;

  // ── Range bands (Phase 1492 — §4l) ─────────────────────────────────────────
  //
  // The band subsequence in DOCUMENT ORDER, carrying its per-case index — `<n>`
  // in `annotation|band|<n>` — because the two arms are resolved in two different
  // places and a band's identity must not depend on which. A value band's ends
  // must join the value domain HERE, before the axis is nice-d; an x band's
  // addresses cannot be resolved until the axis form is known, further down.
  // Numbering once, over the whole case, is what keeps the two halves from
  // inventing two orderings of one list.
  const rangeBandsDeclared: readonly (readonly [
    number,
    ChartAnnotationRange,
    TextSource | undefined,
  ])[] = isPie
    ? []
    : annotationsDeclared
        .flatMap((a) => (a.kind === 'RangeBand' ? [[a.range, a.label] as const] : []))
        .map(([range, lbl], i) => [i, range, lbl] as const);

  /** The VALUE-axis bands, as `(index, lo, hi, label)` in the axis's own units.
   * `lo`/`hi` are the pair NORMALISED, not the pair as authored: an unordered
   * pair is refused at the wire boundary and pre-emit, so what reaches here
   * backwards came through a construction site neither gate sits on — and the
   * lowering's job at that point is to stay TOTAL and draw the region the author
   * named. A non-finite end drops the WHOLE band rather than half of it: half a
   * band is not a smaller claim, it is a different one. */
  const valueBands: readonly (readonly [number, number, number, TextSource | undefined])[] =
    rangeBandsDeclared.flatMap(([i, range, lbl]) =>
      range.kind === 'ValueRange' && addressable(range.from) && addressable(range.to)
        ? [[i, Math.min(range.from, range.to), Math.max(range.from, range.to), lbl] as const]
        : [],
    );

  // ── The mark channels (Phase 2654, D39) ────────────────────────────────────
  //
  // A withheld row reads NO channel value: its interval and its size are values
  // of the datum, so they are withheld with it (the path order is a position,
  // read below on its own terms).
  const readChannel = (field: string): (number | undefined)[] =>
    rows.map((r, i) => (withheld[i] ? undefined : presentValueOf(r, field)));
  const intervals: (readonly [number, number] | undefined)[][] = plotted.map((s, j) => {
    if (s.interval === undefined || muted[j]) return rows.map(() => undefined);
    const los = readChannel(s.interval.low);
    const his = readChannel(s.interval.high);
    return los.map((lo, i) => {
      const hi = his[i];
      return lo !== undefined && hi !== undefined
        ? ([Math.min(lo, hi), Math.max(lo, hi)] as const)
        : undefined;
    });
  });
  // Phase 3126 — a drawn value's fact id: its fact cell as the text a category is
  // read as. An empty cell names no fact, and a value with no mark of its own
  // (missing, withheld, a share of nothing) carries none.
  const facts: (string | undefined)[][] = plotted.map(({ factField }, j) =>
    rows.map((r, i) => (spans[j]![i] === undefined ? undefined : factOf(factField, r))),
  );
  const sizeField = scatterChannel(spec, spec.sizeField);
  const sizes: (number | undefined)[] =
    sizeField === undefined
      ? []
      : readChannel(sizeField).map((v) => (v !== undefined && v >= 0.0 ? v : undefined));
  // The path order is read off every row, withheld or not: it is WHERE the row
  // sits on the path, and a withheld row's missing point then BREAKS the path.
  const pathField = scatterChannel(spec, spec.pathField);
  const pathKeys: (number | undefined)[] =
    pathField === undefined ? [] : rows.map((r) => presentValueOf(r, pathField));
  // A vertical line at a NUMERIC x: a Scatter's, or a Histogram's.
  const referenceLinesX: readonly (readonly [number, TextSource | undefined])[] =
    (spec.kind === 'Scatter' && !isTimeScale(spec)) || spec.kind === 'Histogram'
      ? annotationsDeclared.flatMap((a) =>
          a.kind === 'ReferenceLineX' && Number.isFinite(a.value)
            ? [[a.value, a.label] as const]
            : [],
        )
      : [];

  /** What the series of one axis are drawn across: both ends of every value, and —
   * Phase 2654 — of every interval, on the rule the annotations below state. An axis
   * scaled any other way than from zero (Phase 3127, D91) carries lines and points
   * alone, whose value is their one end. */
  const drawnOn = (secondary: boolean): number[] => {
    const fromZero = (secondary ? spec.y2Scale : spec.yScale) === undefined;
    const drawn = plotted.flatMap((s, j) =>
      s.secondary === secondary
        ? [
            ...(fromZero ? [] : series[j]!.filter((v) => v !== undefined)),
            ...[...(fromZero ? spans[j]! : []), ...intervals[j]!].flatMap((ends) => ends ?? []),
          ]
        : [],
    );
    // An axis whose every series is muted keeps the numbers it had, rather than taking
    // ticks nothing is read against (Phase 3128, D92).
    return drawn.length > 0
      ? drawn
      : plotted.flatMap((s, j) =>
          muted[j] && s.secondary === secondary ? readSeries(s).filter((v) => v !== undefined) : [],
        );
  };

  /** The extent of what an axis holds; with nothing on it, a decade where it is
   * logarithmic. */
  const extentOr = (
    scale: ChartYScale | undefined,
    values: readonly number[],
  ): readonly [number, number] =>
    values.length > 0
      ? extentOf(values)
      : scale?.kind === 'Log10'
        ? [1.0, 10.0]
        : [0.0, scale?.kind === 'FitData' ? 1.0 : 0.0];

  // Phase 3129 (D94) — what a reader may drag, each found on the data. An axis reaches both
  // ends of each, so that no drag between them moves it.
  const handles = drawnHandles(spec, rows, named, plotted, muted);
  const reachedOn = (secondary: boolean): number[] =>
    handles.flatMap(({ handle, point, ends }) =>
      (
        point === undefined
          ? handle.moves.kind === 'ReferenceLine' && !secondary
          : plotted[point[0]]!.secondary === secondary
      )
        ? [...ends]
        : [],
    );
  /** The x places the axis reaches for a handle's two ends. */
  const handleReach = handles.flatMap(({ handle: { moves }, ends }) =>
    moves.kind === 'ReferenceLineX' || moves.kind === 'EventMarker' ? [...ends] : [],
  );

  const [dataMin, dataMax] = extentOr(spec.yScale, [
    ...drawnOn(false),
    ...reachedOn(false),
    // §4l rule 3 — AN ADDRESS PARTICIPATES IN THE DOMAIN IT ADDRESSES, on the
    // same terms the series data does, and BEFORE the axis is nice-d. A
    // threshold above every bar is still drawn, and the axis says so; clamping
    // the line to the data's own domain would draw a line at a value that is not
    // the value declared, which is worse than not drawing it at all.
    ...referenceLines.map(([v]) => v),
    // Phase 1492 — a value band's BOTH ends join the domain, on exactly the same
    // rule. Clipping it at the data's own maximum would draw a band that ends
    // where the author did not end it.
    ...valueBands.flatMap(([, lo, hi]) => [lo, hi]),
  ]);
  // The right axis spans its own series alone: an annotation addresses the left.
  const rightExtent = plotted.some((s) => s.secondary)
    ? extentOr(spec.y2Scale, [...drawnOn(true), ...reachedOn(true)])
    : undefined;
  return {
    rows,
    axisUnitMode,
    minUnitExponent,
    categories,
    n,
    withheld,
    series,
    m,
    muted,
    plotted,
    normalized,
    slots,
    spans,
    shown,
    facts,
    isPie,
    names,
    bins,
    annotationsDeclared,
    referenceLines,
    statedLines,
    rangeBandsDeclared,
    valueBands,
    intervals,
    handles,
    handleReach,
    sizeField,
    sizes,
    pathField,
    pathKeys,
    referenceLinesX,
    dataMin,
    dataMax,
    rightExtent,
  };
};
export type SeriesData = ReturnType<typeof seriesData>;

/** The chart as a reader has it: its rows read without the muted series and, Phase 3129
 * (D94), with each value a handle holds in place of the cell or the line it moves, so the
 * marks, their words and the readout all say it.
 *
 * The rows keep the order their own values gave them, and the axes keep the extent of the
 * chart at rest, which reaches both ends of every handle: nothing but the moved value moves
 * under a drag. */
const viewedData = (
  declared: ChartLowerSpec,
  sourceRows: readonly ChartRow[],
  style: ChartLowerStyle | undefined,
  { muted, held = [] }: ChartView,
): readonly [ChartLowerSpec, SeriesData] => {
  // Phase 2654 (D39) — a declared order is applied BEFORE layout, so every stage reads the
  // rows in it and nothing else needs to know.
  const rows = sortedRows(declared, sourceRows);
  const resting = withHandleLines(declared, []);
  const named = rowsNamed(declared, sourceRows, rows);
  const rest = seriesData(resting, rows, style, muted, named);
  if (held.length === 0) return [resting, rest];
  const spec = withHandleLines(declared, held);
  const moved = movedCells(spec, rows, named, rest.plotted, held);
  const data = seriesData(spec, movedRows(rows, rest.plotted, moved), style, muted, named);
  // A low and a high measured about the value that was there say nothing of the one that
  // is, and neither does the fact it was drawn from.
  const without = <T>(cells: (T | undefined)[][]): (T | undefined)[][] =>
    cells.map((column, j) =>
      column.map((cell, i) =>
        moved.some(({ series, row }) => series === j && row === i) ? undefined : cell,
      ),
    );
  return [
    spec,
    {
      ...data,
      dataMin: rest.dataMin,
      dataMax: rest.dataMax,
      rightExtent: rest.rightExtent,
      intervals: without(data.intervals),
      facts: without(data.facts),
      handles: rest.handles.map((h) => ({
        ...h,
        now: held.find(([i]) => i === h.index)?.[1] ?? h.now,
      })),
    },
  ];
};

/** Phase 3126 (D90) — two axes on one set of gridlines. Each keeps its own nice
 * step, and both take the larger count of steps above zero and the larger count
 * below it, so zero is at one height and every tick of either is level with a
 * tick of the other. The ticks are whole steps, unrounded: a rate's step is often
 * finer than the two decimals `niceDomain` rounds its own to. */
const levelledDomains = (left: Domain, right: Domain): readonly [Domain, Domain] => {
  const steps = (end: number, step: number): number => Math.round(end / step);
  const below = Math.max(steps(-left.niceLo, left.step), steps(-right.niceLo, right.step));
  const above = Math.max(steps(left.niceHi, left.step), steps(right.niceHi, right.step));
  const levelled = ({ step }: Domain): Domain => ({
    niceLo: -below * step,
    niceHi: above * step,
    step,
    ticks: Array.from({ length: below + above + 1 }, (_, i) => (i - below) * step),
  });
  return [levelled(left), levelled(right)];
};

// Stage 2 (`valueAxis`) — the nice value domain, its ticks, the display unit and
// the tick text and tooltips that format a value; and the same again for the right
// axis, where a series is read against one.
const valueAxis = (spec: ChartLowerSpec, data: SeriesData) => {
  const { normalized, dataMin, dataMax, rightExtent } = data;
  // Bars + lines share a zero-anchored domain — deterministic + honest for
  // bars. Stacked domains come from the cumulative partial sums, so the axis
  // covers the stack totals, never a single series' range. An axis of shares is 0
  // to 1 whatever was drawn on it.
  const domain = normalized
    ? scaleDomain(undefined, 0.0, 1.0)
    : scaleDomain(spec.yScale, dataMin, dataMax);
  const format: Format | undefined = normalized ? { kind: 'Percent' } : spec.valueFormat;
  if (rightExtent === undefined)
    return {
      ...axisOver(data, format, normalized, spec.yScale, domain),
      right: undefined,
      sharedZero: true,
    };
  // Two axes that both run from zero meet at it. Where either is scaled another way
  // (Phase 3127, D91) there is no zero for them to share, so each keeps its own ticks,
  // and no one line marks it.
  const sharedZero = spec.yScale === undefined && spec.y2Scale === undefined;
  const domain2 = scaleDomain(spec.y2Scale, ...rightExtent);
  const [left, right] = sharedZero ? levelledDomains(domain, domain2) : [domain, domain2];
  return {
    ...axisOver(
      data,
      format,
      normalized,
      spec.yScale,
      // No tick, and so no gridline, stands for a share that cannot be.
      normalized ? { ...left, ticks: left.ticks.filter((t) => t >= 0.0 && t <= 1.0) } : left,
    ),
    right: axisOver(data, spec.y2Format, false, spec.y2Scale, right),
    sharedZero,
  };
};
export type ValueAxis = ReturnType<typeof valueAxis>;
/** One of the chart's value axes: the left, or the right. */
type ValueAxisCore = ReturnType<typeof axisOver>;

/** One value axis over a settled domain, writing through `valueFormat`. With
 * `shares` it measures them, and a readout gives one to a tenth of a percent. */
const axisOver = (
  { axisUnitMode, minUnitExponent }: Pick<SeriesData, 'axisUnitMode' | 'minUnitExponent'>,
  valueFormat: Format | undefined,
  shares: boolean,
  scale: ChartYScale | undefined,
  { niceLo, niceHi, step: yStep, ticks }: Domain,
) => {
  // ── Value-axis number formatting (Phase 876) ──
  // The declared meaning (`valueFormat`) chooses the arms; the style
  // chooses whether a large magnitude is stated once as a display unit; the
  // tick STEP chooses the precision. The unit is resolved from the PRINTED
  // magnitude, so a `Percent` axis is measured after its x100.
  const logarithmic = isLogarithmic(scale);
  const resolvedUnit = resolveDisplayUnit(
    axisUnitMode,
    minUnitExponent,
    valueFormat,
    Math.max(Math.abs(niceLo), Math.abs(niceHi)) * formatValueScale(valueFormat),
  );
  // Phase 3127 (D91) — a logarithmic axis has no one unit its ticks share: each takes its
  // own letter. A fitted one may span so little of its values' size that the unit would
  // take three decimals to tell two ticks apart, and then the plain numbers are shorter.
  const tooFine =
    scale?.kind === 'FitData' &&
    dpsOfStep((yStep * formatValueScale(valueFormat)) / resolvedUnit.divisor) > 2;
  const yDisplayUnit = logarithmic || tooFine ? NO_DISPLAY_UNIT : resolvedUnit;
  const lettered = axisUnitMode !== 'Off' && resolvedUnit !== NO_DISPLAY_UNIT;
  const yTickText = (v: number): string => {
    if (logarithmic) return decadeTickText(valueFormat, lettered, v);
    const text = formatValue(valueFormat, yDisplayUnit.divisor, yDisplayUnit.dropSymbol, yStep, v);
    return text + yDisplayUnit.tickSuffix;
  };

  // ── Hover readout (Phase 883) ────────────────────────────────────────────
  //
  // THE TIP IS WHERE FULL PRECISION LIVES. A printed data label (Phase 881)
  // goes through `yTickText` — the axis's own formatter, step precision and
  // display unit — and reads ROUGHLY WHERE. The tip answers the other
  // question, WHAT EXACTLY IS THIS, so it takes the opposite three decisions:
  // UNSCALED by the display unit (a tooltip has no unit slot beside it), the
  // DATUM's own precision rather than the tick step's (an explicit
  // `Format.Number`/`Percent` precision still wins — a declared precision is a
  // statement about the data, not the axis), and the currency symbol KEPT (the
  // ticks drop it because the axis-unit label states it once).
  //
  // Passing `v` as the step is what selects the datum's own precision:
  // `formatValue` derives decimals from the step when no explicit precision is
  // declared, so step = value gives the fewest decimals that reproduce it.
  //
  // Phase 3126 — a SHARE is a quotient, with no precision of its own to give, so
  // its readout states one: a tenth of a percent.
  const tipFormat: Format | undefined = shares ? { kind: 'Percent', decimals: 1 } : valueFormat;
  const tipValueText = (v: number): string => exactValueText(tipFormat, v);

  /** The readout for a PER-DATUM mark (bar, stack segment, wedge, scatter
   * point): "Series · Category · value". Both leading parts are untrusted
   * strings straight off the data feed — the renderer's XML escape is what
   * makes that safe. The series name is the one the LEGEND gives it
   * (`PlottedSeries.words`), not the capitalised axis title. */
  const datumTip = (
    seriesField: string,
    categoryKey: string,
    v: number,
    style: DrawStyle,
  ): DrawStyle =>
    withTip(
      `${seriesField}${TIP_SEPARATOR}${categoryKey}${TIP_SEPARATOR}${tipValueText(v)}`,
      style,
    );

  /** The readout for a SERIES-LEVEL mark (a line, an area band or its edge).
   * THE TIP'S GRANULARITY FOLLOWS THE MARK'S IDENTITY GRANULARITY — one
   * element IS the whole series, and SVG resolves a tooltip per ELEMENT, so a
   * single `<title>` cannot honestly report one point's value: whichever was
   * chosen would show for a hover anywhere along the line. */
  const seriesTip = (seriesField: string, style: DrawStyle): DrawStyle =>
    withTip(seriesField, style);

  /** Phase 2654 — a datum's readout with a trailing part (a sized point's size). */
  const datumTipWith = (
    seriesField: string,
    categoryKey: string,
    v: number,
    suffix: string,
    style: DrawStyle,
  ): DrawStyle =>
    withTip(
      `${seriesField}${TIP_SEPARATOR}${categoryKey}${TIP_SEPARATOR}${tipValueText(v)}${TIP_SEPARATOR}${suffix}`,
      style,
    );

  /** Phase 2654 — an interval's readout: "Series · Category · low – high". */
  const intervalTip = (
    seriesField: string,
    categoryKey: string,
    lo: number,
    hi: number,
    style: DrawStyle,
  ): DrawStyle =>
    withTip(
      `${seriesField}${TIP_SEPARATOR}${categoryKey}${TIP_SEPARATOR}${tipValueText(lo)}${INTERVAL_DASH}${tipValueText(hi)}`,
      style,
    );
  return {
    niceLo,
    niceHi,
    ticks,
    yDisplayUnit,
    yTickText,
    /** A value as every readout writes it. */
    tipValueText,
    datumTip,
    seriesTip,
    datumTipWith,
    intervalTip,
    scale,
    /** Where a value stands along the axis, in units a linear rule can place. */
    place: placeOn(scale),
    dated: undefined as DatedTicks | undefined,
  };
};

/** Phase 3130 (D95) — how an axis of dates that runs ACROSS writes its ticks: each one's own
 * words, and those of the day it is in where they go in a row beneath. */
interface DatedTicks {
  readonly text: (v: number) => string;
  readonly dayText: ((v: number) => string) | undefined;
}

// Stage 3 (`categoryAxis`) — scatter and temporal detection, the x annotation
// positions, and the continuous x domain with its ticks.
const categoryAxis = (
  spec: ChartLowerSpec,
  data: SeriesData,
  declaredWindow: ChartWindow | undefined,
) => {
  const {
    rows,
    categories,
    bins,
    isPie,
    annotationsDeclared,
    rangeBandsDeclared,
    referenceLinesX,
  } = data;
  // ── Linear x-scale (Phase 636 — the Scatter arm's numeric x axis) ──
  // Scatter reads the x-field NUMERICALLY and plots on a linear x-domain (the
  // first non-band x-scale arm). The domain is NOT zero-anchored — a scatter's
  // x range carries no baseline semantics (the y domain stays zero-anchored
  // with the other arms, deliberately: one shared y-domain rule).
  const isNumericX = chartHasNumberAxis(spec);

  // ── Temporal x-scale (Phase 882 — the SECOND non-band x-scale) ──
  //
  // DECLARED, never inferred. `xScale: 'Temporal'` is the author saying "this
  // column is dates"; the language then GROUNDS that claim against the
  // statically-known column type (FUARAN097) wherever it can. Inference was the
  // alternative and is wrong twice over: the schema is statically known only for
  // an embedded table with an EMPTY pipeline (FUARAN086's window), so an
  // inferred axis would make the same tree draw a band axis or a temporal one
  // depending on where its rows came from — a picture that depends on data
  // PROVENANCE — and sniffing the cell strings for an ISO-8601 shape is the
  // guess-dressed-as-a-rule §4e refused. Absent is `'Category'`, which is every
  // pre-882 chart, byte-for-byte.
  //
  // Pie is excluded because it HAS no x axis: a temporal declaration there is
  // dead intent the polar arm cannot honour, and neutralising it here keeps the
  // pie geometry free of a scale it never reads.
  const isTemporal = drawsTimeAxis(spec);
  const isInstant = isTemporal && spec.xScale === 'Instant';

  // Each row's x as a DAY NUMBER — or an instant's milliseconds (Phase 3127) — read off the same string projection the band
  // arms label with — which is exactly the canonical ISO-8601 form a date /
  // timestamp cell carries through the row bridge. So the mark identity keeps
  // the ISO string while the geometry uses the integer, and neither has to be
  // derived from the other.
  const timeValues: number[] = isTemporal
    ? categories.map((c) => chartTimePlace(spec, c) ?? 0.0)
    : [];

  // ── Event markers (Phase 1491 — §4l) ───────────────────────────────────────
  //
  // The vertical half of the annotation family, in DOCUMENT ORDER within its own
  // case — which is what `<n>` in the mark id `annotation|event|<n>` indexes, and
  // why a reference line landing between two of these never renumbers them.
  //
  // ONE FORM PER CHART, which is what lets the resolved address be a single
  // number. §4l rule 1 admits a `Category` key on a BAND axis and a `Date` under
  // a TEMPORAL one, and those two axes are mutually exclusive — so every marker
  // this lowering admits carries the chart's one form, and the number is a BAND
  // INDEX under `bandX` and the axis's own unit, a day or a millisecond, under
  // `isTemporal`.
  //
  // PIE IS NEUTRALISED and Scatter's numeric x admits neither form: a polar arm
  // has no x axis at all, and a continuous NUMERIC x has neither bands to name
  // nor a calendar to name a day in.
  //
  // THE DROPS HERE ARE THE THIRD GATE, not the first — a mismatched form, an
  // unparseable date and an ungrounded key are all refused upstream. A DUPLICATED
  // key resolves to the FIRST matching band, deterministically: the picture is
  // then well-defined even though the validator is right to refuse it.
  const bandX = !isTemporal && !isNumericX && !isPie;

  const resolveAnnotationX = (at: ChartAnnotationX): number | undefined => {
    if (at.kind === 'Category' && bandX) {
      const i = categories.indexOf(at.key);
      return i < 0 ? undefined : i;
    }
    if (at.kind === 'Date' && isTemporal) return chartTimePlace(spec, at.iso);
    return undefined;
  };

  const eventMarkers: readonly (readonly [number, TextSource | undefined])[] =
    annotationsDeclared.flatMap((a) => {
      if (a.kind !== 'EventMarker') return [];
      const at = resolveAnnotationX(a.at);
      return at === undefined ? [] : [[at, a.label] as const];
    });

  /** The X-AXIS bands (Phase 1492), as `(index, from, to, label)` with the two
   * addresses RESOLVED to the chart's one form, exactly as `eventMarkers`
   * resolves its single address and for the same reason.
   *
   * BOTH ENDS MUST BE THE SAME FORM. A `Category` paired with a `Date` is a
   * mismatch the validator refuses; here it simply yields no band, because half a
   * pair addresses no interval. The pair is NORMALISED, on `valueBands`'
   * argument. */
  const xBands: readonly (readonly [number, number, number, TextSource | undefined])[] =
    rangeBandsDeclared.flatMap(([i, range, lbl]) => {
      if (range.kind !== 'XRange') return [];
      const a = resolveAnnotationX(range.from);
      const b = resolveAnnotationX(range.to);
      return a === undefined || b === undefined
        ? []
        : [[i, Math.min(a, b), Math.max(a, b), lbl] as const];
    });

  // The x axis is CONTINUOUS (Phase 903's split) on exactly two arms: a
  // Scatter's or a Histogram's numeric x, and a temporal x. Everything keyed off this — tick
  // marks AT the value, vertical gridlines, marks placed by value rather than by
  // band index — follows from that one property rather than from a list of kinds.
  const isContinuousX = isNumericX || isTemporal;

  const xValues = isTemporal
    ? timeValues
    : spec.kind === 'Histogram'
      ? bins.map(([lo, hi]) => (lo + hi) / 2.0)
      : isNumericX
        ? // A MISSING x (Phase 2809) has no position: it is NaN here, read by
          // nothing but the domain's filter below and the marks' skip.
          rows.map((r) => presentValueOf(r, spec.xField) ?? NaN)
        : [];

  // ── The window (Phase 3128, D92) ──────────────────────────────────────────
  //
  // A zoomed chart is every row placed over a shorter axis and then cut at the plot's
  // edges (`cutToX`), so what is drawn inside the window is what the whole chart draws
  // there, and a line runs on towards its next point outside. The window's ends are the
  // axis's ends: nothing widens them.
  /** Where an end of a window falls on the axis. */
  const placeOf = (stop: ChartStop): number | undefined => {
    if (isTemporal) return typeof stop === 'string' ? chartTimePlace(spec, stop) : undefined;
    if (isNumericX) return typeof stop === 'number' && Number.isFinite(stop) ? stop : undefined;
    const at = categories.indexOf(typeof stop === 'string' ? stop : formatNum(stop));
    return at < 0 ? undefined : at;
  };
  /** Each row's own stretch of the axis: a point, except for a bin. */
  const places: readonly Span[] =
    bins.length > 0
      ? bins
      : isContinuousX
        ? xValues.map((x) => [x, x] as const)
        : categories.map((_, i) => [i, i] as const);
  /** The window the axis is drawn over, as places on it: `undefined` is the whole. */
  const window =
    declaredWindow !== undefined && (bandX || isContinuousX)
      ? resolveWindow(isContinuousX, placeOf, places, declaredWindow)
      : undefined;

  /** Whether the window holds a row. */
  const holds = (i: number): boolean =>
    window === undefined || (places[i]![0] >= window[0] && places[i]![1] <= window[1]);

  /** §4l rule 3 on the X axis — A TEMPORAL ADDRESS ENTERS THE EXTENT, before the
   * ticks are chosen, on the same terms the row dates do. A launch marked a month
   * after the last datum is still drawn, and the axis says so; a recession band
   * whose end lies past the last datum would otherwise be silently truncated at
   * the plot's right edge, which reads as the recession ENDING there.
   *
   * A CATEGORY ADDRESS WIDENS NOTHING, and the asymmetry is §4l's rather than an
   * inconsistency: a band axis's domain IS the set of keys in the rows, so a key
   * outside it is not a wider axis but an ungrounded reference.
   *
   * This does NOT reopen §4h's no-nicing rule: the marker's day joins the data
   * whose extent the domain is, and the domain is still not snapped outward to a
   * calendar boundary. */
  const domainTimes: readonly number[] = !isTemporal
    ? []
    : (window ?? [
        ...timeValues,
        ...eventMarkers.map(([at]) => at),
        ...data.handleReach,
        ...xBands.flatMap(([, a, b]) => [a, b]),
      ]);

  // The chosen rung, on a time axis only. ONE value decides both the tick positions and
  // the label format, so the two cannot disagree about the axis's granularity. It is
  // chosen over `domainTimes`, not the rows' own: the extent includes any annotation's
  // date (§4l rule 3), so it fits the axis the reader will actually see. The domain is
  // that extent (rule 2), deliberately NOT nice-d outward.
  const maxTicks = TARGET_TICK_COUNT + 1.0;
  const timeAxis = (): Domain & {
    readonly label: (v: number) => string;
    readonly clock?: readonly [(v: number) => string, (v: number) => string];
  } => {
    if (isInstant) {
      const [lo, hi] = instantDomain(domainTimes);
      const step = chooseInstantStep(maxTicks, lo, hi);
      return {
        niceLo: lo,
        niceHi: hi,
        step: 1.0,
        ticks: instantTicks(step, lo, hi),
        label: (v) => instantLabel(step, v),
        ...(typeof step === 'number'
          ? { clock: [(v: number) => instantTimeText(step, v), instantDayText] as const }
          : {}),
      };
    }
    const [lo, hi] = temporalDomain(domainTimes);
    const step = chooseTemporalStep(maxTicks, lo, hi);
    return {
      niceLo: lo,
      niceHi: hi,
      step: nominalDays(step),
      ticks: temporalTicks(step, lo, hi),
      label: (v) => temporalLabel(step, Math.trunc(v)),
    };
  };
  const numericAxis = (): Domain => {
    if (window !== undefined) {
      const [niceLo, niceHi] = window;
      const { step, ticks } = niceDomain(niceLo, niceHi);
      return { niceLo, niceHi, step, ticks: ticks.filter((t) => t >= niceLo && t <= niceHi) };
    }
    // Phase 2654 — an x reference line's value joins the x domain.
    const present = [
      ...(spec.kind === 'Histogram' ? bins.flat() : xValues).filter((x) => !Number.isNaN(x)),
      ...referenceLinesX.map(([v]) => v),
      ...data.handleReach,
    ];
    return present.length === 0 ? niceDomain(0.0, 1.0) : niceDomain(...extentOf(present));
  };
  const time = isTemporal ? timeAxis() : undefined;
  const {
    niceLo: xNiceLo,
    niceHi: xNiceHi,
    step: xStep,
    ticks: xTicks,
  }: Domain = time ??
  (isNumericX ? numericAxis() : { niceLo: 0.0, niceHi: 1.0, step: 1.0, ticks: [] });

  // The Scatter arm's x IS a value axis, so its ticks take the same canonical
  // formatter (Phase 876). `valueFormat` is deliberately NOT applied to it: one
  // declared meaning cannot be true of two different measures, and there is no
  // second axis-unit slot to state an x display unit in.
  //
  // A TEMPORAL tick takes the calendar label instead (Phase 882) — the same
  // one-formatter-per-axis discipline over a different vocabulary: the number
  // formatter has nothing true to say about a date.
  const xTickText = (v: number): string =>
    time !== undefined ? time.label(v) : formatValue(undefined, 1.0, false, xStep, v);
  return {
    isNumericX,
    isTemporal,
    eventMarkers,
    xBands,
    isContinuousX,
    xValues,
    xNiceLo,
    xNiceHi,
    xTicks,
    xTickText,
    /** Phase 3127 (D91) — for an `Instant` axis ticked within the day, a tick's time and
     * its day apart, so the day can be written once under the ticks it covers. */
    xClock: time?.clock,
    window,
    placeOf,
    places,
    holds,
    /** Phase 3130 (D95) — the rows whose bars stand on a time axis, whose slots the axis is
     * inset for; 0 where it draws no bar. A facet grid's panels share one. */
    barRows:
      isTemporal && data.plotted.some((s) => s.kind === 'Bar')
        ? places.filter((_, i) => holds(i)).length
        : 0,
  };
};
export type CategoryAxis = ReturnType<typeof categoryAxis>;

/** What an axis's title says of its scale (Phase 3127, D91): a logarithmic axis read as a
 * linear one is misread, and its ticks alone are easily missed. */
const scaleWords = (scale: ChartYScale | undefined): string =>
  scale?.kind === 'Log10'
    ? ' (log scale)'
    : scale?.kind === 'SymLog'
      ? ' (symmetric log scale)'
      : '';

// Stage 4 (`frame`) — text metrics, the axis titles, the top and left margins and
// the pie's shares (layout input, so they are decided before the margins).
const frame = (
  spec: ChartLowerSpec,
  data: SeriesData,
  vAxis: ValueAxis,
  xAxis: CategoryAxis,
  canvas: Canvas = DEFAULT_CANVAS,
) => {
  const { plotted, normalized, series, m, isPie } = data;
  const { ticks, yTickText, right } = vAxis;
  const { isTemporal } = xAxis;
  const tickSize = TICK_FONT_SIZE;
  const titleSize = canvas.titleSize;

  // ── Text-metric layout (Phase 879) ─────────────────────────────────────────
  //
  // ORDER IS LOAD-BEARING. The plot rectangle used to be four module constants;
  // it is now DERIVED from the text the chart prints — the widest formatted y
  // tick decides the left margin, and the category labels' tilt decides the
  // bottom one. So: the left margin, the band pitch that follows from it, the
  // tilt, and the bottom margin the tilt needs, in that order.

  const lineHeight = textLineHeight(tickSize, TEXT_LINE_HEIGHT_FACTOR);
  const widestOf = (texts: readonly string[]): number =>
    texts.reduce((acc, t) => Math.max(acc, textWidth(tickSize, t)), 0.0);

  // ── Axis names + subtitle (Phase 878) ──
  //
  // Resolved HERE, before any margin, because both margins reserve a line for
  // text whose presence these three fields decide — the left margin for the
  // rotated y title, the top margin for the subtitle.
  //
  // An axis title is the author's own when declared, else the capitalised field
  // name (which is what the x axis has always drawn, now stated once and applied
  // to both). Undefined only where there is no honest fallback: an empty field
  // name, or a y axis carrying no series at all.
  // The fallback is a `Literal` the lowering MINTS, and it answers ABSENCE
  // only: a declared title of any arm wins, and is never replaced because it
  // could not be resolved here (the text contract, clause 5).
  const axisTitleOf = (
    declared: TextSource | undefined,
    fallbackField: string,
  ): TextSource | undefined =>
    declared !== undefined
      ? declared
      : fallbackField === ''
        ? undefined
        : literal(capitalise(fallbackField));

  // Phase 882 wires §4e's date-axis rule: a SELF-EVIDENT DATE AXIS SUPPRESSES
  // ITS DEFAULT TITLE — an axis reading "Jan Feb Mar" does not need the word
  // "Date" beneath it. Two boundaries, both stated when the rule was written
  // down and both kept: it applies to the FALLBACK only (an explicit `xTitle` is
  // the author overriding the default and always draws), and it suppresses the
  // TITLE, never the axis. The declaration is what made it wirable — nothing
  // before 882 could tell a date column from a string one, which is why §4e
  // recorded the rule instead of shipping it.
  // Phase 3127 (D91) — an axis of instants says whose clock it is.
  const isInstant = isTemporal && spec.xScale === 'Instant';
  const xTitle =
    isTemporal && spec.xTitle === undefined
      ? isInstant
        ? literal('UTC')
        : undefined
      : axisTitleOf(spec.xTitle, spec.xField);
  // The y fallback is the capitalised FIRST y-field — the honest answer to
  // "what is on this axis", where the retired `"Value"` literal named neither
  // the measure nor its unit. Phase 3126: the first series read against that axis,
  // by its label where it has one; and on an axis of shares, which measures no
  // series, what it does measure.
  const titleOn = (
    secondary: boolean,
    declared: TextSource | undefined,
  ): TextSource | undefined => {
    const first = plotted.find((s) => s.secondary === secondary);
    return first === undefined ? declared : axisTitleOf(declared ?? first.label, first.field);
  };
  const yTitle = normalized
    ? axisTitleOf(spec.yTitle, 'Share of total')
    : titleOn(false, spec.yTitle);
  const y2Title = right !== undefined ? titleOn(true, spec.y2Title) : undefined;

  // ── Top margin ──
  // A subtitle takes one line under the title, and everything below it in the
  // top band — the legend row, the display-unit slot, the plot itself — moves
  // down by exactly that line. Reserved only when one is present, so a chart
  // without a subtitle keeps the pre-878 layout byte-for-byte.
  const subtitleBand =
    spec.subtitle !== undefined ? textLineHeight(SUBTITLE_FONT_SIZE, TEXT_LINE_HEIGHT_FACTOR) : 0.0;
  const marginTop = r2(canvas.marginTop + subtitleBand);

  // ── Left margin ──
  // The truncation budget is derived from the CEILING — a constant — so the
  // truncation that feeds the margin never depends on the margin it decides.
  const leftCeiling = MARGIN_LEFT_MAX_SHARE * canvas.width;
  // Phase 878 — the rotated y title occupies one LINE of the left margin,
  // outboard of the tick column. Only its line height (plus the padding beside
  // it) is reserved: the title is rotated, so its LENGTH runs vertically and is
  // bounded against the plot height further down, which is what keeps this
  // acyclic.
  const titleBandOf = (title: TextSource | undefined): number =>
    title !== undefined ? lineHeight + AXIS_LABEL_PADDING : 0.0;
  const yTitleBand = titleBandOf(yTitle);
  const boundedTickText = (
    titleBand: number,
    tickText: (v: number) => string,
  ): ((v: number) => string) => {
    const budget = Math.max(0.0, leftCeiling - TICK_LABEL_GAP - AXIS_LABEL_PADDING - titleBand);
    return (v) => truncateToWidth(tickSize, budget, tickText(v));
  };
  const yTickLabelText = boundedTickText(yTitleBand, yTickText);
  const requiredLeft =
    TICK_LABEL_GAP + widestOf(ticks.map(yTickLabelText)) + AXIS_LABEL_PADDING + yTitleBand;
  const marginLeft = r2(Math.max(MARGIN_LEFT, Math.min(leftCeiling, requiredLeft)));

  const PLOT_X0 = marginLeft;

  // ── The right axis's band (Phase 3126, D90) ──
  // The left margin's own rule turned: the ticks clear the spine and the outer
  // edge by the same constants, the title takes one line outboard of them, and
  // the same ceiling truncates a column that would eat the plot.
  const y2TitleBand = titleBandOf(y2Title);
  const y2TickLabelText = boundedTickText(y2TitleBand, right?.yTickText ?? (() => ''));
  const y2Band =
    right === undefined
      ? 0.0
      : r2(
          Math.min(
            leftCeiling,
            TICK_LABEL_GAP +
              widestOf(right.ticks.map(y2TickLabelText)) +
              AXIS_LABEL_PADDING +
              y2TitleBand,
          ),
        );

  // ── Legend placement (Phase 880; BAND overflow fallback 2026-08-18) ──
  //
  // ONE legend with four placements, resolved HERE — AFTER the left margin,
  // whose `PLOT_X0` is where a band packs FROM, and before the plot's right
  // edge, because a `Right` legend's column width is an INPUT to the plot
  // rectangle and a `Bottom` legend's band is an input to the bottom margin.
  // Same acyclicity discipline the text metrics established. Phase 880 resolved
  // this block above ALL the margins; the overflow rule moved it below the LEFT
  // one, because that is where the band's available width comes from. Nothing
  // between the two reads the legend, so the block moved whole.
  //
  // The pie arm's shares are resolved here for the same reason: its legend
  // labels carry them ("name (NN%)"), so they are layout input, not output.
  // (`isPie` itself was hoisted to the annotation block above by Phase 1490 —
  // the annotation slots are neutralised on the polar arm, so the answer is
  // needed before the value domain.)
  // Phase 2809 — a missing or withheld category (`undefined`) takes no share.
  const pieValues: readonly (number | undefined)[] = isPie && m === 1 ? series[0]! : [];
  const pieTotal = pieValues.reduce((a: number, b) => a + (b ?? 0.0), 0.0);
  // The Phase-638 bounded-v1 guard, unchanged and merely lifted. A refused pie
  // draws no geometry AND no legend — a legend for a picture that was refused
  // would be a claim about data the drawing declined to show.
  const pieRefused =
    isPie && (m !== 1 || pieValues.some((v) => v !== undefined && v < 0.0) || pieTotal <= 0.0);
  const pieFractions = isPie && !pieRefused ? pieValues.map((v) => (v ?? 0.0) / pieTotal) : [];
  return {
    canvas,
    tickSize,
    titleSize,
    lineHeight,
    widestOf,
    xTitle,
    yTitle,
    /** Phase 3127 (D91) — what each title says of its axis, after its own words and kept
     * when they are cut: the scale, or that the times are UTC. */
    xTitleSuffix: isInstant && spec.xTitle !== undefined ? ' (UTC)' : '',
    yTitleSuffix: scaleWords(vAxis.scale),
    y2TitleSuffix: scaleWords(right?.scale),
    subtitleBand,
    marginTop,
    yTickLabelText,
    PLOT_X0,
    y2Title,
    y2TickLabelText,
    y2Band,
    pieValues,
    pieRefused,
    pieFractions,
  };
};
export type Frame = ReturnType<typeof frame>;

// Stage 5 (`legendLayout`) — the legend's entries, placement and measured band.
const legendLayout = (
  spec: ChartLowerSpec,
  data: SeriesData,
  frm: Frame,
  endsAdmitted: boolean,
) => {
  const { categories, withheld, plotted, isPie, muted } = data;
  const { canvas, tickSize, lineHeight, widestOf, PLOT_X0, y2Band, pieValues, pieFractions } = frm;
  // The legend's rows in draw order — `[colour, label]`. TWO sources, ONE shape:
  // the cartesian arms legend their SERIES and only when there is more than one
  // (with a single series the title already names it — the pre-880 rule), while
  // the pie arm legends its CATEGORIES, which is why a single-series pie legends
  // and a single-series bar does not.
  //
  // Phase 2809 (D38) — on the pie a MISSING category has no entry at all (a `0%`
  // entry would be the zero the gap rule removes), and a WITHHELD one has the
  // entry `name (withheld)`, whose outlined swatch IS the datum's placeholder.
  // Each entry carries its swatch's paint beside its colour and label.
  //
  // Phase 3126 — a series is legended when there is another beside it, or when its
  // name must say a role or an axis. Where the chart draws more than one kind of
  // mark, or a role a line shows by its stroke, a line's swatch is a line.
  const lineSwatches =
    !isPie &&
    (new Set(plotted.map((s) => s.kind)).size > 1 || plotted.some((s) => s.role !== 'Actual'));
  const lineSwatch = (j: number): boolean =>
    lineSwatches && !muted[j] && plotted[j]!.kind === 'Line';
  // Phase 3128 — a muted series' swatch is an outline.
  const swatchStyle = (s: PlottedSeries, j: number): DrawStyle =>
    muted[j]
      ? { ...styleStroke(colourFor(j), 1.0), fill: { kind: 'Static', value: 'none' } }
      : lineSwatch(j)
        ? lineStyle(s, colourFor(j))
        : fillStyle(s, colourFor(j));
  type LegendRow = readonly [string, string, DrawStyle];
  const legendRows: LegendRow[] = isPie
    ? pieFractions.flatMap((f, i): LegendRow[] =>
        withheld[i]
          ? [
              [
                colourFor(i),
                `${categories[i]!} (${WITHHELD_WORD})`,
                withheldTip(
                  plotted[0]!.words,
                  categories[i]!,
                  withMark(plotted[0]!.field, categories[i]!, withheldStyle()),
                ),
              ] as const,
            ]
          : pieValues[i] === undefined
            ? []
            : [
                [
                  colourFor(i),
                  // Routed through the canonical formatter (Phase 876) — one
                  // rounding rule for every number this module prints.
                  `${categories[i]!} (${formatValue(undefined, 1.0, false, 1.0, f * 100.0)}%)`,
                  styleFill(colourFor(i)),
                ] as const,
              ],
      )
    : plotted.length > 1 || plotted.some((s) => s.qualifier !== '')
      ? plotted.map((s, j) => [colourFor(j), s.words, swatchStyle(s, j)] as const)
      : [];
  const legendEntries: (readonly [string, string])[] = legendRows.map(([c, t]) => [c, t] as const);

  // The placement the author ASKED FOR: their explicit value where there is one,
  // else the host default. With no entries the answer is `None` whatever either
  // said — so an explicit position on a single-series chart draws nothing and,
  // more to the point, reserves no space. Where names cannot stand at the ends of lines
  // (Phase 3127), the default legend has them.
  const declaredPos =
    spec.legendPosition === 'EndsWithSeries' && !(endsAdmitted && chartOnlyLines(spec))
      ? undefined
      : spec.legendPosition;
  const requestedPos: ChartLegendPosition =
    legendEntries.length === 0 ? 'None' : (declaredPos ?? LEGEND_POSITION);

  /** A BAND entry's PITCH: the swatch's label offset, the label's own natural
   * width, and the gap before the next entry. */
  const bandEntryWidth = (t: string): number =>
    LEGEND_LABEL_OFFSET_X + textWidth(tickSize, t) + LEGEND_ENTRY_GAP;

  /** The width a BAND has to pack into: from the plot's left edge, where the band
   * starts, to the plot's right edge — which on a band arm is the canvas less the
   * right margin, since a band reserves no column and `legendColumnW` is 0 there
   * by construction. So the term is not circular, and it is the PLOT's width
   * rather than canvas-minus-declared-margins: the band packs from `PLOT_X0`, the
   * AUTOSIZED left margin, not from `MARGIN_LEFT`. */
  const bandAvailableW = canvas.width - Math.max(canvas.marginRight, y2Band) - PLOT_X0;

  /** A name cut to `budget`. Phase 3126 — it is the NAME that is cut: what follows
   * it says which axis or role the colour stands for, and nothing else in the
   * legend does. */
  const boundedName = (budget: number, j: number, t: string): string => {
    const qualifier = isPie ? '' : plotted[j]!.qualifier;
    return qualifier === '' || textWidth(tickSize, t) <= budget
      ? truncateToWidth(tickSize, budget, t)
      : truncateToWidth(
          tickSize,
          Math.max(0.0, budget - textWidth(tickSize, qualifier)),
          t.slice(0, t.length - qualifier.length),
        ) + qualifier;
  };

  /** **The BAND overflow rule (operator decision, 2026-08-18).** An explicit
   * `Top` or `Bottom` legend whose entries do not pack into one band row FALLS
   * BACK TO THE RIGHT-HAND COLUMN. A band's width is the SUM of its entries, so
   * it runs off the canvas once the names are long enough or numerous enough —
   * and truncating any one name cannot fix a sum, which is why Phase 879's
   * per-entry natural pitch and Phase 880's repositioning both left it standing.
   *
   * The column never loses information, never grows the band unboundedly, and
   * reuses layout that already shipped. Two alternatives were considered and
   * DECLINED: a second row grows the reserved band and moves the plot rectangle
   * with the entry COUNT (chrome sliding under a data refresh); a refusal loses
   * the legend entirely, when the author's intent — a visible legend — is
   * honourable at another edge. So `Top`/`Bottom` mean "band if it fits, column
   * if it cannot"; the wire is unchanged.
   *
   * The comparison INCLUDES the last entry's trailing `LEGEND_ENTRY_GAP`, exactly
   * as the emitter computes it — that gap is the clearance to the right margin.
   * Strict `>`, so an exact fit stays a band. And the fallback is UNIFORM: the
   * whole legend moves, never a split across two edges.
   *
   * Phase 3126 — a legend whose names say a role or an axis wraps before it falls
   * back: such names are long, and the column they would need takes the room a
   * right axis has already taken from the plot. The entries fill each row in turn,
   * up to `LEGEND_BAND_MAX_ROWS`; a name longer than a row is cut to it. */
  const wraps = !isPie && plotted.some((s) => s.qualifier !== '');
  const bandNames = legendEntries.map(([, t], j) =>
    wraps ? boundedName(bandAvailableW - LEGEND_LABEL_OFFSET_X, j, t) : t,
  );
  /** Each entry's row and x in a band. */
  const bandPlaces: (readonly [number, number])[] = [];
  let bandRow = 0;
  let bandX = 0.0;
  for (const t of bandNames) {
    const w = bandEntryWidth(t);
    if (wraps && bandX > 0.0 && bandX + w > bandAvailableW) {
      bandRow++;
      bandX = 0.0;
    }
    bandPlaces.push([bandRow, PLOT_X0 + bandX]);
    bandX += w;
  }
  const bandWraps = wraps && bandRow < LEGEND_BAND_MAX_ROWS;
  const bandOverflow = ((): readonly [number, number] | undefined => {
    if ((requestedPos !== 'Top' && requestedPos !== 'Bottom') || bandWraps) return undefined;
    const packed = legendEntries.reduce((acc, [, t]) => acc + bandEntryWidth(t), 0.0);
    return packed > bandAvailableW ? [packed, bandAvailableW] : undefined;
  })();

  /** The placement actually used. */
  const legendPos: ChartLegendPosition = bandOverflow !== undefined ? 'Right' : requestedPos;

  // COLUMN arms: the widest label decides the column, bounded by a share of the
  // canvas and truncated beyond it — the margin autosizes' posture, for the same
  // reason. A BAND arm packs at NATURAL width and never truncates: its overflow
  // is in the SUM, not in one name, so truncating would cost information without
  // fixing anything — a band that cannot pack falls back to the column above.
  const legendNameBudget = Math.max(
    0.0,
    LEGEND_COLUMN_MAX_SHARE * canvas.width - LEGEND_LABEL_OFFSET_X - LEGEND_COLUMN_GAP,
  );
  const legendTexts =
    legendPos === 'Right' || legendPos === 'EndsWithSeries'
      ? legendEntries.map(([, t], j) => boundedName(legendNameBudget, j, t))
      : bandNames;
  /** The height of a band's rows past the first. */
  const bandRowsH = LEGEND_ROW_PITCH_Y * bandRow;
  const legendColumnW =
    legendPos === 'Right'
      ? r2(LEGEND_COLUMN_GAP + LEGEND_LABEL_OFFSET_X + widestOf(legendTexts))
      : legendPos === 'EndsWithSeries'
        ? r2(LEGEND_COLUMN_GAP + widestOf(legendTexts))
        : 0.0;
  // The `Bottom` band's height — one line plus its padding, reserved BELOW
  // everything the bottom margin's autosize already accounts for, so the two
  // never contend. The exact mirror of `subtitleBand` at the top.
  const legendBandH =
    legendPos === 'Bottom' ? r2(lineHeight + AXIS_LABEL_PADDING + bandRowsH) : 0.0;
  /** Phase 3126 — the entries drawn as a label whose text is not known here (a
   * bound or a translated one): drawn as authored, measured by the column's name. */
  const legendLabels = legendTexts.map((text, j): TextSource => {
    const authored = isPie || plotted[j]!.qualifier !== '' ? undefined : plotted[j]!.label;
    return authored === undefined || authored.kind === 'Literal' ? literal(text) : authored;
  });
  return {
    legendRows,
    legendEntries,
    legendLabels,
    lineSwatch: (j: number): boolean => !isPie && lineSwatch(j),
    /** Phase 3128 — the entries of muted series, drawn hollow and faint. */
    muted: (j: number): boolean => !isPie && muted[j]!,
    bandPlaces,
    legendTopRowsH: legendPos === 'Top' ? bandRowsH : 0.0,
    bandOverflow,
    legendPos,
    legendTexts,
    legendColumnW,
    legendBandH,
  };
};
export type LegendLayout = ReturnType<typeof legendLayout>;

type Placed = readonly [number, string];

/** Ticks' words along an axis that runs across: every tick that can carry its own and stand
 * clear of the next, by the smallest stride that lets them, the rest `''`: an unlabelled
 * tick keeps its place. With `dayText` a second row under them names the day where it
 * changes, kept inside the canvas and clear of the next name too. */
const spacedTicks = (
  tickSize: number,
  width: number,
  placeAt: (v: number) => number,
  ticks: readonly number[],
  text: (v: number) => string,
  dayText: ((v: number) => string) | undefined,
): readonly [string[], readonly Placed[]] => {
  const place = (words: string, at: number): number => {
    const half = textWidth(tickSize, words) / 2.0;
    return r2(Math.min(width - half, Math.max(half, placeAt(at))));
  };
  const apart = (row: readonly Placed[]): boolean =>
    pairwise(row).every(
      ([[a, textA], [b, textB]]) =>
        (textWidth(tickSize, textA) + textWidth(tickSize, textB)) / 2.0 + AXIS_LABEL_PADDING <=
        b - a,
    );
  for (let stride = 1; ; stride++) {
    const labelled = ticks.filter((_, k) => k % stride === 0);
    const days =
      dayText === undefined
        ? []
        : labelled.flatMap((at, k): Placed[] => {
            const day = dayText(at);
            return k > 0 && dayText(labelled[k - 1]!) === day ? [] : [[place(day, at), day]];
          });
    if (
      stride >= ticks.length ||
      (apart(labelled.map((at) => [placeAt(at), text(at)] as const)) && apart(days))
    )
      return [ticks.map((at, k) => (k % stride === 0 ? text(at) : '')), days];
  }
};

// Stage 6 (`plotArea`) — the plot rectangle, the category label tilt and the
// scales.
const plotArea = (
  spec: ChartLowerSpec,
  data: SeriesData,
  vAxis: ValueAxis,
  xAxis: CategoryAxis,
  frm: Frame,
  legendBox: LegendLayout,
) => {
  const { categories, n } = data;
  const { right } = vAxis;
  const { isNumericX, isTemporal, xClock, xNiceLo, xNiceHi, xTicks, xTickText } = xAxis;
  const { canvas, tickSize, lineHeight, widestOf, marginTop, PLOT_X0, y2Band } = frm;
  const { legendPos, legendColumnW, legendBandH, legendTopRowsH } = legendBox;
  // Phase 880 — a `Right` legend takes its column off the PLOT, not off the
  // right margin: the margin stays the clearance between the legend's widest
  // label and the canvas edge, exactly as it was the clearance to the plot
  // before. Every other placement leaves `legendColumnW = 0`.
  //
  // Phase 3126 — a right axis's band sits between the plot and that column, or,
  // with no column, takes the place of the margin it is wider than.
  const endsOutside = legendPos === 'EndsWithSeries' && right === undefined;
  const PLOT_X1 =
    legendPos === 'Right' || endsOutside
      ? canvas.width - canvas.marginRight - y2Band - legendColumnW
      : canvas.width - Math.max(canvas.marginRight, y2Band);
  const PLOT_W = PLOT_X1 - PLOT_X0;

  // Phase 3127 (D91) — how far across the plot the marks run. Names at the lines' ends
  // stand outside the plot, unless a right axis is there: then they stand inside it,
  // between the last marks and the axis, whose numbers they would cover.
  const marksW =
    legendPos === 'EndsWithSeries' && !endsOutside
      ? PLOT_W - legendColumnW - AXIS_LABEL_PADDING
      : PLOT_W;

  // Phase 3128 (D92) — a windowed axis divides the plot among the rows it holds.
  /** The category at the plot's left edge: 0 unless the axis is windowed. */
  const firstBand = xAxis.window !== undefined && !xAxis.isContinuousX ? xAxis.window[0] : 0;
  const held =
    xAxis.window === undefined
      ? n
      : xAxis.isContinuousX
        ? categories.filter((_, i) => xAxis.holds(i)).length
        : xAxis.window[1] - firstBand + 1;
  const bandW = held > 0 ? marksW / held : marksW;

  // Phase 3130 (D95) — a bar on a time axis stands over its date, so the axis's first and
  // last dates stand half a slot in from the plot's ends, as the first and last categories
  // of a band axis do, and never more than a quarter of the way.
  const inset = xAxis.barRows > 0 ? marksW * Math.min(0.25, 0.5 / xAxis.barRows) : 0.0;
  const scaleW = marksW - 2.0 * inset;
  const centreX = (i: number): number => r2(PLOT_X0 + bandW * (i - firstBand + 0.5));

  /** The `i`th BAND BOUNDARY — `n` bands have `n+1` of them, boundary `0` on the
   * y-axis spine and boundary `n` on the plot's right edge. Phase 903's category
   * tick marks land here, where a label lands at `centreX`. */
  const boundaryX = (i: number): number => r2(PLOT_X0 + bandW * (i - firstBand));

  // ── The x-axis-label ANGLE LADDER (Phase 903, correcting Phase 879) ──
  // The BAND arms label categories; Pie has no x axis and Scatter labels numeric
  // x ticks (short by construction, left horizontal). Both of those must
  // therefore contribute NO drop, or their bottom margin — and with it the
  // pie's centre — would move for a decision they never take.
  const drawsCategoryLabels = !isNumericX && !isTemporal && !data.isPie;

  // Phase 882 — a TEMPORAL axis labels its TICKS, and the ladder applies to
  // them: same three rungs, same footprint formula, measured against the TICK
  // PITCH instead of the band pitch. A date label is not short by construction
  // the way a numeric tick is (`15 Jan 26` against `150`), so leaving it
  // always-flat would recreate exactly the overlap the ladder exists to resolve
  // — and reusing the ladder rather than adding a second rule is what keeps one
  // angle policy for the whole x axis.
  const temporalTickTexts = isTemporal ? xTicks.map(xTickText) : [];

  /** Whether the x axis draws labels the ladder governs at all — the band arms'
   * categories or a temporal axis's ticks. Scatter and Pie: no. */
  const drawsXAxisLabels = drawsCategoryLabels || isTemporal;

  /** The pitch the ladder measures a label against: a band's width, or — on a
   * temporal axis — the SMALLEST pixel gap between consecutive ticks, since
   * calendar gaps are not uniform (28 to 31 days a month) and the tightest pair
   * is the one that has to fit. Computable here because it needs `PLOT_W` only,
   * which the left margin has already fixed: the acyclicity Phase 879
   * established survives intact, with nothing reading the bottom margin the
   * ladder is about to decide. */
  const xLabelPitch = ((): number => {
    if (!isTemporal) return bandW;
    const span = xNiceHi - xNiceLo;
    if (xTicks.length < 2) return PLOT_W;
    let minGap = span;
    for (let i = 1; i < xTicks.length; i++) minGap = Math.min(minGap, xTicks[i]! - xTicks[i - 1]!);
    return (scaleW * minGap) / span;
  })();

  /** The x-scale before rounding. Split out by Phase 882 so the bar arms can
   * derive an UNROUNDED slot origin from it: rounding a centre and then
   * subtracting half a width would round twice, and the band arms' goldens pin
   * the single-rounding form. */
  const xScaleRaw = (v: number): number =>
    PLOT_X0 + inset + ((v - xNiceLo) / (xNiceHi - xNiceLo)) * scaleW;

  // Phase 3127 (D91) — times within a day take two rows: the times, and under the first
  // of each day the day's name, so no two midnights look alike. A time is never cut or
  // turned.
  const [xTimes, xDays] =
    xClock === undefined
      ? [undefined, []]
      : spacedTicks(tickSize, canvas.width, xScaleRaw, xTicks, xClock[0], xClock[1]);

  /** The labels the ladder decides on, AS AUTHORED (see below). */
  const xLabelsAuthored: readonly string[] =
    xTimes ?? (isTemporal ? temporalTickTexts : categories);

  // A rotated label's footprint ALONG the axis is w·cos θ + h·sin θ. At 0° that
  // is the bare width (`cos 0 = 1`, `sin 0 = 0`, both exact on every IEEE-754
  // host, so the flat rung needs no special case); at 90° the width term
  // vanishes, so the vertical rung takes one line height per label at any count
  // — which is why it is terminal.
  const alongAxisFootprint = (deg: number, w: number): number =>
    w * Math.cos(deg * DEG_TO_RAD) + lineHeight * Math.sin(deg * DEG_TO_RAD);

  // THREE RUNGS, ONE PREDICATE, applied to the WIDEST label and therefore
  // UNIFORMLY to the axis: flat while every label fits its band, 30° when it
  // does not, vertical when 30° no longer packs either. Phase 879 read the tilt
  // as the resting state and started at rung two; the correction makes it the
  // MIDDLE rung of a fit-driven ladder — "North South East West" is legible flat
  // and reads flat. Deciding on the widest label rather than per-label is what
  // keeps an axis from mixing angles.
  //
  // Decided on the labels AS AUTHORED (`xLabelsAuthored`, not the truncated
  // `xLabelTexts`): the truncation budget below is a function of the angle, so
  // reading truncated text here would be circular as well as wrong.
  const widestXLabel = widestOf(xLabelsAuthored);
  const packsAt = (deg: number): boolean => alongAxisFootprint(deg, widestXLabel) <= xLabelPitch;

  // `LABEL_TILT_DEGREES = 0` is FLAT-ALWAYS, not "the ladder with a flat rung":
  // a host that zeroed the tilt named the one rotation the ladder may use, so
  // escalating past it to vertical would override an explicit choice with a
  // computed one.
  const tiltDegrees =
    !drawsXAxisLabels || n === 0 || LABEL_TILT_DEGREES <= 0.0 || xTimes !== undefined
      ? 0.0
      : packsAt(0.0)
        ? 0.0
        : packsAt(LABEL_TILT_DEGREES)
          ? LABEL_TILT_DEGREES
          : VERTICAL_TILT_DEGREES;

  // ── Bottom margin ──
  // Below the plot, top to bottom: the label offset, the tilted label's drop
  // (w·sin θ), the padding, the x-axis title's own LINE (its offset measures to
  // its BASELINE, so the glyphs above it need reserving separately), and that
  // offset. Same ceiling-then-truncate posture as the left margin.
  const sinTilt = Math.sin(tiltDegrees * DEG_TO_RAD);
  const bottomCeiling = MARGIN_BOTTOM_MAX_SHARE * canvas.height;
  const dropCeiling = Math.max(
    0.0,
    bottomCeiling -
      CATEGORY_LABEL_OFFSET_Y -
      AXIS_LABEL_PADDING -
      lineHeight -
      AXIS_TITLE_BOTTOM_OFFSET,
  );
  const categoryTextBudget = sinTilt > 0.0 ? dropCeiling / sinTilt : Infinity;
  /** The x labels as DRAWN — the ladder's own labels, bounded by the drop
   * ceiling. Empty on the arms that draw none, so their bottom margin is
   * unmoved (Scatter's short numeric ticks are emitted separately, flat). */
  const xLabelTexts = drawsXAxisLabels
    ? xLabelsAuthored.map((c) => truncateToWidth(tickSize, categoryTextBudget, c))
    : [];
  const requiredBottom =
    CATEGORY_LABEL_OFFSET_Y +
    sinTilt * widestOf(xLabelTexts) +
    (xTimes !== undefined ? lineHeight : 0.0) +
    AXIS_LABEL_PADDING +
    lineHeight +
    AXIS_TITLE_BOTTOM_OFFSET;
  // The `Bottom` legend's band is ADDED to the autosized margin rather than
  // competing inside its ceiling: the ceiling exists to stop LABELS eating the
  // plot, and the legend is not a label.
  const marginBottom = r2(
    legendBandH + Math.max(canvas.marginBottom, Math.min(bottomCeiling, requiredBottom)),
  );

  const PLOT_Y0 = r2(marginTop + legendTopRowsH);
  const PLOT_Y1 = canvas.height - marginBottom;
  const PLOT_H = PLOT_Y1 - PLOT_Y0;

  const scaleOn = ({ place, niceLo, niceHi }: ValueAxisCore): ((v: number) => number) => {
    const lo = place(niceLo);
    const hi = place(niceHi);
    return (v) => r2(PLOT_Y1 - ((place(v) - lo) / (hi - lo)) * PLOT_H);
  };
  const yScale = scaleOn(vAxis);
  /** Phase 3126 — the right axis's scale; the left's own with no right axis. */
  const y2Scale = right === undefined ? yScale : scaleOn(right);

  const xScale = (v: number): number => r2(xScaleRaw(v));
  return {
    PLOT_X1,
    PLOT_W,
    bandW,
    firstBand,
    centreX,
    boundaryX,
    tiltDegrees,
    /** Phase 3127 (D91) — the labels the x axis was to write before any was cut, and the
     * days written in a second row under the times, each with its place. */
    xLabelsAuthored,
    xDays,
    xLabelTexts,
    PLOT_Y0,
    PLOT_Y1,
    PLOT_H,
    yScale,
    y2Scale,
    xScaleRaw,
    xScale,
  };
};
export type PlotArea = ReturnType<typeof plotArea>;

// Stage 7 (`axisChrome`) — gridlines, axes, the zero line, tick marks, tick and
// category labels and the axis titles.
const axisChrome = (
  spec: ChartLowerSpec,
  data: SeriesData,
  vAxis: ValueAxis,
  xAxis: CategoryAxis,
  frm: Frame,
  legendBox: LegendLayout,
  plot: PlotArea,
) => {
  const { n } = data;
  const { niceLo, niceHi, ticks, yDisplayUnit, right } = vAxis;
  const { isNumericX, isTemporal, isContinuousX, xTicks, xTickText } = xAxis;
  const { canvas, tickSize, xTitle, yTitle, y2Title, y2Band, yTickLabelText, PLOT_X0 } = frm;
  const { legendPos, legendBandH } = legendBox;
  const {
    PLOT_X1,
    PLOT_W,
    centreX,
    boundaryX,
    tiltDegrees,
    xLabelTexts,
    PLOT_Y0,
    PLOT_Y1,
    PLOT_H,
    yScale,
    y2Scale,
    xScale,
  } = plot;
  // ── Chrome (assembled in painter's order below) ──
  const axisStyle = styleStrokeInk(AXIS_OPACITY, 1.0);
  const gridStyle = styleStrokeInk(GRID_OPACITY, 1.0);

  const gridlines: Shape[] = ticks.map((t) => {
    const y = yScale(t);
    return line(r2(PLOT_X0), y, r2(PLOT_X1), y, gridStyle);
  });

  // Vertical gridlines — wherever the x axis is CONTINUOUS (Phase 875 for
  // Scatter, extended to the temporal axis by Phase 882). A continuous scale has
  // readable x positions, so a reader traces a point back to an x value the
  // same way the horizontal grid lets them trace a y value. A BAND x-axis has
  // no such positions to trace (a category is a label, not a magnitude), so a
  // vertical rule there would be decoration. Stating it as "continuous" rather
  // than "Scatter" is what let the temporal axis inherit the behaviour instead
  // of re-deciding it — including on a temporal BAR chart, where the rules read
  // as date guides through the bars rather than as chrome.
  const xGridlines: Shape[] = isContinuousX
    ? xTicks.map((t) => line(xScale(t), r2(PLOT_Y0), xScale(t), r2(PLOT_Y1), gridStyle))
    : [];

  // Phase 3126 (D90) — the right axis has a spine, ticks, labels and a title of its
  // own, and no gridline: a reader traces every mark on the left axis's, and the
  // two sets of ticks are level (`levelledDomains`).
  const axes: Shape[] = [
    line(r2(PLOT_X0), r2(PLOT_Y0), r2(PLOT_X0), r2(PLOT_Y1), axisStyle),
    line(r2(PLOT_X0), r2(PLOT_Y1), r2(PLOT_X1), r2(PLOT_Y1), axisStyle),
    ...(right !== undefined
      ? [line(r2(PLOT_X1), r2(PLOT_Y0), r2(PLOT_X1), r2(PLOT_Y1), axisStyle)]
      : []),
  ];
  const rightTicks = right?.ticks ?? [];

  // Zero baseline (Phase 875) — only when the domain CROSSES zero, where the
  // sign of a value is a reading of the chart and the zero line is what the
  // reader measures against. Drawn at axis strength, over the ordinary
  // gridline it shares a y with; when the domain does not cross zero the axis
  // spine already IS the baseline and a second rule at the same strength
  // would be noise.
  const zeroLine: Shape[] =
    niceLo < 0.0 && niceHi > 0.0 && vAxis.sharedZero
      ? [line(r2(PLOT_X0), yScale(0.0), r2(PLOT_X1), yScale(0.0), axisStyle)]
      : [];

  // Outside tick marks (Phase 875) — outside the plot on both axes, so the
  // plot area stays ink-free and the marks tie each label to its position.
  // y marks first, then x marks. Suppressed entirely when TICK_MARK_LENGTH <= 0.
  //
  // BAND vs CONTINUOUS (Phase 903). Where the axis is CONTINUOUS a tick marks a
  // VALUE and sits at it: the y axis, and Scatter's numeric x. Where it is a BAND
  // axis a tick DELIMITS a group, so the `n+1` marks land on the band BOUNDARIES
  // and the label stays centred between two of them — the category-axis
  // convention, and the honest one: a category has an extent, not a position, so
  // a mark under its centre claims a coordinate the axis does not have. Phase
  // 882's temporal axis TAKES the continuous side of this split: a date IS a
  // position, so its marks sit at their dates and its labels are centred ON
  // them — there are no boundaries to delimit, because there are no bands.
  const tickMarks: Shape[] = (() => {
    if (TICK_MARK_LENGTH <= 0.0) return [];
    const yMarks: Shape[] = ticks.map((t) => {
      const y = yScale(t);
      return line(r2(PLOT_X0 - TICK_MARK_LENGTH), y, r2(PLOT_X0), y, axisStyle);
    });
    const xAt = (x: number): Shape =>
      line(x, r2(PLOT_Y1), x, r2(PLOT_Y1 + TICK_MARK_LENGTH), axisStyle);
    const xMarks: Shape[] = isContinuousX
      ? xTicks.map((t) => xAt(xScale(t)))
      : n === 0
        ? []
        : Array.from({ length: n + 1 }, (_, i) => xAt(boundaryX(i)));
    const y2Marks = rightTicks.map((t) =>
      line(r2(PLOT_X1), y2Scale(t), r2(PLOT_X1 + TICK_MARK_LENGTH), y2Scale(t), axisStyle),
    );
    return [...yMarks, ...xMarks, ...y2Marks];
  })();

  // y-axis tick labels — right-anchored (End) in the left margin. The text is
  // the margin-bounded one (Phase 879): whatever the margin was sized for is
  // exactly what gets drawn.
  const yTickLabels: Shape[] = [
    ...ticks.map((t) =>
      label(
        r2(PLOT_X0 - TICK_LABEL_GAP),
        r2(yScale(t) + 4.0),
        literal(yTickLabelText(t)),
        textStyle(LABEL_OPACITY, 'End', tickSize, 'Normal'),
      ),
    ),
    ...rightTicks.map((t) =>
      label(
        r2(PLOT_X1 + TICK_LABEL_GAP),
        r2(y2Scale(t) + 4.0),
        literal(frm.y2TickLabelText(t)),
        textStyle(LABEL_OPACITY, 'Start', tickSize, 'Normal'),
      ),
    ),
  ];

  // x-axis labels — band arms label each category under its band centre;
  // Scatter labels its numeric x-ticks along the linear axis (Phase 636).
  //
  // Every category label sits at its band CENTRE — including since Phase 903,
  // when the tick marks moved to the boundaries: the label names the band, the
  // marks delimit it.
  //
  // The ANCHOR follows the ladder's rung. At the FLAT rung a label is
  // `Middle`-anchored on the band centre (the pre-879 convention, restored). At
  // either ROTATED rung it is `End`-anchored at the same point and rotated
  // NEGATIVELY (counter-clockwise, against `rotation`'s clockwise convention):
  // the anchor is the pivot, so the text ENDS under the band centre and runs
  // back down-and-left, reading up-to-the-right into it. The opposite sign
  // would swing the same text up into the plot area. At 90° this degenerates
  // to reading bottom-up. Scatter's numeric ticks stay horizontal + Middle.
  //
  // Phase 882 — a TEMPORAL axis's labels sit at their TICKS (not at a band
  // centre, because there are no bands) and take the ladder's rung and anchor
  // exactly as the band arms do. So one expression covers "centred at the
  // position the label names" on both, and the only thing that differs is which
  // positions those are.
  const tiltedLabelStyle: DrawStyle = {
    ...textStyle(LABEL_OPACITY, 'End', tickSize, 'Normal'),
    rotation: r2(-tiltDegrees),
  };

  const xLabelStyle: DrawStyle =
    tiltDegrees > 0.0 ? tiltedLabelStyle : textStyle(LABEL_OPACITY, 'Middle', tickSize, 'Normal');

  const xLabels: Shape[] =
    isNumericX && xAxis.xClock === undefined
      ? xTicks.map((t) =>
          label(
            xScale(t),
            r2(PLOT_Y1 + CATEGORY_LABEL_OFFSET_Y),
            literal(xTickText(t)),
            textStyle(LABEL_OPACITY, 'Middle', tickSize, 'Normal'),
          ),
        )
      : isTemporal
        ? [
            ...xTicks.flatMap((t, i) =>
              xLabelTexts[i] === ''
                ? []
                : [
                    label(
                      xScale(t),
                      r2(PLOT_Y1 + CATEGORY_LABEL_OFFSET_Y),
                      literal(xLabelTexts[i]!),
                      xLabelStyle,
                    ),
                  ],
            ),
            ...plot.xDays.map(([x, day]) =>
              label(
                x,
                r2(PLOT_Y1 + CATEGORY_LABEL_OFFSET_Y + frm.lineHeight),
                literal(day),
                xLabelStyle,
              ),
            ),
          ]
        : xLabelTexts.map((c, i) =>
            label(centreX(i), r2(PLOT_Y1 + CATEGORY_LABEL_OFFSET_Y), literal(c), xLabelStyle),
          );

  // ── Axis titles + the display-unit slot (Phase 878) ──
  //
  // Three rules, and together they retire the hardcoded `"Value"`:
  //
  //   1. NAMES. The x title stays centred under the tick band; the y title is
  //      ROTATED bottom-up in the left margin, Middle-anchored at the plot's
  //      vertical centre so it stays centred on the axis it names whatever its
  //      length. Each falls back to its capitalised field name.
  //   2. UNITS KEEP THEIR OWN SLOT. The top-left label states the Phase-876
  //      display unit and NOTHING else: with no scaling in play it is not drawn
  //      at all, where it previously fell back to the literal `"Value"` — a word
  //      naming neither the measure nor its unit. Composing the unit INTO the
  //      rotated title was rejected: that concatenation is only expressible for
  //      a literal title, so a bound or i18n one would silently take a different
  //      layout, and a rule whose shape depends on that is not a rule.
  //   3. DEDUPE. An explicit subtitle SUPPRESSES the unit slot — the author's
  //      own units statement wins over the machine restating it two lines away.
  //      PRESENCE is the whole test, so no string comparison is involved and the
  //      rule is identical on every host.
  //
  // A SELF-EVIDENT DATE AXIS SUPPRESSES ITS DEFAULT TITLE — stated in the design
  // note (§4e) and WIRED by Phase 882, once `xScale` made "this column is dates"
  // something the author declares rather than something the lowering guesses
  // from the label text. Decided where `xTitle` is resolved, above; the fallback
  // only, and the title only — never the axis.
  // Bound a title to the extent it runs along. Only a `Literal` can be
  // truncated — the text behind a `Bound` or `I18n` arm is not known here — and
  // that is the honest boundary: those pass through and may overrun, which is a
  // visible fact rather than a silently wrong measurement (the text contract,
  // clause 4, implemented identically on every host).
  const axisTitles: Shape[] = [];
  if (xTitle !== undefined) {
    axisTitles.push(
      label(
        r2((PLOT_X0 + PLOT_X1) / 2.0),
        // Phase 880 — the x title rides ABOVE a `Bottom` legend band, keeping
        // its own inset from whatever is beneath it. `legendBandH` is 0 on
        // every other arm.
        r2(canvas.height - legendBandH - AXIS_TITLE_BOTTOM_OFFSET),
        boundText(tickSize, PLOT_W, xTitle, frm.xTitleSuffix),
        textStyle(undefined, 'Middle', tickSize, 'Normal'),
      ),
    );
  }
  if (yTitle !== undefined) {
    axisTitles.push(
      label(
        r2(Y_AXIS_TITLE_OFFSET_X),
        r2((PLOT_Y0 + PLOT_Y1) / 2.0),
        boundText(tickSize, PLOT_H, yTitle, frm.yTitleSuffix),
        {
          ...textStyle(undefined, 'Middle', tickSize, 'Normal'),
          rotation: r2(-Y_AXIS_TITLE_DEGREES),
        },
      ),
    );
  }
  if (yDisplayUnit.label !== '' && spec.subtitle === undefined) {
    axisTitles.push(
      label(
        r2(8.0),
        r2(PLOT_Y0 - 12.0),
        literal(yDisplayUnit.label),
        textStyle(undefined, 'Start', tickSize, 'Normal'),
      ),
    );
  }
  // Phase 3126 — the right axis's title and unit mirror the left's about the plot:
  // the title turned the other way, so its glyphs stand towards the canvas edge as
  // the left's do, and the unit ending where the left's begins. A subtitle does not
  // suppress THIS unit: it states the chart's one unit, and a chart with a right
  // axis has two.
  const outerX = legendPos === 'Right' ? PLOT_X1 + y2Band : canvas.width;
  if (y2Title !== undefined)
    axisTitles.push(
      label(
        r2(outerX - Y_AXIS_TITLE_OFFSET_X),
        r2((PLOT_Y0 + PLOT_Y1) / 2.0),
        boundText(tickSize, PLOT_H, y2Title, frm.y2TitleSuffix),
        {
          ...textStyle(undefined, 'Middle', tickSize, 'Normal'),
          rotation: r2(Y_AXIS_TITLE_DEGREES),
        },
      ),
    );
  if (right !== undefined && right.yDisplayUnit.label !== '')
    axisTitles.push(
      label(
        r2(outerX - 8.0),
        r2(PLOT_Y0 - 12.0),
        literal(right.yDisplayUnit.label),
        textStyle(undefined, 'End', tickSize, 'Normal'),
      ),
    );
  return {
    gridlines,
    xGridlines,
    axes,
    zeroLine,
    tickMarks,
    yTickLabels,
    xLabels,
    axisTitles,
  };
};
type AxisChrome = ReturnType<typeof axisChrome>;

/** A frame's chrome beneath its marks, in the order it is painted. */
const paintedChrome = (chrome: AxisChrome): readonly Shape[] => [
  ...chrome.gridlines,
  ...chrome.xGridlines,
  ...chrome.zeroLine,
  ...chrome.axes,
  ...chrome.tickMarks,
  ...chrome.yTickLabels,
  ...chrome.xLabels,
  ...chrome.axisTitles,
];

/** The share of a category's band its bars take between them. */
const BAR_GROUP_WIDTH_FRACTION = 0.7;

/** How thick a bar is in its own slot. */
const barThickness = (slot: number): number => r2(Math.min(slot * 0.9, BAR_MAX_THICKNESS));

// Stage 8 (`seriesMarks`) — the bar slot geometry and every kind's series shapes.
const seriesMarks = (
  spec: ChartLowerSpec,
  data: SeriesData,
  vAxis: ValueAxis,
  xAxis: CategoryAxis,
  frm: Frame,
  plot: PlotArea,
) => {
  const {
    rows,
    categories,
    names,
    bins,
    n,
    withheld,
    series,
    m,
    plotted,
    slots,
    spans,
    shown,
    facts,
    intervals,
    sizeField,
    sizes,
    pathKeys,
  } = data;
  const { datumTip, seriesTip, datumTipWith } = vAxis;
  const { isTemporal, xValues } = xAxis;
  const { PLOT_X0 } = frm;
  const { bandW, centreX, yScale, xScaleRaw, xScale } = plot;
  // ── Where a datum sits along x (Phase 882) ─────────────────────────────────
  //
  // ONE pair of expressions the series geometry reads, and the band-vs-value
  // difference lives here and nowhere else. On a band axis a datum sits at its
  // band's INDEX; on a temporal axis it sits at its DATE — the same datum, a
  // different question asked of the axis.
  //
  // The temporal slot keeps `bandW` as its PITCH — `PLOT_W / n`, the average
  // spacing — so a bar's thickness is decided by the same expression on both
  // axes and a monthly bar chart looks like a bar chart rather than like a
  // sequence of hairlines. With irregular dates two slots can overlap; that is
  // honest, because the bars are at their true positions and the overlap is the
  // data's, not the layout's. `BAR_MAX_THICKNESS` already bounds the other
  // direction.

  /** The x a datum's mark centres on. */
  const xCentre = (i: number): number => (isTemporal ? xScale(xValues[i]!) : centreX(i));

  /** The UNROUNDED left edge of the slot a datum's bar geometry lays out in.
   * Unrounded because the bar arms round once, at the end — the band form is
   * `PLOT_X0 + bandW·i` character-for-character, so every band golden is
   * unmoved. */
  const slotOriginX = (i: number): number =>
    isTemporal ? xScaleRaw(xValues[i]!) - bandW / 2.0 : PLOT_X0 + bandW * (i - plot.firstBand);

  // ── Bar geometry ──
  //
  // Stated once (Phase 881) because the cap labels have to land on the SAME caps
  // the rectangles draw: one expression per quantity, so a label and its bar cannot
  // disagree about where the bar is. A category's bars stand in SLOTS (Phase 3126,
  // `SeriesData.slots`), the group's width split between them; a chart whose only
  // slot is a stack has no group to split.
  const barGroupW = bandW * BAR_GROUP_WIDTH_FRACTION;
  const oneStack = slots.length === 1 && plotted[slots[0]![0]!]!.stacked;
  const slotSubW = slots.length > 0 ? barGroupW / slots.length : barGroupW;
  // A `Histogram`'s bar is as wide as its bin, less a hairline (Phase 3127, D91).
  const [firstBin] = bins;
  const slotW =
    firstBin === undefined
      ? barThickness(slotSubW)
      : r2(Math.max(1.0, xScaleRaw(firstBin[1]) - xScaleRaw(firstBin[0]) - HISTOGRAM_BAR_GAP));
  // Centre the (possibly capped) bar in its own sub-slot, so a cap takes air off
  // BOTH sides and the group stays symmetric about the band centre.
  const slotX = (i: number, slot: number): number =>
    firstBin !== undefined
      ? r2(xScaleRaw(bins[i]![0]) + HISTOGRAM_BAR_GAP / 2.0)
      : oneStack
        ? r2(slotOriginX(i) + (bandW - slotW) / 2.0)
        : r2(
            slotOriginX(i) + (bandW - barGroupW) / 2.0 + slot * slotSubW + (slotSubW - slotW) / 2.0,
          );

  // ── The WITHHELD placeholder (Phase 2809, D38) ──────────────────────────────
  //
  // An outlined square of WITHHELD_MARK_SIZE, centred on the zero line: a fixed
  // size, so no height implies a value. `x` and `w` are the slot it spans — a
  // grouped bar's own slot, a stacked bar's slot split between its series, or one
  // square per series side by side on the point arms. It carries the datum's OWN
  // mark identity, so a click on it resolves the withheld row.
  /** Where a mark with no value of its own stands on a series' axis: at zero, or at the
   * foot of the plot where the axis does not hold zero (Phase 3127, D91). */
  const baselineOn = ({ niceLo, niceHi, scale }: ValueAxisCore, at: (v: number) => number) =>
    niceLo <= 0.0 && niceHi >= 0.0 && scale?.kind !== 'Log10' ? at(0.0) : r2(plot.PLOT_Y1);
  const zeroY = baselineOn(vAxis, yScale);
  const withheldMark = (
    x: number,
    y: number,
    w: number,
    s: PlottedSeries,
    categoryKey: string,
    name = categoryKey,
  ): Shape =>
    rectangle(
      r2(x),
      r2(y - WITHHELD_MARK_SIZE / 2.0),
      r2(w),
      WITHHELD_MARK_SIZE,
      undefined,
      withheldTip(s.words, name, withMark(s.field, categoryKey, withheldStyle())),
    );
  /** The series with no bar slot, whose placeholders stand at the point. */
  const pointSeries = plotted.filter((s) => s.kind !== 'Bar');
  // Phase 3126 — beside bars, whose own placeholders are on the zero line, the
  // point placeholders stand one square above it, so neither hides the other.
  const stripY = slots.length === 0 ? zeroY : zeroY - WITHHELD_MARK_SIZE - STACK_SEGMENT_GAP;
  /** The point arms' placeholders, after their series (painter's order): one
   * square per such series, side by side and centred on the datum's x. */
  const pushWithheldStrips = (
    centreOf: (i: number) => number | undefined,
    keyOf: (i: number) => string,
  ): void => {
    for (let i = 0; i < n; i++) {
      if (!withheld[i]) continue;
      const cx = centreOf(i);
      if (cx === undefined) continue;
      pointSeries.forEach((s, j) =>
        seriesShapes.push(
          withheldMark(
            cx - (pointSeries.length * WITHHELD_MARK_SIZE) / 2.0 + j * WITHHELD_MARK_SIZE,
            stripY,
            WITHHELD_MARK_SIZE,
            s,
            keyOf(i),
          ),
        ),
      );
    }
  };

  /** Phase 3126 — the scale and the readouts of the axis a series is read against. */
  const scaleOf = (j: number): ((v: number) => number) =>
    plotted[j]!.secondary ? plot.y2Scale : yScale;
  const axisOf = (j: number): ValueAxisCore =>
    plotted[j]!.secondary && vAxis.right !== undefined ? vAxis.right : vAxis;

  // ── The interval (Phase 2654, D39) ──
  //
  // An ERROR BAR on the per-datum marks (Bar, Scatter): a stem from the low end to
  // the high end and a cap at each, in the axis ink, after the mark it qualifies.
  // A BAND on the series marks (Line, Area): one translucent polygon per run of
  // present intervals, in the series colour, behind the one series of a chart that
  // declares it, and over the lines where a series states its own (Phase 3126).
  const intervalInk = styleStrokeInk(AXIS_OPACITY, REFERENCE_STROKE_WIDTH);
  const pushErrorBar = (j: number, cx: number, i: number): void => {
    const iv = intervals[j]![i];
    if (iv === undefined) return;
    const [lo, hi] = iv;
    const x = r2(cx);
    const yLo = scaleOf(j)(lo);
    const yHi = scaleOf(j)(hi);
    const half = INTERVAL_CAP_WIDTH / 2.0;
    const ink = axisOf(j).intervalTip(plotted[j]!.words, categories[i]!, lo, hi, intervalInk);
    seriesShapes.push(
      line(x, yHi, x, yLo, ink),
      line(r2(cx - half), yLo, r2(cx + half), yLo, ink),
      line(r2(cx - half), yHi, r2(cx + half), yHi, ink),
    );
  };
  /** One end of a run of spans on their series' axis, in row order, as the chart's curve
   * runs through it. */
  const edgeOf = (
    j: number,
    ends: readonly (readonly [number, number] | undefined)[],
    end: 0 | 1,
    first: number,
    last: number,
  ): Trace => {
    const points: DrawPoint[] = [];
    for (let i = first; i <= last; i++)
      points.push({ x: xCentre(i), y: scaleOf(j)(ends[i]![end]) });
    return traceThrough(spec.curve, points);
  };
  const pushIntervalBands = (): void =>
    plotted.forEach((s, j) => {
      if (s.kind === 'Bar') return;
      const ends = intervals[j]!;
      for (const [first, last] of presentRuns(n, (i) => ends[i] !== undefined))
        seriesShapes.push(
          traceBand(
            edgeOf(j, ends, 1, first, last),
            edgeOf(j, ends, 0, first, last),
            withTip(
              `${s.words}${TIP_SEPARATOR}${INTERVAL_WORD}`,
              styleFillOpacity(colourFor(j), INTERVAL_BAND_OPACITY),
            ),
          ),
        );
    });

  // ── Bars (Phase 637, 875; by slot since Phase 3126) ──
  //
  // A bar runs from its span's start to its end: zero to the value, or a stack's
  // running sums either side of it. In a stack each segment is shortened by
  // STACK_SEGMENT_GAP on the side facing the next one, so the boundaries read as
  // gaps rather than colour changes (Phase 875) — and only where another DRAWN
  // segment follows (Phase 2809: a missing one draws nothing), so the stack's outer
  // tip keeps its full height and the total stays honest. Math.max(0, …) covers a
  // segment thinner than the gap. A withheld category's slot is split evenly
  // between its series (Phase 2809).
  const pushBars = (): void =>
    slots.forEach((members, slot) => {
      for (let i = 0; i < n; i++) {
        const bx = slotX(i, slot);
        members.forEach((j, k) => {
          const s = plotted[j]!;
          if (withheld[i]) {
            seriesShapes.push(
              withheldMark(
                bx + (k * slotW) / members.length,
                baselineOn(axisOf(j), scaleOf(j)),
                slotW / members.length,
                s,
                categories[i]!,
                names[i]!,
              ),
            );
            return;
          }
          const span = spans[j]![i];
          if (span === undefined) return;
          const y0 = scaleOf(j)(span[0]);
          const y1 = scaleOf(j)(span[1]);
          const followed = members.slice(k + 1).some((next) => spans[next]![i] !== undefined);
          const gap = followed ? STACK_SEGMENT_GAP : 0.0;
          seriesShapes.push(
            rectangle(
              bx,
              r2(Math.min(y0, y1) + (y1 < y0 ? gap : 0.0)),
              slotW,
              r2(Math.max(0.0, Math.abs(y1 - y0) - gap)),
              undefined,
              // Phase 883 — a stack SEGMENT's tip carries its OWN series value,
              // never the running total. This is where an interior segment gets
              // its readout: Phase 881 prints the stack TOTAL at the cap and
              // nothing else, and pointed here for the rest.
              axisOf(j).datumTip(
                s.words,
                names[i]!,
                shown[j]![i] ?? 0.0,
                withFact(
                  facts[j]![i],
                  withMark(s.field, categories[i]!, fillStyle(s, colourFor(j))),
                ),
              ),
            ),
          );
        });
      }
    });

  /** The runs a series' line or edge is drawn over. One point is no line: it is
   * `pushMarkers`' alone (Phase 3127, D91). */
  const drawnRuns = (j: number): (readonly [number, number])[] =>
    presentRuns(n, (i) => spans[j]![i] !== undefined).filter(([first, last]) => last > first);

  const pushLine = (j: number, edge: Trace): void => {
    const s = plotted[j]!;
    seriesShapes.push(
      traceLine(edge, seriesTip(s.words, withSeriesMark(s.field, lineStyle(s, colourFor(j))))),
    );
  };

  // ── Areas (Phase 637) ──
  //
  // One band per run of present values (Phase 2809), under a full-strength edge:
  // closed on the baseline, or in a stack on the boundary below it. Painted in
  // series order, later over earlier; the translucent fill keeps an overlap
  // legible, and the edge keeps each series distinct.
  const pushAreas = (): void =>
    plotted.forEach((s, j) => {
      if (s.kind !== 'Area') return;
      for (const [first, last] of drawnRuns(j)) {
        const edge = edgeOf(j, spans[j]!, 1, first, last);
        const wash = seriesTip(s.words, withSeriesMark(s.field, washStyle(s, colourFor(j))));
        seriesShapes.push(
          s.stacked
            ? traceBand(edge, edgeOf(j, spans[j]!, 0, first, last), wash)
            : traceBandOn(baselineOn(axisOf(j), scaleOf(j)), edge, wash),
        );
        pushLine(j, edge);
      }
    });

  // ── Lines ──
  //
  // One polyline per run of present values (Phase 2809): a gap BREAKS the line
  // rather than dropping it to zero.
  const pushLines = (): void =>
    plotted.forEach((s, j) => {
      if (s.kind !== 'Line') return;
      for (const [first, last] of drawnRuns(j)) pushLine(j, edgeOf(j, spans[j]!, 1, first, last));
    });

  // ── Markers (Phase 3127, D91) ──
  //
  // A point with no neighbour is ALWAYS marked: a line through it has no length and an
  // area under it no width, so it was a value the chart held and did not show. `markers`
  // asks for the rest. Each is one datum's mark, so it says its own value and a click on
  // it finds its row, as a scatter point's does.
  const pushMarkers = (): void =>
    plotted.forEach((s, j) => {
      if (s.kind === 'Bar') return;
      for (const [first, last] of presentRuns(n, (i) => spans[j]![i] !== undefined)) {
        if (first !== last && spec.markers !== true) continue;
        for (let i = first; i <= last; i++)
          seriesShapes.push(
            circle(
              xCentre(i),
              scaleOf(j)(spans[j]![i]![1]),
              SCATTER_POINT_RADIUS,
              axisOf(j).datumTip(
                s.words,
                categories[i]!,
                shown[j]![i] ?? 0.0,
                withMark(s.field, categories[i]!, fillStyle(s, colourFor(j))),
              ),
            ),
          );
      }
    });

  // ── Series geometry ──
  const seriesShapes: Shape[] = [];
  if (spec.kind === 'Bar' || spec.kind === 'Line' || spec.kind === 'Area') {
    // Phase 3126 (D90) — ONE painter's order whatever the chart draws: areas, then
    // bars, then lines, then the placeholders of the series that have no bar slot.
    // A bar never hides a line and an area never washes over a bar, however the
    // list was written; within a kind the list's own order holds. The intervals
    // follow, except that a band the CHART declares (`interval` over `yFields`)
    // stays behind its one series.
    if (spec.series === undefined) pushIntervalBands();
    pushAreas();
    pushBars();
    pushLines();
    pushMarkers();
    pushWithheldStrips(xCentre, (i) => categories[i]!);
    if (spec.series !== undefined) pushIntervalBands();
    // Phase 2654 — the error bars, after every bar.
    slots.forEach((members, slot) => {
      for (const j of members)
        for (let i = 0; i < n; i++) pushErrorBar(j, slotX(i, slot) + slotW / 2.0, i);
    });
  } else if (spec.kind === 'Histogram') pushBars();
  else if (spec.kind === 'Scatter') {
    // Fixed-radius point marks per datum (Phase 636). A missing x or y cell draws
    // NO point (Phase 2809, D38) — a point at 0.0 would be a datum the table never
    // stated; grounded validation makes a non-numeric column loud upstream.
    const xPresent = (i: number): boolean => !Number.isNaN(xValues[i]!);
    // Phase 2654 (D39) — the SIZE channel: above SCATTER_MIN_RADIUS a point's area
    // is proportional to its size, the largest size drawn taking
    // SCATTER_MAX_RADIUS; a missing or negative size draws no point.
    const maxSize = sizes.reduce<number>(
      (acc, v) => (v !== undefined ? Math.max(acc, v) : acc),
      0.0,
    );
    const radiusOf = (i: number): number | undefined => {
      if (sizes.length === 0) return SCATTER_POINT_RADIUS;
      const v = sizes[i];
      if (v === undefined) return undefined;
      return maxSize > 0.0
        ? r2(Math.max(SCATTER_MIN_RADIUS, SCATTER_MAX_RADIUS * Math.sqrt(v / maxSize)))
        : SCATTER_MIN_RADIUS;
    };
    // Phase 2654 (D39) — the PATH channel: each series' points joined in ascending
    // path order (stable); a row on the path whose point is missing or withheld
    // BREAKS it, and a run of one point draws nothing. Painted under the points.
    const pathOrder: number[] =
      pathKeys.length === 0
        ? []
        : rows
            .map((_, i) => i)
            .filter((i) => pathKeys[i] !== undefined)
            .sort((a, b) => pathKeys[a]! - pathKeys[b]!);
    for (let j = 0; j < m; j++) {
      const colour = colourFor(j);
      const seriesValues = series[j]!;
      const yf = plotted[j]!.field;
      const vertex = (k: number): boolean =>
        xPresent(pathOrder[k]!) && seriesValues[pathOrder[k]!] !== undefined;
      for (const [first, last] of presentRuns(pathOrder.length, vertex)) {
        if (last <= first) continue;
        const points: DrawPoint[] = [];
        for (let k = first; k <= last; k++) {
          const i = pathOrder[k]!;
          points.push({ x: xScale(xValues[i]!), y: yScale(seriesValues[i]!) });
        }
        seriesShapes.push(
          polyline(points, seriesTip(yf, withSeriesMark(yf, styleStroke(colour, 2.0)))),
        );
      }
    }
    for (let j = 0; j < m; j++) {
      const colour = colourFor(j);
      const seriesValues = series[j]!;
      const yf = plotted[j]!.field;
      for (let i = 0; i < n; i++) {
        const v = seriesValues[i];
        const radius = radiusOf(i);
        if (v === undefined || !xPresent(i) || radius === undefined) continue;
        const markStyle = withFact(
          facts[j]![i],
          withMark(yf, formatNum(xValues[i]!), styleFill(colour)),
        );
        const size = sizes[i];
        seriesShapes.push(
          circle(
            xScale(xValues[i]!),
            yScale(v),
            radius,
            // The tip's middle part is the x cell as PROJECTED
            // (`categories[i]`), not the mark id's canonical numeric form: the
            // id is for object constancy, the tip is for a human, and on a
            // temporal axis the projection is the ISO date, not a day count.
            size === undefined
              ? datumTip(yf, categories[i]!, v, markStyle)
              : datumTipWith(
                  yf,
                  categories[i]!,
                  v,
                  `${sizeField!} ${formatValue(undefined, 1.0, false, size, size)}`,
                  markStyle,
                ),
          ),
        );
      }
    }
    // Phase 2654 — the error bars, after the points.
    for (let j = 0; j < m; j++)
      for (let i = 0; i < n; i++) if (xPresent(i)) pushErrorBar(j, xScale(xValues[i]!), i);
    // A withheld row keys its placeholder as its point would have been keyed, and
    // a row with no x has no position to draw one at.
    pushWithheldStrips(
      (i) => (xPresent(i) ? xScale(xValues[i]!) : undefined),
      (i) => formatNum(xValues[i]!),
    );
  }
  return {
    xCentre,
    /** Whether the chart's bars are one stack to a category, which takes the band's
     * middle rather than a slot of a group. */
    oneStack,
    /** The distance between two slots' centres: the band's own for `oneStack`, a
     * histogram's bar. */
    slotPitch: firstBin !== undefined ? slotW : oneStack ? bandW : slotSubW,
    slotW,
    slotX,
    seriesShapes,
  };
};
type SeriesMarks = ReturnType<typeof seriesMarks>;

/**
 * The names a chart of lines asked for at its lines' ends (Phase 3127, D91), each in its
 * series' colour beside the last point the series draws; `undefined` where they do not
 * all fit whole, and then the legend has them.
 *
 * The names stand in one column, a line apart, as near the points they name as that
 * allows: names that would overlap share out the space they need about the middle of
 * where they were. One that ends up away from its point is joined to it by a thin line.
 */
const seriesEnds = (
  { spans, plotted, m, n }: SeriesData,
  vAxis: ValueAxis,
  { lineHeight: pitch }: Frame,
  { legendEntries, legendTexts, legendLabels }: LegendLayout,
  plot: PlotArea,
  marks: SeriesMarks,
): { readonly shapes: Shape[]; readonly boxes: ChartLegendBox[] } | undefined => {
  const ends = plotted
    .flatMap((s, j) => {
      const scale = s.secondary && vAxis.right !== undefined ? plot.y2Scale : plot.yScale;
      for (let i = n - 1; i >= 0; i--) {
        const span = spans[j]![i];
        if (span !== undefined) return [{ j, x: marks.xCentre(i), y: scale(span[1]) }];
      }
      return [];
    })
    .sort((a, b) => a.y - b.y || a.j - b.j);
  const cut = legendEntries.some(([, name], j) => name !== legendTexts[j]);
  if (cut || ends.length < m || ends.length * pitch > plot.PLOT_H) return undefined;

  const labelX = r2(Math.max(...ends.map((at) => at.x)) + LEGEND_COLUMN_GAP);
  // Each name's place less the places above it is the one number that must not fall from
  // a name to the next. Neighbours that fall are pooled at their mean.
  const pools: { total: number; size: number }[] = [];
  ends.forEach((at, k) => {
    let pool = { total: at.y - k * pitch, size: 1 };
    for (
      let above = pools[pools.length - 1];
      above !== undefined && above.total / above.size > pool.total / pool.size;
      above = pools[pools.length - 1]
    ) {
      pools.pop();
      pool = { total: above.total + pool.total, size: above.size + pool.size };
    }
    pools.push(pool);
  });
  const places = pools.flatMap(({ total, size }) =>
    Array.from({ length: size }, () => total / size),
  );
  const top = plot.PLOT_Y0 + pitch / 2.0;
  const lowest = plot.PLOT_Y1 - pitch / 2.0 - (ends.length - 1) * pitch;

  const placed = ends.map((at, k) => ({
    ...at,
    named: r2(Math.max(top, Math.min(lowest, places[k]!)) + k * pitch),
  }));
  const boxes = placed.map(({ j, named }) => ({
    series: j,
    x: labelX,
    y: r2(named - pitch / 2.0),
    width: r2(textWidth(TICK_FONT_SIZE, legendTexts[j]!)),
    height: pitch,
  }));
  const shapes = placed.flatMap((at) => {
    const y = at.named;
    const colour = colourFor(at.j);
    const moved = Math.abs(y - at.y) > pitch / 2.0 || at.x + LEGEND_COLUMN_GAP < labelX;
    const name = label(labelX, r2(y + 4.0), legendLabels[at.j]!, {
      ...textStyle(undefined, 'Start', TICK_FONT_SIZE, 'Normal'),
      ...styleFill(colour),
    });
    return moved
      ? [
          line(
            r2(at.x + DATA_LABEL_PADDING + SCATTER_POINT_RADIUS),
            at.y,
            r2(labelX - SCATTER_POINT_RADIUS),
            y,
            {
              ...styleStroke(colour, 1.0),
              opacity: { kind: 'Static', value: SERIES_END_LEADER_OPACITY },
            },
          ),
          name,
        ]
      : [name];
  });
  return { shapes, boxes };
};

/** Every bar's cap: its series, its slot's middle and the value it ends at. A stack
 * has one, its TOTAL — the value the whole bar's height means — and a category with
 * no drawn segment (Phase 2809) has none. A stack of shares always ends at 100%, so
 * it has no cap to write (Phase 3126). */
const barCaps = (
  { slots, spans, plotted, normalized, n }: SeriesData,
  marks: SeriesMarks,
): (readonly [number, number, number])[] =>
  slots.flatMap((members, slot) => {
    if (normalized && plotted[members[0]!]!.stacked) return [];
    return Array.from({ length: n }, (_, i) => i).flatMap((i) => {
      const drawn = members.flatMap((j) => (spans[j]![i] === undefined ? [] : [spans[j]![i]!]));
      return drawn.length === 0
        ? []
        : [
            [
              members[0]!,
              marks.slotX(i, slot) + marks.slotW / 2.0,
              drawn[drawn.length - 1]![1],
            ] as const,
          ];
    });
  });

/** The box a drawn label occupies: `[x0, y0, x1, y1]`. */
type LabelBox = readonly [number, number, number, number];

// Stage 9 (`annotationMarks`) — reference lines, range bands, event markers and
// the annotation labels, whose boxes the data labels then yield to.
const annotationMarks = (data: SeriesData, xAxis: CategoryAxis, frm: Frame, plot: PlotArea) => {
  const { referenceLines, statedLines, valueBands, referenceLinesX } = data;
  const { isTemporal, eventMarkers, xBands } = xAxis;
  const { PLOT_X0 } = frm;
  const { PLOT_X1, centreX, boundaryX, PLOT_Y0, PLOT_Y1, yScale, xScale } = plot;
  /** `[x0, y0, x1, y1]` of every admitted annotation label, filled by the
   * annotation pass below, which runs before the data labels are placed. */
  const annotationLabelBoxes: LabelBox[] = [];

  // ── Annotations (Phase 1490 — §4l) — the marks, then the labels ────────────
  //
  // TWO lists, not one, because §4l's draw order separates them: the lines sit in
  // front of the series (rung 3) and EVERY annotation label is last, above all
  // marks (rung 4). Within each rung the tie is document order inside the case,
  // which is the same order `<n>` counts in — so the mark id and the paint order
  // are read off one list and cannot disagree.
  //
  // The order is stated in the design doc, pinned by the goldens, and left to no
  // stylesheet on purpose: in inline SVG z-order IS emission order, so a host
  // that painted these in a different sequence would still produce a valid
  // document showing a different picture, and no schema or validator could see it.
  const referenceStyle = styleStrokeInk(REFERENCE_OPACITY, REFERENCE_STROKE_WIDTH);

  // `Quiet` — the vocabulary's own word for subordinate text, and the only label
  // in this lowering that takes it (the visible title is `Loud`, every other
  // label `Normal`). An annotation label NAMES a line the picture has already
  // drawn, so it should not compete with the values and the axis names that carry
  // the data; it is also what makes an annotation label identifiable in a lowered
  // drawing at all, since a `Start`-anchored muted 12px label is otherwise exactly
  // what a Phase-881 endpoint data label is.
  const annotationLabelStyle = textStyle(
    LABEL_OPACITY,
    'Start',
    ANNOTATION_LABEL_FONT_SIZE,
    'Quiet',
  );

  /** An annotation label, under Phase 881's rule and the Phase 1143 text contract
   * at once. `textFitsBox` is the single predicate and a no-fit is a SUPPRESSION
   * — never a clip, never an overlap, never a nudge onto a mark — but it can only
   * be asked of a `Literal`: the text behind a `Bound` or an `I18n` arm is not
   * known here, and measuring text that is not the text drawn is silently wrong.
   * So a non-`Literal` label is admitted on PRESENCE and may overrun, which is the
   * same honest boundary the text contract draws for truncation. A suppressed
   * label never suppresses its annotation: the line still draws. */
  const annotationLabelShape = (
    x: number,
    baseline: number,
    maxWidth: number,
    maxHeight: number,
    t: TextSource,
  ): Shape[] => {
    const fits =
      t.kind === 'Literal'
        ? textFitsBox(
            ANNOTATION_LABEL_FONT_SIZE,
            TEXT_LINE_HEIGHT_FACTOR,
            maxWidth,
            maxHeight,
            t.value,
          )
        : true;
    if (!fits) return [];
    const lx = r2(x);
    const lb = r2(baseline);
    // Phase 3194 — the box it occupies, for the data labels to yield to: its
    // measured width, or for a non-`Literal` arm (text unknown here) the whole
    // budget it was admitted against; one line above its baseline.
    const w = t.kind === 'Literal' ? textWidth(ANNOTATION_LABEL_FONT_SIZE, t.value) : maxWidth;
    annotationLabelBoxes.push([
      lx,
      lb - textLineHeight(ANNOTATION_LABEL_FONT_SIZE, TEXT_LINE_HEIGHT_FACTOR),
      lx + w,
      lb,
    ]);
    return [label(lx, lb, t, annotationLabelStyle)];
  };

  /** For vertical lines at `xs`, the x each one's label must not reach: its
   * successor in `(x, index)` order, or the plot's right edge for the last. One
   * rule for the event markers and the x reference lines (Phase 2654). */
  const labelRightOf = (xs: readonly number[]): number[] => {
    const order = xs
      .map((_, i) => i)
      .sort((a, b) => (xs[a]! - xs[b]! !== 0 ? xs[a]! - xs[b]! : a - b));
    const right = xs.map(() => PLOT_X1);
    for (let r = 0; r < order.length - 1; r++) right[order[r]!] = xs[order[r + 1]!]!;
    return right;
  };

  const referenceLineShapes: Shape[] = [
    ...referenceLines.map(([v], i) => {
      const y = yScale(v);
      // Phase 642 identity: `annotation|<case>|<n>`, with `<n>` the document-order
      // index within this case. NOT the value itself — a float has no canonical
      // string form the wire defines, and an ordinal is unique by construction and
      // moved by no data change.
      return line(r2(PLOT_X0), y, r2(PLOT_X1), y, {
        ...referenceStyle,
        markId: `annotation|reference|${i}`,
      });
    }),
    // Phase 2654 — the x reference lines: the same line standing across the
    // plot's height at a numeric x, numbered in their own case.
    ...referenceLinesX.map(([v], i) => {
      const x = xScale(v);
      return line(x, r2(PLOT_Y0), x, r2(PLOT_Y1), {
        ...referenceStyle,
        markId: `annotation|referencex|${i}`,
      });
    }),
  ];

  /** Phase 2654 — the x each x reference line's label must not reach: the next
   * line to its right, the event markers' rule exactly (`labelRightOf`). */
  const referenceXLabelRight: number[] = labelRightOf(referenceLinesX.map(([v]) => xScale(v)));

  /** The range bands as PLOT RECTANGLES — `(index, x0, y0, x1, y1, label)`,
   * ordered by the per-case index both arms were numbered with, so the paint
   * order and the `annotation|band|<n>` ids agree by construction rather than by
   * the arms happening to be appended the right way round.
   *
   * EACH BAND SPANS THE OTHER AXIS IN FULL, because the band's claim is about ONE
   * axis: a tolerance band that stopped short of the plot's edge would be
   * asserting something about x it was never given.
   *
   * THE X ARM TAKES PHASE 903'S BOUNDARIES, not its centres — which is where the
   * band differs from the event marker drawn from the same address. A marker is a
   * POSITION and a band is an EXTENT, so "Q2 to Q3" runs from Q2's band START to
   * Q3's band END. On a continuous temporal axis a date IS a position, so the band
   * runs between the two mapped days and there are no boundaries to take. */
  const rangeBands: readonly (readonly [
    number,
    number,
    number,
    number,
    number,
    TextSource | undefined,
  ])[] = [
    ...valueBands.map(
      ([i, lo, hi, lbl]) => [i, r2(PLOT_X0), yScale(hi), r2(PLOT_X1), yScale(lo), lbl] as const,
    ),
    ...xBands.map(([i, a, b, lbl]) => {
      const x0 = isTemporal ? xScale(a) : boundaryX(a);
      const x1 = isTemporal ? xScale(b) : boundaryX(b + 1);
      return [i, x0, r2(PLOT_Y0), x1, r2(PLOT_Y1), lbl] as const;
    }),
  ].sort((p, q) => p[0] - q[0]);

  /** The band's ink: `currentColor` as a FILL at `BAND_OPACITY`, with no stroke.
   * §4l's prohibition is what makes this one line: the wire carries no colour, no
   * opacity and no edge, so there is nothing here to read off the annotation. */
  const bandStyle = styleFillOpacity(INK, BAND_OPACITY);

  const rangeBandShapes: Shape[] = rangeBands.map(([i, x0, y0, x1, y1]) =>
    rectangle(
      x0,
      y0,
      r2(x1 - x0),
      r2(y1 - y0),
      // No corner radius. A band is a region of the SPACE, and a rounded region
      // would read as an object drawn on the chart rather than as part of its
      // ground.
      undefined,
      { ...bandStyle, markId: `annotation|band|${i}` },
    ),
  );

  const eventStyle = styleStrokeInk(EVENT_OPACITY, EVENT_STROKE_WIDTH);

  /** The x an event marker's line stands at (Phase 1491). PHASE 903'S SPLIT,
   * applied to an address rather than to a datum: a BAND axis has no positions,
   * only extents, so the marker sits at the band's CENTRE — the same place the
   * band's own label sits. A CONTINUOUS axis has positions, so the marker sits at
   * the mapped value. */
  const eventMarkerX = (i: number): number => {
    const at = eventMarkers[i]![0];
    return isTemporal ? xScale(at) : centreX(at);
  };

  const eventMarkerShapes: Shape[] = eventMarkers.map((_, i) => {
    const x = eventMarkerX(i);
    return line(x, r2(PLOT_Y0), x, r2(PLOT_Y1), {
      ...eventStyle,
      markId: `annotation|event|${i}`,
    });
  });

  /** The x each event marker's label must not reach — Phase 881's rule applied
   * ALONG X, which is where this member earns its own phase.
   *
   * Markers close together are the normal case (five shocks in a decade land
   * within a few pixels of each other), and the rule is: never overlapped, never
   * nudged across another marker, SUPPRESSED on no fit. So a label's width budget
   * runs to its NEIGHBOUR's line rather than to the plot edge, and the neighbour
   * is the successor in `(x, document index)` order — total and stable, so the
   * goldens pin one answer.
   *
   * Two markers on ONE position are legitimate (§4l says so explicitly, which is
   * why identity is an ordinal rather than the address). They fall out of the same
   * rule rather than needing one of their own: the earlier gets a budget of zero
   * and is suppressed, the later runs to the next distinct position. */
  const eventLabelRight: number[] = labelRightOf(eventMarkers.map((_, i) => eventMarkerX(i)));

  const annotationLabelShapes: Shape[] = [
    ...referenceLines.flatMap(([v, lbl], i) => {
      if (lbl === undefined) return [];
      const y = yScale(v);
      const above = y - ANNOTATION_LABEL_NUDGE_Y;
      const roomAbove = Math.max(0.0, above - PLOT_Y0 - ANNOTATION_LABEL_PADDING);
      // Phase 3129 (D94) — a reader may leave a handle's line at the top of the axis, and
      // its name goes with it: below the line where no line of text fits above. A line the
      // chart states keeps Phase 1490's rule.
      const fitsAbove =
        i < statedLines ||
        textLineHeight(ANNOTATION_LABEL_FONT_SIZE, TEXT_LINE_HEIGHT_FACTOR) <= roomAbove;
      const baseline = fitsAbove
        ? above
        : y + ANNOTATION_LABEL_FONT_SIZE + ANNOTATION_LABEL_NUDGE_Y;
      const x = PLOT_X0 + ANNOTATION_LABEL_OFFSET_X;
      return annotationLabelShape(
        x,
        baseline,
        // The width budget runs to the PLOT's right edge: beyond it lies the
        // legend column or the right margin, and a label that ran into either is
        // the collision the gate exists to refuse.
        Math.max(0.0, PLOT_X1 - x - ANNOTATION_LABEL_PADDING),
        fitsAbove ? roomAbove : Math.max(0.0, PLOT_Y1 - y - ANNOTATION_LABEL_PADDING),
        lbl,
      );
    }),
    // Phase 1491 — the event markers' labels, after the reference lines' and in
    // document order within their own case. Both families are rung 4, so this is a
    // tie inside a rung; ordering by case keeps every pre-1491 golden
    // byte-identical, and §4l's tiebreak is honoured inside each run.
    ...eventMarkers.flatMap(([, lbl], i) => {
      if (lbl === undefined) return [];
      // AT THE TOP OF THE PLOT, beside the line. Top rather than beside the mark
      // it names, because a vertical marker names no single datum — it names the
      // whole column of the picture — and the top is the one place on that column
      // no series occupies by construction.
      const x = eventMarkerX(i) + ANNOTATION_LABEL_OFFSET_X;
      const baseline = PLOT_Y0 + ANNOTATION_LABEL_FONT_SIZE + ANNOTATION_LABEL_NUDGE_Y;
      return annotationLabelShape(
        x,
        baseline,
        Math.max(0.0, eventLabelRight[i]! - x - ANNOTATION_LABEL_PADDING),
        // The vertical budget is the plot's own height: one line always fits it,
        // which is the honest statement — markers collide along X, and that is the
        // axis the gate is really measuring.
        Math.max(0.0, PLOT_Y1 - PLOT_Y0 - ANNOTATION_LABEL_PADDING),
        lbl,
      );
    }),
    // Phase 1492 — the range bands' labels, after the other two cases'. All three
    // are rung 4, so the case order here is a tie inside a rung and is chosen to
    // keep every pre-1492 golden byte-identical.
    ...rangeBands.flatMap(([, x0, y0, x1, y1, lbl]) => {
      if (lbl === undefined) return [];
      // INSIDE THE BAND'S TOP EDGE, which is one rule serving both arms rather
      // than two placements: the top-left corner of the band's own rectangle is
      // the one point every band has, whichever axis it spans, and it is where a
      // reader looks for the name of a region. Inside and not above, deliberately
      // — a label ABOVE a value band would sit over the series, and a label above
      // an x band would leave the plot entirely.
      const x = x0 + ANNOTATION_LABEL_OFFSET_X;
      const baseline = y0 + ANNOTATION_LABEL_FONT_SIZE + ANNOTATION_LABEL_NUDGE_Y;
      return annotationLabelShape(
        x,
        baseline,
        // BOTH BUDGETS ARE THE BAND'S OWN, not the plot's, and that is what makes
        // this member's gate bite where the other two's do not. A narrow x band is
        // the ordinary case — a fortnight on a decade axis — and its name will not
        // fit inside it. Suppressed, per Phase 881, and the band still draws.
        Math.max(0.0, x1 - x - ANNOTATION_LABEL_PADDING),
        Math.max(0.0, y1 - y0 - ANNOTATION_LABEL_PADDING),
        lbl,
      );
    }),
    // Phase 2654 — the x reference lines' labels, last of the rung: at the top of
    // the plot beside the line, the width budget running to the next line.
    ...referenceLinesX.flatMap(([v, lbl], i) => {
      if (lbl === undefined) return [];
      const x = xScale(v) + ANNOTATION_LABEL_OFFSET_X;
      const baseline = PLOT_Y0 + ANNOTATION_LABEL_FONT_SIZE + ANNOTATION_LABEL_NUDGE_Y;
      return annotationLabelShape(
        x,
        baseline,
        Math.max(0.0, referenceXLabelRight[i]! - x - ANNOTATION_LABEL_PADDING),
        Math.max(0.0, PLOT_Y1 - PLOT_Y0 - ANNOTATION_LABEL_PADDING),
        lbl,
      );
    }),
  ];
  return {
    annotationLabelBoxes,
    referenceLineShapes,
    rangeBandShapes,
    eventMarkerShapes,
    annotationLabelShapes,
  };
};
type AnnotationMarks = ReturnType<typeof annotationMarks>;

// Stage 10 (`dataLabels`) — the values written at the bar caps and line ends, each
// measured against the room the frame left and the annotation labels' boxes.
const dataLabels = (
  spec: ChartLowerSpec,
  data: SeriesData,
  vAxis: ValueAxis,
  frm: Frame,
  legendBox: LegendLayout,
  plot: PlotArea,
  marks: SeriesMarks,
  annotations: AnnotationMarks,
) => {
  const { n, plotted, spans, shown, normalized, slots } = data;
  const { yDisplayUnit, right } = vAxis;
  const { canvas, subtitleBand, PLOT_X0 } = frm;
  const { legendPos, legendTopRowsH } = legendBox;
  const { PLOT_X1, PLOT_Y0, PLOT_Y1 } = plot;
  const { xCentre, oneStack, slotPitch, seriesShapes } = marks;
  const { annotationLabelBoxes } = annotations;
  /** Phase 3126 — the scale and the tick text of the axis a series is read against:
   * a label is written as its own axis writes a value. */
  const axisOf = (j: number): readonly [(v: number) => number, (v: number) => string] =>
    plotted[j]!.secondary && right !== undefined
      ? [plot.y2Scale, right.yTickText]
      : [plot.yScale, vAxis.yTickText];
  // ── Data labels (Phase 881) — the values, written selectively ───────────────
  //
  // Two states and no third: `Off` (the default, and what an absent field means)
  // and `Ends`. There is deliberately NO all-points mode — a number on every
  // interior point is the clutter this vocabulary exists to prevent, so the API
  // cannot express it. `Ends` names the placements that read on their own:
  //
  //   * BARS label the CAP — above a positive cap, below a negative one, the two
  //     exact mirrors about the cap.
  //   * A GROUPED bar labels every bar. A STACKED bar labels the TOTAL at the
  //     stack cap and nothing else: an interior segment's value is unreadable
  //     against the segment above it, and the legend plus the hover readout
  //     already serve it.
  //   * LINES and AREA EDGES label the LAST point of each series, right of the
  //     endpoint and nudged up off the line.
  //   * SCATTER gets nothing in v1 (recorded decision): a scatter's x IS a value
  //     axis, so its last ROW carries no meaning its first does not, and
  //     labelling by row order would present an accident of the feed as a
  //     reading of the chart.
  //   * PIE is unchanged — its legend already carries `name (NN%)`.
  //
  // Every value goes through `yTickText`, so a label and a tick agree by
  // construction. NO LABEL EVER MOVES A MARGIN: the plot rectangle is decided
  // long before this point, so a label either fits the room the picture already
  // has or it is SUPPRESSED — never clipped, never overlapped, never relocated
  // inside the bar.
  const dataLabelsOn = spec.dataLabels === 'Ends';
  const dataLabelLine = textLineHeight(DATA_LABEL_FONT_SIZE, TEXT_LINE_HEIGHT_FACTOR);
  // Label-role ink at the chrome opacity — NEVER the series colour: a value is a
  // reading of the mark, not a second copy of its identity.
  const dataLabelStyleFor = (anchor: TextAnchor): DrawStyle =>
    textStyle(LABEL_OPACITY, anchor, DATA_LABEL_FONT_SIZE, 'Normal');
  const dataLabelShapes: Shape[] = [];

  // ── The rooms a label is measured against (Phase 3194, D82) ──
  //
  //   1. THE TOP BAND. Above a positive cap and above an end label the room runs
  //      to the CEILING: the lowest bottom edge of what the frame draws above the
  //      plot (title, subtitle, a top legend row, the display-unit slot; a text's
  //      bottom edge is its baseline), capped at the plot's top edge, plus the
  //      padding. The room below a negative cap is unchanged.
  //   2. THE END LABEL'S SIDE, one decision per chart (`pushEndpointLabels`).
  //   3. ONE WIDTH DECISION for a grouped bar's caps (the dispatch below).
  //
  // And a data label never overlaps an annotation label: one whose box, grown by
  // the padding, meets an admitted annotation label's box is suppressed.
  const topBandEdges: number[] = [];
  if (spec.title !== undefined) topBandEdges.push(canvas.titleBaselineY);
  if (spec.subtitle !== undefined) topBandEdges.push(SUBTITLE_BASELINE_Y);
  if (legendPos === 'Top')
    topBandEdges.push(legendTopRowsH + subtitleBand + Math.max(34.0 + 10.0, 43.0));
  if (
    (yDisplayUnit.label !== '' && spec.subtitle === undefined) ||
    (right !== undefined && right.yDisplayUnit.label !== '')
  )
    topBandEdges.push(PLOT_Y0 - 12.0);
  const topBandBottom = topBandEdges.reduce((acc, e) => Math.max(acc, e), 0.0);
  const ceiling = r2(Math.min(topBandBottom, PLOT_Y0) + DATA_LABEL_PADDING);

  /** The box a label occupies, grown by the padding. */
  const paddedBox = (anchor: TextAnchor, x: number, baseline: number, text: string): LabelBox => {
    const w = textWidth(DATA_LABEL_FONT_SIZE, text);
    const x0 = anchor === 'Middle' ? x - w / 2.0 : anchor === 'End' ? x - w : x;
    const pad = DATA_LABEL_PADDING;
    return [x0 - pad, baseline - dataLabelLine - pad, x0 + w + pad, baseline + pad];
  };

  const meetsAny = (obstacles: readonly LabelBox[], [x0, y0, x1, y1]: LabelBox): boolean =>
    obstacles.some(([bx0, by0, bx1, by1]) => x0 < bx1 && bx0 < x1 && y0 < by1 && by0 < y1);

  // Phase 3126 — on a chart that draws more than one kind of mark, or measures
  // against two axes, a label yields in the same way to every line, and an END
  // label to every bar and every cap label too.
  // Phase 3127 — and with names at the lines' ends the label stands left of the point,
  // where the line is.
  const namesAtEnds = legendPos === 'EndsWithSeries';
  const mixed =
    namesAtEnds || new Set(plotted.map((s) => s.kind)).size > 1 || plotted.some((s) => s.secondary);
  const linePieces = mixed ? seriesShapes.flatMap(tracePieces) : [];
  /** Whether a line or an area edge runs through the box: its height at the two
   * ends of the box's width, or of its own where it is the shorter, spans it. */
  const crossed = ([x0, y0, x1, y1]: LabelBox): boolean =>
    linePieces.some(([p, q]) => {
      const [a, b] = p.x <= q.x ? [p, q] : [q, p];
      const from = Math.max(a.x, x0);
      const to = Math.min(b.x, x1);
      if (from >= to) return false;
      const height = (x: number): number => a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
      return Math.min(height(from), height(to)) < y1 && Math.max(height(from), height(to)) > y0;
    });

  /** The boxes an end label must clear besides the annotation labels'. */
  const obstacles: LabelBox[] = [...annotationLabelBoxes];

  /** The single fit gate: `fitsBox` against the room the placement actually has,
   * no obstacle met and no line crossed. Answers the box of a label drawn. */
  const pushDataLabel = (
    clearOf: readonly LabelBox[],
    anchor: TextAnchor,
    x: number,
    baseline: number,
    maxWidth: number,
    maxHeight: number,
    text: string,
  ): LabelBox | undefined => {
    const lx = r2(x);
    const lb = r2(baseline);
    const box = paddedBox(anchor, lx, lb, text);
    if (
      !textFitsBox(DATA_LABEL_FONT_SIZE, TEXT_LINE_HEIGHT_FACTOR, maxWidth, maxHeight, text) ||
      meetsAny(clearOf, box) ||
      crossed(box)
    )
      return undefined;
    dataLabelShapes.push(label(lx, lb, literal(text), dataLabelStyleFor(anchor)));
    return box;
  };

  /** A value at a bar's cap, centred on `cx`. The slot pitch is the distance to the
   * NEXT label's centre, so the budget is what separates two labels rather than
   * what fits one bar. */
  const pushCapLabel = (j: number, cx: number, v: number): LabelBox | undefined => {
    const [scale, text] = axisOf(j);
    const capY = scale(v);
    const maxWidth = Math.max(0.0, slotPitch - 2.0 * DATA_LABEL_PADDING);
    return v < 0.0
      ? pushDataLabel(
          annotationLabelBoxes,
          'Middle',
          cx,
          capY + DATA_LABEL_OFFSET_Y + DATA_LABEL_FONT_SIZE,
          maxWidth,
          PLOT_Y1 - capY - DATA_LABEL_OFFSET_Y - DATA_LABEL_PADDING,
          text(v),
        )
      : pushDataLabel(
          annotationLabelBoxes,
          'Middle',
          cx,
          capY - DATA_LABEL_OFFSET_Y,
          maxWidth,
          capY - DATA_LABEL_OFFSET_Y - ceiling,
          text(v),
        );
  };

  /** The series-endpoint labels, in series order, each a baseline and its text. Two gates, the second the
   * vertical analogue of the cap labels' pitch: every endpoint label shares one
   * x, so the thing they collide with is each other. A label is admitted only
   * when its line clears every ALREADY-ADMITTED one — series order decides who
   * yields, which makes the outcome deterministic. */
  const pushEndpointLabels = (ends: readonly (readonly [number, string])[]): void => {
    if (n === 0) return;
    const px = xCentre(n - 1);
    // Phase 2809 — a series whose LAST value is missing or withheld has no
    // endpoint to label: a number there would belong to no mark.
    const admitInOrder = (admit: (baseline: number, text: string) => boolean): void => {
      const admitted: number[] = [];
      for (const [baseline, text] of ends) {
        const separated = admitted.every(
          (b) => Math.abs(b - baseline) >= dataLabelLine + DATA_LABEL_PADDING,
        );
        if (separated && admit(baseline, text)) admitted.push(baseline);
      }
    };
    // Rule 2 — THE SIDE, one decision per chart, on the widest label the vertical
    // gates (separation, the height to the ceiling) admit: right of the last point
    // where it fits, as before, else every label LEFT of it, end-anchored, the
    // mirror of the right-hand placement. On a date axis the last point IS the
    // plot's right edge, so nothing fits to its right.
    let widest = 0.0;
    admitInOrder((baseline, text) => {
      if (dataLabelLine > baseline - ceiling) return false;
      widest = Math.max(widest, textWidth(DATA_LABEL_FONT_SIZE, text));
      return true;
    });
    // The budget on the right runs to the PLOT's right edge, not the canvas's:
    // beyond it lies the legend column, and running into it is the collision the
    // gate refuses. On the left it runs to the plot's left edge.
    const rightX = px + DATA_LABEL_END_OFFSET_X;
    // A name at the line's end has that side (Phase 3127, D91).
    const rightRoom = namesAtEnds ? 0.0 : Math.max(0.0, PLOT_X1 - rightX - DATA_LABEL_PADDING);
    const leftX = px - DATA_LABEL_END_OFFSET_X;
    const [anchor, labelX, maxWidth]: [TextAnchor, number, number] =
      widest <= rightRoom
        ? ['Start', rightX, rightRoom]
        : ['End', leftX, Math.max(0.0, leftX - PLOT_X0 - DATA_LABEL_PADDING)];
    admitInOrder(
      (baseline, text) =>
        pushDataLabel(obstacles, anchor, labelX, baseline, maxWidth, baseline - ceiling, text) !==
        undefined,
    );
  };

  // Phase 3194 — the data labels are placed once the annotation labels are known,
  // so they can yield to them; they are still DRAWN in their own slot.
  if (dataLabelsOn && (spec.kind === 'Bar' || spec.kind === 'Line' || spec.kind === 'Area')) {
    // Rule 3 — ONE width decision for the grouped caps, made on the widest label of
    // the chart against the slot pitch: either every cap label passes the width
    // test or none is drawn; the height test stays per label. One stack to a
    // category is not a group: its labels are a band apart, and each is tested.
    const caps = barCaps(data, marks);
    const widestCap = caps.reduce(
      (acc, [j, , v]) => Math.max(acc, textWidth(DATA_LABEL_FONT_SIZE, axisOf(j)[1](v))),
      0.0,
    );
    if (oneStack || widestCap <= Math.max(0.0, slotPitch - 2.0 * DATA_LABEL_PADDING))
      for (const [j, cx, v] of caps) {
        const box = pushCapLabel(j, cx, v);
        if (box !== undefined) obstacles.push(box);
      }
    // The placeholders stand with the bars here; with no bar drawn an end label
    // reads against the annotation labels alone, as it always has.
    if (slots.length > 0)
      for (const shape of seriesShapes)
        if (shape.kind === 'Rectangle')
          obstacles.push([shape.x, shape.y, shape.x + shape.width, shape.y + shape.height]);

    // Each line's and each area's label at the last row, on its own drawn edge. A
    // stacked area's is the cumulative value there — the edge that was drawn, not
    // the series' own datum, which is nowhere on the picture — and a share's is the
    // share itself, at the middle of its band (Phase 3126). A series whose LAST
    // value is missing or withheld has no endpoint to label (Phase 2809).
    pushEndpointLabels(
      plotted.flatMap((s, j): (readonly [number, string])[] => {
        const span = spans[j]![n - 1];
        const share = shown[j]![n - 1];
        if (s.kind === 'Bar' || span === undefined || share === undefined) return [];
        const [scale, text] = axisOf(j);
        return normalized && s.stacked
          ? [[scale((span[0] + span[1]) / 2.0) + 4.0, text(share)]]
          : [[scale(span[1]) - DATA_LABEL_END_NUDGE_Y, text(span[1])]];
      }),
    );
  }
  return { dataLabelShapes };
};

/** How much of a legend label's strength a muted series keeps (Phase 3128, D92). Its
 * swatch is hollow as well, so the two are told apart without it. */
const MUTED_LABEL_SHARE = 0.6;

// Stage 11 (`legendAndTitles`) — the legend shapes and the title and subtitle.
const legendAndTitles = (
  spec: ChartLowerSpec,
  frm: Frame,
  legendBox: LegendLayout,
  plot: PlotArea,
) => {
  const { canvas, tickSize, subtitleBand, PLOT_X0 } = frm;
  const { legendRows, legendEntries, legendLabels, bandPlaces, legendPos, legendBandH } = legendBox;
  const { legendTexts } = legendBox;
  const { PLOT_X1, PLOT_Y0 } = plot;
  // ── Legend (Phase 880) — one entry list, four placements ──
  //
  // COLUMN (`Right`, the shipped default): one row per entry, the plot already
  // shrunk by the column above. Rows are TOP-ALIGNED with the plot rather than
  // vertically centred, deliberately: centring makes row j's y a function of the
  // entry COUNT, so adding a series moves every row that was already there —
  // chrome sliding under a data refresh is what the mark-identity rule exists to
  // avoid. Reading order is also series order, which is the order the rows are
  // in. This is what structurally retires the overflow: a band's width is the
  // SUM of its entries, a column's is the MAX of them (bounded and truncated at
  // the bound) with one pitch per entry down 400 px of canvas.
  //
  // BAND (`Top` / `Bottom`): Phase 879's horizontal row, laid out cumulatively
  // from the plot's left edge at each entry's own natural width — unchanged for
  // `Top`, which is the pre-880 shape every pre-880 golden pins. A band that
  // cannot PACK into the plot's width no longer runs off the edge: `bandOverflow`
  // above sends the whole legend to the column instead (operator decision,
  // 2026-08-18), so by the time this arm is reached the entries are known to fit.
  const legendLabelStyle = (j: number): DrawStyle =>
    textStyle(
      legendBox.muted(j) ? LABEL_OPACITY * MUTED_LABEL_SHARE : LABEL_OPACITY,
      'Start',
      tickSize,
      'Normal',
    );
  const legend: Shape[] = [];
  /** Where each series' entry stands: the row or the run of the band it was drawn in. */
  const legendBoxes: ChartLegendBox[] = [];
  const boxAt = (j: number, x: number, rowTop: number): void => {
    legendBoxes.push({
      series: j,
      x: r2(x),
      y: r2(rowTop - (LEGEND_ROW_PITCH_Y - LEGEND_SWATCH_SIZE) / 2.0),
      width: r2(LEGEND_LABEL_OFFSET_X + textWidth(tickSize, legendTexts[j]!)),
      height: LEGEND_ROW_PITCH_Y,
    });
  };
  const legendSwatch = (x: number, y: number, j: number): Shape => {
    const size = LEGEND_SWATCH_SIZE;
    const middle = r2(y + size / 2.0);
    return legendBox.lineSwatch(j)
      ? line(x, middle, r2(x + size), middle, legendRows[j]![2])
      : rectangle(x, y, size, size, 2.0, legendRows[j]![2]);
  };
  if (legendPos === 'Right') {
    const swatchX = PLOT_X1 + frm.y2Band + LEGEND_COLUMN_GAP;
    for (let j = 0; j < legendEntries.length; j++) {
      const rowTop = PLOT_Y0 + LEGEND_ROW_PITCH_Y * j;
      boxAt(j, swatchX, rowTop);
      legend.push(legendSwatch(r2(swatchX), r2(rowTop), j));
      legend.push(
        label(
          r2(swatchX + LEGEND_LABEL_OFFSET_X),
          r2(rowTop + LEGEND_LABEL_BASELINE_DY),
          legendLabels[j]!,
          legendLabelStyle(j),
        ),
      );
    }
  } else if (legendPos === 'Top' || legendPos === 'Bottom') {
    // Phase 878 — the TOP band sits BELOW the subtitle, so it moves down by the
    // line the subtitle took; `subtitleBand` is 0 without one. The BOTTOM band
    // mirrors from the canvas bottom off the band the margin already reserved,
    // so it needs no constants of its own.
    const rowTop = legendPos === 'Bottom' ? canvas.height - legendBandH : 34.0 + subtitleBand;
    const baselineY =
      legendPos === 'Bottom' ? rowTop + LEGEND_LABEL_BASELINE_DY : 43.0 + subtitleBand;
    // Entry j starts where every earlier entry of its row ended.
    for (let j = 0; j < legendEntries.length; j++) {
      // The label offsets from the ROUNDED swatch x, exactly as the reference
      // does — rounding the sum instead can differ in the last 2 dp.
      const [row, x] = bandPlaces[j]!;
      const sx = r2(x);
      const down = LEGEND_ROW_PITCH_Y * row;
      boxAt(j, x, rowTop + down);
      legend.push(legendSwatch(sx, r2(rowTop + down), j));
      legend.push(
        label(
          r2(sx + LEGEND_LABEL_OFFSET_X),
          r2(baselineY + down),
          legendLabels[j]!,
          legendLabelStyle(j),
        ),
      );
      // The same `bandEntryWidth` the overflow rule measured against.
    }
  }

  return {
    legend,
    legendBoxes,
    ...titleBlock(spec.title, spec.subtitle, PLOT_X0, PLOT_X1, canvas),
  };
};

/** Why a `Pie` or a `Donut` draws no slices, in words (Phase 3127, D91). Read off the
 * released values alone: a withheld one is neither counted nor hinted at. */
const pieRefusalWords = (spec: ChartLowerSpec, { m, n }: SeriesData, frm: Frame): string => {
  const negatives = frm.pieValues.filter((v) => v !== undefined && v < 0.0).length;
  const why =
    m !== 1
      ? `a ${spec.kind.toLowerCase()} draws one value column and this one has ${m}.`
      : negatives > 0
        ? `${negatives} negative ${negatives === 1 ? 'value' : 'values'}; a slice is a share of a total, which has no meaning below zero.`
        : n === 0
          ? 'there are no rows to draw.'
          : 'no value that can be shown is above zero, so there are no slices to draw.';
  return `Chart not rendered: ${why}`;
};

/** The total, and what it measures, in a donut's hole (Phase 3127, D91). Each line is as
 * wide as the hole is at that height, less a margin. A cut label keeps its words in its
 * tip, and a total too long for the hole is written to three figures, then set smaller.
 * Where a slice is withheld the total would give it away, so the hole says that instead. */
const donutCentre = (
  centreLabel: TextSource,
  format: Format | undefined,
  total: number | undefined,
  [cx, cy, inner]: readonly [number, number, number],
): Shape[] => {
  const labelSize = TICK_FONT_SIZE;
  const labelY = cy - labelSize * 0.6;
  const valueY = cy + CENTRE_VALUE_FONT_SIZE * 0.8;
  const room = (height: number): number =>
    Math.max(
      0.0,
      2.0 * (Math.sqrt(Math.max(0.0, inner * inner - height * height)) - AXIS_LABEL_PADDING),
    );
  const valueRoom = room(valueY - cy);
  const exact =
    total === undefined
      ? WITHHELD_WORD
      : exactValueText(format, Math.floor(total * 1e6 + 0.5) / 1e6);
  const figure =
    total === undefined || textWidth(CENTRE_VALUE_FONT_SIZE, exact) <= valueRoom
      ? exact
      : decadeTickText(format, true, total);
  // Set smaller before anything is lost, and never as part of a number.
  const shrunk = Math.floor(
    (CENTRE_VALUE_FONT_SIZE * valueRoom) / textWidth(CENTRE_VALUE_FONT_SIZE, figure),
  );
  const size = r2(Math.max(labelSize, Math.min(CENTRE_VALUE_FONT_SIZE, shrunk)));
  const text = textWidth(size, figure) <= valueRoom ? figure : ELLIPSIS;
  const valueStyle = textStyle(undefined, 'Middle', size, 'Loud');
  const labelRoom = room(cy - labelY + labelSize * 0.8);
  const labelStyle = textStyle(LABEL_OPACITY, 'Middle', labelSize, 'Normal');
  const cut = centreLabel.kind === 'Literal' && textWidth(labelSize, centreLabel.value) > labelRoom;
  return [
    label(
      cx,
      r2(labelY),
      boundText(labelSize, labelRoom, centreLabel),
      cut ? withTip(centreLabel.value, labelStyle) : labelStyle,
    ),
    label(cx, r2(valueY), literal(text), text === exact ? valueStyle : withTip(exact, valueStyle)),
  ];
};

// Stage 12 (`pieMarks`) — the wedges, deferred: only the Pie and Donut arms call them.
const pieMarks = (
  spec: ChartLowerSpec,
  data: SeriesData,
  vAxis: ValueAxis,
  frm: Frame,
  plot: PlotArea,
) => {
  const { categories, n } = data;
  const { datumTip } = vAxis;
  const { PLOT_X0, pieValues, pieRefused, pieFractions } = frm;
  const { PLOT_X1, PLOT_Y0, PLOT_Y1 } = plot;
  // ── Pie (Phase 638) — the polar arm: no cartesian chrome ──
  //
  // Bounded v1: exactly ONE series (multi-series pie is a grounded-validation
  // refusal upstream, never a silent first-series truncation) and non-negative
  // values (any negative refuses the geometry — a mixed-sign pie has no honest
  // reading). Zero-value categories draw no wedge but keep their legend row.
  // Wedges start at 12 o'clock and sweep clockwise; arcs are the standard
  // ≤90-degree-segment cubic-Bezier approximation (the closed `CurveCommand`
  // vocabulary has no arc case, deliberately). A lone 100% category
  // degenerates to a `Circle`. Category share reads in the legend
  // ("name (NN%)") — outside labels with leader lines are a later variant.
  //
  // Phase 880 — this emits WEDGES ONLY. The pie's legend was the vertical
  // right-hand column the cartesian arms have now converged on, so it is emitted
  // by the shared `legend` above (from the shared `legendEntries`, which carry
  // the shares) and honours `legendPosition` like any other arm. The guard and
  // the shares were lifted above the margins, because the legend's width is
  // layout input.
  const pieShapes = (): Shape[] => {
    if (pieRefused) return refusalShapes(spec.title, pieRefusalWords(spec, data, frm));

    const cx = r2((PLOT_X0 + PLOT_X1) / 2.0);
    const cy = r2((PLOT_Y0 + PLOT_Y1) / 2.0);
    const radius = 130.0;

    const pt = (radius: number, a: number): DrawPoint => ({
      x: r2(cx + radius * Math.cos(a)),
      y: r2(cy + radius * Math.sin(a)),
    });

    // Backwards where `a1` is before `a0`, which is how a ring's inner edge runs.
    const arcCubics = (radius: number, a0: number, a1: number): CurveCommand[] => {
      const segments = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 2.0) - 1e-9));
      const cmds: CurveCommand[] = [];
      for (let s = 0; s < segments; s++) {
        const t0 = a0 + ((a1 - a0) * s) / segments;
        const t1 = a0 + ((a1 - a0) * (s + 1)) / segments;
        const k = (4.0 / 3.0) * Math.tan((t1 - t0) / 4.0);
        const c1: DrawPoint = {
          x: r2(cx + radius * (Math.cos(t0) - k * Math.sin(t0))),
          y: r2(cy + radius * (Math.sin(t0) + k * Math.cos(t0))),
        };
        const c2: DrawPoint = {
          x: r2(cx + radius * (Math.cos(t1) + k * Math.sin(t1))),
          y: r2(cy + radius * (Math.sin(t1) - k * Math.cos(t1))),
        };
        cmds.push({ kind: 'CubicTo', control1: c1, control2: c2, to: pt(radius, t1) });
      }
      return cmds;
    };

    // Phase 3127 (D91) — a `Donut` is a pie with a hole: the same wedges, each closed
    // along the hole's edge instead of through the centre.
    const inner =
      spec.kind === 'Donut' ? radius * (spec.innerRadius ?? DONUT_INNER_RATIO) : undefined;
    const wedge = (a0: number, a1: number): CurveCommand[] =>
      inner === undefined
        ? [
            { kind: 'MoveTo', to: { x: cx, y: cy } },
            { kind: 'LineTo', to: pt(radius, a0) },
            ...arcCubics(radius, a0, a1),
            { kind: 'Close' },
          ]
        : [
            { kind: 'MoveTo', to: pt(radius, a0) },
            ...arcCubics(radius, a0, a1),
            { kind: 'LineTo', to: pt(inner, a1) },
            ...arcCubics(inner, a1, a0),
            { kind: 'Close' },
          ];
    // A whole ring has no ends to close it: its hole is a second outline, run the other
    // way so that no painter fills it.
    const ring = (inner: number, a0: number): CurveCommand[] => {
      const a1 = a0 + 2.0 * Math.PI;
      return [
        { kind: 'MoveTo', to: pt(radius, a0) },
        ...arcCubics(radius, a0, a1),
        { kind: 'Close' },
        { kind: 'MoveTo', to: pt(inner, a1) },
        ...arcCubics(inner, a1, a0),
        { kind: 'Close' },
      ];
    };

    const starts = [0.0];
    for (const f of pieFractions) starts.push(starts[starts.length - 1]! + f);
    const top = -Math.PI / 2.0;

    // Half the angular padding comes off each end of every wedge (Phase 875),
    // so the separation is a sliver of absent ink — no surface colour is
    // needed and the result is theme-invariant, which a stroked wedge border
    // could not be.
    const halfGap = (WEDGE_GAP_DEGREES * Math.PI) / 360.0;

    const segs: Shape[] = [];
    const yf = data.plotted[0]!.field;
    for (let i = 0; i < n; i++) {
      const f = pieFractions[i]!;
      if (f > 0.0) {
        const colour = colourFor(i);
        // The wedge's own VALUE, not its share. The share is already stated,
        // once, in the legend entry (`name (NN%)`); restating it here would
        // leave the magnitude behind the slice the one number still
        // unreachable.
        const markStyle = datumTip(
          yf,
          categories[i]!,
          pieValues[i] ?? 0.0,
          withFact(data.facts[0]![i], withMark(yf, categories[i]!, styleFill(colour))),
        );
        if (f >= 1.0 - 1e-9) {
          // A lone 100% category is a circle — there is no neighbour to
          // separate from, so no padding.
          segs.push(
            inner === undefined
              ? circle(cx, cy, radius, markStyle)
              : { kind: 'Curve', commands: ring(inner, top), style: markStyle },
          );
        } else {
          const a0 = top + 2.0 * Math.PI * starts[i]! + halfGap;
          const a1 = top + 2.0 * Math.PI * starts[i + 1]! - halfGap;
          // A wedge narrower than the padding is DROPPED rather than drawn
          // inverted — the alternative is a sliver sweeping the wrong way
          // round the circle, which is a wrong picture, not a small one.
          if (a1 > a0) segs.push({ kind: 'Curve', commands: wedge(a0, a1), style: markStyle });
        }
      }
    }

    const total = data.withheld.some((w) => w)
      ? undefined
      : pieValues.reduce((a: number, v) => a + (v ?? 0.0), 0.0);
    return inner === undefined || spec.centreLabel === undefined
      ? segs
      : [...segs, ...donutCentre(spec.centreLabel, spec.valueFormat, total, [cx, cy, inner])];
  };
  return { pieShapes };
};

// Stage 13 (`accessibleSummaryOf`) — the accessible description.
const accessibleSummaryOf = (
  spec: ChartLowerSpec,
  data: SeriesData,
  vAxis: ValueAxis,
  xAxis: CategoryAxis,
  frm: Frame,
  layoutClauses: readonly string[],
): string | undefined => {
  const {
    categories,
    names,
    bins,
    withheld,
    shown,
    muted,
    plotted,
    normalized,
    referenceLines,
    valueBands,
    sizeField,
    pathField,
  } = data;
  const { yDisplayUnit, yTickText } = vAxis;
  const { isTemporal, isContinuousX, xNiceLo, xNiceHi, xTickText, window } = xAxis;
  const { pieRefused } = frm;
  // Phase 3128 (D92) — a view says what it shows: the series that are not muted, and the
  // stretch of the axis it is drawn over.
  const drawn = (from: number, till: number): boolean =>
    window === undefined || (till >= window[0] && from <= window[1]);
  const eventMarkers = xAxis.eventMarkers.filter(([at]) => drawn(at, at));
  const xBands = xAxis.xBands.filter(([, a, b]) => drawn(a, b));
  const referenceLinesX = data.referenceLinesX.filter(([v]) => drawn(v, v));
  const shownSeries = plotted.filter((_, j) => !muted[j]);
  const m = shownSeries.length;
  const held = categories.flatMap((_, i) => (xAxis.holds(i) ? [i] : []));
  const n = held.length;
  const [first, last] = [held[0]!, held[n - 1]!];
  // ── The accessible summary (Phase 921) ───────────────────────────────────
  //
  // The grammar is stated at the section head above and normatively in §4i;
  // this is its four data clauses in order, followed since Phase 1494 by one
  // clause per annotation member. A REFUSED PIE announces nothing, for the
  // reason Phase 880 gave when it stopped emitting the refused pie's legend: a
  // claim about data the drawing declined to show.
  if (pieRefused) return undefined;

  const namedSeries = shownSeries
    .slice(0, SUMMARY_MAX_SERIES_NAMED)
    .map((s) => clampText(SUMMARY_MAX_NAME_CHARS, s.words))
    .join(', ');

  const counted = m === plotted.length ? `${m} series` : `${m} of ${plotted.length} series shown`;
  const seriesClause =
    m === 0
      ? 'no series'
      : m > SUMMARY_MAX_SERIES_NAMED
        ? `${counted}: ${namedSeries}, and ${m - SUMMARY_MAX_SERIES_NAMED} more`
        : `${counted}: ${namedSeries}`;

  // The extent clause follows the X AXIS's own kind, not the chart's: a band
  // axis states its first and last category, a continuous axis its domain
  // endpoints through that axis's own tick formatter.
  const extentClause =
    spec.kind === 'Histogram'
      ? n === 0
        ? 'no bins'
        : `${n === 1 ? '1 bin: ' : `${n} bins: `}${formatNum(bins[first]![0])} to ${formatNum(bins[last]![1])}`
      : isContinuousX
        ? n === 0
          ? 'no points'
          : `${n === 1 ? '1 point: ' : `${n} points: `}${xTickText(xNiceLo)} to ${xTickText(xNiceHi)}`
        : n === 0
          ? 'no categories'
          : n === 1
            ? `1 category: ${clampText(SUMMARY_MAX_NAME_CHARS, categories[first]!)}`
            : `${n} categories: ${clampText(SUMMARY_MAX_NAME_CHARS, categories[first]!)} to ${clampText(
                SUMMARY_MAX_NAME_CHARS,
                categories[last]!,
              )}`;

  // The peak is the largest SINGLE DATUM — never a stacked total, because the
  // clause names one series at one category and a total belongs to neither.
  // Ties resolve to the earliest category then the earliest series (a strict
  // `>` scanned category-major), which is the axis's own reading order. The
  // number takes the value axis's rendering (the Phase-876 formatter at the
  // axis's step precision, plus the axis's display unit in its own words);
  // the category is the datum's OWN label, verbatim, even on a temporal axis.
  //
  // The unit suffix is hoisted out of that clause (Phase 1494) because the
  // annotation clauses below print numbers on the same axis and must say the
  // same thing about their magnitude.
  const unitSuffixOf = (unit: string): string => (unit === '' ? '' : ` ${unit}`);
  const unitSuffix = unitSuffixOf(yDisplayUnit.label);

  const clauses = [summaryKindWords(spec.kind, normalized, plotted), seriesClause, extentClause];

  // Phase 3127 (D91) — a scale other than the linear one from zero is said before any
  // value read on it.
  clauses.push(
    ...scaleClauses('Value axis', vAxis.scale),
    ...scaleClauses('Right axis', vAxis.right?.scale),
  );

  // Phase 2809 — over PRESENT values only: a missing or withheld value is no
  // datum, and a chart with none has no peak clause.
  //
  // Phase 3126 — one peak an AXIS: two axes measure two things, and the larger of a
  // revenue and a rate says nothing. The right axis's peak is written as that axis
  // writes a value, and a share is a share.
  const pushPeak = (secondary: boolean, tickText: (v: number) => string, suffix: string): void => {
    let best: readonly [number, number, number] | undefined;
    for (const i of held)
      for (let j = 0; j < plotted.length; j++) {
        const v = plotted[j]!.secondary === secondary ? shown[j]![i] : undefined;
        if (v !== undefined && (best === undefined || v > best[2])) best = [i, j, v] as const;
      }
    if (best === undefined) return;
    const [bi, bj, bv] = best;
    clauses.push(
      `Peak ${clampText(SUMMARY_MAX_NAME_CHARS, plotted[bj]!.words)} at ${clampText(
        SUMMARY_MAX_NAME_CHARS,
        names[bi]!,
      )}, ${tickText(bv)}${suffix}`,
    );
  };
  pushPeak(false, yTickText, unitSuffix);
  if (vAxis.right !== undefined)
    pushPeak(true, vAxis.right.yTickText, unitSuffixOf(vAxis.right.yDisplayUnit.label));

  // Phase 2809 (D38) — the withheld clause: every series value of a withheld
  // row, counted. A chart with nothing withheld gains no clause.
  clauses.push(...withheldClause(held.filter((i) => withheld[i]).length * m));

  // ── The annotation clauses (Phase 1494 — §4i, extended) ──
  //
  // One clause per MEMBER, appended after the four data clauses, in the
  // `ChartAnnotation` declaration order: reference lines, event markers,
  // range bands. After, because clauses 1–4 describe the DATA and an
  // annotation is the author's mark ON that data — and because appending is
  // what keeps every chart WITHOUT annotations byte-identical to its
  // pre-1494 golden.
  //
  // WHAT IS ANNOUNCED IS WHAT WAS DRAWN. These read the RESOLVED lists, so a
  // member the lowering dropped (non-finite, ungrounded key, mismatched axis
  // form, or any member at all on the polar arm) is announced by nobody —
  // §4i's refused-pie rule at the level of one annotation. And a marker whose
  // label the fit gate SUPPRESSED is still announced: suppression is a
  // decision about ink, not about meaning, and the summary is where
  // suppressed meaning goes.
  const annotationLabelWords = (lbl: TextSource | undefined): string =>
    lbl !== undefined && lbl.kind === 'Literal' && lbl.value !== ''
      ? ` (${clampText(SUMMARY_MAX_NAME_CHARS, lbl.value)})`
      : '';

  const annotationClause = (noun: string, plural: string, items: readonly string[]): string[] => {
    if (items.length === 0) return [];
    const k = items.length;
    const head = k === 1 ? `1 ${noun}: ` : `${k} ${plural}: `;
    const named = items.slice(0, SUMMARY_MAX_ANNOTATIONS_NAMED).join(', ');
    return [
      k > SUMMARY_MAX_ANNOTATIONS_NAMED
        ? `${head}${named}, and ${k - SUMMARY_MAX_ANNOTATIONS_NAMED} more`
        : `${head}${named}`,
    ];
  };

  // A resolved x address in the ADDRESS'S OWN VOCABULARY — a category key on
  // a band axis, the axis's own Phase-882 tick label on a temporal one. Never
  // the authored ISO string: clause 3 has already stated how this axis writes
  // a date, and a summary that wrote it two ways would disagree with the
  // picture about one of them.
  const xAddressWords = (i: number): string =>
    isTemporal
      ? xTickText(i)
      : i >= 0 && i < categories.length
        ? clampText(SUMMARY_MAX_NAME_CHARS, categories[i]!)
        : '';

  clauses.push(
    ...annotationClause(
      'reference line',
      'reference lines',
      referenceLines.map(([v, lbl]) => `${yTickText(v)}${unitSuffix}${annotationLabelWords(lbl)}`),
    ),
    ...annotationClause(
      'event',
      'events',
      eventMarkers.map(([at, lbl]) => `${xAddressWords(at)}${annotationLabelWords(lbl)}`),
    ),
    // The two band arms rejoined on the per-case ordinal they were numbered
    // with, so the clause cannot disagree with the mark ids about which band
    // is which. A VALUE PAIR STATES ITS UNIT ONCE, after the second number:
    // the pair is one measurement in one unit.
    ...annotationClause(
      'band',
      'bands',
      [
        ...valueBands.map(
          ([i, lo, hi, lbl]) =>
            [i, `${yTickText(lo)} to ${yTickText(hi)}${unitSuffix}`, lbl] as const,
        ),
        ...xBands.map(
          ([i, a, b, lbl]) => [i, `${xAddressWords(a)} to ${xAddressWords(b)}`, lbl] as const,
        ),
      ]
        .sort((p, q) => p[0] - q[0])
        .map(([, address, lbl]) => `${address}${annotationLabelWords(lbl)}`),
    ),
    // Phase 2654 — the x reference lines, in the x axis's own words.
    ...annotationClause(
      'x reference line',
      'x reference lines',
      referenceLinesX.map(([v, lbl]) => `${xTickText(v)}${annotationLabelWords(lbl)}`),
    ),
  );

  // Phase 2654 (D39) — each channel read names its column.
  const named = (f: string): string => clampText(SUMMARY_MAX_NAME_CHARS, f);
  for (const { interval, words } of plotted)
    if (interval !== undefined)
      clauses.push(
        `Interval ${named(interval.low)} to ${named(interval.high)}${
          spec.series !== undefined ? ` on ${named(words)}` : ''
        }`,
      );
  if (sizeField !== undefined) clauses.push(`Sized by ${named(sizeField)}`);
  if (pathField !== undefined) clauses.push(`Path in ${named(pathField)} order`);
  const sort = sortApplies(spec);
  if (sort !== undefined)
    clauses.push(
      `Sorted by ${named(sort.field)}, ${sort.direction === 'asc' ? 'ascending' : 'descending'}`,
    );

  // Phase 2843 (D86) — the layout members' clauses.
  clauses.push(...layoutClauses);
  if (window !== undefined) clauses.push('Zoomed to part of the axis');

  return summaryOf(clauses);
};

/** What a client reads the vertical frame by (Phase 3128, D92), from the very values its
 * marks were placed and its tips were written with. */
const readoutOf = (
  spec: ChartLowerSpec,
  data: SeriesData,
  vAxis: ValueAxis,
  xAxis: CategoryAxis,
  frm: Frame,
  plot: PlotArea,
  marks: SeriesMarks,
  legend: readonly ChartLegendBox[],
): ChartReadout => {
  const { rows, names, categories, bins, withheld, spans, shown, intervals, sizes } = data;
  const { isTemporal, isNumericX, isContinuousX, xValues, places } = xAxis;
  const planar = spec.kind === 'Scatter';
  const markKey = unfacetedMarkKeyOf(spec);
  const xOf = (i: number): number =>
    bins.length > 0 || (planar && !isTemporal) ? plot.xScale(xValues[i]!) : marks.xCentre(i);
  /** The end of a window a row would be named by: its cell as the data holds it, so what
   * is written to state compares with the column it came from. */
  const stopOf = (i: number): ChartStop => {
    if (isNumericX && !isTemporal) return xValues[i]!;
    const cell = rows[i]![spec.xField];
    return typeof cell === 'number' && !isTemporal ? cell : categories[i]!;
  };

  // One stop a place on the axis, whatever pixel it rounds to: a dense chart draws
  // several places at one.
  const stops: ChartReadoutStop[] = [];
  const held = categories
    .flatMap((_, i) => (xAxis.holds(i) && !(isContinuousX && Number.isNaN(xValues[i]!)) ? [i] : []))
    .sort((a, b) => places[a]![0] - places[b]![0] || a - b);
  for (let k = 0; k < held.length; ) {
    const i = held[k]!;
    const [from, till] = places[i]!;
    const start = k;
    while (k < held.length && places[held[k]!]![0] === from) k++;
    stops.push({
      at: xOf(i),
      place: from,
      endPlace: till,
      words: names[i]!,
      from: bins.length > 0 ? from : stopOf(i),
      to: bins.length > 0 ? till : stopOf(i),
      rows: held.slice(start, k),
    });
  }

  const sizeField = scatterChannel(spec, spec.sizeField);
  const sizeWords = (i: number): string => {
    const size = sizes[i];
    return sizeField === undefined || size === undefined
      ? ''
      : `${TIP_SEPARATOR}${sizeField} ${formatValue(undefined, 1.0, false, size, size)}`;
  };
  const entry = (i: number, j: number): ChartReadoutEntry => {
    const s = data.plotted[j]!;
    const right = s.secondary ? vAxis.right : undefined;
    const axis = right ?? vAxis;
    const own = { series: j, row: i, markId: `${s.field}|${markKey(rows[i]!)}` };
    if (withheld[i]) return { ...own, state: 'withheld', words: WITHHELD_WORD };
    const span = spans[j]![i];
    const value = shown[j]![i];
    if (span === undefined || value === undefined)
      return { ...own, state: 'missing', words: MISSING_WORDS };
    const ends = intervals[j]![i];
    const interval =
      ends === undefined
        ? ''
        : ` (${axis.tipValueText(ends[0])}${INTERVAL_DASH}${axis.tipValueText(ends[1])})`;
    return {
      ...own,
      state: 'released',
      y: (right === undefined ? plot.yScale : plot.y2Scale)(span[1]),
      value: data.series[j]![i]!,
      words: axis.tipValueText(value) + interval + sizeWords(i),
    };
  };
  const shownSeries = data.plotted.flatMap((_, j) => (data.muted[j] ? [] : [j]));

  return {
    x0: r2(frm.PLOT_X0),
    y0: r2(plot.PLOT_Y0),
    x1: r2(plot.PLOT_X1),
    y1: r2(plot.PLOT_Y1),
    axis: isTemporal ? 'time' : isNumericX ? 'number' : 'category',
    marks: [],
    band: bins.length > 0 ? marks.slotW : isContinuousX ? 0.0 : plot.bandW,
    stops,
    series: readoutSeries(data),
    legend,
    shares: data.normalized,
    planar,
    window: xAxis.window,
    entries: (k) => stops[k]!.rows.flatMap((i) => shownSeries.map((j) => entry(i, j))),
    placeOf: xAxis.placeOf,
    xAt: isContinuousX ? plot.xScale : (place) => plot.centreX(Math.trunc(place)),
    yAt: plot.yScale,
    valueWords: vAxis.tipValueText,
    handleWords: handleWordsOf(spec, vAxis),
  };
};

/** `ChartReadout.handleWords`: a value as its axis writes one alone, a date to the day and an
 * instant to the minute or finer. */
const handleWordsOf =
  (spec: ChartLowerSpec, vAxis: ValueAxis): ChartReadout['handleWords'] =>
  (index, v) => {
    const handle = spec.handles![index]!;
    const { moves } = handle;
    const { kind } = chartHandleKind(spec, handle);
    if (kind === 'Day') return dayText(v);
    if (kind === 'Instant') return exactInstantText(v);
    if (moves.kind === 'ReferenceLineX') return formatNum(v);
    const right =
      moves.kind === 'Point' &&
      spec.series?.find((s) => s.field === moves.series)?.axis === 'Secondary'
        ? vAxis.right
        : undefined;
    return (right ?? vAxis).tipValueText(v);
  };

/** The scale of a value axis between two places in the drawing, for `drawingHandles`. */
const valueScaleBetween =
  (vAxis: ValueAxis, placeFrom: number, placeTo: number) =>
  (secondary: boolean, kind: DrawingScaleKind): DrawingScale => {
    const { niceLo, niceHi } = (secondary ? vAxis.right : undefined) ?? vAxis;
    return {
      kind,
      placeFrom: r2(placeFrom),
      placeTo: r2(placeTo),
      valueFrom: niceLo,
      valueTo: niceHi,
    };
  };

/** Where a moved point stands on the category axis: the middle of its own bar, or its place
 * on the line. */
const pointAcross = (
  { slots }: SeriesData,
  marks: SeriesMarks,
  [j, row]: readonly [number, number],
): number => {
  const slot = slots.findIndex((members) => members.includes(j));
  return slot < 0 ? marks.xCentre(row) : marks.slotX(row, slot) + marks.slotW / 2.0;
};

/** The vertical frame's handles. A value outside the window has nothing here to drag. */
const verticalHandles = (
  spec: ChartLowerSpec,
  data: SeriesData,
  vAxis: ValueAxis,
  xAxis: CategoryAxis,
  plot: PlotArea,
  marks: SeriesMarks,
): readonly DrawingHandle[] => {
  const { window } = xAxis;
  const inside = ({ handle: { moves }, point, now }: DrawnHandle): boolean =>
    window === undefined ||
    (point !== undefined
      ? xAxis.holds(point[1])
      : moves.kind === 'ReferenceLine' || (now >= window[0] && now <= window[1]));
  return drawingHandles(spec, data.plotted, data.handles.filter(inside), {
    horizontal: false,
    alongValues: valueScaleBetween(vAxis, plot.PLOT_Y1, plot.PLOT_Y0),
    alongX: (kind) => ({
      kind,
      placeFrom: plot.xScale(xAxis.xNiceLo),
      placeTo: plot.xScale(xAxis.xNiceHi),
      valueFrom: xAxis.xNiceLo,
      valueTo: xAxis.xNiceHi,
    }),
    across: ({ handle: { moves }, point }) =>
      r2(
        point === undefined
          ? moves.kind === 'ReferenceLine'
            ? plot.PLOT_X1
            : plot.PLOT_Y1
          : spec.kind === 'Scatter' && !xAxis.isTemporal
            ? plot.xScaleRaw(xAxis.xValues[point[1]]!)
            : pointAcross(data, marks, point),
      ),
  });
};

const readoutSeries = ({ plotted, muted }: SeriesData): readonly ChartReadoutSeries[] =>
  plotted.map((s, j) => ({
    field: s.field,
    name: s.words,
    colour: colourFor(j),
    shown: !muted[j],
  }));

/** A chart whose series may be muted and which has no x axis to step along: a horizontal
 * bar or a grid of panels. */
const legendReadout = (
  spec: ChartLowerSpec,
  data: SeriesData,
  vAxis: ValueAxis,
  legend: readonly ChartLegendBox[],
): ChartReadout => ({
  ...stoplessReadout({ series: readoutSeries(data), legend, shares: data.normalized }),
  valueWords: vAxis.tipValueText,
  handleWords: handleWordsOf(spec, vAxis),
});

/** `seriesMarks` without the placeholders of muted series: a withheld row draws one for
 * each series, and a muted series draws nothing (Phase 3128, D92). */
const shownMarks = ({ plotted, muted }: SeriesData, marks: SeriesMarks): SeriesMarks => {
  const hidden = plotted.filter((_, j) => muted[j]).map((s) => s.field);
  return hidden.length === 0
    ? marks
    : {
        ...marks,
        seriesShapes: marks.seriesShapes.filter(
          ({ style: { markId = '' } }) => !hidden.includes(markId.split('|', 1)[0]!),
        ),
      };
};

// ─── The staged lowering (Phase 2800) ─────────────────────────────────────────
//
// `lowerSeries` composes the stages above in the reference host's order (its
// `lowerRows`): series data, value axis, category axis, frame, legend layout,
// plot area, axis chrome, series marks, annotations, data labels, legend and
// titles, pie marks, then the painter's-order assembly and the accessible
// summary. Each stage is a pure function of the spec, the rows, the style and
// the records of the stages before it; its body is the original statements,
// moved, and its record is exactly what a later stage reads. Every stage runs
// for every kind, in the order the single function ran them, so the drawing is
// byte-identical to the unstaged lowering.
//
// Phase 2843 (D86) — under a facet grid's SHARED scales a panel takes the whole
// chart's value domain and, on a continuous x, its x domain and ticks; on its own
// canvas. A horizontal Bar is drawn by `lowerHorizontalBar` from the same first
// four stages.
const lowerSeries = (
  specIn: ChartLowerSpec,
  sourceRows: readonly ChartRow[],
  style: ChartLowerStyle | undefined,
  view: ChartView,
  shared: SharedScales | undefined,
  layoutClauses: readonly string[],
  canvas: Canvas = DEFAULT_CANVAS,
): Lowered => {
  const [spec, ownData] = viewedData(layoutSpec(specIn), sourceRows, style, view);
  const data =
    shared === undefined
      ? ownData
      : { ...ownData, dataMin: shared.dataMin, dataMax: shared.dataMax };
  const vAxis = valueAxis(spec, data);
  const ownXAxis = categoryAxis(spec, data, view.window);
  const xAxis =
    shared !== undefined && ownXAxis.isContinuousX
      ? {
          ...ownXAxis,
          xNiceLo: shared.xAxis.xNiceLo,
          xNiceHi: shared.xAxis.xNiceHi,
          xTicks: shared.xAxis.xTicks,
          xTickText: shared.xAxis.xTickText,
          xClock: shared.xAxis.xClock,
          barRows: shared.xAxis.barRows,
        }
      : ownXAxis;
  const frm = frame(spec, data, vAxis, xAxis, canvas);
  if (horizontalApplies(spec))
    return lowerHorizontalBar(spec, data, vAxis, xAxis, frm, layoutClauses);
  // Names at the lines' ends are tried first where they are asked for. Where they do not
  // all fit, the legend takes them: a name is never dropped (Phase 3127, D91).
  const laidOut = (endsAdmitted: boolean): readonly [LegendLayout, PlotArea, SeriesMarks] => {
    const box = legendLayout(spec, data, frm, endsAdmitted);
    const area = plotArea(spec, data, vAxis, xAxis, frm, box);
    return [box, area, shownMarks(data, seriesMarks(spec, data, vAxis, xAxis, frm, area))];
  };
  const tried = laidOut(true);
  const atEnds =
    tried[0].legendPos === 'EndsWithSeries'
      ? seriesEnds(data, vAxis, frm, ...tried)
      : { shapes: [], boxes: [] };
  const [legendBox, plot, marks] = atEnds === undefined ? laidOut(false) : tried;
  const chrome = axisChrome(spec, data, vAxis, xAxis, frm, legendBox, plot);
  const annotations = annotationMarks(data, xAxis, frm, plot);
  const labels = dataLabels(spec, data, vAxis, frm, legendBox, plot, marks, annotations);
  const titles = legendAndTitles(spec, frm, legendBox, plot);
  const pie = pieMarks(spec, data, vAxis, frm, plot);
  const { gridlines, xGridlines, axes, zeroLine, tickMarks, yTickLabels, xLabels, axisTitles } =
    chrome;
  const { seriesShapes } = marks;
  const { referenceLineShapes, rangeBandShapes, eventMarkerShapes, annotationLabelShapes } =
    annotations;
  const { dataLabelShapes } = labels;
  const { legend, titleShapes, subtitleShapes } = titles;
  const { pieShapes } = pie;

  // Phase 3128 (D92) — what lies along a windowed axis is cut at the plot's edges. The
  // chrome beside the plot does not lie along it, and is left alone.
  const cut = (shapes: readonly Shape[]): readonly Shape[] =>
    xAxis.window === undefined
      ? shapes
      : shapes.flatMap((shape) => cutToX(r2(frm.PLOT_X0), r2(plot.PLOT_X1), shape));
  const cutTicks = (shapes: readonly Shape[]): readonly Shape[] =>
    shapes.flatMap((shape) =>
      shape.kind === 'Line' && shape.x1 === shape.x2 ? cut([shape]) : [shape],
    );

  // Pie is polar — no axes/gridlines/tick chrome; every other arm assembles
  // the shared cartesian chrome in painter's order: gridlines (h then v), the
  // zero baseline, axes, tick marks, y-tick + x labels, axis titles, series,
  // legend, chart title.
  const shapes: Shape[] = data.isPie
    ? // A refused one is its refusal's words and nothing else (Phase 3127).
      frm.pieRefused
      ? pieShapes()
      : [...pieShapes(), ...legend, ...titleShapes, ...subtitleShapes]
    : [
        // Phase 1492 (§4l rung 1) — the RANGE BANDS, first of everything:
        // behind the series, and behind the grid and axes with it. In inline
        // SVG z-order IS emission order, so a host that emitted a band after
        // its series would draw a tinted rectangle OVER the data: a valid
        // document, a different picture, and nothing in a schema or a validator
        // could see it. Before the GRID too, not merely before the series — a
        // gridline is chrome for reading positions off the plot, and chrome a
        // band covered would go missing exactly where the band drew attention.
        ...cut(rangeBandShapes),
        ...gridlines,
        ...xGridlines,
        ...zeroLine,
        ...axes,
        ...cutTicks(tickMarks),
        ...yTickLabels,
        ...cut(xLabels),
        ...axisTitles,
        ...cut(seriesShapes),
        ...(atEnds?.shapes ?? []),
        // Phase 881 — the values sit ON the series, so they are painted straight
        // after it and before the legend.
        ...cut(dataLabelShapes),
        // Phase 1490 (§4l rung 3) — reference lines in FRONT of the series. A
        // threshold drawn under the bars it measures is a threshold the reader
        // cannot check the bars against.
        ...cut(referenceLineShapes),
        // Phase 1491 (§4l rung 3, beside the reference lines) — the event
        // markers, also in FRONT of the series.
        ...cut(eventMarkerShapes),
        ...legend,
        ...titleShapes,
        ...subtitleShapes,
        // Phase 1490 (§4l rung 4) — every annotation label LAST, above all
        // marks. Last literally, and not merely after the series: the label is
        // the only part of an annotation that carries authored words, and a rung
        // that put it under the legend column would suppress it on exactly the
        // charts that are busiest.
        ...cut(annotationLabelShapes),
      ];
  const accessibleSummary = accessibleSummaryOf(spec, data, vAxis, xAxis, frm, layoutClauses);

  return {
    drawing: onCanvas(
      spec.title,
      accessibleSummary,
      shapes,
      verticalHandles(spec, data, vAxis, xAxis, plot, marks),
      canvas,
    ),
    measure: () =>
      verticalMeasures(
        spec,
        data,
        vAxis,
        xAxis,
        frm,
        legendBox,
        plot,
        seriesShapes,
        dataLabelShapes,
        annotationLabelShapes,
        atEnds === undefined ? legendBox.legendEntries.length : 0,
      ),
    readout: () =>
      data.isPie
        ? undefined
        : readoutOf(
            spec,
            data,
            vAxis,
            xAxis,
            frm,
            plot,
            marks,
            atEnds !== undefined && atEnds.boxes.length > 0 ? atEnds.boxes : titles.legendBoxes,
          ),
  };
};

// ─── The layout members (Phase 2843, D86) ────────────────────────────────────
//
// WIRE_FORMAT §3.6.43, the reference host's own construction. A HORIZONTAL Bar
// is the vertical Bar's marks drawn in a transposed plot and mirrored across the
// diagonal (`transpose` swaps coordinates and computes none), with its text laid
// out afresh. A FACETED chart is one panel per distinct facet value, in a grid,
// every panel this lowering under the whole chart's scales.

/** The facet grid's shared scales: the whole chart's value domain and x axis. */
interface SharedScales {
  readonly dataMin: number;
  readonly dataMax: number;
  readonly xAxis: CategoryAxis;
}

/** The summary clauses the layout members add. */
const layoutClausesOf = (spec: ChartLowerSpec, facets?: number): string[] => {
  const clauses: string[] = [];
  if (horizontalApplies(spec)) clauses.push('Bars drawn horizontally');
  const field = facetApplies(spec);
  if (field !== undefined && facets !== undefined)
    clauses.push(`In ${facets} panels by ${clampText(SUMMARY_MAX_NAME_CHARS, field)}`);
  return clauses;
};

/** What a horizontal Bar does not draw (FUARAN207) is dropped before any stage. */
const layoutSpec = (spec: ChartLowerSpec): ChartLowerSpec =>
  horizontalApplies(spec) && spec.annotations !== undefined
    ? {
        ...spec,
        annotations: spec.annotations.filter(
          (a) => a.kind !== 'EventMarker' && a.kind !== 'RangeBand',
        ),
      }
    : spec;

const swapPoint = (p: DrawPoint): DrawPoint => ({ x: p.y, y: p.x });

const mapCurve = (cs: readonly CurveCommand[], f: (p: DrawPoint) => DrawPoint): CurveCommand[] =>
  cs.map((c: CurveCommand): CurveCommand => {
    switch (c.kind) {
      case 'MoveTo':
        return { kind: 'MoveTo', to: f(c.to) };
      case 'LineTo':
        return { kind: 'LineTo', to: f(c.to) };
      case 'CubicTo':
        return { kind: 'CubicTo', control1: f(c.control1), control2: f(c.control2), to: f(c.to) };
      case 'QuadraticTo':
        return { kind: 'QuadraticTo', control: f(c.control), to: f(c.to) };
      case 'Close':
        return c;
    }
  });

/** A shape mirrored across the diagonal: x and y swap, and a rectangle's width
 * and height, an ellipse's radii, with them. */
const transpose = (shape: Shape): Shape => {
  switch (shape.kind) {
    case 'Group':
      return { ...shape, children: shape.children.map(transpose) };
    case 'Rectangle':
      return { ...shape, x: shape.y, y: shape.x, width: shape.height, height: shape.width };
    case 'Line':
      return { ...shape, x1: shape.y1, y1: shape.x1, x2: shape.y2, y2: shape.x2 };
    case 'Polyline':
    case 'Polygon':
      return { ...shape, points: shape.points.map(swapPoint) };
    case 'Curve':
      return { ...shape, commands: mapCurve(shape.commands, swapPoint) };
    case 'Circle':
      return { ...shape, cx: shape.cy, cy: shape.cx };
    case 'Ellipse':
      return { ...shape, cx: shape.cy, cy: shape.cx, rx: shape.ry, ry: shape.rx };
    case 'Label':
      return { ...shape, x: shape.y, y: shape.x };
  }
};

/** A panel's shape moved to its cell, its mark id given the panel's facet key
 * after its first part (`series|facet|category`). */
const placeInPanel = (facet: string, dx: number, dy: number, shape: Shape): Shape => {
  const pt = (p: DrawPoint): DrawPoint => ({ x: r2(p.x + dx), y: r2(p.y + dy) });
  const id = shape.style.markId;
  const style: DrawStyle =
    id !== undefined && id.includes('|')
      ? {
          ...shape.style,
          markId: `${id.slice(0, id.indexOf('|'))}|${facet}${id.slice(id.indexOf('|'))}`,
        }
      : shape.style;
  switch (shape.kind) {
    case 'Group':
      return {
        ...shape,
        children: shape.children.map((c) => placeInPanel(facet, dx, dy, c)),
        style,
      };
    case 'Rectangle':
      return { ...shape, x: r2(shape.x + dx), y: r2(shape.y + dy), style };
    case 'Line':
      return {
        ...shape,
        x1: r2(shape.x1 + dx),
        y1: r2(shape.y1 + dy),
        x2: r2(shape.x2 + dx),
        y2: r2(shape.y2 + dy),
        style,
      };
    case 'Polyline':
    case 'Polygon':
      return { ...shape, points: shape.points.map(pt), style };
    case 'Curve':
      return { ...shape, commands: mapCurve(shape.commands, pt), style };
    case 'Circle':
    case 'Ellipse':
      return { ...shape, cx: r2(shape.cx + dx), cy: r2(shape.cy + dy), style };
    case 'Label':
      return { ...shape, x: r2(shape.x + dx), y: r2(shape.y + dy), style };
  }
};

/** The frame of a horizontal chart, from the stages it shares with the vertical one: its
 * text sizes and titles, its legend, where values and categories stand, and its chrome,
 * the categories down the left and the value axis along the bottom. */
const horizontalFrame = (
  spec: ChartLowerSpec,
  data: SeriesData,
  vAxis: ValueAxis,
  frmIn: Frame,
): {
  readonly frm: Frame;
  readonly legendBox: LegendLayout;
  readonly plot: PlotArea;
  readonly chrome: AxisChrome;
} => {
  const { n, categories } = data;
  const { niceLo, niceHi, ticks, yDisplayUnit, yTickText, dated } = vAxis;
  const { canvas, tickSize, lineHeight, widestOf, xTitle, yTitle } = frmIn;

  // The LEFT margin holds the category labels and the category axis's title, on
  // the rule the vertical frame applies to its value tick labels.
  const leftCeiling = MARGIN_LEFT_MAX_SHARE * canvas.width;
  const categoryTitleBand = xTitle !== undefined ? lineHeight + AXIS_LABEL_PADDING : 0.0;
  const labelBudget = Math.max(
    0.0,
    leftCeiling - TICK_LABEL_GAP - AXIS_LABEL_PADDING - categoryTitleBand,
  );
  const categoryTexts = categories.map((c) => truncateToWidth(tickSize, labelBudget, c));
  const requiredLeft =
    TICK_LABEL_GAP + widestOf(categoryTexts) + AXIS_LABEL_PADDING + categoryTitleBand;
  const plotX0 = r2(Math.max(MARGIN_LEFT, Math.min(leftCeiling, requiredLeft)));
  const frm: Frame = { ...frmIn, PLOT_X0: plotX0 };
  const legendBox = legendLayout(spec, data, frm, false);
  const { legendColumnW, legendBandH } = legendBox;
  const plotX1 = canvas.width - canvas.marginRight - legendColumnW;
  const plotW = plotX1 - plotX0;

  // The BOTTOM margin holds the value tick labels and the value axis's title.
  const requiredBottom =
    CATEGORY_LABEL_OFFSET_Y +
    (dated?.dayText !== undefined ? lineHeight : 0.0) +
    AXIS_LABEL_PADDING +
    lineHeight +
    AXIS_TITLE_BOTTOM_OFFSET;
  const marginBottom = r2(
    legendBandH +
      Math.max(
        canvas.marginBottom,
        Math.min(MARGIN_BOTTOM_MAX_SHARE * canvas.height, requiredBottom),
      ),
  );
  const plotY0 = r2(frm.marginTop + legendBox.legendTopRowsH);
  const plotY1 = canvas.height - marginBottom;
  const plotH = plotY1 - plotY0;
  const bandH = n > 0 ? plotH / n : plotH;
  const centreY = (i: number): number => r2(plotY0 + bandH * (i + 0.5));
  const boundaryY = (i: number): number => r2(plotY0 + bandH * i);
  const [from, till] = [vAxis.place(niceLo), vAxis.place(niceHi)];
  const valueXRaw = (v: number): number =>
    plotX0 + ((vAxis.place(v) - from) / (till - from)) * plotW;
  const valueX = (v: number): number => r2(valueXRaw(v));

  // The real plot: the category axis down the left and the value scale across.
  const plot: PlotArea = {
    PLOT_X1: plotX1,
    PLOT_W: plotW,
    bandW: bandH,
    firstBand: 0,
    centreX: centreY,
    boundaryX: boundaryY,
    tiltDegrees: 0.0,
    xLabelsAuthored: categories,
    xDays: [],
    xLabelTexts: categoryTexts,
    PLOT_Y0: plotY0,
    PLOT_Y1: plotY1,
    PLOT_H: plotH,
    yScale: valueX,
    y2Scale: valueX,
    xScaleRaw: valueXRaw,
    xScale: valueX,
  };

  const axisStyle = styleStrokeInk(AXIS_OPACITY, 1.0);
  const gridStyle = styleStrokeInk(GRID_OPACITY, 1.0);
  const labelStyle = (anchor: TextAnchor): DrawStyle =>
    textStyle(LABEL_OPACITY, anchor, tickSize, 'Normal');
  const titleStyle = (anchor: TextAnchor): DrawStyle =>
    textStyle(undefined, anchor, tickSize, 'Normal');
  const gridlines: Shape[] = ticks.map((t) =>
    line(valueX(t), r2(plotY0), valueX(t), r2(plotY1), gridStyle),
  );
  const zeroLine: Shape[] =
    niceLo < 0.0 && niceHi > 0.0 && vAxis.sharedZero
      ? [line(valueX(0.0), r2(plotY0), valueX(0.0), r2(plotY1), axisStyle)]
      : [];
  const axes: Shape[] = [
    line(r2(plotX0), r2(plotY0), r2(plotX0), r2(plotY1), axisStyle),
    line(r2(plotX0), r2(plotY1), r2(plotX1), r2(plotY1), axisStyle),
  ];
  const tickMarks: Shape[] =
    TICK_MARK_LENGTH <= 0.0
      ? []
      : [
          ...ticks.map((t) =>
            line(valueX(t), r2(plotY1), valueX(t), r2(plotY1 + TICK_MARK_LENGTH), axisStyle),
          ),
          ...(n === 0
            ? []
            : Array.from({ length: n + 1 }, (_, i) =>
                line(
                  r2(plotX0 - TICK_MARK_LENGTH),
                  boundaryY(i),
                  r2(plotX0),
                  boundaryY(i),
                  axisStyle,
                ),
              )),
        ];
  const tickLabel = (dy: number, x: number, text: string): Shape =>
    label(x, r2(plotY1 + CATEGORY_LABEL_OFFSET_Y + dy), literal(text), labelStyle('Middle'));
  const valueTickLabels = ((): Shape[] => {
    if (dated === undefined) return ticks.map((t) => tickLabel(0.0, valueX(t), yTickText(t)));
    const [texts, days] = spacedTicks(
      tickSize,
      canvas.width,
      valueXRaw,
      ticks,
      dated.text,
      dated.dayText,
    );
    return [
      ...ticks.flatMap((t, k) => (texts[k] === '' ? [] : [tickLabel(0.0, valueX(t), texts[k]!)])),
      ...days.map(([x, day]) => tickLabel(lineHeight, x, day)),
    ];
  })();
  const categoryLabels: Shape[] = categoryTexts.map((c, i) =>
    label(r2(plotX0 - TICK_LABEL_GAP), r2(centreY(i) + 4.0), literal(c), labelStyle('End')),
  );
  const axisTitles: Shape[] = [];
  if (yTitle !== undefined)
    axisTitles.push(
      label(
        r2((plotX0 + plotX1) / 2.0),
        r2(canvas.height - legendBandH - AXIS_TITLE_BOTTOM_OFFSET),
        boundText(tickSize, plotW, yTitle, frm.yTitleSuffix),
        titleStyle('Middle'),
      ),
    );
  if (xTitle !== undefined)
    axisTitles.push(
      label(
        r2(Y_AXIS_TITLE_OFFSET_X),
        r2((plotY0 + plotY1) / 2.0),
        boundText(tickSize, plotH, xTitle),
        { ...titleStyle('Middle'), rotation: r2(-Y_AXIS_TITLE_DEGREES) },
      ),
    );
  if (yDisplayUnit.label !== '' && spec.subtitle === undefined)
    axisTitles.push(
      label(r2(8.0), r2(plotY0 - 12.0), literal(yDisplayUnit.label), titleStyle('Start')),
    );
  const chrome: AxisChrome = {
    gridlines,
    xGridlines: [],
    axes,
    zeroLine,
    tickMarks,
    yTickLabels: valueTickLabels,
    xLabels: categoryLabels,
    axisTitles,
  };
  return { frm, legendBox, plot, chrome };
};

/** A horizontal Bar from the stages it shares with the vertical one. */
const lowerHorizontalBar = (
  spec: ChartLowerSpec,
  data: SeriesData,
  vAxis: ValueAxis,
  xAxis: CategoryAxis,
  frmIn: Frame,
  layoutClauses: readonly string[],
): Lowered => {
  const { n, categories } = data;
  const { yTickText } = vAxis;
  const { frm, legendBox, plot, chrome } = horizontalFrame(spec, data, vAxis, frmIn);
  const { canvas, PLOT_X0: plotX0 } = frm;
  const { PLOT_X1: plotX1, PLOT_Y1: plotY1, xScale: valueX } = plot;
  const { legendColumnW } = legendBox;

  // The marks, in the transposed plot: the stage lays its slots out from
  // `PLOT_X0`, which here is the plot's top edge.
  const marks = shownMarks(
    data,
    seriesMarks(spec, data, vAxis, xAxis, { ...frm, PLOT_X0: plot.PLOT_Y0 }, plot),
  );

  // A reference line addresses the value axis, which runs across: it is drawn
  // and labelled as an x reference line is, keeping its own mark identity.
  const annotatedData: SeriesData = {
    ...data,
    referenceLines: [],
    referenceLinesX: data.referenceLines,
    valueBands: [],
  };
  const annotatedAxis: CategoryAxis = { ...xAxis, eventMarkers: [], xBands: [] };
  const annotations = annotationMarks(annotatedData, annotatedAxis, frm, plot);
  const referenceLineShapes = annotations.referenceLineShapes.map(
    (sh: Shape): Shape =>
      sh.kind === 'Line' && sh.style.markId !== undefined
        ? {
            ...sh,
            style: {
              ...sh.style,
              markId: sh.style.markId.replace('annotation|referencex|', 'annotation|reference|'),
            },
          }
        : sh,
  );

  // The values sit beyond each bar's end, inside the bar's own thickness. Beyond
  // a positive end the room runs to whatever the frame draws right of the plot
  // (D82 rule 1 turned); beyond a negative end to the plot's left edge.
  const dataLabelShapes: Shape[] = [];
  if (spec.dataLabels === 'Ends') {
    const size = DATA_LABEL_FONT_SIZE;
    const lineH = textLineHeight(size, TEXT_LINE_HEIGHT_FACTOR);
    const pad = DATA_LABEL_PADDING;
    const push = (v: number, cy: number, thickness: number): void => {
      const text = yTickText(v);
      const w = textWidth(size, text);
      const ex = valueX(v);
      const negative = v < 0.0;
      const x = negative ? r2(ex - DATA_LABEL_OFFSET_Y) : r2(ex + DATA_LABEL_OFFSET_Y);
      const room = negative
        ? ex - DATA_LABEL_OFFSET_Y - plotX0 - pad
        : canvas.width - legendColumnW - ex - DATA_LABEL_OFFSET_Y - pad;
      const baseline = r2(cy + 4.0);
      const x0 = negative ? x - w : x;
      const meets = annotations.annotationLabelBoxes.some(
        ([bx0, by0, bx1, by1]) =>
          x0 - pad < bx1 &&
          bx0 < x0 + w + pad &&
          baseline - lineH - pad < by1 &&
          by0 < baseline + pad,
      );
      if (
        textFitsBox(
          size,
          TEXT_LINE_HEIGHT_FACTOR,
          Math.max(0.0, room),
          thickness - 2.0 * pad,
          text,
        ) &&
        !meets
      )
        dataLabelShapes.push(
          label(
            x,
            baseline,
            literal(text),
            textStyle(LABEL_OPACITY, negative ? 'End' : 'Start', size, 'Normal'),
          ),
        );
    };
    for (const [, cy, v] of barCaps(data, marks)) push(v, cy, marks.slotPitch);
  }

  const titles = legendAndTitles(spec, frm, legendBox, plot);
  const accessibleSummary = accessibleSummaryOf(spec, data, vAxis, xAxis, frm, layoutClauses);
  return {
    drawing: onCanvas(
      spec.title,
      accessibleSummary,
      [
        ...paintedChrome(chrome),
        ...marks.seriesShapes.map(transpose),
        ...dataLabelShapes,
        ...referenceLineShapes,
        ...titles.legend,
        ...titles.titleShapes,
        ...titles.subtitleShapes,
        ...annotations.annotationLabelShapes,
      ],
      drawingHandles(spec, data.plotted, data.handles, {
        horizontal: true,
        alongValues: valueScaleBetween(vAxis, plotX0, plotX1),
        // A horizontal bar's x axis is its categories, which no handle moves along.
        alongX: (kind) => valueScaleBetween(vAxis, plotX0, plotX1)(false, kind),
        across: ({ point }) => r2(point === undefined ? plotY1 : pointAcross(data, marks, point)),
      }),
    ),
    measure: () => ({
      ...sharedMeasures(
        spec,
        annotatedData,
        annotatedAxis,
        frm,
        legendBox,
        plot,
        dataLabelShapes,
        annotations.annotationLabelShapes,
      ),
      xLabelDegrees: n === 0 ? undefined : 0.0,
      xLabelStride: Math.min(1, n),
      truncatedCategoryLabels: truncatedCount(categories, plot.xLabelTexts),
    }),
    readout: () => legendReadout(spec, data, vAxis, titles.legendBoxes),
  };
};

// ─── The frame of a box plot and a range bar (Phase 3130, D95) ───────────────

/** How far the ends of an axis of dates stand beyond its first and last date, as a share of
 * the time between them: room for a milestone's mark at either. */
const DATED_AXIS_ROOM = 0.025;

/** A value axis of dates or instants: the calendar's ticks over the time the rows hold, and
 * a little room beyond each end that no tick stands in. */
const datedAxis = (instants: boolean, places: readonly number[]): ValueAxis => {
  const [lo, hi] = instants ? instantDomain(places) : temporalDomain(places);
  /** The step an x axis of time would take, or the next finer that ticks twice: one date
   * alone tells nobody how long anything is. */
  for (let maxTicks = TARGET_TICK_COUNT + 1; ; maxTicks++) {
    const step = instants
      ? chooseInstantStep(maxTicks, lo, hi)
      : chooseTemporalStep(maxTicks, lo, hi);
    const calendar = instants || typeof step === 'number' ? undefined : step;
    const ticks =
      calendar === undefined ? instantTicks(step, lo, hi) : temporalTicks(calendar, lo, hi);
    if (ticks.length < 2) continue;
    const text = (v: number): string =>
      calendar === undefined ? instantLabel(step, v) : temporalLabel(calendar, v);
    const room = (hi - lo) * DATED_AXIS_ROOM;
    return {
      ...axisOver({ axisUnitMode: 'Off', minUnitExponent: 0 }, undefined, false, undefined, {
        niceLo: lo - room,
        niceHi: hi + room,
        step: 1.0,
        ticks,
      }),
      yTickText: text,
      tipValueText: instants ? exactInstantText : dayText,
      dated:
        typeof step === 'number'
          ? { text: (v) => instantTimeText(step, v), dayText: instantDayText }
          : { text, dayText: undefined },
      right: undefined,
      sharedZero: false,
    };
  }
};

/** One band a name in the frame of a `Bar`, upright or across: its text, its axes and where
 * its marks stand. */
const laneFrame = (
  spec: ChartLowerSpec,
  names: readonly string[],
  values: readonly number[],
  style: ChartLowerStyle | undefined,
  extra?: { readonly top?: number; readonly right?: number; readonly bottom?: number },
): LaneFrame => {
  const instants = spec.yScale?.kind === 'Instant';
  const horizontal = spec.orientation === 'Horizontal';
  const canvas: Canvas = {
    ...DEFAULT_CANVAS,
    marginTop: DEFAULT_CANVAS.marginTop + (extra?.top ?? 0.0),
    marginRight: DEFAULT_CANVAS.marginRight + (extra?.right ?? 0.0),
    marginBottom: DEFAULT_CANVAS.marginBottom + (extra?.bottom ?? 0.0),
  };
  // A `Bar` over the names with one series that has no column, and so no title of its own
  // and nothing to draw: the stages lay its axes out and draw no mark. It is given only
  // what these kinds read.
  const yTitle = spec.yTitle ?? (instants ? literal('UTC') : undefined);
  const bar: ChartLowerSpec = {
    kind: 'Bar',
    xField: spec.xField,
    yFields: [''],
    ...(spec.title === undefined ? {} : { title: spec.title }),
    ...(spec.subtitle === undefined ? {} : { subtitle: spec.subtitle }),
    ...(spec.xTitle === undefined ? {} : { xTitle: spec.xTitle }),
    ...(yTitle === undefined ? {} : { yTitle }),
    ...(spec.valueFormat === undefined ? {} : { valueFormat: spec.valueFormat }),
    ...(spec.yScale === undefined ? {} : { yScale: spec.yScale }),
  };
  const read = seriesData(
    bar,
    names.map((name) => ({ [spec.xField]: name })),
    style,
    [],
  );
  const [dataMin, dataMax] = values.length === 0 ? [read.dataMin, read.dataMax] : extentOf(values);
  const data: SeriesData = { ...read, dataMin, dataMax };
  const vAxis = chartEndsOnTime(spec) ? datedAxis(instants, values) : valueAxis(bar, data);
  const xAxis = categoryAxis(bar, data, undefined);
  const plain = frame(bar, data, vAxis, xAxis, canvas);
  const titled: Frame =
    instants && spec.yTitle !== undefined ? { ...plain, yTitleSuffix: ' (UTC)' } : plain;
  const { frm, legendBox, plot, chrome } = ((): ReturnType<typeof horizontalFrame> => {
    if (horizontal) return horizontalFrame(bar, data, vAxis, titled);
    const box = legendLayout(bar, data, titled, false);
    const area = plotArea(bar, data, vAxis, xAxis, titled, box);
    return {
      frm: titled,
      legendBox: box,
      plot: area,
      chrome: axisChrome(bar, data, vAxis, xAxis, titled, box, area),
    };
  })();
  // Names down the side stand clear of one another: every one, or every second, third…
  const stride = horizontal ? Math.max(1, Math.ceil(frm.lineHeight / plot.bandW)) : 1;
  const named = chrome.xLabels.filter((_, i) => i % stride === 0);
  const { titleShapes, subtitleShapes } = legendAndTitles(bar, frm, legendBox, plot);
  return {
    words: vAxis.tipValueText,
    along: plot.yScale,
    ends: [vAxis.niceLo, vAxis.niceHi],
    centreOf: plot.centreX,
    thickness: barThickness(plot.bandW * BAR_GROUP_WIDTH_FRACTION),
    bandW: plot.bandW,
    horizontal,
    paintedOver: (marks) => [
      ...paintedChrome({ ...chrome, xLabels: named }),
      ...(horizontal ? marks.map(transpose) : marks),
      ...titleShapes,
      ...subtitleShapes,
    ],
    measure: () =>
      horizontal
        ? {
            ...sharedMeasures(bar, data, xAxis, frm, legendBox, plot, [], []),
            xLabelDegrees: names.length === 0 ? undefined : 0.0,
            xLabelStride: Math.min(stride, names.length),
            truncatedCategoryLabels: truncatedCount(names, plot.xLabelTexts),
          }
        : verticalMeasures(bar, data, vAxis, xAxis, frm, legendBox, plot, [], [], [], 0),
  };
};

/** The facet grid. */
const lowerFaceted = (
  specIn: ChartLowerSpec,
  field: string,
  sourceRows: readonly ChartRow[],
  style: ChartLowerStyle | undefined,
  muted: readonly number[],
): Lowered => {
  const spec = layoutSpec(specIn);
  const rows = sortedRows(spec, sourceRows);
  const keys = facetKeysOf(field, rows);
  const count = keys.length;
  const clauses = layoutClausesOf(spec, count);
  if (count === 0) return lowerSeries(spec, rows, style, { muted }, undefined, clauses);

  // The whole chart's stages: the shared scales, the legend and the titles.
  const data = seriesData(spec, rows, style, muted);
  const vAxis = valueAxis(spec, data);
  const xAxis = categoryAxis(spec, data, undefined);
  const frm = frame(spec, data, vAxis, xAxis);
  const legendBox = legendLayout(spec, data, frm, false);
  const plot = plotArea(spec, data, vAxis, xAxis, frm, legendBox);
  const titles = legendAndTitles(spec, frm, legendBox, plot);
  const shared: SharedScales = {
    dataMin: data.dataMin,
    dataMax: data.dataMax,
    // One scale for every panel, so its ends leave room for the widest slot.
    xAxis:
      xAxis.barRows === 0
        ? xAxis
        : {
            ...xAxis,
            barRows: Math.min(
              ...keys.map((key) => rows.filter((r) => stringOf(r, field) === key).length),
            ),
          },
  };

  // The grid: the smallest square number of columns that holds the panels.
  let columns = 0;
  while (columns * columns < count) columns++;
  const gridRows = Math.ceil(count / columns);
  const headed =
    spec.title !== undefined || spec.subtitle !== undefined || legendBox.legendPos === 'Top';
  const gridY0 = headed
    ? r2(frm.subtitleBand + legendBox.legendTopRowsH + 43.0 + AXIS_LABEL_PADDING)
    : 0.0;
  const cellW = r2((W - legendBox.legendColumnW) / columns);
  const cellH = r2((H - legendBox.legendBandH - gridY0) / gridRows);
  const panelTitleBaseline = r2(TICK_FONT_SIZE + AXIS_LABEL_PADDING);
  const panelCanvas: Canvas = {
    width: cellW,
    height: cellH,
    marginTop: r2(panelTitleBaseline + TICK_LABEL_GAP),
    marginRight: MARGIN_RIGHT,
    marginBottom: MARGIN_BOTTOM,
    titleBaselineY: panelTitleBaseline,
    titleSize: TICK_FONT_SIZE,
    titleCentred: true,
  };

  // On a category axis each panel holds every category of the chart in its
  // order: its own first row for the category, or a row holding the category
  // alone, which draws the gap a missing value draws.
  const categoryRows: (readonly [string, ChartRow])[] | undefined = xAxis.isContinuousX
    ? undefined
    : (() => {
        const seen = new Set<string>();
        const out: (readonly [string, ChartRow])[] = [];
        for (const r of rows) {
          const x = stringOf(r, spec.xField);
          if (!seen.has(x)) {
            seen.add(x);
            out.push([x, r] as const);
          }
        }
        return out;
      })();
  const panelRows = (key: string): ChartRow[] => {
    const own = rows.filter((r) => stringOf(r, field) === key);
    if (categoryRows === undefined) return own;
    return categoryRows.map(([x, first]) => {
      const found = own.find((r) => stringOf(r, spec.xField) === x);
      if (found !== undefined) return found;
      return Object.prototype.hasOwnProperty.call(first, spec.xField)
        ? { [spec.xField]: first[spec.xField] }
        : {};
    });
  };

  const panels = keys.map((key, i) => {
    const {
      subtitle: _subtitle,
      sortBy: _sortBy,
      facetField: _facetField,
      handles: _handles,
      ...kept
    } = spec;
    const panelSpec: ChartLowerSpec = { ...kept, title: literal(key), legendPosition: 'None' };
    const panel = lowerSeries(panelSpec, panelRows(key), style, { muted }, shared, [], panelCanvas);
    const dx = r2((i % columns) * cellW);
    const dy = r2(gridY0 + Math.floor(i / columns) * cellH);
    return {
      shapes: panel.drawing.shapes.map((sh) => placeInPanel(key, dx, dy, sh)),
      measure: panel.measure,
    };
  });

  const accessibleSummary = accessibleSummaryOf(spec, data, vAxis, xAxis, frm, clauses);
  return {
    drawing: onCanvas(spec.title, accessibleSummary, [
      ...panels.flatMap((p) => p.shapes),
      ...titles.legend,
      ...titles.titleShapes,
      ...titles.subtitleShapes,
    ]),
    measure: () =>
      facetedMeasures(
        sharedMeasures(spec, data, xAxis, frm, legendBox, plot, [], []),
        panels.map((p) => p.measure()),
      ),
    readout: () => legendReadout(spec, data, vAxis, titles.legendBoxes),
  };
};

/** Lower + wrap the `Drawing` kind in a node envelope (id + kind). */
export const lowerNode = (
  id: string,
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  style?: ChartLowerStyle,
): Node<never> => ({
  id: nodeId(id),
  kind: { kind: 'Display', display: { kind: 'Drawing', spec: lower(spec, rows, style) } },
  state: defaults.stateBehaviour<never>(),
  style: defaults.style,
});
