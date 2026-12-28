// Phase 3266 — a cast to int, float, date and timestamp answers, or is refused, as the reference's is.
// A shared error vector says only that a pipeline is refused, so the class and the text are pinned here,
// with the values the wire has no number for. Phase 3267 — so is the date text dateDiffDays reads. Phase
// 3268 — so are the parts datePart refuses and the cuts substr refuses.
import { describe, expect, it } from 'vitest';

import type { AggFn, Cell, ColExpr, ColumnType, Table } from '@fuaran-ui/schema';

import { columnCells } from '../src/column.js';
import { evalPipeline } from '../src/dataframe.js';
import { col } from './tables.js';

const I = (value: number): Cell => ({ kind: 'Int', value });
const F = (value: number): Cell => ({ kind: 'Float', value });
const S = (value: string): Cell => ({ kind: 'Str', value });
const B = (value: boolean): Cell => ({ kind: 'Bool', value });
const D = (value: string): Cell => ({ kind: 'Date', value });
const T = (value: string): Cell => ({ kind: 'Timestamp', value });
const M = (value: string): Cell => ({ kind: 'Decimal', value });

const one: Table = { schema: [{ name: 'k', type: 'int' }], columns: [col('k', 'int', [I(1)])] };
const cast = (type: ColumnType, cell: Cell): ColExpr => ({
  kind: 'cast',
  type,
  expr: { kind: 'lit', cell },
});
const datePart = (part: string, text: string): ColExpr => ({
  kind: 'apply',
  fn: 'datePart',
  args: [
    { kind: 'lit', cell: S(part) },
    { kind: 'lit', cell: S(text) },
  ],
});
const dateDiffDays = (from: Cell, to: Cell): ColExpr => ({
  kind: 'apply',
  fn: 'dateDiffDays',
  args: [
    { kind: 'lit', cell: from },
    { kind: 'lit', cell: to },
  ],
});

const length = (text: string): ColExpr => ({
  kind: 'apply',
  fn: 'length',
  args: [{ kind: 'lit', cell: S(text) }],
});
const substr = (text: string, start: number, len: number): ColExpr => ({
  kind: 'apply',
  fn: 'substr',
  args: [S(text), I(start), I(len)].map((cell) => ({ kind: 'lit', cell })),
});

/** The refusal, met twice: where the cell would enter a column, and inside a filter, where none does. */
const refusal = (expr: ColExpr): unknown => {
  const derived = evalPipeline([{ kind: 'derive', name: 'o', expr }], one);
  const filtered = evalPipeline([{ kind: 'filter', pred: { kind: 'isNull', expr } }], one);
  expect(filtered).toEqual(derived);
  return derived.ok ? derived.value : derived.error;
};
const answer = (expr: ColExpr): Cell => {
  const r = evalPipeline([{ kind: 'derive', name: 'o', expr }], one);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return columnCells(r.value.columns[1]!)[0]!;
};

const type = (detail: string): object => ({ kind: 'TypeError', detail });
const overflow = (detail: string): object => ({ kind: 'OverflowError', detail });
const ZEROS = '0'.repeat(5000);
const NINES = '9'.repeat(5000);

describe('a cast that is refused', () => {
  it.each<[ColumnType, Cell, object]>([
    ['int', F(NaN), type('cannot cast a non-finite float to int')],
    ['int', F(Infinity), type('cannot cast a non-finite float to int')],
    ['int', F(-Infinity), type('cannot cast a non-finite float to int')],
    ['int', F(2147483648), overflow('float→int cast out of int32 range: 2147483648')],
    // The bound is on the float, before it is truncated.
    ['int', F(2147483647.5), overflow('float→int cast out of int32 range: 2147483647.5')],
    ['int', F(-2147483648.5), overflow('float→int cast out of int32 range: -2147483648.5')],
    ['int', M('2147483648'), overflow('decimal→int cast out of int32 range: 2147483648')],
    ['int', M('-2147483649'), overflow('decimal→int cast out of int32 range: -2147483649')],
    ['date', T('2026-12-25'), type("cannot cast '2026-12-25' to date: not a canonical instant")],
  ])('to %s: %#', (ty, cell, want) => {
    expect(refusal(cast(ty, cell))).toEqual(want);
  });

  it.each([
    ...['', '+', '5.0', '1e3', '1_000', '0x10', '5 5', '--5', '5\0', '2147483648', '-2147483649'],
    ...['\u00a05', '\u20035', '\u00855', '\ufeff5', '\u0665', NINES, ZEROS + 'x'],
  ])('text to int: %j', (s) => {
    expect(refusal(cast('int', S(s)))).toEqual(type(`cannot cast '${s}' to int`));
  });

  it.each([
    ...['', '.', '1e', '+-5', '1_000', '0x10', '0x1p4', 'inf', '-Inf', '5\0', 'NaN\0', '- NaN'],
    ...['\u00a05', '\u20035', '\u00855', '\ufeff5', '\u0665', '\u0130nfinity', '\u0131nfinity'],
    ...['\u2003NaN', NINES + 'x'],
  ])('text to float: %j', (s) => {
    expect(refusal(cast('float', S(s)))).toEqual(type(`cannot cast '${s}' to float`));
  });

  it.each([
    ...['', '2026-1-1', '2023-02-29', '2026-13-01', '2026-12-25T00:00:00Z', ' 2026-12-25'],
    ...['10000-01-01', '2026-12-2\u0665', '25/12/2026'],
  ])('text to date: %j', (s) => {
    expect(refusal(cast('date', S(s)))).toEqual(
      type(`cannot cast '${s}' to date: not a canonical YYYY-MM-DD`),
    );
  });

  it.each<[ColumnType, string]>([
    ['timestamp', '2026-12-25'],
    ['timestamp', '2026-12-25T24:00:00Z'],
    ['timestamp', '2026-12-25T10:20:60Z'],
    ['timestamp', '2026-12-25T10:20:30+00:00'],
    ['timestamp', '2023-02-29T00:00:00Z'],
    ['timestamp', '2026-12-25T10:20:30.5Z'],
    ['timestamp_ms', '2026-12-25T10:20:30.50Z'],
    ['timestamp_ms', '2026-12-25T10:20:30.Z'],
    ['timestamp_ms', '2026-12-25T10:20:30.1234Z'],
    ['timestamp_us', '2026-12-25T10:20:30.1234567Z'],
    ['timestamp_ns', '2026-12-25T10:20:30.1234567891Z'],
  ])('text to %s: %j', (ty, s) => {
    expect(refusal(cast(ty, S(s)))).toEqual(
      type(`cannot cast '${s}' to timestamp: not a canonical instant of its unit`),
    );
  });
});

describe('a cast that answers', () => {
  it.each<[ColumnType, Cell, Cell]>([
    ['int', F(2147483647), I(2147483647)],
    ['int', F(-2147483648), I(-2147483648)],
    ['int', F(-2.9), I(-2)],
    ['int', F(-0.5), I(0)],
    // A decimal is truncated first, so its bound is on the integer.
    ['int', M('2147483647.5'), I(2147483647)],
    ['int', M('-2147483648.9'), I(-2147483648)],
    ['int', S(' \t\n\v\f\r+5 \t\n\v\f\r'), I(5)],
    ['int', S('-2147483648'), I(-2147483648)],
    ['int', S('-0'), I(0)],
    ['int', S(ZEROS + '7'), I(7)],
    ['float', S(' \t\n\v\f\r-.5e1 \t\n\v\f\r'), F(-5)],
    ['float', S('5.'), F(5)],
    ['float', S('1e999'), F(Infinity)],
    ['float', S('-1e999'), F(-Infinity)],
    ['float', S(NINES), F(Infinity)],
    ['float', S('1e-999'), F(0)],
    ['float', S('-1e-999'), F(-0)],
    ['float', S(ZEROS + '7'), F(7)],
    ['float', S('nAn'), F(NaN)],
    ['float', S('-NaN'), F(NaN)],
    ['float', S(' Infinity '), F(Infinity)],
    ['float', S('+INFINITY'), F(Infinity)],
    ['float', S('-infinity'), F(-Infinity)],
    ['date', S('0000-02-29'), D('0000-02-29')],
    ['date', S('9999-12-31'), D('9999-12-31')],
    ['date', T('2026-12-25T23:59:59.999999999Z'), D('2026-12-25')],
    ['date', T('1969-12-31T23:59:59.5Z'), D('1969-12-31')],
    ['timestamp', S('2026-12-25T10:20:30Z'), T('2026-12-25T10:20:30Z')],
    ['timestamp_ms', S('2026-12-25T10:20:30Z'), T('2026-12-25T10:20:30Z')],
    ['timestamp_ms', S('2026-12-25T10:20:30.123Z'), T('2026-12-25T10:20:30.123Z')],
    ['timestamp_us', S('2026-12-25T10:20:30.123456Z'), T('2026-12-25T10:20:30.123456Z')],
    ['timestamp_ns', S('2026-12-25T10:20:30.123456789Z'), T('2026-12-25T10:20:30.123456789Z')],
  ])('to %s: %#', (ty, cell, want) => {
    expect(answer(cast(ty, cell))).toEqual(want);
  });
});

// Phase 3294 — the unit holds the instant's fraction, or the cast is refused. The value decides, not the
// type of its column.
describe('a cast of an instant to a timestamp unit', () => {
  const units = ['timestamp', 'timestamp_ms', 'timestamp_us', 'timestamp_ns'] as const;
  const finer = (s: string, ty: ColumnType, need: ColumnType): object =>
    type(
      `cannot cast '${s}' to ${ty}: a ${ty} value's fraction is finer than the target unit holds: ${need} or finer is needed`,
    );
  const instants = ['', '.5', '.123', '.1234', '.000001', '.1234567', '.000000001'].map(
    (fraction, k) => [`1969-12-31T23:59:59${fraction}Z`, Math.ceil(k / 2)] as const,
  );
  it.each(instants.flatMap(([s, coarsest]) => units.map((ty, i) => [s, ty, i, coarsest] as const)))(
    '%s to %s',
    (s, ty, i, coarsest) => {
      if (i >= coarsest) expect(answer(cast(ty, T(s)))).toEqual(T(s));
      else expect(refusal(cast(ty, T(s)))).toEqual(finer(s, ty, units[coarsest]!));
    },
  );

  it.each(units)('a null, and a cell whose text is no canonical instant, to %s', (ty) => {
    expect(answer(cast(ty, { kind: 'Null' }))).toEqual({ kind: 'Null' });
    // No column takes such a cell, so the cast is read back as text.
    for (const s of ['2026-12-25', '2026-12-25T10:20:30.50Z'])
      expect(answer({ kind: 'cast', type: 'string', expr: cast(ty, T(s)) })).toEqual(S(s));
  });

  const t: ColExpr = { kind: 'col', name: 't' };
  const toSecond: ColExpr = { kind: 'cast', type: 'timestamp', expr: t };
  it.each<[string, ColExpr]>([
    ['written', toSecond],
    ['eq', { kind: 'binary', op: 'eq', left: toSecond, right: t }],
    ['isNull', { kind: 'isNull', expr: toSecond }],
    ['back', { kind: 'cast', type: 'timestamp_ms', expr: toSecond }],
    ['string', { kind: 'cast', type: 'string', expr: toSecond }],
    ['date', { kind: 'cast', type: 'date', expr: toSecond }],
  ])("the refusal is the cast's own, though no column takes its answer: %s", (_, expr) => {
    const over = (s: string) =>
      evalPipeline([{ kind: 'derive', name: 'o', expr }], {
        schema: [{ name: 't', type: 'timestamp_ms' }],
        columns: [col('t', 'timestamp_ms', [T(s)])],
      });
    const half = over('2026-12-25T10:20:30.5Z');
    expect(half.ok ? half.value : half.error).toEqual(
      finer('2026-12-25T10:20:30.5Z', 'timestamp', 'timestamp_ms'),
    );
    expect(over('2026-12-25T10:20:30Z').ok).toBe(true);
  });
});

// Every cast the phase does not name answers, or is refused, as it did.
describe('a cast that did not move', () => {
  it.each<[ColumnType, Cell, Cell]>([
    ['int', I(-3), I(-3)],
    ['int', B(true), I(1)],
    ['float', I(3), F(3)],
    ['float', F(NaN), F(NaN)],
    ['float', M('0.1'), F(0.1)],
    ['bool', I(2), B(true)],
    ['date', D('2026-12-25'), D('2026-12-25')],
    ['timestamp', T('2026-12-25T10:20:30Z'), T('2026-12-25T10:20:30Z')],
    ['string', F(0.5), S('0.5')],
    ['string', T('2026-12-25T10:20:30Z'), S('2026-12-25T10:20:30Z')],
    ['decimal', S('12.50'), M('12.5')],
    ['decimal', F(0.1), M('0.1')],
    ['int', { kind: 'Null' }, { kind: 'Null' }],
  ])('to %s answers: %#', (ty, cell, want) => {
    expect(answer(cast(ty, cell))).toEqual(want);
  });

  it.each<[ColumnType, Cell, string]>([
    ['int', D('2026-12-25'), 'cannot cast to int'],
    ['float', B(true), 'cannot cast to float'],
    [
      'float',
      M('1' + '0'.repeat(400)),
      `cannot cast decimal '1${'0'.repeat(400)}' to float: outside the float range`,
    ],
    ['bool', S('true'), 'cannot cast to bool'],
    ['date', I(1), 'cannot cast to date'],
    ['timestamp', D('2026-12-25'), 'cannot cast to timestamp'],
    ['decimal', S('1e3x'), "cannot cast '1e3x' to decimal"],
    ['decimal', F(Infinity), 'cannot cast a non-finite float to decimal'],
  ])('to %s is refused: %#', (ty, cell, detail) => {
    expect(refusal(cast(ty, cell))).toEqual(type(detail));
  });
});

describe('datePart reads a part that is all ASCII digits', () => {
  it.each<[string, string, number]>([
    ['year', '2026-12-25', 2026],
    ['month', '2026-12-25', 12],
    ['day', '2026-05-07T23:59:59Z', 7],
    ['year', '0000-00-00', 0],
    // A part is not held to a range.
    ['day', '2026-02-31', 31],
    ['month', '2026-99-01', 99],
  ])('answers the %s of %j', (part, s, want) => {
    expect(answer(datePart(part, s))).toEqual(I(want));
  });
  it.each([
    ...[' 202-12-25', '1_00-12-25', '\u00a0202-12-25', '202\0-12-25', '202\n-12-25'].map((s) => [
      'year',
      s,
    ]),
    // A signed part, and one with white space beside its digits.
    ...['+026-12-25', '-026-12-25', ' 026-12-25'].map((s) => ['year', s]),
    ...['2026--5-07', '2026-+5-07', '2026- 5-07', '2026-\t5-07'].map((s) => ['month', s]),
    ...['2026-0\u0665-07', '\u00e92026-12-25', '202\u{1f600}-12-25'].map((s) => ['month', s]),
    ...['2026-12-+5', '2026-12-5 ', '2026-12-5\n'].map((s) => ['day', s]),
  ])('refuses the %s of %j', (part, s) => {
    expect(refusal(datePart(part!, s!))).toEqual(
      type(`datePart: unparseable component in '${s!}'`),
    );
  });
});

describe('length and substr count UTF-16 units', () => {
  it.each<[string, number]>([
    ['', 0],
    ['abc', 3],
    ['caf\u00e9', 4],
    ['\u20ac', 1],
    ['a\u{1f600}b', 4],
    ['\ud83d', 1],
  ])('%j has length %i', (s, want) => {
    expect(answer(length(s))).toEqual(I(want));
  });
  it.each<[string, number, number, string]>([
    // No character above U+FFFF: these answers do not move.
    ['hello', 1, 3, 'ell'],
    ['hello', -2, 2, 'he'],
    ['hello', 3, 99, 'lo'],
    ['hello', 99, 1, ''],
    ['hello', 2, 0, ''],
    ['hello', 2, -1, ''],
    ['', 0, 1, ''],
    ['\u00e9\u20ac\uffff', 1, 2, '\u20ac\uffff'],
    // One above it is two units, taken whole.
    ['a\u{1f600}b', 1, 2, '\u{1f600}'],
    ['a\u{1f600}b', 3, 1, 'b'],
    ['\u{1f600}hello', 0, 3, '\u{1f600}h'],
    ['a\u{1f600}b', 1, 0, ''],
    ['a\u{1f600}b', 3, -1, ''],
    ['a\u{1f600}', 1, 99, '\u{1f600}'],
    ['\u{1f600}\u{1f601}', 2, 2, '\u{1f601}'],
    // Half a pair the text already holds is no character, so it is cut as any unit is.
    ['a\ud83db', 1, 1, '\ud83d'],
    ['a\ud83db', 2, 1, 'b'],
    ['a\ude00b', 1, 1, '\ude00'],
    ['\ude00\ud83d', 1, 1, '\ud83d'],
    ['\ud83d\ud83d\ude00', 1, 2, '\u{1f600}'],
  ])('substr of %j from %i for %i', (s, start, len, want) => {
    expect(answer(substr(s, start, len))).toEqual(S(want));
  });
  it.each<[string, string, number, number, number]>([
    ['the start', 'a\u{1f600}b', 2, 2, 2],
    ['the end', 'a\u{1f600}b', 1, 1, 2],
    ['the end, from a start below zero', 'a\u{1f600}b', -5, 2, 2],
    ['the start, of no length', 'a\u{1f600}b', 2, 0, 2],
    ['the start, of a negative length', 'a\u{1f600}b', 2, -1, 2],
    ['the start, of a length past the end', 'a\u{1f600}b', 2, 99, 2],
    ['both, and names the start', '\u{1f600}\u{1f601}', 1, 2, 1],
    ['the end, inside the second', '\u{1f600}\u{1f601}', 0, 3, 3],
    ['the start, after a half that stands alone', '\ud83d\ud83d\ude00', 2, 1, 2],
  ])('substr refuses a character split at %s', (_, s, start, len, at) => {
    expect(refusal(substr(s, start, len))).toEqual(
      type(`substr: a cut at position ${at} splits a character above U+FFFF`),
    );
  });
});

describe('dateDiffDays reads the first ten characters as a canonical date', () => {
  it.each([
    // Days that do not exist.
    ...['2026-02-31', '2026-04-31', '2025-02-29', '1900-02-29', '2026-13-01', '2026-00-10'],
    ...['2026-01-00', '2026-01-32', '2026-02-31T10:20:30Z'],
    // A signed or padded part, and other forms that are no date.
    ...['+026-01-01', '-026-01-01', '2026-+1-01', '2026-01-+1', ' 026-01-01', '2026- 1-01'],
    ...['2026-1 -01', '2026-01- 1', '2026/01/01', '2026-1-1', '2026-01-0', ''],
    // A character outside ASCII in the first ten, cut or whole.
    ...['202\u00e9-12-25', '2026-12-2\u{1f600}', '\u00e92026-12-25', '2026-12-\u0662\u0665'],
  ])('refuses %j', (s) => {
    const want = type(`dateDiffDays: '${s}' is not YYYY-MM-DD[...]`);
    expect(refusal(dateDiffDays(S(s), S('2026-12-25')))).toEqual(want);
    expect(refusal(dateDiffDays(S('2026-12-25'), S(s)))).toEqual(want);
  });
  it.each([D('2026-02-31'), T('2026-02-31T10:20:30Z')])('refuses a cell that holds %j', (c) => {
    expect(refusal(dateDiffDays(c, S('2026-12-25')))).toEqual(
      type(`dateDiffDays: '${String('value' in c && c.value)}' is not YYYY-MM-DD[...]`),
    );
  });
  it.each<[Cell, Cell, number]>([
    [S('1970-01-01'), S('1970-01-02'), 1],
    [S('1970-01-01'), S('1969-12-31'), -1],
    [S('2024-02-28'), S('2024-02-29'), 1],
    [S('2024-02-28'), S('2024-03-01'), 2],
    [S('1900-02-28'), S('1900-03-01'), 1],
    [S('0000-02-28'), S('0000-03-01'), 2],
    [S('0000-01-01'), S('1970-01-01'), 719528],
    [S('0000-01-01'), S('9999-12-31'), 3652424],
    [D('2026-12-24'), T('2026-12-25T23:59:59.5Z'), 1],
    // What follows the first ten characters is not read.
    [S('2026-12-24\u65e5'), S('2026-12-25 25:61\u{1f600}'), 1],
  ])('answers %j to %j', (from, to, want) => {
    expect(answer(dateDiffDays(from, to))).toEqual(I(want));
  });
});

it.each<AggFn>(['mean', 'median', 'stddev'])(
  'a %s over a decimal past the float range is an overflow',
  (fn) => {
    const large = '1' + '0'.repeat(400);
    const input: Table = {
      schema: [{ name: 'y', type: 'decimal' }],
      columns: [col('y', 'decimal', [M('1'), M(large)])],
    };
    const r = evalPipeline(
      [{ kind: 'groupBy', keys: [], aggs: [{ name: 'a', fn, of: 'y' }] }],
      input,
    );
    const detail = `the decimal ${large} is past the float range, and ${fn} is a float`;
    expect(r).toEqual({ ok: false, error: { kind: 'OverflowError', detail } });
  },
);
