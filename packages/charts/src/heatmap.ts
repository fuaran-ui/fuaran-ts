// @fuaran-ui/charts — the Heatmap arm of the Chart → Drawing lowering (Phase 2655).
//
// One module of the package split along its section boundaries (Phase 2076); the
// package entry (index.ts) re-exports the public surface unchanged.
//
// NORMATIVE CROSS-HOST SPEC (WIRE_FORMAT §3.6.35), reproduced byte-for-byte from
// the reference host's `lowerHeatmap`: the `chart-lowering/heatmap/` subfamily
// pins it.
//
// A heatmap is a CELL GRID, not a series chart: the columns are the distinct
// `xField` keys and the rows the distinct keys of the ROW field (`yFields[0]`),
// both in first-appearance order; a cell's value is the VALUE field
// (`yFields[1]`) of the first row carrying that pair. A pair no row carries — or
// a row whose value cell is empty, text or non-finite — is ABSENT and draws the
// surface (`fill: 'none'` under a gridline-weight outline), never a zero.
//
// A WITHHELD cell (Phase 2810, WIRE_FORMAT §3.6.36 rule 8) — a pair whose first
// row is withheld — is drawn apart from an absent one: the withheld placeholder's
// paint over the cell, with the cell's mark and the readout `row · x · withheld`.
// Its value is never read. Any withheld cell adds the key under the ramp and the
// summary's withheld clause; a chart with none draws exactly 2655's picture.
//
// The colour is a BIN, not an interpolation: the declared scale maps a value to
// a fraction and the fraction to one ramp stop by `floor(t · n)`, clamped to the
// last stop — plain IEEE arithmetic in a fixed order, so every host picks the
// same stop and the same literal hex.

import type { ChartScale, DrawStyle, Shape, TextAnchor, TextSource } from '@fuaran-ui/schema';

import {
  AXIS_LABEL_PADDING,
  AXIS_TITLE_BOTTOM_OFFSET,
  CATEGORY_LABEL_OFFSET_Y,
  CHART_FONT,
  DATA_LABEL_FONT_SIZE,
  DATA_LABEL_PADDING,
  GRID_OPACITY,
  H,
  INK,
  LABEL_OPACITY,
  LEGEND_COLUMN_GAP,
  LEGEND_LABEL_OFFSET_X,
  LEGEND_SWATCH_SIZE,
  MARGIN_BOTTOM,
  MARGIN_LEFT,
  MARGIN_LEFT_MAX_SHARE,
  MARGIN_RIGHT,
  MARGIN_TOP,
  SUBTITLE_FONT_SIZE,
  TEXT_LINE_HEIGHT_FACTOR,
  TICK_FONT_SIZE,
  TICK_LABEL_BASELINE_DY,
  TICK_LABEL_GAP,
  W,
  Y_AXIS_TITLE_DEGREES,
  Y_AXIS_TITLE_OFFSET_X,
  niceDomain,
  r2,
} from './layout.js';
import type { Lowered, Lowering } from './diagnostics.js';
import { MAX_POINTS, tooManyPoints } from './admission.js';
import { boundText, onCanvas, titleBlock } from './canvas.js';
import { plotUnitsOf, refused, truncatedCount } from './diagnostics.js';
import { formatValue } from './numberFormat.js';
import {
  TIP_SEPARATOR,
  label,
  literal,
  rectangle,
  styleFill,
  styleStrokeInk,
  textStyle,
  withFact,
  withMark,
  withTip,
  withheldStyle,
  withheldTip,
} from './shapes.js';
import type { ChartLowerSpec, ChartRow } from './spec.js';
import {
  WITHHELD_WORD,
  capitalise,
  factOf,
  isWithheldRow,
  presentValueOf,
  stringOf,
} from './spec.js';
import {
  SUMMARY_MAX_NAME_CHARS,
  clampText,
  summaryKindWords,
  summaryOf,
  withheldClause,
} from './summary.js';
import { textFitsBox, textLineHeight, textWidth, truncateToWidth } from './textMetrics.js';

// ─── The heatmap style (the reference host's `ChartStyle.defaults`) ───────────

/** The sequential ramp, light to dark: five bins along the categorical primary's
 * hue. Gated by the reference host's `ChartPalette.validateRamp`. */
export const SEQUENTIAL_RAMP: readonly string[] = [
  '#e8f2f7',
  '#bcdae8',
  '#8ec2da',
  '#5caacb',
  '#2c92b9',
];

/** The diverging ramp: seven bins, low hue through a light neutral centre to the
 * high hue. */
export const DIVERGING_RAMP: readonly string[] = [
  '#2c92b9',
  '#7ab2cc',
  '#b9d2df',
  '#f2f2f0',
  '#ddcbb2',
  '#c9a26c',
  '#b47803',
];

/** The literal ink a cell's value label is drawn in (it sits on the cell). */
export const RAMP_LABEL_INK = '#1a1a19';

/** The geometric gap between neighbouring cells. */
export const HEATMAP_CELL_GAP = 2.0;

// ─── The grid ─────────────────────────────────────────────────────────────────

export interface HeatmapGrid {
  readonly rowField: string;
  readonly valueField: string;
  readonly xKeys: readonly string[];
  readonly rowKeys: readonly string[];
  /** `${column},${row}` → the first row's value, for the PRESENT cells only. */
  readonly cells: ReadonlyMap<string, number>;
  /** Phase 2810 — the `${column},${row}` pairs whose first row is WITHHELD
   * (`isWithheldRow`); their values are never read. */
  readonly withheld: ReadonlySet<string>;
  /** Phase 3126 — `${column},${row}` → the fact id of the row the cell was read from. */
  readonly facts: ReadonlyMap<string, string>;
}

export const at = (i: number, j: number): string => `${i},${j}`;

/** The cell key a mark carries: `x|row` (the mark id is `valueField|x|row`). */
export const heatmapCellKey = (xKey: string, rowKey: string): string => `${xKey}|${rowKey}`;

const distinct = (keys: readonly string[]): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const k of keys) {
    if (!seen.has(k)) {
      seen.add(k);
      out.push(k);
    }
  }
  return out;
};

export const heatmapGrid = (spec: ChartLowerSpec, rows: readonly ChartRow[]): HeatmapGrid => {
  const rowField = spec.yFields[0] ?? '';
  const valueField = spec.yFields.length >= 2 ? spec.yFields[1]! : '';
  const keyed = rows.map((r) => [stringOf(r, spec.xField), stringOf(r, rowField), r] as const);
  const xKeys = distinct(keyed.map((k) => k[0]));
  const rowKeys = distinct(keyed.map((k) => k[1]));
  const xIndex = new Map(xKeys.map((k, i) => [k, i] as const));
  const rowIndex = new Map(rowKeys.map((k, j) => [k, j] as const));
  const cells = new Map<string, number>();
  const withheld = new Set<string>();
  const facts = new Map<string, string>();
  const seen = new Set<string>();
  for (const [x, y, r] of keyed) {
    const key = at(xIndex.get(x)!, rowIndex.get(y)!);
    if (seen.has(key)) continue;
    seen.add(key);
    if (isWithheldRow(spec.withheldField, r)) {
      withheld.add(key);
      continue;
    }
    const v = presentValueOf(r, valueField);
    if (v === undefined) continue;
    cells.set(key, v);
    // Phase 3126 — the fact id of the row a present cell was read from, if it has one.
    const fact = factOf(spec.factField, r);
    if (fact !== undefined) facts.set(key, fact);
  }
  return { rowField, valueField, xKeys, rowKeys, cells, withheld, facts };
};

// ─── The scale ────────────────────────────────────────────────────────────────

/** A declared bound, or the data's own when it is absent or non-finite. */
const boundOr = (declared: number | undefined, fallback: number): number =>
  declared !== undefined && Number.isFinite(declared) ? declared : fallback;

/** A declared scale, settled over the values it colours: a heatmap's and a map's. */
export interface ColourScale {
  readonly ramp: readonly string[];
  readonly binOf: (v: number) => number;
  readonly low: number;
  readonly high: number;
  readonly midpoint: number | undefined;
}

const clampBin = (n: number, x: number): number =>
  n === 0 ? 0 : Math.max(0, Math.min(n - 1, Math.floor(x)));

export const colourScale = (
  scale: ChartScale | undefined,
  values: readonly number[],
): ColourScale => {
  const dataMin = values.length === 0 ? 0.0 : values.reduce((a, b) => Math.min(a, b));
  const dataMax = values.length === 0 ? 0.0 : values.reduce((a, b) => Math.max(a, b));
  if (scale !== undefined && scale.kind === 'Diverging') {
    const ramp = DIVERGING_RAMP;
    const n = ramp.length;
    const m = boundOr(scale.midpoint, 0.0);
    const lo = boundOr(scale.min, dataMin);
    const hi = boundOr(scale.max, dataMax);
    const e = Math.max(m - lo, hi - m);
    return {
      ramp,
      binOf: (v) => {
        const t = e > 0.0 ? Math.max(-1.0, Math.min(1.0, (v - m) / e)) : 0.0;
        return clampBin(n, ((t + 1.0) / 2.0) * n);
      },
      low: e > 0.0 ? m - e : m,
      high: e > 0.0 ? m + e : m,
      midpoint: m,
    };
  }
  const ramp = SEQUENTIAL_RAMP;
  const n = ramp.length;
  const lo = scale !== undefined ? boundOr(scale.min, dataMin) : dataMin;
  const hi = scale !== undefined ? boundOr(scale.max, dataMax) : dataMax;
  return {
    ramp,
    binOf: (v) => {
      const t = hi > lo ? Math.max(0.0, Math.min(1.0, (v - lo) / (hi - lo))) : 0.0;
      return clampBin(n, t * n);
    },
    low: lo,
    high: hi,
    midpoint: undefined,
  };
};

// ─── The column a colour scale is keyed in ────────────────────────────────────

/** What a scale's column says beside its ramp's ends (Phase 2810; a list since Phase 3131,
 * D96): the word for a look that is no bin, and its swatch, by its left edge and middle. */
export interface RampKey {
  readonly word: string;
  readonly swatch: (x: number, y: number) => readonly Shape[];
}

export const rampWords = (
  scale: ColourScale,
  valueText: (v: number) => string,
): readonly string[] =>
  scale.ramp.length === 0
    ? []
    : [
        valueText(scale.high),
        ...(scale.midpoint !== undefined ? [valueText(scale.midpoint)] : []),
        valueText(scale.low),
      ];

/** How far to the right of the plot's edge the column reaches. */
export const rampReserve = (words: readonly string[]): number =>
  LEGEND_COLUMN_GAP +
  LEGEND_LABEL_OFFSET_X +
  words.reduce((widest, word) => Math.max(widest, textWidth(TICK_FONT_SIZE, word)), 0.0);

/** How far below its top a key's line stands from the next one's. */
export const RAMP_KEY_LINE = textLineHeight(TICK_FONT_SIZE, TEXT_LINE_HEIGHT_FACTOR);

/** Where the first key stands below the ramp's foot. */
export const RAMP_KEY_DROP = CATEGORY_LABEL_OFFSET_Y - TICK_LABEL_BASELINE_DY;

/** The column beside a plot whose right edge is `plotX1`: one swatch a stop with the highest
 * bin on top, the scale's ends and midpoint beside it, and the keys below. */
export const rampColumn = (
  scale: ColourScale,
  valueText: (v: number) => string,
  keys: readonly RampKey[],
  plotX1: number,
  y0: number,
  y1: number,
): readonly Shape[] => {
  const stops = scale.ramp.length;
  const stopH = (y1 - y0) / stops;
  const swatchX = r2(plotX1 + LEGEND_COLUMN_GAP);
  const labelX = r2(plotX1 + LEGEND_COLUMN_GAP + LEGEND_LABEL_OFFSET_X);
  const labelAt = (y: number, text: string): Shape =>
    label(
      labelX,
      r2(y + TICK_LABEL_BASELINE_DY),
      literal(text),
      textStyle(LABEL_OPACITY, 'Start', TICK_FONT_SIZE, 'Normal'),
    );
  return [
    ...scale.ramp.map((fill, k) =>
      rectangle(
        swatchX,
        r2(y0 + stopH * (stops - 1 - k)),
        LEGEND_SWATCH_SIZE,
        r2(stopH),
        undefined,
        styleFill(fill),
      ),
    ),
    ...(stops === 0
      ? []
      : [
          labelAt(y0, valueText(scale.high)),
          ...(scale.midpoint !== undefined
            ? [labelAt((y0 + y1) / 2.0, valueText(scale.midpoint))]
            : []),
          labelAt(y1, valueText(scale.low)),
        ]),
    ...keys.flatMap(({ word, swatch }, k) => {
      const y = y1 + RAMP_KEY_DROP + RAMP_KEY_LINE * k;
      return [...swatch(swatchX, y), labelAt(y, word)];
    }),
  ];
};

/** A key's swatch as a square in a look of its own. */
export const squareSwatch = (look: DrawStyle, x: number, y: number): Shape =>
  rectangle(
    x,
    r2(y - LEGEND_SWATCH_SIZE / 2.0),
    LEGEND_SWATCH_SIZE,
    LEGEND_SWATCH_SIZE,
    undefined,
    look,
  );

// ─── The arm ──────────────────────────────────────────────────────────────────

/** Lower a `Heatmap` chart: the reference host's cost caps (the row cap read to
 * the budget + 1, then the cell grid), then the cell grid. */
export const lowerHeatmap = (spec: ChartLowerSpec, rows: readonly ChartRow[]): Lowering => {
  const refusedAt = (observed: number): Lowering =>
    refused(spec, tooManyPoints(observed, MAX_POINTS));
  if (rows.length > MAX_POINTS) return refusedAt(MAX_POINTS + 1);
  const grid = heatmapGrid(spec, rows);
  const cellCount = grid.xKeys.length * grid.rowKeys.length;
  return cellCount > MAX_POINTS ? refusedAt(cellCount) : drawHeatmap(spec, grid);
};

const drawHeatmap = (spec: ChartLowerSpec, grid: HeatmapGrid): Lowered => {
  const tickSize = TICK_FONT_SIZE;
  const lineHeight = textLineHeight(tickSize, TEXT_LINE_HEIGHT_FACTOR);
  const widestOf = (fontSize: number, texts: readonly string[]): number =>
    texts.reduce((acc, t) => Math.max(acc, textWidth(fontSize, t)), 0.0);
  const axisTitleOf = (
    declared: TextSource | undefined,
    fallbackField: string,
  ): TextSource | undefined =>
    declared !== undefined
      ? declared
      : fallbackField === ''
        ? undefined
        : literal(capitalise(fallbackField));
  const xTitle = axisTitleOf(spec.xTitle, spec.xField);
  const yTitle = axisTitleOf(spec.yTitle, grid.rowField);
  const n = grid.xKeys.length;
  const m = grid.rowKeys.length;

  const values: number[] = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++) {
      const v = grid.cells.get(at(i, j));
      if (v !== undefined) values.push(v);
    }

  const scale = colourScale(spec.scale, values);
  const { step } = niceDomain(scale.low, scale.high);
  const valueText = (v: number): string => formatValue(spec.valueFormat, 1.0, false, step, v);

  // ── Top margin (the subtitle's line, as every arm reserves it) ──
  const subtitleBand =
    spec.subtitle !== undefined ? textLineHeight(SUBTITLE_FONT_SIZE, TEXT_LINE_HEIGHT_FACTOR) : 0.0;
  const plotY0 = r2(MARGIN_TOP + subtitleBand);
  const plotY1 = r2(H - MARGIN_BOTTOM);

  // ── Left margin: the row labels (Phase 879's derivation) ──
  const leftCeiling = MARGIN_LEFT_MAX_SHARE * W;
  const yTitleBand = yTitle !== undefined ? lineHeight + AXIS_LABEL_PADDING : 0.0;
  const rowTextBudget = Math.max(
    0.0,
    leftCeiling - TICK_LABEL_GAP - AXIS_LABEL_PADDING - yTitleBand,
  );
  const rowLabels = grid.rowKeys.map((k) => truncateToWidth(tickSize, rowTextBudget, k));
  const requiredLeft =
    TICK_LABEL_GAP + widestOf(tickSize, rowLabels) + AXIS_LABEL_PADDING + yTitleBand;
  const plotX0 = r2(Math.max(MARGIN_LEFT, Math.min(leftCeiling, requiredLeft)));

  // ── Right: the legend ramp's column ──
  const showLegend = spec.legendPosition !== 'None';
  // Phase 2810 — a chart with any withheld cell keys it under the ramp, so the column is
  // wide enough for that entry's word too. It is chrome, so it carries no mark.
  const keys: readonly RampKey[] =
    grid.withheld.size > 0
      ? [{ word: WITHHELD_WORD, swatch: (x, y) => [squareSwatch(withheldStyle(), x, y)] }]
      : [];
  const legendReserve = showLegend
    ? rampReserve([...rampWords(scale, valueText), ...keys.map(({ word }) => word)])
    : 0.0;

  const plotX1 = r2(W - MARGIN_RIGHT - legendReserve);
  const plotW = plotX1 - plotX0;
  const plotH = plotY1 - plotY0;
  const cellW = n > 0 ? plotW / n : 0.0;
  const cellH = m > 0 ? plotH / m : 0.0;
  const gap = HEATMAP_CELL_GAP;
  const half = gap / 2.0;
  const centreX = (i: number): number => plotX0 + cellW * i + cellW / 2.0;
  const centreY = (j: number): number => plotY0 + cellH * j + cellH / 2.0;
  const fillOf = (v: number): string =>
    scale.ramp.length === 0 ? INK : scale.ramp[scale.binOf(v)]!;

  // ── Cells, in column-major order ──
  const absentStyle: DrawStyle = { ...styleStrokeInk(GRID_OPACITY, 1.0), ...styleFill('none') };
  const cells: Shape[] = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++) {
      const x = r2(plotX0 + cellW * i + half);
      const y = r2(plotY0 + cellH * j + half);
      const w = r2(Math.max(0.0, cellW - gap));
      const h = r2(Math.max(0.0, cellH - gap));
      const v = grid.cells.get(at(i, j));
      const xKey = grid.xKeys[i]!;
      const rowKey = grid.rowKeys[j]!;
      if (grid.withheld.has(at(i, j))) {
        // Phase 2810 (D38) — a WITHHELD cell: the withheld placeholder fitted to
        // the cell, with the cell's own mark and a readout that carries no number.
        cells.push(
          rectangle(
            x,
            y,
            w,
            h,
            undefined,
            withheldTip(
              rowKey,
              xKey,
              withMark(grid.valueField, heatmapCellKey(xKey, rowKey), withheldStyle()),
            ),
          ),
        );
      } else if (v !== undefined) {
        cells.push(
          rectangle(
            x,
            y,
            w,
            h,
            undefined,
            withTip(
              rowKey +
                TIP_SEPARATOR +
                xKey +
                TIP_SEPARATOR +
                formatValue(spec.valueFormat, 1.0, false, v, v),
              withFact(
                grid.facts.get(at(i, j)),
                withMark(grid.valueField, heatmapCellKey(xKey, rowKey), styleFill(fillOf(v))),
              ),
            ),
          ),
        );
      } else {
        cells.push(rectangle(x, y, w, h, undefined, absentStyle));
      }
    }

  // ── The value written on each present cell (`dataLabels: 'Ends'`) ──
  const cellLabels: Shape[] = [];
  if (spec.dataLabels === 'Ends') {
    const labelStyle: DrawStyle = {
      ...styleFill(RAMP_LABEL_INK),
      textAnchor: 'Middle',
      fontSize: DATA_LABEL_FONT_SIZE,
      emphasis: 'Normal',
      fontFamily: CHART_FONT,
    };
    const room = 2.0 * DATA_LABEL_PADDING;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < m; j++) {
        const v = grid.cells.get(at(i, j));
        if (v === undefined) continue;
        const text = valueText(v);
        if (
          textFitsBox(
            DATA_LABEL_FONT_SIZE,
            TEXT_LINE_HEIGHT_FACTOR,
            cellW - gap - room,
            cellH - gap - room,
            text,
          )
        )
          cellLabels.push(
            label(
              r2(centreX(i)),
              r2(centreY(j) + TICK_LABEL_BASELINE_DY),
              literal(text),
              labelStyle,
            ),
          );
      }
  }

  // ── Row + column labels ──
  const chromeLabel = (anchor: TextAnchor): DrawStyle =>
    textStyle(LABEL_OPACITY, anchor, tickSize, 'Normal');
  const rowLabelShapes = rowLabels.map((text, j) =>
    label(
      r2(plotX0 - TICK_LABEL_GAP),
      r2(centreY(j) + TICK_LABEL_BASELINE_DY),
      literal(text),
      chromeLabel('End'),
    ),
  );
  const columnLabels = grid.xKeys.map((key) => truncateToWidth(tickSize, cellW, key));
  const columnLabelShapes = columnLabels.map((text, i) =>
    label(
      r2(centreX(i)),
      r2(plotY1 + CATEGORY_LABEL_OFFSET_Y),
      literal(text),
      chromeLabel('Middle'),
    ),
  );

  // ── Axis titles (the shared rules: x centred below, y rotated left) ──
  const axisTitles: Shape[] = [];
  if (xTitle !== undefined)
    axisTitles.push(
      label(
        r2((plotX0 + plotX1) / 2.0),
        r2(H - AXIS_TITLE_BOTTOM_OFFSET),
        boundText(tickSize, plotW, xTitle),
        textStyle(undefined, 'Middle', tickSize, 'Normal'),
      ),
    );
  if (yTitle !== undefined)
    axisTitles.push(
      label(
        r2(Y_AXIS_TITLE_OFFSET_X),
        r2((plotY0 + plotY1) / 2.0),
        boundText(tickSize, plotH, yTitle),
        {
          ...textStyle(undefined, 'Middle', tickSize, 'Normal'),
          rotation: r2(-Y_AXIS_TITLE_DEGREES),
        },
      ),
    );

  // ── The legend ramp: one swatch per stop, the highest bin on top ──
  const legend =
    showLegend && scale.ramp.length > 0
      ? rampColumn(scale, valueText, keys, plotX1, plotY0, plotY1)
      : [];

  const { titleShapes, subtitleShapes } = titleBlock(spec.title, spec.subtitle, plotX0, plotX1);

  // ── The accessible summary ──
  const name = (s: string): string => clampText(SUMMARY_MAX_NAME_CHARS, s);
  const absent = n * m - grid.cells.size - grid.withheld.size;
  const clauses = [
    `${summaryKindWords('Heatmap', false, [])} of ${name(grid.valueField)} by ${name(spec.xField)} and ${name(grid.rowField)}`,
    `${n} columns by ${m} rows`,
    values.length === 0
      ? 'no values'
      : `values from ${valueText(values.reduce((a, b) => Math.min(a, b)))} to ${valueText(values.reduce((a, b) => Math.max(a, b)))}`,
    ...(absent > 0 ? [`${absent} cells empty`] : []),
    ...withheldClause(grid.withheld.size),
  ];

  return {
    drawing: onCanvas(spec.title, summaryOf(clauses), [
      ...cells,
      ...cellLabels,
      ...rowLabelShapes,
      ...columnLabelShapes,
      ...axisTitles,
      ...legend,
      ...titleShapes,
      ...subtitleShapes,
    ]),
    readout: () => undefined,
    measure: () => ({
      xLabelDegrees: n === 0 ? undefined : 0.0,
      xLabelStride: Math.min(1, n),
      truncatedCategoryLabels:
        truncatedCount(grid.xKeys, columnLabels) + truncatedCount(grid.rowKeys, rowLabels),
      truncatedTickLabels: 0,
      truncatedLegendLabels: 0,
      suppressedDataLabels: spec.dataLabels === 'Ends' ? values.length - cellLabels.length : 0,
      suppressedAnnotationLabels: 0,
      legendPlacement: legend.length > 0 ? 'Right' : 'None',
      legendBandOverflow: undefined,
      hiddenLegendEntries: 0,
      unplacedSeriesLabels: 0,
      plotUnits: plotUnitsOf(plotW, plotH),
      unmatchedRows: 0,
      scatterMarks: 0,
      scatterCells: 0,
    }),
  };
};
