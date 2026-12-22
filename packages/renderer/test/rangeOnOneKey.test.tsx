// ============================================================================
//  Phase 3255 (D93) — one pair, one key: a range control, a chart's window and a
//  filter share it.
//
//  A control keeps the ends a reader has given and no others, so a filter over an
//  end that is not there is skipped and an emptied control shows every row. The
//  chart reads and writes the same object, and what the control cannot show it
//  never writes back.
// ============================================================================

import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type ChartReadout } from '@fuaran-ui/charts';
import { collectStateSeeds, decodeNode } from '@fuaran-ui/ops';
import type { JsonValue, Node } from '@fuaran-ui/schema';

import { type BindingSources, FuaranRenderer } from '../src/index.js';
import { navigatorPaths } from '../src/render/ChartExploration.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KEY = { $type: 'State', key: 'k' };
const DAYS = ['2026-03-01', '2026-03-05', '2026-03-09'];

const param = (name: string, field: string) => ({ field, from: KEY, name });
const step = (op: string, col: string, name: string) => ({
  $type: 'filter',
  pred: {
    $type: 'binary',
    left: { $type: 'col', name: col },
    op,
    right: { $type: 'param', name },
  },
});

/** A control and a grid filtered by its two ends, decoded from their wire spelling. */
const page = (
  kind: Record<string, unknown>,
  [low, high]: readonly [string, string],
): Node<unknown> => {
  const numeric = low === 'min';
  const decoded = decodeNode(
    JSON.stringify({
      id: 'page',
      kind: {
        $type: 'Box',
        layout: { $type: 'Flex', direction: 'Vertical' },
        children: [
          {
            id: 'form',
            kind: {
              $type: 'Form',
              fields: [{ id: 'fld', kind, label: 'Range' }],
              onSubmit: { $type: 'Chain', ops: [] },
              submitLabel: 'Go',
            },
          },
          {
            id: 'grid',
            kind: {
              $type: 'DataGrid',
              columns: [{ field: 'x', kind: { $type: 'Text' }, label: 'X' }],
              rowKeyField: 'x',
              source: {
                $type: 'Transform',
                params: [param('since', low), param('until', high)],
                pipeline: [step('ge', 'x', 'since'), step('le', 'x', 'until')],
                source: { columns: { x: numeric ? [-5, 10, 20] : DAYS } },
              },
            },
          },
        ],
      },
    }),
  );
  if (!decoded.ok) throw new Error(`decode failed: ${decoded.error.message}`);
  return decoded.value;
};

let root: Root;
let host: HTMLDivElement;
let state: Record<string, unknown>;

beforeEach(() => {
  state = {};
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const show = (tree: Node<unknown>, seeded: Record<string, unknown> = {}): void => {
  const Page = () => {
    const [held, setHeld] = useState<Record<string, unknown>>(seeded);
    state = held;
    return (
      <FuaranRenderer
        tree={tree}
        sources={{ state: held } as BindingSources}
        runtime={{
          setState: (key: string, value: JsonValue | null) =>
            setHeld((was) => ({ ...was, [key]: value })),
        }}
      />
    );
  };
  act(() => root.render(<Page />));
};

const inputs = (): HTMLInputElement[] =>
  Array.from(host.querySelectorAll<HTMLInputElement>('.fuaran-field-range input'));
const rows = (): (string | null)[] =>
  Array.from(host.querySelectorAll('tbody td')).map((td) => td.textContent);
const type = (n: number, value: string): void => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    setter.call(inputs()[n]!, value);
    inputs()[n]!.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

describe('a range control and a filter on one key (Phase 3255)', () => {
  it('filters by the ends a reader has given, and by nothing once emptied', () => {
    show(page({ $type: 'DateTimeRange', value: KEY, variant: 'Date' }, ['from', 'to']));
    expect(rows()).toEqual(DAYS);
    type(0, '2026-03-02');
    expect(state['k']).toEqual({ from: '2026-03-02' });
    expect(rows()).toEqual(DAYS.slice(1));
    type(1, '2026-03-05');
    expect(state['k']).toEqual({ from: '2026-03-02', to: '2026-03-05' });
    expect(rows()).toEqual(['2026-03-05']);
    type(0, '');
    expect(state['k']).toEqual({ to: '2026-03-05' });
    type(1, '');
    expect(state['k']).toEqual({});
    expect(rows()).toEqual(DAYS);
  });

  it('writes no zero for an end nobody gave a numeric range', () => {
    show(page({ $type: 'Range', value: KEY }, ['min', 'max']));
    expect(inputs().map((i) => i.value)).toEqual(['', '']);
    type(1, '10');
    expect(state['k']).toEqual({ max: 10 });
    expect(rows()).toEqual(['-5', '10']);
    type(0, '0');
    expect(state['k']).toEqual({ min: 0, max: 10 });
    type(1, '');
    expect(state['k']).toEqual({ min: 0 });
    expect(rows()).toEqual(['10', '20']);
  });

  it('writes one end of a field with no value of its own, whatever it shows', () => {
    show(page({ $type: 'Range' }, ['min', 'max']));
    expect(inputs().map((i) => i.value)).toEqual(['0', '0']);
    type(0, '3');
    expect(state['fld']).toEqual({ min: 3 });
    expect(inputs().map((i) => i.value)).toEqual(['3', '']);
  });

  it('keeps an end it cannot show out of what it writes', () => {
    show(page({ $type: 'DateTimeRange', value: KEY, variant: 'Date' }, ['from', 'to']), {
      k: { from: '2026-03-01T09:00Z', to: '2026-03-05' },
    });
    type(1, '2026-03-09');
    expect(state['k']).toEqual({ to: '2026-03-09' });
  });

  it('keeps a value between its steps and past its bounds, as a chart may write one', () => {
    show(page({ $type: 'Range', max: 9, min: 0, step: 5, value: KEY }, ['min', 'max']), {
      k: { min: 3.25, max: 14, yMin: 1 },
    });
    expect(inputs().map((i) => i.value)).toEqual(['3.25', '14']);
  });

  it('seeds a declared pair as the object the control writes', () => {
    const declared = (kind: Record<string, unknown>) =>
      collectStateSeeds(page(kind, ['from', 'to']))['k'];
    const pair = { from: '2026-03-02', to: '2026-03-05' };
    expect(
      declared({ $type: 'DateTimeRange', value: { ...KEY, defaultValue: pair }, variant: 'Date' }),
    ).toEqual(pair);
    expect(
      declared({ $type: 'Range', value: { ...KEY, defaultValue: { min: 1, max: 4 } } }),
    ).toEqual({ min: 1, max: 4 });
  });

  it('a control with a closure hears what it always heard', () => {
    const tree = page({ $type: 'Range', value: KEY }, ['min', 'max']);
    const heard = vi.fn(() => ({ kind: 'Chain', actions: [] }) as const);
    const walk = (node: unknown): unknown =>
      Array.isArray(node)
        ? node.map(walk)
        : node !== null && typeof node === 'object'
          ? Object.fromEntries(
              Object.entries(node).map(([k, v]) => [
                k,
                k === 'kind' && (v as { kind?: string }).kind === 'Range'
                  ? { ...(v as object), onChange: heard }
                  : walk(v),
              ]),
            )
          : node;
    show(walk(tree) as Node<unknown>);
    type(1, '10');
    expect(heard).toHaveBeenCalledWith([0, 10]);
    expect(state).toEqual({});
  });
});

describe("the navigator's line (Phase 3255)", () => {
  const readout = (rowsAt: readonly (readonly number[])[], planar = false): ChartReadout =>
    ({
      planar,
      y0: 0,
      y1: 40,
      series: [{}],
      stops: rowsAt.map((held, k) => ({ at: k * 10, rows: held })),
      entries: (k: number) => rowsAt[k]!.map((row) => ({ series: 0, row, y: row })),
    }) as unknown as ChartReadout;

  it("joins the rows in their order, as the chart's own line does", () => {
    expect(navigatorPaths(readout([[1], [2], [0]]), [])).toEqual(['M20 0L0 1L10 2']);
    expect(navigatorPaths(readout([[0], [1], [2]]), [])).toEqual(['M0 0L10 1L20 2']);
    expect(navigatorPaths(readout([[1], [2], [0]]), [0])).toEqual([undefined]);
  });

  it('runs along the axis where the chart draws no line, and through a bounded number of points', () => {
    expect(navigatorPaths(readout([[1], [2], [0]], true), [])).toEqual(['M0 1L10 2L20 0']);
    const long = navigatorPaths(readout(Array.from({ length: 4000 }, (_, k) => [3999 - k])), []);
    expect(long[0]!.match(/[ML]/g)).toHaveLength(400);
  });
});
