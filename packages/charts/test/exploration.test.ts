// What a reader steps through on a drawn chart (Phase 3128, D92) — the twin of the
// reference host's `ChartExplorationTests`. `chart-lowering/exploration/` pins the
// readout, the state a span is written as, and each muted or windowed drawing.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { decodeNode, encodeNode } from '@fuaran-ui/ops';
import { defaults, nodeId } from '@fuaran-ui/schema';
import { describe, expect, it } from 'vitest';

import type { ChartLowerSpec, ChartReadout, ChartRow, ChartView } from '../src/index.js';
import { chartExploration, lowerNode, stage } from '../src/index.js';

import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';

const {
  CHART_ZOOM_STEP,
  WHOLE_VIEW,
  cardEntries,
  entryWords,
  growSpan,
  keyStep,
  navigated,
  navigatorKey,
  nearestStop,
  placeCard,
  readValueRange,
  readWindow,
  selectionWords,
  shiftSpan,
  shownWords,
  soloed,
  spanWords,
  stopsBetween,
  stopsOf,
  toggled,
  valueLadder,
  valuesBetween,
  wheelSteps,
  widened,
  windowWrites,
  zoomSpan,
} = chartExploration;

const DIR = join(wireCorpusRoot(), 'chart-lowering', 'exploration');
const NAMES = existsSync(DIR)
  ? readdirSync(DIR)
      .filter((f) => f.endsWith('.input.json'))
      .map((f) => f.slice(0, -'.input.json'.length))
      .sort()
  : [];

interface Case {
  readonly spec: ChartLowerSpec;
  readonly rows: readonly ChartRow[];
  readonly views: readonly (ChartView & { readonly name: string })[];
}

const read = (name: string): Case => {
  const input = JSON.parse(readFileSync(join(DIR, `${name}.input.json`), 'utf8')) as {
    node: unknown;
    data: ChartRow[];
    views: Case['views'];
  };
  const decoded = decodeNode(JSON.stringify(input.node));
  const kind = decoded.ok ? decoded.value.kind : undefined;
  if (kind?.kind !== 'Visualisation' || kind.visualisation.kind !== 'Chart')
    throw new Error(`${name}: the input is not a Chart this host decodes`);
  return { spec: kind.visualisation.spec, rows: input.data, views: input.views };
};

const drawn = (name: string, { spec, rows }: Case, view: ChartView): string =>
  encodeNode({
    id: nodeId(`chart-${name}`),
    kind: {
      kind: 'Display',
      display: { kind: 'Drawing', spec: stage(spec, rows).lower(undefined, view) },
    },
    state: defaults.stateBehaviour<never>(),
    style: defaults.style,
  });

const readoutIn = ({ spec, rows }: Case, view: ChartView = WHOLE_VIEW): ChartReadout =>
  stage(spec, rows).readout(undefined, view)!;

/** The readout as the vectors write it. */
const facts = (readout: ChartReadout | undefined): unknown => {
  if (readout === undefined) return null;
  const last = readout.stops.length - 1;
  // The state the middle of the axis is written as.
  const first = Math.min(1, last);
  const span = [first, Math.max(first, last - 1)] as const;
  const writes =
    last < 0
      ? []
      : windowWrites(
          readout,
          'w',
          span,
          valuesBetween(readout, span, [readout.y0, readout.y1])?.values,
        );
  return {
    axis: readout.axis,
    box: [readout.x0, readout.y0, readout.x1, readout.y1],
    band: readout.band,
    shares: readout.shares,
    planar: readout.planar,
    ...(readout.window !== undefined ? { window: readout.window } : {}),
    series: readout.series,
    legend: readout.legend.map((b) => [b.series, b.x, b.y, b.width, b.height]),
    stops: readout.stops.map((stop, k) => ({
      at: stop.at,
      place: [stop.place, stop.endPlace],
      words: stop.words,
      ends: [stop.from, stop.to],
      rows: stop.rows,
      entries: readout.entries(k).map((entry) => ({
        series: entry.series,
        row: entry.row,
        mark: entry.markId,
        state: entry.state,
        ...(entry.y !== undefined ? { y: entry.y } : {}),
        words: entry.words,
      })),
    })),
    writes: Object.fromEntries(writes.filter(([, value]) => value !== undefined)),
  };
};

describe.skipIf(NAMES.length === 0)('chart exploration — the vectors (Phase 3128)', () => {
  it('the family is not empty', () => {
    expect(NAMES.length).toBeGreaterThanOrEqual(13);
  });

  it.each(NAMES)('%s — every view reads and draws as the vector says', (name) => {
    const expected = JSON.parse(readFileSync(join(DIR, `${name}.expected.json`), 'utf8')) as Record<
      string,
      { readout: unknown; drawing?: unknown }
    >;
    const input = read(name);
    const { views } = input;
    expect(views.map((v) => v.name).sort()).toEqual(Object.keys(expected).sort());
    for (const view of views) {
      const { readout, drawing } = expected[view.name]!;
      expect(facts(stage(input.spec, input.rows).readout(undefined, view)), view.name).toEqual(
        readout,
      );
      if (drawing !== undefined)
        expect(drawn(name, input, view), view.name).toBe(JSON.stringify(drawing));
      else
        expect(drawn(name, input, view)).toBe(
          encodeNode(lowerNode(`chart-${name}`, input.spec, input.rows)),
        );
    }
  });

  it('no view depends on a withheld value', () => {
    const { spec, rows } = read('band-bars');
    const withRow = (north: number, south: number, west: number): readonly ChartRow[] =>
      rows.map((r) => (r['day'] === 'Wed' ? { ...r, north, south, west } : r));
    const some = withRow(1, 2, 3);
    const other = withRow(90000, -400, 0.5);
    for (const of of [spec, { ...spec, stacked: true }, { ...spec, kind: 'Line' as const }])
      for (const muted of [[], [0], [1, 2]])
        for (const window of [undefined, { from: 'Tue', to: 'Thu' }, { from: 'Wed', to: 'Wed' }]) {
          const a = { spec: of, rows: some, views: [] };
          const b = { spec: of, rows: other, views: [] };
          expect(drawn('w', a, { muted, window })).toBe(drawn('w', b, { muted, window }));
          expect(facts(readoutIn(a, { muted, window }))).toEqual(
            facts(readoutIn(b, { muted, window })),
          );
        }
  });

  it('the nearest stop is the nearest that holds a row, on uneven dates', () => {
    const readout = readoutIn(read('time-uneven'));
    const at = (k: number): number => readout.stops[k]!.at;
    readout.stops.forEach((stop, k) => expect(nearestStop(readout, stop.at)).toBe(k));
    expect(nearestStop(readout, -500)).toBe(0);
    expect(nearestStop(readout, 5000)).toBe(readout.stops.length - 1);
    expect(nearestStop(readout, (at(2) + at(3)) / 2 - 1)).toBe(2);
    expect(nearestStop(readout, (at(2) + at(3)) / 2 + 1)).toBe(3);
    expect(nearestStop({ ...readout, stops: [] }, 10)).toBeUndefined();
  });

  it('a span is written so that it reads back as itself, on every kind of axis', () => {
    for (const name of ['band-bars', 'time-uneven', 'time-instant', 'number-scatter', 'bins']) {
      const readout = readoutIn(read(name));
      for (let a = 0; a < readout.stops.length; a++)
        for (let b = a; b < readout.stops.length; b++) {
          const state = new Map(windowWrites(readout, 'k', [a, b], [1, 2]));
          expect(stopsOf(readout, readWindow((key) => state.get(key), 'k')!)).toEqual([a, b]);
          expect(readValueRange((key) => state.get(key), 'k')).toEqual(
            readout.planar ? [1, 2] : undefined,
          );
        }
      const cleared = windowWrites(readout, 'k', undefined, undefined);
      expect(cleared.every(([, value]) => value === undefined)).toBe(true);
      expect(cleared.map(([key]) => key)).toEqual(
        windowWrites(readout, 'k', [0, 0], undefined).map(([key]) => key),
      );
    }
  });

  it('a stretch of the plot holds the bands it touches and the points inside it', () => {
    const band = readoutIn(read('band-bars'));
    expect(stopsBetween(band, band.stops[2]!.at, band.stops[1]!.at)).toEqual([1, 2]);
    expect(stopsBetween(band, band.x0 + 1, band.x0 + 2)).toEqual([0, 0]);
    const time = readoutIn(read('time-uneven'));
    expect(stopsBetween(time, time.stops[2]!.at + 5, time.stops[3]!.at - 5)).toBeUndefined();
  });

  it('a planar brush is written as values the points inside it hold', () => {
    const readout = readoutIn(read('number-scatter'));
    const span = [0, readout.stops.length - 1] as const;
    expect(valuesBetween(readout, span, [readout.yAt(160), readout.yAt(136)])).toEqual({
      span: [0, 1],
      values: [138, 160],
    });
    expect(valuesBetween(readout, span, [readout.yAt(1), readout.yAt(2)])).toBeUndefined();
    const ladder = valueLadder(readout);
    expect([...ladder].sort((a, b) => a - b)).toEqual(ladder);
    expect(selectionWords(readout, [0, 0], [138, 160])).toContain(', 138 to 160');
  });

  it('a step and a view are said in words', () => {
    const readout = readoutIn(read('band-shares'), { muted: [1] });
    expect(entryWords(readout, 0, readout.entries(0)[0]!)).toBe('Mon, north: 60.0%');
    expect(shownWords(readout)).toBe('2 of 3 series shown; shares are of the series shown');
    expect(spanWords(readout, [0, 1])).toBe('Mon to Tue');
    expect(spanWords(readout, [1, 1])).toBe('Tue');
  });

  it('a key says one step, and none where it would be the page’s', () => {
    const bands = readoutIn(read('band-bars'));
    const plane = readoutIn(read('number-scatter'));
    const none = { shift: false, control: false, alt: false };
    const step = (
      key: string,
      at?: readonly [number, number],
      held = none,
      readout = bands,
      can = true,
    ) => keyStep(readout, can, can, at, key, held);
    expect(step('ArrowRight')).toEqual({ kind: 'Read', stop: 0, entry: 0 });
    expect(step('ArrowLeft')).toEqual({ kind: 'Read', stop: 5, entry: 0 });
    expect(step('ArrowRight', [1, 2])).toEqual({ kind: 'Read', stop: 2, entry: 2 });
    expect(step('ArrowDown', [1, 2])).toEqual({ kind: 'Read', stop: 1, entry: 2 });
    expect(step('ArrowRight', [5, 0])).toEqual({ kind: 'Read', stop: 5, entry: 0 });
    expect(step('ArrowRight', [5, 0], none, { ...bands, window: [0, 5] })).toEqual({
      kind: 'Pan',
      by: 1,
    });
    expect(step('Enter')).toBeUndefined();
    expect(step('Enter', [0, 0])).toEqual({ kind: 'Click' });
    expect(step('Tab', [0, 0])).toBeUndefined();
    expect(step('ArrowRight', [0, 0], { ...none, alt: true })).toBeUndefined();
    expect(step('+')).toEqual({ kind: 'Zoom', factor: CHART_ZOOM_STEP });
    expect(step('+', undefined, none, bands, false)).toBeUndefined();
    expect(step('+', undefined, { ...none, control: true })).toBeUndefined();
    expect(step('ArrowRight', [0, 0], { ...none, shift: true })).toEqual({
      kind: 'Grow',
      stops: 1,
      values: 0,
    });
    expect(step('ArrowUp', [0, 0], { ...none, shift: true })).toBeUndefined();
    expect(step('ArrowUp', [0, 0], { ...none, control: true }, plane)).toEqual({
      kind: 'Shift',
      stops: 0,
      values: 1,
    });
    expect(step('ArrowRight', undefined, none, { ...bands, stops: [] })).toBeUndefined();
  });
});

describe('chart exploration — the steps (Phase 3128)', () => {
  it('a zoom moves by whole stops, never past two or the ends', () => {
    expect(zoomSpan(10, [0, 9], 9, CHART_ZOOM_STEP)).toEqual([2, 9]);
    expect(zoomSpan(10, [0, 9], 0, CHART_ZOOM_STEP)).toEqual([0, 7]);
    expect(zoomSpan(10, [4, 6], 5, CHART_ZOOM_STEP)).toEqual([5, 6]);
    expect(zoomSpan(10, [4, 5], 5, CHART_ZOOM_STEP)).toEqual([4, 5]);
    expect(zoomSpan(10, [4, 5], 5, 1 / CHART_ZOOM_STEP)).toEqual([3, 5]);
    expect(zoomSpan(10, [0, 9], 5, 1 / CHART_ZOOM_STEP)).toEqual([0, 9]);
    expect(zoomSpan(1, [0, 0], 0, CHART_ZOOM_STEP)).toEqual([0, 0]);
    expect(shiftSpan(10, [2, 4], 30)).toEqual([7, 9]);
    expect(shiftSpan(10, [2, 4], -30)).toEqual([0, 2]);
    expect(widened(10, [9, 9])).toEqual([8, 9]);
    expect(widened(10, [3, 3])).toEqual([3, 4]);
    expect(growSpan(10, 3, [3, 5], -4)).toEqual([1, 3]);
  });

  it('a wheel turns in whole steps, and a trackpad’s small ones add up', () => {
    expect(wheelSteps(0, 100, 0)).toEqual([1, 0]);
    expect(wheelSteps(0, -3, 1)).toEqual([-1, 0]);
    expect(wheelSteps(0, 15, 0)).toEqual([0, 15]);
    expect(wheelSteps(30, 15, 0)).toEqual([1, 0]);
  });

  it('a malformed window is none', () => {
    const readOf = (state: Record<string, unknown>) => readWindow((key) => state[key], 'k');
    expect(readOf({})).toBeUndefined();
    expect(readOf({ 'k.from': 1 })).toBeUndefined();
    expect(readOf({ 'k.from': null, 'k.to': 1 })).toBeUndefined();
    expect(readOf({ 'k.from': NaN, 'k.to': 1 })).toBeUndefined();
    expect(readOf({ 'k.from': {}, 'k.to': [] })).toBeUndefined();
    expect(readOf({ 'k.from': '', 'k.to': 'x' })).toBeUndefined();
    expect(readOf({ 'k.from': 'a', 'k.to': 'x' })).toEqual({ from: 'a', to: 'x' });
  });

  it('a mute is undone by the same gesture, never leaves nothing, and a solo is undone too', () => {
    expect(toggled(3, [], 1)).toEqual([1]);
    expect(toggled(3, [1], 1)).toEqual([]);
    expect(toggled(3, [0, 1], 2)).toEqual([0, 1]);
    expect(toggled(1, [], 0)).toEqual([]);
    expect(soloed(3, [], 1)).toEqual([0, 2]);
    expect(soloed(3, [0, 2], 1)).toEqual([]);
  });

  it('the navigator keeps two stops in its window, and the whole keeps its length', () => {
    expect(navigated(10, [2, 5], 'Start', 9)).toEqual([4, 5]);
    expect(navigated(10, [2, 5], 'End', -9)).toEqual([2, 3]);
    expect(navigated(10, [2, 5], 'Window', 9)).toEqual([6, 9]);
    expect(navigatorKey(50, 'PageUp')).toBe(5);
    expect(navigatorKey(50, 'Enter')).toBeUndefined();
  });

  it('a card stands beside the rule, and off the plot where neither side has room', () => {
    expect(placeCard([1000, 600], [200, 100], 300, 200, [100, 400])).toEqual([312, 150]);
    expect(placeCard([1000, 600], [200, 100], 900, 200, [100, 400])).toEqual([688, 150]);
    expect(placeCard([320, 600], [250, 80], 160, 200, [200, 400])).toEqual([35, 108]);
    expect(placeCard([320, 600], [250, 80], 160, 200, [50, 400])).toEqual([35, 412]);
    expect(cardEntries(5, 0)).toEqual([0, 4]);
    expect(cardEntries(40, 20)).toEqual([14, 25]);
  });
});
