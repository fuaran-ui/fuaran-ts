// @fuaran-ui/charts — the values a reader drags on a chart (Phase 3129, D94, WIRE_FORMAT
// §3.6.50): each handle found on the data it moves, the rows with what a reader holds in
// them, and the drawing's own handles, which carry the scale of the axis they move along.

import {
  chartHandleEnds,
  chartHandleKind,
  chartHandleProblem,
  chartHasTimeAxis,
  chartTimePlace,
  dayHeldText,
  instantHeldText,
} from '@fuaran-ui/schema';
import type {
  ChartAnnotation,
  ChartHandle,
  DrawingHandle,
  DrawingScale,
  DrawingScaleKind,
} from '@fuaran-ui/schema';

import type { HeldValue } from './exploration.js';
import type { PlottedSeries } from './series.js';
import type { ChartLowerSpec, ChartRow } from './spec.js';
import { isWithheldRow, presentValueOf, stringOf } from './spec.js';

/** A chart's handle found on the data it moves. */
export interface DrawnHandle {
  /** Its place in the chart's `handles`. */
  readonly index: number;
  readonly handle: ChartHandle;
  /** The series and the row of the value it moves; absent for a line of its own. */
  readonly point: readonly [number, number] | undefined;
  /** Its two ends, where it rests between them and where it is now, in its axis's own
   * units. */
  readonly ends: readonly [number, number];
  readonly rest: number;
  readonly now: number;
}

/** A plotted cell a reader has moved. */
export interface MovedCell {
  readonly series: number;
  readonly row: number;
  readonly value: number;
}

/** The handles a chart can draw, by their place in its list. */
const drawable = (spec: ChartLowerSpec): (readonly [number, ChartHandle])[] =>
  (spec.handles ?? []).flatMap((handle, i) =>
    chartHandleProblem(spec, i) === undefined ? [[i, handle] as const] : [],
  );

const heldAt = (held: readonly HeldValue[], index: number): number | undefined =>
  held.find(([i]) => i === index)?.[1];

/** The row a handle names by its x cell: the same text, or on a time axis the same place
 * on it. Of several it is the FIRST in the order the data gives them, which is the row a
 * click on the mark gives, so the drawing, the table, the exported file and a click all move
 * the same one, whatever order the chart draws them in. */
const rowAt = (spec: ChartLowerSpec, rows: readonly ChartRow[], x: string): number => {
  const place = chartHasTimeAxis(spec) ? chartTimePlace(spec, x) : undefined;
  return rows.findIndex((r) => {
    const cell = stringOf(r, spec.xField);
    return place === undefined ? cell === x : chartTimePlace(spec, cell) === place;
  });
};

/** The place, among the `drawn` rows, of the one each of a chart's handles moves a value of:
 * one entry a handle, and -1 for a line of its own and for an x no row has. */
export const rowsNamed = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  drawn: readonly ChartRow[],
): readonly number[] =>
  (spec.handles ?? []).map(({ moves }) => {
    const at = moves.kind === 'Point' ? rowAt(spec, rows, moves.x) : -1;
    return at < 0 ? -1 : drawn.indexOf(rows[at]!);
  });

/** The value a handle's point moves: its series, its row and the value, where the row has
 * one that is drawn. */
const pointOf = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  row: number,
  plotted: readonly PlottedSeries[],
  { moves }: ChartHandle,
): MovedCell | undefined => {
  if (moves.kind !== 'Point') return undefined;
  const series = plotted.findIndex((s) => s.field === moves.series);
  if (series < 0 || row < 0 || isWithheldRow(spec.withheldField, rows[row]!)) return undefined;
  const value = presentValueOf(rows[row]!, moves.series);
  return value === undefined ? undefined : { series, row, value };
};

/** The handles on values the chart draws, at rest, each on the row it names ({@link
 * rowsNamed}). A row the data has not got, and one that
 * is missing, withheld or muted, has none, and widens nothing. */
export const drawnHandles = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  named: readonly number[],
  plotted: readonly PlottedSeries[],
  muted: readonly boolean[],
): readonly DrawnHandle[] =>
  drawable(spec).flatMap(([index, handle]) => {
    const ends = chartHandleEnds(spec, handle);
    const { moves } = handle;
    const cell = pointOf(spec, rows, named[index]!, plotted, handle);
    const at =
      moves.kind === 'Point'
        ? cell === undefined || muted[cell.series]
          ? undefined
          : cell.value
        : moves.kind === 'EventMarker'
          ? chartTimePlace(spec, moves.at)
          : moves.value;
    if (at === undefined) return [];
    const rest = Math.min(ends[1], Math.max(ends[0], at));
    return [
      { index, handle, point: cell && ([cell.series, cell.row] as const), ends, rest, now: rest },
    ];
  });

/** A chart's handles that move a line of their own, each with its place in the list. */
export const lineHandles = (spec: ChartLowerSpec): readonly (readonly [number, ChartHandle])[] =>
  drawable(spec).filter(([, { moves }]) => moves.kind !== 'Point');

/** A chart's handles that move a line of their own, as the annotations that draw it, each at
 * the value held or at rest. The line then has every rule an annotation has: its place on
 * the axis, its label and its words in the summary. */
export const withHandleLines = (
  spec: ChartLowerSpec,
  held: readonly HeldValue[],
): ChartLowerSpec => {
  const lines = lineHandles(spec).flatMap(([i, handle]): ChartAnnotation[] => {
    const { label, moves } = handle;
    const now = heldAt(held, i);
    if (moves.kind === 'Point') return [];
    if (moves.kind !== 'EventMarker')
      return [{ kind: moves.kind, value: now ?? moves.value, label }];
    const kind = chartHandleKind(spec, handle);
    const iso =
      now === undefined
        ? moves.at
        : kind.kind === 'Instant'
          ? instantHeldText(kind.zoned, now)
          : dayHeldText(now);
    return [{ kind: 'EventMarker', at: { kind: 'Date', iso }, label }];
  });
  return lines.length === 0
    ? spec
    : { ...spec, annotations: [...(spec.annotations ?? []), ...lines] };
};

/** The plotted cells a reader has moved, among rows in drawing order, each on the row its
 * handle names ({@link rowsNamed}). */
export const movedCells = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  named: readonly number[],
  plotted: readonly PlottedSeries[],
  held: readonly HeldValue[],
): readonly MovedCell[] =>
  held.length === 0
    ? []
    : drawable(spec).flatMap(([i, handle]) => {
        const value = heldAt(held, i);
        const cell =
          value === undefined ? undefined : pointOf(spec, rows, named[i]!, plotted, handle);
        return cell === undefined ? [] : [{ ...cell, value: value! }];
      });

/** The rows with the values a reader holds in the cells they moved, in the order their own
 * values gave them. An interval's ends go with the value they were measured about, unless a
 * series draws them. */
export const movedRows = (
  rows: readonly ChartRow[],
  plotted: readonly PlottedSeries[],
  moved: readonly MovedCell[],
): readonly ChartRow[] => {
  if (moved.length === 0) return rows;
  const out = [...rows];
  for (const { series, row, value } of moved) {
    const { field, interval } = plotted[series]!;
    const cells: Record<string, unknown> = { ...out[row]!, [field]: value };
    for (const end of interval === undefined ? [] : [interval.low, interval.high])
      if (plotted.every((s) => s.field !== end)) delete cells[end];
    out[row] = cells;
  }
  return out;
};

/** A chart's source rows with the values its handles hold in the cells they move, so that
 * the row a click publishes is the one that was drawn. */
export const heldInRows = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  held: readonly HeldValue[],
): readonly ChartRow[] => {
  const moves = drawable(spec).flatMap(([i, handle]) => {
    const value = heldAt(held, i);
    if (value === undefined || handle.moves.kind !== 'Point') return [];
    const row = rowAt(spec, rows, handle.moves.x);
    const { series } = handle.moves;
    return row < 0 || presentValueOf(rows[row]!, series) === undefined
      ? []
      : [[row, series, value] as const];
  });
  if (moves.length === 0) return rows;
  const out = [...rows];
  for (const [row, field, value] of moves) out[row] = { ...out[row]!, [field]: value };
  return out;
};

/** How near a pointer must be to a chart's handle: a target of 24 units across, which the
 * client never lets fall below 24 CSS pixels. */
const HANDLE_HIT_RADIUS = 12.0;

/** What a chart's handles stand on: the scale of the value axis a series is read against,
 * left or right, or of the continuous x axis; whether the value axis runs across the drawing;
 * and where a line, a marker or a point stands on the axis it does not move along. */
export interface HandleFrame {
  readonly alongValues: (secondary: boolean, kind: DrawingScaleKind) => DrawingScale;
  readonly alongX: (kind: DrawingScaleKind) => DrawingScale;
  readonly horizontal: boolean;
  readonly across: (handle: DrawnHandle) => number;
}

/** A chart's handles as a drawing's own: each stands where the value it moves is drawn, so a
 * client turns a place into a value by the arithmetic that placed the marks. */
export const drawingHandles = (
  spec: ChartLowerSpec,
  plotted: readonly PlottedSeries[],
  drawn: readonly DrawnHandle[],
  frame: HandleFrame,
): readonly DrawingHandle[] =>
  drawn.map((h): DrawingHandle => {
    const { index, handle, point, ends, rest } = h;
    const { label, moves, stateKey, step } = handle;
    const kind = chartHandleKind(spec, handle);
    const lineOnX = moves.kind === 'ReferenceLineX' || moves.kind === 'EventMarker';
    const onX = lineOnX || frame.horizontal;
    const scale = lineOnX
      ? frame.alongX(kind)
      : frame.alongValues(point !== undefined && plotted[point[0]]!.secondary, kind);
    const across = frame.across(h);
    return {
      id: `handle-${index}`,
      label,
      hitRadius: HANDLE_HIT_RADIUS,
      ...(step === undefined ? {} : { step: kind.kind === 'Instant' ? step * 1000.0 : step }),
      ...(onX
        ? { x: rest, xBounds: ends, xScale: scale, xStateKey: stateKey, y: across }
        : { x: across, y: rest, yBounds: ends, yScale: scale, yStateKey: stateKey }),
    };
  });
