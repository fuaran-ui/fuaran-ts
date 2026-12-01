// ============================================================================
//  Phase 2919 — a render failure carries the reference host's correlation id.
//
//  The reference host's per-node guard stamps its failure element with
//  `RenderParity.renderFailureCorrelationId nodeId kindName`, which is
//  `Ids.deterministicCorrelationId (nodeId + "|" + kindName)`: FNV-1a 32-bit
//  over the seed's UTF-16 code units, as eight lower-case hex digits. A page
//  the server rendered and this client hydrates keeps the server's markup only
//  when the client derives the same id, and the same tree rendered twice is
//  byte-identical only when the id is derived rather than counted.
//
//  The vectors are the reference host's: each names the test it is copied
//  from, or, where the reference suite computes the value rather than pinning
//  it, says the value was taken by running `Ids.deterministicCorrelationId`.
// ============================================================================

import type { Node } from '@fuaran-ui/schema';
import { defaults, nodeId } from '@fuaran-ui/schema';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { deterministicCorrelationId } from '../src/render/core.js';
import {
  createCustomRendererRegistry,
  FuaranRenderer,
  registerCustomRenderer,
} from '../src/index.js';

describe('deterministicCorrelationId — the reference FNV-1a vectors', () => {
  it('the empty seed is the FNV-1a offset basis', () => {
    // IdsTests.fs — "pinned vector: empty seed is the FNV-1a offset basis".
    expect(deterministicCorrelationId('')).toBe('811c9dc5');
  });

  it('"a" is the canonical value, not the naive float-multiply one', () => {
    // IdsTests.fs — "pinned vector: \"a\" is the canonical FNV-1a value, not the naive-Fable one".
    const id = deterministicCorrelationId('a');
    expect(id).toBe('e40c292c');
    expect(id).not.toBe('e40c2930');
  });

  it('the same seed gives the same id, and distinct seeds distinct ids', () => {
    // IdsTests.fs — "same seed produces the same id (no Guid nondeterminism)" and
    // "distinct seeds produce distinct ids". The values were taken by running the
    // reference function, which those tests compute rather than pin.
    expect(deterministicCorrelationId('node-42|metric')).toBe('9afdee46');
    expect(deterministicCorrelationId('node-42|metric')).toBe(
      deterministicCorrelationId('node-42|metric'),
    );
    expect(deterministicCorrelationId('node-1')).toBe('54c43383');
    expect(deterministicCorrelationId('node-2')).toBe('55c43516');
  });

  it('the id is eight lower-case hex digits, zero-padded', () => {
    // IdsTests.fs — "id is 8 lowercase hex chars (Guid-prefix width)".
    expect(deterministicCorrelationId('anything')).toBe('b273a1f7');
    for (const seed of ['', 'a', 'anything', 'x|y', 'é']) {
      expect(deterministicCorrelationId(seed)).toMatch(/^[0-9a-f]{8}$/);
    }
  });

  it('a character outside the BMP is hashed as its two UTF-16 code units', () => {
    // Taken by running the reference `Ids.deterministicCorrelationId` (a copy of
    // Ids.fs loaded into `dotnet fsi`): .NET iterates a string's `char`s, so
    // U+1F600 is the surrogate pair D83D DE00, hashed as two code units.
    expect(deterministicCorrelationId('\u{1F600}')).toBe('cb31c4b8');
    expect(deterministicCorrelationId('smile-\u{1F600}|Display.Markdown')).toBe('ec48fa18');
    expect(deterministicCorrelationId('é')).toBe('6c0b6c44');
  });

  it('the reference server tests’ named failures', () => {
    // ElementPlanServerTests.fs — "a node that throws renders the shared fallback plan inside
    // its wrapper" (`renderFailureCorrelationId "w" "Custom.host.widget"`), and
    // RendererAgreementTests.fs — "a throwing custom renderer degrades its own node and nothing
    // else" (node "c1"). Both compute the value; it was taken by running the reference function.
    expect(deterministicCorrelationId('w|Custom.host.widget')).toBe('39c61627');
    expect(deterministicCorrelationId('c1|Custom.widgets.gauge')).toBe('45594346');
  });
});

// ─── The failure element ─────────────────────────────────────────────────────

/** A Markdown node with no spec: its kind throws while `renderNode` renders it. */
const throwingMarkdown = (id: string): Node<string> => ({
  id: nodeId(id),
  kind: {
    kind: 'Display',
    display: { kind: 'Markdown', spec: null },
  } as unknown as Node<string>['kind'],
  state: {},
  style: defaults.style,
});

const correlationOf = (html: string): string[] =>
  Array.from(html.matchAll(/data-fuaran-render-correlation="([^"]*)"/g), (m) => m[1] ?? '');

describe('renderFailure — the element carries renderFailureCorrelationId of id and kind', () => {
  it('the per-node guard stamps the derived id of `id|kindName`', () => {
    const html = renderToStaticMarkup(<FuaranRenderer<string> tree={throwingMarkdown('bad')} />);
    expect(html).toContain('data-fuaran-render-failed="true"');
    // `renderFailureCorrelationId "bad" "Display.Markdown"`, taken by running the reference function.
    expect(correlationOf(html)).toEqual(['aa51be7d']);
    expect(correlationOf(html)).toEqual([deterministicCorrelationId('bad|Display.Markdown')]);
  });

  it('a seed outside the BMP reaches the element unchanged', () => {
    const html = renderToStaticMarkup(
      <FuaranRenderer<string> tree={throwingMarkdown('smile-\u{1F600}')} />,
    );
    expect(correlationOf(html)).toEqual(['ec48fa18']);
  });

  it('the same tree rendered twice gives the same id', () => {
    const tree = throwingMarkdown('bad');
    const first = renderToStaticMarkup(<FuaranRenderer<string> tree={tree} />);
    const second = renderToStaticMarkup(<FuaranRenderer<string> tree={tree} />);
    expect(correlationOf(second)).toEqual(correlationOf(first));
    expect(second).toBe(first);
  });

  it('a registered Custom renderer that throws: the boundary’s element carries the same derivation', async () => {
    const registry = createCustomRendererRegistry();
    registerCustomRenderer(registry, 'widgets', 'gauge', () => {
      throw new Error('boom');
    });
    const tree: Node<string> = {
      id: nodeId('t1'),
      kind: {
        kind: 'Custom',
        moduleId: 'widgets',
        componentId: 'gauge',
        props: {},
        exposedNodeIds: [],
      },
      state: {},
      style: defaults.style,
    };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const ids: string[] = [];
      for (let pass = 0; pass < 2; pass += 1) {
        const container = document.createElement('div');
        document.body.appendChild(container);
        const root = createRoot(container);
        await act(async () => {
          root.render(<FuaranRenderer<string> tree={tree} runtime={{ registry, warn: vi.fn() }} />);
        });
        ids.push(
          container
            .querySelector('[data-fuaran-node-id="t1"] > .fuaran-node-fallback')
            ?.getAttribute('data-fuaran-render-correlation') ?? '',
        );
        await act(async () => root.unmount());
        container.remove();
      }
      // `renderFailureCorrelationId "t1" "Custom.widgets.gauge"`, taken by running the reference function.
      expect(ids).toEqual(['bc8609c3', 'bc8609c3']);
    } finally {
      spy.mockRestore();
    }
  });
});
