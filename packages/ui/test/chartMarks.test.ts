// ============================================================================
//  Phase 3130 (D95) — a box plot, a range bar, a treemap and a flow diagram: the
//  constructor states each, and FUARAN218 refuses columns and rows that are not
//  what the kind draws. The twin of the reference host's tests.
// ============================================================================

import { describe, expect, it } from 'vitest';

import { decodeNode, encodeNode } from '@fuaran-ui/ops';
import type { Node } from '@fuaran-ui/schema';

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
