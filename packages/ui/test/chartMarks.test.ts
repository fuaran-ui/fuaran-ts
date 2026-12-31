// ============================================================================
//  Phase 3130 (D95) — a box plot, a range bar, a treemap and a flow diagram, and
//  Phase 3131 (D96) a map: the constructor states each, and FUARAN218 refuses
//  columns, regions and rows that are not what the kind draws. The twin of the
//  reference host's tests.
// ============================================================================

import { describe, expect, it } from 'vitest';

import { decodeNode, encodeNode } from '@fuaran-ui/ops';
import type { ChartRegion, Node } from '@fuaran-ui/schema';
import { MAX_CHART_REGIONS, MAX_CHART_REGION_POINTS } from '@fuaran-ui/schema';

import {
  type ChartOptions,
  describePreEmitDefect,
  fuaran,
  fuaranCodeOf,
  preEmitValidate,
} from '../src/index.js';

type Rows = readonly Readonly<Record<string, unknown>>[];

const chart = (
  kind: NonNullable<ChartOptions<never>['kind']>,
  xField: string,
  yFields: readonly string[],
  rows: Rows,
  change: Partial<ChartOptions<never>> = {},
): Node<never> =>
  fuaran.chart<never>({
    id: 'c',
    source: { kind: 'Static', value: rows },
    kind,
    xField,
    yFields,
    ...change,
  });
const FIVE = ['min', 'q1', 'med', 'q3', 'max'];
const box = (g: string, ...five: number[]) => ({
  g,
  ...Object.fromEntries(FIVE.map((f, i) => [f, five[i]])),
});
const boxes = (rows: Rows, change?: Partial<ChartOptions<never>>) =>
  chart('BoxPlot', 'g', FIVE, rows, change);
const spans = (rows: Rows, change?: Partial<ChartOptions<never>>) =>
  chart('RangeBar', 'g', ['from', 'to'], rows, change);
const tiles = (rows: Rows, change?: Partial<ChartOptions<never>>) =>
  chart('Treemap', 'g', ['n'], rows, change);
const flows = (rows: Rows) => chart('Sankey', 'from', ['to', 'n'], rows);

const said = (node: Node<never>): readonly string[] => {
  const result = preEmitValidate(node);
  return result.ok
    ? []
    : result.error.filter((d) => fuaranCodeOf(d) === 'FUARAN218').map(describePreEmitDefect);
};

describe('the four kinds of Phase 3130', () => {
  it('are each stated by the constructor, and written, read and written alike', () => {
    for (const node of [
      boxes([{ ...box('a', 1, 2, 3, 4, 5), far: 9 }], {
        outlierField: 'far',
        orientation: 'Horizontal',
        yScale: { kind: 'FitData' },
      }),
      spans([{ g: 'a', from: '2026-01-02', to: '2026-01-05' }], {
        orientation: 'Horizontal',
        yScale: { kind: 'Temporal' },
      }),
      tiles([{ g: 'a', n: 3, of: 'x' }], { groupField: 'of' }),
      flows([{ from: 'a', to: 'b', n: 3 }]),
    ]) {
      const wire = encodeNode(node);
      const read = decodeNode(wire);
      expect(read.ok && encodeNode(read.value)).toBe(wire);
      expect(preEmitValidate(node).ok).toBe(true);
    }
    expect(encodeNode(tiles([], { groupField: 'of' }))).toContain('"groupField":"of"');
    expect(encodeNode(tiles([]))).not.toContain('orientation');
  });

  it('FUARAN218: each reads a stated number of columns', () => {
    for (const node of [
      chart('BoxPlot', 'g', ['a', 'b', 'c', 'd'], []),
      chart('RangeBar', 'g', ['a'], []),
      chart('Treemap', 'g', ['a', 'b'], []),
      chart('Sankey', 'g', ['a', 'b', 'c'], []),
    ])
      expect(said(node)).toEqual([expect.stringContaining('value column')]);
  });

  it.each<readonly [string, Node<never>, string]>([
    ['two boxes', boxes([box('a', 1, 2, 3, 4, 5), box('a', 1, 2, 3, 4, 5)]), "2 boxes for 'a'"],
    ['a box out of order', boxes([box('a', 1, 4, 3, 4, 5)]), 'not in order'],
    ['an inverted span', spans([{ g: 'a', from: 5, to: 2 }]), 'ends at 2, before it starts at 5'],
    [
      'an end that is no date',
      spans([{ g: 'a', from: 'soon', to: '2026-01-05' }], { yScale: { kind: 'Temporal' } }),
      "an end at 'soon'",
    ],
    [
      'a format for dates',
      spans([], { yScale: { kind: 'Instant' }, valueFormat: { kind: 'Number' } }),
      'drop valueFormat',
    ],
    ['a negative tile', tiles([{ g: 'a', n: -1 }]), 'below zero'],
    ['a negative flow', flows([{ from: 'a', to: 'b', n: -1 }]), 'below zero'],
    [
      'a circle',
      flows([
        { from: 'b', to: 'c', n: 1 },
        { from: 'c', to: 'b', n: 1 },
      ]),
      "flows in a circle, 'b' to 'c' to 'b'",
    ],
  ])('FUARAN218: %s', (_, node, words) => {
    expect(said(node)).toEqual([expect.stringContaining(words)]);
  });

  it('leaves a chart that states its series to be refused for those', () => {
    const node = tiles([{ g: 'a', n: -1 }], { yFields: [] });
    const wire = encodeNode(node).replace('"source"', '"series":[{"field":"n"}],"source"');
    const read = decodeNode(wire);
    expect(read.ok && said(read.value as Node<never>)).toEqual([]);
  });

  it('says nothing of rows it is not given, nor of a kind that is none of the four', () => {
    const query = { kind: 'Query', name: 'q' } as unknown as ChartOptions<never>['source'];
    expect(said(tiles([], { source: query }))).toEqual([]);
    expect(said(chart('Bar', 'g', ['n'], [{ g: 'a', n: -1 }]))).toEqual([]);
  });
});

describe('a map (Phase 3131)', () => {
  const SQUARE = [0, 0, 4, 0, 4, 4, 0, 4];
  const region = (key: string, ...outline: (readonly number[])[]): ChartRegion => ({
    key,
    outline: outline.length === 0 ? [SQUARE] : outline,
  });
  const map = (
    regions: readonly ChartRegion[],
    rows: Rows = [],
    change: Partial<ChartOptions<never>> = {},
  ) => chart('Choropleth', 'g', ['n'], rows, { regions, ...change });

  it('is stated by the constructor, and written, read and written alike', () => {
    const node = map(
      [
        {
          ...region('N', SQUARE, [1, 1, 1, 2, 2, 2]),
          label: { kind: 'Literal', value: 'North' },
          labelAt: { x: 3, y: 3 },
        },
        region('S'),
      ],
      [{ g: 'N', n: 3 }],
    );
    const wire = encodeNode(node);
    expect(wire).toContain('"regions":[{"key":"N","label":');
    const read = decodeNode(wire);
    expect(read.ok && encodeNode(read.value)).toBe(wire);
    expect(preEmitValidate(node).ok).toBe(true);
    expect(encodeNode(tiles([]))).not.toContain('regions');
  });

  it.each<readonly [string, Node<never>, string]>([
    ['two columns', chart('Choropleth', 'g', ['n', 'm'], []), 'names 2 value columns'],
    ['no regions', map([]), 'has no regions'],
    ['a region with no key', map([region('')]), 'no key'],
    ['no outline', map([{ key: 'N', outline: [] }]), "a region 'N' with no outline"],
    ['a ring of odd length', map([region('N', [0, 0, 1])]), 'a ring of 3 numbers'],
    ['a ring of two points', map([region('N', [0, 0, 1, 1])]), 'a ring of 2 points'],
    ['no number', map([region('N', [0, 0, 1, NaN, 2, 2])]), 'a coordinate that is no finite'],
    ['no area', map([region('N', [0, 0, 1, 0, 2, 0])]), 'whose outline has no area'],
    ['one key twice', map([region('N'), region('S'), region('N')]), "2 regions with the key 'N'"],
    [
      'two rows for one region',
      map(
        [region('N')],
        [
          { g: 'N', n: 1 },
          { g: 'N', n: 2 },
        ],
      ),
      "2 rows for the region 'N'",
    ],
    [
      'more regions than a map holds',
      map(Array.from({ length: MAX_CHART_REGIONS + 1 }, (_, i) => region(`${i}`))),
      'at most 2000',
    ],
    [
      'more points than a map holds',
      map([
        region(
          'N',
          Array.from({ length: 2 * (MAX_CHART_REGION_POINTS + 1) }, (_, i) => i),
        ),
      ]),
      'outlines of 30001 points',
    ],
  ])('FUARAN218: %s', (_, node, words) => {
    expect(said(node)).toEqual([expect.stringContaining(words)]);
  });

  it('looks at the regions whether or not it is given the rows', () => {
    const query = { kind: 'Query', name: 'q' } as unknown as ChartOptions<never>['source'];
    expect(said(map([], [], { source: query }))).toEqual([expect.stringContaining('no regions')]);
    expect(said(map([region('N')], [], { source: query }))).toEqual([]);
  });
});

describe('the six promoted kinds (Phase 2656, D106)', () => {
  it('are each stated by the constructor, and written, read and written alike', () => {
    const nodes: Node<never>[] = [
      chart('Fan', 'seg', ['a'], [{ seg: 'Core', a: 0.4, b: 0.35 }], { series2: 'b' }),
      chart(
        'NestedFunnel',
        'stage',
        ['v'],
        [
          { stage: 'Top', v: 100 },
          { stage: 'Mid', v: 60 },
        ],
        { stages: ['Top', 'Mid'], funnelBase: 'Conversion' },
      ),
      chart('Dumbbell', 'item', ['a'], [{ item: 'North', a: 10, b: 14 }], { series2: 'b' }),
      chart(
        'Waterfall',
        'step',
        ['v'],
        [
          { step: 'Start', v: 100 },
          { step: 'Sub', v: 100 },
          { step: 'Gain', v: 20 },
          { step: 'End', v: 120 },
        ],
        {
          steps: [
            { key: 'Start', kind: 'Delta' },
            { key: 'Sub', kind: 'Subtotal' },
            { key: 'Gain', kind: 'Delta' },
            { key: 'End', kind: 'Total' },
          ],
        },
      ),
      chart('Slope', 'item', ['p1'], [{ item: 'North', p1: 10, p2: 18 }], {
        series2: 'p2',
        moverThreshold: 5,
      }),
      chart(
        'CorrespondenceMap',
        'd1',
        ['d2'],
        [
          { item: 'North', d1: 0.4, d2: 0.2 },
          { trait: 'Fast', d1: 0.35, d2: 0.18 },
        ],
        { rowField: 'item', columnField: 'trait', inertia: [0.62, 0.24] },
      ),
    ];
    for (const node of nodes) {
      const wire = encodeNode(node);
      const read = decodeNode(wire);
      expect(read.ok && encodeNode(read.value)).toBe(wire);
      expect(preEmitValidate(node).ok).toBe(true);
    }
  });

  it.each<readonly [string, Node<never>, string]>([
    ['fan without series2', chart('Fan', 'seg', ['a'], []), 'series2'],
    [
      'funnel with fewer than 2 stages',
      chart('NestedFunnel', 's', ['v'], [], { stages: ['One'] }),
      'at least 2',
    ],
    [
      'funnel out of nesting order',
      chart(
        'NestedFunnel',
        's',
        ['v'],
        [
          { s: 'A', v: 50 },
          { s: 'B', v: 80 },
        ],
        { stages: ['A', 'B'] },
      ),
      'exceeds earlier stage',
    ],
    [
      'waterfall step with no key',
      chart('Waterfall', 's', ['v'], [], { steps: [{ key: '', kind: 'Delta' }] }),
      'with no key',
    ],
    [
      'waterfall unreconciled total',
      chart(
        'Waterfall',
        's',
        ['v'],
        [
          { s: 'A', v: 10 },
          { s: 'T', v: 25 },
        ],
        {
          steps: [
            { key: 'A', kind: 'Delta' },
            { key: 'T', kind: 'Total' },
          ],
        },
      ),
      'steps sum to 10',
    ],
    [
      'correspondence inertia out of range',
      chart('CorrespondenceMap', 'd1', ['d2'], [], {
        rowField: 'r',
        columnField: 'c',
        inertia: [0.7, 0.5],
      }),
      'exceeds 1',
    ],
    [
      'correspondence row naming both entities',
      chart('CorrespondenceMap', 'd1', ['d2'], [{ r: 'North', c: 'Fast', d1: 0.2, d2: 0.1 }], {
        rowField: 'r',
        columnField: 'c',
      }),
      'names both',
    ],
  ])('FUARAN218: %s', (_, node, words) => {
    expect(said(node)).toEqual([expect.stringContaining(words)]);
  });
});
