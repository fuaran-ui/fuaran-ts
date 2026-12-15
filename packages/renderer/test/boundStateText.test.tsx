// ============================================================================
//  @fuaran-ui/renderer — a bound text slot over a State key holding a
//  non-string wire value reads as that value's TEXT.
//
//  A form field's seed and an `Action.SetState` write store a JSON value under
//  the key, and a display node may read the same key through
//  `TextSource.Bound`. The scalar text path used to hand the stored value on
//  with a type assertion: a boolean reached React as a child and rendered
//  nothing, and an object reached React as a child and threw, unmounting the
//  tree. Each case below is the reference host's answer for the same wire
//  value: a scalar reads through the text-slot cell coercion a Transform's
//  cell takes, and null or a composite is the slot's empty state.
// ============================================================================

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import type { Binding, Node, TextSource } from '@fuaran-ui/schema';
import { fuaran } from '@fuaran-ui/ui';

import {
  emptySources,
  renderText,
  resolveScalarFloat,
  resolveScalarText,
  type BindingSources,
} from '../src/bindings.js';
import { FuaranRenderer } from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const withState = (value: unknown): BindingSources => ({ ...emptySources, state: { k: value } });

const bound: TextSource = {
  kind: 'Bound',
  binding: { kind: 'State', key: 'k', defaultValue: '' } as Binding<string>,
};

const cases: ReadonlyArray<readonly [string, unknown, string]> = [
  ['a string', 'INC-4471', 'INC-4471'],
  ['an integer', 4471, '4471'],
  ['a float', 2.5, '2.5'],
  ['true', true, 'true'],
  ['false', false, 'false'],
  ['null', null, ''],
  ['an array', ['a'], ''],
  ['an object', { a: 1 }, ''],
];

describe('a bound text slot over a State key reads the stored value as text', () => {
  for (const [name, stored, expected] of cases) {
    it(`${name} renders as ${JSON.stringify(expected)}`, () => {
      const text: unknown = renderText(withState(stored), bound);
      expect(typeof text).toBe('string');
      expect(text).toBe(expected);
    });
  }

  it('a composite is an error in a scalar slot, never a resolved object', () => {
    const r = resolveScalarText(withState({ a: 1 }), {
      kind: 'State',
      key: 'k',
      defaultValue: '',
    });
    expect(r.kind).toBe('Errored');
  });

  it('a numeric slot reads a stored number unchanged', () => {
    const r = resolveScalarFloat(withState(42), { kind: 'State', key: 'k', defaultValue: 0 });
    expect(r).toEqual({ kind: 'Resolved', value: 42 });
  });

  it('an unwritten key still resolves to its declared default', () => {
    expect(renderText(emptySources, bound)).toBe('');
    const declared: TextSource = {
      kind: 'Bound',
      binding: { kind: 'State', key: 'k', defaultValue: 'fallback' },
    };
    expect(renderText(emptySources, declared)).toBe('fallback');
  });
});

describe('a mounted Heading bound to State', () => {
  let root: Root | undefined;
  let host: HTMLDivElement | undefined;

  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    root = undefined;
  });

  const mount = (stored: unknown): { html: string; errors: unknown[] } => {
    const errors: unknown[] = [];
    host = document.createElement('div');
    document.body.appendChild(host);
    const tree: Node<unknown> = fuaran.heading({ id: 'h', level: 2, text: bound });
    root = createRoot(host, { onUncaughtError: (e) => errors.push(e) });
    act(() => root!.render(<FuaranRenderer tree={tree} sources={withState(stored)} />));
    return { html: host.innerHTML, errors };
  };

  it('shows a boolean as its text', () => {
    const { html, errors } = mount(true);
    expect(errors.map(String)).toEqual([]);
    expect(html).toContain('>true<');
  });

  it('survives an object, rendering the empty slot', () => {
    const { html, errors } = mount({ a: 1 });
    expect(errors.map(String)).toEqual([]);
    expect(html).toContain('fuaran-heading');
  });
});
