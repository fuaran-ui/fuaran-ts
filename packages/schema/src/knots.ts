// The knot rule a `Curve` form field's value is held to (Phase 2755).
//
// A curve value is the knot list an `Interpolate` expression reads, so the one
// rule it answers to is that expression's: at least two knots, every coordinate
// finite, `x` strictly increasing, and every gap, rise and secant between
// neighbours finite. The decoder (a `Static` literal), the authoring validator
// and the renderer all ask here, and each refusal names the knot the way the
// compute layer's `InvalidKnots` does, word for word (WIRE_FORMAT.md §3.6.39).

/** One knot: `[x, y]`, the `Interpolate` literal's own pair spelling. */
export type CurveKnot = readonly [number, number];

/** A declared domain or range: `{min, max}`, with `min` below `max`. */
export interface CurveScale {
  readonly min: number;
  readonly max: number;
}

const finite = (v: number): boolean => Number.isFinite(v);

/** A declared scale a curve can be drawn in: both ends finite, `min` below `max`. */
export const isCurveScale = (min: number, max: number): boolean =>
  finite(min) && finite(max) && min < max;

/**
 * The knots of a decoded value — an array of `[x, y]` number pairs — or the
 * sentence saying which member is not one. The pairs are read, not judged.
 */
export const readKnots = (value: unknown): { knots: CurveKnot[] } | { refusal: string } => {
  if (!Array.isArray(value)) return { refusal: 'a knot list is an array of [x, y] pairs' };
  const knots: CurveKnot[] = [];
  for (let k = 0; k < value.length; k++) {
    const item: unknown = value[k];
    if (
      !Array.isArray(item) ||
      item.length !== 2 ||
      typeof item[0] !== 'number' ||
      typeof item[1] !== 'number'
    )
      return { refusal: `knot ${k} is not an [x, y] pair of numbers` };
    knots.push([item[0], item[1]]);
  }
  return { knots };
};

/**
 * The compute layer's knot rule. `undefined` when the knots pass; otherwise the
 * detail `InvalidKnots` carries, after its `interpolate: ` prefix.
 */
export const checkKnots = (knots: readonly CurveKnot[]): string | undefined => {
  const n = knots.length;
  if (n < 2) return `${n} knot(s); a curve needs at least two`;
  for (let k = 0; k < n; k++) {
    const [x, y] = knots[k]!;
    if (!(finite(x) && finite(y))) return `knot ${k} is not finite`;
    if (k > 0) {
      const [px, py] = knots[k - 1]!;
      if (!(x > px)) return `knot ${k}'s x does not strictly increase on knot ${k - 1}'s`;
      if (!(finite(x - px) && finite(y - py) && finite((y - py) / (x - px))))
        return `the segment from knot ${k - 1} to knot ${k} overflows`;
    }
  }
  return undefined;
};

/** `readKnots` then `checkKnots`: `undefined` for a value `Interpolate` accepts. */
export const knotRefusal = (value: unknown): string | undefined => {
  const read = readKnots(value);
  return 'refusal' in read ? read.refusal : checkKnots(read.knots);
};

/**
 * "No curve shaped yet": the straight line across the declared scales, the
 * auto-bind placeholder (mirror of the F# `ControlValueDefaults.curve`).
 */
export const seededCurve = (x: CurveScale, y: CurveScale): CurveKnot[] => [
  [x.min, y.min],
  [x.max, y.max],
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
