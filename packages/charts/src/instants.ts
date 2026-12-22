// @fuaran-ui/charts — the `Instant` x axis (Phase 3127, D91, WIRE_FORMAT §3.6.48).
//
// The same calendar as `Temporal`, to the millisecond and in UTC. An instant is a whole
// number of milliseconds since 1970-01-01. Below a day the ticks stand on whole
// multiples of a clock step; from a day up they are `Temporal`'s own, over whole UTC
// days. No `Date`, no locale, no reader's time zone.

import { DAY_MS } from '@fuaran-ui/core-twins';

import type { TemporalStep } from './temporalAxis.js';
import {
  TEMPORAL_LADDER,
  extentOf,
  temporalLabel,
  temporalTickCount,
  temporalTicks,
} from './temporalAxis.js';

const HOUR_MS = 3600000;

/** The clock steps under a day, in milliseconds. */
const CLOCK_STEPS: readonly number[] = [
  ...[1, 2, 5, 10, 20, 50, 100, 200, 500],
  ...[1, 2, 5, 10, 15, 30].map((seconds) => seconds * 1000),
  ...[1, 2, 5, 10, 15, 30].map((minutes) => minutes * 60000),
  ...[1, 2, 3, 6, 12].map((hours) => hours * HOUR_MS),
];

/** How far apart the ticks stand: a clock step in milliseconds, or one of the
 * calendar's. */
export type InstantStep = number | TemporalStep;

const LADDER: readonly InstantStep[] = [...CLOCK_STEPS, ...TEMPORAL_LADDER];

/** The UTC day an instant falls on, in days since 1970-01-01. */
const dayOf = (ms: number): number => Math.floor(ms / DAY_MS);

/** The whole UTC days whose midnights lie inside `[lo, hi]`. */
const midnights = (lo: number, hi: number): readonly [number, number] => [
  Math.ceil(lo / DAY_MS),
  Math.floor(hi / DAY_MS),
];

const tickCount = (step: InstantStep, lo: number, hi: number): number =>
  typeof step === 'number'
    ? Math.floor(hi / step) - Math.ceil(lo / step) + 1
    : temporalTickCount(step, ...midnights(lo, hi));

/** The instants the axis is ticked at under `step`, all inside `[lo, hi]`. */
export const instantTicks = (step: InstantStep, lo: number, hi: number): number[] => {
  if (typeof step !== 'number')
    return temporalTicks(step, ...midnights(lo, hi)).map((day) => day * DAY_MS);
  const first = Math.ceil(lo / step);
  const count = Math.max(0, tickCount(step, lo, hi));
  return Array.from({ length: count }, (_, i) => (first + i) * step);
};

/** The finest step that ticks the domain at most `maxTicks` times. */
export const chooseInstantStep = (maxTicks: number, lo: number, hi: number): InstantStep =>
  LADDER.find((step) => tickCount(step, lo, hi) <= maxTicks) ?? LADDER[LADDER.length - 1]!;

/** The axis's domain: exactly the instants it holds. One instant is given the hour after
 * it, so that it has a scale to stand on. */
export const instantDomain = (instants: readonly number[]): readonly [number, number] => {
  if (instants.length === 0) return [0, HOUR_MS];
  const [lo, hi] = extentOf(instants);
  return hi === lo ? [lo, lo + HOUR_MS] : [lo, hi];
};

const two = (v: number): string => String(v).padStart(2, '0');

/** The time of day under `step`: hours and minutes, and seconds and milliseconds only
 * where the ticks stand that close. */
export const instantTimeText = (stepMs: number, ms: number): string => {
  const inDay = Math.trunc(ms - dayOf(ms) * DAY_MS);
  const part = (unit: number, of: number): string => two(Math.floor(inDay / unit) % of);
  const hoursAndMinutes = `${part(HOUR_MS, 24)}:${part(60000, 60)}`;
  if (stepMs >= 60000) return hoursAndMinutes;
  const seconds = `${hoursAndMinutes}:${part(1000, 60)}`;
  return stepMs >= 1000 ? seconds : `${seconds}.${String(inDay % 1000).padStart(3, '0')}`;
};

/** The day an instant falls on, as a daily tick writes it. */
export const instantDayText = (ms: number): string =>
  temporalLabel({ unit: 'Days', count: 1 }, dayOf(ms));

/** An instant written alone, to the precision the axis is ticked at. */
export const instantLabel = (step: InstantStep, ms: number): string =>
  typeof step === 'number'
    ? `${instantDayText(ms)} ${instantTimeText(step, ms)}`
    : temporalLabel(step, dayOf(ms));
