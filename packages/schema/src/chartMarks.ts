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

/** What the rows of one of the five kinds hold. */
export type ChartMarkRows =
  | { readonly kind: 'Boxes'; readonly held: ChartMarkLanes<ChartMarkGroup> }
  | { readonly kind: 'Spans'; readonly held: ChartMarkLanes<ChartMarkLane> }
  | { readonly kind: 'Tiles'; readonly held: ChartMarkTiles }
  | { readonly kind: 'Flows'; readonly held: ChartMarkFlows }
  | { readonly kind: 'Regions'; readonly held: ChartMarkPlaces };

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

/** The rows of one of the five kinds as what the kind draws, or what is wrong with them or
 * with the columns it names. */
export const chartMarkRows = (
  spec: ChartMarkRowMembers,
  rows: readonly ChartRow[],
): ChartMarkRows | { readonly problem: string } => {
  const problem = chartMarkFieldProblem(spec) ?? chartRegionProblem(spec);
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
    default:
      return as('Flows', flowsOf(spec, rows));
  }
};
