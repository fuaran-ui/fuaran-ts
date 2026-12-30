// ============================================================================
//  @fuaran-ui/renderer — Phase 2860: every DataGrid Checkbox cell has a
//  non-empty, row-distinct accessible name derived from its column header and
//  its row's identifying cell (no wire change).
// ============================================================================

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { decodeNode } from '@fuaran-ui/ops';
import type { Node } from '@fuaran-ui/schema';

import { FuaranRenderer } from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let container: HTMLDivElement | undefined;

const decode = (wire: string): Node<unknown> => {
  const decoded = decodeNode(wire);
  if (!decoded.ok) throw new Error(`decode failed: ${JSON.stringify(decoded.error)}`);
  return decoded.value;
};

const mount = async (
  wire: string,
  state?: Readonly<Record<string, unknown>>,
): Promise<HTMLDivElement> => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <FuaranRenderer
        tree={decode(wire)}
        runtime={{}}
        sources={state !== undefined ? { state } : {}}
      />,
    );
  });
  return container;
};

const checkboxLabels = (el: HTMLElement): (string | null)[] =>
  Array.from(el.querySelectorAll('input[type="checkbox"]')).map((cb) =>
    cb.getAttribute('aria-label'),
  );

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

describe('Phase 2860 — DataGrid checkbox cells have accessible names', () => {
  it('derives aria-label from the column header and the row identifying cell', async () => {
    const wire = JSON.stringify({
      id: 'g',
      kind: {
        $type: 'DataGrid',
        columns: [
          { kind: { $type: 'Checkbox', get: '<closure>' }, label: 'Select' },
          { field: 'name', kind: { $type: 'Text' }, label: 'Name' },
          { field: 'amount', kind: { $type: 'Numeric' }, label: 'Amount' },
        ],
        rowKeyField: 'id',
        source: {
          $type: 'State',
          defaultValue: [
            { id: 'r1', name: 'Alpha', amount: 10 },
            { id: 'r2', name: 'Beta', amount: 20 },
          ],
          key: 'rows',
        },
      },
    });
    const el = await mount(wire);
    const labels = checkboxLabels(el);
    expect(labels).toEqual(['Select, Alpha', 'Select, Beta']);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('distinguishes multiple checkbox columns and empty headers', async () => {
    const wire = JSON.stringify({
      id: 'g',
      kind: {
        $type: 'DataGrid',
        columns: [
          { kind: { $type: 'Checkbox', get: '<closure>' }, label: '' },
          { kind: { $type: 'Checkbox', get: '<closure>' }, label: 'Approved' },
          { field: 'name', kind: { $type: 'Text' }, label: 'Name' },
        ],
        source: {
          $type: 'State',
          defaultValue: [{ name: 'Alpha' }, { name: 'Beta' }],
          key: 'rows',
        },
      },
    });
    const el = await mount(wire);
    expect(checkboxLabels(el)).toEqual([
      'Column 1, Alpha',
      'Approved, Alpha',
      'Column 1, Beta',
      'Approved, Beta',
    ]);
  });

  it('falls back to the usable row key when no identifying display cell exists', async () => {
    const wire = JSON.stringify({
      id: 'g',
      kind: {
        $type: 'DataGrid',
        columns: [{ kind: { $type: 'Checkbox', get: '<closure>' }, label: 'Include' }],
        rowKeyField: 'id',
        source: {
          $type: 'State',
          defaultValue: [{ id: 'item-1' }, { id: 'item-2' }],
          key: 'rows',
        },
      },
    });
    const el = await mount(wire);
    expect(checkboxLabels(el)).toEqual(['Include, item-1', 'Include, item-2']);
  });

  it('falls back to 1-based row ordinal when neither identifying cell nor row key exists', async () => {
    const wire = JSON.stringify({
      id: 'g',
      kind: {
        $type: 'DataGrid',
        columns: [{ kind: { $type: 'Checkbox', get: '<closure>' }, label: 'Include' }],
        source: {
          $type: 'State',
          defaultValue: [{ flag: true }, { flag: false }],
          key: 'rows',
        },
      },
    });
    const el = await mount(wire);
    expect(checkboxLabels(el)).toEqual(['Include, Row 1', 'Include, Row 2']);
  });

  it('disambiguates colliding first-column values so every row stays distinct', async () => {
    const wire = JSON.stringify({
      id: 'g',
      kind: {
        $type: 'DataGrid',
        columns: [
          { kind: { $type: 'Checkbox', get: '<closure>' }, label: 'Select' },
          { field: 'dept', kind: { $type: 'Text' }, label: 'Department' },
          { field: 'name', kind: { $type: 'Text' }, label: 'Name' },
        ],
        source: {
          $type: 'State',
          defaultValue: [
            { dept: 'Eng', name: 'Alice' },
            { dept: 'Eng', name: 'Bob' },
            { dept: 'Ops', name: 'Carol' },
          ],
          key: 'rows',
        },
      },
    });
    const el = await mount(wire);
    const labels = checkboxLabels(el);
    expect(labels).toEqual(['Select, Eng (Row 1)', 'Select, Eng (Row 2)', 'Select, Ops']);
    expect(new Set(labels).size).toBe(3);
  });

  it('reflects page offset on ordinal fallbacks for paged grids', async () => {
    const wire = JSON.stringify({
      id: 'g',
      kind: {
        $type: 'DataGrid',
        columns: [{ kind: { $type: 'Checkbox', get: '<closure>' }, label: 'Pick' }],
        pageSize: 2,
        pageStateKey: 'p',
        source: {
          $type: 'State',
          defaultValue: [{}, {}, {}, {}],
          key: 'rows',
        },
      },
    });
    const el = await mount(wire, { p: { page: 2 } });
    expect(checkboxLabels(el)).toEqual(['Pick, Row 3', 'Pick, Row 4']);
  });
});
