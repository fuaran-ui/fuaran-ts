// The curve control's judgements, as pure functions (Phase 2755) — the twin of
// the reference host's `CurveModel`, read by the React control and by the
// server renderer alike, so the hydrated control and the SSR floor draw and
// announce the same knots the same way.
//
// THE KNOT RULE IS HELD AT EVERY WRITE. A move is CLAMPED, never refused: `y`
// into the range, `x` into the domain and a hair (`curveGap`) short of each
// neighbour, so the control cannot write a value `Interpolate` refuses.
//
// THE ARIA DECISION: each knot is a `role="slider"` with its own tab stop, its
// `y` as `aria-valuenow` within the range and BOTH coordinates in
// `aria-valuetext` ("x 2, y 0.5"). Up / Down move `y`, Left / Right move `x`
// between the neighbours, Page Up / Page Down take ten steps of `y`, Home / End
// move `y` to the range's ends. The table of number inputs beside the plot is
// the other reading of the same value and the server-rendered floor.

import {
  checkKnots,
  seededCurve,
  type CurveKnot,
  type CurveMethod,
  type CurveScale,
} from '@fuaran-ui/schema';

/** The plot's drawing box, in SVG user units. */
export const curveWidth = 320;
export const curveHeight = 200;
export const curvePad = 10;

/** A coordinate as the announcement and the table read it: at most four places. */
export const curveFigure = (v: number): string => String(Number(v.toFixed(4)));

/** The smallest gap `x` keeps from a neighbour: a thousandth of the domain. */
export const curveGap = (xs: CurveScale): number => (xs.max - xs.min) / 1000;

/** One keyboard step on a scale: a hundredth of its extent. */
export const curveStep = (s: CurveScale): number => (s.max - s.min) / 100;

const clampTo = (lo: number, hi: number, v: number): number => Math.max(lo, Math.min(hi, v));

/** The knots the control shows: the value when the knot rule accepts it, else the seeded line. */
export const shownKnots = (
  xs: CurveScale,
  ys: CurveScale,
  value: readonly CurveKnot[],
): readonly CurveKnot[] => (checkKnots(value) === undefined ? value : seededCurve(xs, ys));

/** Move knot `k` to `(x, y)`, clamped into the scales and strictly between its neighbours. */
export const moveKnot = (
  xs: CurveScale,
  ys: CurveScale,
  knots: readonly CurveKnot[],
  k: number,
  target: CurveKnot,
): readonly CurveKnot[] => {
  const n = knots.length;
  if (k < 0 || k >= n) return knots;
  const g = curveGap(xs);
  const lo = k === 0 ? xs.min : knots[k - 1]![0] + g;
  const hi = k === n - 1 ? xs.max : knots[k + 1]![0] - g;
  const x = lo > hi ? knots[k]![0] : clampTo(lo, hi, target[0]);
  const y = clampTo(ys.min, ys.max, target[1]);
  return knots.map((p, i) => (i === k ? ([x, y] as const) : p));
};

/** The knot list a key press on knot `k` produces, or `undefined` for a key that is not the control's. */
export const curveKeyIntent = (
  xs: CurveScale,
  ys: CurveScale,
  knots: readonly CurveKnot[],
  k: number,
  key: string,
): readonly CurveKnot[] | undefined => {
  const p = knots[k];
  if (p === undefined) return undefined;
  const [x, y] = p;
  const sx = curveStep(xs);
  const sy = curveStep(ys);
  const target: CurveKnot | undefined =
    key === 'ArrowUp'
      ? [x, y + sy]
      : key === 'ArrowDown'
        ? [x, y - sy]
        : key === 'ArrowRight'
          ? [x + sx, y]
          : key === 'ArrowLeft'
            ? [x - sx, y]
            : key === 'PageUp'
              ? [x, y + 10 * sy]
              : key === 'PageDown'
                ? [x, y - 10 * sy]
                : key === 'Home'
                  ? [x, ys.min]
                  : key === 'End'
                    ? [x, ys.max]
                    : undefined;
  return target === undefined ? undefined : moveKnot(xs, ys, knots, k, target);
};

/** The announcement of one knot: both coordinates. */
export const curveValueText = ([x, y]: CurveKnot): string =>
  `x ${curveFigure(x)}, y ${curveFigure(y)}`;

/** The accessible name of knot `k` of `n`, under the field's label. */
export const curveKnotLabel = (label: string, k: number, n: number): string => {
  const own = `knot ${k + 1} of ${n}`;
  return label === '' ? own : `${label}, ${own}`;
};

/** A coordinate pair placed in the drawing box: `x` left to right, `y` bottom to top. */
export const curveToView = (xs: CurveScale, ys: CurveScale, [x, y]: CurveKnot): CurveKnot => [
  curvePad + ((x - xs.min) / (xs.max - xs.min)) * (curveWidth - 2 * curvePad),
  curvePad + ((ys.max - y) / (ys.max - ys.min)) * (curveHeight - 2 * curvePad),
];

/** The inverse of `curveToView`, for a pointer. */
export const curveFromView = (xs: CurveScale, ys: CurveScale, [px, py]: CurveKnot): CurveKnot => [
  xs.min + ((px - curvePad) / (curveWidth - 2 * curvePad)) * (xs.max - xs.min),
  ys.max - ((py - curvePad) / (curveHeight - 2 * curvePad)) * (ys.max - ys.min),
];

/**
 * The monotone cubic's tangents — the compute layer's pinned slope rule
 * (Fritsch–Carlson): the end segments' secants at the ends, the mean of two
 * secants of one strict sign inside and zero otherwise; then a flat segment
 * zeroes both its tangents and a tangent over three times its secant is
 * brought down to three times it.
 */
export const curveSlopes = (knots: readonly CurveKnot[]): number[] => {
  const n = knots.length;
  if (n < 2) return new Array<number>(n).fill(0);
  const d = Array.from(
    { length: n - 1 },
    (_, k) => (knots[k + 1]![1] - knots[k]![1]) / (knots[k + 1]![0] - knots[k]![0]),
  );
  const m = new Array<number>(n).fill(0);
  m[0] = d[0]!;
  m[n - 1] = d[n - 2]!;
  for (let k = 1; k < n - 1; k++) {
    const a = d[k - 1]!;
    const b = d[k]!;
    m[k] = (a > 0 && b > 0) || (a < 0 && b < 0) ? (a + b) / 2 : 0;
  }
  for (let k = 0; k < n - 1; k++) {
    if (d[k] === 0) {
      m[k] = 0;
      m[k + 1] = 0;
    } else {
      if (m[k]! / d[k]! > 3) m[k] = 3 * d[k]!;
      if (m[k + 1]! / d[k]! > 3) m[k + 1] = 3 * d[k]!;
    }
  }
  return m;
};

/** The SVG path the control draws through the knots with `method`. */
export const curvePath = (
  method: CurveMethod,
  xs: CurveScale,
  ys: CurveScale,
  knots: readonly CurveKnot[],
): string => {
  if (knots.length === 0) return '';
  const pt = (p: CurveKnot): string => {
    const [px, py] = curveToView(xs, ys, p);
    return `${curveFigure(px)} ${curveFigure(py)}`;
  };
  const parts = [`M ${pt(knots[0]!)}`];
  const m = method === 'monotoneCubic' ? curveSlopes(knots) : [];
  for (let k = 0; k < knots.length - 1; k++) {
    const [xa, ya] = knots[k]!;
    const [xb, yb] = knots[k + 1]!;
    if (method === 'step') parts.push(`L ${pt([xb, ya])} L ${pt([xb, yb])}`);
    else if (method === 'monotoneCubic') {
      const h = xb - xa;
      parts.push(
        `C ${pt([xa + h / 3, ya + (m[k]! * h) / 3])}, ${pt([xb - h / 3, yb - (m[k + 1]! * h) / 3])}, ${pt([xb, yb])}`,
      );
    } else parts.push(`L ${pt([xb, yb])}`);
  }
  return parts.join(' ');
};
