// ============================================================================
//  @fuaran-ui/renderer-server — Phase 2860: SSR DataGrid Checkbox cells emit
//  the identical `aria-label` as the client renderer and `ElementPlan.fs`.
// ============================================================================

import { describe, expect, it } from 'vitest';

import { decodeNode } from '@fuaran-ui/ops';

import { renderToHtml } from '../src/index.js';

const renderWire = (wire: object, state?: Readonly<Record<string, unknown>>): string => {
  const decoded = decodeNode(JSON.stringify(wire));
  if (!decoded.ok) throw new Error(`decode failed: ${JSON.stringify(decoded.error)}`);
  return renderToHtml(decoded.value, state !== undefined ? { sources: { state } } : {});
};

const checkboxLabelsFromHtml = (html: string): string[] =>
  [...html.matchAll(/<input type="checkbox" aria-label="([^"]*)"/g)].map((m) => m[1]!);

describe('Phase 2860 — SSR DataGrid checkbox accessible names', () => {
  it('emits aria-label from column header and identifying cell', () => {
    const html = renderWire({
      id: 'g',
      kind: {
        $type: 'DataGrid',
        columns: [
          { kind: { $type: 'Checkbox', get: '<closure>' }, label: 'Select' },
          { field: 'name', kind: { $type: 'Text' }, label: 'Name' },
        ],
        rowKeyField: 'id',
        source: {
          $type: 'State',
          defaultValue: [
            { id: 'r1', name: 'Alpha' },
            { id: 'r2', name: 'Beta' },
          ],
          key: 'rows',
        },
      },
    });
    expect(checkboxLabelsFromHtml(html)).toEqual(['Select, Alpha', 'Select, Beta']);
  });

  it('falls back to row key, then 1-based row ordinal, and disambiguates collisions', () => {
    const keyHtml = renderWire({
      id: 'g1',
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
    expect(checkboxLabelsFromHtml(keyHtml)).toEqual(['Include, item-1', 'Include, item-2']);

    const ordinalHtml = renderWire(
      {
        id: 'g2',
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
      },
      { p: { page: 2 } },
    );
    expect(checkboxLabelsFromHtml(ordinalHtml)).toEqual(['Pick, Row 3', 'Pick, Row 4']);

    const collisionHtml = renderWire({
      id: 'g3',
      kind: {
        $type: 'DataGrid',
        columns: [
          { kind: { $type: 'Checkbox', get: '<closure>' }, label: '' },
          { field: 'dept', kind: { $type: 'Text' }, label: 'Dept' },
        ],
        source: {
          $type: 'State',
          defaultValue: [{ dept: 'Eng' }, { dept: 'Eng' }, { dept: 'Ops' }],
          key: 'rows',
        },
      },
    });
    expect(checkboxLabelsFromHtml(collisionHtml)).toEqual([
      'Column 1, Eng (Row 1)',
      'Column 1, Eng (Row 2)',
      'Column 1, Ops',
    ]);
  });
});
