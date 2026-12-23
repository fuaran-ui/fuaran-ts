// @fuaran-ui/charts — boxes, spans, tiles and flows (Phase 3130, D95, WIRE_FORMAT §3.6.51).
//
// Four kinds whose marks are not a value a category: `BoxPlot`, `RangeBar`, `Treemap` and
// `Sankey`. `markRowsOf` reads the rows and says what is wrong with them, `geometry.ts`
// places tiles, nodes and ribbons, and this module draws them.
//
// A box plot and a range bar are drawn in the frame a `Bar` has, either way up, over one
// band a group (`LaneFrame`), so their margins, labels, ticks and titles are its own. A
// treemap and a flow diagram have no axis and take the whole width (`plainFrame`).
//
// Each arm answers with the marks a client steps through (`ChartReadout.marks`) in the
// order they are read, from the very numbers and words they were drawn with.
//
// D95 states every constant below, and `chart-lowering/marks/` pins them for every host.

import type {
  ChartMarkFlows,
  ChartMarkGroup,
  ChartMarkLane,
  ChartMarkLanes,
  ChartMarkRows,
  ChartMarkSpan,
  ChartMarkTile,
  ChartMarkTiles,
} from '@fuaran-ui/schema';
import { chartFlowNodes } from '@fuaran-ui/schema';
import type { DrawPoint, DrawStyle, Shape } from '@fuaran-ui/schema';

import { boundText, onCanvas, titleBlock } from './canvas.js';
import type { LayoutMeasures, Lowered } from './diagnostics.js';
import { UNMEASURED, plotUnitsOf } from './diagnostics.js';
import type { ChartReadoutMark } from './exploration.js';
import { stoplessReadout } from './exploration.js';
import type { Box, FlowNode } from './geometry.js';
import { flowIn, heightOf, sumOf, tilesIn, widthOf } from './geometry.js';
import { HEATMAP_CELL_GAP } from './heatmap.js';
import {
  AXIS_OPACITY,
  DATA_LABEL_FONT_SIZE,
  DATA_LABEL_PADDING,
  H,
  INK,
  LABEL_OPACITY,
  MARGIN_RIGHT,
  MARGIN_TOP,
  STACK_SEGMENT_GAP,
  SUBTITLE_FONT_SIZE,
  TEXT_LINE_HEIGHT_FACTOR,
  TICK_FONT_SIZE,
  TICK_LABEL_BASELINE_DY,
  W,
  colourFor,
  inkOn,
  r2,
} from './layout.js';
import { exactValueText } from './numberFormat.js';
import {
  TIP_SEPARATOR,
  circle,
  label,
  line,
  literal,
  polygon,
  rectangle,
  styleFill,
  styleFillOpacity,
  styleStroke,
  styleStrokeInk,
  textStyle,
  withFact,
  withTip,
  withheldStyle,
} from './shapes.js';
import type { ChartLowerSpec, ChartRow } from './spec.js';
import { INTERVAL_DASH, WITHHELD_WORD, factOf, stringOf } from './spec.js';
import {
  SUMMARY_MAX_NAME_CHARS,
  clampText,
  scaleClauses,
  summaryKindWords,
  summaryOf,
  withheldClause,
  withheldFlowsClause,
} from './summary.js';
import { textLineHeight, textWidth, truncateToWidth } from './textMetrics.js';

/** The parts of a mark's identity (`data-fuaran-mark`), joined as every mark's are: the
 * column first, then what tells its marks apart. */
export const markOf = (...parts: readonly string[]): string => parts.join('|');

/** What the four arms hand their caller. */
const laid = (
  spec: ChartLowerSpec,
  clauses: readonly string[],
  shapes: readonly Shape[],
  measure: () => LayoutMeasures,
  marks: () => readonly ChartReadoutMark[],
): Lowered => ({
  drawing: onCanvas(spec.title, summaryOf(clauses), shapes),
  measure,
  readout: () => stoplessReadout({ marks: marks() }),
});

/** A name as a summary says it. */
const said = (name: string): string => clampText(SUMMARY_MAX_NAME_CHARS, name);

/** "1 box", "2 boxes". */
const counted = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

/** The first of the least, and of the greatest, by `score`. */
const leastBy = <T>(held: readonly T[], score: (one: T) => number): T =>
  held.reduce((a, b) => (score(b) < score(a) ? b : a));
const greatestBy = <T>(held: readonly T[], score: (one: T) => number): T =>
  held.reduce((a, b) => (score(b) > score(a) ? b : a));

const released = 'released';

// ─── The frame a box plot and a range bar are drawn in ───────────────────────

/** The least length of a span along its axis, in drawing units. */
const SPAN_LEAST = 2.0;

/** How strongly a span is filled, so that two that overlap show that they do. */
const SPAN_OPACITY = 0.8;

/** A milestone's mark: a square on its corner, this far across. */
const MILESTONE_SIZE = 12.0;

/** How strongly a box is filled: its outline, its median and its whiskers are the ink's. */
const BOX_OPACITY = 0.35;

/** An outlier's radius. */
const OUTLIER_RADIUS = 3.0;

/** The most groups whose medians a summary names one by one. */
const MEDIANS_NAMED = 4;

/** One band a name in the frame of a `Bar`, upright or across. */
export interface LaneFrame {
  /** A value as every readout writes it. */
  readonly words: (v: number) => string;
  /** Where a value stands along the axis, and the axis's two ends. */
  readonly along: (v: number) => number;
  readonly ends: readonly [number, number];
  readonly centreOf: (lane: number) => number;
  /** How thick a mark is across its band. */
  readonly thickness: number;
  readonly horizontal: boolean;
  /** The marks, laid out upright, in the frame. */
  readonly paintedOver: (marks: readonly Shape[]) => readonly Shape[];
  readonly measure: () => LayoutMeasures;
}

/** Lays out a {@link LaneFrame} over names and the values its axis reaches. */
export type LaneFrameOf = (names: readonly string[], values: readonly number[]) => LaneFrame;

/** A mark as it is painted, and as a client reads it. */
type Drawn = readonly [Shape, ChartReadoutMark];

/** A lane chart's mark as a client reads it: laid out upright, and turned for a horizontal
 * chart. */
const laneMark = (
  frame: LaneFrame,
  markId: string,
  title: string,
  lines: ChartReadoutMark['lines'],
  state: ChartReadoutMark['state'],
  centre: number,
  thickness: number,
  a: number,
  b: number,
): ChartReadoutMark => {
  const [x0, x1] = [r2(centre - thickness / 2.0), r2(centre + thickness / 2.0)];
  // One of no length is still somewhere a reader can stand.
  const middle = (a + b) / 2.0;
  const reach = Math.max(SPAN_LEAST / 2.0, Math.abs(a - b) / 2.0);
  const [y0, y1] = [r2(middle - reach), r2(middle + reach)];
  return {
    markId,
    title,
    lines,
    state,
    ...(frame.horizontal ? { x0: y0, y0: x0, x1: y1, y1: x1 } : { x0, y0, x1, y1 }),
  };
};

/** A lane something is withheld in (D38): the placeholder's outline over the whole axis,
 * which is the same whatever is behind it. */
const withheldLane = (frame: LaneFrame, markId: string, name: string, centre: number): Drawn => {
  const [a, b] = [frame.along(frame.ends[0]), frame.along(frame.ends[1])];
  return [
    rectangle(
      r2(centre - frame.thickness / 2.0),
      Math.min(a, b),
      frame.thickness,
      r2(Math.abs(a - b)),
      undefined,
      withTip(name + TIP_SEPARATOR + WITHHELD_WORD, { ...withheldStyle(), markId }),
    ),
    laneMark(frame, markId, name, [['', WITHHELD_WORD]], 'withheld', centre, frame.thickness, a, b),
  ];
};

const lowerBoxes = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  { lanes: groups, incomplete }: ChartMarkLanes<ChartMarkGroup>,
  laneFrame: LaneFrameOf,
): Lowered => {
  const fields = spec.yFields;
  const median = fields[2]!;
  const outlierField = spec.outlierField ?? '';
  const frame = laneFrame(
    groups.map((g) => g.name),
    groups.flatMap(({ box, outliers }) => [
      ...(box === undefined ? [] : [box[0][0]!, box[0][4]!]),
      ...outliers.map(([v]) => v),
    ]),
  );
  const { words, along, thickness } = frame;
  const half = thickness / 2.0;
  const colour = colourFor(0);
  const ink = styleStrokeInk(AXIS_OPACITY, 1.0);

  const boxOf = (
    name: string,
    centre: number,
    [five, row]: NonNullable<ChartMarkGroup['box']>,
  ): Drawn => {
    const markId = markOf(median, name);
    const [least, q1, middle, q3, most] = five as [number, number, number, number, number];
    const level = (v: number, reach: number, paint: DrawStyle): Shape =>
      line(r2(centre - reach), along(v), r2(centre + reach), along(v), paint);
    const upper = Math.min(along(q1), along(q3));
    const lower = Math.max(along(q1), along(q3));
    const outline = (paint: DrawStyle): Shape =>
      rectangle(
        r2(centre - half),
        upper,
        thickness,
        Math.max(1.0, r2(lower - upper)),
        undefined,
        paint,
      );
    const tip = [
      name,
      `median ${words(middle)}`,
      `quartiles ${words(q1)}${INTERVAL_DASH}${words(q3)}`,
      `range ${words(least)}${INTERVAL_DASH}${words(most)}`,
    ].join(TIP_SEPARATOR);
    return [
      {
        kind: 'Group',
        children: [
          line(centre, along(least), centre, along(q1), ink),
          line(centre, along(q3), centre, along(most), ink),
          level(least, half / 2.0, ink),
          level(most, half / 2.0, ink),
          outline(styleFillOpacity(colour, BOX_OPACITY)),
          outline({ ...ink, ...styleFill('none') }),
          level(middle, half, styleStroke(INK, 2.0)),
        ],
        style: withFact(factOf(spec.factField, rows[row]!), withTip(tip, { markId })),
      },
      laneMark(
        frame,
        markId,
        name,
        five.map((v, k) => [fields[k]!, words(v)] as const),
        released,
        centre,
        thickness,
        along(least),
        along(most),
      ),
    ];
  };

  const outlierOf = (
    { name, box }: ChartMarkGroup,
    centre: number,
    [v, row]: readonly [number, number],
  ): Drawn => {
    const markId = markOf(outlierField, name, stringOf(rows[row]!, outlierField));
    const y = along(v);
    const paint = withTip(`${name}${TIP_SEPARATOR}outlier ${words(v)}`, {
      ...styleFill(colour),
      markId,
    });
    return [
      circle(
        centre,
        y,
        OUTLIER_RADIUS,
        box?.[1] === row ? paint : withFact(factOf(spec.factField, rows[row]!), paint),
      ),
      laneMark(
        frame,
        markId,
        name,
        [[outlierField, words(v)]],
        released,
        centre,
        2.0 * OUTLIER_RADIUS,
        y - OUTLIER_RADIUS,
        y + OUTLIER_RADIUS,
      ),
    ];
  };

  const marks = groups.flatMap((g, i): Drawn[] => {
    const centre = frame.centreOf(i);
    return [
      ...(g.withheld ? [withheldLane(frame, markOf(median, g.name), g.name, centre)] : []),
      ...(g.box === undefined ? [] : [boxOf(g.name, centre, g.box)]),
      ...[...g.outliers].sort((a, b) => a[0] - b[0]).map((held) => outlierOf(g, centre, held)),
    ];
  });

  const medians = groups.flatMap(({ name, box }) =>
    box === undefined ? [] : [[name, box[0][2]!] as const],
  );
  const outliers = groups.reduce((sum, g) => sum + g.outliers.length, 0);
  const medianWords = (): string => {
    if (medians.length === 0) return outliers === 0 ? 'No values' : 'No boxes';
    if (medians.length <= MEDIANS_NAMED)
      return `Medians ${medians.map(([name, v]) => `${said(name)} ${words(v)}`).join(', ')}`;
    const low = leastBy(medians, ([, v]) => v);
    const high = greatestBy(medians, ([, v]) => v);
    return `Medians from ${words(low[1])} (${said(low[0])}) to ${words(high[1])} (${said(high[0])})`;
  };
  const clauses = [
    `${summaryKindWords(spec.kind, false, [])} by ${said(spec.xField)}`,
    counted(groups.length, 'group', 'groups'),
    ...scaleClauses('Value axis', spec.yScale),
    medianWords(),
    ...(outliers > 0 ? [counted(outliers, 'outlier', 'outliers')] : []),
    ...(incomplete > 0 ? [counted(incomplete, 'row without a box', 'rows without a box')] : []),
    ...withheldClause(groups.filter((g) => g.withheld).length),
  ];
  return laid(spec, clauses, frame.paintedOver(marks.map(([shape]) => shape)), frame.measure, () =>
    marks.map(([, mark]) => mark),
  );
};

const lowerSpans = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  { lanes, incomplete }: ChartMarkLanes<ChartMarkLane>,
  laneFrame: LaneFrameOf,
): Lowered => {
  const [fromField, tillField] = spec.yFields as readonly [string, string];
  const spans = lanes.flatMap(({ name, spans: held }) => held.map((span) => [name, span] as const));
  const frame = laneFrame(
    lanes.map((lane) => lane.name),
    spans.flatMap(([, { from, to }]) => [from, to]),
  );
  const { words, along, thickness } = frame;
  const colour = colourFor(0);

  const spanOf = (name: string, centre: number, span: ChartMarkSpan): Drawn => {
    const row = rows[span.row]!;
    const markId = markOf(fromField, name, stringOf(row, fromField), stringOf(row, tillField));
    const [from, till] = [words(span.from), words(span.to)];
    const moment = span.from === span.to;
    const [a, b] = [along(span.from), along(span.to)];
    const paint = (style: DrawStyle): DrawStyle =>
      withFact(
        factOf(spec.factField, row),
        withTip(name + TIP_SEPARATOR + (moment ? from : from + INTERVAL_DASH + till), {
          ...style,
          markId,
        }),
      );
    const markOver = (across: number, start: number, end: number): ChartReadoutMark =>
      laneMark(
        frame,
        markId,
        name,
        [
          [fromField, from],
          [tillField, till],
        ],
        released,
        centre,
        across,
        start,
        end,
      );
    if (moment) {
      const half = Math.min(MILESTONE_SIZE / 2.0, Math.max(SPAN_LEAST / 2.0, thickness / 2.0));
      return [
        polygon(
          [
            { x: centre, y: r2(a - half) },
            { x: r2(centre + half), y: a },
            { x: centre, y: r2(a + half) },
            { x: r2(centre - half), y: a },
          ],
          paint({ ...styleStrokeInk(1.0, 1.0), ...styleFill(colour) }),
        ),
        markOver(2.0 * half, a - half, a + half),
      ];
    }
    // Two that meet are a gap apart, which each gives half of.
    const length = Math.max(SPAN_LEAST, Math.abs(a - b) - STACK_SEGMENT_GAP);
    const start = (a + b) / 2.0 - length / 2.0;
    return [
      rectangle(
        r2(centre - thickness / 2.0),
        r2(start),
        thickness,
        r2(length),
        undefined,
        paint(styleFillOpacity(colour, SPAN_OPACITY)),
      ),
      markOver(thickness, start, start + length),
    ];
  };

  const marks = lanes.flatMap((lane, i): Drawn[] => {
    const centre = frame.centreOf(i);
    return [
      ...(lane.withheld > 0
        ? [withheldLane(frame, markOf(fromField, lane.name), lane.name, centre)]
        : []),
      ...[...lane.spans]
        .sort((a, b) => a.from - b.from)
        .map((span) => spanOf(lane.name, centre, span)),
    ];
  });

  const moments = spans.filter(([, { from, to }]) => from === to).length;
  const extent = (): string => {
    if (spans.length === 0) return 'No values';
    const first = leastBy(spans, ([, span]) => span.from);
    const last = greatestBy(spans, ([, span]) => span.to);
    return `From ${words(first[1].from)} (${said(first[0])}) to ${words(last[1].to)} (${said(last[0])})`;
  };
  const clauses = [
    `${summaryKindWords(spec.kind, false, [])} by ${said(spec.xField)}`,
    [
      counted(lanes.length, 'group', 'groups'),
      ...(spans.length > moments ? [counted(spans.length - moments, 'span', 'spans')] : []),
      ...(moments > 0 ? [counted(moments, 'milestone', 'milestones')] : []),
    ].join(', '),
    ...(spec.yScale?.kind === 'FitData' ? [] : scaleClauses('Value axis', spec.yScale)),
    extent(),
    ...(incomplete > 0 ? [counted(incomplete, 'row without a span', 'rows without a span')] : []),
    ...withheldClause(lanes.reduce((sum, lane) => sum + lane.withheld, 0)),
  ];
  return laid(spec, clauses, frame.paintedOver(marks.map(([shape]) => shape)), frame.measure, () =>
    marks.map(([, mark]) => mark),
  );
};

// ─── The frame a treemap and a flow diagram are drawn in ─────────────────────

/** The canvas under the title, and a line at its foot for what the picture leaves out. */
interface PlainFrame {
  readonly box: Box;
  /** The note and then the titles, over the marks. */
  readonly above: readonly Shape[];
}

const plainFrame = (spec: ChartLowerSpec, note: readonly string[]): PlainFrame => {
  const lineHeight = textLineHeight(TICK_FONT_SIZE, TEXT_LINE_HEIGHT_FACTOR);
  const [x0, x1] = [MARGIN_RIGHT, W - MARGIN_RIGHT];
  const foot = H - MARGIN_RIGHT;
  const top =
    MARGIN_TOP +
    (spec.subtitle === undefined
      ? 0.0
      : textLineHeight(SUBTITLE_FONT_SIZE, TEXT_LINE_HEIGHT_FACTOR));
  const { titleShapes, subtitleShapes } = titleBlock(spec.title, spec.subtitle, x0, x1);
  return {
    box: { x0, y0: r2(top), x1, y1: r2(note.length === 0 ? foot : foot - lineHeight) },
    above: [
      ...(note.length === 0
        ? []
        : [
            label(
              r2(x0),
              r2(foot + TICK_LABEL_BASELINE_DY),
              boundText(TICK_FONT_SIZE, x1 - x0, literal(note.join(', '))),
              textStyle(LABEL_OPACITY, 'Start', TICK_FONT_SIZE, 'Normal'),
            ),
          ]),
      ...titleShapes,
      ...subtitleShapes,
    ],
  };
};

/** The space between a tile's edge and its words. */
const TILE_PADDING = 5.0;

/** The least of a tile, a node or a ribbon that is drawn, in drawing units: a value too
 * small to see is still there. */
const LEAST_DRAWN = 1.0;

/** The type size of a tile's and a node's words, and the height of a line of them. */
const WORD_SIZE = DATA_LABEL_FONT_SIZE;
const WORD_LINE = textLineHeight(WORD_SIZE, TEXT_LINE_HEIGHT_FACTOR);

const shareWords = (share: number): string =>
  exactValueText({ kind: 'Percent', decimals: 1 }, share);

/** A treemap's group, or all of it where it has none. */
interface TileGroup {
  readonly name: string;
  readonly colour: string;
  readonly tiles: readonly ChartMarkTile[];
  readonly total: number;
}

/** A box drawn in from its neighbours by half the gap, and never away to nothing nor out of
 * the `plot`. */
const drawnBox = (plot: Box, box: Box): Box => {
  const inset = (edge: number, a: number, b: number): readonly [number, number] => {
    const half = Math.min(HEATMAP_CELL_GAP / 2.0, Math.max(0.0, (b - a - LEAST_DRAWN) / 2.0));
    const from = Math.min(a + half, edge - LEAST_DRAWN);
    return [r2(from), r2(Math.max(from + LEAST_DRAWN, b - half))];
  };
  const [x0, x1] = inset(plot.x1, box.x0, box.x1);
  const [y0, y1] = inset(plot.y1, box.y0, box.y1);
  return { x0, y0, x1, y1 };
};

const lowerTiles = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  { tiles: held, withheld, empty }: ChartMarkTiles,
): Lowered => {
  const valueField = spec.yFields[0]!;
  const { groupField } = spec;
  const words = (v: number): string => exactValueText(spec.valueFormat, v);
  const totalOf = (tiles: readonly ChartMarkTile[]): number =>
    sumOf(tiles.map((tile) => tile.value));
  const total = totalOf(held);
  /** What a mark's words call a share of, where something is withheld from the total. */
  const ofTotal = withheld > 0 ? 'of total shown' : 'of total';
  const frame = plainFrame(spec, [
    ...(held.length === 0 ? ['no values'] : []),
    ...withheldClause(withheld),
  ]);

  // One tile a group, and in it one a member; a treemap without groups is one group that
  // says nothing of itself.
  const members = new Map<string, ChartMarkTile[]>();
  for (const tile of held) {
    const group = members.get(tile.group);
    if (group === undefined) members.set(tile.group, [tile]);
    else group.push(tile);
  }
  const groups = [...members].map(
    ([name, tiles], g): TileGroup => ({
      name,
      colour: colourFor(g),
      tiles,
      total: totalOf(tiles),
    }),
  );
  const strip = WORD_LINE + 2.0 * DATA_LABEL_PADDING;

  /** A group's name and the box it stands in, where it is named. */
  type Header = readonly [string, Box];
  const laidGroups = tilesIn(
    frame.box,
    groups.map((g) => g.total),
  )
    .map((box, g): readonly [TileGroup, Box, Header | undefined] => {
      const group = groups[g]!;
      if (groupField === undefined) return [group, box, undefined];
      const inner = drawnBox(frame.box, box);
      const name = truncateToWidth(WORD_SIZE, widthOf(inner) - 2.0 * TILE_PADDING, group.name);
      // The name takes a strip of the group's own, where that leaves its tiles the greater
      // part, and is cut to it; else the group goes unnamed.
      return heightOf(inner) >= 3.0 * strip && (name === group.name || name.length > 3)
        ? [group, { ...inner, y0: r2(inner.y0 + strip) }, [name, inner]]
        : [group, inner, undefined];
    })
    .sort(([a], [b]) => b.total - a.total);
  const named = laidGroups.flatMap(([group, , header]) =>
    header === undefined ? [] : [[group, header] as const],
  );
  const headers = named.map(
    ([, [name, inner]]): Shape =>
      label(
        r2(inner.x0 + TILE_PADDING),
        r2(inner.y0 + DATA_LABEL_PADDING + WORD_LINE - textLineHeight(WORD_SIZE, 0.25)),
        literal(name),
        textStyle(undefined, 'Start', WORD_SIZE, 'Loud'),
      ),
  );

  const wantsValue = spec.dataLabels === 'Ends';
  const tileOf = (
    group: TileGroup,
    tile: ChartMarkTile,
    box: Box,
  ): readonly [Shape, ChartReadoutMark, number] => {
    const value = words(tile.value);
    const share = shareWords(tile.value / total);
    const own = groupField === undefined ? [] : [group.name];
    const markId = markOf(valueField, ...own, tile.label);
    const fits = (lines: number, text: string): boolean =>
      textWidth(WORD_SIZE, text) <= widthOf(box) - 2.0 * TILE_PADDING &&
      WORD_LINE * lines <= heightOf(box) - 2.0 * TILE_PADDING;
    const drawnWords = !fits(1, tile.label)
      ? []
      : wantsValue && fits(2, value)
        ? [tile.label, value]
        : [tile.label];
    const labels = drawnWords.map((text, k) =>
      label(
        r2(box.x0 + TILE_PADDING),
        r2(box.y0 + TILE_PADDING + WORD_LINE * (k + 1) - textLineHeight(WORD_SIZE, 0.25)),
        literal(text),
        {
          ...textStyle(undefined, 'Start', WORD_SIZE, 'Normal'),
          ...styleFill(inkOn(group.colour)),
        },
      ),
    );
    return [
      {
        kind: 'Group',
        children: [
          rectangle(
            box.x0,
            box.y0,
            r2(widthOf(box)),
            r2(heightOf(box)),
            undefined,
            styleFill(group.colour),
          ),
          ...labels,
        ],
        style: withFact(
          factOf(spec.factField, rows[tile.row]!),
          withTip([...own, tile.label, value, `${share} ${ofTotal}`].join(TIP_SEPARATOR), {
            markId,
          }),
        ),
      },
      {
        markId,
        title: tile.label,
        lines: [
          ...(groupField === undefined ? [] : [[groupField, group.name] as const]),
          [valueField, value],
          [ofTotal, share],
        ],
        state: released,
        ...box,
      },
      labels.length,
    ];
  };
  const tiles = laidGroups.flatMap(([group, box]) => {
    const placed = tilesIn(
      box,
      group.tiles.map((tile) => tile.value),
    );
    return group.tiles
      .map((tile, i) => [tile, placed[i]!] as const)
      .sort(([a], [b]) => b.value - a.value)
      .map(([tile, own]) => tileOf(group, tile, drawnBox(frame.box, own)));
  });

  const totals = (): string[] => {
    if (held.length === 0) return ['No values'];
    const largest = greatestBy(held, (tile) => tile.value);
    return [
      `${withheld > 0 ? 'Total shown' : 'Total'} ${words(total)}`,
      `Largest ${said(largest.label)}, ${shareWords(largest.value / total)} ${ofTotal}`,
    ];
  };
  const clauses = [
    `${summaryKindWords(spec.kind, false, [])} of ${said(valueField)} by ${said(spec.xField)}`,
    counted(held.length, 'tile', 'tiles') +
      (groupField === undefined ? '' : ` in ${counted(groups.length, 'group', 'groups')}`),
    ...totals(),
    ...(empty > 0 ? [counted(empty, 'row of no size', 'rows of no size')] : []),
    ...withheldClause(withheld),
  ];
  return laid(
    spec,
    clauses,
    [...tiles.map(([shape]) => shape), ...headers, ...frame.above],
    () => ({
      ...UNMEASURED,
      truncatedCategoryLabels: named.filter(([group, [name]]) => name !== group.name).length,
      suppressedDataLabels:
        tiles.length * (wantsValue ? 2 : 1) -
        tiles.reduce((sum, [, , labels]) => sum + labels, 0) +
        (groupField === undefined ? 0 : groups.length - named.length),
      plotUnits: plotUnitsOf(widthOf(frame.box), heightOf(frame.box)),
    }),
    () => tiles.map(([, mark]) => mark),
  );
};

/** How wide a node is. */
const FLOW_NODE_WIDTH = 14.0;

/** The gap between two nodes of a column, where there is room for it. */
const FLOW_NODE_GAP = 12.0;

/** How strongly a ribbon is filled, so that one shows through another. */
const RIBBON_OPACITY = 0.35;

const lowerFlows = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  { flows, withheld, empty }: ChartMarkFlows,
): Lowered => {
  const [targetField, valueField] = spec.yFields as readonly [string, string];
  const words = (v: number): string => exactValueText(spec.valueFormat, v);
  const names = chartFlowNodes(flows);
  const placeOf = new Map(names.map((name, i) => [name, i] as const));
  const frame = plainFrame(spec, [
    ...(flows.length === 0 ? ['no values'] : []),
    ...withheldFlowsClause(withheld.length),
  ]);
  const { box } = frame;
  const links = flows.map(({ source, target, value }) => ({
    from: placeOf.get(source)!,
    into: placeOf.get(target)!,
    value,
  }));
  const layout = flowIn(box.y0, box.y1, FLOW_NODE_GAP, names.length, links);
  const pitch = layout.columns > 1 ? (widthOf(box) - FLOW_NODE_WIDTH) / (layout.columns - 1) : 0.0;
  const left = (node: number): number => r2(box.x0 + pitch * layout.nodes[node]!.column);
  const right = (node: number): number => r2(left(node) + FLOW_NODE_WIDTH);

  const ribbons = flows.map(({ source, target, value, rows: own }, k): Drawn => {
    const ribbon = layout.ribbons[k]!;
    const [x0, x1] = [right(links[k]!.from), left(links[k]!.into)];
    const middle = r2((x0 + x1) / 2.0);
    const thick = Math.max(LEAST_DRAWN, ribbon.thickness);
    const [y0, y1] = [r2(ribbon.fromY), r2(ribbon.intoY)];
    const [y2, y3] = [r2(ribbon.fromY + thick), r2(ribbon.intoY + thick)];
    const markId = markOf(valueField, source, target);
    const title = `${source} to ${target}`;
    const p = (x: number, y: number): DrawPoint => ({ x, y });
    return [
      {
        kind: 'Curve',
        commands: [
          { kind: 'MoveTo', to: p(x0, y0) },
          { kind: 'CubicTo', control1: p(middle, y0), control2: p(middle, y1), to: p(x1, y1) },
          { kind: 'LineTo', to: p(x1, y3) },
          { kind: 'CubicTo', control1: p(middle, y3), control2: p(middle, y2), to: p(x0, y2) },
          { kind: 'Close' },
        ],
        style: withFact(
          own.length === 1 ? factOf(spec.factField, rows[own[0]!]!) : undefined,
          withTip(title + TIP_SEPARATOR + words(value), {
            ...styleFillOpacity(colourFor(links[k]!.from), RIBBON_OPACITY),
            markId,
          }),
        ),
      },
      {
        markId,
        title,
        lines: [[valueField, words(value)]],
        state: released,
        x0,
        y0: Math.min(y0, y1),
        x1,
        y1: Math.max(y2, y3),
        ribbon: { fromY: y0, intoY: y1, thickness: r2(thick) },
      },
    ];
  });

  /** A node's two totals in words: one where nothing enters or nothing leaves, or where
   * they are the same. */
  const through = (node: FlowNode): ChartReadoutMark['lines'] => {
    const [into, out] = [words(node.in), words(node.out)];
    if (node.in <= 0.0) return [['out', out]];
    if (node.out <= 0.0) return [['in', into]];
    return into === out
      ? [['through', into]]
      : [
          ['in', into],
          ['out', out],
        ];
  };
  const nodes = names.map((name, i): Drawn => {
    const node = layout.nodes[i]!;
    const markId = markOf(spec.xField, name);
    const y = r2(node.y0);
    const tall = r2(Math.max(LEAST_DRAWN, node.y1 - node.y0));
    const lines = through(node);
    return [
      rectangle(
        left(i),
        y,
        FLOW_NODE_WIDTH,
        tall,
        undefined,
        withTip([name, ...lines.map(([word, v]) => `${word} ${v}`)].join(TIP_SEPARATOR), {
          ...styleFill(colourFor(i)),
          markId,
        }),
      ),
      {
        markId,
        title: name,
        lines,
        state: released,
        x0: left(i),
        y0: y,
        x1: right(i),
        y1: r2(y + tall),
      },
    ];
  });

  const wantsValue = spec.dataLabels === 'Ends';
  const labels: (readonly [Shape, number])[] = [];
  // The names, each beside its node, on the side the picture has more of: the thicker
  // first, and one that would meet a node or a name already there is left out.
  const taken: Box[] = nodes.map(([, mark]) => mark);
  for (const i of names
    .map((_, node) => node)
    .sort((a, b) => layout.nodes[b]!.size - layout.nodes[a]!.size)) {
    const node = layout.nodes[i]!;
    const onRight = 2 * node.column < layout.columns - 1;
    const middle = (node.y0 + node.y1) / 2.0;
    const attempt = (text: string): Shape | undefined => {
      const wide = textWidth(WORD_SIZE, text);
      const x0 = onRight ? right(i) + TILE_PADDING : left(i) - TILE_PADDING - wide;
      const y0 = middle - WORD_LINE / 2.0;
      const own: Box = { x0, y0, x1: x0 + wide, y1: y0 + WORD_LINE };
      if (
        own.x0 < box.x0 ||
        own.x1 > box.x1 ||
        taken.some(
          (other) =>
            own.x0 < other.x1 && other.x0 < own.x1 && own.y0 < other.y1 && other.y0 < own.y1,
        )
      )
        return undefined;
      taken.push(own);
      return label(
        r2(onRight ? own.x0 : own.x1),
        r2(middle + TICK_LABEL_BASELINE_DY),
        literal(text),
        textStyle(undefined, onRight ? 'Start' : 'End', WORD_SIZE, 'Normal'),
      );
    };
    const whole = wantsValue ? attempt(names[i]! + TIP_SEPARATOR + words(node.size)) : undefined;
    const shape = whole ?? attempt(names[i]!);
    if (shape !== undefined) labels.push([shape, whole === undefined ? 1 : 2]);
  }

  const touched = new Set(withheld.flat());
  const uneven = names.flatMap((name, i) => {
    const node = layout.nodes[i]!;
    return node.in > 0.0 &&
      node.out > 0.0 &&
      words(node.in) !== words(node.out) &&
      !touched.has(name)
      ? [`${said(name)} takes in ${words(node.in)} and gives out ${words(node.out)}`]
      : [];
  });
  const totals = (): string[] => {
    if (flows.length === 0) return ['No values'];
    const largest = greatestBy(flows, (flow) => flow.value);
    const total = sumOf(layout.nodes.map((node) => Math.max(0.0, node.out - node.in)));
    return [
      `Largest ${said(largest.source)} to ${said(largest.target)}, ${words(largest.value)}`,
      `${withheld.length === 0 ? 'Total' : 'Total shown'} ${words(total)}`,
    ];
  };
  const clauses = [
    `${summaryKindWords(spec.kind, false, [])} of ${said(valueField)} from ${said(spec.xField)} to ${said(targetField)}`,
    `${counted(names.length, 'node', 'nodes')}, ${counted(flows.length, 'flow', 'flows')}`,
    ...totals(),
    ...(uneven.length === 0
      ? []
      : [
          uneven[0]! +
            (uneven.length === 1 ? '' : `, and ${uneven.length - 1} more do not balance`),
        ]),
    ...(empty > 0 ? [counted(empty, 'row of no size', 'rows of no size')] : []),
    ...withheldFlowsClause(withheld.length),
  ];
  return laid(
    spec,
    clauses,
    [
      ...ribbons
        .map(([shape], k) => [shape, flows[k]!.value] as const)
        .sort(([, a], [, b]) => b - a)
        .map(([shape]) => shape),
      ...nodes.map(([shape]) => shape),
      ...labels.map(([shape]) => shape),
      ...frame.above,
    ],
    () => ({
      ...UNMEASURED,
      suppressedDataLabels:
        names.length * (wantsValue ? 2 : 1) - labels.reduce((sum, [, lines]) => sum + lines, 0),
      plotUnits: plotUnitsOf(widthOf(box), heightOf(box)),
    }),
    () => {
      // Column by column from the top, each node and then what leaves it, from the top.
      const leaving = names.map((): number[] => []);
      links.forEach(({ from }, k) => leaving[from]!.push(k));
      return names
        .map((_, i) => i)
        .sort((a, b) => {
          const [m, n] = [layout.nodes[a]!, layout.nodes[b]!];
          return m.column - n.column || m.y0 - n.y0;
        })
        .flatMap((i) => [
          nodes[i]![1],
          ...leaving[i]!.sort((a, b) => layout.ribbons[a]!.fromY - layout.ribbons[b]!.fromY).map(
            (k) => ribbons[k]![1],
          ),
        ]);
    },
  );
};

/** One of the four kinds, drawn from what its rows hold. */
export const lowerMarks = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  read: ChartMarkRows,
  laneFrame: LaneFrameOf,
): Lowered => {
  switch (read.kind) {
    case 'Boxes':
      return lowerBoxes(spec, rows, read.held, laneFrame);
    case 'Spans':
      return lowerSpans(spec, rows, read.held, laneFrame);
    case 'Tiles':
      return lowerTiles(spec, rows, read.held);
    case 'Flows':
      return lowerFlows(spec, rows, read.held);
  }
};
