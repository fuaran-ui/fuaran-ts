// ============================================================================
//  A bound text slot over a State key holding a non-string wire value reads as
//  that value's TEXT, on the server exactly as on the client.
//
//  A form field's seed and an `Action.SetState` write store a JSON value under
//  the key. The scalar text path used to hand it on unchanged, so a boolean or
//  an object reached the markup as whatever the runtime made of it. Both tiers
//  move together or SSR and hydration disagree, so both are asserted here.
// ============================================================================

import { describe, expect, it } from 'vitest';

import type { Binding, TextSource } from '@fuaran-ui/schema';
import { fuaran } from '@fuaran-ui/ui';
import { renderText as renderTextClient } from '@fuaran-ui/renderer';

import { renderText as renderTextServer, renderToHtml } from '../src/index.js';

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

describe('a bound text slot over a State key, server and client alike', () => {
  for (const [name, stored, expected] of cases) {
    it(`${name} renders as ${JSON.stringify(expected)}`, () => {
      const sources = { state: { k: stored } };
      expect(renderTextServer(sources, bound)).toBe(expected);
      expect(renderTextClient(sources, bound)).toBe(expected);
    });
  }

  it('a Heading bound to a boolean shows its text in the served markup', () => {
    const html = renderToHtml(fuaran.heading({ id: 'h', level: 2, text: bound }), {
      sources: { state: { k: true } },
    });
    expect(html).toContain('>true</h2>');
  });

  it('a Heading bound to an object serves the empty slot', () => {
    const html = renderToHtml(fuaran.heading({ id: 'h', level: 2, text: bound }), {
      sources: { state: { k: { a: 1 } } },
    });
    expect(html).not.toContain('[object Object]');
  });
});
