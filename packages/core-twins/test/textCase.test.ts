// Phase 3269 — `upper` and `lower` answer from the reference's own case table.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import type { Table } from '@fuaran-ui/schema';

import { LOWER_RUNS, UPPER_RUNS } from '../src/caseTable.generated.js';
import { columnCells } from '../src/column.js';
import { evalPipeline } from '../src/dataframe.js';
import { col } from './tables.js';

/** The checksum of the table the reference released. */
const RELEASED = '1dc465368b67be29ee2fc0388d1376e065c06d3e96bd6a6002cbee053a1dca79';

const src = new URL('../src/', import.meta.url);
const copy = readFileSync(new URL('unicode/case-mapping.json', src));
const table = JSON.parse(copy.toString('utf8')) as Record<'upper' | 'lower', [number, number][]>;

const one: Table = {
  schema: [{ name: 'k', type: 'int' }],
  columns: [col('k', 'int', [{ kind: 'Int', value: 1 }])],
};
const change = (fn: 'upper' | 'lower', value: string): string => {
  const args = [{ kind: 'lit' as const, cell: { kind: 'Str' as const, value } }];
  const r = evalPipeline([{ kind: 'derive', name: 'o', expr: { kind: 'apply', fn, args } }], one);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  const cell = columnCells(r.value.columns[1]!)[0]!;
  if (cell.kind !== 'Str') throw new Error(JSON.stringify(cell));
  return cell.value;
};

describe('the case table', () => {
  it('is the released one, byte for byte, and its pin says so', () => {
    expect(createHash('sha256').update(copy).digest('hex')).toBe(RELEASED);
    const pin = JSON.parse(readFileSync(new URL('unicode/pin.json', src), 'utf8')) as {
      files: unknown;
    };
    expect(pin.files).toEqual([{ file: 'case-mapping.json', sha256: RELEASED }]);
  });

  it('ships its licence with the package that bundles it', () => {
    const notice = readFileSync(new URL('../../../NOTICE', src), 'utf8');
    expect(notice).toContain('UNICODE LICENSE V3');
    expect(readFileSync(new URL('../../ops/NOTICE', src), 'utf8')).toBe(notice);
    const manifest = readFileSync(new URL('../../ops/package.json', src), 'utf8');
    expect((JSON.parse(manifest) as { files: string[] }).files).toContain('NOTICE');
  });

  it.each([
    ['upper', UPPER_RUNS],
    ['lower', LOWER_RUNS],
  ] as const)('gives the generated runs of %s, pair for pair', (fn, runs) => {
    const pairs: [number, number][] = [];
    for (let r = 0; r < runs.length; r += 4)
      for (let cp = runs[r]!; cp <= runs[r + 1]!; cp += runs[r + 2]!)
        pairs.push([cp, cp + runs[r + 3]!]);
    expect(pairs.length).toBeGreaterThan(1000);
    expect(pairs).toEqual(table[fn]);
  });
});

describe('upper and lower', () => {
  it.each(['upper', 'lower'] as const)('%s maps every code point as the table says', (fn) => {
    const to = new Map(table[fn]);
    const wrong: string[] = [];
    // Each between two letters. Half a surrogate pair is a code point here, and maps to itself.
    for (let from = 0; from < 0x110000; from += 0x1000) {
      const cps = Array.from({ length: 0x1000 }, (_, i) => from + i);
      const text = (at: (cp: number) => number): string =>
        cps.map((cp) => `1${String.fromCodePoint(at(cp))}2`).join('');
      if (
        change(
          fn,
          text((cp) => cp),
        ) !== text((cp) => to.get(cp) ?? cp)
      )
        wrong.push(from.toString(16));
    }
    expect(wrong).toEqual([]);
  });

  it.each([
    ['', '', ''],
    ['aZ 09~\0\t', 'AZ 09~\0\t', 'az 09~\0\t'],
    // No second character: the sharp s, and the ligature fi.
    ['stra\u00dfe', 'STRA\u00dfE', 'stra\u00dfe'],
    ['\ufb01', '\ufb01', '\ufb01'],
    // The I with a dot above, and the dotless i.
    ['\u0130I', '\u0130I', 'ii'],
    ['\u0131i', 'II', '\u0131i'],
    // A last sigma is as any other; the final form.
    ['\u039f\u03a3', '\u039f\u03a3', '\u03bf\u03c3'],
    ['\u03c2', '\u03a3', '\u03c2'],
    // A title-case letter.
    ['\u01c5', '\u01c4', '\u01c6'],
    // Letters Unicode 16 paired, and those Unicode 17 added.
    ['\u0264\u{10d70}', '\ua7cb\u{10d50}', '\u0264\u{10d70}'],
    ['\ua7cf\u{16ebb}', '\ua7cf\u{16ebb}', '\ua7cf\u{16ebb}'],
    ['\ua7ce\u{16ea0}', '\ua7ce\u{16ea0}', '\ua7ce\u{16ea0}'],
    // Above U+FFFF, and back.
    ['a\u{10428}b', 'A\u{10400}B', 'a\u{10428}b'],
    ['A\u{10400}B', 'A\u{10400}B', 'a\u{10428}b'],
    // Halves of a pair that stand alone, beside a letter and beside a whole pair.
    ['a\ud801b\udc28', 'A\ud801B\udc28', 'a\ud801b\udc28'],
    ['\udc28\ud801\u{10428}\ud801', '\udc28\ud801\u{10400}\ud801', '\udc28\ud801\u{10428}\ud801'],
  ])('%j answers %j and %j, as long as it was', (text, upper, lower) => {
    expect([change('upper', text), change('lower', text)]).toEqual([upper, lower]);
    expect([upper.length, lower.length]).toEqual([text.length, text.length]);
  });

  it('changes the case of a text longer than one piece', () => {
    const long = 'a\u{10428}\u00e9'.repeat(1000);
    expect(change('upper', long)).toBe('A\u{10400}\u00c9'.repeat(1000));
  });

  it('asks no library function: the two calls that remain spell the name of an operator or a function', () => {
    const calls = readdirSync(src)
      .filter((file) => file.endsWith('.ts'))
      .flatMap(
        (file) =>
          readFileSync(new URL(file, src), 'utf8').match(
            /[\w.]*\.to(?:Locale)?(?:Upper|Lower)Case\(/g,
          ) ?? [],
      );
    expect(calls).toEqual(['e.op.toLowerCase(', 'e.fn.toLowerCase(']);
  });
});
