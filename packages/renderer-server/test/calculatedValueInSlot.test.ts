// ============================================================================
//  A calculation in a slot that holds one value: the slot is absent, and the page is served.
//
//  `Binding.Transform` resolves to its rows, whatever the slot. A slot that holds
//  one text, one number, one address or one list of options cannot hold them, and
//  the renderer used to throw on the first row. Each case below is the reference
//  host's answer for the same document (Phase 3306).
// ============================================================================

import { describe, expect, it } from 'vitest';

import { decodeNode } from '@fuaran-ui/ops';
import type { Node } from '@fuaran-ui/schema';

import { renderToHtml } from '../src/index.js';

/** A calculation whose table has `columns`, all of text. */
const calculated = (columns: Record<string, readonly string[]>): unknown => ({
  $type: 'Transform',
  source: {
    columns: Object.fromEntries(
      Object.entries(columns).map(([name, values]) => [
        name,
        { validity: values.map(() => true), values },
      ]),
    ),
    schema: Object.keys(columns).map((name) => ({ name, type: 'string' })),
  },
  pipeline: [],
});

const ROWS = calculated({ x: ['red', 'blue'] });

const formOf = (kind: Record<string, unknown>): Record<string, unknown> => ({
  $type: 'Form',
  fields: [{ id: 'fld', kind, label: 'Field' }],
  onSubmit: { $type: 'Chain', ops: [] },
  submitLabel: 'Go',
});

const badge = (id: string, label: string) => ({ id, kind: { $type: 'Badge', label } });

const drawing = (style: Record<string, unknown>): Record<string, unknown> => ({
  $type: 'Drawing',
  viewBox: { minX: 0, minY: 0, width: 100, height: 50 },
  style: {},
  shapes: [{ $type: 'Circle', cx: 50, cy: 25, r: 10, style }],
});

const nodeOf = (kind: Record<string, unknown>): Node<unknown> => {
  const decoded = decodeNode(JSON.stringify({ id: 'n', kind }));
  if (!decoded.ok) throw new Error(`decode failed: ${decoded.error.message}`);
  return decoded.value;
};

const serve = (kind: Record<string, unknown>): HTMLElement => {
  const host = document.createElement('div');
  host.innerHTML = renderToHtml(nodeOf(kind));
  return host;
};

const FIELDS: readonly (readonly [string, Record<string, unknown>, string, string])[] = [
  ['Text', { $type: 'Text', value: ROWS }, 'input', ''],
  ['TextArea', { $type: 'TextArea', rows: 3, value: ROWS }, 'textarea', ''],
  ['DateTime', { $type: 'DateTime', variant: 'Date', value: ROWS }, 'input', ''],
  ['Number', { $type: 'Number', value: ROWS }, 'input', '0'],
  ['RangedNumber', { $type: 'RangedNumber', min: 0, max: 9, value: ROWS }, 'input', '0'],
];

const ADDRESSES: readonly (readonly [string, Record<string, unknown>, string, string])[] = [
  ['Link', { $type: 'Link', href: ROWS, label: 'Orders' }, 'a', 'href'],
  ['Image', { $type: 'Image', alt: 'Orders', src: ROWS, fit: 'Cover' }, 'img', 'src'],
  ['Embed', { $type: 'Embed', src: ROWS, title: 'Orders' }, 'iframe', 'src'],
  ['Media', { $type: 'Media', kind: { $type: 'Video' }, label: 'V', src: ROWS }, 'video', 'src'],
];

const value = { $type: 'Static', value: 'a' };

const OPTION_LISTS: readonly (readonly [string, Record<string, unknown>])[] = [
  ['Select', { $type: 'Select', label: 'Pick', source: ROWS, value }],
  ['Choice', formOf({ $type: 'Choice', options: ROWS, value })],
  ['Combobox', formOf({ $type: 'Combobox', options: ROWS, value })],
  ['SegmentedChoice', formOf({ $type: 'SegmentedChoice', options: ROWS, value })],
  [
    'Tokens',
    formOf({ $type: 'Tokens', suggestions: ROWS, value: { $type: 'Static', value: ['a'] } }),
  ],
];

describe('a calculation in a slot that holds one value (Phase 3306)', () => {
  for (const [name, kind, selector, expected] of FIELDS) {
    it(`a ${name} field shows its empty default`, () => {
      const el = serve(formOf(kind)).querySelector<HTMLInputElement>(selector);
      expect(el?.value).toBe(expected);
    });
  }

  for (const [name, kind, selector, attribute] of ADDRESSES) {
    it(`a ${name} has no address`, () => {
      const el = serve(kind).querySelector(selector);
      expect(el).not.toBeNull();
      expect(el?.getAttribute(attribute) ?? '').toBe('');
    });
  }

  it('an Image leaves it out of its source set, and a Video out of its tracks and poster', () => {
    const src = { $type: 'Static', value: '/a.png' };
    const image = { $type: 'Image', alt: 'A', src, srcSet: [{ src: ROWS, width: 40 }] };
    expect(serve(image).querySelector('img')?.getAttribute('srcset') ?? '').toBe('');
    const video = {
      $type: 'Media',
      kind: { $type: 'Video', poster: ROWS },
      label: 'V',
      src,
      tracks: [{ kind: 'Captions', label: 'English', src: ROWS, srcLang: 'en' }],
    };
    const drawn = serve(video);
    expect(drawn.querySelector('video')?.hasAttribute('poster')).toBe(false);
    expect(drawn.querySelector('track')).toBeNull();
  });

  for (const [name, held] of [
    ['rows', ROWS],
    ['no rows', calculated({ x: [] })],
    ['a number', { $type: 'Expr', expr: { $type: 'lit', cell: { $type: 'Float', value: 2.5 } } }],
  ] as const) {
    it(`a shape whose colours are ${name} is drawn without them`, () => {
      const circle = serve(drawing({ fill: held, stroke: held })).querySelector('circle');
      expect(circle).not.toBeNull();
      for (const attribute of ['fill', 'stroke', 'stroke-linejoin'])
        expect(circle?.hasAttribute(attribute)).toBe(false);
    });
  }

  it('a Progress is empty, a Stepper its first step and Tabs its first tab', () => {
    const fill = serve({ $type: 'Progress', fraction: ROWS }).querySelector<HTMLElement>(
      '.fuaran-progress-fill',
    );
    expect(fill?.style.width).toBe('0%');
    const children = [badge('a', 'First'), badge('b', 'Second')];
    const stepper = serve({ $type: 'Stepper', activeStep: ROWS, children });
    expect(stepper.textContent).toContain('First');
    expect(stepper.textContent).not.toContain('Second');
    const tabs = serve({ $type: 'Tabs', activeIndex: ROWS, children, orientation: 'Horizontal' });
    expect(tabs.textContent).toContain('First');
    expect(tabs.textContent).not.toContain('Second');
  });

  it('a formatted text shows nothing', () => {
    for (const format of [
      { $type: 'Percent' },
      { $type: 'DateTime' },
      { $type: 'Duration', style: 'Clock', unit: 'Seconds' },
    ]) {
      const binding = { $type: 'Format', source: ROWS, format, locale: { $type: 'Ambient' } };
      expect(serve({ $type: 'Badge', label: { $type: 'Bound', binding } }).textContent).toBe('');
    }
  });

  for (const [name, kind] of OPTION_LISTS) {
    it(`a ${name} offers no options`, () => {
      const drawn = serve(kind);
      expect(drawn.querySelector('select, form')).not.toBeNull();
      for (const option of drawn.querySelectorAll('option')) expect(option.value).toBe('');
      expect(drawn.querySelector('input[type="radio"], [role="option"]')).toBeNull();
    });
  }

  it('a table that has a `label` column is no list of options either', () => {
    const source = calculated({ label: ['One', 'Two'], value: ['1', '2'] });
    const select = { $type: 'Select', label: 'Pick', source, value };
    for (const option of serve(select).querySelectorAll('option')) expect(option.value).toBe('');
    const segments = serve(formOf({ $type: 'SegmentedChoice', options: source, value }));
    expect(segments.querySelector('input[type="radio"]')).toBeNull();
  });

  it('a multiple Select has nothing chosen', () => {
    const source = { $type: 'Static', value: [{ label: 'One', value: 'red' }] };
    const drawn = serve({ $type: 'Select', label: 'P', source, multiple: true, values: ROWS });
    expect(drawn.querySelectorAll('option')).toHaveLength(1);
    expect(drawn.querySelector<HTMLOptionElement>('option')?.selected).toBe(false);
  });

  it('a Map places no markers', () => {
    const map = { $type: 'Map', centreLatitude: 1, centreLongitude: 2, source: ROWS, zoom: 9 };
    expect(serve(map).querySelector('.fuaran-map')).not.toBeNull();
  });
});
