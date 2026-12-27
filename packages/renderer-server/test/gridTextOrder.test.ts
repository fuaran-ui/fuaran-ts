// ============================================================================
//  A grid's order of text (Phase 3279).
//
//  A text column in the grid's order is the column in the order the evaluator
//  gives it, sorted by its lower-cased value. The order is read off rendered
//  grids, and off both renderers: the server's and the browser's give one.
// ============================================================================

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { decodeNode } from '@fuaran-ui/ops';
import { FuaranRenderer } from '@fuaran-ui/renderer';
import { compareCells, sortRowsByDescriptor } from '@fuaran-ui/renderer/treeModel';
import type { ColumnErased, Node, SortDirection } from '@fuaran-ui/schema';

import { renderToHtml } from '../src/index.js';

type Order = readonly number[];

const textGrid = (texts: readonly string[], pipeline: unknown, extra: object): Node<unknown> => {
  const validity = texts.map(() => true);
  const decoded = decodeNode(
    JSON.stringify({
      id: 'g',
      kind: {
        $type: 'DataGrid',
        columns: [
          { field: 't', kind: { $type: 'Text' }, label: 'T' },
          { field: 'i', kind: { $type: 'Text' }, label: 'I' },
        ],
        rowKeyField: 'i',
        source: {
          $type: 'Transform',
          pipeline,
          source: {
            columns: {
              i: { validity, values: texts.map((_, i) => `@${i}@`) },
              t: { validity, values: texts },
            },
            schema: [
              { name: 'i', type: 'string' },
              { name: 't', type: 'string' },
            ],
          },
        },
        ...extra,
      },
    }),
  );
  if (!decoded.ok) throw new Error(`decode failed: ${JSON.stringify(decoded.error)}`);
  return decoded.value;
};

/** The authored index of each row, in the order `html` shows them. */
const orderIn = (html: string): Order => [...html.matchAll(/>@(\d+)@</g)].map((m) => Number(m[1]));

const inBrowser = (tree: Node<unknown>): Order =>
  orderIn(renderToStaticMarkup(createElement(FuaranRenderer, { tree })));

const sortedGrid = (texts: readonly string[], direction: SortDirection): Node<unknown> =>
  textGrid(texts, [], { defaultSort: { column: 0, direction } });

const evaluatorOrder = (texts: readonly string[], dir: SortDirection): Order => {
  const lowered = { $type: 'apply', fn: 'lower', args: [{ $type: 'col', name: 't' }] };
  const pipeline = [
    { $type: 'derive', name: 's', expr: lowered },
    { $type: 'sort', by: [{ column: 's', dir }] },
  ];
  return orderIn(renderToHtml(textGrid(texts, pipeline, {})));
};

/** Lists of two to eight texts drawn from `pool`, the same on every run. */
const drawnTexts = (pool: string, lists: number): string[][] => {
  const letters = [...pool];
  let state = 3279;
  const next = (n: number): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 8) % n;
  };
  return Array.from({ length: lists }, () =>
    Array.from({ length: 2 + next(7) }, () =>
      Array.from({ length: next(5) }, () => letters[next(letters.length)]!).join(''),
    ),
  );
};

// Letters a runtime's own table may move otherwise, among their neighbours.
const rare =
  '\u0130iI\u0131\u03a3\u03c2\u03c3\ua7cb\u0264\u0265\ua7ce\ua7cf\ua7d2\ua7d4\ua7da\ua7dc\u019b\u1c89\u1c8a\u{10d50}\u{10d70}\u1e9e\u00df';
// Either side of the surrogates: UTF-16 orders these otherwise than code points do.
const wide = '\ud7ff\ue000\uff21\ufffd\u{10400}\u{10428}\u{1f600}\u{10ffff}aB';

const directions = ['asc', 'desc'] as const;

describe('a grid sorts text as the evaluator does (Phase 3279)', () => {
  it.each<[string, string[][]]>([
    ['the dotted capital I', [['\u0130a', 'ib']]],
    ['a final sigma', [['\u039f\u0394\u039f\u03a3', '\u03bf\u03b4\u03bf\u03c2']]],
    ['U+A7CB', [['\ua7cba', '\u0265a']]],
    ['U+A7CF', [['\ua7cfa', '\ua7ceb']]],
    ['a character above U+FFFF', [['\uff21', '\u{1f600}']]],
    ['drawn, of rare letters', drawnTexts(rare, 200)],
    ['drawn, across the surrogates', drawnTexts(wide, 200)],
  ])('%s', (_name, lists) => {
    for (const texts of lists)
      for (const direction of directions) {
        const evaluated = evaluatorOrder(texts, direction);
        expect(evaluated).toHaveLength(texts.length);
        const grid = sortedGrid(texts, direction);
        expect(orderIn(renderToHtml(grid)), JSON.stringify([texts, direction])).toEqual(evaluated);
        expect(inBrowser(grid), JSON.stringify([texts, direction])).toEqual(evaluated);
      }
  });

  it.each([
    'abcXYZ019 _-~',
    'aZ\u00c0\u00e0\u00c9\u00e9\u00df\u00ff\u0178\u0100\u0101\u0141\u0142\u017d\u017e\u017f',
  ])('ASCII and Latin text stands as it did: %s', (pool) => {
    for (const texts of drawnTexts(pool, 100))
      for (const direction of directions) {
        const keys = texts.map((t) => t.toLowerCase());
        const sign = direction === 'asc' ? 1 : -1;
        const before = texts
          .map((_, i) => i)
          .sort((a, b) => sign * (keys[a]! < keys[b]! ? -1 : keys[a]! > keys[b]! ? 1 : 0));
        expect(orderIn(renderToHtml(sortedGrid(texts, direction)))).toEqual(before);
      }
  });

  it('every row of a mixed column keeps its place, half a surrogate pair among them', () => {
    // The decoder refuses half a pair, but a host's own rows have met no decoder.
    const columns = [
      { kind: { kind: 'Text' }, label: 'T', field: 't' },
    ] as unknown as ColumnErased<unknown>[];
    const rows = ['\ue000', null, '\ud800', 5, 'A'].map((t) => ({ t }));
    const sorted = (direction: SortDirection): unknown[] =>
      sortRowsByDescriptor(columns, [0, direction], rows).map((r) => (r as { t: unknown }).t);
    expect(sorted('asc')).toEqual([5, 'A', '\ud800', '\ue000', null]);
    expect(sorted('desc')).toEqual(['\ue000', '\ud800', 'A', 5, null]);
  });

  it('two cells compare as the grid sorts them', () => {
    const text = (value: string) => ({ kind: 'Text', value }) as const;
    expect(compareCells(text('\u0130a'), text('ib'))).toBe(-1);
    expect(compareCells(text('\u039f\u0394\u039f\u03a3'), text('\u03bf\u03b4\u03bf\u03c2'))).toBe(
      1,
    );
    expect(compareCells(text('A'), text('a'))).toBe(0);
  });
});
