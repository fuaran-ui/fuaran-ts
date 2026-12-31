// What a chart reads of a row, and what the rows of a `BoxPlot`, a `RangeBar`, a `Treemap`,
// a `Sankey` (Phase 3130, D95) and a `Choropleth` (Phase 3131, D96) hold — the twin of the
// reference host's `ChartMarks`.
//
// The pre-emit validator reads the rows it can see and the lowering every row it is given,
// so a chart is refused in the same words before emission and at the drawing. A refusal's
// words follow "the chart". A withheld row's values are read by nothing here: it says that
// it is there.

import { chartEndsOnTime, chartMarkFieldProblem } from './chartColumns.js';
import type { ChartMarkMembers } from './chartColumns.js';
import { isoDayNumber, isoInstantMs } from './instant.js';
import type { ChartRegion } from './types.js';
import { isDecimalCell } from './types.js';

/** One data row — a field-name → scalar map (the canonical embedded-data shape). */
export type ChartRow = Readonly<Record<string, unknown>>;

// ─── A cell ──────────────────────────────────────────────────────────────────

/**
 * Canonical number form for a label/measure — whole values drop the decimal.
 * Mirrors the F# `DrawingSvg.formatNum`: a whole value renders as a plain integer,
 * else the shortest round-trip layout (JS `Number.toString`, the David-Gay family
 * shared with .NET "R" / CPython repr).
 */
export const chartNumberText = (n: number): string => {
  if (Number.isNaN(n) || !Number.isFinite(n)) return '0';
  if (n === Math.floor(n) && Math.abs(n) < 1e15) return String(Math.trunc(n));
  return String(n);
};

/**
 * Phase 2809 (D38) — a value cell, or `undefined` when it is MISSING. Present is a
 * finite number, an exact decimal the float range holds, or a boolean (1/0, as
 * FUARAN087 and the Heatmap arm read it); everything else — an empty cell, a
 * string, a date, a non-finite number — is missing, and a missing value is drawn
 * as a GAP on every arm, never as a zero. Until this phase the series arms read it
 * as `0.0`, so a bar whose value was missing was drawn at height zero.
 *
 * Non-finite (Phase 640): NaN/Infinity would poison every domain computation.
 * Wire-carried data can never be non-finite, so that arm covers host-side rows
 * only. Phase 2006 — THE one place an exact decimal becomes a number: a screen
 * coordinate is a display projection of the number, and the row is untouched.
 */
export const chartCellNumber = (row: ChartRow, field: string): number | undefined => {
  const v = row[field];
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'boolean') return v ? 1.0 : 0.0;
  if (!isDecimalCell(v) || !/^-?\d+(\.\d+)?$/.test(v.text)) return undefined;
  // JS `Number` over decimal text is correctly rounded; a decimal zero has no sign.
  const f = Number(v.text) + 0.0;
  return Number.isFinite(f) ? f : undefined;
};

/** Phase 2809 (D38) — whether a row is WITHHELD: its cell in the declared
 * `withheldField` is the boolean `true`. Any other cell, or no declaration, leaves
 * the row to its values. A withheld row's values are never read. */
export const chartRowWithheld = (withheldField: string | undefined, row: ChartRow): boolean =>
  withheldField !== undefined && row[withheldField] === true;

/** A cell as text, as an axis names it. */
export const chartCellText = (row: ChartRow, field: string): string => {
  const v = row[field];
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return chartNumberText(v);
  if (v === null || v === undefined) return '';
  return String(v);
};

// ─── What a row holds ────────────────────────────────────────────────────────

/** One of a box plot's groups: its five numbers, from the one row that holds them, and its
 * outliers, each with the row it stands in. */
export interface ChartMarkGroup {
  readonly name: string;
  /** Lowest, first quartile, median, third quartile, highest; and the row. */
  readonly box: readonly [readonly number[], number] | undefined;
  readonly outliers: readonly (readonly [number, number])[];
  /** A row of the group is withheld, so nothing of the group is drawn: what is left of it
   * would say something of what is not. */
  readonly withheld: boolean;
}

export interface ChartMarkSpan {
  readonly from: number;
  readonly to: number;
  readonly row: number;
}

/** One name's spans, in the order the rows give them. */
export interface ChartMarkLane {
  readonly name: string;
  readonly spans: readonly ChartMarkSpan[];
  /** How many of its rows are withheld. */
  readonly withheld: number;
}

export interface ChartMarkLanes<T> {
  readonly lanes: readonly T[];
  /** Rows that hold too little to draw: a box missing one of its numbers, a span missing
   * an end. */
  readonly incomplete: number;
}

export interface ChartMarkTile {
  readonly group: string;
  readonly label: string;
  readonly value: number;
  readonly row: number;
}

export interface ChartMarkTiles {
  readonly tiles: readonly ChartMarkTile[];
  readonly withheld: number;
  /** Rows of zero, or of no value: a tile of no size. */
  readonly empty: number;
}

/** Every row from one node to another, as the one ribbon they are. */
export interface ChartMarkFlow {
  readonly source: string;
  readonly target: string;
  readonly value: number;
  readonly rows: readonly number[];
}

export interface ChartMarkFlows {
  readonly flows: readonly ChartMarkFlow[];
  /** The flows a withheld row belongs to, which are not drawn. */
  readonly withheld: readonly (readonly [string, string])[];
  readonly empty: number;
}

/** One region of a map, and what its row says of it. */
export interface ChartMarkPlace {
  readonly region: ChartRegion;
  /** The region in words: its label where that is literal text, else its key. */
  readonly name: string;
  /** The row about it, where there is one. */
  readonly row?: number | undefined;
  /** The row's value; absent where it holds none or is withheld. */
  readonly value?: number | undefined;
  readonly withheld: boolean;
}

export interface ChartMarkPlaces {
  /** Every region, in the document's order. */
  readonly places: readonly ChartMarkPlace[];
  /** Rows whose key is no region's. */
  readonly unmatched: number;
}

export interface ChartMarkFanSlice {
  readonly name: string;
  readonly primary: number | undefined;
  readonly mirrored: number | undefined;
  readonly withheld: boolean;
  readonly row: number;
}

export interface ChartMarkFanSlices {
  readonly slices: readonly ChartMarkFanSlice[];
  readonly incomplete: number;
}

export interface ChartMarkFunnelStage {
  readonly name: string;
  readonly primary: number | undefined;
  readonly reference: number | undefined;
  readonly withheld: boolean;
  readonly row: number;
}

export interface ChartMarkFunnelStages {
  readonly stages: readonly ChartMarkFunnelStage[];
  readonly unmatched: number;
  readonly incomplete: number;
}

export interface ChartMarkPairedRow {
  readonly name: string;
  readonly first: number | undefined;
  readonly second: number | undefined;
  readonly interval: readonly [number, number] | undefined;
  readonly withheld: boolean;
  readonly row: number;
}

export interface ChartMarkPairedRows {
  readonly rows: readonly ChartMarkPairedRow[];
  readonly incomplete: number;
}

export interface ChartMarkWaterfallBar {
  readonly name: string;
  readonly kind: 'Start' | 'Delta' | 'Subtotal' | 'Total';
  readonly value: number | undefined;
  readonly from: number;
  readonly to: number;
  readonly withheld: boolean;
  readonly row: number;
}

export interface ChartMarkWaterfallBars {
  readonly bars: readonly ChartMarkWaterfallBar[];
  readonly incomplete: number;
}

export interface ChartMarkBiplotPoint {
  readonly label: string;
  readonly isColumn: boolean;
  readonly x: number | undefined;
  readonly y: number | undefined;
  readonly pathOrder: number | undefined;
  readonly withheld: boolean;
  readonly row: number;
}

export interface ChartMarkBiplotPoints {
  readonly points: readonly ChartMarkBiplotPoint[];
  readonly incomplete: number;
}

/** What the rows of one of the mark kinds hold. */
export type ChartMarkRows =
  | { readonly kind: 'Boxes'; readonly held: ChartMarkLanes<ChartMarkGroup> }
  | { readonly kind: 'Spans'; readonly held: ChartMarkLanes<ChartMarkLane> }
  | { readonly kind: 'Tiles'; readonly held: ChartMarkTiles }
  | { readonly kind: 'Flows'; readonly held: ChartMarkFlows }
  | { readonly kind: 'Regions'; readonly held: ChartMarkPlaces }
  | { readonly kind: 'Fan'; readonly held: ChartMarkFanSlices }
  | { readonly kind: 'Funnel'; readonly held: ChartMarkFunnelStages }
  | { readonly kind: 'Dumbbells'; readonly held: ChartMarkPairedRows }
  | { readonly kind: 'Waterfall'; readonly held: ChartMarkWaterfallBars }
  | { readonly kind: 'Slopes'; readonly held: ChartMarkPairedRows }
  | { readonly kind: 'Biplot'; readonly held: ChartMarkBiplotPoints };

/** The members of a chart these readings use. */
export interface ChartMarkRowMembers extends ChartMarkMembers {
  readonly withheldField?: string | undefined;
}

/** An answer, or what is wrong with the rows. */
type Read<T> = { readonly held: T } | { readonly problem: string };

// ─── Reading the rows ────────────────────────────────────────────────────────

/** A name as a refusal quotes it. */
const quoted = (name: string): string => {
  if (name.length <= 32) return `'${name}'`;
  const last = name.charCodeAt(30);
  return `'${name.slice(0, last >= 0xd800 && last <= 0xdbff ? 30 : 31)}…'`;
};

/** Values under their keys, the keys in the order they first appear. */
const groupedBy = <T>(held: readonly T[], keyOf: (one: T) => string): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const one of held) {
    const key = keyOf(one);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [one]);
    else group.push(one);
  }
  return groups;
};

/** A `BoxPlot`'s groups, in the order their names first appear. */
const groupsOf = (
  spec: ChartMarkRowMembers,
  rows: readonly ChartRow[],
): Read<ChartMarkLanes<ChartMarkGroup>> => {
  const read = rows.map((row, i) => {
    const withheld = chartRowWithheld(spec.withheldField, row);
    const five = withheld ? [] : spec.yFields.map((field) => chartCellNumber(row, field));
    const whole = five.length > 0 && five.every((v) => v !== undefined);
    const outlier =
      withheld || spec.outlierField === undefined
        ? undefined
        : chartCellNumber(row, spec.outlierField);
    return {
      name: chartCellText(row, spec.xField),
      withheld,
      box: whole ? ([five as number[], i] as const) : undefined,
      outlier: outlier === undefined ? undefined : ([outlier, i] as const),
    };
  });
  const lanes: ChartMarkGroup[] = [];
  for (const [name, held] of groupedBy(read, (r) => r.name)) {
    const boxes = held.flatMap(({ box }) => (box === undefined ? [] : [box]));
    if (boxes.length > 1)
      return {
        problem: `has ${boxes.length} boxes for ${quoted(name)}; a group has one, so give each its own name`,
      };
    const box = boxes[0];
    if (box !== undefined && box[0].some((v, k) => k > 0 && box[0][k - 1]! > v))
      return {
        problem: `has a box for ${quoted(name)} whose five numbers are not in order; they run from lowest to highest`,
      };
    const withheld = held.some((r) => r.withheld);
    lanes.push({
      name,
      box: withheld ? undefined : box,
      outliers: withheld
        ? []
        : held.flatMap(({ outlier }) => (outlier === undefined ? [] : [outlier])),
      withheld,
    });
  }
  return {
    held: {
      lanes,
      incomplete: read.filter((r) => !r.withheld && r.box === undefined && r.outlier === undefined)
        .length,
    },
  };
};

/** Where a range bar's end stands on its axis: a number, a day, or a millisecond. */
const endOf = (spec: ChartMarkRowMembers, row: ChartRow, field: string): number | undefined =>
  spec.yScale?.kind === 'Instant'
    ? isoInstantMs(chartCellText(row, field))
    : spec.yScale?.kind === 'Temporal'
      ? isoDayNumber(chartCellText(row, field))
      : chartCellNumber(row, field);

/** A `RangeBar`'s lanes, in the order their names first appear. */
const lanesOf = (
  spec: ChartMarkRowMembers,
  rows: readonly ChartRow[],
): Read<ChartMarkLanes<ChartMarkLane>> => {
  const [startField, endField] = spec.yFields as readonly [string, string];
  const read: { name: string; withheld: boolean; span?: ChartMarkSpan }[] = [];
  for (const [i, row] of rows.entries()) {
    const name = chartCellText(row, spec.xField);
    if (chartRowWithheld(spec.withheldField, row)) {
      read.push({ name, withheld: true });
      continue;
    }
    const [from, to] = [startField, endField].map((field) => endOf(spec, row, field));
    for (const [field, at] of [
      [startField, from],
      [endField, to],
    ] as const) {
      const cell = chartCellText(row, field);
      if (at === undefined && cell !== '' && chartEndsOnTime(spec))
        return {
          problem: `has a span for ${quoted(name)} with an end at ${quoted(cell)}, which is not ${
            spec.yScale?.kind === 'Instant'
              ? 'a timestamp such as 2026-03-01T09:30Z'
              : 'a date such as 2026-03-01'
          }`,
        };
    }
    if (from === undefined || to === undefined) read.push({ name, withheld: false });
    else if (from > to)
      return {
        problem: `has a span for ${quoted(name)} that ends at ${chartCellText(row, endField)}, before it starts at ${chartCellText(row, startField)}`,
      };
    else read.push({ name, withheld: false, span: { from, to, row: i } });
  }
  return {
    held: {
      lanes: [...groupedBy(read, (r) => r.name)].map(([name, held]) => ({
        name,
        spans: held.flatMap(({ span }) => (span === undefined ? [] : [span])),
        withheld: held.filter((r) => r.withheld).length,
      })),
      incomplete: read.filter((r) => !r.withheld && r.span === undefined).length,
    },
  };
};

/** A `Treemap`'s tiles, in the rows' order. */
const tilesOf = (spec: ChartMarkRowMembers, rows: readonly ChartRow[]): Read<ChartMarkTiles> => {
  const [valueField] = spec.yFields as readonly [string];
  let withheld = 0;
  const tiles: ChartMarkTile[] = [];
  for (const [row, r] of rows.entries()) {
    if (chartRowWithheld(spec.withheldField, r)) {
      withheld++;
      continue;
    }
    const value = chartCellNumber(r, valueField);
    if (value !== undefined && value < 0.0)
      return {
        problem: `holds the negative value ${chartCellText(r, valueField)} for ${quoted(chartCellText(r, spec.xField))}; a tile's area has no meaning below zero`,
      };
    if (value !== undefined && value > 0.0)
      tiles.push({
        group: spec.groupField === undefined ? '' : chartCellText(r, spec.groupField),
        label: chartCellText(r, spec.xField),
        value,
        row,
      });
  }
  return { held: { tiles, withheld, empty: rows.length - withheld - tiles.length } };
};

/** The most nodes of a circle a refusal names. */
const CIRCLE_NAMES = 8;

/** The nodes of one circle of flows, in the order they are gone round, or `[]` where there
 * is none. It is the same circle whatever order the flows come in: of the nodes that lie
 * on one or between two, the walk starts at the first by name and takes the first by name
 * at every step. In time linear in the flows. */
const circleOf = (flows: readonly ChartMarkFlow[]): readonly string[] => {
  const onward = new Map<string, string[]>();
  const back = new Map<string, string[]>();
  const push = (links: Map<string, string[]>, node: string, next: string): void => {
    const held = links.get(node);
    if (held === undefined) links.set(node, [next]);
    else held.push(next);
  };
  for (const { source, target } of flows) {
    push(onward, source, target);
    push(back, target, source);
  }
  /** Take away every node no flow of what is left enters. */
  const peel = (
    left: Set<string>,
    out: ReadonlyMap<string, string[]>,
    into: ReadonlyMap<string, string[]>,
  ): void => {
    const enters = new Map(
      [...left].map((node) => [node, (into.get(node) ?? []).filter((n) => left.has(n)).length]),
    );
    const waiting = [...left].filter((node) => enters.get(node) === 0);
    for (let node = waiting.pop(); node !== undefined; node = waiting.pop()) {
      left.delete(node);
      for (const next of out.get(node) ?? []) {
        const now = (enters.get(next) ?? 0) - 1;
        enters.set(next, now);
        if (now === 0 && left.has(next)) waiting.push(next);
      }
    }
  };
  const left = new Set(flows.flatMap(({ source, target }) => [source, target]));
  peel(left, onward, back);
  peel(left, back, onward);
  if (left.size === 0) return [];
  const first = (names: readonly string[]): string =>
    names.filter((name) => left.has(name)).reduce((a, b) => (a <= b ? a : b));
  const seen = new Map<string, number>();
  let node = first([...left]);
  while (!seen.has(node)) {
    seen.set(node, seen.size);
    node = first(onward.get(node)!);
  }
  const round = [...seen.keys()].slice(seen.get(node)!);
  const at = round.indexOf(first(round));
  return [...round.slice(at), ...round.slice(0, at)];
};

/** The nodes flows run between, in the order the flows first name them. */
export const chartFlowNodes = (flows: readonly ChartMarkFlow[]): readonly string[] => [
  ...new Set(flows.flatMap(({ source, target }) => [source, target])),
];

/** A `Sankey`'s flows, in the order their pairs first appear. */
const flowsOf = (spec: ChartMarkRowMembers, rows: readonly ChartRow[]): Read<ChartMarkFlows> => {
  const [targetField, valueField] = spec.yFields as readonly [string, string];
  const read = rows.map((row, i) => {
    const withheld = chartRowWithheld(spec.withheldField, row);
    return {
      i,
      withheld,
      source: chartCellText(row, spec.xField),
      target: chartCellText(row, targetField),
      value: withheld ? undefined : chartCellNumber(row, valueField),
    };
  });
  const negative = read.find(({ value }) => value !== undefined && value < 0.0);
  if (negative !== undefined)
    return {
      problem: `holds the negative value ${chartCellText(rows[negative.i]!, valueField)} from ${quoted(negative.source)} to ${quoted(negative.target)}; a flow's thickness has no meaning below zero`,
    };
  const flows: ChartMarkFlow[] = [];
  const withheld: (readonly [string, string])[] = [];
  let empty = 0;
  for (const held of groupedBy(read, (r) => JSON.stringify([r.source, r.target])).values()) {
    const { source, target } = held[0]!;
    if (held.some((r) => r.withheld)) {
      withheld.push([source, target]);
      continue;
    }
    const drawn =
      source === '' || target === ''
        ? []
        : held.filter(({ value }) => value !== undefined && value > 0.0);
    empty += held.length - drawn.length;
    if (drawn.length > 0)
      flows.push({
        source,
        target,
        value: drawn.reduce((total, { value }) => total + value!, 0.0),
        rows: drawn.map(({ i }) => i),
      });
  }
  const round = circleOf(flows);
  if (round.length === 0) return { held: { flows, withheld, empty } };
  const more = round.length > CIRCLE_NAMES ? ` and ${round.length - CIRCLE_NAMES} more` : '';
  return {
    problem: `flows in a circle, ${round.slice(0, CIRCLE_NAMES).map(quoted).join(' to ')}${more} to ${quoted(round[0]!)}; a flow diagram runs one way, so take one of them out`,
  };
};

// ─── Regions (Phase 3131, D96) ───────────────────────────────────────────────

/** The most regions a map holds. */
export const MAX_CHART_REGIONS = 2000;

/** The most points its outlines hold between them. With {@link MAX_CHART_REGIONS} it keeps a
 * map inside what a drawing may be as text, so that a reader without a script has it too. */
export const MAX_CHART_REGION_POINTS = 30000;

/** The most rings one region holds, each of which is looked for inside the others. */
export const MAX_CHART_REGION_RINGS = 500;

/** Whether a number is one a map can place: finite, and far enough from the largest a float
 * holds that two of them can be subtracted. */
const placed = (v: number): boolean => Math.abs(v) < 1e100;

/** What is wrong with one region's outline. */
const outlineProblem = ({ key, outline, labelAt }: ChartRegion): string | undefined => {
  const named = (words: string): string => `has a region ${quoted(key)} ${words}`;
  if (key === '') return 'has a region with no key, which no row can name';
  if (outline.length === 0) return named('with no outline; give it at least one ring');
  if (outline.length > MAX_CHART_REGION_RINGS)
    return named(
      `with an outline of ${outline.length} rings, and a region holds at most ${MAX_CHART_REGION_RINGS}`,
    );
  const ring = outline.find((r) => r.length % 2 !== 0 || r.length < 6);
  if (ring !== undefined)
    return named(
      ring.length % 2 !== 0
        ? `with a ring of ${ring.length} numbers; a ring is points, so each needs an x and a y`
        : `with a ring of ${ring.length / 2} points; a ring needs at least 3`,
    );
  if (!outline.every((r) => r.every(placed)))
    return named('with a coordinate that is no finite number');
  if (labelAt !== undefined && !(placed(labelAt.x) && placed(labelAt.y)))
    return named('with a place for its label that is no finite number');
  const extent = (rest: number): number => {
    let [least, most] = [Infinity, -Infinity];
    for (const r of outline)
      for (let i = rest; i < r.length; i += 2) {
        least = Math.min(least, r[i]!);
        most = Math.max(most, r[i]!);
      }
    return most - least;
  };
  return extent(0) > 1e-100 && extent(1) > 1e-100 ? undefined : named('whose outline has no area');
};

/** The keys that are not there once, with how often they are, in order of first appearance. */
const repeated = (keys: readonly string[]): readonly (readonly [string, number])[] => {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return [...counts].filter(([, count]) => count > 1);
};

/** What is wrong with the regions a `Choropleth` states, whatever its rows hold. */
export const chartRegionProblem = (
  spec: Pick<ChartMarkMembers, 'kind' | 'regions'>,
): string | undefined => {
  if (spec.kind !== 'Choropleth') return undefined;
  const regions = spec.regions ?? [];
  if (regions.length === 0)
    return 'has no regions; a map colours the outlines it is given, so state them in regions';
  if (regions.length > MAX_CHART_REGIONS)
    return `has ${regions.length} regions, and a map holds at most ${MAX_CHART_REGIONS}`;
  const points = regions.reduce(
    (sum, { outline }) => outline.reduce((n, ring) => n + Math.floor(ring.length / 2), sum),
    0,
  );
  if (points > MAX_CHART_REGION_POINTS)
    return `has outlines of ${points} points between them, and a map holds at most ${MAX_CHART_REGION_POINTS}; simplify them`;
  for (const region of regions) {
    const problem = outlineProblem(region);
    if (problem !== undefined) return problem;
  }
  const [twice] = repeated(regions.map((region) => region.key));
  return twice === undefined
    ? undefined
    : `has ${twice[1]} regions with the key ${quoted(twice[0])}; each needs its own`;
};

/** A `Choropleth`'s regions, each with the row about it. */
const placesOf = (spec: ChartMarkRowMembers, rows: readonly ChartRow[]): Read<ChartMarkPlaces> => {
  const [valueField] = spec.yFields as readonly [string];
  const regions = spec.regions ?? [];
  const known = new Set(regions.map((region) => region.key));
  const about = rows
    .map((row, i) => [chartCellText(row, spec.xField), i] as const)
    .filter(([key]) => known.has(key));
  const [twice] = repeated(about.map(([key]) => key));
  if (twice !== undefined)
    return {
      problem: `has ${twice[1]} rows for the region ${quoted(twice[0])}; a region has one fill, so give it one row`,
    };
  const held = new Map(about);
  return {
    held: {
      places: regions.map((region): ChartMarkPlace => {
        const row = held.get(region.key);
        const withheld = row !== undefined && chartRowWithheld(spec.withheldField, rows[row]!);
        const { label } = region;
        return {
          region,
          name: label?.kind === 'Literal' && label.value !== '' ? label.value : region.key,
          row,
          value:
            row === undefined || withheld ? undefined : chartCellNumber(rows[row]!, valueField),
          withheld,
        };
      }),
      unmatched: rows.length - about.length,
    },
  };
};

// ─── Phase 2656 (D106) — six statistical and comparison chart kinds ──────────

/** What is wrong with the kind-specific members a promoted chart states (Phase 2656, D106),
 * whatever its rows hold: `[memberPath, problem]` or `undefined`. */
export const chartPromotedSpecProblem = (
  spec: ChartMarkMembers,
): readonly [string, string] | undefined => {
  const blank = (s: string | undefined): boolean => s === undefined || s === '';
  switch (spec.kind) {
    case 'Fan':
      return blank(spec.series2)
        ? [
            'series2',
            'names no series2; a fan mirrors two share series about its vertical, so name the mirrored column in series2',
          ]
        : undefined;
    case 'Dumbbell':
      return blank(spec.series2)
        ? [
            'series2',
            'names no series2; a dumbbell joins two series per category, so name the paired column in series2',
          ]
        : undefined;
    case 'Slope':
      if (blank(spec.series2))
        return [
          'series2',
          'names no series2; a slope chart compares two periods per entity, so name the second period in series2',
        ];
      if (
        spec.moverThreshold !== undefined &&
        (!Number.isFinite(spec.moverThreshold) || spec.moverThreshold < 0)
      )
        return [
          'moverThreshold',
          'declares a moverThreshold that is below zero or not a finite number; state a finite threshold >= 0',
        ];
      return undefined;
    case 'NestedFunnel': {
      if (spec.series2 === '')
        return [
          'series2',
          "declares an empty series2; name the reference entity's column, or drop series2",
        ];
      if (spec.stages === undefined) return undefined;
      if (spec.stages.length < 2)
        return [
          'stages',
          `states ${spec.stages.length} ${spec.stages.length === 1 ? 'stage' : 'stages'} in stages; a funnel needs at least 2 nested stages`,
        ];
      if (spec.stages.some((s) => s === ''))
        return ['stages', 'states an empty stage name in stages; give every stage a name'];
      const [dup] = repeated(spec.stages);
      return dup === undefined
        ? undefined
        : [
            'stages',
            `names stage ${quoted(dup[0])} ${dup[1]} times in stages; each stage appears once`,
          ];
    }
    case 'Waterfall': {
      if (spec.steps === undefined) return undefined;
      if (spec.steps.some((s) => s.key === ''))
        return ['steps', 'has a step in steps with no key, which no row can name'];
      const [dup] = repeated(spec.steps.map((s) => s.key));
      return dup === undefined
        ? undefined
        : [
            'steps',
            `has ${dup[1]} entries in steps with the key ${quoted(dup[0])}; each step needs at most one role`,
          ];
    }
    case 'CorrespondenceMap': {
      if (blank(spec.rowField))
        return [
          'rowField',
          'names no rowField; a correspondence map plots row and column entities together, so name the row-entity column in rowField',
        ];
      if (blank(spec.columnField))
        return [
          'columnField',
          'names no columnField; a correspondence map plots row and column entities together, so name the column-entity column in columnField',
        ];
      if (spec.inertia === undefined) return undefined;
      if (spec.inertia.length !== 2)
        return [
          'inertia',
          `states ${spec.inertia.length} inertia ${spec.inertia.length === 1 ? 'share' : 'shares'}; state exactly 2 shares [dim1, dim2]`,
        ];
      if (spec.inertia.some((s) => !Number.isFinite(s) || !(s > 0 && s <= 1)))
        return [
          'inertia',
          'states an inertia share outside (0, 1]; each axis explains a positive share at most 1',
        ];
      if (spec.inertia[0]! + spec.inertia[1]! > 1.0 + 1e-6)
        return [
          'inertia',
          'states two inertia shares whose sum exceeds 1; the two axes together cannot explain more than 100% of total inertia',
        ];
      return undefined;
    }
    default:
      return undefined;
  }
};

const canonicalSumText = (v: number): string => {
  const rounded =
    Math.abs(v) < 1e-12 ? 0.0 : (v < 0 ? -1 : 1) * (Math.floor(Math.abs(v) * 1e6 + 0.5) / 1e6);
  return chartNumberText(rounded);
};

const duplicateKeyProblem = (
  spec: ChartMarkRowMembers,
  rows: readonly ChartRow[],
  what: string,
): string | undefined => {
  const [dup] = repeated(rows.map((r) => chartCellText(r, spec.xField)));
  return dup === undefined ? undefined : `has ${dup[1]} rows for ${quoted(dup[0])}; ${what}`;
};

const fanSlicesOf = (
  spec: ChartMarkRowMembers,
  rows: readonly ChartRow[],
): Read<ChartMarkFanSlices> => {
  const [primaryField] = spec.yFields as readonly [string];
  const mirroredField = spec.series2 ?? '';
  if (mirroredField === '') return { held: { slices: [], incomplete: 0 } };
  const dup = duplicateKeyProblem(spec, rows, 'a fan gives each category one mirrored pair');
  if (dup !== undefined) return { problem: dup };
  const slices: ChartMarkFanSlice[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const name = chartCellText(row, spec.xField);
    const withheld = chartRowWithheld(spec.withheldField, row);
    const primary = withheld ? undefined : chartCellNumber(row, primaryField);
    const mirrored = withheld ? undefined : chartCellNumber(row, mirroredField);
    if (primary !== undefined && primary < 0)
      return {
        problem: `holds the negative share ${chartCellText(row, primaryField)} for ${quoted(name)}; a fan wedge has no meaning below zero`,
      };
    if (mirrored !== undefined && mirrored < 0)
      return {
        problem: `holds the negative share ${chartCellText(row, mirroredField)} for ${quoted(name)}; a fan wedge has no meaning below zero`,
      };
    slices.push({ name, primary, mirrored, withheld, row: i });
  }
  const incomplete = slices.filter(
    (s) => !s.withheld && s.primary === undefined && s.mirrored === undefined,
  ).length;
  return { held: { slices, incomplete } };
};

const funnelStagesOf = (
  spec: ChartMarkRowMembers,
  rows: readonly ChartRow[],
): Read<ChartMarkFunnelStages> => {
  const [primaryField] = spec.yFields as readonly [string];
  const dup = duplicateKeyProblem(spec, rows, 'a funnel gives each stage one row');
  if (dup !== undefined) return { problem: dup };
  const byKey = new Map<string, readonly [number, ChartRow]>();
  rows.forEach((row, i) => byKey.set(chartCellText(row, spec.xField), [i, row]));
  let ordered: readonly (readonly [string, readonly [number, ChartRow]])[];
  let unmatched = 0;
  if (spec.stages !== undefined) {
    const missing = spec.stages.find((k) => !byKey.has(k));
    if (missing !== undefined)
      return { problem: `names stage ${quoted(missing)} in stages, which no row holds` };
    ordered = spec.stages.map((k) => [k, byKey.get(k)!] as const);
    const chosen = new Set(spec.stages);
    unmatched = rows.filter((r) => !chosen.has(chartCellText(r, spec.xField))).length;
  } else {
    if (rows.length === 1)
      return { problem: 'has 1 stage; a funnel needs at least 2 nested stages' };
    ordered = rows.map((row, i) => [chartCellText(row, spec.xField), [i, row]] as const);
  }
  const refField = spec.series2 !== undefined && spec.series2 !== '' ? spec.series2 : undefined;
  const checkLadder = (col: string): string | undefined => {
    let prev: readonly [string, string, number] | undefined;
    for (const [name, [, row]] of ordered) {
      if (chartRowWithheld(spec.withheldField, row)) continue;
      const v = chartCellNumber(row, col);
      if (v === undefined) continue;
      if (v < 0)
        return `holds the negative value ${chartCellText(row, col)} at stage ${quoted(name)}; a funnel stage cannot be below zero`;
      if (prev !== undefined && v > prev[2] + 1e-9)
        return `is not nested: stage ${quoted(name)} (${chartCellText(row, col)}) exceeds earlier stage ${quoted(prev[0])} (${prev[1]})`;
      prev = [name, chartCellText(row, col), v];
    }
    return undefined;
  };
  const ladderErr =
    checkLadder(primaryField) ?? (refField === undefined ? undefined : checkLadder(refField));
  if (ladderErr !== undefined) return { problem: ladderErr };
  const stages: ChartMarkFunnelStage[] = ordered.map(([name, [i, row]]) => {
    const withheld = chartRowWithheld(spec.withheldField, row);
    return {
      name,
      primary: withheld ? undefined : chartCellNumber(row, primaryField),
      reference: withheld || refField === undefined ? undefined : chartCellNumber(row, refField),
      withheld,
      row: i,
    };
  });
  const incomplete = stages.filter((s) => !s.withheld && s.primary === undefined).length;
  return { held: { stages, unmatched, incomplete } };
};

const pairedRowsOf = (
  what: string,
  spec: ChartMarkRowMembers,
  rows: readonly ChartRow[],
): Read<ChartMarkPairedRows> => {
  const [firstField] = spec.yFields as readonly [string];
  const secondField = spec.series2 ?? '';
  if (secondField === '') return { held: { rows: [], incomplete: 0 } };
  const dup = duplicateKeyProblem(spec, rows, what);
  if (dup !== undefined) return { problem: dup };
  const out: ChartMarkPairedRow[] = rows.map((row, i) => {
    const withheld = chartRowWithheld(spec.withheldField, row);
    const first = withheld ? undefined : chartCellNumber(row, firstField);
    const second = withheld ? undefined : chartCellNumber(row, secondField);
    let interval: readonly [number, number] | undefined;
    if (!withheld && spec.interval !== undefined) {
      const lo = chartCellNumber(row, spec.interval.low);
      const hi = chartCellNumber(row, spec.interval.high);
      if (lo !== undefined && hi !== undefined) interval = [Math.min(lo, hi), Math.max(lo, hi)];
    }
    return { name: chartCellText(row, spec.xField), first, second, interval, withheld, row: i };
  });
  const incomplete = out.filter(
    (r) => !r.withheld && (r.first === undefined || r.second === undefined),
  ).length;
  return { held: { rows: out, incomplete } };
};

const waterfallStepsOf = (
  spec: ChartMarkRowMembers,
  rows: readonly ChartRow[],
): Read<ChartMarkWaterfallBars> => {
  const [valueField] = spec.yFields as readonly [string];
  const dup = duplicateKeyProblem(spec, rows, 'a waterfall gives each step one bar');
  if (dup !== undefined) return { problem: dup };
  const roles = new Map((spec.steps ?? []).map((s) => [s.key, s.kind]));
  let running = 0.0;
  let tainted = false;
  const bars: ChartMarkWaterfallBar[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const name = chartCellText(row, spec.xField);
    const kind = roles.get(name) ?? 'Delta';
    const withheld = chartRowWithheld(spec.withheldField, row);
    const value = withheld ? undefined : chartCellNumber(row, valueField);
    if (kind === 'Start' && i > 0)
      return {
        problem: `places Start step ${quoted(name)} after the opening step; Start may appear only first`,
      };
    if (withheld || value === undefined) {
      tainted = true;
      bars.push({ name, kind, value: undefined, from: running, to: running, withheld, row: i });
    } else if (kind === 'Start') {
      running = value;
      tainted = false;
      bars.push({ name, kind, value, from: 0.0, to: value, withheld: false, row: i });
    } else if (kind === 'Delta') {
      const from = running;
      running += value;
      bars.push({ name, kind, value, from, to: running, withheld: false, row: i });
    } else {
      const tol = 1e-6 * Math.max(1.0, Math.abs(running), Math.abs(value));
      if (!tainted && Math.abs(running - value) > tol)
        return {
          problem: `does not reconcile at ${quoted(name)}: the steps sum to ${canonicalSumText(running)}, not ${chartCellText(row, valueField)}`,
        };
      running = value;
      tainted = false;
      bars.push({ name, kind, value, from: 0.0, to: value, withheld: false, row: i });
    }
  }
  const incomplete = bars.filter((b) => !b.withheld && b.value === undefined).length;
  return { held: { bars, incomplete } };
};

const correspondencePointsOf = (
  spec: ChartMarkRowMembers,
  rows: readonly ChartRow[],
): Read<ChartMarkBiplotPoints> => {
  const [yField] = spec.yFields as readonly [string];
  const rowField = spec.rowField ?? '';
  const colField = spec.columnField ?? '';
  if (rowField === '' || colField === '') return { held: { points: [], incomplete: 0 } };
  const points: ChartMarkBiplotPoint[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const withheld = chartRowWithheld(spec.withheldField, row);
    const rName = chartCellText(row, rowField);
    const cName = chartCellText(row, colField);
    if (!withheld && rName !== '' && cName !== '')
      return {
        problem: `names both row ${quoted(rName)} and column ${quoted(cName)} on one row; give each row either a rowField label or a columnField label`,
      };
    const x = withheld ? undefined : chartCellNumber(row, spec.xField);
    const y = withheld ? undefined : chartCellNumber(row, yField);
    const pathOrder =
      withheld || spec.pathField === undefined ? undefined : chartCellNumber(row, spec.pathField);
    points.push({
      label: cName !== '' ? cName : rName,
      isColumn: cName !== '',
      x,
      y,
      pathOrder,
      withheld,
      row: i,
    });
  }
  const incomplete = points.filter(
    (p) => !p.withheld && (p.x === undefined || p.y === undefined),
  ).length;
  return { held: { points, incomplete } };
};

/** The rows of one of the mark kinds as what the kind draws, or what is wrong with them or
 * with the columns or members it names. */
export const chartMarkRows = (
  spec: ChartMarkRowMembers,
  rows: readonly ChartRow[],
): ChartMarkRows | { readonly problem: string } => {
  const problem =
    chartMarkFieldProblem(spec) ?? chartRegionProblem(spec) ?? chartPromotedSpecProblem(spec)?.[1];
  if (problem !== undefined) return { problem };
  const as = <K extends ChartMarkRows['kind'], T>(
    kind: K,
    read: Read<T>,
  ): { readonly kind: K; readonly held: T } | { readonly problem: string } =>
    'problem' in read ? read : { kind, held: read.held };
  switch (spec.kind) {
    case 'BoxPlot':
      return as('Boxes', groupsOf(spec, rows));
    case 'RangeBar':
      return as('Spans', lanesOf(spec, rows));
    case 'Treemap':
      return as('Tiles', tilesOf(spec, rows));
    case 'Choropleth':
      return as('Regions', placesOf(spec, rows));
    case 'Fan':
      return as('Fan', fanSlicesOf(spec, rows));
    case 'NestedFunnel':
      return as('Funnel', funnelStagesOf(spec, rows));
    case 'Dumbbell':
      return as('Dumbbells', pairedRowsOf('a dumbbell gives each category one pair', spec, rows));
    case 'Waterfall':
      return as('Waterfall', waterfallStepsOf(spec, rows));
    case 'Slope':
      return as('Slopes', pairedRowsOf('a slope chart gives each entity one line', spec, rows));
    case 'CorrespondenceMap':
      return as('Biplot', correspondencePointsOf(spec, rows));
    default:
      return as('Flows', flowsOf(spec, rows));
  }
};
