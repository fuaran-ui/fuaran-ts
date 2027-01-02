// ============================================================================
//  @fuaran-ui/renderer — hierarchical expandable multi-column DataGrid
//  (Phase 3340, D117): WAI-ARIA `role="treegrid"`, `aria-level`, `aria-expanded`
//  on parent rows only, logical lead-column indentation classes, chevron click
//  and ArrowRight/ArrowLeft keyboard expand/collapse via `expandedStateKey`,
//  cycle-safe flattening, and flat DataGrid byte-identity.
// ============================================================================

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { decodeNode, encodeNode } from '@fuaran-ui/ops';
import type { JsonValue, Node } from '@fuaran-ui/schema';
import { fuaran, preEmitValidate, fuaranCodeOf } from '@fuaran-ui/ui';

import type { BindingSources } from '../src/index.js';
import { FuaranRenderer, type FuaranRuntime } from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let container: HTMLDivElement | undefined;

const decode = (wire: string): Node<unknown> => {
  const decoded = decodeNode(wire);
  if (!decoded.ok) throw new Error(`decode failed: ${JSON.stringify(decoded.error)}`);
  return decoded.value;
};

const mount = async (
  tree: Node<unknown>,
  runtime: FuaranRuntime,
  sources?: BindingSources,
): Promise<HTMLDivElement> => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(<FuaranRenderer tree={tree} runtime={runtime} sources={sources ?? {}} />);
  });
  return container;
};

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  vi.restoreAllMocks();
});

const treeGridWire = (extra = '"expandedStateKey":"tg-open",'): string =>
  `{"id":"tg","kind":{"$type":"DataGrid","columns":[{"field":"name","kind":{"$type":"Text"},"label":"Account"},{"field":"amt","kind":{"$type":"Numeric"},"label":"Amount"}],${extra}"parentKeyField":"parentId","rowKeyField":"id","source":{"$type":"State","defaultValue":[{"amt":100,"id":"opex","name":"OpEx","parentId":""},{"amt":60,"id":"eng","name":"Engineering","parentId":"opex"},{"amt":25,"id":"plat","name":"Platform","parentId":"eng"},{"amt":40,"id":"ops","name":"Operations","parentId":"opex"},{"amt":10,"id":"orphan","name":"OrphanRow","parentId":"missing"}],"key":"rows"}}}`;

describe('Phase 3340 (D117) — DataGrid hierarchical treegrid', () => {
  it('renders static-expanded floor with WAI-ARIA treegrid attributes and lead-cell structure', async () => {
    const el = await mount(decode(treeGridWire()), {});
    const table = el.querySelector('table.fuaran-grid');
    expect(table?.getAttribute('role')).toBe('treegrid');

    const rows = Array.from(el.querySelectorAll('tbody > tr.fuaran-grid-row'));
    expect(rows.map((r) => r.getAttribute('aria-level'))).toEqual(['1', '2', '3', '2', '1']);
    expect(rows.map((r) => r.getAttribute('aria-expanded'))).toEqual([
      'true',
      'true',
      null,
      null,
      null,
    ]);
    expect(rows.map((r) => r.getAttribute('role'))).toEqual(['row', 'row', 'row', 'row', 'row']);
    expect(rows[0]!.querySelector('td')?.className).toBe(
      'fuaran-grid-cell fuaran-grid-cell-tree-lead',
    );
    expect(rows[0]!.querySelector('button.fuaran-grid-tree-toggle')?.textContent).toBe('\u25BE');
    expect(rows[2]!.querySelector('span.fuaran-grid-tree-spacer')).not.toBeNull();
    expect(rows[2]!.querySelector('button.fuaran-grid-tree-toggle')).toBeNull();
  });

  it('toggles expand/collapse on chevron click without triggering row selection and supports ArrowLeft/ArrowRight', async () => {
    const writes: [string, JsonValue][] = [];
    const setSelection = vi.fn();
    const runtime: FuaranRuntime = {
      setState: (k, v) => {
        writes.push([k, v]);
      },
      setSelection,
    };
    const tree = decode(treeGridWire());
    const el = await mount(tree, runtime);

    // Click Engineering's Collapse button (second toggle button)
    const toggles = Array.from(el.querySelectorAll('button.fuaran-grid-tree-toggle'));
    expect(toggles).toHaveLength(2);
    await act(async () => {
      toggles[1]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(setSelection).not.toHaveBeenCalled();
    expect(writes).toEqual([['tg-open', ['opex']]]);

    // Re-render with updated state (eng collapsed)
    await act(async () => {
      root!.render(
        <FuaranRenderer
          tree={tree}
          runtime={runtime}
          sources={{ state: { 'tg-open': ['opex'] } }}
        />,
      );
    });
    const collapsedRows = Array.from(el.querySelectorAll('tbody > tr.fuaran-grid-row'));
    expect(collapsedRows).toHaveLength(4);
    expect(collapsedRows[1]!.getAttribute('aria-expanded')).toBe('false');

    // Press ArrowRight on Engineering row to re-expand
    writes.length = 0;
    await act(async () => {
      collapsedRows[1]!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
      );
    });
    expect(writes).toEqual([['tg-open', ['opex', 'eng']]]);

    // Press ArrowLeft on OpEx row (index 0, currently expanded) to collapse OpEx
    writes.length = 0;
    await act(async () => {
      collapsedRows[0]!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
      );
    });
    expect(writes).toEqual([['tg-open', []]]);
  });

  it('breaks self-parent and mutual parentKeyField cycles deterministically', async () => {
    const cyclic = `{"id":"tg-c","kind":{"$type":"DataGrid","columns":[{"field":"name","kind":{"$type":"Text"},"label":"Account"}],"parentKeyField":"parentId","rowKeyField":"id","source":{"$type":"State","defaultValue":[{"id":"s","name":"Self","parentId":"s"},{"id":"a","name":"A","parentId":"b"},{"id":"b","name":"B","parentId":"a"},{"id":"c","name":"ChildOfB","parentId":"b"}],"key":"rows"}}}`;
    const el = await mount(decode(cyclic), {});
    const rows = Array.from(el.querySelectorAll('tbody > tr.fuaran-grid-row'));
    expect(rows).toHaveLength(4);
    expect(rows.map((r) => r.textContent)).toEqual(['Self', 'A', 'B', 'ChildOfB']);
    expect(el.querySelector('button.fuaran-grid-tree-toggle')).toBeNull();
  });

  it('leaves flat DataGrid markup untouched and validates FUARAN226 + round-trip', async () => {
    const flatWire = `{"id":"flat","kind":{"$type":"DataGrid","columns":[{"field":"name","kind":{"$type":"Text"},"label":"Account"}],"rowKeyField":"id","source":{"$type":"State","defaultValue":[{"id":"1","name":"One"}],"key":"rows"}}}`;
    const el = await mount(decode(flatWire), {});
    expect(el.querySelector('table.fuaran-grid')?.getAttribute('role')).toBeNull();
    expect(el.querySelector('tbody > tr')?.getAttribute('aria-level')).toBeNull();
    expect(el.querySelector('.fuaran-grid-cell-tree-lead')).toBeNull();

    const rt = decode(treeGridWire());
    expect(encodeNode(rt)).toBe(treeGridWire());

    const invalidTree = fuaran.dataGrid({
      id: 'bad-tg',
      source: { kind: 'Static', value: [] },
      columns: [
        {
          label: 'Name',
          field: 'name',
          kind: { kind: 'Text' },
          format: { kind: 'None' },
          width: { kind: 'Auto' },
        },
      ],
      rowKeyField: 'id',
      parentKeyField: 'id',
      expandedStateKey: 'host.secret',
    });
    const verdict = preEmitValidate(invalidTree);
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) {
      expect(verdict.error.map(fuaranCodeOf)).toEqual(['FUARAN226', 'FUARAN226']);
    }
  });
});
