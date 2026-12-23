// @fuaran-ui/charts — what a reader steps through on a drawn chart (Phase 3128, D92).
//
// The twin of the reference host's `Fuaran.UI.ChartExploration`: the readout a
// lowering publishes beside its drawing, the views a reader takes of a chart, the
// state a window is held in, and every step a pointer or a key makes over the stops.
// Nothing here touches a page. `chart-lowering/exploration/` pins it across hosts.

import type {
  ChartHandleMembers,
  ChartKind,
  CurveCommand,
  DrawPoint,
  JsonValue,
  Shape,
} from '@fuaran-ui/schema';
import {
  CHART_WINDOW_MEMBER,
  chartHandleEnds,
  chartHandleKind,
  chartHasNumberAxis,
  scaleOfHeld,
} from '@fuaran-ui/schema';

import type { Ring } from './geometry.js';
import { insideRings, ribbonAt, ringDistance } from './geometry.js';
import { r2 } from './layout.js';
import type { ChartLowerSpec } from './spec.js';
import { summaryKindWords } from './summary.js';

/** One end of a window, as the data holds it: a number, or a category's or an
 * instant's own text. */
export type ChartStop = number | string;

/** A stretch of a chart's x axis, both ends inside it. */
export interface ChartWindow {
  readonly from: ChartStop;
  readonly to: ChartStop;
}

/** The value a chart's handle holds, by its place in the chart's `handles` and in its
 * axis's own units (Phase 3129, D94). */
export type HeldValue = readonly [number, number];

/** What a reader has done to a chart: the series muted, by their place in the
 * chart's own order, the stretch of the x axis it is drawn over, and the values its
 * handles hold. */
export interface ChartView {
  readonly muted: readonly number[];
  readonly window?: ChartWindow | undefined;
  readonly held?: readonly HeldValue[] | undefined;
}

/** The chart as its author stated it. */
export const WHOLE_VIEW: ChartView = { muted: [] };

/** A stretch by the places of its first and last member. */
export type Span = readonly [number, number];

/** One series' value at one stop. */
export interface ChartReadoutEntry {
  /** The series' place in the chart's own order. */
  readonly series: number;
  /** The row's place in drawing order. */
  readonly row: number;
  /** The identity of the datum's mark (`data-fuaran-mark`). */
  readonly markId: string;
  readonly state: 'released' | 'missing' | 'withheld';
  /** Where the value is drawn, and the value: only where it is released. */
  readonly y?: number;
  readonly value?: number;
  /** The value as the tooltip writes it, or why there is none. */
  readonly words: string;
}

/** One place along the x axis that holds a row. */
export interface ChartReadoutStop {
  /** Its place in the drawing. */
  readonly at: number;
  /** Where it begins and ends along the axis, in the axis's own units: equal, except
   * for a histogram's bin. */
  readonly place: number;
  readonly endPlace: number;
  readonly words: string;
  readonly from: ChartStop;
  readonly to: ChartStop;
  /** The rows here: more than one where a scatter's points share an x. */
  readonly rows: readonly number[];
}

export interface ChartReadoutSeries {
  readonly field: string;
  readonly name: string;
  readonly colour: string;
  readonly shown: boolean;
}

/** Where a series is named, in the drawing's units. */
export interface ChartLegendBox {
  readonly series: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A mark that is read alone, in a chart whose marks stand on no axis a reader steps along
 * (Phase 3130, D95): a box, a span, a tile, a node, a ribbon or a region of a map. */
export interface ChartReadoutMark {
  /** Its identity (`data-fuaran-mark`). */
  readonly markId: string;
  readonly title: string;
  /** Its values, each under its column's name, or under none. */
  readonly lines: readonly (readonly [string, string])[];
  readonly state: 'released' | 'missing' | 'withheld';
  /** Its box, in the drawing's units. */
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  /** Where a flow's ribbon runs within that box: its upper edge's height at either side,
   * and how thick it is throughout. */
  readonly ribbon?: {
    readonly fromY: number;
    readonly intoY: number;
    readonly thickness: number;
  };
  /** The part of the box it fills, where that is a region of a map (Phase 3131, D96). */
  readonly rings?: readonly Ring[];
}

/** What a client reads a lowered chart by. */
export interface ChartReadout {
  /** The plot's box, in the drawing's units. */
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly axis: 'category' | 'number' | 'time';
  /** How wide a stop is: a category's band or a bin's; 0 for a point. */
  readonly band: number;
  /** The stops inside the window, left to right. Empty on a chart that has no x axis
   * to step along. */
  readonly stops: readonly ChartReadoutStop[];
  /** The marks a reader steps through where there is no stop to: in reading order. */
  readonly marks: readonly ChartReadoutMark[];
  readonly series: readonly ChartReadoutSeries[];
  readonly legend: readonly ChartLegendBox[];
  /** The values are shares of what is shown. */
  readonly shares: boolean;
  /** The chart is points in a plane, so a span may bound both axes. */
  readonly planar: boolean;
  /** The window the axis was drawn over, in its own units; absent is the whole. */
  readonly window: Span | undefined;
  /** The values at a stop: the shown series, in the legend's order. */
  readonly entries: (stop: number) => readonly ChartReadoutEntry[];
  /** Where an end of a window falls along the axis; `undefined` where it does not. */
  readonly placeOf: (stop: ChartStop) => number | undefined;
  /** A place along the axis, and a value of the left axis, in the drawing. */
  readonly xAt: (place: number) => number;
  readonly yAt: (value: number) => number;
  /** A value of the left axis as every readout writes it. */
  readonly valueWords: (value: number) => string;
  /** Phase 3129 (D94) — a value of the axis the chart's nth handle moves along, as that axis
   * writes one. */
  readonly handleWords: (index: number, value: number) => string;
}

/** The readout of a chart that is read by its marks, or by its legend alone. */
export const stoplessReadout = (
  held: Partial<Pick<ChartReadout, 'marks' | 'series' | 'legend' | 'shares'>>,
): ChartReadout => ({
  x0: 0.0,
  y0: 0.0,
  x1: 0.0,
  y1: 0.0,
  axis: 'category',
  band: 0.0,
  stops: [],
  marks: [],
  series: [],
  legend: [],
  shares: false,
  planar: false,
  window: undefined,
  entries: () => [],
  placeOf: () => undefined,
  xAt: (place) => place,
  yAt: (value) => value,
  valueWords: String,
  handleWords: (_, value) => String(value),
  ...held,
});

// ── Marks ────────────────────────────────────────────────────────────────────

/** How far from a mark a pointer still finds it, in the drawing's units. */
const MARK_REACH = 8.0;

/** How far a point is from a mark: 0 inside it. */
const distanceTo = (x: number, y: number, mark: ChartReadoutMark): number => {
  const away = (at: number, lo: number, hi: number): number => Math.max(0.0, lo - at, at - hi);
  const { x0, x1, ribbon, rings } = mark;
  const across = away(x, x0, x1);
  // A region is asked for its edge only where its box is in reach.
  if (rings !== undefined && across <= MARK_REACH && away(y, mark.y0, mark.y1) <= MARK_REACH)
    return insideRings(rings, x, y) ? 0.0 : ringDistance(rings, x, y);
  let [top, bottom] = [mark.y0, mark.y1];
  if (ribbon !== undefined) {
    top = ribbonAt(x0, ribbon.fromY, x1, ribbon.intoY, Math.max(x0, Math.min(x1, x)));
    bottom = top + ribbon.thickness;
  }
  const down = away(y, top, bottom);
  return Math.sqrt(across * across + down * down);
};

/** The mark at a point: the smallest of those it is inside, for a small mark stands on a
 * larger one, else the nearest within {@link MARK_REACH}. */
const markAt = (marks: readonly ChartReadoutMark[], x: number, y: number): number | undefined => {
  let best: readonly [number, number, number] | undefined;
  for (const [i, mark] of marks.entries()) {
    const away = distanceTo(x, y, mark);
    if (away > MARK_REACH) continue;
    const size = (mark.x1 - mark.x0) * (mark.ribbon?.thickness ?? mark.y1 - mark.y0);
    if (best === undefined || away < best[0] || (away === best[0] && size < best[1]))
      best = [away, size, i];
  }
  return best?.[2];
};

/** What a key asks of a chart that is read mark by mark. */
export type ChartMarkStep =
  | { readonly kind: 'Read'; readonly mark: number }
  | { readonly kind: 'Click' }
  | { readonly kind: 'Dismiss' };

/** The step a key takes along `count` marks: they have one order, so either pair of arrows
 * walks it. */
const markStep = (
  count: number,
  at: number | undefined,
  key: string,
): ChartMarkStep | undefined => {
  if (count === 0) return undefined;
  const read = (mark: number): ChartMarkStep => ({ kind: 'Read', mark });
  const along = (by: number): ChartMarkStep =>
    read(at === undefined ? (by > 0 ? 0 : count - 1) : Math.max(0, Math.min(count - 1, at + by)));
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return along(1);
    case 'ArrowLeft':
    case 'ArrowUp':
      return along(-1);
    case 'Home':
      return read(0);
    case 'End':
      return read(count - 1);
    case 'Enter':
    case ' ':
      return at === undefined ? undefined : { kind: 'Click' };
    case 'Escape':
      return at === undefined ? undefined : { kind: 'Dismiss' };
    default:
      return undefined;
  }
};

/** A chart's kind in words, for one that has no title. */
const kindWords = (spec: Pick<ChartLowerSpec, 'kind'>): string =>
  summaryKindWords(spec.kind, false, []);

/** What is said when the reader steps to a mark. */
const markWords = (marks: readonly ChartReadoutMark[], at: number): string => {
  const { title, lines } = marks[at]!;
  const words = lines.map(([name, value]) => (name === '' ? value : `${name} ${value}`));
  return `${title}: ${words.join(', ')}. ${at + 1} of ${marks.length}`;
};

// ── Windows ──────────────────────────────────────────────────────────────────

/** The stretch of an axis a window names, or `undefined` for the whole of it: an end
 * that names no place, ends the wrong way round, a stretch of no length on a
 * continuous axis, and one that holds no stop. */
export const resolveWindow = (
  continuous: boolean,
  placeOf: (stop: ChartStop) => number | undefined,
  stops: readonly Span[],
  window: ChartWindow,
): Span | undefined => {
  const lo = placeOf(window.from);
  const hi = placeOf(window.to);
  return lo !== undefined &&
    hi !== undefined &&
    (lo < hi || (lo === hi && !continuous)) &&
    stops.some(([from, till]) => from >= lo && till <= hi)
    ? [lo, hi]
    : undefined;
};

const stopOfJson = (value: unknown): ChartStop | undefined =>
  (typeof value === 'string' && value !== '') ||
  (typeof value === 'number' && Number.isFinite(value))
    ? value
    : undefined;

/** Two members of the object held under a key, or `undefined` where either is absent or
 * is not a value an axis is written in. */
const endsOf = (
  held: unknown,
  [first, last]: readonly [string, string],
): readonly [ChartStop, ChartStop] | undefined => {
  if (typeof held !== 'object' || held === null || Array.isArray(held)) return undefined;
  const at = (member: string): ChartStop | undefined =>
    Object.hasOwn(held, member)
      ? stopOfJson((held as Readonly<Record<string, unknown>>)[member])
      : undefined;
  const from = at(first);
  const to = at(last);
  return from === undefined || to === undefined ? undefined : [from, to];
};

/** The window state holds under `key` for `spec`, or `undefined` for the whole axis. The
 * one object there is a picker's own pair (D93), so a chart and a range control may share
 * a key; what else it holds is not read. */
export const readWindow = (
  read: (key: string) => unknown,
  spec: { readonly kind: ChartKind },
  key: string,
): ChartWindow | undefined => {
  const ends = endsOf(read(key), CHART_WINDOW_MEMBER.ends(chartHasNumberAxis(spec)));
  return ends && { from: ends[0], to: ends[1] };
};

/** The value-axis half of a scatter's selection, on the same terms. */
export const readValueRange = (read: (key: string) => unknown, key: string): Span | undefined => {
  const [lo, hi] = endsOf(read(key), [CHART_WINDOW_MEMBER.yMin, CHART_WINDOW_MEMBER.yMax]) ?? [];
  return typeof lo === 'number' && typeof hi === 'number' && lo <= hi ? [lo, hi] : undefined;
};

/** The values state holds under a chart's handles (Phase 3129, D94): each at the nearer end
 * where it lies beyond one, and none where state holds nothing the axis can place, which
 * rests the handle. */
export const readHandles = (
  read: (key: string) => unknown,
  spec: ChartHandleMembers,
): readonly HeldValue[] =>
  (spec.handles ?? []).flatMap((handle, i) => {
    const [least, most] = chartHandleEnds(spec, handle);
    const held = scaleOfHeld(chartHandleKind(spec, handle), read(handle.stateKey));
    return held === undefined ? [] : [[i, Math.min(most, Math.max(least, held))] as const];
  });

/** The view every host draws first: the window state holds under the chart's
 * `viewportStateKey`, the values it holds under the handles' keys, and nothing muted. */
export const viewInState = (
  spec: ChartHandleMembers,
  read: (key: string) => unknown,
): ChartView => {
  const window =
    spec.viewportStateKey === undefined ? undefined : readWindow(read, spec, spec.viewportStateKey);
  const held = readHandles(read, spec);
  return window === undefined && held.length === 0
    ? WHOLE_VIEW
    : { muted: [], window, ...(held.length === 0 ? {} : { held }) };
};

/** The window from one stop to another. */
export const windowOf = (readout: ChartReadout, [first, last]: Span): ChartWindow => ({
  from: readout.stops[first]!.from,
  to: readout.stops[last]!.to,
});

/** The one value a span of stops is held as, and `undefined`, which removes the key, for
 * no span (D93). On a category axis the cells inside it are stated too: they are what an
 * `in` filter reads, since the order of an axis is not the order of its names. */
export const windowHeld = (
  readout: ChartReadout,
  span: Span | undefined,
  values: Span | undefined,
): JsonValue | undefined => {
  if (span === undefined) return undefined;
  const window = windowOf(readout, span);
  const [from, to] = CHART_WINDOW_MEMBER.ends(readout.axis === 'number');
  return {
    [from]: window.from,
    [to]: window.to,
    ...(readout.axis === 'category'
      ? {
          [CHART_WINDOW_MEMBER.values]: readout.stops
            .slice(span[0], span[1] + 1)
            .map((stop) => stop.from),
        }
      : {}),
    ...(readout.planar && values !== undefined
      ? { [CHART_WINDOW_MEMBER.yMin]: values[0], [CHART_WINDOW_MEMBER.yMax]: values[1] }
      : {}),
  };
};

// ── Steps over the stops ─────────────────────────────────────────────────────

/** The stop nearest an x; the earlier of two as near. */
export const nearestStop = ({ stops }: ChartReadout, x: number): number | undefined => {
  if (stops.length === 0) return undefined;
  // The first stop at or beyond `x`, by halving: a chart may hold thousands.
  let lo = 0;
  let hi = stops.length;
  while (lo < hi) {
    const middle = Math.floor((lo + hi) / 2);
    if (stops[middle]!.at < x) lo = middle + 1;
    else hi = middle;
  }
  if (lo === 0) return 0;
  if (lo === stops.length) return lo - 1;
  return x - stops[lo - 1]!.at <= stops[lo]!.at - x ? lo - 1 : lo;
};

/** The entry drawn nearest a y, or the first where none is drawn. */
export const nearestEntry = (entries: readonly ChartReadoutEntry[], y: number): number => {
  let best = 0;
  let distance = Infinity;
  entries.forEach((entry, k) => {
    if (entry.y !== undefined && Math.abs(entry.y - y) < distance) {
      best = k;
      distance = Math.abs(entry.y - y);
    }
  });
  return best;
};

const spanWhere = (
  stops: readonly ChartReadoutStop[],
  inside: (stop: ChartReadoutStop) => boolean,
): Span | undefined => {
  const first = stops.findIndex(inside);
  if (first < 0) return undefined;
  let last = stops.length - 1;
  while (!inside(stops[last]!)) last--;
  return [first, last];
};

/** The stops a stretch of the plot holds: a band it touches, or a point inside it. */
export const stopsBetween = (readout: ChartReadout, a: number, b: number): Span | undefined => {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const half = readout.band / 2.0;
  return spanWhere(readout.stops, (stop) => stop.at + half >= lo && stop.at - half <= hi);
};

/** The stops a window holds, among those drawn. */
export const stopsOf = (readout: ChartReadout, window: ChartWindow): Span | undefined => {
  const lo = readout.placeOf(window.from);
  const hi = readout.placeOf(window.to);
  return lo === undefined || hi === undefined || lo > hi
    ? undefined
    : spanWhere(readout.stops, (stop) => stop.place >= lo && stop.endPlace <= hi);
};

/** The least and greatest value drawn inside a box: what a planar brush is written as,
 * so its ends are values the data holds. */
export const valuesBetween = (
  readout: ChartReadout,
  [first, last]: Span,
  [y0, y1]: Span,
): { readonly span: Span; readonly values: Span } | undefined => {
  const lo = Math.min(y0, y1);
  const hi = Math.max(y0, y1);
  let span: Span | undefined;
  let values: Span | undefined;
  for (let k = first; k <= last; k++)
    for (const { y, value } of readout.entries(k))
      if (y !== undefined && value !== undefined && y >= lo && y <= hi) {
        span = [span?.[0] ?? k, k];
        values =
          values === undefined
            ? [value, value]
            : [Math.min(values[0], value), Math.max(values[1], value)];
      }
  return span === undefined || values === undefined ? undefined : { span, values };
};

/** How far one step of the wheel or of a key zooms: a window's stops times this. */
export const CHART_ZOOM_STEP = 0.8;

const roundHalfUp = (v: number): number => Math.floor(v + 0.5);

/** A span of stops zoomed about one of them, by `factor` of its length: always by at
 * least one stop, never to fewer than two, never past the ends. */
export const zoomSpan = (
  total: number,
  [first, last]: Span,
  about: number,
  factor: number,
): Span => {
  const length = last - first + 1;
  const next =
    factor < 1.0
      ? Math.max(Math.min(2, total), Math.min(length - 1, roundHalfUp(length * factor)))
      : Math.min(total, Math.max(length + 1, roundHalfUp(length * factor)));
  const held = Math.max(first, Math.min(last, about));
  const share = length > 1 ? (held - first) / (length - 1) : 0.5;
  const start = Math.max(0, Math.min(total - next, roundHalfUp(held - share * (next - 1))));
  return [start, start + next - 1];
};

/** A span moved by a number of stops, as far as the ends let it go. */
export const shiftSpan = (total: number, [first, last]: Span, by: number): Span => {
  const moved = Math.max(-first, Math.min(total - 1 - last, by));
  return [first + moved, last + moved];
};

/** A span of at least two stops: one alone is no stretch to draw an axis over. */
export const widened = (total: number, [first, last]: Span): Span =>
  first < last
    ? [first, last]
    : last < total - 1
      ? [first, last + 1]
      : [Math.max(0, first - 1), last];

/** Wheel movement as whole steps, and what is left of it for the next event: a trackpad
 * sends many small ones where a wheel sends one. `mode` is the event's `deltaMode`.
 * Away from the reader (a negative delta) zooms in. */
export const wheelSteps = (
  held: number,
  delta: number,
  mode: number,
): readonly [number, number] => {
  const total = held + delta * (mode === 1 ? 16.0 : mode === 2 ? 400.0 : 1.0);
  const steps = Math.trunc(total / 40.0);
  // One notch is one step, however far the browser says it went.
  return steps === 0 ? [0, total] : [Math.sign(steps), 0.0];
};

/** What a key asks of a chart. */
export type ChartKeyStep =
  /** Show the values of an entry at a stop, both among those drawn. */
  | { readonly kind: 'Read'; readonly stop: number; readonly entry: number }
  /** Move the window by a stop, past which the reader stepped. */
  | { readonly kind: 'Pan'; readonly by: number }
  | { readonly kind: 'Click' }
  | { readonly kind: 'Dismiss' }
  | { readonly kind: 'Zoom'; readonly factor: number }
  | { readonly kind: 'WholeAxis' }
  /** Move the selection's far end, by stops and by values. */
  | { readonly kind: 'Grow'; readonly stops: number; readonly values: number }
  /** Move the whole selection. */
  | { readonly kind: 'Shift'; readonly stops: number; readonly values: number }
  | { readonly kind: 'ClearSelection' };

export interface ChartKeyModifiers {
  readonly shift: boolean;
  readonly control: boolean;
  readonly alt: boolean;
}

/** The step a key takes. `at` is the stop and entry being read, if any. */
export const keyStep = (
  readout: ChartReadout,
  zooms: boolean,
  selects: boolean,
  at: readonly [number, number] | undefined,
  key: string,
  held: ChartKeyModifiers,
): ChartKeyStep | undefined => {
  const last = readout.stops.length - 1;
  const read = (stop: number, entry: number): ChartKeyStep => ({
    kind: 'Read',
    stop,
    entry: Math.max(0, Math.min(readout.entries(stop).length - 1, entry)),
  });
  const across = (by: number): ChartKeyStep => {
    if (at === undefined) return read(by > 0 ? 0 : last, 0);
    const [stop, entry] = at;
    if (stop + by >= 0 && stop + by <= last) return read(stop + by, entry);
    return readout.window === undefined ? read(stop, entry) : { kind: 'Pan', by };
  };
  if (last < 0 || held.alt) return undefined;
  if (held.shift || held.control) {
    const extend = (stops: number, values: number): ChartKeyStep | undefined =>
      !selects || (values !== 0 && !readout.planar)
        ? undefined
        : { kind: held.control ? 'Shift' : 'Grow', stops, values };
    switch (key) {
      case 'ArrowLeft':
        return extend(-1, 0);
      case 'ArrowRight':
        return extend(1, 0);
      case 'ArrowUp':
        return extend(0, 1);
      case 'ArrowDown':
        return extend(0, -1);
      // `+` is typed with Shift on many keyboards.
      case '+':
        return zooms && !held.control ? { kind: 'Zoom', factor: CHART_ZOOM_STEP } : undefined;
      default:
        return undefined;
    }
  }
  switch (key) {
    case 'ArrowLeft':
      return across(-1);
    case 'ArrowRight':
      return across(1);
    case 'ArrowUp':
      return at === undefined ? read(0, 0) : read(at[0], at[1] - 1);
    case 'ArrowDown':
      return at === undefined ? read(0, 0) : read(at[0], at[1] + 1);
    case 'Home':
      return read(0, at?.[1] ?? 0);
    case 'End':
      return read(last, at?.[1] ?? 0);
    case 'Enter':
    case ' ':
      return at === undefined ? undefined : { kind: 'Click' };
    case 'Escape':
      return { kind: 'Dismiss' };
    case '+':
    case '=':
      return zooms ? { kind: 'Zoom', factor: CHART_ZOOM_STEP } : undefined;
    case '-':
      return zooms ? { kind: 'Zoom', factor: 1.0 / CHART_ZOOM_STEP } : undefined;
    case '0':
      return zooms ? { kind: 'WholeAxis' } : undefined;
    case 'Delete':
    case 'Backspace':
      return selects ? { kind: 'ClearSelection' } : undefined;
    default:
      return undefined;
  }
};

/** A selection's far end moved: the end that is not `anchor`. It may cross it. */
export const growSpan = (total: number, anchor: number, [first, last]: Span, by: number): Span => {
  const from = anchor === last && first !== last ? first : last;
  const far = Math.max(0, Math.min(total - 1, from + by));
  return [Math.min(anchor, far), Math.max(anchor, far)];
};

/** The distinct values a planar chart draws, in order: what a selection's upper and
 * lower ends step through. */
export const valueLadder = (readout: ChartReadout): readonly number[] => {
  const values = new Set<number>();
  readout.stops.forEach((_, k) => {
    for (const { value } of readout.entries(k)) if (value !== undefined) values.add(value);
  });
  return [...values].sort((a, b) => a - b);
};

/** What a slider of the navigator moves. */
export type ChartNavigatorPart = 'Start' | 'End' | 'Window';

/** The window once a part of the navigator is moved by whole stops: each end keeps two
 * stops between them, and the whole keeps its length. */
export const navigated = (
  total: number,
  [first, last]: Span,
  part: ChartNavigatorPart,
  by: number,
): Span => {
  switch (part) {
    case 'Start':
      return [Math.max(0, Math.min(last - 1, first + by)), last];
    case 'End':
      return [first, Math.min(total - 1, Math.max(first + 1, last + by))];
    case 'Window':
      return shiftSpan(total, [first, last], by);
  }
};

/** How far a key moves a slider of the navigator over `total` stops. */
export const navigatorKey = (total: number, key: string): number | undefined => {
  const page = Math.max(1, Math.floor(total / 10));
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowDown':
      return -1;
    case 'ArrowRight':
    case 'ArrowUp':
      return 1;
    case 'PageDown':
      return -page;
    case 'PageUp':
      return page;
    case 'Home':
      return -total;
    case 'End':
      return total;
    default:
      return undefined;
  }
};

/** How many entries a card lists. */
const CARD_ENTRIES = 12;

/** The entries a card lists, by place: the first dozen, or the dozen around the one
 * being read. */
export const cardEntries = (count: number, active: number): Span => {
  if (count <= CARD_ENTRIES) return [0, count - 1];
  const first = Math.max(0, Math.min(count - CARD_ENTRIES, active - CARD_ENTRIES / 2));
  return [first, first + CARD_ENTRIES - 1];
};

/** Where a card goes, in the viewport: beside the rule, on the side with room for it,
 * or above or below the plot where neither side has. It never covers the rule and,
 * while it fits at all, never leaves the viewport. */
export const placeCard = (
  [width, height]: Span,
  [w, h]: Span,
  rule: number,
  near: number,
  [top, bottom]: Span,
): Span => {
  const gap = 12.0;
  const margin = 4.0;
  const within = (high: number, v: number): number =>
    Math.max(margin, Math.min(Math.max(margin, high - margin), v));
  const beside = within(height - h, near - h / 2.0);
  if (rule + gap + w <= width - margin) return [rule + gap, beside];
  if (rule - gap - w >= margin) return [rule - gap - w, beside];
  return [
    within(width - w, rule - w / 2.0),
    top - gap - h >= margin ? top - gap - h : within(height - h, bottom + gap),
  ];
};

// ── Words ────────────────────────────────────────────────────────────────────

/** A span in words: its first stop to its last. */
export const spanWords = ({ stops }: ChartReadout, [first, last]: Span): string =>
  first === last ? stops[first]!.words : `${stops[first]!.words} to ${stops[last]!.words}`;

/** What is said when the reader steps to an entry. */
export const entryWords = (
  readout: ChartReadout,
  stop: number,
  { series, words }: ChartReadoutEntry,
): string => `${readout.stops[stop]!.words}, ${readout.series[series]!.name}: ${words}`;

/** What a selection says of itself: its span, and on a planar chart the values too. */
export const selectionWords = (
  readout: ChartReadout,
  span: Span,
  values: Span | undefined,
): string =>
  spanWords(readout, span) +
  (values !== undefined && readout.planar
    ? `, ${readout.valueWords(values[0])} to ${readout.valueWords(values[1])}`
    : '');

/** What a chart with muted series says of itself; `''` with none muted. */
export const shownWords = ({ series, shares }: ChartReadout): string => {
  const shown = series.filter((s) => s.shown).length;
  return shown === series.length
    ? ''
    : `${shown} of ${series.length} series shown${shares ? '; shares are of the series shown' : ''}`;
};

/** The series muted once one is toggled: the last one shown stays. */
export const toggled = (
  total: number,
  muted: readonly number[],
  series: number,
): readonly number[] =>
  muted.includes(series)
    ? muted.filter((j) => j !== series)
    : muted.length + 1 >= total
      ? muted
      : [...muted, series].sort((a, b) => a - b);

/** The series muted once one is shown alone; asked again, all are shown. */
export const soloed = (
  total: number,
  muted: readonly number[],
  series: number,
): readonly number[] => {
  const others = Array.from({ length: total }, (_, j) => j).filter((j) => j !== series);
  return muted.length === others.length && muted.every((j, k) => j === others[k]) ? [] : others;
};

/** Every step a reader takes on a drawn chart, as one value: the renderers reach the
 * charts module only through what a host registers, and this is that part of it. */
export const chartExploration = {
  CHART_ZOOM_STEP,
  WHOLE_VIEW,
  cardEntries,
  entryWords,
  growSpan,
  keyStep,
  kindWords,
  markAt,
  markStep,
  markWords,
  navigated,
  navigatorKey,
  nearestEntry,
  nearestStop,
  placeCard,
  readHandles,
  readValueRange,
  readWindow,
  selectionWords,
  shiftSpan,
  shownWords,
  soloed,
  spanWords,
  stopsBetween,
  stopsOf,
  toggled,
  valueLadder,
  valuesBetween,
  viewInState,
  wheelSteps,
  widened,
  windowOf,
  windowHeld,
  zoomSpan,
} as const;

export type ChartExploration = typeof chartExploration;

// ── The cut at the plot's edges ──────────────────────────────────────────────
//
// A window's lowering places every row, so a line runs on to its next point outside
// the window and is cut where it crosses.

type Segment =
  | { readonly kind: 'Line'; readonly to: DrawPoint }
  | {
      readonly kind: 'Cubic';
      readonly control1: DrawPoint;
      readonly control2: DrawPoint;
      readonly to: DrawPoint;
    };

/** Where a run starts, and its segments. */
type Run = readonly [DrawPoint, readonly Segment[]];

const between = (a: DrawPoint, b: DrawPoint, t: number): DrawPoint => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

const rounded = (p: DrawPoint): DrawPoint => ({ x: r2(p.x), y: r2(p.y) });

/** A cubic's point at `t`, and its two halves there. */
const split = (a: DrawPoint, b: DrawPoint, c: DrawPoint, d: DrawPoint, t: number) => {
  const ab = between(a, b, t);
  const bc = between(b, c, t);
  const cd = between(c, d, t);
  const abc = between(ab, bc, t);
  const bcd = between(bc, cd, t);
  return { ab, abc, at: between(abc, bcd, t), bcd, cd };
};

/** Where a segment crosses `x`. Every segment here runs one way along x. */
const crossing = (from: DrawPoint, segment: Segment, x: number): number => {
  if (segment.kind === 'Line') return (x - from.x) / (segment.to.x - from.x);
  const rising = segment.to.x > from.x;
  let lo = 0.0;
  let hi = 1.0;
  for (let i = 0; i < 40; i++) {
    const middle = (lo + hi) / 2.0;
    const { at } = split(from, segment.control1, segment.control2, segment.to, middle);
    if (at.x < x === rising) lo = middle;
    else hi = middle;
  }
  return (lo + hi) / 2.0;
};

/** The part of a segment from `t0` to `t1`: where it starts, and it. */
const part = (
  from: DrawPoint,
  segment: Segment,
  t0: number,
  t1: number,
): readonly [DrawPoint, Segment] => {
  if (t0 === 0.0 && t1 === 1.0) return [from, segment];
  if (segment.kind === 'Line')
    return [
      t0 === 0.0 ? from : rounded(between(from, segment.to, t0)),
      { kind: 'Line', to: t1 === 1.0 ? segment.to : rounded(between(from, segment.to, t1)) },
    ];
  const head = split(from, segment.control1, segment.control2, segment.to, t1);
  const tail = split(from, head.ab, head.abc, head.at, t0 / t1);
  return [
    rounded(tail.at),
    {
      kind: 'Cubic',
      control1: rounded(tail.bcd),
      control2: rounded(tail.cd),
      to: rounded(head.at),
    },
  ];
};

/** The runs of a path inside `[lo, hi]`. */
const runs = (lo: number, hi: number, [start, segments]: Run): Run[] => {
  const finished: Run[] = [];
  let from = start;
  let current: [DrawPoint, Segment[]] | undefined;
  const finish = (): void => {
    if (current !== undefined) finished.push(current);
    current = undefined;
  };
  for (const segment of segments) {
    const till = segment.to;
    if (Math.max(from.x, till.x) < lo || Math.min(from.x, till.x) > hi) finish();
    else {
      const enter = (x: number): number => (from.x === till.x ? 0.0 : crossing(from, segment, x));
      const rising = till.x >= from.x;
      const starts = from.x >= lo && from.x <= hi ? 0.0 : enter(rising ? lo : hi);
      const ends = till.x >= lo && till.x <= hi ? 1.0 : enter(rising ? hi : lo);
      const [at, kept] = part(from, segment, starts, ends);
      if (current !== undefined && starts === 0.0) current[1].push(kept);
      else current = [at, [kept]];
      if (ends < 1.0) finish();
    }
    from = till;
  }
  finish();
  return finished;
};

const pointsOf = ([start, segments]: Run): DrawPoint[] => [start, ...segments.map((s) => s.to)];

const lines = (points: readonly DrawPoint[]): Run => [
  points[0]!,
  points.slice(1).map((to) => ({ kind: 'Line', to })),
];

const commandsOf = (segments: readonly Segment[]): CurveCommand[] =>
  segments.map((s) =>
    s.kind === 'Line'
      ? { kind: 'LineTo', to: s.to }
      : { kind: 'CubicTo', control1: s.control1, control2: s.control2, to: s.to },
  );

/** A curve as its subpaths: each one's run, and whether it closes. */
const subpaths = (commands: readonly CurveCommand[]): { run: Run; closed: boolean }[] => {
  const paths: { at: DrawPoint; held: Segment[]; closed: boolean }[] = [];
  for (const command of commands) {
    if (command.kind === 'MoveTo') {
      paths.push({ at: command.to, held: [], closed: false });
      continue;
    }
    const path = paths[paths.length - 1];
    if (path === undefined) continue;
    switch (command.kind) {
      case 'LineTo':
        path.held.push({ kind: 'Line', to: command.to });
        break;
      case 'CubicTo':
        path.held.push({
          kind: 'Cubic',
          control1: command.control1,
          control2: command.control2,
          to: command.to,
        });
        break;
      case 'QuadraticTo':
        path.held.push({
          kind: 'Cubic',
          control1: command.control,
          control2: command.control,
          to: command.to,
        });
        break;
      case 'Close':
        path.held.push({ kind: 'Line', to: path.at });
        path.closed = true;
    }
  }
  return paths.map(({ at, held, closed }) => ({ run: [at, held], closed }));
};

/** A shape's part between `lo` and `hi` along x: none, one, or a line's several. */
export const cutToX = (lo: number, hi: number, shape: Shape): Shape[] => {
  switch (shape.kind) {
    case 'Group': {
      const children = shape.children.flatMap((child) => cutToX(lo, hi, child));
      return children.length === 0 ? [] : [{ ...shape, children }];
    }
    case 'Rectangle': {
      const left = Math.max(lo, shape.x);
      const right = Math.min(hi, shape.x + shape.width);
      if (left === shape.x && right === shape.x + shape.width) return [shape];
      return right <= left ? [] : [{ ...shape, x: r2(left), width: r2(right - left) }];
    }
    case 'Line':
      return runs(
        lo,
        hi,
        lines([
          { x: shape.x1, y: shape.y1 },
          { x: shape.x2, y: shape.y2 },
        ]),
      ).map((run) => {
        const points = pointsOf(run);
        const a = points[0]!;
        const b = points[points.length - 1]!;
        return { ...shape, x1: a.x, y1: a.y, x2: b.x, y2: b.y };
      });
    case 'Polyline':
      return shape.points.length === 0
        ? []
        : runs(lo, hi, lines(shape.points)).map((run) => ({ ...shape, points: pointsOf(run) }));
    case 'Polygon': {
      if (shape.points.length === 0) return [];
      const points = runs(lo, hi, lines([...shape.points, shape.points[0]!])).flatMap(pointsOf);
      return points.length === 0 ? [] : [{ ...shape, points }];
    }
    case 'Curve': {
      // A closed outline leaves and comes back over one edge, so its pieces join along
      // that edge; an open one stays in pieces.
      const commands = subpaths(shape.commands).flatMap(({ run, closed }): CurveCommand[] => {
        const pieces = runs(lo, hi, run);
        const drawn = pieces.flatMap(([to, held], k): CurveCommand[] => [
          { kind: closed && k > 0 ? 'LineTo' : 'MoveTo', to },
          ...commandsOf(held),
        ]);
        return closed && pieces.length > 0 ? [...drawn, { kind: 'Close' }] : drawn;
      });
      return commands.length === 0 ? [] : [{ ...shape, commands }];
    }
    case 'Circle':
    case 'Ellipse':
      return shape.cx >= lo && shape.cx <= hi ? [shape] : [];
    case 'Label':
      return shape.x >= lo && shape.x <= hi ? [shape] : [];
  }
};
