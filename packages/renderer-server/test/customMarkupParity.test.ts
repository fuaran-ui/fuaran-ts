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
//  Every expected value is copied from the reference host's own tests
//  (`SsrParityTests.fs`, `tests/fable-render/CustomWrapperTests.fs`), never
//  derived here. Each case names the reference test it mirrors.
// ============================================================================

import type { ContentHash, ContractCard, Node } from '@fuaran-ui/schema';
import { CardStore, defaults, nodeId } from '@fuaran-ui/schema';
import { describe, expect, it } from 'vitest';

import { renderToHtml } from '../src/index.js';

/** `SsrParityTests.fs` — `placeholderGolden` (Phase 2897). */
const placeholderGolden =
  '<div class="fuaran-kind-custom-placeholder fuaran-custom-widgets-gauge" data-fuaran-custom-module="widgets" data-fuaran-custom-component="gauge">[fuaran:custom widgets.gauge]</div>';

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

describe('Custom markup parity — the placeholder’s class is sanitised (reference Phase 2916)', () => {
  it('an id needing sanitising: the placeholder’s class is the kind class’s fragment, its attributes raw', () => {
    // SsrParityTests.fs "an id needing sanitising: the placeholder's class is the sanitised
    // fragment, its attributes the raw ids". The reference host's fragment keeps case
    // (`Gauge-Face`) and this host's sanitiser lowercases, so the class value is not copied: the
    // case pins that the placeholder's per-component class is the node wrapper's own fragment.
    const html = renderToHtml(gauge('f1', undefined, [], 'Gauge Face'));
    const at = html.indexOf('data-fuaran-node-id="f1"');
    const wrapperTag = html.slice(html.lastIndexOf('<', at), html.indexOf('>', at));
    const fragment = (/class="([^"]*)"/.exec(wrapperTag)?.[1]?.split(' ') ?? []).find((c) =>
      c.startsWith('fuaran-custom-'),
    );
    expect(fragment).toBeDefined();
    expect(
      insideNodeWrapper('f1', html).startsWith(
        `<div class="fuaran-kind-custom-placeholder ${fragment}" data-fuaran-custom-module="widgets" data-fuaran-custom-component="Gauge Face">[fuaran:custom widgets.Gauge Face]</div>`,
      ),
    ).toBe(true);
  });
});
