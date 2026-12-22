// @fuaran-ui/charts — how a line runs through its points (Phase 3127, D91): through
// straight segments, or through cubics. A step IS straight segments, with a corner more
// to each point. The curve is laid over the points as they are DRAWN, so it passes
// through the very marks a reader sees, and two areas that share an edge share its curve.

import type { CurveCommand, CurveMethod, DrawPoint, DrawStyle, Shape } from '@fuaran-ui/schema';
import { curveSlopes } from '@fuaran-ui/schema';

import { r2 } from './layout.js';
import { polygon, polyline } from './shapes.js';

/** One cubic to `to`. */
interface Cubic {
  readonly control1: DrawPoint;
  readonly control2: DrawPoint;
  readonly to: DrawPoint;
}

/** One run's points, and the cubics between them where the curve is smooth. */
export interface Trace {
  readonly points: readonly DrawPoint[];
  readonly cubics?: readonly Cubic[];
}

/** The consecutive pairs of a list. */
export const pairwise = <T>(items: readonly T[]): (readonly [T, T])[] =>
  items.slice(1).map((b, k) => [items[k]!, b] as const);

/**
 * The trace of one run. A smooth one takes the slopes of the language's own monotone
 * cubic (`curveSlopes`), which holds each segment between the two points it joins. Under
 * three points, or where the points do not run left to right, there is nothing to smooth.
 */
export const traceThrough = (
  method: CurveMethod | undefined,
  points: readonly DrawPoint[],
): Trace => {
  const steps = pairwise(points);
  if (method === 'step')
    return {
      points: [...points.slice(0, 1), ...steps.flatMap(([a, b]) => [{ x: b.x, y: a.y }, b])],
    };
  if (method !== 'monotoneCubic' || points.length < 3 || steps.some(([a, b]) => b.x <= a.x))
    return { points };
  const slopes = curveSlopes(points.map((p) => [p.x, p.y]));
  return {
    points,
    cubics: steps.map(([a, b], k) => {
      const third = (b.x - a.x) / 3.0;
      return {
        control1: { x: r2(a.x + third), y: r2(a.y + slopes[k]! * third) },
        control2: { x: r2(b.x - third), y: r2(b.y - slopes[k + 1]! * third) },
        to: b,
      };
    }),
  };
};

const cubicTo = (c: Cubic): CurveCommand => ({ kind: 'CubicTo', ...c });
const moveTo = (to: DrawPoint): CurveCommand => ({ kind: 'MoveTo', to });
const lineTo = (to: DrawPoint): CurveCommand => ({ kind: 'LineTo', to });

export const traceLine = ({ points, cubics }: Trace, style: DrawStyle): Shape =>
  cubics === undefined
    ? polyline(points, style)
    : { kind: 'Curve', commands: [moveTo(points[0]!), ...cubics.map(cubicTo)], style };

/** The band between an edge and the edge under it, which was traced the same way. */
export const traceBand = (upper: Trace, lower: Trace, style: DrawStyle): Shape => {
  if (upper.cubics === undefined || lower.cubics === undefined)
    return polygon([...upper.points, ...[...lower.points].reverse()], style);
  const back = lower.cubics
    .map((c, k) => ({ control1: c.control2, control2: c.control1, to: lower.points[k]! }))
    .reverse();
  return {
    kind: 'Curve',
    commands: [
      moveTo(upper.points[0]!),
      ...upper.cubics.map(cubicTo),
      lineTo(lower.points[lower.points.length - 1]!),
      ...back.map(cubicTo),
      { kind: 'Close' },
    ],
    style,
  };
};

/** The band between an edge and a level line, drawn from the level line up. */
export const traceBandOn = (
  baseline: number,
  { points, cubics }: Trace,
  style: DrawStyle,
): Shape => {
  const from = { x: points[0]!.x, y: baseline };
  const to = { x: points[points.length - 1]!.x, y: baseline };
  return cubics === undefined
    ? polygon([from, ...points, to], style)
    : {
        kind: 'Curve',
        commands: [
          moveTo(from),
          lineTo(points[0]!),
          ...cubics.map(cubicTo),
          lineTo(to),
          { kind: 'Close' },
        ],
        style,
      };
};

/** The straight pieces a drawn line is near enough to, for asking whether a label stands
 * on it. */
export const tracePieces = (shape: Shape): (readonly [DrawPoint, DrawPoint])[] => {
  if (shape.kind === 'Polyline') return pairwise(shape.points);
  if (shape.kind !== 'Curve') return [];
  const [first, ...rest] = shape.commands;
  if (first?.kind !== 'MoveTo' || rest.some((c) => c.kind !== 'CubicTo')) return [];
  let from = first.to;
  return rest.flatMap((c) => {
    if (c.kind !== 'CubicTo') return [];
    const start = from;
    from = c.to;
    const at = (t: number): DrawPoint => {
      const u = 1.0 - t;
      const mix = (a: number, b: number, d: number, e: number): number =>
        u * u * u * a + 3.0 * u * u * t * b + 3.0 * u * t * t * d + t * t * t * e;
      return {
        x: mix(start.x, c.control1.x, c.control2.x, c.to.x),
        y: mix(start.y, c.control1.y, c.control2.y, c.to.y),
      };
    };
    return pairwise([start, at(0.25), at(0.5), at(0.75), c.to]);
  });
};
