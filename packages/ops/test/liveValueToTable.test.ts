// Phase 3060 — direct O(R·C) `liveValueToTable` parity and zero-`JSON.stringify` tests.
import { describe, expect, it, vi } from 'vitest';

import { DecimalCell, MAX_ARRAY_LENGTH, MAX_JSON_DEPTH, type Table } from '@fuaran-ui/schema';

import { decodeDataSource, liveValueToTable } from '../src/decode.js';
import { type JsonAst, parse } from '../src/parse.js';

/** Pre-3060 reference oracle (`JSON.stringify` + `parse` + `normaliseTransformSource` + `decodeDataSource`). */
const referenceOracle = (
  v: unknown,
):
  | { readonly ok: true; readonly value: Table }
  | { readonly ok: false; readonly error: string } => {
  if (v === undefined) return { ok: false, error: 'Transform live source resolved to no value' };
  let text: string;
  try {
    text = JSON.stringify(v);
  } catch {
    return {
      ok: false,
      error: 'Transform live source resolved to a value with no JSON representation',
    };
  }
  if (text === undefined) {
    return { ok: false, error: 'Transform live source resolved to no value' };
  }
  const parsed = parse(text);
  if (!parsed.ok) {
    return { ok: false, error: 'Transform live source resolved to unreadable data' };
  }
  let unwrapped: JsonAst = parsed.value;
  if (unwrapped.kind === 'JObject') {
    const t = unwrapped.fields.get('$type');
    if (
      t !== undefined &&
      t.kind === 'JString' &&
      (t.value === 'State' || t.value === 'Static' || t.value === 'Bound')
    ) {
      const inner = unwrapped.fields.get('defaultValue') ?? unwrapped.fields.get('value');
      if (inner !== undefined) unwrapped = inner;
    }
  }
  if (
    unwrapped.kind === 'JArray' &&
    unwrapped.items.length > 0 &&
    unwrapped.items[0]!.kind === 'JObject'
  ) {
    const rows = unwrapped.items;
    const first = unwrapped.items[0] as { readonly fields: ReadonlyMap<string, JsonAst> };
    const keys = [...first.fields.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const cols = new Map<string, JsonAst>();
    for (const k of keys) {
      const cells = rows.map((row): JsonAst => {
        if (row.kind !== 'JObject') return { kind: 'JNull' };
        return row.fields.get(k) ?? { kind: 'JNull' };
      });
      cols.set(k, { kind: 'JArray', items: cells });
    }
    unwrapped = {
      kind: 'JObject',
      fields: new Map<string, JsonAst>([['columns', { kind: 'JObject', fields: cols }]]),
    };
  }
  const src = decodeDataSource(unwrapped);
  if (!src.ok) return { ok: false, error: src.error };
  if (src.value.kind !== 'Embedded') {
    return {
      ok: false,
      error: `Transform live source resolved to a 'ref' source ('${src.value.name}'), which is not host-resolved`,
    };
  }
  return { ok: true, value: src.value.table };
};

const assertMatchesOracle = (label: string, input: unknown): void => {
  const actual = liveValueToTable(input);
  const expected = referenceOracle(input);
  expect(actual, label).toEqual(expected);
};

describe('Phase 3060 — liveValueToTable direct O(R·C) conversion', () => {
  it('never invokes JSON.stringify on row-major or columnar inputs', () => {
    const spy = vi.spyOn(JSON, 'stringify');
    try {
      const rowRes = liveValueToTable([
        { region: 'North', units: 12, revenue: 144.5, active: true },
        { region: 'South', units: 8, revenue: 96, active: false },
      ]);
      expect(rowRes.ok).toBe(true);

      const colRes = liveValueToTable({
        schema: [
          { name: 'day', type: 'date' },
          { name: 'amount', type: 'decimal' },
        ],
        columns: {
          day: ['2026-03-01', '2026-03-02'],
          amount: ['12.50', '99.75'],
        },
      });
      expect(colRes.ok).toBe(true);

      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('matches the pre-3060 JSON.stringify + parse oracle across valid row-major inputs', () => {
    const protoRow1 = Object.defineProperty(
      { z_col: 1, a_col: 'first', constructor: true },
      '__proto__',
      { value: 10, enumerable: true, configurable: true, writable: true },
    );
    const protoRow2 = Object.defineProperty(
      { a_col: 'second', z_col: 2, constructor: false },
      '__proto__',
      { value: 20, enumerable: true, configurable: true, writable: true },
    );

    const validCases: ReadonlyArray<readonly [string, unknown]> = [
      [
        'homogeneous int, float, bool, string columns sorted ordinally',
        [
          { z: 10, a: 'alpha', flag: true, ratio: 1.25 },
          { ratio: 2.5, flag: false, a: 'beta', z: -4 },
        ],
      ],
      [
        'int widened to float when a later row holds a fraction or >int32 integer',
        [
          { a: 1, b: 100 },
          { a: 2.5, b: 3_000_000_000 },
        ],
      ],
      ['float followed by int stays float', [{ a: 1.5 }, { a: 2 }]],
      [
        'negative zero normalises to +0 identically',
        [
          { f: -0, i: -0 },
          { f: 1.5, i: 4 },
        ],
      ],
      [
        'undefined, function, and symbol properties are omitted as in JSON.stringify',
        [
          {
            kept: 42,
            omittedUndef: undefined,
            omittedFn: () => 1,
            omittedSym: Symbol('s'),
          },
          {
            kept: 99,
            extraIgnored: 'ignored-because-not-in-row-0',
            extraNested: { nested: [1, 2, 3] },
          },
        ],
      ],
      ['single empty-object row yields 0-column table', [{}]],
      ['row with only omitted properties yields 0-column table', [{ a: undefined }, { a: 1 }]],
      [
        'DecimalCell, Date, boxed primitives, and custom toJSON()',
        [
          {
            amount: new DecimalCell('12.50'),
            at: new Date('2026-01-15T12:00:00.000Z'),
            boxedNum: new Number(7),
            boxedStr: new String('ok'),
            boxedBool: new Boolean(false),
            custom: { toJSON: () => 'serialised' },
          },
          {
            amount: new DecimalCell('0.25'),
            at: new Date('2026-01-16T12:00:00.000Z'),
            boxedNum: new Number(9),
            boxedStr: new String('yes'),
            boxedBool: new Boolean(true),
            custom: { toJSON: () => 'next' },
          },
        ],
      ],
      ['prototype-named column keys (__proto__, constructor)', [protoRow1, protoRow2]],
      [
        'State/Static/Bound wrapper unwrapping defaultValue and fallback value',
        {
          $type: 'State',
          key: 'orders',
          defaultValue: [
            { x: 1, y: 'a' },
            { x: 2, y: 'b' },
          ],
        },
      ],
      [
        'State wrapper with defaultValue: undefined falls back to value',
        { $type: 'Static', defaultValue: undefined, value: [{ x: 5 }] },
      ],
    ];

    for (const [label, input] of validCases) {
      assertMatchesOracle(label, input);
    }
  });

  it('matches the pre-3060 oracle across valid columnar inputs (with and without explicit schema)', () => {
    const columnarCases: ReadonlyArray<readonly [string, unknown]> = [
      [
        'columnar without schema (bare arrays and wrapped values without validity)',
        {
          columns: {
            qty: [10, 20, 30],
            price: { values: [1.5, 2, 3.25] },
            label: ['a', 'b', 'c'],
            ok: [true, false, true],
          },
        },
      ],
      [
        'columnar with explicit schema, metadata, validity masks, dates, decimals, and timestamps',
        {
          schema: [
            { name: 'id', type: 'int', label: 'Order ID' },
            {
              name: 'mass',
              type: 'float',
              unit: 'kg',
              description: 'Net mass',
              ext: { role: 'measure' },
            },
            { name: 'day', type: 'date' },
            { name: 'price', type: 'decimal' },
            { name: 'ts', type: 'timestamp' },
            { name: 'tsMs', type: 'timestamp_ms' },
          ],
          columns: {
            id: { values: [1, null], validity: [true, false] },
            mass: { values: [12.5, 'ignored-when-absent'], validity: [true, false] },
            day: { values: ['2026-04-01', null], validity: [true, false] },
            price: { values: ['19.95', 42], validity: [true, true] },
            ts: { values: ['2026-04-01T10:20:30Z', 1700000000], validity: [true, true] },
            tsMs: { values: ['2026-04-01T10:20:30.125Z', 1700000000125], validity: [true, true] },
          },
        },
      ],
      [
        'Bound wrapper around columnar object',
        {
          $type: 'Bound',
          value: {
            columns: { k: ['x', 'y'], v: [1, 2] },
          },
        },
      ],
    ];

    for (const [label, input] of columnarCases) {
      assertMatchesOracle(label, input);
    }
  });

  it('matches the pre-3060 oracle across every refusal and edge-case failure', () => {
    const circularRow: Record<string, unknown> = { a: 1 };
    circularRow['self'] = circularRow;

    const circularArray: unknown[] = [{ a: 1 }];
    circularArray.push(circularArray);

    const throwingGetterObj = { a: 1 };
    Object.defineProperty(throwingGetterObj, 'boom', {
      enumerable: true,
      get() {
        throw new Error('getter boom');
      },
    });

    let deepNested: unknown = 1;
    for (let i = 0; i < MAX_JSON_DEPTH + 2; i += 1) {
      deepNested = [deepNested];
    }

    const tooLongRows = new Array<{ readonly a: number }>(MAX_ARRAY_LENGTH + 1).fill({ a: 1 });

    const refusalCases: ReadonlyArray<readonly [string, unknown]> = [
      ['undefined root', undefined],
      ['function root', () => 42],
      ['symbol root', Symbol('x')],
      ['toJSON returning undefined at root', { toJSON: () => undefined }],
      ['BigInt at root', 123n],
      ['BigInt in row cell', [{ a: 1 }, { a: 2n }]],
      ['BigInt in extra non-first-row property', [{ a: 1 }, { a: 2, extra: 9n }]],
      ['BigInt in wrapper sibling property', { $type: 'State', defaultValue: [{ a: 1 }], bad: 1n }],
      [
        'BigInt combined with earlier lone surrogate still reports no JSON representation',
        [{ a: '\uD800' }, { a: 1n }],
      ],
      ['circular row reference', [{ a: 1 }, circularRow]],
      ['circular outer array', circularArray],
      ['throwing getter', [{ a: 1 }, throwingGetterObj]],
      [
        'throwing toJSON',
        [
          { a: 1 },
          {
            a: {
              toJSON() {
                throw new Error('nope');
              },
            },
          },
        ],
      ],
      ['unpaired high surrogate in string cell', [{ s: 'hello' }, { s: 'bad\uD800' }]],
      ['unpaired low surrogate in property key', [{ a: 1 }, { '\uDC00': 2, a: 2 }]],
      ['nesting deeper than MAX_JSON_DEPTH', [{ a: 1 }, { a: 2, extra: deepNested }]],
      ['array longer than MAX_ARRAY_LENGTH', tooLongRows],
      ['null root', null],
      ['boolean root', true],
      ['finite number root', 42],
      ['NaN root (serialises as null)', Number.NaN],
      ['Infinity root (serialises as null)', Number.POSITIVE_INFINITY],
      ['string root', 'not-a-table'],
      ['empty array root', []],
      ['primitive array root', [1, 2, 3]],
      ['array starting with null', [null, { a: 1 }]],
      ['ragged rows (missing key in row 1)', [{ a: 1, b: 'x' }, { a: 2 }]],
      [
        'ragged rows (undefined key in row 1)',
        [
          { a: 1, b: 'x' },
          { a: 2, b: undefined },
        ],
      ],
      ['non-object row 1', [{ a: 1 }, 99]],
      ['null cell in row-major column', [{ a: 1 }, { a: null }]],
      ['NaN cell in row-major float column', [{ a: 1.5 }, { a: Number.NaN }]],
      ['Infinity cell in row-major int column', [{ a: 1 }, { a: Number.POSITIVE_INFINITY }]],
      ['mixed int + float + string tag ordering', [{ a: 1 }, { a: 2.5 }, { a: 'three' }]],
      ['mixed float + int + string tag ordering', [{ a: 2.5 }, { a: 1 }, { a: 'three' }]],
      ['nested object cell', [{ a: { x: 1 } }]],
      ['nested array cell', [{ a: [1, 2] }]],
      [
        'State wrapper with explicit defaultValue: null does NOT fall back to value',
        { $type: 'State', defaultValue: null, value: [{ a: 1 }] },
      ],
      ['columnar missing column', { schema: [{ name: 'missing', type: 'int' }], columns: {} }],
      [
        'columnar validity length mismatch',
        {
          schema: [{ name: 'a', type: 'int' }],
          columns: { a: { values: [1, 2], validity: [true] } },
        },
      ],
      [
        'columnar int overflow',
        { schema: [{ name: 'a', type: 'int' }], columns: { a: [3_000_000_000] } },
      ],
      [
        'columnar invalid date',
        { schema: [{ name: 'd', type: 'date' }], columns: { d: ['2026-02-30'] } },
      ],
      ['ref DataSource refusal', { ref: 'remote_orders', schema: [{ name: 'id', type: 'int' }] }],
    ];

    for (const [label, input] of refusalCases) {
      assertMatchesOracle(label, input);
    }
  });
});
