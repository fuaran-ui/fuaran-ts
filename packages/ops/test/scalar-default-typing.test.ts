// ============================================================================
//  Phase 2927 — a typed scalar control slot types its default.
//
//  WIRE_FORMAT.md §5 (ruled 2026-11-30): a default the slot's parser cannot read
//  is a VALUE, written back as the document carried it, and it resolves as an
//  absent default does. Ruled 2026-12-02: at a typed scalar control slot
//  (Text, TextArea, DateTime and Color read a string; Checkbox and Toggle a
//  boolean; `Switch.on` a string) a default of the wrong type is unreadable, so
//  it RESOLVES TO NOTHING, as on the reference host.
//
//  Per slot, a default of the wrong type, and an absent one:
//    * decodes, and re-encodes to the bytes it had before this phase (the
//      document as written: the default is carried);
//    * seeds nothing under its key, and the decoded binding declares no default.
//  A right-typed default still seeds its value (the control that keeps the
//  probe honest). No corpus family pins resolution, so this file is the proof.
// ============================================================================

import { describe, expect, it } from 'vitest';

import { collectStateSeeds, decodeNode, encodeNode } from '../src/index.js';

const form = (kind: string): string =>
  `{"id":"t","kind":{"$type":"Form","fields":[{"id":"f","kind":${kind},"label":"F"}],"onSubmit":{"$type":"Chain","ops":[]},"submitLabel":"Go"}}`;
const chip = (kind: string): string =>
  `{"id":"t","kind":{"$type":"Filters","items":[{"kind":${kind},"label":"L","name":"n"}]}}`;
const switchOn = (on: string): string =>
  `{"id":"w","kind":{"$type":"Switch","cases":[{"child":{"id":"a","kind":{"$type":"Markdown","text":"A"}},"match":"a"}],"default":{"id":"b","kind":{"$type":"Markdown","text":"B"}},"on":${on}}}`;

type Slot = { readonly name: string; readonly kind: (value: string) => string };
const slots: readonly (Slot & { readonly wrong: readonly string[]; readonly right: string })[] = [
  {
    name: 'Text',
    kind: (v) => `{"$type":"Text","value":${v}}`,
    wrong: ['5', 'true', '1.5'],
    right: '"hi"',
  },
  {
    name: 'TextArea',
    kind: (v) => `{"$type":"TextArea","rows":3,"value":${v}}`,
    wrong: ['5', 'false'],
    right: '"hi"',
  },
  {
    name: 'DateTime',
    kind: (v) => `{"$type":"DateTime","value":${v},"variant":"Date"}`,
    wrong: ['20261202', 'true'],
    right: '"2026-12-02"',
  },
  {
    name: 'Color',
    kind: (v) => `{"$type":"Color","value":${v}}`,
    wrong: ['5', 'true'],
    right: '"#a0b0c0"',
  },
  {
    name: 'Checkbox',
    kind: (v) => `{"$type":"Checkbox","value":${v}}`,
    wrong: ['"yes"', '1', '0'],
    right: 'true',
  },
  {
    name: 'Toggle',
    kind: (v) => `{"$type":"Toggle","value":${v}}`,
    wrong: ['"on"', '1'],
    right: 'false',
  },
];

const state = (dv: string | undefined): string =>
  dv === undefined
    ? '{"$type":"State","key":"k"}'
    : `{"$type":"State","defaultValue":${dv},"key":"k"}`;

/** Every `State` binding with key `k` in a decoded tree. */
const stateBindings = (
  v: unknown,
  acc: Record<string, unknown>[] = [],
): Record<string, unknown>[] => {
  if (Array.isArray(v)) for (const x of v) stateBindings(x, acc);
  else if (v !== null && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (o['kind'] === 'State' && o['key'] === 'k') acc.push(o);
    for (const x of Object.values(o)) stateBindings(x, acc);
  }
  return acc;
};

const resolvesToNothing = (doc: string): void => {
  const d = decodeNode(doc);
  expect(d.ok, JSON.stringify(d)).toBe(true);
  if (!d.ok) return;
  expect(encodeNode(d.value), 'the document re-encodes as written').toBe(doc);
  const seeds = collectStateSeeds(d.value);
  expect(Object.hasOwn(seeds, 'k'), `seeded ${JSON.stringify(seeds['k'])}`).toBe(false);
  const bindings = stateBindings(d.value);
  expect(bindings.length).toBe(1);
  expect(bindings[0]!['defaultValue'], 'the binding declares no default').toBeUndefined();
};

const nothingCases: (readonly [string, string])[] = [];
const valueCases: (readonly [string, string, unknown])[] = [];
for (const s of slots) {
  for (const [where, wrap] of [
    ['form field', form],
    ['filter chip', chip],
  ] as const) {
    for (const w of s.wrong)
      nothingCases.push([`${s.name} ${where}: default ${w}`, wrap(s.kind(state(w)))]);
    nothingCases.push([`${s.name} ${where}: no default`, wrap(s.kind(state(undefined)))]);
    valueCases.push([
      `${s.name} ${where}: default ${s.right}`,
      wrap(s.kind(state(s.right))),
      JSON.parse(s.right),
    ]);
  }
}
for (const w of ['5', 'true', '[1]', '{"a":1}'])
  nothingCases.push([`Switch.on: default ${w}`, switchOn(state(w))]);
valueCases.push(['Switch.on: default "a"', switchOn(state('"a"')), 'a']);

describe('a default of the wrong type at a typed scalar control slot resolves to nothing (ruled 2026-12-02)', () => {
  it.each(nothingCases)('%s', (_name, doc) => resolvesToNothing(doc));
});

describe('a right-typed default still seeds its value', () => {
  it.each(valueCases)('%s', (_name, doc, value) => {
    const d = decodeNode(doc);
    expect(d.ok).toBe(true);
    if (!d.ok) return;
    expect(encodeNode(d.value)).toBe(doc);
    expect(collectStateSeeds(d.value)['k']).toEqual(value);
  });
});

describe('the Static payload reading is unchanged', () => {
  it.each([
    ['Text', form('{"$type":"Text","value":{"$type":"Static","value":7}}')],
    ['Checkbox', form('{"$type":"Checkbox","value":{"$type":"Static","value":"yes"}}')],
  ])('%s keeps a Static value of another type', (_name, doc) => {
    const d = decodeNode(doc);
    expect(d.ok).toBe(true);
    if (d.ok) expect(encodeNode(d.value)).toBe(doc);
  });
});

// ============================================================================
//  Phase 2952 — a `Switch.on` State with no default is written compact, and an
//  absent default seeds nothing at the positions this host reads untyped.
//
//  §5 (Phase 1656): the member missing, the member `null` and a `null` alias are
//  one fact, no default; §3.2 / §15.x: a `State` selector carrying no default is
//  written in the compact `stateKey` spelling. §24.4 rule 1: only a PRESENT
//  default declares. Measured on the reference, Go, Rust and Python hosts first.
// ============================================================================

const compact = (key: string): string =>
  `{"id":"w","kind":{"$type":"Switch","cases":[{"child":{"id":"a","kind":{"$type":"Markdown","text":"A"}},"match":"a"}],"default":{"id":"b","kind":{"$type":"Markdown","text":"B"}},"stateKey":"${key}"}}`;

describe('a Switch.on State with no default re-encodes as the compact stateKey (Phase 2952)', () => {
  it.each([
    ['no default', switchOn('{"$type":"State","key":"k"}')],
    ['a null default', switchOn('{"$type":"State","defaultValue":null,"key":"k"}')],
    ['a null initialValue alias', switchOn('{"$type":"State","initialValue":null,"key":"k"}')],
    ['the compact spelling itself', compact('k')],
  ])('%s', (_name, doc) => {
    const d = decodeNode(doc);
    expect(d.ok, JSON.stringify(d)).toBe(true);
    if (!d.ok) return;
    expect(encodeNode(d.value)).toBe(compact('k'));
    expect(Object.keys(collectStateSeeds(d.value))).toEqual([]);
  });
});

const badge = (label: string): string =>
  `{"id":"s","kind":{"$type":"Badge","label":${label}},"style":{"tone":"Info"}}`;
const untyped: readonly (readonly [string, (b: string) => string])[] = [
  [
    'Binding.Format.source',
    (b) =>
      badge(
        `{"$type":"Bound","binding":{"$type":"Format","format":{"$type":"Currency","decimals":0,"isoCode":"GBP"},"locale":{"$type":"Explicit","tag":"en-GB"},"source":${b}}}`,
      ),
  ],
  [
    'a Binding.I18n argument',
    (b) => badge(`{"$type":"Bound","binding":{"$type":"I18n","args":{"n":${b}},"key":"greet"}}`),
  ],
  ['a TextSource.I18n argument', (b) => badge(`{"$type":"I18n","args":{"n":${b}},"key":"greet"}`)],
  [
    'TransformParam.from',
    (b) =>
      badge(
        `{"$type":"Bound","binding":{"$type":"Transform","params":[{"from":${b},"name":"t"}],"pipeline":[{"$type":"filter","pred":{"$type":"binary","left":{"$type":"col","name":"a"},"op":"gt","right":{"$type":"param","name":"t"}}}],"source":{"$type":"State","key":"orders"}}}`,
      ),
  ],
];

describe('an absent default seeds nothing where this host reads the default untyped (Phase 2952)', () => {
  const cases = untyped.flatMap(([where, wrap]) => [
    [
      `${where}: no default`,
      wrap('{"$type":"State","key":"k"}'),
      wrap('{"$type":"State","key":"k"}'),
    ] as const,
    [
      `${where}: a null default`,
      wrap('{"$type":"State","defaultValue":null,"key":"k"}'),
      wrap('{"$type":"State","key":"k"}'),
    ] as const,
  ]);
  it.each(cases)('%s', (_name, doc, canonical) => {
    const d = decodeNode(doc);
    expect(d.ok, JSON.stringify(d)).toBe(true);
    if (!d.ok) return;
    expect(encodeNode(d.value)).toBe(canonical);
    const seeds = collectStateSeeds(d.value);
    expect(Object.hasOwn(seeds, 'k'), `seeded ${JSON.stringify(seeds['k'])}`).toBe(false);
  });
  it.each(untyped.map(([where, wrap]) => [where, wrap] as const))(
    '%s: a declared default still seeds',
    (_where, wrap) => {
      const doc = wrap('{"$type":"State","defaultValue":5,"key":"k"}');
      const d = decodeNode(doc);
      expect(d.ok).toBe(true);
      if (d.ok) expect(collectStateSeeds(d.value)['k']).toBe(5);
    },
  );
});
