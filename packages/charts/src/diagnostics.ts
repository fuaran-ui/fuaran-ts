// @fuaran-ui/charts — what a chart's layout cost its reader (Phase 3124).
//
// One module of the package split along its section boundaries (Phase 2076); the
// package entry (index.ts) re-exports the public surface.
//
// NORMATIVE CROSS-HOST SPEC (WIRE_FORMAT §3.6.46): each metric's formula, unit
// and rounding, and each threshold, reproduced from the reference host's
// `ChartLayoutDiagnostics`; the `chart-lowering/diagnostics/` subfamily pins them.
//
// The diagnostics OBSERVE. No mark moves for them, and none is computed unless
// `tryLowerWithDiagnostics` asks: a lowering hands back its drawing and a closure
// over the stage records it already holds (`Lowering`), so the two are one pass
// and `lower` / `stage` run no part of this.

import type {
  ChartBinProblem,
  ChartLegendPosition,
  DrawingSpec,
  Shape,
  TextSource,
} from '@fuaran-ui/schema';

import type { Refusal } from './admission.js';
import { onCanvas } from './canvas.js';
import type { ChartReadout } from './exploration.js';
import {
  H,
  LABEL_TILT_DEGREES,
  LEGEND_ROW_PITCH_Y,
  LEGEND_SWATCH_SIZE,
  MARGIN_RIGHT,
  SCATTER_POINT_RADIUS,
  TEXT_LINE_HEIGHT_FACTOR,
  TICK_FONT_SIZE,
  TITLE_BASELINE_Y,
  TITLE_FONT_SIZE,
  VERTICAL_TILT_DEGREES,
  W,
  r2,
} from './layout.js';
import type {
  CategoryAxis,
  Frame,
  LegendLayout,
  PlotArea,
  SeriesData,
  ValueAxis,
} from './lower.js';
import { label, literal, textStyle } from './shapes.js';
import type { ChartLowerSpec } from './spec.js';
import { textLineHeight, wrapToWidth } from './textMetrics.js';

// ─── The public answer ────────────────────────────────────────────────────────

/** One breached threshold of a chart's layout: what a caller repairs from. */
export interface ChartLayoutFinding {
  /** The stable code naming what was breached, e.g. `x-labels-vertical`. */
  readonly code: string;
  readonly threshold: number;
  readonly value: number;
}

/** What a chart's lowering measured of its own legibility. Its canonical JSON is
 * `JSON.stringify` of the value: the members are declared in canonical order. */
export interface ChartLayoutDiagnostics {
  /** Every breached threshold, in a fixed order; empty for a clean chart. */
  readonly findings: readonly ChartLayoutFinding[];
  /** Legend entries below the canvas's bottom edge, where they are clipped. */
  readonly hiddenLegendEntries: number;
  /** Whether a declared top or bottom legend did not fit its band and is drawn as
   * the right-hand column instead. */
  readonly legendBandOverflowed: boolean;
  /** Where the legend is drawn; `None` when there is none. */
  readonly legendPlacement: ChartLegendPosition;
  /** The share of a scatter's marks drawn in a square another mark already holds. */
  readonly overplotRatio: number;
  /** The plot rectangle's share of the canvas. */
  readonly plotAreaFraction: number;
  /** Declared annotation labels that did not fit and are not drawn. */
  readonly suppressedAnnotationLabels: number;
  /** Declared data labels that did not fit and are not drawn. */
  readonly suppressedDataLabels: number;
  /** Category labels drawn cut short. */
  readonly truncatedCategoryLabels: number;
  /** Legend labels drawn cut short. */
  readonly truncatedLegendLabels: number;
  /** Value and date tick labels drawn cut short. */
  readonly truncatedTickLabels: number;
  /** The x labels' turn from horizontal, in degrees. */
  readonly xLabelDegrees: number;
  /** How the x labels are set: `horizontal`, `tilted`, `vertical`, or `none` when
   * none is drawn. */
  readonly xLabelRung: string;
  /** The data's x positions to one drawn label, rounded up. */
  readonly xLabelStride: number;
}

/** Why a lowering refused: the stable code, the limit breached and the magnitude
 * observed. */
export interface ChartRefusal {
  readonly code:
    | 'too-many-series'
    | 'too-many-points'
    | 'too-many-facets'
    | 'negative-shares'
    | 'non-positive-on-log'
    | 'not-an-instant'
    | 'mark-shape'
    | 'too-many-flows'
    | 'too-many-flow-nodes'
    | 'too-many-fan-wedges'
    | 'too-many-funnel-stages'
    | 'too-many-waterfall-steps'
    | 'too-many-paired-entities'
    | 'too-many-correspondence-points'
    | `bin-${ChartBinProblem}`;
  readonly limit: number;
  readonly observed: number;
}

/** A drawing with its diagnostics, or the refusal drawing with its refusal: a
 * chart the cost caps refuse has no layout to measure. */
export type ChartLoweringResult =
  | { readonly drawing: DrawingSpec; readonly diagnostics: ChartLayoutDiagnostics }
  | { readonly drawing: DrawingSpec; readonly refusal: ChartRefusal };

// ─── What a lowering hands back ───────────────────────────────────────────────

/** What one lowering measured of its own picture, before any threshold. */
export interface LayoutMeasures {
  /** The turn of the x labels, or `undefined` when none is drawn. */
  readonly xLabelDegrees: number | undefined;
  readonly xLabelStride: number;
  readonly truncatedCategoryLabels: number;
  readonly truncatedTickLabels: number;
  readonly truncatedLegendLabels: number;
  readonly suppressedDataLabels: number;
  readonly suppressedAnnotationLabels: number;
  readonly legendPlacement: ChartLegendPosition;
  readonly legendBandOverflow: readonly [number, number] | undefined;
  readonly hiddenLegendEntries: number;
  /** Phase 3127 — the names a chart asked for at its lines' ends and has in the legend
   * instead, because they did not all fit there. */
  readonly unplacedSeriesLabels: number;
  /** The plot rectangle's area, in square canvas units. */
  readonly plotUnits: number;
  /** Phase 3131 — rows that name no region of a map. */
  readonly unmatchedRows: number;
  readonly scatterMarks: number;
  readonly scatterCells: number;
}

/** A chart lowered: its drawing, and what the lowering measured — read only when
 * asked. */
export interface Lowered {
  readonly drawing: DrawingSpec;
  readonly measure: () => LayoutMeasures;
  /** Phase 3128 (D92) — what a client steps through; `undefined` where the chart has
   * neither stops nor series to mute. */
  readonly readout: () => ChartReadout | undefined;
}

/** What lowering a chart gives: the chart lowered, or the refusal drawing. */
export type Lowering = Lowered | { readonly drawing: DrawingSpec; readonly refusal: ChartRefusal };

/** A refused chart's marks (Phase 3127, D91): its title, and under it the words of the
 * refusal in the text ink, wrapped to the canvas. A refusal drawn as an empty box says
 * nothing to a reader who can see it. */
export const refusalShapes = (title: TextSource | undefined, words: string): Shape[] => {
  const x = r2(MARGIN_RIGHT);
  const lineHeight = textLineHeight(TICK_FONT_SIZE, TEXT_LINE_HEIGHT_FACTOR);
  const below = title === undefined ? 0.0 : TITLE_BASELINE_Y;
  return [
    ...(title === undefined
      ? []
      : [
          label(x, TITLE_BASELINE_Y, title, textStyle(undefined, 'Start', TITLE_FONT_SIZE, 'Loud')),
        ]),
    ...wrapToWidth(TICK_FONT_SIZE, W - 2.0 * MARGIN_RIGHT, words).map((text, i) =>
      label(
        x,
        r2(below + lineHeight * (i + 2)),
        literal(text),
        textStyle(undefined, 'Start', TICK_FONT_SIZE, 'Normal'),
      ),
    ),
  ];
};

/** The drawing a refused lowering produces: the canvas, the refusal in words, and the
 * same words as the accessible description — the reference host's refusal drawing. */
export const refused = (spec: ChartLowerSpec, { refusal, words }: Refusal): Lowering => ({
  drawing: onCanvas(spec.title, words, refusalShapes(spec.title, words)),
  refusal,
});

/** A picture with no label, no legend and no plot: what an arm that measures its own adds
 * to. */
export const UNMEASURED: LayoutMeasures = {
  xLabelDegrees: undefined,
  xLabelStride: 0,
  truncatedCategoryLabels: 0,
  truncatedTickLabels: 0,
  truncatedLegendLabels: 0,
  suppressedDataLabels: 0,
  suppressedAnnotationLabels: 0,
  legendPlacement: 'None',
  legendBandOverflow: undefined,
  hiddenLegendEntries: 0,
  unplacedSeriesLabels: 0,
  plotUnits: 0.0,
  unmatchedRows: 0,
  scatterMarks: 0,
  scatterCells: 0,
};

// ─── The measures ─────────────────────────────────────────────────────────────

/** How many labels are drawn as something other than their text. */
export const truncatedCount = (authored: readonly string[], drawn: readonly string[]): number =>
  drawn.filter((d, i) => d !== authored[i]).length;

/** The area of a plot rectangle; one squeezed past nothing has none. */
export const plotUnitsOf = (width: number, height: number): number =>
  Math.max(0.0, width) * Math.max(0.0, height);

/** The data labels `dataLabels: 'Ends'` declares for a series chart: a value per
 * bar, a total per stack (none for a stack of shares, which ends at 100%), the last
 * value of each line or area. */
const declaredDataLabels = (
  spec: ChartLowerSpec,
  { n, plotted, slots, spans, normalized }: SeriesData,
): number => {
  if (spec.dataLabels !== 'Ends') return 0;
  if (spec.kind !== 'Bar' && spec.kind !== 'Line' && spec.kind !== 'Area') return 0;
  let count = 0;
  for (const members of slots)
    if (!(normalized && plotted[members[0]!]!.stacked))
      for (let i = 0; i < n; i++) if (members.some((j) => spans[j]![i] !== undefined)) count++;
  if (n > 0)
    count += plotted.filter((s, j) => s.kind !== 'Bar' && spans[j]![n - 1] !== undefined).length;
  return count;
};

/** The annotation labels a chart declares: one per labelled annotation that
 * resolves to a place on it. */
const declaredAnnotationLabels = (data: SeriesData, xAxis: CategoryAxis): number =>
  [
    ...data.referenceLines.map(([, text]) => text),
    ...data.referenceLinesX.map(([, text]) => text),
    ...data.valueBands.map(([, , , text]) => text),
    ...xAxis.eventMarkers.map(([, text]) => text),
    ...xAxis.xBands.map(([, , , text]) => text),
  ].filter((text) => text !== undefined).length;

/** The scatter marks and the squares they occupy: the canvas is divided into
 * squares one point across, and each mark is counted in the square its centre is
 * in, so the cost is one step a mark. */
const scatterOccupancy = (shapes: readonly Shape[]): readonly [number, number] => {
  const side = 2.0 * SCATTER_POINT_RADIUS;
  const occupied = new Set<string>();
  let marks = 0;
  for (const shape of shapes) {
    if (shape.kind !== 'Circle') continue;
    marks++;
    occupied.add(`${Math.floor(shape.cx / side)},${Math.floor(shape.cy / side)}`);
  }
  return [marks, occupied.size];
};

/** The measures a vertical chart and a horizontal Bar share; each adds its axes. */
export const sharedMeasures = (
  spec: ChartLowerSpec,
  data: SeriesData,
  xAxis: CategoryAxis,
  frm: Frame,
  legendBox: LegendLayout,
  plot: PlotArea,
  dataLabelShapes: readonly Shape[],
  annotationLabelShapes: readonly Shape[],
): LayoutMeasures => {
  const { legendEntries, legendTexts, legendPos, bandOverflow } = legendBox;
  return {
    ...UNMEASURED,
    truncatedLegendLabels: truncatedCount(
      legendEntries.map(([, t]) => t),
      legendTexts,
    ),
    suppressedDataLabels: declaredDataLabels(spec, data) - dataLabelShapes.length,
    suppressedAnnotationLabels:
      declaredAnnotationLabels(data, xAxis) - annotationLabelShapes.length,
    legendPlacement: legendPos,
    legendBandOverflow: bandOverflow,
    hiddenLegendEntries:
      legendPos === 'Right'
        ? legendTexts.filter(
            (_, j) =>
              plot.PLOT_Y0 + LEGEND_ROW_PITCH_Y * j + LEGEND_SWATCH_SIZE > frm.canvas.height,
          ).length
        : 0,
    plotUnits: plotUnitsOf(plot.PLOT_W, plot.PLOT_H),
  };
};

/** What a chart in the vertical frame measured. */
export const verticalMeasures = (
  spec: ChartLowerSpec,
  data: SeriesData,
  vAxis: ValueAxis,
  xAxis: CategoryAxis,
  frm: Frame,
  legendBox: LegendLayout,
  plot: PlotArea,
  seriesShapes: readonly Shape[],
  dataLabelShapes: readonly Shape[],
  annotationLabelShapes: readonly Shape[],
  unplacedSeriesLabels: number,
): LayoutMeasures => {
  const shared: LayoutMeasures = {
    ...sharedMeasures(
      spec,
      data,
      xAxis,
      frm,
      legendBox,
      plot,
      dataLabelShapes,
      annotationLabelShapes,
    ),
    unplacedSeriesLabels,
  };
  // Polar: no axis is drawn, and its categories are its legend's entries.
  if (data.isPie) return shared;
  const { right } = vAxis;
  const valueTicks =
    truncatedCount(vAxis.ticks.map(vAxis.yTickText), vAxis.ticks.map(frm.yTickLabelText)) +
    (right === undefined
      ? 0
      : truncatedCount(right.ticks.map(right.yTickText), right.ticks.map(frm.y2TickLabelText)));
  if (!xAxis.isContinuousX)
    return {
      ...shared,
      xLabelDegrees: data.n === 0 ? undefined : plot.tiltDegrees,
      xLabelStride: Math.min(1, data.n),
      truncatedCategoryLabels: truncatedCount(data.categories, plot.xLabelTexts),
      truncatedTickLabels: valueTicks,
    };
  // The ticks that carry a label: all of them, but where times are thinned.
  const ticks =
    xAxis.xClock === undefined
      ? xAxis.xTicks.length
      : plot.xLabelTexts.filter((text) => text !== '').length;
  const positions = new Set(xAxis.xValues.filter((x) => !Number.isNaN(x))).size;
  const [scatterMarks, scatterCells] =
    spec.kind === 'Scatter' ? scatterOccupancy(seriesShapes) : [0, 0];
  return {
    ...shared,
    xLabelDegrees: ticks === 0 ? undefined : plot.tiltDegrees,
    xLabelStride:
      ticks === 0 ? 0 : xAxis.isTemporal ? Math.max(1, Math.ceil(positions / ticks)) : 1,
    truncatedTickLabels: valueTicks + truncatedCount(plot.xLabelsAuthored, plot.xLabelTexts),
    scatterMarks,
    scatterCells,
  };
};

/** A facet grid's measures: the whole chart's legend, and its panels' worst label
 * turn and stride with everything else added up. */
export const facetedMeasures = (
  legend: LayoutMeasures,
  panels: readonly LayoutMeasures[],
): LayoutMeasures => {
  const total = (f: (p: LayoutMeasures) => number): number =>
    panels.reduce((acc, p) => acc + f(p), 0);
  const turns = panels.flatMap((p) => (p.xLabelDegrees === undefined ? [] : [p.xLabelDegrees]));
  return {
    ...legend,
    xLabelDegrees: turns.length === 0 ? undefined : Math.max(...turns),
    xLabelStride: Math.max(...panels.map((p) => p.xLabelStride)),
    truncatedCategoryLabels: total((p) => p.truncatedCategoryLabels),
    truncatedTickLabels: total((p) => p.truncatedTickLabels),
    suppressedDataLabels: total((p) => p.suppressedDataLabels),
    suppressedAnnotationLabels: total((p) => p.suppressedAnnotationLabels),
    plotUnits: total((p) => p.plotUnits),
    scatterMarks: total((p) => p.scatterMarks),
    scatterCells: total((p) => p.scatterCells),
  };
};

// ─── The thresholds ───────────────────────────────────────────────────────────

/** The share of the canvas below which a plot is reported as starved. */
const MINIMUM_PLOT_AREA_FRACTION = 0.2;

/** The degree of overplotting above which a scatter's marks are reported. */
const MAXIMUM_OVERPLOT_RATIO = 0.25;

/** Round to four decimals, half up: the rounding of the two ratios. */
const r4 = (x: number): number => Math.floor(x * 10000.0 + 0.5) / 10000.0;

/** The diagnostics of a chart measured on the shipped canvas. */
export const diagnosticsOf = (m: LayoutMeasures): ChartLayoutDiagnostics => {
  const degrees = m.xLabelDegrees ?? 0;
  const plotAreaFraction = r4(m.plotUnits / (W * H));
  const overplotRatio =
    m.scatterMarks === 0 ? 0 : r4((m.scatterMarks - m.scatterCells) / m.scatterMarks);

  const findings: ChartLayoutFinding[] = [];
  const above = (code: string, threshold: number, value: number): void => {
    if (value > threshold) findings.push({ code, threshold, value });
  };
  above('x-labels-vertical', LABEL_TILT_DEGREES, degrees);
  above('category-labels-truncated', 0, m.truncatedCategoryLabels);
  above('tick-labels-truncated', 0, m.truncatedTickLabels);
  above('legend-labels-truncated', 0, m.truncatedLegendLabels);
  above('data-labels-suppressed', 0, m.suppressedDataLabels);
  above('annotation-labels-suppressed', 0, m.suppressedAnnotationLabels);
  if (m.legendBandOverflow !== undefined) {
    const [packed, available] = m.legendBandOverflow;
    findings.push({
      code: 'legend-band-overflowed',
      threshold: r2(available),
      value: r2(packed),
    });
  }
  above('legend-entries-hidden', 0, m.hiddenLegendEntries);
  above('series-labels-unplaced', 0, m.unplacedSeriesLabels);
  if (plotAreaFraction < MINIMUM_PLOT_AREA_FRACTION)
    findings.push({
      code: 'plot-area-starved',
      threshold: MINIMUM_PLOT_AREA_FRACTION,
      value: plotAreaFraction,
    });
  above('scatter-overplotted', MAXIMUM_OVERPLOT_RATIO, overplotRatio);
  above('rows-unmatched', 0, m.unmatchedRows);

  return {
    findings,
    hiddenLegendEntries: m.hiddenLegendEntries,
    legendBandOverflowed: m.legendBandOverflow !== undefined,
    legendPlacement: m.legendPlacement,
    overplotRatio,
    plotAreaFraction,
    suppressedAnnotationLabels: m.suppressedAnnotationLabels,
    suppressedDataLabels: m.suppressedDataLabels,
    truncatedCategoryLabels: m.truncatedCategoryLabels,
    truncatedLegendLabels: m.truncatedLegendLabels,
    truncatedTickLabels: m.truncatedTickLabels,
    xLabelDegrees: degrees,
    xLabelRung:
      m.xLabelDegrees === undefined
        ? 'none'
        : degrees <= 0
          ? 'horizontal'
          : degrees < VERTICAL_TILT_DEGREES
            ? 'tilted'
            : 'vertical',
    xLabelStride: m.xLabelStride,
  };
};
