// Phase 2205 — the evaluator over typed columns: the row-set verbs gather typed
// vectors without boxing, a produced column is held at its type, and the cases a
// typed column cannot hold are refused by name rather than stored mixed.
import { describe, expect, it } from 'vitest';

import type {
  AggFn,
  Cell,
  ColExpr,
  ColumnType,
  DataColumn,
  Table,
  Transform,
} from '@fuaran-ui/schema';

import { columnCells } from '../src/column.js';
import { aggregateCells, evalErrorString, evalPipeline } from '../src/dataframe.js';
import { col } from './tables.js';

const N: Cell = { kind: 'Null' };
const I = (value: number): Cell => ({ kind: 'Int', value });
const F = (value: number): Cell => ({ kind: 'Float', value });
const S = (value: string): Cell => ({ kind: 'Str', value });

const people: Table = {
  schema: [
    { name: 'k', type: 'string' },
    { name: 'n', type: 'int' },
    { name: 'v', type: 'float' },
  ],
  columns: [
    col('k', 'string', [S('a'), S('b'), S('a'), S('c')]),
    col('n', 'int', [I(1), I(2), N, I(4)]),
    col('v', 'float', [F(0.5), N, F(1.5), F(2)]),
  ],
};

const run = (pipeline: Transform[], input: Table = people): Table => {
  const r = evalPipeline(pipeline, input);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};

const cellsOf = (t: Table, name: string): Cell[] =>
  columnCells(t.columns.find((c) => c.name === name)!);

describe('the evaluator returns typed columns', () => {
  it('every output column is typed storage of its schema type', () => {
    const t = run([
      {
        kind: 'filter',
        pred: { kind: 'not', expr: { kind: 'isNull', expr: { kind: 'col', name: 'n' } } },
      },
      { kind: 'sort', by: [{ col: 'n', dir: 'desc' }] },
    ]);
    expect(t.columns.map((c) => c.data.kind)).toEqual(['Strs', 'Ints', 'Floats']);
    expect(cellsOf(t, 'n')).toEqual([I(4), I(2), I(1)]);
    expect(cellsOf(t, 'v')).toEqual([F(2), N, F(0.5)]);
  });

  it('a groupBy reads its aggregates from the typed vectors', () => {
    const t = run([
      {
        kind: 'groupBy',
        keys: ['k'],
        aggs: [
          { name: 'total', fn: 'sum', of: 'n' },
          { name: 'mean', fn: 'mean', of: 'v' },
          { name: 'count', fn: 'count', of: 'v' },
        ],
      },
    ]);
    expect(cellsOf(t, 'k')).toEqual([S('a'), S('b'), S('c')]);
    expect(cellsOf(t, 'total')).toEqual([I(1), I(2), I(4)]);
    expect(cellsOf(t, 'mean')).toEqual([F(1), N, F(2)]);
    expect(cellsOf(t, 'count')).toEqual([I(2), I(0), I(1)]);
    expect(t.columns.map((c) => c.data.kind)).toEqual(['Strs', 'Ints', 'Floats', 'Ints']);
  });

  it('an outer join pads the side without a match with absent rows of its own type', () => {
    const right: Table = {
      schema: [
        { name: 'k', type: 'string' },
        { name: 'w', type: 'int' },
      ],
      columns: [col('k', 'string', [S('b'), S('z')]), col('w', 'int', [I(20), I(99)])],
    };
    const t = run([
      {
        kind: 'join',
        source: { kind: 'Embedded', table: right },
        on: [{ a: 'k', b: 'k' }],
        how: 'outer',
      },
    ]);
    expect(cellsOf(t, 'k')).toEqual([S('a'), S('b'), S('a'), S('c'), N]);
    expect(cellsOf(t, 'w')).toEqual([N, I(20), N, N, I(99)]);
    expect(t.columns.find((c) => c.name === 'w')!.data.kind).toBe('Ints');
  });
});

describe('what a typed column needs ruled', () => {
  it('a union holds each column at the join of its two sides: int over float is float', () => {
    const other: Table = {
      schema: [
        { name: 'k', type: 'string' },
        { name: 'n', type: 'float' },
        { name: 'v', type: 'float' },
      ],
      columns: [col('k', 'string', [S('d')]), col('n', 'float', [F(2.5)]), col('v', 'float', [N])],
    };
    const t = run([{ kind: 'union', source: { kind: 'Embedded', table: other } }]);
    expect(t.schema.find((e) => e.name === 'n')!.type).toBe('float');
    expect(cellsOf(t, 'n')).toEqual([F(1), F(2), N, F(4), F(2.5)]);
  });

  it('a union of two types no column holds together is refused by name', () => {
    const other: Table = {
      schema: [
        { name: 'k', type: 'int' },
        { name: 'n', type: 'int' },
        { name: 'v', type: 'float' },
      ],
      columns: [col('k', 'int', [I(1)]), col('n', 'int', [I(1)]), col('v', 'float', [F(1)])],
    };
    const r = evalPipeline([{ kind: 'union', source: { kind: 'Embedded', table: other } }], people);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error.kind).toBe('TypeError');
  });

  it('a derived int outside 32 bits is refused, never stored wrapped', () => {
    const r = evalPipeline(
      [
        {
          kind: 'derive',
          name: 'big',
          expr: { kind: 'lit', cell: I(4294967294) },
        },
      ],
      people,
    );
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error.kind === 'TypeError' && r.error.detail).toContain('32-bit');
  });

  it('a cast of a non-canonical string to date is refused where the column is stored', () => {
    const r = evalPipeline(
      [
        {
          kind: 'derive',
          name: 'd',
          expr: { kind: 'cast', type: 'date', expr: { kind: 'lit', cell: S('2026-1-5') } },
        },
      ],
      people,
    );
    expect(r.ok).toBe(false);
  });

  it('aggregateCells refuses a cell its source type cannot hold', () => {
    expect(aggregateCells('sum', 'int', [I(1), I(2)])).toEqual({ ok: true, value: I(3) });
    expect(aggregateCells('sum', 'int', [S('x')]).ok).toBe(false);
  });
});

describe('a standard deviation over very small and very large values', () => {
  // The reference's figures (fuaran-core#623), on every path that computes one: a group, a pivot and
  // a decimal column. No window function is a standard deviation; the rolling mean over the same
  // small values is held beside them.
  const D = (value: string): Cell => ({ kind: 'Decimal', value });
  const table = (type: 'float' | 'decimal', cells: Cell[]): Table => ({
    schema: [
      { name: 'k', type: 'string' },
      { name: 'y', type },
    ],
    columns: [
      col('k', 'string', ['a', 'a', 'b', 'b', 'c', 'c'].slice(0, cells.length).map(S)),
      col('y', type, cells),
    ],
  });
  const floats = table('float', [1e-200, 3e-200, 2e-310, 6e-310, 1e200, -1e200].map(F));
  const group: Transform = {
    kind: 'groupBy',
    keys: ['k'],
    aggs: [{ name: 'sd', fn: 'stddev', of: 'y' }],
  };

  it('answers in a group', () => {
    expect(cellsOf(run([group], floats), 'sd')).toEqual([F(1e-200), F(2e-310), F(1e200)]);
  });

  it('answers in a pivot', () => {
    const t = run(
      [{ kind: 'pivot', spec: { index: [], on: 'k', values: 'y', agg: 'stddev' } }],
      floats,
    );
    expect(['a', 'b', 'c'].map((name) => cellsOf(t, name))).toEqual([
      [F(1e-200)],
      [F(2e-310)],
      [F(1e200)],
    ]);
  });

  it('answers over a decimal column', () => {
    const zeros = '0.' + '0'.repeat(199);
    const decimals = table('decimal', [D(zeros + '1'), D(zeros + '3')]);
    expect(cellsOf(run([group], decimals), 'sd')).toEqual([F(1e-200)]);
  });

  it('a window of the same values answers its rolling mean', () => {
    const t = run(
      [
        {
          kind: 'window',
          spec: { partitionBy: ['k'], orderBy: [], fn: 'rollingMean', of: 'y', as: 'm' },
        },
      ],
      floats,
    );
    const means = cellsOf(t, 'm');
    expect([means[1], means[3]]).toEqual([F(2e-200), F(4e-310)]);
  });
});

// Phase 2444 — an integer result outside the int32 band is an OverflowError naming the operation
// and the exact result; its in-band neighbours answer as ints, and a null operand and a float
// beside an int are as they were.
describe('integer arithmetic stays inside the int32 band', () => {
  const expr = (op: string, left: ColExpr, right: ColExpr): ColExpr =>
    op === 'abs'
      ? { kind: 'apply', fn: 'abs', args: [left] }
      : op === 'pow'
        ? { kind: 'apply', fn: 'pow', args: [left, right] }
        : { kind: 'binary', op: op as 'add' | 'sub' | 'mul', left, right };
  const lit = (cell: Cell): ColExpr => ({ kind: 'lit', cell });
  const a: ColExpr = { kind: 'col', name: 'a' };
  /** One row of the value and one of a null. */
  const tableOf = (cell: Cell): Table => {
    const type = cell.kind === 'Float' ? 'float' : 'int';
    return { schema: [{ name: 'a', type }], columns: [col('a', type, [cell, N])] };
  };

  it.each([
    ['add', 2147483647, 1, '2147483648'],
    ['add', -2147483648, -1, '-2147483649'],
    ['sub', 2147483647, -1, '2147483648'],
    ['sub', -2147483648, 1, '-2147483649'],
    ['mul', -2147483648, -1, '2147483648'],
    ['mul', -65536, 32769, '-2147549184'],
    // Past 2^53 and odd, so no float holds either product.
    ['mul', 2147483647, 2147483647, '4611686014132420609'],
    ['pow', 94906267, 2, '9007199515875289'],
    ['pow', 2, 31, '2147483648'],
    ['pow', -1291, 3, '-2151685171'],
    ['abs', -2147483648, 0, '2147483648'],
  ])('%s of %i and %i is refused, naming %s', (op, x, y, exact) => {
    const refused = expr(op, a, lit(I(y)));
    const steps: Transform[] = [
      { kind: 'derive', name: 'o', expr: refused },
      { kind: 'filter', pred: { kind: 'binary', op: 'gt', left: refused, right: lit(I(0)) } },
    ];
    for (const step of steps) {
      const r = evalPipeline([step], tableOf(I(x)));
      const detail = `${op} overflowed int32: ${exact}`;
      expect(r).toEqual({ ok: false, error: { kind: 'OverflowError', detail } });
      expect(!r.ok && evalErrorString(r.error)).toBe(`overflow: ${detail}`);
    }
  });

  it.each<[string, Cell, Cell, Cell]>([
    ['add', I(2147483646), I(1), I(2147483647)],
    ['add', I(-2147483647), I(-1), I(-2147483648)],
    ['sub', I(2147483646), I(-1), I(2147483647)],
    ['sub', I(-2147483647), I(1), I(-2147483648)],
    ['mul', I(65536), I(32767), I(2147418112)],
    ['mul', I(65536), I(-32768), I(-2147483648)],
    ['mul', I(2147483647), I(-1), I(-2147483647)],
    ['pow', I(-2), I(31), I(-2147483648)],
    ['pow', I(1290), I(3), I(2146689000)],
    ['pow', I(-1290), I(3), I(-2146689000)],
    ['abs', I(-2147483647), N, I(2147483647)],
    ['add', I(2147483647), F(1), F(2147483648)],
    ['sub', I(-2147483648), F(1), F(-2147483649)],
    ['mul', F(65536), I(65536), F(4294967296)],
  ])('%s of %o and %o answers %o, and a null beside it a null', (op, x, y, want) => {
    const t = run([{ kind: 'derive', name: 'o', expr: expr(op, a, lit(y)) }], tableOf(x));
    expect(t.schema[1]!.type).toBe(want.kind === 'Float' ? 'float' : 'int');
    expect(cellsOf(t, 'o')).toEqual([want, N]);
  });
});

// Phase 3265 — an aggregate over finite values answers a finite figure or is refused by name: a sum
// past the float range or the int32 band is an OverflowError, a mean and a median past the range of
// their plain formula are taken another way. Each figure is the reference's.
describe('an aggregate that overflows', () => {
  const MAX = Number.MAX_VALUE;
  const D = (value: string): Cell => ({ kind: 'Decimal', value });
  /** Twenty values of the greatest magnitude, whose deviation rounds past the range. */
  const deviates = Array.from('++++-++---+---+---++', (s) => F(s === '+' ? MAX : -MAX));

  /** One aggregate over one group of `cells`, by a group and by a pivot, which must agree. */
  const both = (fn: AggFn, type: ColumnType, cells: Cell[]): ReturnType<typeof evalPipeline> => {
    const input: Table = {
      schema: [
        { name: 'k', type: 'string' },
        { name: 'y', type },
      ],
      columns: [
        col(
          'k',
          'string',
          cells.map(() => S('a')),
        ),
        col('y', type, cells),
      ],
    };
    const group = evalPipeline(
      [{ kind: 'groupBy', keys: [], aggs: [{ name: 'a', fn, of: 'y' }] }],
      input,
    );
    const pivot = evalPipeline(
      [{ kind: 'pivot', spec: { index: [], on: 'k', values: 'y', agg: fn } }],
      input,
    );
    expect(pivot).toEqual(group);
    return group;
  };

  it.each<[AggFn, ColumnType, Cell[], string]>([
    ['sum', 'float', [F(1.7e308), F(1.7e308)], 'sum overflowed the float range'],
    ['sum', 'float', [F(-1.7e308), F(-1.7e308)], 'sum overflowed the float range'],
    // A float total has no second form: one that left the range on the way is refused.
    ['sum', 'float', [F(1.7e308), F(1.7e308), F(-1.7e308)], 'sum overflowed the float range'],
    ['stddev', 'float', deviates, 'stddev overflowed the float range'],
    ['sum', 'int', [I(2147483647), I(1)], 'sum overflowed int32: 2147483648'],
    ['sum', 'int', [I(-2147483648), N, I(-1)], 'sum overflowed int32: -2147483649'],
  ])('%s over a %s column is refused: %#', (fn, type, cells, detail) => {
    expect(both(fn, type, cells)).toEqual({ ok: false, error: { kind: 'OverflowError', detail } });
  });

  it.each<[AggFn, ColumnType, Cell[], Cell]>([
    ['mean', 'float', [F(1.7e308), F(1.7e308)], F(1.7e308)],
    ['mean', 'float', [F(MAX), N, F(MAX), F(MAX)], F(MAX)],
    ['median', 'float', [F(1.7e308), F(1.7e308)], F(1.7e308)],
    ['median', 'float', [F(-1.7e308), F(-1), F(-1.7e308), F(-1.7e308)], F(-1.7e308)],
    ['mean', 'decimal', [D('17' + '0'.repeat(307)), D('17' + '0'.repeat(307))], F(1.7e308)],
    ['median', 'decimal', [D('17' + '0'.repeat(307)), D('17' + '0'.repeat(307))], F(1.7e308)],
    ['sum', 'int', [I(2147483646), I(1)], I(2147483647)],
    ['sum', 'int', [I(-2147483647), I(-1)], I(-2147483648)],
    ['sum', 'int', [I(2147483647), I(1), I(-2)], I(2147483646)],
    // Below here nothing overflows over finite values, and every answer is as it was.
    ['sum', 'float', [F(Infinity), F(1.7e308), F(1.7e308)], F(Infinity)],
    ['sum', 'float', [F(1.7e308), F(1.7e308), F(-Infinity)], F(NaN)],
    ['sum', 'float', [F(NaN), F(1)], F(NaN)],
    ['mean', 'float', [F(-Infinity), F(1)], F(-Infinity)],
    ['mean', 'float', [F(Infinity), F(-Infinity)], F(NaN)],
    ['median', 'float', [F(1.7e308), F(Infinity)], F(Infinity)],
    ['median', 'float', [F(1), F(NaN)], F(NaN)],
    ['stddev', 'float', [F(1), F(Infinity)], F(NaN)],
    ['sum', 'float', [F(0.1), F(0.2), F(0.3)], F(0.6000000000000001)],
    ['mean', 'float', [F(0.1), F(0.2), F(0.3)], F(0.20000000000000004)],
    ['median', 'float', [F(0.1), F(0.2)], F(0.15000000000000002)],
    ['mean', 'int', [I(2147483647), I(2147483647)], F(2147483647)],
    ['sum', 'int', [N], N],
    ['sum', 'float', [N], N],
  ])('%s over a %s column answers: %#', (fn, type, cells, want) => {
    const r = both(fn, type, cells);
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    expect(cellsOf(r.value, 'a')).toEqual([want]);
  });

  it('an int total past 2^53 is still exact', () => {
    // An odd total past 2^53, which no number holds: one more row than reaches it.
    const rows = 2 ** 22 + 3;
    const values = new Int32Array(rows).fill(2147483647);
    const y: DataColumn = {
      name: 'y',
      type: 'int',
      data: { kind: 'Ints', values, validity: { kind: 'AllValid' } },
    };
    const r = evalPipeline(
      [{ kind: 'groupBy', keys: [], aggs: [{ name: 'a', fn: 'sum', of: 'y' }] }],
      { schema: [{ name: 'y', type: 'int' }], columns: [y] },
    );
    const detail = `sum overflowed int32: ${BigInt(rows) * 2147483647n}`;
    expect(r).toEqual({ ok: false, error: { kind: 'OverflowError', detail } });
  });
});
