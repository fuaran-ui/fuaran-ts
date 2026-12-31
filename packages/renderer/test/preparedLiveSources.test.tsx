// Phase 3060 — unified `WeakMap` `PreparedSources` cache in `@fuaran-ui/renderer/bindings`.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { decodeNode } from '@fuaran-ui/ops';
import type { Binding } from '@fuaran-ui/schema';

import { FuaranRenderer } from '../src/Renderer.js';
import {
  type BindingSources,
  prepareLiveSource,
  resolve,
  resolveRowsWithFields,
} from '../src/bindings.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let mountedRoot: Root | undefined;
let mountedContainer: HTMLDivElement | undefined;

afterEach(() => {
  if (mountedRoot !== undefined) {
    act(() => {
      mountedRoot!.unmount();
    });
    mountedRoot = undefined;
  }
  if (mountedContainer !== undefined) {
    mountedContainer.remove();
    mountedContainer = undefined;
  }
});

function makeCountedRows(): {
  readonly rows: ReadonlyArray<Record<string, unknown>>;
  reads: () => number;
} {
  let count = 0;
  const row0: Record<string, unknown> = { region: 'North', units: 10, revenue: 120.5 };
  Object.defineProperty(row0, 'probe', {
    enumerable: true,
    get() {
      count += 1;
      return 1;
    },
  });
  const rows = [
    row0,
    { region: 'North', units: 15, revenue: 180.0, probe: 2 },
    { region: 'South', units: 20, revenue: 250.0, probe: 3 },
  ];
  return { rows, reads: () => count };
}

function makeDashboardTree(widgetCount: number) {
  const fns = ['sum', 'mean', 'max', 'min'] as const;
  const cols = ['units', 'revenue', 'probe'] as const;
  const children = Array.from({ length: widgetCount }, (_, idx) => ({
    id: `m-${idx}`,
    kind: {
      $type: 'Metric',
      label: `Metric ${idx}`,
      value: {
        $type: 'Transform',
        params: [{ name: 'reg', from: { $type: 'Filter', name: 'region' } }],
        source: { $type: 'State', key: 'orders' },
        pipeline: [
          {
            $type: 'filter',
            pred: {
              $type: 'binary',
              op: 'eq',
              left: { $type: 'col', name: 'region' },
              right: { $type: 'param', name: 'reg' },
            },
          },
          {
            $type: 'groupBy',
            keys: [],
            aggs: [
              {
                name: 'val',
                fn: fns[idx % fns.length],
                of: cols[idx % cols.length],
              },
            ],
          },
        ],
      },
    },
  }));
  const decoded = decodeNode(
    JSON.stringify({
      id: 'board',
      kind: { $type: 'Box', layout: { $type: 'Flex', direction: 'Vertical' }, children },
    }),
  );
  if (!decoded.ok) throw new Error(decoded.error.message);
  return decoded.value;
}

describe('Phase 3060 — WeakMap PreparedSources caching in bindings.ts', () => {
  it('prepares a shared $state table once across 12 widgets even without TransformCache and across cloned BindingSources', () => {
    const { rows, reads } = makeCountedRows();
    const tree = makeDashboardTree(12);
    if (tree.kind.kind !== 'Layout' || tree.kind.layout.kind !== 'Box') {
      throw new Error('expected Layout/Box');
    }
    const children = tree.kind.layout.spec.children;

    const sourcesNorth: BindingSources = {
      state: { orders: rows },
      filters: { region: 'North' },
    };

    for (const child of children) {
      if (child.kind.kind !== 'Display' || child.kind.display.kind !== 'Metric') {
        throw new Error('expected Display/Metric');
      }
      const r = resolve(sourcesNorth, child.kind.display.spec.value);
      expect(r.kind).toBe('Resolved');
    }
    expect(reads()).toBe(1);

    // Cloned BindingSources changing unrelated filter / now keeps the cached Table
    const sourcesSouth: BindingSources = {
      ...sourcesNorth,
      now: '2026-12-31T00:00:00Z',
      filters: { region: 'South' },
    };
    const m0 = children[0]!;
    if (m0.kind.kind !== 'Display' || m0.kind.display.kind !== 'Metric') {
      throw new Error('expected Display/Metric');
    }
    const rSouth = resolve(sourcesSouth, m0.kind.display.spec.value);
    expect(rSouth).toEqual({ kind: 'Resolved', value: [{ val: 20 }] });
    expect(reads()).toBe(1);
  });

  it('prepares once across <FuaranRenderer> re-renders and re-prepares when the state array reference changes', () => {
    const first = makeCountedRows();
    const tree = makeDashboardTree(8);
    mountedContainer = document.createElement('div');
    document.body.appendChild(mountedContainer);
    mountedRoot = createRoot(mountedContainer);

    act(() => {
      mountedRoot!.render(
        <FuaranRenderer
          tree={tree}
          sources={{ state: { orders: first.rows }, filters: { region: 'North' } }}
        />,
      );
    });
    expect(first.reads()).toBe(1);
    expect(mountedContainer.textContent).toContain('25');

    // Re-render with cloned BindingSources & updated filter: 0 additional preparations
    act(() => {
      mountedRoot!.render(
        <FuaranRenderer
          tree={tree}
          sources={{ state: { orders: first.rows }, filters: { region: 'South' } }}
        />,
      );
    });
    expect(first.reads()).toBe(1);
    expect(mountedContainer.textContent).toContain('20');

    // Replace orders with a distinct array reference: prepares the new source once
    const second = makeCountedRows();
    act(() => {
      mountedRoot!.render(
        <FuaranRenderer
          tree={tree}
          sources={{ state: { orders: second.rows }, filters: { region: 'North' } }}
        />,
      );
    });
    expect(second.reads()).toBe(1);
  });

  it('caches canonical columnar state tables in resolveRowsWithFields across widgets', () => {
    let reads = 0;
    const colValues = [10, 20];
    const columnsObj: Record<string, unknown> = {};
    Object.defineProperty(columnsObj, 'n', {
      enumerable: true,
      get() {
        reads += 1;
        return colValues;
      },
    });
    const columnarState = {
      schema: [{ name: 'n', type: 'int' }],
      columns: columnsObj,
    };

    const stateBinding: Binding<readonly Record<string, unknown>[]> = {
      kind: 'State',
      key: 'tbl',
      defaultValue: [],
    };
    const first = resolveRowsWithFields({ state: { tbl: columnarState } }, stateBinding);
    const readsAfterFirst = reads;
    expect(readsAfterFirst).toBeGreaterThan(0);

    const second = resolveRowsWithFields(
      { state: { tbl: columnarState }, now: '2026-12-31T01:00:00Z' },
      stateBinding,
    );
    const third = resolveRowsWithFields(
      { state: { tbl: columnarState }, filters: { q: 'abc' } },
      stateBinding,
    );

    expect(first.fields).toEqual([{ name: 'n', type: 'int' }]);
    expect(second.resolution).toEqual({ kind: 'Resolved', value: [{ n: 10 }, { n: 20 }] });
    expect(third.resolution).toEqual({ kind: 'Resolved', value: [{ n: 10 }, { n: 20 }] });
    expect(reads).toBe(readsAfterFirst);
  });

  it('caches refusals per invalid object reference and safely handles primitives/null without WeakMap errors', () => {
    let attempts = 0;
    const badRow0: Record<string, unknown> = { a: 1 };
    Object.defineProperty(badRow0, 'mixed', {
      enumerable: true,
      get() {
        attempts += 1;
        return 1;
      },
    });
    const invalidRows = [badRow0, { a: 2, mixed: 'not-an-int' }];

    const r1 = prepareLiveSource(invalidRows);
    const r2 = prepareLiveSource(invalidRows);
    expect(r1.ok).toBe(false);
    expect(r2).toBe(r1);
    expect(attempts).toBe(1);

    // Primitives and null bypass WeakMap cleanly without throwing
    expect(prepareLiveSource(null).ok).toBe(false);
    expect(prepareLiveSource(undefined).ok).toBe(false);
    expect(prepareLiveSource(42).ok).toBe(false);
    expect(prepareLiveSource('scalar').ok).toBe(false);
    expect(prepareLiveSource(true).ok).toBe(false);
  });
});
