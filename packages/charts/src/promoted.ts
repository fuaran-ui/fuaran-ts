// @fuaran-ui/charts — six statistical and comparison chart kinds (Phase 2656, D106,
// WIRE_FORMAT §3.6.53): `Fan`, `NestedFunnel`, `Dumbbell`, `Waterfall`, `Slope`,
// `CorrespondenceMap`.
//
// Byte-identical twin of `Charts.fs` (`lowerFan`, `lowerNestedFunnel`, `lowerDumbbell`,
// `lowerWaterfall`, `lowerSlope`, `lowerCorrespondenceMap`).

import type {
  ChartLegendPosition,
  ChartMarkBiplotPoints,
  ChartMarkFanSlices,
  ChartMarkFunnelStages,
  ChartMarkPairedRows,
  ChartMarkWaterfallBars,
  CurveCommand,
  DrawPoint,
  Shape,
  TextAnchor,
  TextSource,
} from '@fuaran-ui/schema';

import { boundText, titleBlock } from './canvas.js';
import type { LayoutMeasures, Lowered } from './diagnostics.js';
import { UNMEASURED, plotUnitsOf } from './diagnostics.js';
import type { ChartReadoutMark } from './exploration.js';
import { stoplessReadout } from './exploration.js';
import type { Box } from './geometry.js';
import { heightOf, widthOf } from './geometry.js';
import { RAMP_LABEL_INK } from './heatmap.js';
import {
  AXIS_OPACITY,
  DATA_LABEL_FONT_SIZE,
  GRID_OPACITY,
  H,
  INK,
  LABEL_OPACITY,
  MARGIN_BOTTOM,
  MARGIN_RIGHT,
  MARGIN_TOP,
  SUBTITLE_FONT_SIZE,
  TEXT_LINE_HEIGHT_FACTOR,
  TICK_FONT_SIZE,
  TICK_LABEL_BASELINE_DY,
  W,
  WEDGE_GAP_DEGREES,
  colourFor,
  niceDomain,
  r2,
} from './layout.js';
import type { LaneFrame, LaneFrameOf } from './marks.js';
import { exactValueText } from './numberFormat.js';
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
  withTip,
  withheldStyle,
} from './shapes.js';
import type { ChartLowerSpec, ChartRow } from './spec.js';
import { MISSING_WORDS, WITHHELD_WORD, capitalise, factOf } from './spec.js';
import {
  SUMMARY_MAX_NAME_CHARS,
  clampText,
  scaleClauses,
  summaryKindWords,
  summaryOf,
  withheldClause,
} from './summary.js';
import { textLineHeight, textWidth, truncateToWidth } from './textMetrics.js';
import { onCanvas } from './canvas.js';

const PIE_RADIUS = 130.0;
const LEAST_DRAWN = 1.0;
const SPAN_LEAST = 2.0;

export interface SlopeAxis {
  readonly ticks: readonly (readonly [number, string])[];
  readonly niceLo: number;
  readonly niceHi: number;
  readonly place: (v: number) => number;
  readonly words: (v: number) => string;
}

export type SlopeAxisOf = (lo: number, hi: number) => SlopeAxis;

const markOf = (...parts: readonly string[]): string => parts.join('|');

const said = (name: string): string => clampText(SUMMARY_MAX_NAME_CHARS, name);

const counted = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

const shareWords = (share: number): string =>
  exactValueText({ kind: 'Percent', decimals: 1 }, share);

const signedWords = (words: (v: number) => string, v: number): string =>
  v > 0.0 ? `+${words(v)}` : words(v);

const axisTitleOf = (
  declared: TextSource | undefined,
  fallbackField: string,
): TextSource | undefined =>
  declared !== undefined
    ? declared
    : fallbackField === ''
      ? undefined
      : literal(capitalise(fallbackField));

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

interface PlainFrame {
  readonly box: Box;
  readonly note: readonly Shape[];
  readonly titles: readonly Shape[];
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
    note:
      note.length === 0
        ? []
        : [
            label(
              r2(x0),
              r2(foot + TICK_LABEL_BASELINE_DY),
              boundText(TICK_FONT_SIZE, x1 - x0, literal(note.join(', '))),
              textStyle(LABEL_OPACITY, 'Start', TICK_FONT_SIZE, 'Normal'),
            ),
          ],
    titles: [...titleShapes, ...subtitleShapes],
  };
};

type Swatch =
  | { readonly kind: 'Fill'; readonly colour: string }
  | { readonly kind: 'Dot'; readonly colour: string }
  | { readonly kind: 'HollowSquare'; readonly colour: string }
  | { readonly kind: 'Dashed'; readonly colour: string };

const polarPt = (cx: number, cy: number, radius: number, a: number): DrawPoint => ({
  x: r2(cx + radius * Math.cos(a)),
  y: r2(cy + radius * Math.sin(a)),
});

const polarArcCubics = (
  cx: number,
  cy: number,
  radius: number,
  a0: number,
  a1: number,
): CurveCommand[] => {
  const segments = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 2.0) - 1e-9));
  const out: CurveCommand[] = [];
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
    out.push({ kind: 'CubicTo', control1: c1, control2: c2, to: polarPt(cx, cy, radius, t1) });
  }
  return out;
};

const polarWedge = (
  cx: number,
  cy: number,
  inner: number,
  outer: number,
  a0: number,
  a1: number,
): CurveCommand[] => [
  { kind: 'MoveTo', to: polarPt(cx, cy, outer, a0) },
  ...polarArcCubics(cx, cy, outer, a0, a1),
  { kind: 'LineTo', to: polarPt(cx, cy, inner, a1) },
  ...polarArcCubics(cx, cy, inner, a1, a0),
  { kind: 'Close' },
];

const polarRing = (
  cx: number,
  cy: number,
  inner: number,
  outer: number,
  a0: number,
): CurveCommand[] => {
  const a1 = a0 + 2.0 * Math.PI;
  return [
    { kind: 'MoveTo', to: polarPt(cx, cy, outer, a0) },
    ...polarArcCubics(cx, cy, outer, a0, a1),
    { kind: 'Close' },
    { kind: 'MoveTo', to: polarPt(cx, cy, inner, a1) },
    ...polarArcCubics(cx, cy, inner, a1, a0),
    { kind: 'Close' },
  ];
};

const curveShape = (commands: readonly CurveCommand[], style: Shape['style']): Shape => ({
  kind: 'Curve',
  commands,
  style,
});

const promotedLegendPos = (declared: ChartLegendPosition | undefined): ChartLegendPosition =>
  declared === 'None'
    ? 'None'
    : declared === 'Bottom'
      ? 'Bottom'
      : declared === 'Right'
        ? 'Right'
        : 'Top';

const drawSwatch = (x: number, midY: number, sw: Swatch): Shape => {
  switch (sw.kind) {
    case 'Fill':
      return rectangle(r2(x), r2(midY - 4.5), 9.0, 9.0, undefined, styleFill(sw.colour));
    case 'Dot':
      return circle(r2(x + 4.5), r2(midY), 4.0, styleFill(sw.colour));
    case 'HollowSquare':
      return rectangle(r2(x + 1.0), r2(midY - 3.5), 7.0, 7.0, undefined, {
        ...styleStroke(sw.colour, 1.75),
        ...styleFill('none'),
      });
    case 'Dashed':
      return line(r2(x), r2(midY), r2(x + 12.0), r2(midY), {
        ...styleStroke(sw.colour, 1.75),
        strokeDash: [4.0, 3.0],
      });
  }
};

const promotedLegend = (
  declared: ChartLegendPosition | undefined,
  box: Box,
  items: readonly (readonly [Swatch, string])[],
): readonly [Box, readonly Shape[], number, ChartLegendPosition] => {
  const pos = promotedLegendPos(declared);
  if (pos === 'None' || items.length === 0) return [box, [], 0, 'None'];
  const fs = TICK_FONT_SIZE;
  const lh = textLineHeight(fs, TEXT_LINE_HEIGHT_FACTOR);
  const swatchW = 13.0;
  const labelPad = 5.0;
  const itemGap = 14.0;

  if (pos === 'Right') {
    const maxColW = Math.min(148.0, Math.max(56.0, widthOf(box) * 0.3));
    const labelBudget = Math.max(20.0, maxColW - swatchW - labelPad - 10.0);
    const rendered = items.map(([sw, name]) => {
      const shown = truncateToWidth(fs, labelBudget, name);
      return [sw, name, shown, textWidth(fs, shown)] as const;
    });
    const truncated = rendered.filter(([, name, shown]) => shown !== name).length;
    const widest = Math.max(...rendered.map(([, , , w]) => w));
    const colW = r2(swatchW + labelPad + widest + 10.0);
    const colX = r2(box.x1 - colW + 8.0);
    const nextBox: Box = { ...box, x1: r2(box.x1 - colW) };
    const shapes = rendered.flatMap(([sw, , shown], i) => {
      const midY = box.y0 + lh * 0.5 + i * (lh + 4.0);
      return [
        drawSwatch(colX, midY, sw),
        label(
          r2(colX + swatchW + labelPad),
          r2(midY + TICK_LABEL_BASELINE_DY),
          literal(shown),
          textStyle(undefined, 'Start', fs, 'Normal'),
        ),
      ];
    });
    return [nextBox, shapes, truncated, 'Right'];
  }

  const stripH = r2(lh + 6.0);
  const [midY, nextBox]: readonly [number, Box] =
    pos === 'Bottom'
      ? [box.y1 - lh * 0.5, { ...box, y1: r2(box.y1 - stripH) }]
      : [box.y0 + lh * 0.5, { ...box, y0: r2(box.y0 + stripH) }];
  const labelBudget = Math.max(
    20.0,
    (widthOf(box) - (items.length - 1) * itemGap) / items.length - swatchW - labelPad,
  );
  const rendered = items.map(([sw, name]) => {
    const shown = truncateToWidth(fs, labelBudget, name);
    return [sw, name, shown, swatchW + labelPad + textWidth(fs, shown)] as const;
  });
  const truncated = rendered.filter(([, name, shown]) => shown !== name).length;
  let curX = box.x0;
  const shapes: Shape[] = [];
  for (const [sw, , shown, itemW] of rendered) {
    shapes.push(
      drawSwatch(curX, midY, sw),
      label(
        r2(curX + swatchW + labelPad),
        r2(midY + TICK_LABEL_BASELINE_DY),
        literal(shown),
        textStyle(undefined, 'Start', fs, 'Normal'),
      ),
    );
    curX += itemW + itemGap;
  }
  return [nextBox, shapes, truncated, pos];
};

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

const withheldLane = (
  frame: LaneFrame,
  markId: string,
  name: string,
  centre: number,
): readonly [Shape, ChartReadoutMark] => {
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

const laneFrameWithPromotedLegend = (
  spec: ChartLowerSpec,
  names: readonly string[],
  values: readonly number[],
  items: readonly (readonly [Swatch, string])[],
  laneFrame: LaneFrameOf,
): readonly [LaneFrame, readonly Shape[], number, ChartLegendPosition] => {
  const pos = promotedLegendPos(spec.legendPosition);
  const fs = TICK_FONT_SIZE;
  const lh = textLineHeight(fs, TEXT_LINE_HEIGHT_FACTOR);
  const stripH = r2(lh + 6.0);

  if (pos === 'None' || items.length === 0) {
    return [laneFrame(names, values), [], 0, 'None'];
  }
  if (pos === 'Right') {
    const fullBox: Box = {
      x0: MARGIN_RIGHT,
      y0: MARGIN_TOP,
      x1: W - MARGIN_RIGHT,
      y1: H - MARGIN_BOTTOM,
    };
    const [shrunk, legendShapes, trunc] = promotedLegend('Right', fullBox, items);
    const extraRight = W - MARGIN_RIGHT - shrunk.x1;
    return [laneFrame(names, values, { right: extraRight }), legendShapes, trunc, 'Right'];
  }
  if (pos === 'Bottom') {
    const lf = laneFrame(names, values, { bottom: stripH });
    const stripBox: Box = {
      x0: MARGIN_RIGHT,
      y0: H - stripH - 2.0,
      x1: W - MARGIN_RIGHT,
      y1: H - 2.0,
    };
    const [, legendShapes, trunc] = promotedLegend('Top', stripBox, items);
    return [lf, legendShapes, trunc, 'Bottom'];
  }
  const baseTop =
    MARGIN_TOP +
    (spec.subtitle === undefined
      ? 0.0
      : textLineHeight(SUBTITLE_FONT_SIZE, TEXT_LINE_HEIGHT_FACTOR));
  const lf = laneFrame(names, values, { top: stripH });
  const stripBox: Box = {
    x0: MARGIN_RIGHT,
    y0: r2(baseTop),
    x1: W - MARGIN_RIGHT,
    y1: r2(baseTop + stripH),
  };
  const [, legendShapes, trunc] = promotedLegend('Top', stripBox, items);
  return [lf, legendShapes, trunc, 'Top'];
};

// ─── 1. Fan ──────────────────────────────────────────────────────────────────

export const lowerFan = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  read: ChartMarkFanSlices,
): Lowered => {
  const primaryField = spec.yFields[0]!;
  const mirroredField = spec.series2 ?? '';
  const { slices, incomplete } = read;
  const words = (v: number): string => exactValueText(spec.valueFormat, v);
  const wantsValue = spec.dataLabels === 'Ends';
  const withheldRows = slices.filter((s) => s.withheld).length;

  const releasedValues: number[] = [];
  for (const s of slices) {
    if (!s.withheld) {
      if (s.primary !== undefined) releasedValues.push(s.primary);
      if (s.mirrored !== undefined) releasedValues.push(s.mirrored);
    }
  }
  const posValues = releasedValues.filter((v) => v > 0.0);
  const vMax = posValues.length === 0 ? 0.0 : Math.max(...posValues);

  const frame = plainFrame(spec, [
    ...(releasedValues.length === 0 ? ['no values'] : []),
    ...withheldClause(withheldRows * 2),
  ]);

  const [box, legendShapes, truncLegend, legendPos] = promotedLegend(
    spec.legendPosition,
    frame.box,
    [
      [{ kind: 'Fill', colour: colourFor(0) }, primaryField],
      [{ kind: 'Fill', colour: colourFor(1) }, mirroredField],
    ],
  );

  const cx = r2((box.x0 + box.x1) / 2.0);
  const cy = r2((box.y0 + box.y1) / 2.0);
  const outerR = r2(
    Math.max(20.0, Math.min(PIE_RADIUS, Math.min(widthOf(box) * 0.32, heightOf(box) * 0.44))),
  );
  const innerR = r2(0.36 * outerR);
  const n = slices.length;
  const cPrimary = colourFor(0);
  const cMirrored = colourFor(1);

  const guides: Shape[] = [
    circle(cx, cy, outerR, { ...withheldStyle(), strokeDash: [2.0, 3.0] }),
    circle(cx, cy, innerR, withheldStyle()),
    line(cx, r2(cy - outerR - 6.0), cx, r2(cy + outerR + 6.0), styleStrokeInk(AXIS_OPACITY, 1.0)),
  ];

  const radiusOf = (v: number): number =>
    vMax <= 0.0 || v <= 0.0
      ? innerR
      : r2(
          Math.max(
            innerR + 1.0,
            Math.sqrt(innerR * innerR + (v / vMax) * (outerR * outerR - innerR * innerR)),
          ),
        );

  const wedgeBox = (r: number, a0: number, a1: number): Box => {
    const angles = [a0, a1];
    for (let k = -4; k <= 4; k++) {
      const cardinal = k * (Math.PI / 2.0);
      if (cardinal > Math.min(a0, a1) && cardinal < Math.max(a0, a1)) angles.push(cardinal);
    }
    const xs = angles.flatMap((a) => [cx + innerR * Math.cos(a), cx + r * Math.cos(a)]);
    const ys = angles.flatMap((a) => [cy + innerR * Math.sin(a), cy + r * Math.sin(a)]);
    return {
      x0: r2(Math.min(...xs)),
      y0: r2(Math.min(...ys)),
      x1: r2(Math.max(...xs)),
      y1: r2(Math.max(...ys)),
    };
  };

  const wedgeShapes: Shape[] = [];
  const labelShapes: Shape[] = [];
  const readoutMarks: ChartReadoutMark[] = [];
  let suppressedLabels = 0;
  let truncCatLabels = 0;
  const fs = DATA_LABEL_FONT_SIZE;
  const lh = textLineHeight(fs, TEXT_LINE_HEIGHT_FACTOR);
  let lastRightY = -1e9;

  if (n > 0) {
    const bandAngle = Math.PI / n;
    const halfGap = Math.min(bandAngle * 0.2, (WEDGE_GAP_DEGREES * Math.PI) / 360.0);
    for (let i = 0; i < n; i++) {
      const s = slices[i]!;
      const fact = factOf(spec.factField, rows[s.row]!);
      const a0 = -Math.PI / 2.0 + i * bandAngle + halfGap;
      const a1 = -Math.PI / 2.0 + (i + 1) * bandAngle - halfGap;
      const b0 = -Math.PI / 2.0 - (i + 1) * bandAngle + halfGap;
      const b1 = -Math.PI / 2.0 - i * bandAngle - halfGap;
      const pId = markOf(primaryField, s.name);
      const mId = markOf(mirroredField, s.name);

      if (s.withheld) {
        if (a1 > a0)
          wedgeShapes.push(
            curveShape(
              polarWedge(cx, cy, innerR, outerR, a0, a1),
              withTip(primaryField + TIP_SEPARATOR + s.name + TIP_SEPARATOR + WITHHELD_WORD, {
                ...withheldStyle(),
                markId: pId,
              }),
            ),
          );
        if (b1 > b0)
          wedgeShapes.push(
            curveShape(
              polarWedge(cx, cy, innerR, outerR, b0, b1),
              withTip(mirroredField + TIP_SEPARATOR + s.name + TIP_SEPARATOR + WITHHELD_WORD, {
                ...withheldStyle(),
                markId: mId,
              }),
            ),
          );
        readoutMarks.push({
          markId: pId,
          title: s.name,
          lines: [
            [primaryField, WITHHELD_WORD],
            [mirroredField, WITHHELD_WORD],
          ],
          state: 'withheld',
          ...wedgeBox(outerR, a0, a1),
        });
      } else {
        const emitSide = (
          field: string,
          id: string,
          colour: string,
          optV: number | undefined,
          u0: number,
          u1: number,
        ): void => {
          if (optV !== undefined) {
            const r = radiusOf(optV);
            const wb = wedgeBox(Math.max(innerR + 1.0, r), u0, u1);
            if (optV > 0.0 && r > innerR && u1 > u0) {
              wedgeShapes.push(
                curveShape(
                  polarWedge(cx, cy, innerR, r, u0, u1),
                  withFact(
                    fact,
                    withTip(field + TIP_SEPARATOR + s.name + TIP_SEPARATOR + words(optV), {
                      ...styleFill(colour),
                      markId: id,
                    }),
                  ),
                ),
              );
            }
            readoutMarks.push({
              markId: id,
              title: s.name,
              lines: [[field, words(optV)]],
              state: 'released',
              ...wb,
            });
          } else {
            readoutMarks.push({
              markId: id,
              title: s.name,
              lines: [[field, MISSING_WORDS]],
              state: 'missing',
              ...wedgeBox(innerR + 1.0, u0, u1),
            });
          }
        };
        emitSide(primaryField, pId, cPrimary, s.primary, a0, a1);
        emitSide(mirroredField, mId, cMirrored, s.mirrored, b0, b1);
      }

      const midA = (a0 + a1) / 2.0;
      const lx = r2(cx + (outerR + 8.0) * Math.cos(midA));
      const ly = r2(cy + (outerR + 8.0) * Math.sin(midA));
      if (ly - lastRightY >= lh) {
        const rawText =
          wantsValue && !s.withheld
            ? `${s.name} (${s.primary === undefined ? MISSING_WORDS : words(s.primary)} / ${s.mirrored === undefined ? MISSING_WORDS : words(s.mirrored)})`
            : s.name;
        const avail = Math.max(16.0, box.x1 - lx);
        const shown = truncateToWidth(fs, avail, rawText);
        if (shown !== rawText) truncCatLabels += 1;
        labelShapes.push(
          label(
            lx,
            r2(ly + TICK_LABEL_BASELINE_DY),
            literal(shown),
            textStyle(undefined, 'Start', fs, 'Normal'),
          ),
        );
        lastRightY = ly;
      } else {
        suppressedLabels += 1;
      }
    }
  }

  const hubShapes: Shape[] =
    spec.centreLabel === undefined
      ? []
      : [
          label(
            cx,
            r2(cy + TICK_LABEL_BASELINE_DY),
            boundText(TICK_FONT_SIZE, Math.max(12.0, 2.0 * innerR - 8.0), spec.centreLabel),
            textStyle(undefined, 'Middle', TICK_FONT_SIZE, 'Loud'),
          ),
        ];

  const maxOf = (
    pick: (s: (typeof slices)[number]) => number | undefined,
  ): readonly [string, number] | undefined => {
    let best: readonly [string, number] | undefined;
    for (const s of slices) {
      if (s.withheld) continue;
      const v = pick(s);
      if (v !== undefined && (best === undefined || v > best[1])) best = [s.name, v];
    }
    return best;
  };

  const clauses: string[] = [
    `${summaryKindWords(spec.kind, false, [])} comparing ${said(primaryField)} and ${said(mirroredField)} by ${said(spec.xField)}`,
    counted(n, 'category', 'categories'),
  ];
  if (releasedValues.length === 0) {
    clauses.push('No values');
  } else {
    const bestP = maxOf((s) => s.primary);
    const bestM = maxOf((s) => s.mirrored);
    if (bestP !== undefined)
      clauses.push(`Highest ${said(primaryField)} ${said(bestP[0])}, ${words(bestP[1])}`);
    if (bestM !== undefined)
      clauses.push(`Highest ${said(mirroredField)} ${said(bestM[0])}, ${words(bestM[1])}`);
  }
  if (incomplete > 0) clauses.push(counted(incomplete, 'incomplete row', 'incomplete rows'));
  clauses.push(...withheldClause(withheldRows * 2));

  return laid(
    spec,
    clauses,
    [
      ...guides,
      ...wedgeShapes,
      ...hubShapes,
      ...labelShapes,
      ...legendShapes,
      ...frame.note,
      ...frame.titles,
    ],
    () => ({
      ...UNMEASURED,
      truncatedCategoryLabels: truncCatLabels,
      truncatedLegendLabels: truncLegend,
      suppressedDataLabels: suppressedLabels,
      legendPlacement: legendPos,
      plotUnits: plotUnitsOf(widthOf(box), heightOf(box)),
    }),
    () => readoutMarks,
  );
};

// ─── 2. NestedFunnel ─────────────────────────────────────────────────────────

export const lowerNestedFunnel = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  read: ChartMarkFunnelStages,
): Lowered => {
  const primaryField = spec.yFields[0]!;
  const refField = spec.series2 !== undefined && spec.series2 !== '' ? spec.series2 : undefined;
  const mode = spec.funnelBase ?? 'Reach';
  const { stages, unmatched } = read;
  const words = (v: number): string => exactValueText(spec.valueFormat, v);
  const wantsValue = spec.dataLabels === 'Ends';
  const withheldCount = stages.filter((s) => s.withheld).length;
  const hasValues = stages.some((s) => !s.withheld && s.primary !== undefined);

  const frame = plainFrame(spec, [
    ...(!hasValues ? ['no values'] : []),
    ...(unmatched > 0 ? [counted(unmatched, 'row outside stages', 'rows outside stages')] : []),
    ...withheldClause(withheldCount),
  ]);

  const legendItems: (readonly [Swatch, string])[] = [
    ...stages.map((s, i) => [{ kind: 'Fill', colour: colourFor(i) } as Swatch, s.name] as const),
    ...(refField === undefined
      ? []
      : [[{ kind: 'Dashed', colour: INK } as Swatch, refField] as const]),
  ];

  const [box, legendShapes, truncLegend, legendPos] = promotedLegend(
    spec.legendPosition,
    frame.box,
    legendItems,
  );

  const cx = r2(box.x0 + Math.min(widthOf(box) * 0.36, PIE_RADIUS + 24.0));
  const cy = r2((box.y0 + box.y1) / 2.0);
  const outerR = r2(
    Math.max(20.0, Math.min(PIE_RADIUS, Math.min(cx - box.x0 - 8.0, heightOf(box) * 0.44))),
  );
  const m = stages.length;

  const topPrimary =
    stages.find((s) => !s.withheld && s.primary !== undefined && s.primary > 0.0)?.primary ?? 0.0;
  const topRef =
    stages.find((s) => !s.withheld && s.reference !== undefined && s.reference > 0.0)?.reference ??
    0.0;

  const stageShapes: Shape[] = [];
  const refShapes: Shape[] = [];
  const calloutShapes: Shape[] = [];
  const readoutMarks: ChartReadoutMark[] = [];
  let suppressedLabels = 0;
  const fs = DATA_LABEL_FONT_SIZE;
  const lh = textLineHeight(fs, TEXT_LINE_HEIGHT_FACTOR);
  const labelX = r2(cx + outerR + 16.0);
  const labelAvail = Math.max(20.0, box.x1 - labelX);
  let lastLabelY = -1e9;

  if (mode === 'Reach') {
    for (let i = 0; i < m; i++) {
      const st = stages[i]!;
      const id = markOf(primaryField, st.name);
      const fact = factOf(spec.factField, rows[st.row]!);

      if (st.withheld) {
        const fallbackR = r2(Math.max(6.0, (outerR * (m - i)) / Math.max(1, m)));
        const cyStage = r2(cy + outerR - fallbackR);
        stageShapes.push(
          circle(
            cx,
            cyStage,
            fallbackR,
            withTip(st.name + TIP_SEPARATOR + WITHHELD_WORD, { ...withheldStyle(), markId: id }),
          ),
        );
        readoutMarks.push({
          markId: id,
          title: st.name,
          lines: [[primaryField, WITHHELD_WORD]],
          state: 'withheld',
          x0: r2(cx - fallbackR),
          y0: r2(cyStage - fallbackR),
          x1: r2(cx + fallbackR),
          y1: r2(cyStage + fallbackR),
        });
      } else {
        if (st.primary !== undefined && st.primary > 0.0 && topPrimary > 0.0) {
          const share = Math.min(1.0, st.primary / topPrimary);
          const ri = r2(Math.max(3.0, outerR * Math.sqrt(share)));
          const cyStage = r2(cy + outerR - ri);
          const pct = shareWords(share);
          const tip = `${st.name}${TIP_SEPARATOR}${words(st.primary)} (${pct} reach)`;
          stageShapes.push(
            circle(
              cx,
              cyStage,
              ri,
              withFact(
                fact,
                withTip(tip, {
                  ...styleFill(colourFor(i)),
                  ...styleStroke(RAMP_LABEL_INK, 1.0),
                  markId: id,
                }),
              ),
            ),
          );
          readoutMarks.push({
            markId: id,
            title: st.name,
            lines: [
              [primaryField, words(st.primary)],
              ['reach', pct],
            ],
            state: 'released',
            x0: r2(cx - ri),
            y0: r2(cyStage - ri),
            x1: r2(cx + ri),
            y1: r2(cyStage + ri),
          });
        } else if (st.primary !== undefined) {
          readoutMarks.push({
            markId: id,
            title: st.name,
            lines: [
              [primaryField, words(st.primary)],
              ['reach', shareWords(0.0)],
            ],
            state: 'released',
            x0: r2(cx - 2.0),
            y0: r2(cy + outerR - 4.0),
            x1: r2(cx + 2.0),
            y1: r2(cy + outerR),
          });
        } else {
          readoutMarks.push({
            markId: id,
            title: st.name,
            lines: [[primaryField, MISSING_WORDS]],
            state: 'missing',
            x0: r2(cx - 2.0),
            y0: r2(cy + outerR - 4.0),
            x1: r2(cx + 2.0),
            y1: r2(cy + outerR),
          });
        }

        if (
          refField !== undefined &&
          st.reference !== undefined &&
          st.reference > 0.0 &&
          topRef > 0.0
        ) {
          const rShare = Math.min(1.0, st.reference / topRef);
          const rRef = r2(Math.max(3.0, outerR * Math.sqrt(rShare)));
          const cyRef = r2(cy + outerR - rRef);
          const refId = markOf(refField, st.name);
          refShapes.push(
            circle(
              cx,
              cyRef,
              rRef,
              withFact(
                fact,
                withTip(
                  `${refField}${TIP_SEPARATOR}${st.name}${TIP_SEPARATOR}${words(st.reference)} (${shareWords(rShare)} reach)`,
                  {
                    ...styleStroke(INK, 1.5),
                    ...styleFill('none'),
                    strokeDash: [4.0, 3.0],
                    markId: refId,
                  },
                ),
              ),
            ),
          );
        }
      }
    }
  } else {
    const band = Math.max(4.0, (outerR - 12.0) / Math.max(1, m));
    const ringGap = Math.min(2.0, band * 0.18);
    const topAngle = -Math.PI / 2.0;
    let prevPrimary: number | undefined;
    let prevRef: number | undefined;

    for (let i = 0; i < m; i++) {
      const st = stages[i]!;
      const id = markOf(primaryField, st.name);
      const fact = factOf(spec.factField, rows[st.row]!);
      const rOut = r2(Math.max(8.0, outerR - i * band));
      const rIn = r2(Math.max(4.0, rOut - band + ringGap));

      stageShapes.push(
        curveShape(polarRing(cx, cy, rIn, rOut, topAngle), {
          ...withheldStyle(),
          opacity: { kind: 'Static', value: 0.16 },
        }),
      );

      if (st.withheld) {
        prevPrimary = undefined;
        prevRef = undefined;
        stageShapes.push(
          curveShape(
            polarRing(cx, cy, rIn, rOut, topAngle),
            withTip(st.name + TIP_SEPARATOR + WITHHELD_WORD, { ...withheldStyle(), markId: id }),
          ),
        );
        readoutMarks.push({
          markId: id,
          title: st.name,
          lines: [[primaryField, WITHHELD_WORD]],
          state: 'withheld',
          x0: r2(cx - rOut),
          y0: r2(cy - rOut),
          x1: r2(cx + rOut),
          y1: r2(cy + rOut),
        });
      } else {
        if (st.primary !== undefined) {
          const conv =
            i === 0
              ? st.primary > 0.0
                ? 1.0
                : 0.0
              : prevPrimary !== undefined && prevPrimary > 0.0
                ? Math.min(1.0, Math.max(0.0, st.primary / prevPrimary))
                : 0.0;
          prevPrimary = st.primary;
          const pct = shareWords(conv);
          const tip = `${st.name}${TIP_SEPARATOR}${words(st.primary)} (${pct} conversion)`;
          if (conv >= 1.0 - 1e-9) {
            stageShapes.push(
              curveShape(
                polarRing(cx, cy, rIn, rOut, topAngle),
                withFact(fact, withTip(tip, { ...styleFill(colourFor(i)), markId: id })),
              ),
            );
          } else if (conv > 0.0) {
            stageShapes.push(
              curveShape(
                polarWedge(cx, cy, rIn, rOut, topAngle, topAngle + 2.0 * Math.PI * conv),
                withFact(fact, withTip(tip, { ...styleFill(colourFor(i)), markId: id })),
              ),
            );
          }
          readoutMarks.push({
            markId: id,
            title: st.name,
            lines: [
              [primaryField, words(st.primary)],
              ['conversion', pct],
            ],
            state: 'released',
            x0: r2(cx - rOut),
            y0: r2(cy - rOut),
            x1: r2(cx + rOut),
            y1: r2(cy + rOut),
          });
        } else {
          prevPrimary = undefined;
          readoutMarks.push({
            markId: id,
            title: st.name,
            lines: [[primaryField, MISSING_WORDS]],
            state: 'missing',
            x0: r2(cx - rOut),
            y0: r2(cy - rOut),
            x1: r2(cx + rOut),
            y1: r2(cy + rOut),
          });
        }

        if (refField !== undefined && st.reference !== undefined) {
          const rConv =
            i === 0
              ? st.reference > 0.0
                ? 1.0
                : 0.0
              : prevRef !== undefined && prevRef > 0.0
                ? Math.min(1.0, Math.max(0.0, st.reference / prevRef))
                : 0.0;
          prevRef = st.reference;
          const refId = markOf(refField, st.name);
          const cmds =
            rConv >= 1.0 - 1e-9
              ? polarRing(cx, cy, rIn, rOut, topAngle)
              : rConv > 0.0
                ? polarWedge(cx, cy, rIn, rOut, topAngle, topAngle + 2.0 * Math.PI * rConv)
                : undefined;
          if (cmds !== undefined) {
            refShapes.push(
              curveShape(
                cmds,
                withFact(
                  fact,
                  withTip(
                    `${refField}${TIP_SEPARATOR}${st.name}${TIP_SEPARATOR}${words(st.reference)} (${shareWords(rConv)} conversion)`,
                    {
                      ...styleStroke(INK, 1.5),
                      ...styleFill('none'),
                      strokeDash: [4.0, 3.0],
                      markId: refId,
                    },
                  ),
                ),
              ),
            );
          }
        } else {
          prevRef = undefined;
        }
      }
    }
  }

  if (labelAvail >= 32.0 && m > 0) {
    const startY = cy - Math.min(outerR, (m - 1) * (lh + 4.0) * 0.5);
    let prevVal: number | undefined;
    for (let i = 0; i < m; i++) {
      const st = stages[i]!;
      const ly = r2(startY + i * (lh + 4.0));
      let lineText: string;
      if (st.withheld) {
        prevVal = undefined;
        lineText = `${st.name}: ${WITHHELD_WORD}`;
      } else if (st.primary !== undefined) {
        const ratioText =
          mode === 'Reach'
            ? topPrimary > 0.0
              ? shareWords(Math.min(1.0, st.primary / topPrimary))
              : shareWords(0.0)
            : i === 0
              ? shareWords(st.primary > 0.0 ? 1.0 : 0.0)
              : prevVal !== undefined && prevVal > 0.0
                ? shareWords(Math.min(1.0, st.primary / prevVal))
                : shareWords(0.0);
        prevVal = st.primary;
        lineText = wantsValue
          ? `${st.name}: ${words(st.primary)} (${ratioText})`
          : `${st.name} (${ratioText})`;
      } else {
        prevVal = undefined;
        lineText = `${st.name}: ${MISSING_WORDS}`;
      }

      if (ly - lastLabelY >= lh && ly <= box.y1) {
        calloutShapes.push(
          label(
            labelX,
            r2(ly + TICK_LABEL_BASELINE_DY),
            literal(truncateToWidth(fs, labelAvail, lineText)),
            textStyle(undefined, 'Start', fs, 'Normal'),
          ),
        );
        lastLabelY = ly;
      } else {
        suppressedLabels += 1;
      }
    }
  }

  const modeWord = mode === 'Reach' ? 'cumulative reach' : 'step conversion';
  const clauses: string[] = [
    `${summaryKindWords(spec.kind, false, [])} of ${said(primaryField)} (${modeWord}) by ${said(spec.xField)}`,
    counted(m, 'stage', 'stages'),
  ];
  if (!hasValues) {
    clauses.push('No values');
  } else {
    const rel = stages.flatMap((s) =>
      !s.withheld && s.primary !== undefined ? [[s.name, s.primary] as const] : [],
    );
    if (rel.length >= 2) {
      const [firstName, firstV] = rel[0]!;
      const [lastName, lastV] = rel[rel.length - 1]!;
      const overall = firstV > 0.0 ? shareWords(lastV / firstV) : shareWords(0.0);
      clauses.push(
        `From ${said(firstName)} (${words(firstV)}) to ${said(lastName)} (${words(lastV)}, ${overall} overall)`,
      );
    }
  }
  if (unmatched > 0) clauses.push(counted(unmatched, 'row outside stages', 'rows outside stages'));
  clauses.push(...withheldClause(withheldCount));

  return laid(
    spec,
    clauses,
    [
      ...stageShapes,
      ...refShapes,
      ...calloutShapes,
      ...legendShapes,
      ...frame.note,
      ...frame.titles,
    ],
    () => ({
      ...UNMEASURED,
      truncatedLegendLabels: truncLegend,
      suppressedDataLabels: suppressedLabels,
      unmatchedRows: unmatched,
      legendPlacement: legendPos,
      plotUnits: plotUnitsOf(widthOf(box), heightOf(box)),
    }),
    () => readoutMarks,
  );
};

// ─── 3. Dumbbell ─────────────────────────────────────────────────────────────

export const lowerDumbbell = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  read: ChartMarkPairedRows,
  laneFrame: LaneFrameOf,
): Lowered => {
  const firstField = spec.yFields[0]!;
  const secondField = spec.series2 ?? '';
  const { rows: pairs, incomplete } = read;
  const wantsValue = spec.dataLabels === 'Ends';
  const withheldRows = pairs.filter((p) => p.withheld).length;

  const values: number[] = [];
  for (const p of pairs) {
    if (!p.withheld) {
      if (p.first !== undefined) values.push(p.first);
      if (p.second !== undefined) values.push(p.second);
      if (p.interval !== undefined) values.push(p.interval[0], p.interval[1]);
    }
  }

  const [frame, legendShapes, truncLegend, legendPos] = laneFrameWithPromotedLegend(
    spec,
    pairs.map((p) => p.name),
    values,
    [
      [{ kind: 'Dot', colour: colourFor(0) }, firstField],
      [{ kind: 'Dot', colour: colourFor(1) }, secondField],
    ],
    laneFrame,
  );

  const { words, along } = frame;
  const cFirst = colourFor(0);
  const cSecond = colourFor(1);
  const dotR = 4.5;
  const marks: Shape[] = [];
  const directLabels: Shape[] = [];
  const readoutMarks: ChartReadoutMark[] = [];
  let suppressedLabels = 0;
  const fs = DATA_LABEL_FONT_SIZE;

  for (let i = 0; i < pairs.length; i++) {
    const p = pairs[i]!;
    const centre = frame.centreOf(i);
    const fact = factOf(spec.factField, rows[p.row]!);
    const id1 = markOf(firstField, p.name);
    const id2 = markOf(secondField, p.name);

    if (p.withheld) {
      const [sh, rm] = withheldLane(frame, id1, p.name, centre);
      marks.push(sh);
      readoutMarks.push(rm);
    } else {
      if (p.interval !== undefined) {
        const [yLo, yHi] = [along(p.interval[0]), along(p.interval[1])];
        const cap = 3.5;
        const whiskerPaint = styleStrokeInk(0.45, 1.25);
        marks.push(
          line(r2(centre), yLo, r2(centre), yHi, whiskerPaint),
          line(r2(centre - cap), yLo, r2(centre + cap), yLo, whiskerPaint),
          line(r2(centre - cap), yHi, r2(centre + cap), yHi, whiskerPaint),
        );
      }
      if (p.first !== undefined && p.second !== undefined) {
        const [v1, v2] = [p.first, p.second];
        const [y1, y2] = [along(v1), along(v2)];
        const delta = signedWords(words, v2 - v1);
        marks.push(
          line(r2(centre), y1, r2(centre), y2, styleStrokeInk(0.55, 2.5)),
          circle(
            r2(centre),
            y1,
            dotR,
            withFact(
              fact,
              withTip(
                `${firstField}${TIP_SEPARATOR}${p.name}${TIP_SEPARATOR}${words(v1)} (gap ${delta})`,
                {
                  ...styleFill(cFirst),
                  markId: id1,
                },
              ),
            ),
          ),
          circle(
            r2(centre),
            y2,
            dotR,
            withFact(
              fact,
              withTip(
                `${secondField}${TIP_SEPARATOR}${p.name}${TIP_SEPARATOR}${words(v2)} (gap ${delta})`,
                {
                  ...styleFill(cSecond),
                  markId: id2,
                },
              ),
            ),
          ),
        );
        readoutMarks.push(
          laneMark(
            frame,
            id1,
            p.name,
            [
              [firstField, words(v1)],
              [secondField, words(v2)],
              ['gap', delta],
            ],
            'released',
            centre,
            2.0 * dotR,
            y1 - dotR,
            y1 + dotR,
          ),
          laneMark(
            frame,
            id2,
            p.name,
            [
              [secondField, words(v2)],
              [firstField, words(v1)],
              ['gap', delta],
            ],
            'released',
            centre,
            2.0 * dotR,
            y2 - dotR,
            y2 + dotR,
          ),
        );

        if (wantsValue) {
          if (Math.abs(y2 - y1) >= 18.0 && frame.bandW >= 18.0) {
            if (frame.horizontal) {
              const [leftX, rightX] = [Math.min(y1, y2), Math.max(y1, y2)];
              const [leftV, rightV] = y1 <= y2 ? [v1, v2] : [v2, v1];
              directLabels.push(
                label(
                  r2(leftX - dotR - 4.0),
                  r2(centre + TICK_LABEL_BASELINE_DY),
                  literal(words(leftV)),
                  textStyle(undefined, 'End', fs, 'Normal'),
                ),
                label(
                  r2(rightX + dotR + 4.0),
                  r2(centre + TICK_LABEL_BASELINE_DY),
                  literal(words(rightV)),
                  textStyle(undefined, 'Start', fs, 'Normal'),
                ),
              );
            } else {
              const [topY, botY] = [Math.min(y1, y2), Math.max(y1, y2)];
              const [topV, botV] = y1 <= y2 ? [v1, v2] : [v2, v1];
              directLabels.push(
                label(
                  r2(centre),
                  r2(topY - dotR - 4.0),
                  literal(words(topV)),
                  textStyle(undefined, 'Middle', fs, 'Normal'),
                ),
                label(
                  r2(centre),
                  r2(botY + dotR + fs),
                  literal(words(botV)),
                  textStyle(undefined, 'Middle', fs, 'Normal'),
                ),
              );
            }
          } else {
            suppressedLabels += 2;
          }
        }
      }
    }
  }

  const completePairs = pairs.flatMap((p) =>
    !p.withheld && p.first !== undefined && p.second !== undefined
      ? [[p.name, p.first, p.second] as const]
      : [],
  );

  const clauses: string[] = [
    `${summaryKindWords(spec.kind, false, [])} comparing ${said(firstField)} and ${said(secondField)} by ${said(spec.xField)}`,
    counted(pairs.length, 'category', 'categories'),
    ...scaleClauses('Value axis', spec.yScale),
  ];
  if (completePairs.length === 0) {
    clauses.push('No paired values');
  } else {
    const widest = completePairs.reduce((a, b) =>
      Math.abs(b[2] - b[1]) > Math.abs(a[2] - a[1]) ? b : a,
    );
    clauses.push(
      `Widest gap ${said(widest[0])}, ${signedWords(words, widest[2] - widest[1])} (${words(widest[1])} to ${words(widest[2])})`,
    );
  }
  if (incomplete > 0) clauses.push(counted(incomplete, 'incomplete row', 'incomplete rows'));
  clauses.push(...withheldClause(withheldRows * 2));

  return laid(
    spec,
    clauses,
    [...frame.paintedOver(marks), ...directLabels, ...legendShapes],
    () => ({
      ...frame.measure(),
      truncatedLegendLabels: truncLegend,
      suppressedDataLabels: suppressedLabels,
      legendPlacement: legendPos,
    }),
    () => readoutMarks,
  );
};

// ─── 4. Waterfall ────────────────────────────────────────────────────────────

export const lowerWaterfall = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  read: ChartMarkWaterfallBars,
  laneFrame: LaneFrameOf,
): Lowered => {
  const valueField = spec.yFields[0]!;
  const { bars, incomplete } = read;
  const wantsValue = spec.dataLabels === 'Ends';
  const withheldCount = bars.filter((b) => b.withheld).length;

  const values: number[] = [0.0];
  for (const b of bars) {
    if (!b.withheld && b.value !== undefined) {
      values.push(b.from, b.to);
    }
  }

  const [frame, legendShapes, truncLegend, legendPos] = laneFrameWithPromotedLegend(
    spec,
    bars.map((b) => b.name),
    values,
    [
      [{ kind: 'Fill', colour: colourFor(0) }, 'Total'],
      [{ kind: 'Fill', colour: colourFor(3) }, 'Increase'],
      [{ kind: 'Fill', colour: colourFor(5) }, 'Decrease'],
    ],
    laneFrame,
  );

  const { words, along, thickness } = frame;
  const half = thickness / 2.0;
  const cTotal = colourFor(0);
  const cPos = colourFor(3);
  const cNeg = colourFor(5);
  const connectors: Shape[] = [];
  const barShapes: Shape[] = [];
  const labelShapes: Shape[] = [];
  const readoutMarks: ChartReadoutMark[] = [];
  let suppressedLabels = 0;
  const fs = DATA_LABEL_FONT_SIZE;

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]!;
    const centre = frame.centreOf(i);
    const id = markOf(valueField, b.name);
    const fact = factOf(spec.factField, rows[b.row]!);

    if (i + 1 < bars.length) {
      const next = bars[i + 1]!;
      if (!b.withheld && b.value !== undefined && !next.withheld && next.value !== undefined) {
        const yBridge = along(b.to);
        const nextCentre = frame.centreOf(i + 1);
        connectors.push(
          line(r2(centre + half), yBridge, r2(nextCentre - half), yBridge, {
            ...styleStrokeInk(AXIS_OPACITY, 1.0),
            strokeDash: [3.0, 2.0],
          }),
        );
      }
    }

    if (b.withheld) {
      const [sh, rm] = withheldLane(frame, id, b.name, centre);
      barShapes.push(sh);
      readoutMarks.push(rm);
    } else if (b.value !== undefined) {
      const v = b.value;
      const [yA, yB] = [along(b.from), along(b.to)];
      const top = Math.min(yA, yB);
      const tall = Math.max(LEAST_DRAWN, r2(Math.abs(yB - yA)));
      const [colour, valWords]: readonly [string, string] =
        b.kind === 'Delta' ? [v >= 0.0 ? cPos : cNeg, signedWords(words, v)] : [cTotal, words(v)];
      const tip = `${b.kind}${TIP_SEPARATOR}${b.name}${TIP_SEPARATOR}${valWords}`;

      barShapes.push(
        rectangle(
          r2(centre - half),
          top,
          thickness,
          tall,
          undefined,
          withFact(fact, withTip(tip, { ...styleFill(colour), markId: id })),
        ),
      );

      readoutMarks.push(
        laneMark(
          frame,
          id,
          b.name,
          [
            [valueField, valWords],
            ['role', b.kind],
          ],
          'released',
          centre,
          thickness,
          yA,
          yB,
        ),
      );

      if (wantsValue) {
        if (textWidth(fs, valWords) <= frame.bandW - 2.0) {
          const ly = b.kind === 'Delta' && v < 0.0 ? r2(top + tall + fs) : r2(top - 4.0);
          labelShapes.push(
            label(r2(centre), ly, literal(valWords), textStyle(undefined, 'Middle', fs, 'Normal')),
          );
        } else {
          suppressedLabels += 1;
        }
      }
    }
  }

  const releasedBars = bars.filter((b) => !b.withheld && b.value !== undefined);
  const clauses: string[] = [
    `${summaryKindWords(spec.kind, false, [])} of ${said(valueField)} by ${said(spec.xField)}`,
    counted(bars.length, 'step', 'steps'),
  ];
  if (releasedBars.length === 0) {
    clauses.push('No values');
  } else {
    const firstB = releasedBars[0]!;
    const lastB = releasedBars[releasedBars.length - 1]!;
    clauses.push(
      `From ${said(firstB.name)} (${words(firstB.to)}) to ${said(lastB.name)} (${words(lastB.to)})`,
    );
  }
  if (incomplete > 0) clauses.push(counted(incomplete, 'incomplete step', 'incomplete steps'));
  clauses.push(...withheldClause(withheldCount));

  return laid(
    spec,
    clauses,
    [...frame.paintedOver([...connectors, ...barShapes]), ...labelShapes, ...legendShapes],
    () => ({
      ...frame.measure(),
      truncatedLegendLabels: truncLegend,
      suppressedDataLabels: suppressedLabels,
      legendPlacement: legendPos,
    }),
    () => readoutMarks,
  );
};

// ─── 5. Slope ────────────────────────────────────────────────────────────────

export const lowerSlope = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  read: ChartMarkPairedRows,
  slopeAxisOf: SlopeAxisOf,
): Lowered => {
  const p1Field = spec.yFields[0]!;
  const p2Field = spec.series2 ?? '';
  const { rows: pairs, incomplete } = read;
  const withheldRows = pairs.filter((p) => p.withheld).length;

  const values: number[] = [];
  for (const p of pairs) {
    if (!p.withheld) {
      if (p.first !== undefined) values.push(p.first);
      if (p.second !== undefined) values.push(p.second);
      if (p.interval !== undefined) values.push(p.interval[0], p.interval[1]);
    }
  }

  const frame = plainFrame(spec, [
    ...(values.length === 0 ? ['no values'] : []),
    ...withheldClause(withheldRows * 2),
  ]);

  const [box, legendShapes, truncLegend, legendPos] = promotedLegend(
    spec.legendPosition,
    frame.box,
    [
      [{ kind: 'Fill', colour: colourFor(0) }, 'Increase (mover)'],
      [{ kind: 'Fill', colour: colourFor(1) }, 'Decrease (mover)'],
      [{ kind: 'Fill', colour: INK }, 'Within threshold'],
    ],
  );

  const [dLo, dHi] = values.length === 0 ? [0.0, 1.0] : [Math.min(...values), Math.max(...values)];
  const vAxis = slopeAxisOf(dLo, dHi);
  const { words } = vAxis;
  const tickFs = TICK_FONT_SIZE;
  const tickLh = textLineHeight(tickFs, TEXT_LINE_HEIGHT_FACTOR);
  const headerH = r2(tickLh + 6.0);
  const footH = spec.xTitle !== undefined ? r2(tickLh + 6.0) : 4.0;

  const tickW =
    vAxis.ticks.length === 0
      ? 24.0
      : Math.max(...vAxis.ticks.map(([, lbl]) => textWidth(tickFs, lbl)));
  const yTitleW = spec.yTitle !== undefined ? r2(tickLh + 6.0) : 0.0;
  const axisLeft = r2(box.x0 + yTitleW + tickW + 8.0);
  const wingW = r2(Math.min(124.0, Math.max(44.0, (box.x1 - axisLeft) * 0.24)));
  const spineX1 = r2(axisLeft + wingW);
  const spineX2 = r2(Math.max(spineX1 + 40.0, box.x1 - wingW));
  const plotY0 = r2(box.y0 + headerH);
  const plotY1 = r2(Math.max(plotY0 + 24.0, box.y1 - footH));
  const plotH = plotY1 - plotY0;

  const pLo = vAxis.place(vAxis.niceLo);
  const pHi = vAxis.place(vAxis.niceHi);
  const pSpan = Math.abs(pHi - pLo) < 1e-12 ? 1.0 : pHi - pLo;
  const yAt = (v: number): number => r2(plotY1 - ((vAxis.place(v) - pLo) / pSpan) * plotH);

  const chromeShapes: Shape[] = [];
  for (const [t, lbl] of vAxis.ticks) {
    const y = yAt(t);
    chromeShapes.push(
      line(spineX1, y, spineX2, y, styleStrokeInk(GRID_OPACITY, 1.0)),
      label(
        r2(axisLeft - 4.0),
        r2(y + TICK_LABEL_BASELINE_DY),
        literal(lbl),
        textStyle(LABEL_OPACITY, 'End', tickFs, 'Normal'),
      ),
    );
  }
  chromeShapes.push(
    line(spineX1, plotY0, spineX1, plotY1, styleStrokeInk(AXIS_OPACITY, 1.0)),
    line(spineX2, plotY0, spineX2, plotY1, styleStrokeInk(AXIS_OPACITY, 1.0)),
    label(
      spineX1,
      r2(plotY0 - 6.0),
      literal(truncateToWidth(tickFs, wingW * 1.4, p1Field)),
      textStyle(undefined, 'Middle', tickFs, 'Loud'),
    ),
    label(
      spineX2,
      r2(plotY0 - 6.0),
      literal(truncateToWidth(tickFs, wingW * 1.4, p2Field)),
      textStyle(undefined, 'Middle', tickFs, 'Loud'),
    ),
  );
  if (spec.yTitle !== undefined) {
    chromeShapes.push(
      label(
        r2(box.x0),
        r2(plotY0 - 6.0),
        boundText(tickFs, spineX1 - box.x0 - 12.0, spec.yTitle),
        textStyle(LABEL_OPACITY, 'Start', tickFs, 'Normal'),
      ),
    );
  }
  if (spec.xTitle !== undefined) {
    chromeShapes.push(
      label(
        r2((spineX1 + spineX2) / 2.0),
        r2(box.y1 - 2.0),
        boundText(tickFs, spineX2 - spineX1 + 2.0 * wingW, spec.xTitle),
        textStyle(LABEL_OPACITY, 'Middle', tickFs, 'Normal'),
      ),
    );
  }

  const complete = pairs.flatMap((p) =>
    !p.withheld && p.first !== undefined && p.second !== undefined
      ? [[p, p.first, p.second, Math.abs(p.second - p.first)] as const]
      : [],
  );
  const maxAbs = complete.length === 0 ? 0.0 : Math.max(...complete.map(([, , , d]) => d));
  const isMover = (d: number): boolean =>
    spec.moverThreshold !== undefined
      ? d >= spec.moverThreshold && (spec.moverThreshold > 0.0 || d > 0.0)
      : maxAbs > 0.0 && 2.0 * d >= maxAbs;

  const nonMoverShapes: Shape[] = [];
  const moverShapes: Shape[] = [];
  const labelShapes: Shape[] = [];
  const readoutMarks: ChartReadoutMark[] = [];
  let suppressedLabels = 0;
  let moverCount = 0;
  const cUp = colourFor(0);
  const cDown = colourFor(1);
  const fs = DATA_LABEL_FONT_SIZE;
  const lh = textLineHeight(fs, TEXT_LINE_HEIGHT_FACTOR);
  const placedLeft: number[] = [];
  const placedRight: number[] = [];

  for (const p of pairs) {
    if (p.withheld) {
      readoutMarks.push({
        markId: markOf(p1Field, p.name),
        title: p.name,
        lines: [
          [p1Field, WITHHELD_WORD],
          [p2Field, WITHHELD_WORD],
        ],
        state: 'withheld',
        x0: spineX1,
        y0: plotY0,
        x1: spineX2,
        y1: plotY1,
      });
    } else if (p.first !== undefined && p.second !== undefined) {
      const [v1, v2] = [p.first, p.second];
      const d = Math.abs(v2 - v1);
      const mover = isMover(d);
      const [y1, y2] = [yAt(v1), yAt(v2)];
      const delta = signedWords(words, v2 - v1);
      const id1 = markOf(p1Field, p.name);
      const id2 = markOf(p2Field, p.name);
      const fact = factOf(spec.factField, rows[p.row]!);
      const tip1 = `${p1Field}${TIP_SEPARATOR}${p.name}${TIP_SEPARATOR}${words(v1)} (${delta})`;
      const tip2 = `${p2Field}${TIP_SEPARATOR}${p.name}${TIP_SEPARATOR}${words(v2)} (${delta})`;

      if (mover) {
        moverCount += 1;
        const col = v2 >= v1 ? cUp : cDown;
        const r = 3.5;
        if (p.interval !== undefined) {
          const [yLo, yHi] = [yAt(p.interval[0]), yAt(p.interval[1])];
          const wPaint = styleStrokeInk(0.45, 1.25);
          moverShapes.push(
            line(spineX2, yLo, spineX2, yHi, wPaint),
            line(r2(spineX2 - 3.0), yLo, r2(spineX2 + 3.0), yLo, wPaint),
            line(r2(spineX2 - 3.0), yHi, r2(spineX2 + 3.0), yHi, wPaint),
          );
        }
        moverShapes.push(
          line(spineX1, y1, spineX2, y2, styleStroke(col, 2.25)),
          circle(spineX1, y1, r, withFact(fact, withTip(tip1, { ...styleFill(col), markId: id1 }))),
          circle(spineX2, y2, r, withFact(fact, withTip(tip2, { ...styleFill(col), markId: id2 }))),
        );
        readoutMarks.push(
          {
            markId: id1,
            title: p.name,
            lines: [
              [p1Field, words(v1)],
              [p2Field, words(v2)],
              ['change', delta],
            ],
            state: 'released',
            x0: r2(spineX1 - r),
            y0: r2(y1 - r),
            x1: r2(spineX1 + r),
            y1: r2(y1 + r),
          },
          {
            markId: id2,
            title: p.name,
            lines: [
              [p2Field, words(v2)],
              [p1Field, words(v1)],
              ['change', delta],
            ],
            state: 'released',
            x0: r2(spineX2 - r),
            y0: r2(y2 - r),
            x1: r2(spineX2 + r),
            y1: r2(y2 + r),
          },
        );
      } else {
        const r = 2.5;
        const mutedDot = styleFillOpacity(INK, 0.45);
        nonMoverShapes.push(
          line(spineX1, y1, spineX2, y2, styleStrokeInk(0.32, 1.25)),
          circle(spineX1, y1, r, withFact(fact, withTip(tip1, { ...mutedDot, markId: id1 }))),
          circle(spineX2, y2, r, withFact(fact, withTip(tip2, { ...mutedDot, markId: id2 }))),
        );
        readoutMarks.push(
          {
            markId: id1,
            title: p.name,
            lines: [
              [p1Field, words(v1)],
              [p2Field, words(v2)],
              ['change', delta],
            ],
            state: 'released',
            x0: r2(spineX1 - r),
            y0: r2(y1 - r),
            x1: r2(spineX1 + r),
            y1: r2(y1 + r),
          },
          {
            markId: id2,
            title: p.name,
            lines: [
              [p2Field, words(v2)],
              [p1Field, words(v1)],
              ['change', delta],
            ],
            state: 'released',
            x0: r2(spineX2 - r),
            y0: r2(y2 - r),
            x1: r2(spineX2 + r),
            y1: r2(y2 + r),
          },
        );
      }
    }
  }

  const wantsAllLabels = spec.dataLabels === 'Ends';
  const labelCandidates = complete
    .filter(([, , , d]) => wantsAllLabels || isMover(d))
    .sort((a, b) => b[3] - a[3]);
  const leftBudget = Math.max(20.0, wingW - 10.0);
  const rightBudget = Math.max(20.0, wingW - 10.0);

  for (const [p, v1, v2] of labelCandidates) {
    const [y1, y2] = [yAt(v1), yAt(v2)];
    if (placedLeft.every((py) => Math.abs(py - y1) >= lh)) {
      placedLeft.push(y1);
      labelShapes.push(
        label(
          r2(spineX1 - 8.0),
          r2(y1 + TICK_LABEL_BASELINE_DY),
          literal(truncateToWidth(fs, leftBudget, `${p.name} ${words(v1)}`)),
          textStyle(undefined, 'End', fs, 'Normal'),
        ),
      );
    } else {
      suppressedLabels += 1;
    }
    if (placedRight.every((py) => Math.abs(py - y2) >= lh)) {
      placedRight.push(y2);
      labelShapes.push(
        label(
          r2(spineX2 + 8.0),
          r2(y2 + TICK_LABEL_BASELINE_DY),
          literal(truncateToWidth(fs, rightBudget, `${words(v2)} ${p.name}`)),
          textStyle(undefined, 'Start', fs, 'Normal'),
        ),
      );
    } else {
      suppressedLabels += 1;
    }
  }

  const clauses: string[] = [
    `${summaryKindWords(spec.kind, false, [])} from ${said(p1Field)} to ${said(p2Field)} by ${said(spec.xField)}`,
    `${counted(pairs.length, 'entity', 'entities')}, ${counted(moverCount, 'mover', 'movers')}`,
    ...scaleClauses('Value axis', spec.yScale),
  ];
  if (complete.length === 0) {
    clauses.push('No paired values');
  } else {
    const top = complete.reduce((a, b) => (b[3] > a[3] ? b : a));
    clauses.push(
      `Largest move ${said(top[0].name)}, ${signedWords(words, top[2] - top[1])} (${words(top[1])} to ${words(top[2])})`,
    );
  }
  if (incomplete > 0) clauses.push(counted(incomplete, 'incomplete row', 'incomplete rows'));
  clauses.push(...withheldClause(withheldRows * 2));

  return laid(
    spec,
    clauses,
    [
      ...chromeShapes,
      ...nonMoverShapes,
      ...moverShapes,
      ...labelShapes,
      ...legendShapes,
      ...frame.note,
      ...frame.titles,
    ],
    () => ({
      ...UNMEASURED,
      truncatedLegendLabels: truncLegend,
      suppressedDataLabels: suppressedLabels,
      legendPlacement: legendPos,
      plotUnits: plotUnitsOf(spineX2 - spineX1, plotH),
    }),
    () => readoutMarks,
  );
};

// ─── 6. CorrespondenceMap ────────────────────────────────────────────────────

export const lowerCorrespondenceMap = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  read: ChartMarkBiplotPoints,
): Lowered => {
  const dim1Field = spec.xField;
  const dim2Field = spec.yFields[0]!;
  const rowField = spec.rowField ?? '';
  const colField = spec.columnField ?? '';
  const { points } = read;
  const words = (v: number): string => exactValueText(spec.valueFormat, v);
  const withheldCount = points.filter((p) => p.withheld).length;

  const placedPoints = points.flatMap((p) =>
    !p.withheld && p.x !== undefined && p.y !== undefined ? [[p, p.x, p.y] as const] : [],
  );

  const frame = plainFrame(spec, [
    ...(placedPoints.length === 0 ? ['no coordinates'] : []),
    ...withheldClause(withheldCount),
  ]);

  const [box, legendShapes, truncLegend, legendPos] = promotedLegend(
    spec.legendPosition,
    frame.box,
    [
      [{ kind: 'Dot', colour: colourFor(0) }, rowField],
      [{ kind: 'HollowSquare', colour: colourFor(1) }, colField],
    ],
  );

  const xs = [0.0, ...placedPoints.map(([, x]) => x)];
  const ys = [0.0, ...placedPoints.map(([, , y]) => y)];
  const { niceLo: xLo, niceHi: xHi, ticks: xTicks } = niceDomain(Math.min(...xs), Math.max(...xs));
  const { niceLo: yLo, niceHi: yHi, ticks: yTicks } = niceDomain(Math.min(...ys), Math.max(...ys));

  const tickFs = TICK_FONT_SIZE;
  const tickLh = textLineHeight(tickFs, TEXT_LINE_HEIGHT_FACTOR);
  const yTickTexts = yTicks.map((t) => [t, exactValueText(undefined, t)] as const);
  const xTickTexts = xTicks.map((t) => [t, exactValueText(undefined, t)] as const);
  const yTickW =
    yTickTexts.length === 0
      ? 24.0
      : Math.max(...yTickTexts.map(([, lbl]) => textWidth(tickFs, lbl)));

  const availX0 = r2(box.x0 + yTickW + 10.0);
  const availX1 = r2(box.x1 - 6.0);
  const availY0 = r2(box.y0 + tickLh + 4.0);
  const availY1 = r2(box.y1 - 2.0 * tickLh - 8.0);
  const availW = Math.max(24.0, availX1 - availX0);
  const availH = Math.max(24.0, availY1 - availY0);

  const spanX = Math.max(1e-9, xHi - xLo);
  const spanY = Math.max(1e-9, yHi - yLo);
  const unitScale = Math.min(availW / spanX, availH / spanY);
  const plotW = r2(spanX * unitScale);
  const plotH = r2(spanY * unitScale);
  const px0 = r2(availX0 + (availW - plotW) / 2.0);
  const px1 = r2(px0 + plotW);
  const py0 = r2(availY0 + (availH - plotH) / 2.0);
  const py1 = r2(py0 + plotH);

  const mapX = (x: number): number => r2(px0 + (x - xLo) * unitScale);
  const mapY = (y: number): number => r2(py1 - (y - yLo) * unitScale);

  const [xSuffix, ySuffix] =
    spec.inertia !== undefined && spec.inertia.length === 2
      ? [` (${shareWords(spec.inertia[0]!)})`, ` (${shareWords(spec.inertia[1]!)})`]
      : ['', ''];

  const xTitleSource = axisTitleOf(spec.xTitle, dim1Field);
  const yTitleSource = axisTitleOf(spec.yTitle, dim2Field);

  const chromeShapes: Shape[] = [];
  for (const [t, lbl] of xTickTexts) {
    const sx = mapX(t);
    chromeShapes.push(
      line(sx, py0, sx, py1, styleStrokeInk(GRID_OPACITY, 1.0)),
      label(
        sx,
        r2(py1 + tickLh),
        literal(lbl),
        textStyle(LABEL_OPACITY, 'Middle', tickFs, 'Normal'),
      ),
    );
  }
  for (const [t, lbl] of yTickTexts) {
    const sy = mapY(t);
    chromeShapes.push(
      line(px0, sy, px1, sy, styleStrokeInk(GRID_OPACITY, 1.0)),
      label(
        r2(px0 - 6.0),
        r2(sy + TICK_LABEL_BASELINE_DY),
        literal(lbl),
        textStyle(LABEL_OPACITY, 'End', tickFs, 'Normal'),
      ),
    );
  }
  chromeShapes.push(
    rectangle(px0, py0, plotW, plotH, undefined, {
      ...styleStrokeInk(AXIS_OPACITY, 1.0),
      ...styleFill('none'),
    }),
  );
  if (xLo <= 0.0 && 0.0 <= xHi) {
    const ox = mapX(0.0);
    chromeShapes.push(
      line(ox, py0, ox, py1, { ...styleStrokeInk(AXIS_OPACITY, 1.0), strokeDash: [4.0, 3.0] }),
    );
  }
  if (yLo <= 0.0 && 0.0 <= yHi) {
    const oy = mapY(0.0);
    chromeShapes.push(
      line(px0, oy, px1, oy, { ...styleStrokeInk(AXIS_OPACITY, 1.0), strokeDash: [4.0, 3.0] }),
    );
  }
  if (xTitleSource !== undefined) {
    chromeShapes.push(
      label(
        r2((px0 + px1) / 2.0),
        r2(py1 + 2.0 * tickLh + 2.0),
        boundText(tickFs, plotW, xTitleSource, xSuffix),
        textStyle(LABEL_OPACITY, 'Middle', tickFs, 'Normal'),
      ),
    );
  }
  if (yTitleSource !== undefined) {
    chromeShapes.push(
      label(
        px0,
        r2(py0 - 6.0),
        boundText(tickFs, plotW, yTitleSource, ySuffix),
        textStyle(LABEL_OPACITY, 'Start', tickFs, 'Normal'),
      ),
    );
  }

  let ringShapes: Shape[] = [];
  if (spec.pathField !== undefined) {
    const ringVertices = placedPoints
      .flatMap(([p, x, y]) => (p.pathOrder === undefined ? [] : [[p.pathOrder, x, y] as const]))
      .sort((a, b) => a[0] - b[0]);
    if (ringVertices.length >= 3) {
      const poly = [...ringVertices, ringVertices[0]!].map(([, x, y]) => ({
        x: mapX(x),
        y: mapY(y),
      }));
      ringShapes = [
        polyline(poly, {
          ...styleStrokeInk(0.45, 1.25),
          ...styleFill('none'),
          strokeDash: [4.0, 3.0],
        }),
      ];
    }
  }

  const entities = placedPoints.filter(([p]) => p.label !== '');
  const cRow = colourFor(0);
  const cCol = colourFor(1);
  const markerShapes: Shape[] = [];
  const labelShapes: Shape[] = [];
  const readoutMarks: ChartReadoutMark[] = [];
  const occupied: Box[] = [];
  let suppressedLabels = 0;
  const fs = DATA_LABEL_FONT_SIZE;
  const lh = textLineHeight(fs, TEXT_LINE_HEIGHT_FACTOR);

  const overlaps = (a: Box, b: Box): boolean =>
    a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

  for (const [p, x, y] of entities) {
    const [sx, sy] = [mapX(x), mapY(y)];
    occupied.push({ x0: sx - 5.0, y0: sy - 5.0, x1: sx + 5.0, y1: sy + 5.0 });
    const roleField = p.isColumn ? colField : rowField;
    const id = markOf(roleField, p.label);
    const fact = factOf(spec.factField, rows[p.row]!);
    const coordsText = `(${words(x)}, ${words(y)})`;
    const tip = `${roleField}${TIP_SEPARATOR}${p.label}${TIP_SEPARATOR}${coordsText}`;

    if (p.isColumn) {
      markerShapes.push(
        rectangle(
          r2(sx - 3.5),
          r2(sy - 3.5),
          7.0,
          7.0,
          undefined,
          withFact(
            fact,
            withTip(tip, { ...styleStroke(cCol, 1.75), ...styleFill('none'), markId: id }),
          ),
        ),
      );
    } else {
      markerShapes.push(
        circle(sx, sy, 4.0, withFact(fact, withTip(tip, { ...styleFill(cRow), markId: id }))),
      );
    }

    readoutMarks.push({
      markId: id,
      title: p.label,
      lines: [
        ['role', roleField],
        [dim1Field, words(x)],
        [dim2Field, words(y)],
      ],
      state: 'released',
      x0: r2(sx - 4.0),
      y0: r2(sy - 4.0),
      x1: r2(sx + 4.0),
      y1: r2(sy + 4.0),
    });
  }

  for (const p of points) {
    if (p.withheld && p.label !== '') {
      const roleField = p.isColumn ? colField : rowField;
      readoutMarks.push({
        markId: markOf(roleField, p.label),
        title: p.label,
        lines: [
          ['role', roleField],
          ['', WITHHELD_WORD],
        ],
        state: 'withheld',
        x0: px0,
        y0: py0,
        x1: px1,
        y1: py1,
      });
    }
  }

  for (const [p, x, y] of entities) {
    const [sx, sy] = [mapX(x), mapY(y)];
    const shown = truncateToWidth(fs, Math.max(24.0, plotW * 0.42), p.label);
    const tw = textWidth(fs, shown);
    const candidates: readonly (readonly [number, number, TextAnchor, Box])[] = [
      [
        r2(sx + 6.5),
        r2(sy + TICK_LABEL_BASELINE_DY),
        'Start',
        { x0: sx + 6.5, y0: sy - lh * 0.5, x1: sx + 6.5 + tw, y1: sy + lh * 0.5 },
      ],
      [
        r2(sx - 6.5),
        r2(sy + TICK_LABEL_BASELINE_DY),
        'End',
        { x0: sx - 6.5 - tw, y0: sy - lh * 0.5, x1: sx - 6.5, y1: sy + lh * 0.5 },
      ],
      [
        sx,
        r2(sy - 6.5),
        'Middle',
        { x0: sx - tw * 0.5, y0: sy - 6.5 - lh * 0.8, x1: sx + tw * 0.5, y1: sy - 6.5 + lh * 0.2 },
      ],
      [
        sx,
        r2(sy + lh + 2.0),
        'Middle',
        { x0: sx - tw * 0.5, y0: sy + 4.0, x1: sx + tw * 0.5, y1: sy + 4.0 + lh },
      ],
    ];
    const chosen = candidates.find(
      ([, , , b]) =>
        b.x0 >= px0 - 2.0 &&
        b.x1 <= px1 + 2.0 &&
        b.y0 >= py0 - 2.0 &&
        b.y1 <= py1 + 2.0 &&
        occupied.every((o) => !overlaps(b, o)),
    );
    if (chosen !== undefined) {
      occupied.push(chosen[3]);
      labelShapes.push(
        label(chosen[0], chosen[1], literal(shown), textStyle(undefined, chosen[2], fs, 'Normal')),
      );
    } else {
      suppressedLabels += 1;
    }
  }

  const rowCount = entities.filter(([p]) => !p.isColumn).length;
  const colCount = entities.filter(([p]) => p.isColumn).length;
  const clauses: string[] = [
    `${summaryKindWords(spec.kind, false, [])} of ${said(rowField)} and ${said(colField)}`,
    `${counted(rowCount, 'row entity', 'row entities')} and ${counted(colCount, 'column entity', 'column entities')}`,
    ...(spec.inertia !== undefined && spec.inertia.length === 2
      ? [
          `Inertia ${shareWords(spec.inertia[0]!)} and ${shareWords(spec.inertia[1]!)} (${shareWords(spec.inertia[0]! + spec.inertia[1]!)} total)`,
        ]
      : []),
    ...(entities.length === 0 ? ['No placed entities'] : []),
    ...withheldClause(withheldCount),
  ];

  return laid(
    spec,
    clauses,
    [
      ...chromeShapes,
      ...ringShapes,
      ...markerShapes,
      ...labelShapes,
      ...legendShapes,
      ...frame.note,
      ...frame.titles,
    ],
    () => ({
      ...UNMEASURED,
      truncatedLegendLabels: truncLegend,
      suppressedDataLabels: suppressedLabels,
      legendPlacement: legendPos,
      plotUnits: plotUnitsOf(plotW, plotH),
    }),
    () => readoutMarks,
  );
};
