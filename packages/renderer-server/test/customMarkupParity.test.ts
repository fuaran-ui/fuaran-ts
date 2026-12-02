// ============================================================================
//  Phase 2898 — the server renderer emits the reference host's `Custom`
//  placeholder.
//
//  This tier ships no custom-renderer registry seam, so every `Custom` node
//  takes the unregistered route. Its placeholder is the reference host's
//  (`RenderParity.customPlaceholderAttributes` / `customPlaceholderText`),
//  which is also what the React client emits for an unregistered renderer, so
//  the two tiers here agree with each other and with the reference host.
//
//  The placeholder's bytes are the corpus's `custom-placeholder/` family
//  (WIRE_FORMAT 25.7, Phase 2917), read here rather than copied; the other
//  expected values are copied from the reference host's own tests
//  (`SsrParityTests.fs`, `tests/fable-render/CustomWrapperTests.fs`), never
//  derived here. Each case names the reference test it mirrors.
// ============================================================================

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { decodeNode } from '@fuaran-ui/ops';
import type { ContentHash, ContractCard, Node } from '@fuaran-ui/schema';
import { CardStore, defaults, nodeId } from '@fuaran-ui/schema';
import { describe, expect, it } from 'vitest';

import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';
import { renderToHtml } from '../src/index.js';

interface PlaceholderVector {
  readonly id: string;
  readonly node: string;
  readonly kindClass: string;
  readonly placeholder: string;
}

/** The corpus's `custom-placeholder/` vectors (Phase 2917). */
const vectors: readonly PlaceholderVector[] = (
  JSON.parse(
    readFileSync(
      join(wireCorpusRoot(), 'custom-placeholder', 'custom-placeholder-vectors.json'),
      'utf8',
    ),
  ) as { vectors: PlaceholderVector[] }
).vectors;

const vector = (id: string): PlaceholderVector => {
  const found = vectors.find((v) => v.id === id);
  if (found === undefined) throw new Error(`the custom-placeholder family holds no vector ${id}`);
  return found;
};

/** The `plain` vector's placeholder: the node is `widgets.gauge`, as `gauge` below builds. */
const placeholderGolden = vector('plain').placeholder;

const gauge = (
  id: string,
  contentHash?: ContentHash,
  exposed: readonly string[] = [],
  componentId = 'gauge',
): Node<string> => ({
  id: nodeId(id),
  kind: {
    kind: 'Custom',
    moduleId: 'widgets',
    componentId,
    props: {},
    ...(contentHash !== undefined ? { contentHash } : {}),
    exposedNodeIds: exposed.map(nodeId),
  },
  state: {},
  style: defaults.style,
});

/** The markup inside a node's own wrapper: everything after its open tag
 *  (`SsrParityTests.fs` — `insideNodeWrapper`). */
const insideNodeWrapper = (id: string, html: string): string => {
  const at = html.indexOf(`data-fuaran-node-id="${id}"`);
  if (at < 0) throw new Error(`no element carries the node address ${id}: ${html}`);
  return html.slice(html.indexOf('>', at) + 1);
};

describe('Custom markup parity — the server placeholder (reference Phase 2897)', () => {
  it('an unregistered renderer renders the shared placeholder', () => {
    // SsrParityTests.fs "an unregistered renderer: the shared placeholder";
    // CustomWrapperTests.fs "an unregistered renderer renders the server's placeholder".
    const html = renderToHtml(gauge('u1'));
    expect(insideNodeWrapper('u1', html).startsWith(placeholderGolden)).toBe(true);
  });

  it('a declared strict hash is still the placeholder: no registered body, nothing to refuse', () => {
    // SsrParityTests.fs "an unregistered renderer with an OnError slot and a declared hash: still
    // the placeholder".
    const html = renderToHtml(
      gauge('u2', { algorithm: 'SHA256', hash: 'declared', strictness: 'StrictReplay' }),
    );
    expect(insideNodeWrapper('u2', html).startsWith(placeholderGolden)).toBe(true);
    expect(html).not.toContain('data-fuaran-custom-hash-mismatch');
  });

  it('the placeholder is not wrapped, whatever the node declares', () => {
    // SsrParityTests.fs "an unregistered renderer's placeholder is not wrapped, whatever it declares".
    const html = renderToHtml(gauge('g5', undefined, ['needle']));
    expect(html).not.toContain('fuaran-custom-wrapper');
    expect(html).not.toContain('data-fuaran-exposed-node-ids');
  });

  it('a carded placeholder keeps the identity attributes, then the card verdict', () => {
    // The reference server's carded degradation keeps `customPlaceholderAttributes` and adds
    // `data-fuaran-custom-card` (RenderParity.fs, `customPlaceholderAttributes`'s comment).
    const card: ContractCard = {
      moduleId: 'widgets',
      componentId: 'gauge',
      props: [],
      contentHash: { algorithm: 'SHA256', hash: 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3' },
    };
    const cards = CardStore.of([card]);
    const html = renderToHtml(gauge('c1'), { cards });
    expect(
      insideNodeWrapper('c1', html).startsWith(
        '<div class="fuaran-kind-custom-placeholder fuaran-custom-widgets-gauge" data-fuaran-custom-module="widgets" data-fuaran-custom-component="gauge" data-fuaran-custom-card=',
      ),
    ).toBe(true);
  });
});

describe('Custom markup parity — the corpus’s placeholder vectors (WIRE_FORMAT 25.7, Phase 2917)', () => {
  it('the family holds vectors', () => {
    expect(vectors.length).toBeGreaterThan(0);
  });

  it.each(vectors.map((v) => [v.id, v] as const))(
    '%s: the wrapper opens with the kind class and holds the placeholder',
    (_, v) => {
      const decoded = decodeNode(v.node);
      if (!decoded.ok)
        throw new Error(`${v.id} failed to decode: ${JSON.stringify(decoded.error)}`);
      const id = decoded.value.id;
      const html = renderToHtml(decoded.value);
      const at = html.indexOf(`data-fuaran-node-id="${id}"`);
      expect(at).toBeGreaterThanOrEqual(0);
      const wrapperTag = html.slice(html.lastIndexOf('<', at), html.indexOf('>', at) + 1);
      const cls = /class="([^"]*)"/.exec(wrapperTag)?.[1] ?? '';
      expect(cls === v.kindClass || cls.startsWith(`${v.kindClass} `)).toBe(true);
      expect(insideNodeWrapper(id, html).startsWith(v.placeholder)).toBe(true);
    },
  );
});
