// ============================================================================
//  A smart constructor that replaces a member's value drops the kept members
//  under it (WIRE_FORMAT.md §15.8). A decoded node holds the members its
//  objects' shapes do not declare in a host-only slot, keyed by their path
//  inside the node. A write is object-local: when a constructor replaces a
//  member's value, the entries under the old value go, and the new value (an
//  authored one) brings none. A child node holds its own, so replacing one
//  takes its entries with it.
// ============================================================================

import { decodeNode, encodeNode } from '@fuaran-ui/ops';
import { describe, expect, it } from 'vitest';

import { node, type Node } from '../src/index.js';

const decoded = (doc: string): Node<unknown> => {
  const r = decodeNode(doc);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};

const keptPaths = (n: Node<unknown>): string[] =>
  (n.keptMembers?.entries ?? []).map((e) => e.path.join('.'));

/** A heading whose accessibility, tooltip and fallback each carry an undeclared member, plus an envelope one. */
const DOC =
  '{"accessibility":{"ax":1,"label":{"$type":"Static","value":"Old"}},' +
  '"fallback":{"fx":2,"id":"fb","kind":{"$type":"Text","text":"old"}},' +
  '"hz":3,"id":"h","kind":{"$type":"Heading","level":1,"text":"Sales"},' +
  '"tooltip":{"$type":"Bound","binding":{"$type":"Static","value":"old"},"tx":4}}';

describe('a smart constructor that replaces a member drops the kept members under it', () => {
  it('the base node keeps each undeclared member where it sat', () => {
    const n = decoded(DOC);
    expect(keptPaths(n)).toEqual(['accessibility.ax', 'hz', 'tooltip.tx']);
    expect(keptPaths(n.fallback!)).toEqual(['fx']);
    expect(encodeNode(n)).toBe(DOC);
  });

  it('withAccessibility', () => {
    const n = node.withAccessibility({ label: { kind: 'Static', value: 'New' } }, decoded(DOC));
    expect(keptPaths(n)).toEqual(['hz', 'tooltip.tx']);
    const out = encodeNode(n);
    expect(out).not.toContain('"ax"');
    expect(out).toContain('"hz":3');
    expect(out).toContain('"tx":4');
  });

  it('withTooltip', () => {
    const n = node.withTooltip({ kind: 'Literal', value: 'new' }, decoded(DOC));
    expect(keptPaths(n)).toEqual(['accessibility.ax', 'hz']);
    const out = encodeNode(n);
    expect(out).not.toContain('"tx"');
    expect(out).toContain('"ax":1');
    expect(out).toContain('"hz":3');
  });

  it('withFallback: the replaced node takes its own entries with it', () => {
    const n = node.withFallback(
      { ...decoded('{"id":"fb2","kind":{"$type":"Text","text":"new"}}') },
      decoded(DOC),
    );
    expect(keptPaths(n)).toEqual(['accessibility.ax', 'hz', 'tooltip.tx']);
    expect(encodeNode(n)).not.toContain('"fx"');
  });

  it('a node with no kept members gains no slot', () => {
    const n = node.withAccessibility(
      { label: { kind: 'Static', value: 'New' } },
      decoded('{"id":"h","kind":{"$type":"Heading","level":1,"text":"Sales"}}'),
    );
    expect(n.keptMembers).toBeUndefined();
  });
});
