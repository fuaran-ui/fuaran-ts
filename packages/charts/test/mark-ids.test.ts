// The inverse of the mark id (Phase 3125), held to the lowering that writes it:
// a chart of each arm is lowered, and every id it stamps on a datum's shape must
// name the row that drew it.

import { describe, expect, it } from 'vitest';

import type { Shape } from '@fuaran-ui/schema';

import { type ChartLowerSpec, type ChartRow, lower, rowOfMarkId } from '../src/index.js';

const idsOf = (shapes: readonly Shape[]): readonly string[] =>
  shapes.flatMap((sh) => [
    ...(sh.style.markId !== undefined ? [sh.style.markId] : []),
    ...(sh.kind === 'Group' ? idsOf(sh.children) : []),
  ]);

const datumIds = (spec: ChartLowerSpec, rows: readonly ChartRow[]): readonly string[] =>
  idsOf(lower(spec, rows).shapes).filter((id) => id.includes('|') && !id.startsWith('annotation|'));

const rows: readonly ChartRow[] = [
  { x: 'a|b', y: 3, z: 9, n: 1.5, day: '2026-01-05', panel: 'P|1' },
  { x: 'c', y: 1, z: 7, n: 2, day: '2026-02-05', panel: 'P2' },
  { x: 'd', y: 2, z: 8, n: 40, day: '2026-03-05', panel: 'P|1' },
];

const base = { xField: 'x', yFields: ['y', 'z'], stacked: false } as const;

const arms: readonly (readonly [string, ChartLowerSpec])[] = [
  ['bar', { ...base, kind: 'Bar' }],
  ['bar in its declared order', { ...base, kind: 'Bar', sortBy: { field: 'y', direction: 'asc' } }],
  ['pie', { ...base, kind: 'Pie', yFields: ['y'] }],
  ['scatter', { ...base, kind: 'Scatter', xField: 'n' }],
  ['temporal scatter', { ...base, kind: 'Scatter', xField: 'day', xScale: 'Temporal' }],
  ['temporal bar', { ...base, kind: 'Bar', xField: 'day', xScale: 'Temporal' }],
  ['heatmap', { ...base, kind: 'Heatmap', yFields: ['panel', 'z'] }],
  ['faceted bar', { ...base, kind: 'Bar', facetField: 'panel' }],
  ['faceted scatter', { ...base, kind: 'Scatter', xField: 'n', facetField: 'panel' }],
];

describe('rowOfMarkId (Phase 3125)', () => {
  it.each(arms)('names the row behind every datum mark: %s', (_name, spec) => {
    const ids = datumIds(spec, rows);
    expect(ids.length).toBeGreaterThanOrEqual(rows.length);
    const found = ids.map((id) => rowOfMarkId(spec, rows, id));
    expect(found).not.toContain(undefined);
    expect(new Set(found)).toEqual(new Set(rows));
  });

  it('names no row for a line, which is one mark for its whole series', () => {
    const spec: ChartLowerSpec = { ...base, kind: 'Line' };
    const ids = idsOf(lower(spec, rows).shapes);
    expect(ids).toContain('y');
    expect(rowOfMarkId(spec, rows, 'y')).toBeUndefined();
  });

  it('names no row that has moved on, nor one whose x is missing', () => {
    expect(rowOfMarkId({ ...base, kind: 'Bar' }, rows, 'y|gone')).toBeUndefined();
    const spec: ChartLowerSpec = { ...base, kind: 'Scatter', xField: 'n' };
    expect(rowOfMarkId(spec, [{ y: 1 }, ...rows], 'y|0')).toBeUndefined();
    expect(rowOfMarkId(spec, [{ y: 1 }, ...rows], 'y|40')).toBe(rows[2]);
  });
});
