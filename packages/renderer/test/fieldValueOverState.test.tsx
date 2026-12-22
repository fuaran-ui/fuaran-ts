// ============================================================================
//  @fuaran-ui/renderer — a form control over a State key reads the stored
//  value through its field's own payload decoder.
//
//  A field's seed, an `Action.SetState` write and the control's own write-back
//  all store a JSON value under the key. The control used to take whatever it
//  found there: a number under a text field showed as text, the string
//  `"true"` checked a checkbox, an object reached the input as
//  `[object Object]`. Each case below is the F# reference renderer's answer for
//  the same stored value: a value the field's payload cannot read is the
//  control's empty default, and the pair kinds read each end of the canonical
//  `{min, max}` / `{from, to}` object, or of an `[a, b]` array, on its own.
// ============================================================================

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { decodeNode } from '@fuaran-ui/ops';
import type { Node } from '@fuaran-ui/schema';

import { FuaranRenderer } from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const STATE = { $type: 'State', key: 'k' };

const OPTIONS = {
  $type: 'Static',
  value: [
    { label: 'One', value: '1' },
    { label: 'Bee', value: 'b' },
  ],
};

/** A one-field form, decoded from its wire spelling so the control is the one a document gets. */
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

let root: Root | undefined;
let host: HTMLDivElement | undefined;

afterEach(() => {
  if (root !== undefined) act(() => root!.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

const mount = (kind: Record<string, unknown>, stored: unknown): HTMLDivElement => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root!.render(<FuaranRenderer tree={formOf(kind)} sources={{ state: { k: stored } }} />),
  );
  return host;
};

const input = (h: HTMLElement, selector = 'input'): HTMLInputElement => {
  const el = h.querySelector<HTMLInputElement>(selector);
  if (el === null) throw new Error(`no ${selector} in ${h.innerHTML}`);
  return el;
};

const pairValues = (h: HTMLElement): string[] =>
  Array.from(h.querySelectorAll<HTMLInputElement>('.fuaran-field-range input')).map(
    (el) => el.value,
  );

type Case = readonly [name: string, stored: unknown, expected: unknown];

const scalar = (
  title: string,
  kind: Record<string, unknown>,
  read: (h: HTMLElement) => unknown,
  cases: readonly Case[],
): void => {
  describe(title, () => {
    for (const [name, stored, expected] of cases) {
      it(`over ${name} reads ${JSON.stringify(expected)}`, () => {
        expect(read(mount(kind, stored))).toEqual(expected);
      });
    }
  });
};

const valueOf = (h: HTMLElement): string => input(h).value;
const checkedOf = (h: HTMLElement): boolean => input(h).checked;

scalar('a Text field', { $type: 'Text', value: STATE }, valueOf, [
  ['a string', 'INC-4471', 'INC-4471'],
  ['a number', 4471, ''],
  ['a boolean', true, ''],
  ['an object', { a: 1 }, ''],
  ['an array', ['a'], ''],
]);

scalar(
  'a TextArea field',
  { $type: 'TextArea', rows: 3, value: STATE },
  (h) => input(h, 'textarea').value,
  [
    ['a string', 'notes', 'notes'],
    ['a number', 7, ''],
    ['an object', { a: 1 }, ''],
  ],
);

scalar('a Number field', { $type: 'Number', value: STATE }, valueOf, [
  ['a number', 42, '42'],
  ['a numeric string', '42', '0'],
  ['an object', { a: 1 }, '0'],
]);

scalar('a RangedNumber field', { $type: 'RangedNumber', max: 100, value: STATE }, valueOf, [
  ['a number', 42, '42'],
  ['a numeric string', '42', '0'],
]);

scalar('a Slider field', { $type: 'Slider', max: 10, min: 2, value: STATE }, valueOf, [
  ['a number', 7, '7'],
  ['a numeric string', '7', '2'],
]);

scalar('a Checkbox field', { $type: 'Checkbox', value: STATE }, checkedOf, [
  ['true', true, true],
  ['the string "true"', 'true', false],
  ['an object', { a: 1 }, false],
  ['a number', 1, false],
]);

scalar('a Toggle field', { $type: 'Toggle', value: STATE }, checkedOf, [
  ['true', true, true],
  ['the string "true"', 'true', false],
  ['an object', { a: 1 }, false],
]);

scalar(
  'a Choice field',
  { $type: 'Choice', options: OPTIONS, value: STATE },
  (h) => input(h, 'select').value,
  [
    ['an option value', 'b', 'b'],
    ['a number spelling an option', 1, ''],
  ],
);

scalar(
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

scalar(
  'a Combobox field',
  { $type: 'Combobox', allowFreeText: true, options: OPTIONS, value: STATE },
  valueOf,
  [
    ['an option value', 'b', 'Bee'],
    ['a number', 1, ''],
  ],
);

scalar(
  'a Rating field',
  { $type: 'Rating', allowHalf: false, max: 5, value: STATE },
  (h) => h.querySelector('[role="slider"], [role="img"]')?.getAttribute('aria-valuenow') ?? null,
  [
    ['a number', 4, '4'],
    ['a numeric string', '4', '0'],
  ],
);

scalar(
  'a Tokens field',
  { $type: 'Tokens', allowFreeText: true, value: STATE },
  (h) => h.querySelectorAll('.fuaran-tokens-chip, [data-fuaran-token]').length,
  [
    ['a string array', ['a', 'b'], 2],
    ['an array holding a number', ['a', 1], 0],
  ],
);

scalar('a Color field', { $type: 'Color', value: STATE }, valueOf, [
  ['a hex colour', '#336699', '#336699'],
  ['a number', 336699, '#000000'],
]);

scalar('a DateTime field', { $type: 'DateTime', value: STATE, variant: 'Date' }, valueOf, [
  ['an ISO date', '2026-03-01', '2026-03-01'],
  ['a number', 20260301, ''],
  ['an object', { a: 1 }, ''],
]);

scalar('a Range field', { $type: 'Range', value: STATE }, pairValues, [
  ['a [min, max] array', [2, 9], ['2', '9']],
  ['the canonical {min, max} object', { max: 9, min: 2 }, ['2', '9']],
  ['an object with one end', { min: 0 }, ['0', '']],
  ['an emptied control', {}, ['', '']],
  ['an array holding a string', [2, 'x'], ['2', '']],
  ['a number', 5, ['', '']],
]);

scalar(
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
    ['an object with one end', { to: '2026-03-08' }, ['', '2026-03-08']],
    ['an array holding a number', ['2026-03-01', 5], ['2026-03-01', '']],
  ],
);

const local = (initialFrom: Record<string, unknown>) => ({
  $type: 'Local',
  flushOn: { $type: 'OnBlur' },
  initialFrom,
});

scalar('a Text field over a Local buffer', { $type: 'Text', value: local(STATE) }, valueOf, [
  ['a string', 'seeded', 'seeded'],
  ['a number', 42, ''],
  ['an object', { a: 1 }, ''],
]);

scalar('a Number field over a Local buffer', { $type: 'Number', value: local(STATE) }, valueOf, [
  ['a number', 42, '42'],
  // The buffer's empty default is the one an unwritten key shows.
  ['an unwritten key', undefined, ''],
  ['a non-numeric string', 'abc', ''],
]);
