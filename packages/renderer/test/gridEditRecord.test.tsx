// ============================================================================
//  @fuaran-ui/renderer — a declared grid edit is written as its `GridEdit`
//  record (Phase 2750). The twin of the F# renderer's
//  `src/Fuaran.UI.Tests/GridEditRecordTests.fs`: the same rows, the same sort,
//  the same gesture, and the same canonical bytes, pinned as one literal on both
//  sides so the two renderers write one record for one gesture.
//
//  Driven through a real root, as `editableGridChartLoop.test.tsx` drives the
//  whole-rows write: the seam calls are captured and nothing else is assumed.
// ============================================================================

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { decodeNode, encodeGridEdit } from '@fuaran-ui/ops';
import type { Node } from '@fuaran-ui/schema';

import type { BindingSources } from '../src/index.js';
import { FuaranRenderer, type FuaranRuntime } from '../src/index.js';
import { cellOfEntry, gridEditRecordKey, gridEditRecordOf } from '../src/gridEditRecord.js';
import {
  editRowsInSourceOrder,
  sortIndexedByDescriptor,
  sortRowsByDescriptor,
} from '../src/render/Visualisation.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The F# twin's literal, byte for byte. */
const RECORD =
  '{"$type":"GridEdit","key":"orders","op":{"$type":"setCell","col":"qty","row":1,"value":{"$type":"Int","v":21}},"rowKeyField":"id"}';

/**
 * The F# twin's rows literal (Phase 2900): one sorted edit (display index 2,
 * row "b", qty 21) writes the rows back in SOURCE order with one cell changed.
 */
const ROWS_AFTER_SORTED_EDIT = '[{"id":"a","qty":5},{"id":"b","qty":21},{"id":"c","qty":9}]';

/** JSON with object members in ordinal order, the F# canonical writer's order. */
const canonical = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) =>
    x !== null && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(
          Object.entries(x as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : x,
  );

/** Source order a, b, c; sorted by qty descending the grid shows c, a, b. */
const rows = [
  { id: 'a', qty: 5 },
  { id: 'b', qty: 3 },
  { id: 'c', qty: 9 },
];

const sources = (): BindingSources => ({
  state: { orders: rows, 'orders.sort': { column: 1, direction: 'desc' } },
});

const gridWire = (extra: Record<string, unknown>): string =>
  JSON.stringify({
    id: 'g',
    kind: {
      $type: 'DataGrid',
      columns: [
        { field: 'id', kind: { $type: 'Text' }, label: 'Id' },
        { field: 'qty', kind: { $type: 'Numeric' }, label: 'Qty' },
      ],
      editable: true,
      rowKeyField: 'id',
      sortStateKey: 'orders.sort',
      source: { $type: 'State', key: 'orders' },
      ...extra,
    },
  });

let root: Root | undefined;
let container: HTMLDivElement | undefined;

const decode = (wire: string): Node<unknown> => {
  const decoded = decodeNode(wire);
  if (!decoded.ok) throw new Error(`decode failed: ${JSON.stringify(decoded.error)}`);
  return decoded.value;
};

const mount = async (wire: string, runtime: FuaranRuntime): Promise<HTMLDivElement> => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(<FuaranRenderer tree={decode(wire)} runtime={runtime} sources={sources()} />);
  });
  return container;
};

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

const setNativeValue = (el: HTMLInputElement, value: string): void => {
  const proto = Object.getPrototypeOf(el) as object;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
};

/** The qty input of the DISPLAYED row `index` (sorted: c, a, b). */
const qtyInput = (el: HTMLDivElement, index: number): HTMLInputElement => {
  const cells = Array.from(
    el.querySelectorAll<HTMLInputElement>('input.fuaran-grid-cell-editable[type="number"]'),
  );
  return cells[index]!;
};

const edit = async (wire: string, displayIndex: number, value: string) => {
  const calls: [string, unknown][] = [];
  const el = await mount(wire, { setState: (k, v) => calls.push([k, v]), canDispatch: () => true });
  await act(async () => setNativeValue(qtyInput(el, displayIndex), value));
  return calls;
};

describe('a declared grid edit is written as its GridEdit record (Phase 2750)', () => {
  it('writes the record — the F# literal, addressed in source order under a sort — then the rows', async () => {
    const calls = await edit(gridWire({ editOpKey: 'orders.edits' }), 2, '21');
    expect(calls.map(([k]) => k)).toEqual(['orders.edits', 'orders']);
    expect(calls[0]![1]).toEqual(JSON.parse(RECORD));
  });

  it('a mistyped entry writes neither the record nor the rows', async () => {
    const calls = await edit(gridWire({ editOpKey: 'orders.edits' }), 2, '2.5');
    expect(calls).toEqual([]);
  });

  it('a non-finite entry typed into a numeric cell commits nothing, with and without editOpKey (Phase 2901)', async () => {
    // A numeric cell holding no value is a text input committed when the entry
    // parses numerically: the path `Infinity`, `-Infinity` and `1e400` reach
    // (`NaN` is refused at the input; the shared rule holds it too).
    const empty = [{ id: 'a' }, { id: 'b' }];
    for (const extra of [{}, { editOpKey: 'orders.edits' }]) {
      for (const typed of ['NaN', 'Infinity', '-Infinity', '1e400']) {
        const calls: [string, unknown][] = [];
        const wire = gridWire(extra).replace(/"sortStateKey":"orders.sort",/, '');
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
        await act(async () => {
          root!.render(
            <FuaranRenderer
              tree={decode(wire)}
              runtime={{ setState: (k, v) => calls.push([k, v]), canDispatch: () => true }}
              sources={{ state: { orders: empty } }}
            />,
          );
        });
        const qty = Array.from(
          container.querySelectorAll<HTMLInputElement>('input.fuaran-grid-cell-editable'),
        )[1]!;
        await act(async () => setNativeValue(qty, typed));
        expect(calls, `${typed} with ${JSON.stringify(extra)}`).toEqual([]);
        act(() => root!.unmount());
        container.remove();
        root = undefined;
        container = undefined;
      }
    }
  });

  it('a grid without the member writes the rows exactly as before, and no record', async () => {
    const plain = await edit(gridWire({}), 2, '21');
    const declared = await edit(gridWire({ editOpKey: 'orders.edits' }), 2, '21');
    expect(plain.map(([k]) => k)).toEqual(['orders']);
    expect(plain[0]![1]).toEqual(declared[1]![1]);
  });

  it('an edit under a sort changes that cell and leaves the stored row order unchanged (Phase 2900)', async () => {
    for (const extra of [{}, { editOpKey: 'orders.edits' }]) {
      const calls = await edit(gridWire(extra), 2, '21');
      const written = calls.find(([k]) => k === 'orders');
      // The F# twin's rows literal, byte for byte.
      expect(canonical(written?.[1])).toBe(ROWS_AFTER_SORTED_EDIT);
      // And the record, where declared, addresses the same row (source index 1).
      const record = calls.find(([k]) => k === 'orders.edits');
      if (record !== undefined) expect((record[1] as { op: { row: number } }).op.row).toBe(1);
      if (root) act(() => root!.unmount());
      container?.remove();
      root = undefined;
      container = undefined;
    }
  });

  it('the indexed sort is the sort, and with no sort the write is the source as before (Phase 2900)', () => {
    const columns = [{ field: 'qty', kind: { kind: 'Text' }, label: 'Qty' }] as never[];
    const descriptors: (readonly [number, 'asc' | 'desc'] | undefined)[] = [
      undefined,
      [0, 'asc'],
      [0, 'desc'],
      [5, 'asc'],
    ];
    for (const d of descriptors) {
      const indexed = sortIndexedByDescriptor(columns, d, rows);
      expect(indexed.map(([, r]) => r)).toEqual(sortRowsByDescriptor(columns, d, rows));
      for (const [i, r] of indexed) expect(rows[i]).toBe(r);
    }
    expect(editRowsInSourceOrder(undefined, (r) => r, rows)).toEqual(rows);
    const edited = editRowsInSourceOrder(1, (r) => ({ ...(r as object), qty: 21 }), rows);
    expect(canonical(edited)).toBe(ROWS_AFTER_SORTED_EDIT);
  });

  it('a grid whose destination is not its own State source writes no record', async () => {
    const calls = await edit(
      gridWire({ editOpKey: 'orders.edits', editStateKey: 'elsewhere' }),
      0,
      '4',
    );
    expect(calls.map(([k]) => k)).toEqual(['elsewhere']);
  });

  it('the record builder: the same bytes, a non-finite refusal, the substrate refusal', () => {
    const built = gridEditRecordOf('orders', 'id', rows, 1, 'qty', 21);
    expect(built.ok && encodeGridEdit(built.value)).toBe(RECORD);
    for (const n of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])
      expect(cellOfEntry('qty', 'int', n).ok).toBe(false);
    const mistyped = gridEditRecordOf('orders', 'id', rows, 1, 'qty', 2.5);
    expect(mistyped.ok).toBe(false);
  });

  it('recordKey: only an own-State-source destination, and never the destination itself', () => {
    const src = { kind: 'State', key: 'orders' };
    expect(gridEditRecordKey('e', undefined, src)).toBe('e');
    expect(gridEditRecordKey('e', 'orders', src)).toBe('e');
    expect(gridEditRecordKey('e', 'other', src)).toBeUndefined();
    expect(gridEditRecordKey('orders', undefined, src)).toBeUndefined();
    expect(gridEditRecordKey(undefined, undefined, src)).toBeUndefined();
    expect(gridEditRecordKey('e', undefined, { kind: 'Query' })).toBeUndefined();
  });
});
