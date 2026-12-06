// ============================================================================
//  Phase 2945 — the corpus `default-resolution` family (WIRE_FORMAT.md §24.9;
//  ruled 2026-12-02).
//
//  A State default its typed scalar slot cannot read declares nothing, so it
//  seeds no state. Each vector's `input` is decoded with `decodeNode`, the
//  seeding pass (`collectStateSeeds`) runs over the whole tree, and the seeded
//  map must equal the vector's `seeds`, key for key. A seed is compared in its
//  wire form: the family's values are JSON scalars, and the option lists Phase
//  2960 added, whose rows this host holds with a `TextSource` label, the wire
//  writes with a `Literal` label as its bare string (§5).
//
//  The family is self-enumerated (§27.7), outside the bundled snapshot, so it
//  is read from the workspace corpus, as `kept-member` is.
// ============================================================================

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { collectStateSeeds, decodeNode } from '@fuaran-ui/ops';
import { describe, expect, it } from 'vitest';

import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';

interface SeedVector {
  readonly id: string;
  readonly input: string;
  readonly seeds: Readonly<Record<string, unknown>>;
}

/** A seed in its wire form: a `Literal` text source is its bare string, at any depth. */
const wireForm = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(wireForm);
  if (v === null || typeof v !== 'object') return v;
  const o = v as Readonly<Record<string, unknown>>;
  if (o['kind'] === 'Literal') return o['value'];
  return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, wireForm(x)]));
};

const family = JSON.parse(
  readFileSync(
    join(wireCorpusRoot(), 'default-resolution', 'default-resolution-vectors.json'),
    'utf8',
  ),
) as { readonly seeds: readonly SeedVector[] };

describe('default-resolution — a default its slot cannot read seeds nothing (WIRE_FORMAT 24.9)', () => {
  it('the family holds vectors', () => expect(family.seeds.length).toBeGreaterThan(0));
  it.each(family.seeds.map((v) => [v.id, v] as const))('%s', (_id, v) => {
    const r = decodeNode(v.input);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (!r.ok) return;
    expect(wireForm({ ...collectStateSeeds(r.value) })).toEqual(v.seeds);
  });
});
