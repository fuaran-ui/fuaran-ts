// ============================================================================
//  Phase 3255 — the corpus `transform-params` family (WIRE_FORMAT.md §3.3).
//
//  What one parameter of a `Transform` or an `Expr` takes from its source under a
//  `field`. Each vector's `input` is decoded, the binding at its grid's `source`
//  or its metric's `value` is resolved over the vector's stores with nothing
//  seeded, and the rows left, the number or the error's words are compared.
//
//  The family is self-enumerated (§27.7), outside the bundled snapshot, so it is
//  read from the workspace corpus, as `default-resolution` is.
// ============================================================================

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { decodeNode, encodeNode } from '@fuaran-ui/ops';
import { resolve } from '../src/index.js';
import type { Binding } from '@fuaran-ui/schema';
import { describe, expect, it } from 'vitest';

import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';

type Store = Readonly<Record<string, unknown>>;

interface Vector {
  readonly id: string;
  readonly input: string;
  readonly state?: Store;
  readonly filters?: Store;
  readonly expected: {
    readonly days?: readonly string[];
    readonly value?: number;
    readonly error?: string;
  };
}

const family = JSON.parse(
  readFileSync(join(wireCorpusRoot(), 'transform-params', 'transform-params-vectors.json'), 'utf8'),
) as { readonly vectors: readonly Vector[] };

describe("transform-params — a parameter's field (WIRE_FORMAT 3.3)", () => {
  it('the family holds vectors', () => expect(family.vectors.length).toBeGreaterThan(0));
  it.each(family.vectors.map((v) => [v.id, v] as const))('%s', (_id, v) => {
    const decoded = decodeNode(v.input);
    expect(decoded.ok, JSON.stringify(decoded)).toBe(true);
    if (!decoded.ok) return;
    expect(encodeNode(decoded.value)).toBe(v.input);
    const kind = decoded.value.kind as unknown as Record<
      'display' | 'visualisation',
      { readonly spec: { readonly source?: Binding<unknown>; readonly value?: Binding<unknown> } }
    >;
    const { spec } = kind.visualisation ?? kind.display;
    const got = resolve(
      { state: v.state ?? {}, filters: v.filters ?? {} },
      (spec.source ?? spec.value)!,
    );
    if (v.expected.error !== undefined) {
      expect(got.kind).toBe('Errored');
      expect(got.kind === 'Errored' && got.message).toContain(v.expected.error);
      return;
    }
    expect(got.kind, JSON.stringify(got)).toBe('Resolved');
    const value = got.kind === 'Resolved' ? got.value : undefined;
    if (v.expected.days === undefined) expect(value).toBe(v.expected.value);
    else
      expect((value as readonly { day: string }[]).map((row) => row.day)).toEqual(v.expected.days);
  });
});
