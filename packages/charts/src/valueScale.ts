// @fuaran-ui/charts — how a value axis is scaled (Phase 3127, D91, WIRE_FORMAT §3.6.48):
// its domain, its ticks and where a value stands on it. A scale here is one the settled
// chart has kept (`settledSpec`), and `undefined` is the linear axis from zero.

import type { ChartYScale } from '@fuaran-ui/schema';

import type { Domain } from './layout.js';
import { TARGET_TICK_COUNT, decadeOf, log10, niceDomain, pow10 } from './layout.js';

export const isLogarithmic = (scale: ChartYScale | undefined): boolean =>
  scale?.kind === 'Log10' || scale?.kind === 'SymLog';

/** The logarithm-like coordinate of a `SymLog` axis: linear inside the threshold, where
 * one unit is the threshold, and one unit a decade beyond it. The two meet at the
 * threshold, so the scale has no jump there. */
const symLog = (threshold: number, v: number): number => {
  const size = Math.abs(v) / threshold;
  if (size <= 1.0) return v / threshold;
  return v < 0.0 ? -1.0 - log10(size) : 1.0 + log10(size);
};

/** Where a value stands along the axis, in units a linear rule can place. */
export const placeOn = (scale: ChartYScale | undefined): ((v: number) => number) => {
  if (scale?.kind === 'Log10') return log10;
  if (scale?.kind === 'SymLog') return (v) => symLog(scale.linearThreshold, v);
  return (v) => v;
};

/** How many decades one tick may stand from the next, so that `decades` of them carry at
 * most twice the ticks a linear axis aims at. */
const strideOf = (decades: number): number =>
  Math.max(1, Math.ceil(decades / (2.0 * TARGET_TICK_COUNT)));

/** `[lo, hi]` padded where it is one value, which has no extent of its own. */
const padded = (lo: number, hi: number): readonly [number, number] => {
  if (hi > lo) return [lo, hi];
  const room = lo === 0.0 ? 0.5 : Math.abs(lo) * 0.1;
  return [lo - room, hi + room];
};

/** The ticks of a logarithmic axis over `[lo, hi]`, both above zero. Data within a
 * hundredfold is ticked at 1, 2 and 5 of each decade and the axis ends on such a tick;
 * wider data is ticked at whole decades and ends on one. Each tick is a digit times a
 * power of ten, never a sum, so none of them drifts. */
const decadeTicks = (lo: number, hi: number): number[] => {
  const first = decadeOf(lo);
  const last = decadeOf(hi);
  if (hi < 100.0 * lo) {
    const steps: number[] = [];
    for (let k = first - 1; k <= last + 1; k++)
      for (const digit of [1.0, 2.0, 5.0]) steps.push(digit * pow10(k));
    let from = steps.length - 1;
    while (steps[from]! > lo) from--;
    let to = steps.findIndex((t) => t >= hi);
    // One value, standing on a tick: the axis runs to the next one each way.
    if (from === to) {
      from--;
      to++;
    }
    return steps.slice(from, to + 1);
  }
  const top = pow10(last) >= hi ? last : last + 1;
  const step = strideOf(top - first);
  const count = Math.ceil((top - first) / step);
  return Array.from({ length: count + 1 }, (_, i) => pow10(first + i * step));
};

/** The ticks of a `SymLog` axis: zero always, and on each side that holds data the
 * threshold and its decades out to one that covers it. */
const symLogTicks = (threshold: number, lo: number, hi: number): number[] => {
  // How many decades beyond the threshold a side runs; none where it holds nothing.
  const reach = (size: number): number | undefined => {
    if (size <= 0.0) return undefined;
    let k = 0;
    while (threshold * pow10(k) < size * (1.0 - 1e-12) && k < 400) k++;
    return k;
  };
  const down = reach(-lo);
  const up = reach(hi) ?? (down === undefined ? 0 : undefined);
  const step = strideOf((up ?? 0) + (down ?? 0));
  const side = (decades: number | undefined): number[] =>
    decades === undefined
      ? []
      : Array.from(
          { length: Math.ceil(decades / step) + 1 },
          (_, i) => threshold * pow10(i * step),
        );
  return [
    ...side(down)
      .map((t) => -t)
      .reverse(),
    0.0,
    ...side(up),
  ];
};

/** The axis's two ends, the step its numbers are written to and its ticks. */
export const scaleDomain = (scale: ChartYScale | undefined, lo: number, hi: number): Domain => {
  if (scale?.kind === 'FitData') return niceDomain(...padded(lo, hi));
  if (scale?.kind !== 'Log10' && scale?.kind !== 'SymLog')
    return niceDomain(Math.min(0.0, lo), Math.max(0.0, hi));
  const ticks =
    scale.kind === 'Log10' ? decadeTicks(lo, hi) : symLogTicks(scale.linearThreshold, lo, hi);
  return { niceLo: ticks[0]!, niceHi: ticks[ticks.length - 1]!, step: 1.0, ticks };
};
