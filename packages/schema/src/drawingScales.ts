// Where a value stands along a line and which value stands at a place on it (Phase 3129,
// D94) — the twin of the reference host's `Fuaran.UI.DrawingScales`. A drawing's handle is
// dragged in the drawing's own units and holds a value, so the two directions are written
// once, side by side, over the arithmetic a chart's axis is drawn with.

import { DAY_MS, isoDayNumber, isoInstantMs } from './instant.js';
import type { DrawingScale, DrawingScaleKind } from './types.js';

// ── Powers of ten and logarithms by `+ - * /` alone (Phase 3127, D91) ──
//
// A host's own `log10` and `pow` are not required to agree with another's in the last
// bit, and a tick that lands on a decade in one host and just short of it in the next is
// a different picture. These agree because IEEE arithmetic does.

/** `10^k`, exact for `|k| <= 22` going up and correctly rounded going down. */
export const pow10 = (k: number): number => {
  let p = 1.0;
  for (let i = Math.abs(k); i > 0; i--) p *= 10.0;
  return k < 0 ? 1.0 / p : p;
};

/** The greatest whole `k` with `10^k <= x`, for a finite `x` above zero. */
export const decadeOf = (x: number): number => {
  let k = 0;
  let p = 1.0;
  if (x >= 1.0)
    while (p * 10.0 <= x && k < 400) {
      p *= 10.0;
      k++;
    }
  else
    while (1.0 / p > x && k > -400) {
      p *= 10.0;
      k--;
    }
  return k;
};

const LN_2 = 0.6931471805599453;
const LN_10 = 2.302585092994046;

/** `log10 x` for a finite `x` above zero: the decade, and the logarithm of what is left
 * of it by the area-tangent series, whose eighteenth term is below a double's last bit
 * once the mantissa is under two. */
export const log10 = (x: number): number => {
  if (!(x > 0.0)) return -400.0;
  const decade = decadeOf(x);
  let m = x / pow10(decade);
  let halvings = 0;
  while (m >= 2.0) {
    m /= 2.0;
    halvings++;
  }
  const t = (m - 1.0) / (m + 1.0);
  const t2 = t * t;
  let sum = 0.0;
  for (let n = 18; n >= 0; n--) sum = sum * t2 + 1.0 / (2 * n + 1);
  return decade + (halvings * LN_2 + 2.0 * t * sum) / LN_10;
};

/** The logarithm-like coordinate of a symmetric-log axis: linear inside the threshold,
 * where one unit is the threshold, and one unit a decade beyond it. The two meet at the
 * threshold, so the scale has no jump there. */
export const symLog = (threshold: number, v: number): number => {
  const size = Math.abs(v) / threshold;
  if (size <= 1.0) return v / threshold;
  return v < 0.0 ? -1.0 - log10(size) : 1.0 + log10(size);
};

/** The clock steps under a day, in milliseconds. */
export const CLOCK_STEPS: readonly number[] = [
  ...[1, 2, 5, 10, 20, 50, 100, 200, 500],
  ...[1, 2, 5, 10, 15, 30].map((seconds) => seconds * 1000),
  ...[1, 2, 5, 10, 15, 30].map((minutes) => minutes * 60000),
  ...[1, 2, 3, 6, 12].map((hours) => hours * 3600000),
];

// ── The two directions ───────────────────────────────────────────────────────

/** Where a value stands in units a linear rule can place. */
const along = (kind: DrawingScaleKind, v: number): number =>
  kind.kind === 'Log10' ? log10(v) : kind.kind === 'SymLog' ? symLog(kind.linearThreshold, v) : v;

const back = (kind: DrawingScaleKind, u: number): number => {
  if (kind.kind === 'Log10') return 10.0 ** u;
  if (kind.kind !== 'SymLog') return u;
  if (Math.abs(u) <= 1.0) return u * kind.linearThreshold;
  return u < 0.0
    ? -kind.linearThreshold * 10.0 ** (-u - 1.0)
    : kind.linearThreshold * 10.0 ** (u - 1.0);
};

/** Whether the scale has a place for a value: a logarithm has none at or below zero. */
export const scaleHasPlaceFor = (kind: DrawingScaleKind, v: number): boolean =>
  Number.isFinite(v) && (kind.kind !== 'Log10' || v > 0.0);

/** Whether a place can be turned back into a value: two different values at two different
 * places, each of which the scale can hold. */
export const scaleIsInvertible = (s: DrawingScale): boolean =>
  (s.kind.kind !== 'SymLog' ||
    (Number.isFinite(s.kind.linearThreshold) && s.kind.linearThreshold > 0.0)) &&
  scaleHasPlaceFor(s.kind, s.valueFrom) &&
  scaleHasPlaceFor(s.kind, s.valueTo) &&
  Number.isFinite(s.placeFrom) &&
  Number.isFinite(s.placeTo) &&
  s.placeFrom !== s.placeTo &&
  along(s.kind, s.valueFrom) !== along(s.kind, s.valueTo);

/** Where a value stands. */
export const scaleForward = (s: DrawingScale, v: number): number => {
  const from = along(s.kind, s.valueFrom);
  const till = along(s.kind, s.valueTo);
  return s.placeFrom + ((along(s.kind, v) - from) / (till - from)) * (s.placeTo - s.placeFrom);
};

/** Which value stands at a place, to the last bit and so not yet one to write down. */
const inverse = (s: DrawingScale, place: number): number => {
  const from = along(s.kind, s.valueFrom);
  const till = along(s.kind, s.valueTo);
  return back(s.kind, from + ((place - s.placeFrom) / (s.placeTo - s.placeFrom)) * (till - from));
};

// ── The values a handle takes ────────────────────────────────────────────────
//
// With a step they are `min`, `min + step`, `min + 2 step` and so on up to the last not
// above `max`, as an HTML slider's are. Without one a value is rounded to what one unit of
// the drawing shows where it stands, and never further. Either way it is written as short
// as it is meant: 0.3, not 0.30000000000000004.

/** A handle's two ends, the lesser first. */
export type ScaleBounds = readonly [number, number];

const roundHalfUp = (v: number): number => Math.floor(v + 0.5);

/** `v` to `decimals` places; itself where a double has no such places left to lose. */
const toDecimals = (decimals: number, v: number): number => {
  const scale = pow10(decimals);
  return Math.abs(v) * scale >= 9e15 ? v : roundHalfUp(v * scale) / scale;
};

/** How many decimals a number is written with, or `undefined` for one no short decimal
 * is. */
const decimalsOf = (v: number): number | undefined => {
  for (let d = 0; d <= 12; d++) if (toDecimals(d, v) === v) return d;
  return undefined;
};

/** The place on the step's grid nearest to `k` steps above `min`. */
const onGrid = (min: number, step: number, k: number): number => {
  const v = min + k * step;
  const a = decimalsOf(min);
  const b = decimalsOf(step);
  return a === undefined || b === undefined ? v : toDecimals(Math.max(a, b), v);
};

/** What one unit of the drawing covers where `v` stands, cut down to a round number: a
 * power of ten, a whole day, or a step of the clock. */
const quantum = (s: DrawingScale, v: number): number => {
  if (s.kind.kind === 'Day') return 1.0;
  const place = scaleForward(s, v);
  const covered = Math.max(
    Math.abs(inverse(s, place + 1.0) - v),
    Math.abs(v - inverse(s, place - 1.0)),
  );
  if (s.kind.kind === 'Instant')
    return covered >= DAY_MS
      ? DAY_MS
      : Math.max(...CLOCK_STEPS.filter((step) => step <= covered || step === 1));
  return !Number.isFinite(covered) || covered <= 0.0 ? 0.0 : pow10(decadeOf(covered));
};

const toQuantum = (q: number, v: number): number => {
  if (q <= 0.0) return v;
  return q < 1.0 ? toDecimals(-decadeOf(q), v) : roundHalfUp(v / q) * q;
};

const usableStep = (step: number | undefined): step is number =>
  step !== undefined && Number.isFinite(step) && step > 0.0;

/** The two ends a handle can reach: its bounds, cut to what the scale covers and, with a
 * step, to the grid. */
export const scaleLimits = (
  s: DrawingScale,
  [lo, hi]: ScaleBounds,
  step: number | undefined,
): ScaleBounds => {
  const least = Math.max(lo, Math.min(s.valueFrom, s.valueTo));
  const most = Math.min(hi, Math.max(s.valueFrom, s.valueTo));
  if (!usableStep(step)) return [Math.min(least, most), most];
  // A whole number of steps computed a hair short of one is still that number.
  const first = Math.ceil((least - lo) / step - 1e-9);
  const last = Math.floor((most - lo) / step + 1e-9);
  return [onGrid(lo, step, Math.min(first, last)), onGrid(lo, step, last)];
};

/** The value nearest to `v` that a handle may hold. */
const settle = (
  s: DrawingScale,
  bounds: ScaleBounds,
  step: number | undefined,
  v: number,
): number => {
  const [least, most] = scaleLimits(s, bounds, step);
  if (v <= least) return least;
  if (v >= most) return most;
  const near = usableStep(step)
    ? onGrid(bounds[0], step, roundHalfUp((v - bounds[0]) / step))
    : toQuantum(quantum(s, v), v);
  return Math.min(most, Math.max(least, near));
};

/** The value a handle takes when it is moved to a place. */
export const scaleValueAt = (
  s: DrawingScale,
  bounds: ScaleBounds,
  step: number | undefined,
  place: number,
): number => {
  const nearest = Math.min(
    Math.max(s.placeFrom, s.placeTo),
    Math.max(Math.min(s.placeFrom, s.placeTo), place),
  );
  return settle(s, bounds, step, inverse(s, nearest));
};

/** The value one press of a key moves to, `size` times the plain press: that many steps,
 * or without a step an even move along the drawing, a hundredth of the scale, which on a
 * logarithm is a ratio and not a difference. Always at least one value away. */
export const scaleNudge = (
  s: DrawingScale,
  bounds: ScaleBounds,
  step: number | undefined,
  v: number,
  up: boolean,
  size: number,
): number => {
  const dir = up ? 1.0 : -1.0;
  if (usableStep(step)) return settle(s, bounds, step, v + dir * step * Math.max(1.0, size));
  const rising = s.valueTo > s.valueFrom ? 1.0 : -1.0;
  const place = scaleForward(s, v) + ((dir * rising * (s.placeTo - s.placeFrom)) / 100.0) * size;
  const next = scaleValueAt(s, bounds, step, place);
  return (next - v) * dir > 0.0 ? next : settle(s, bounds, step, v + dir * quantum(s, v));
};

// ── What state holds ─────────────────────────────────────────────────────────

/** A day as state holds it: `YYYY-MM-DD`. */
export const dayHeldText = (day: number): string =>
  new Date(day * DAY_MS).toISOString().slice(0, 10);

/** An instant as state holds it: `YYYY-MM-DDTHH:MM` in UTC, with seconds and milliseconds
 * only where they are not zero, which is how a date-and-time picker writes one. */
export const instantHeldText = (zoned: boolean, ms: number): string => {
  const whole = new Date(ms).toISOString();
  const length = ms % 60000 === 0 ? 16 : ms % 1000 === 0 ? 19 : 23;
  return whole.slice(0, length) + (zoned ? 'Z' : '');
};

/** Whether an instant's text says which offset it is in. */
export const instantIsZoned = (iso: string): boolean =>
  iso.length > 16 && /Z$|[+-]/.test(iso.slice(16));

/** The value state holds, or `undefined` for nothing and for what is no value on this
 * scale. */
export const scaleOfHeld = (kind: DrawingScaleKind, held: unknown): number | undefined => {
  if (kind.kind === 'Day') return typeof held === 'string' ? isoDayNumber(held) : undefined;
  if (kind.kind === 'Instant') return typeof held === 'string' ? isoInstantMs(held) : undefined;
  return typeof held === 'number' && scaleHasPlaceFor(kind, held) ? held : undefined;
};

/** A value as state holds it. */
export const scaleToHeld = (kind: DrawingScaleKind, v: number): number | string =>
  kind.kind === 'Day'
    ? dayHeldText(v)
    : kind.kind === 'Instant'
      ? instantHeldText(kind.zoned, v)
      : v;
