// ============================================================================
//  Phase 2945 — the corpus `default-resolution` family (WIRE_FORMAT.md §24.9;
//  ruled 2026-12-02).
//
//  A State default its typed scalar slot cannot read declares nothing, so it
//  seeds no state. Each vector's `input` is decoded with `decodeNode`, the
//  seeding pass (`collectStateSeeds`) runs over the whole tree, and the seeded
//  map must equal the vector's `seeds`, key for key. The family's values are
//  JSON scalars, so value equality is equality of their canonical bytes.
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
  readonly seeds: Readonly<Record<string, string | number | boolean>>;
}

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
    expect({ ...collectStateSeeds(r.value) }).toEqual(v.seeds);
  });
});
