// ============================================================================
//  Phase 3129 (D94) — what a reader may drag on a chart: the constructors, and
//  what FUARAN216 and FUARAN217 refuse. The twin of the reference host's tests.
// ============================================================================

import { describe, expect, it } from 'vitest';

import { decodeNode, encodeNode } from '@fuaran-ui/ops';
import type { ChartHandle, DrawingScale, Node } from '@fuaran-ui/schema';

import {
  type ChartOptions,
  describePreEmitDefect,
  fuaran,
  fuaranCodeOf,
  preEmitValidate,
} from '../src/index.js';

const chart = (change: Partial<ChartOptions<never>>, ...handles: ChartHandle[]): Node<never> =>
  fuaran.chart<never>({
    id: 'c',
    source: { kind: 'Static', value: [] },
    kind: 'Line',
    xField: 'day',
    yFields: ['orders'],
    viewportStateKey: 'win',
    ...change,
    handles,
  });

const saidOf = (code: string, node: Node<never>): readonly string[] => {
  const result = preEmitValidate(node);
  return result.ok
    ? []
    : result.error.filter((d) => fuaranCodeOf(d) === code).map(describePreEmitDefect);
};
const refused = (words: string, node: Node<never>): void =>
  expect(saidOf('FUARAN217', node).join('\n')).toContain(words);

const target = fuaran.movableLine('Target', 'target', [0, 60], 25);
const monday = fuaran.movablePoint('Monday', 'monday', [0, 60], 'orders', 'Mon');
const january = fuaran.movableMarker('M', 'm', ['2026-01-01', '2026-02-01'], '2026-01-15');

describe('a chart with handles (Phase 3129)', () => {
  it('is written, read and written alike', () => {
    const node = chart(
      { xScale: 'Temporal' },
      { ...target, step: 5 },
      fuaran.movableMarker('Launch', 'launch', ['2026-01-01', '2026-02-01'], '2026-01-15', 7),
    );
    const wire = encodeNode(node);
    expect(wire).toContain(
      '{"label":"Target","moves":{"$type":"ReferenceLine","max":60,"min":0,"value":25},"stateKey":"target","step":5}',
    );
    const read = decodeNode(wire);
    expect(read.ok && encodeNode(read.value)).toBe(wire);
    expect(encodeNode(chart({}))).not.toContain('handles');
  });

  it('FUARAN217: a handle has something to move', () => {
    for (const kind of ['Pie', 'Donut', 'Heatmap'] as const)
      refused('nothing to move', chart({ kind }, target));
    refused('no series', chart({}, fuaran.movablePoint('P', 'p', [0, 1], 'away', 'Mon')));
    refused(
      'histogram',
      chart(
        { kind: 'Histogram', xField: 'from', yFields: ['people'], binEndField: 'to' },
        fuaran.movablePoint('P', 'p', [0, 1], 'people', '0'),
      ),
    );
    refused('numeric x axis', chart({}, fuaran.movableLineX('X', 'x', [0, 1], 0.5)));
    refused('dates or instants', chart({}, january));
    refused('part of a stack', chart({ kind: 'Bar', stacked: true }, monday));
    refused('part of a stack', chart({ kind: 'Area', stacked: true }, monday));
    // A line is never part of one, whatever the chart says.
    expect(saidOf('FUARAN217', chart({ stacked: true }, monday))).toEqual([]);
  });

  it('FUARAN217: its ends, its key and its step are ones it can use', () => {
    refused('in order', chart({}, fuaran.movableLine('T', 't', [60, 0], 25)));
    refused('in order', chart({}, fuaran.movableLine('T', 't', [5, 5], 5)));
    refused('rests outside', chart({}, fuaran.movableLine('T', 't', [0, 60], 90)));
    refused('logarithmic', chart({ yScale: { kind: 'Log10' } }, target));
    refused('above zero', chart({}, { ...target, step: 0 }));
    refused('above zero', chart({}, { ...target, step: -1 }));
    refused('whole number of days', chart({ xScale: 'Temporal' }, { ...january, step: 0.5 }));
    refused('empty stateKey', chart({}, { ...target, stateKey: ' ' }));
    refused("'host.t'", chart({}, { ...target, stateKey: 'host.t' }));
    refused('stretch of its x axis', chart({}, { ...target, stateKey: 'win' }));
    refused('handles[0] does', chart({}, target, { ...monday, stateKey: 'target' }));
    refused('handles[0] moves', chart({}, monday, { ...monday, stateKey: 'again' }));
    refused('empty label', chart({}, { ...target, label: { kind: 'Literal', value: ' ' } }));
    expect(saidOf('FUARAN217', chart({}, target, monday))).toEqual([]);
  });

  it('FUARAN216: a drawing’s handle has a scale a value can be read back from', () => {
    const on = (
      kind: DrawingScale['kind'],
      [placeFrom, placeTo]: readonly [number, number],
      [valueFrom, valueTo]: readonly [number, number],
    ): Node<never> =>
      fuaran.drawing<never>({
        id: 'd',
        viewBox: { minX: 0, minY: 0, width: 100, height: 100 },
        shapes: [],
        handles: [
          fuaran.drawingHandle('h', 'H', {
            yStateKey: 'h',
            yScale: { kind, placeFrom, placeTo, valueFrom, valueTo },
          }),
        ],
      });
    expect(saidOf('FUARAN216', on({ kind: 'Linear' }, [90, 10], [0, 5]))).toEqual([]);
    for (const node of [
      on({ kind: 'Linear' }, [10, 10], [0, 5]),
      on({ kind: 'Linear' }, [90, 10], [5, 5]),
      on({ kind: 'Log10' }, [90, 10], [0, 5]),
      on({ kind: 'SymLog', linearThreshold: 0 }, [90, 10], [0, 5]),
    ])
      expect(saidOf('FUARAN216', node)).toEqual([
        "FUARAN216: drawing 'd' handles[0] ('h') yScale cannot be turned back into a value: it needs two different values, each of which it can place, at two different places",
      ]);
  });
});
