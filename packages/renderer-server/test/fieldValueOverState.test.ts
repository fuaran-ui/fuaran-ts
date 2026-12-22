// ============================================================================
//  A form control over a State key serves the stored value read through its
//  field's own payload decoder, as the client renderer shows it.
//
//  A field's seed, an `Action.SetState` write and the client's own write-back
//  all store a JSON value under the key, and nothing types the key. The served
//  markup used to carry whatever was stored there: `value="4471"` on a text
//  field holding a number, `value="[object Object]"`, a checkbox checked by the
//  string `"true"`. Each case is the F# reference renderer's answer for the
//  same stored value: a value the field's payload cannot read serves the
//  control's empty default, and the pair kinds read the canonical
//  `{min, max}` / `{from, to}` object as well as the `[a, b]` array.
// ============================================================================

import { describe, expect, it } from 'vitest';

import { decodeNode } from '@fuaran-ui/ops';
import type { Node } from '@fuaran-ui/schema';

import { renderToHtml } from '../src/index.js';

const STATE = { $type: 'State', key: 'k' };

const OPTIONS = {
  $type: 'Static',
  value: [
    { label: 'One', value: '1' },
    { label: 'Bee', value: 'b' },
  ],
};

const formOf = (kind: Record<string, unknown>): Node<unknown> => {
  const decoded = decodeNode(
    JSON.stringify({
      id: 'f',
      kind: {
        $type: 'Form',
        fields: [{ id: 'fld', kind, label: 'Field' }],
        onSubmit: { $type: 'Chain', ops: [] },
        submitLabel: 'Go',
      },
    }),
  );
  if (!decoded.ok) throw new Error(`decode failed: ${decoded.error.message}`);
  return decoded.value;
};

/** The served markup for one field over `stored`, parsed so attributes read as served. */
const serve = (kind: Record<string, unknown>, stored: unknown): HTMLElement => {
  const host = document.createElement('div');
  host.innerHTML = renderToHtml(formOf(kind), { sources: { state: { k: stored } } });
  return host;
};

const attr = (selector: string, name: string) => (h: HTMLElement) =>
  h.querySelector(selector)?.getAttribute(name) ?? null;

const has = (selector: string, name: string) => (h: HTMLElement) =>
  h.querySelector(selector)?.hasAttribute(name) ?? false;

type Case = readonly [name: string, stored: unknown, expected: unknown];

const field = (
  title: string,
  kind: Record<string, unknown>,
  read: (h: HTMLElement) => unknown,
  cases: readonly Case[],
): void => {
  describe(title, () => {
    for (const [name, stored, expected] of cases) {
      it(`over ${name} serves ${JSON.stringify(expected)}`, () => {
        expect(read(serve(kind, stored))).toEqual(expected);
      });
    }
  });
};

const inputValue = attr('input', 'value');

field('a Text field', { $type: 'Text', value: STATE }, inputValue, [
  ['a string', 'INC-4471', 'INC-4471'],
  ['a number', 4471, ''],
  ['a boolean', true, ''],
  ['an object', { a: 1 }, ''],
]);

field(
  'a TextArea field',
  { $type: 'TextArea', rows: 3, value: STATE },
  (h) => h.querySelector('textarea')?.textContent ?? null,
  [
    ['a string', 'notes', 'notes'],
    ['a number', 7, ''],
    ['an object', { a: 1 }, ''],
  ],
);

field('a Number field', { $type: 'Number', value: STATE }, inputValue, [
  ['a number', 42, '42'],
  ['a numeric string', '42', '0'],
  ['an object', { a: 1 }, '0'],
]);

field('a RangedNumber field', { $type: 'RangedNumber', max: 100, value: STATE }, inputValue, [
  ['a number', 42, '42'],
  ['a numeric string', '42', '0'],
]);

field('a Slider field', { $type: 'Slider', max: 10, min: 2, value: STATE }, inputValue, [
  ['a number', 7, '7'],
  ['a numeric string', '7', '2'],
]);

field('a Checkbox field', { $type: 'Checkbox', value: STATE }, has('input', 'checked'), [
  ['true', true, true],
  ['the string "true"', 'true', false],
  ['an object', { a: 1 }, false],
]);

field('a Toggle field', { $type: 'Toggle', value: STATE }, has('input', 'checked'), [
  ['true', true, true],
  ['the string "true"', 'true', false],
]);

field(
  'a Choice field',
  { $type: 'Choice', options: OPTIONS, value: STATE },
  attr('option[selected]', 'value'),
  [
    ['an option value', 'b', 'b'],
    ['a number spelling an option', 1, ''],
  ],
);

field(
  'a SegmentedChoice field',
  { $type: 'SegmentedChoice', options: OPTIONS, value: STATE },
  (h) =>
    Array.from(h.querySelectorAll('[aria-checked="true"], [aria-selected="true"]')).map(
      (el) => el.textContent,
    ),
  [
    ['an option value', 'b', ['Bee']],
    ['a number spelling an option', 1, []],
  ],
);

field(
  'a Combobox field',
  { $type: 'Combobox', allowFreeText: true, options: OPTIONS, value: STATE },
  inputValue,
  [
    ['an option value', 'b', 'b'],
    ['a number', 1, ''],
    ['an object', { a: 1 }, ''],
  ],
);

field(
  'a Rating field',
  { $type: 'Rating', allowHalf: false, max: 5, value: STATE },
  attr('.fuaran-rating', 'data-fuaran-rating-value'),
  [
    ['a number', 4, '4 out of 5'],
    ['a numeric string', '4', '0 out of 5'],
  ],
);

field('a Tokens field', { $type: 'Tokens', allowFreeText: true, value: STATE }, inputValue, [
  ['a string array', ['a', 'b'], 'a, b'],
  ['an array holding a number', ['a', 1], ''],
]);

field('a Color field', { $type: 'Color', value: STATE }, inputValue, [
  ['a hex colour', '#336699', '#336699'],
  ['a number', 336699, '#000000'],
]);

field('a DateTime field', { $type: 'DateTime', value: STATE, variant: 'Date' }, inputValue, [
  ['an ISO date', '2026-03-01', '2026-03-01'],
  ['a number', 20260301, ''],
  ['an object', { a: 1 }, ''],
]);

const pairValues = (h: HTMLElement): (string | null)[] =>
  Array.from(h.querySelectorAll('.fuaran-field-range input')).map((el) => el.getAttribute('value'));

field('a Range field', { $type: 'Range', value: STATE }, pairValues, [
  ['a [min, max] array', [2, 9], ['2', '9']],
  ['the canonical {min, max} object', { max: 9, min: 2 }, ['2', '9']],
  ['an array holding a string', [2, 'x'], ['2', '']],
]);

field(
  'a DateTimeRange field',
  { $type: 'DateTimeRange', value: STATE, variant: 'Date' },
  pairValues,
  [
    ['a [from, to] array', ['2026-03-01', '2026-03-08'], ['2026-03-01', '2026-03-08']],
    [
      'the canonical {from, to} object',
      { from: '2026-03-01', to: '2026-03-08' },
      ['2026-03-01', '2026-03-08'],
    ],
    ['an array holding a number', ['2026-03-01', 5], ['2026-03-01', '']],
  ],
);
