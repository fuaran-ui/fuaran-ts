// ============================================================================
//  The data-table alternative (Phase 2804) — the TypeScript twin of the
//  reference host's `Charts.tableModel` (Phase 2776).
//
//  A lowered chart is an image to assistive technology: `role="img"` with a
//  title and a summary of at most 320 characters. The summary is not the data.
//  This is the data: beside the drawing, the lowering yields the values its
//  marks were drawn from as a table, and both renderers offer it behind a
//  "View as table" disclosure the drawing names in `aria-details`.
//
//  WHAT A TABLE HOLDS — a lowering rule, pinned for every host by the corpus's
//  `chart-lowering/table-model/` goldens:
//
//   * THE CAPTION is the chart's `title`, carried unresolved; a chart with no
//     title gets a `Literal` minted from its kind, "Bar chart data".
//   * THE COLUMNS are the fields the marks read, under their declared names:
//     the x field, then each series in order, then the interval's low and high
//     ends, the size and the path order when the kind reads them. A heatmap's
//     are its x field, its row field and its value field. A field that orders
//     or withholds rows is not plotted, so it is not a column.
//   * THE ROWS are the rows the chart plotted, in the order the marks were
//     drawn (after `sortBy`); a heatmap's are one per cell, the first row of an
//     (x, row) pair, in data order.
//   * A CELL is the value's exact readout through the declared `valueFormat`
//     (the hover tip's text), the x cell as the category axis projected it, a
//     size or a path order as a plain number, a withheld value as "withheld"
//     and a missing one as an empty cell. Never a zero for a value that is not
//     there.
//   * THE COST CAPS APPLY, as the reference host's admission applies them: a
//     chart of too many rows or series offers no table, nor does a chart with no
//     rows; a chart refused for what its rows hold still does (Phase 3130); and
//     a table longer than {@link TABLE_ROW_LIMIT} holds its first that many rows
//     and says how many there were (`rowCount`).
// ============================================================================

import type { DrawingSpec, Format, TextSource } from '@fuaran-ui/schema';
import {
  chartDrawsMarks,
  chartEndsOnTime,
  chartMarkNames,
  chartMarkValues,
} from '@fuaran-ui/schema';

import { at, heatmapGrid } from './heatmap.js';
import { MAX_POINTS } from './admission.js';
import type { Lowering } from './diagnostics.js';
import type { ChartReadout, ChartView, HeldValue } from './exploration.js';
import { WHOLE_VIEW } from './exploration.js';
import { movedCells, movedRows, rowsNamed } from './handles.js';
import { MAX_DERIVED_SERIES, loweringOf } from './lower.js';
import { exactValueText } from './numberFormat.js';
import { literal } from './shapes.js';
import type { PlottedSeries } from './series.js';
import { normalizedApplies, plottedSeries, settledSpec } from './series.js';
import type { ChartLowerSpec, ChartLowerStyle, ChartRow } from './spec.js';
import {
  WITHHELD_WORD,
  derivesSeries,
  facetApplies,
  isWithheldRow,
  presentValueOf,
  scatterChannel,
  seriesFieldsOf,
  sortedRows,
  stringOf,
} from './spec.js';
import { summaryKindWords } from './summary.js';

/** A chart's data table: what the renderers draw behind the disclosure. */
export interface ChartTable {
  /** The chart's `title`, unresolved, or a `Literal` minted from its kind. */
  readonly caption: TextSource;
  /** One header per plotted field, in the name the chart gives it: a series stated
   * with a label, a role or a right axis (Phase 3126) says so here; anything else is
   * the field's declared name. */
  readonly columns: readonly string[];
  /** The field each of `columns` is read from, index-aligned: a row's own column
   * name, which is what a file of the data is headed by. */
  readonly fields: readonly string[];
  /** One row per plotted row, in draw order; at most {@link TABLE_ROW_LIMIT}. */
  readonly rows: readonly (readonly string[])[];
  /** How many rows the chart plotted — more than `rows` holds past the limit. */
  readonly rowCount: number;
}

/** The most rows a chart's data table holds: the bound grid's limit, so the two
 * tables a reader meets are cut at the same place. */
export const TABLE_ROW_LIMIT = 1000;

/** A value cell: "withheld", the hover tip's exact readout (unscaled, at the
 * datum's own precision), or empty when the value is missing. */
const tableCell = (
  fmt: Format | undefined,
  withheld: boolean,
  value: number | undefined,
): string => (withheld ? WITHHELD_WORD : value !== undefined ? exactValueText(fmt, value) : '');

const tableCaption = (
  spec: ChartLowerSpec,
  normalized: boolean,
  plotted: readonly PlottedSeries[],
): TextSource => spec.title ?? literal(`${summaryKindWords(spec.kind, normalized, plotted)} data`);

/** A field, its cell, and its header where that is not the field's name. */
type Column = readonly [string, (r: ChartRow, i: number) => string, string?];

/** The table of a series chart (every kind but `Heatmap`), over admitted rows in drawing
 * order, with the values a reader `held` in place of the cells they moved (Phase 3129). */
const seriesTable = (
  spec: ChartLowerSpec,
  sorted: readonly ChartRow[],
  named: readonly number[],
  held: readonly HeldValue[],
): ChartTable => {
  const plotted = plottedSeries(spec);
  const moved = movedCells(spec, sorted, named, plotted, held);
  const rows = movedRows(sorted, plotted, moved);
  // Phase 3126 — each series' values are the rows' own (never a share of a total) in
  // its own axis's format.
  const formatOf = (s: PlottedSeries): Format | undefined =>
    s.secondary ? spec.y2Format : spec.valueFormat;
  const withheld = rows.map((r) => isWithheldRow(spec.withheldField, r));
  // A withheld row reads no value: its interval and size are withheld with it.
  const read = (field: string, r: ChartRow, i: number): number | undefined =>
    withheld[i] ? undefined : presentValueOf(r, field);

  const series: Column[] = plotted.map(
    (s): Column => [
      s.field,
      (r, i) => tableCell(formatOf(s), withheld[i]!, read(s.field, r, i)),
      s.words,
    ],
  );
  // The interval's ends, normalised low to high as the marks draw them, and
  // empty where either end is missing.
  const interval: Column[] = plotted.flatMap((s, j): Column[] => {
    const iv = s.interval;
    if (iv === undefined) return [];
    const fmt = formatOf(s);
    const ends = (r: ChartRow, i: number): readonly [number, number] | undefined => {
      const lo = read(iv.low, r, i);
      const hi = read(iv.high, r, i);
      return lo !== undefined &&
        hi !== undefined &&
        !moved.some((cell) => cell.series === j && cell.row === i)
        ? [Math.min(lo, hi), Math.max(lo, hi)]
        : undefined;
    };
    return [
      [iv.low, (r, i) => tableCell(fmt, withheld[i]!, ends(r, i)?.[0])],
      [iv.high, (r, i) => tableCell(fmt, withheld[i]!, ends(r, i)?.[1])],
    ];
  });
  // A size is read where it is present and not negative, as the marks read it.
  const sizeField = scatterChannel(spec, spec.sizeField);
  const size: Column[] =
    sizeField === undefined
      ? []
      : [
          [
            sizeField,
            (r, i) => {
              const v = read(sizeField, r, i);
              return tableCell(
                undefined,
                withheld[i]!,
                v !== undefined && v >= 0.0 ? v : undefined,
              );
            },
          ],
        ];
  // The path order is a position, read off a withheld row too.
  const pathField = scatterChannel(spec, spec.pathField);
  const path: Column[] =
    pathField === undefined
      ? []
      : [[pathField, (r) => tableCell(undefined, false, presentValueOf(r, pathField))]];

  // Phase 2843 (D86) — a faceted chart's facet column follows the x column: it
  // says which panel each row was drawn in.
  const facetField = facetApplies(spec);
  const facet: Column[] =
    facetField === undefined ? [] : [[facetField, (r) => stringOf(r, facetField)]];

  // A histogram's row is a bin, so both its bounds lead (Phase 3127).
  const { binEndField } = spec;
  const binEnd: Column[] =
    binEndField === undefined ? [] : [[binEndField, (r) => stringOf(r, binEndField)]];

  const columns: Column[] = [
    [spec.xField, (r) => stringOf(r, spec.xField)],
    ...binEnd,
    ...facet,
    ...series,
    ...interval,
    ...size,
    ...path,
  ];
  return {
    caption: tableCaption(spec, normalizedApplies(spec, plotted), plotted),
    columns: columns.map(([field, , header]) => header ?? field),
    fields: columns.map(([field]) => field),
    rows: rows.slice(0, TABLE_ROW_LIMIT).map((r, i) => columns.map(([, cell]) => cell(r, i))),
    rowCount: rows.length,
  };
};

/** The table of a heatmap: one row per drawn cell, in data order. */
const heatmapTable = (spec: ChartLowerSpec, rows: readonly ChartRow[]): ChartTable => {
  const grid = heatmapGrid(spec, rows);
  const xIndex = new Map(grid.xKeys.map((k, i) => [k, i] as const));
  const rowIndex = new Map(grid.rowKeys.map((k, j) => [k, j] as const));
  const seen = new Set<string>();
  const cells: string[][] = [];
  for (const r of rows) {
    const x = stringOf(r, spec.xField);
    const y = stringOf(r, grid.rowField);
    const key = at(xIndex.get(x)!, rowIndex.get(y)!);
    if (seen.has(key)) continue;
    seen.add(key);
    cells.push([x, y, tableCell(spec.valueFormat, grid.withheld.has(key), grid.cells.get(key))]);
  }
  const fields = [spec.xField, grid.rowField, grid.valueField];
  return {
    caption: tableCaption(spec, false, []),
    columns: fields,
    fields,
    rows: cells.slice(0, TABLE_ROW_LIMIT),
    rowCount: cells.length,
  };
};

/** The table of a kind drawn from its marks (Phase 3130, D95): the document's own columns in
 * the order it names them, one row a row, in the order they are drawn. */
const marksTable = (spec: ChartLowerSpec, rows: readonly ChartRow[]): ChartTable => {
  const names = chartMarkNames(spec);
  const values = chartMarkValues(spec);
  /** A value: withheld with its row, and otherwise as the chart writes it. */
  const value = (r: ChartRow, field: string): string => {
    const withheld = isWithheldRow(spec.withheldField, r);
    return chartEndsOnTime(spec) && !withheld
      ? stringOf(r, field)
      : tableCell(spec.valueFormat, withheld, presentValueOf(r, field));
  };
  const fields = [...names, ...values];
  return {
    caption: tableCaption(spec, false, []),
    columns: fields,
    fields,
    rows: rows
      .slice(0, TABLE_ROW_LIMIT)
      .map((r) => [...names.map((f) => stringOf(r, f)), ...values.map((f) => value(r, f))]),
    rowCount: rows.length,
  };
};

/**
 * The data-table alternative of a chart: the values its marks are drawn from,
 * or `null` when there are none to read, because the chart has no rows or has more
 * of them, or more series, than the reference host's cost caps read. A chart that is
 * refused for what its rows hold has its table all the same (Phase 3130, D95): the
 * picture would mislead, and the values do not.
 */
export const tableModel = (spec: ChartLowerSpec, rows: readonly ChartRow[]): ChartTable | null => {
  const settled = settledSpec(spec);
  return tableWithFields(
    settled,
    spec.kind === 'Heatmap' ? [] : seriesFieldsOf(settled, rows),
    sortedRows(settled, rows),
    [],
    [],
  );
};

/** {@link tableModel} of a chart whose series `fields` are already read and whose rows are in
 * drawing order, with the values `held` on the rows its handles name (`rowsNamed`). */
const tableWithFields = (
  spec: ChartLowerSpec,
  fields: readonly string[],
  rows: readonly ChartRow[],
  named: readonly number[],
  held: readonly HeldValue[],
): ChartTable | null => {
  if (rows.length === 0 || rows.length > MAX_POINTS) return null;
  if (spec.kind === 'Heatmap') return heatmapTable(spec, rows);
  if (chartDrawsMarks(spec.kind)) return marksTable(spec, rows);
  if (fields.length > MAX_DERIVED_SERIES) return null;
  return seriesTable({ ...spec, yFields: [...fields] }, rows, named, held);
};

// ─── One reading per chart (Phase 3059) ──────────────────────────────────────

/** A chart read ONCE: what a renderer draws, tabulates and exports from it, each
 * the value {@link lower}, {@link tableModel} and {@link sortedRows} give over the
 * same spec and rows. The series are read and the rows put in drawing order once;
 * each style's drawing and the table are computed on first ask and kept. */
export interface StagedChart {
  /** The drawing under `style` in a reader's `view` (Phase 3128, D92): the whole chart,
   * `lower(spec, rows, style)`, or its muted series left out and its x axis drawn over
   * the window, by the same lowering. */
  readonly lower: (style?: ChartLowerStyle, view?: ChartView) => DrawingSpec;
  /** What a client steps through on that drawing: `undefined` for a chart the caps
   * refuse, and for one with neither an x axis nor series to mute. */
  readonly readout: (style?: ChartLowerStyle, view?: ChartView) => ChartReadout | undefined;
  /** The data table, `tableModel(spec, rows)`, with the values a `view` holds in place of the
   * cells they moved (Phase 3129, D94). */
  readonly tableModel: (view?: ChartView) => ChartTable | null;
  /** The rows in drawing order, an export's records, `sortedRows(spec, rows)`, with the
   * values a `view` holds in them. */
  readonly sortedRows: (view?: ChartView) => readonly ChartRow[];
}

const sameHeld = (a: readonly HeldValue[] = [], b: readonly HeldValue[] = []): boolean =>
  a.length === b.length && a.every(([i, v], k) => i === b[k]![0] && v === b[k]![1]);

const sameView = (a: ChartView, b: ChartView): boolean =>
  a.muted.length === b.muted.length &&
  a.muted.every((j, k) => j === b.muted[k]) &&
  a.window?.from === b.window?.from &&
  a.window?.to === b.window?.to &&
  sameHeld(a.held, b.held);

/** Read a chart once ({@link StagedChart}). Nothing is read until it is asked. */
export const stage = (declared: ChartLowerSpec, rows: readonly ChartRow[]): StagedChart => {
  const spec = settledSpec(declared);
  let read:
    | { fields: readonly string[]; sorted: readonly ChartRow[]; named: readonly number[] }
    | undefined;
  const reading = () => {
    if (read === undefined) {
      const sorted = sortedRows(spec, rows);
      const fields = spec.kind === 'Heatmap' ? [] : seriesFieldsOf(spec, rows);
      read = { fields, sorted, named: rowsNamed(spec, rows, sorted) };
    }
    return read;
  };
  const whole = new Map<ChartLowerStyle | undefined, Lowering>();
  // The whole chart is kept for good, and of the views a reader moves through only the
  // last few (Phase 3128).
  let views: (readonly [ChartLowerStyle | undefined, ChartView, Lowering])[] = [];
  const loweredIn = (style: ChartLowerStyle | undefined, view: ChartView): Lowering => {
    const isWhole = sameView(view, WHOLE_VIEW);
    const held = isWhole
      ? whole.get(style)
      : views.find(([s, v]) => s === style && sameView(v, view))?.[2];
    if (held !== undefined) return held;
    // The rows go as they came: the lowering orders them, and a refusal names the first
    // in the source's order.
    const fields = derivesSeries(spec) ? reading().fields : undefined;
    const lowered = loweringOf(spec, fields, rows, style, view);
    if (isWhole) whole.set(style, lowered);
    else views = [[style, view, lowered] as const, ...views].slice(0, 4);
    return lowered;
  };
  const readouts = new WeakMap<Lowering, { readonly value: ChartReadout | undefined }>();
  let table: { held: readonly HeldValue[]; value: ChartTable | null } | undefined;
  return {
    lower: (style, view = WHOLE_VIEW) => loweredIn(style, view).drawing,
    readout: (style, view = WHOLE_VIEW) => {
      const lowered = loweredIn(style, view);
      let held = readouts.get(lowered);
      if (held === undefined) {
        held = { value: 'refusal' in lowered ? undefined : lowered.readout() };
        readouts.set(lowered, held);
      }
      return held.value;
    },
    tableModel: ({ held = [] } = WHOLE_VIEW) => {
      if (table === undefined || !sameHeld(table.held, held))
        table = {
          held,
          value: tableWithFields(spec, reading().fields, reading().sorted, reading().named, held),
        };
      return table.value;
    },
    sortedRows: ({ held = [] } = WHOLE_VIEW) => {
      const { fields, sorted, named } = reading();
      if (held.length === 0 || spec.kind === 'Heatmap') return sorted;
      const settled = { ...spec, yFields: [...fields] };
      const plotted = plottedSeries(settled);
      return movedRows(sorted, plotted, movedCells(settled, sorted, named, plotted, held));
    },
  };
};
