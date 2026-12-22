// ============================================================================
//  The reader's copy of a chart's or a grid's data (Phase 2768) — the
//  TypeScript twin of the reference host's `GridExport`, held to the SAME
//  expected bytes the reference host's own suite (`ReaderExportTests`) states
//  for the same data, which is what keeps the two renderers' files identical.
// ============================================================================

import { type ChartLowerSpec, type ChartRow, sortedRows, tableModel } from '@fuaran-ui/charts';
import type { Action, ColumnErased } from '@fuaran-ui/schema';
import { describe, expect, it } from 'vitest';

import {
  INLINE_BYTE_LIMIT,
  canonicalCell,
  chartRecords,
  csvDataUrl,
  csvDocument,
  exportFilename,
  gridRecords,
  inlineHref,
  utf8Length,
} from '../src/readerExport.js';

const BOM = '\uFEFF';

const chartFile = (spec: ChartLowerSpec, rows: readonly ChartRow[]): string | null => {
  const file = chartRecords(spec, tableModel(spec, rows), sortedRows(spec, rows));
  return file === null ? null : csvDocument(file[0], file[1]);
};

describe('canonicalCell — the value, never its display', () => {
  it('spells a number as String(x) spells it', () => {
    expect(canonicalCell({ kind: 'Numeric', value: 1250.5 })).toBe('1250.5');
    expect(canonicalCell({ kind: 'Numeric', value: -3 })).toBe('-3');
    expect(canonicalCell({ kind: 'Numeric', value: 0.1 + 0.2 })).toBe('0.30000000000000004');
    expect(canonicalCell({ kind: 'Numeric', value: 1e21 })).toBe('1e+21');
    expect(canonicalCell({ kind: 'Numeric', value: 1e16 })).toBe('10000000000000000');
  });

  it('keeps a decimal its digits, a date its UTC instant, a bool its word, a null nothing', () => {
    expect(canonicalCell({ kind: 'Decimal', value: '12.50' })).toBe('12.50');
    expect(canonicalCell({ kind: 'Date', value: new Date('2026-01-02T00:30:00+01:00') })).toBe(
      '2026-01-01T23:30:00.000Z',
    );
    expect(canonicalCell({ kind: 'Bool', value: true })).toBe('true');
    expect(canonicalCell({ kind: 'Empty' })).toBe('');
  });
});

describe('chartRecords — the plotted columns, every plotted row, in drawing order', () => {
  it('quotes a delimiter, a quote and a line break; a missing value is an empty field', () => {
    const rows = [{ q: 'Q1, East', rev: 1250.5 }, { q: 'Say "hi"', rev: -3 }, { q: 'line\nbreak' }];
    expect(chartFile({ kind: 'Bar', xField: 'q', yFields: ['rev'] }, rows)).toBe(
      `${BOM}q,rev\r\n"Q1, East",1250.5\r\n"Say ""hi""",-3\r\n"line\nbreak",`,
    );
  });

  it("follows sortBy, and a withheld row's values say withheld", () => {
    const rows = [
      { k: 'a', v: 1, w: false },
      { k: 'b', v: 3, w: true },
      { k: 'c', v: 2, w: false },
    ];
    const spec: ChartLowerSpec = {
      kind: 'Bar',
      xField: 'k',
      yFields: ['v'],
      sortBy: { field: 'v', direction: 'desc' },
      withheldField: 'w',
    };
    expect(chartFile(spec, rows)).toBe(`${BOM}k,v\r\nc,2\r\na,1\r\nb,withheld`);
  });

  it('writes a heatmap as one record per drawn cell', () => {
    const rows = [
      { x: 'a', y: 'r1', v: 1 },
      { x: 'a', y: 'r1', v: 9 },
      { x: 'b', y: 'r1', v: 2 },
    ];
    expect(chartFile({ kind: 'Heatmap', xField: 'x', yFields: ['y', 'v'] }, rows)).toBe(
      `${BOM}x,y,v\r\na,r1,1\r\nb,r1,2`,
    );
  });

  it('heads each series stated one by one with its column, and writes its own values', () => {
    const spec: ChartLowerSpec = {
      kind: 'Bar',
      xField: 'q',
      yFields: [],
      normalized: true,
      stacked: true,
      y2Format: { kind: 'Percent' },
      series: [
        { field: 'a', label: { kind: 'Literal', value: 'First' } },
        { field: 'b' },
        { field: 'r', kind: 'Line', axis: 'Secondary', label: { kind: 'Literal', value: 'Rate' } },
      ],
    };
    expect(chartFile(spec, [{ q: 'Q1', a: 30, b: 10, r: 0.25 }])).toBe(
      `${BOM}q,a,b,r\r\nQ1,30,10,0.25`,
    );
  });

  it("keeps a histogram's withheld bin both its bounds, and says its count is withheld", () => {
    const rows = [
      { from: 0, to: 10, n: 4, w: false },
      { from: 10, to: 20, n: 5, w: true },
    ];
    const spec: ChartLowerSpec = {
      kind: 'Histogram',
      xField: 'from',
      binEndField: 'to',
      yFields: ['n'],
      withheldField: 'w',
    };
    expect(chartFile(spec, rows)).toBe(`${BOM}from,to,n\r\n0,10,4\r\n10,20,withheld`);
  });

  it('offers no file for a chart with no rows', () => {
    expect(chartFile({ kind: 'Bar', xField: 'q', yFields: ['rev'] }, [])).toBeNull();
  });
});

describe('gridRecords — the text the reader sees', () => {
  it('cuts action columns and formats each cell through its column', () => {
    const amount: ColumnErased<unknown> = {
      width: { kind: 'Auto' },
      label: 'Amount',
      field: 'amount',
      format: { kind: 'Number', decimals: 2 },
      kind: { kind: 'Numeric' },
    };
    const action: ColumnErased<unknown> = {
      width: { kind: 'Auto' },
      label: 'Act',
      field: 'amount',
      format: { kind: 'None' },
      kind: {
        kind: 'Button',
        label: { kind: 'Literal', value: 'Go' },
        onClick: () => undefined as unknown as Action<unknown>,
      },
    };
    expect(gridRecords('', [amount, action], [{ amount: 1.5 }])).toEqual([['Amount'], [['1.50']]]);
  });
});

describe('the inline file', () => {
  it('percent-encodes as the reference host does, the five characters encodeURIComponent leaves included', () => {
    expect(csvDataUrl(csvDocument(['H'], [['c'], ['=1+1']]))).toBe(
      'data:text/csv;charset=utf-8,%EF%BB%BFH%0D%0Ac%0D%0A%22%27%3D1%2B1%22',
    );
    expect(csvDataUrl("!'()*")).toBe('data:text/csv;charset=utf-8,%21%27%28%29%2A');
  });

  it('omits the control over the limit', () => {
    expect(inlineHref('x'.repeat(INLINE_BYTE_LIMIT + 1))).toBeNull();
    expect(inlineHref('small')).not.toBeNull();
  });

  it("counts UTF-8's bytes, a surrogate pair four", () => {
    expect(utf8Length('a\u00e9\u20ac\u{1F600}')).toBe(10);
  });

  it('names the file from the node id', () => {
    expect(exportFilename('takings')).toBe('takings.csv');
    expect(exportFilename('a b/c')).toBe('a-b-c.csv');
    expect(exportFilename('...')).toBe('export.csv');
  });
});
