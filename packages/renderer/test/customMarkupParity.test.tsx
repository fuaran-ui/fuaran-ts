// ============================================================================
//  Phase 2898 — the React client emits the reference host's `Custom` markup.
//
//  The reference host's two renderers agree on what a `Custom` node emits
//  (its `RenderParity` module): the wrapper around a registered renderer's body
//  (Phase 2885), and the placeholder for an unregistered renderer and the
//  refusal of a strict content-hash mismatch (Phase 2897). A page that server
//  rendered and this client hydrates keeps the server's markup only when the
//  client builds the same elements.
//
//  The placeholder's bytes are the corpus's `custom-placeholder/` family
//  (WIRE_FORMAT 25.7, Phase 2917), read here rather than copied. Every other
//  expected value below is copied from the reference host's own tests, never
//  derived here: the server goldens in `SsrParityTests.fs` and the client
//  goldens in `tests/fable-render/CustomWrapperTests.fs`. Each case names the
//  reference test it mirrors.
// ============================================================================

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { decodeNode } from '@fuaran-ui/ops';
import type { ContentHash, HashStrictness, Node } from '@fuaran-ui/schema';
import { defaults, nodeId } from '@fuaran-ui/schema';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import {
  createCustomRendererRegistry,
  FuaranRenderer,
  registerCustomRenderer,
} from '../src/index.js';
import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';

// ─── The corpus's placeholder vectors (Phase 2917) ───────────────────────────

interface PlaceholderVector {
  readonly id: string;
  readonly node: string;
  readonly kindClass: string;
  readonly placeholder: string;
}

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

// ─── The reference goldens (copied, not derived) ─────────────────────────────

/** `SsrParityTests.fs` — `gaugeBody`. */
const gaugeBody = '<span class="gauge-face"></span>';

/** `SsrParityTests.fs` — "declared exposed ids: the body is wrapped in the shared wrapper". */
const exposedWrapperGolden =
  '<div class="fuaran-custom-wrapper fuaran-custom-widgets-gauge" data-fuaran-exposed-node-ids="needle scale">' +
  gaugeBody +
  '</div>';

/** `SsrParityTests.fs` — "an advisory mismatch: the body is wrapped with the advisory marker". */
const advisoryWrapperGolden =
  '<div class="fuaran-custom-wrapper fuaran-custom-widgets-gauge" data-fuaran-custom-hash-mismatch="advisory">' +
  gaugeBody +
  '</div>';

/** The corpus's `plain` vector: the node is `widgets.gauge`, as `gauge` below builds. */
const placeholderGolden = vector('plain').placeholder;

/** `SsrParityTests.fs` — `strictRefusalGolden` (Phase 2897; its text names the reason since Phase 2916). */
const strictRefusalGolden =
  '<div class="fuaran-custom-hash-mismatch fuaran-custom-widgets-gauge" data-fuaran-custom-hash-mismatch="strict">[fuaran:custom widgets.gauge — content-hash mismatch]</div>';

/** `SsrParityTests.fs` — `unverifiableRefusalGolden` (Phase 2916). */
const unverifiableRefusalGolden =
  '<div class="fuaran-custom-hash-mismatch fuaran-custom-widgets-gauge" data-fuaran-custom-hash-mismatch="strict">[fuaran:custom widgets.gauge — content hash unverifiable under the enforcing floor]</div>';

// ─── The fixtures (the reference tests' `gauge` node and registry) ───────────

const hash = (h: string, strictness: HashStrictness): ContentHash => ({
  algorithm: 'SHA256',
  hash: h,
  strictness,
});

const gauge = (
  id: string,
  contentHash: ContentHash | undefined,
  exposed: readonly string[],
  withOnError = false,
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
  state: withOnError
    ? {
        onError: (e) => ({
          id: nodeId(`${id}-refused`),
          kind: {
            kind: 'Display',
            display: {
              kind: 'Markdown',
              spec: { citations: [], text: { kind: 'Literal', value: `refused: ${e.message}` } },
            },
          },
          state: {},
          style: defaults.style,
        }),
      }
    : {},
  style: defaults.style,
});

/** A registry holding `widgets.gauge`, recording each invocation. */
const gaugeRegistry = (invoked: string[], registeredHash?: string, componentId = 'gauge') => {
  const registry = createCustomRendererRegistry();
  registerCustomRenderer(
    registry,
    'widgets',
    componentId,
    () => {
      invoked.push('gauge');
      return <span className="gauge-face" />;
    },
    registeredHash === undefined ? undefined : hash(registeredHash, 'AdvisoryWarning'),
  );
  return registry;
};

const render = (
  tree: Node<string>,
  registry: ReturnType<typeof createCustomRendererRegistry>,
  customHashFloor?: HashStrictness,
): string =>
  renderToStaticMarkup(
    <FuaranRenderer<string>
      tree={tree}
      runtime={{ registry, warn: vi.fn() }}
      {...(customHashFloor !== undefined ? { customHashFloor } : {})}
    />,
  );

/** The markup inside a node's own wrapper: everything after its open tag
 *  (`SsrParityTests.fs` — `insideNodeWrapper`). */
const insideNodeWrapper = (id: string, html: string): string => {
  const at = html.indexOf(`data-fuaran-node-id="${id}"`);
  if (at < 0) throw new Error(`no element carries the node address ${id}: ${html}`);
  return html.slice(html.indexOf('>', at) + 1);
};

// ─── Phase 2885 — the wrapper ────────────────────────────────────────────────

describe('Custom markup parity — the wrapper (reference Phase 2885)', () => {
  it('declared exposed ids wrap the body in the shared wrapper', () => {
    // CustomWrapperTests.fs "declared exposed ids wrap the body in the shared wrapper";
    // SsrParityTests.fs "declared exposed ids: the body is wrapped in the shared wrapper".
    const invoked: string[] = [];
    const html = render(gauge('g1', undefined, ['needle', 'scale']), gaugeRegistry(invoked));
    expect(insideNodeWrapper('g1', html).startsWith(exposedWrapperGolden)).toBe(true);
    expect(invoked).toEqual(['gauge']);
  });

  it('an advisory hash mismatch wraps the body with the advisory marker', () => {
    // CustomWrapperTests.fs "an advisory hash mismatch wraps the body with the advisory marker";
    // SsrParityTests.fs "an advisory mismatch: the body is wrapped with the advisory marker".
    const invoked: string[] = [];
    const html = render(
      gauge('g2', hash('declared', 'AdvisoryWarning'), []),
      gaugeRegistry(invoked, 'registered'),
      'AdvisoryWarning',
    );
    expect(insideNodeWrapper('g2', html).startsWith(advisoryWrapperGolden)).toBe(true);
    expect(invoked).toEqual(['gauge']);
  });

  it('both: exposed ids first, then the advisory marker, on one wrapper', () => {
    // SsrParityTests.fs "both: exposed ids first, then the advisory marker, on one wrapper".
    const html = render(
      gauge('g3', hash('declared', 'AdvisoryWarning'), ['needle']),
      gaugeRegistry([], 'registered'),
      'AdvisoryWarning',
    );
    expect(
      insideNodeWrapper('g3', html).startsWith(
        '<div class="fuaran-custom-wrapper fuaran-custom-widgets-gauge" data-fuaran-exposed-node-ids="needle" data-fuaran-custom-hash-mismatch="advisory">' +
          gaugeBody +
          '</div>',
      ),
    ).toBe(true);
  });

  it('neither declaration: the body is the node wrapper’s own child, unwrapped', () => {
    // CustomWrapperTests.fs "neither declaration: the body is the node's own child, unwrapped";
    // SsrParityTests.fs "neither: the body is the node wrapper's own child, unwrapped".
    const html = render(gauge('g4', undefined, []), gaugeRegistry([]));
    expect(insideNodeWrapper('g4', html).startsWith(gaugeBody)).toBe(true);
    expect(html).not.toContain('fuaran-custom-wrapper');
  });

  it('an unregistered renderer’s placeholder is not wrapped, whatever it declares', () => {
    // SsrParityTests.fs "an unregistered renderer's placeholder is not wrapped, whatever it declares".
    const html = render(gauge('g5', undefined, ['needle']), createCustomRendererRegistry());
    expect(html).not.toContain('fuaran-custom-wrapper');
    expect(html).not.toContain('data-fuaran-exposed-node-ids');
  });
});

// ─── Phase 2897 — the two failure routes ─────────────────────────────────────

describe('Custom markup parity — the failure routes (reference Phase 2897)', () => {
  it('an unregistered renderer renders the server’s placeholder', () => {
    // CustomWrapperTests.fs "an unregistered renderer renders the server's placeholder";
    // SsrParityTests.fs "an unregistered renderer: the shared placeholder".
    const html = render(gauge('u1', undefined, []), createCustomRendererRegistry());
    expect(insideNodeWrapper('u1', html).startsWith(placeholderGolden)).toBe(true);
  });

  it('an unregistered renderer is the placeholder, not the OnError slot, whatever its node declares', () => {
    // CustomWrapperTests.fs "an unregistered renderer is the placeholder, not the OnError slot,
    // whatever its node declares"; SsrParityTests.fs "an unregistered renderer with an OnError slot
    // and a declared hash: still the placeholder". The unregistered check precedes any hash verdict.
    const html = render(
      gauge('u2', hash('declared', 'StrictReplay'), [], true),
      createCustomRendererRegistry(),
    );
    expect(insideNodeWrapper('u2', html).startsWith(placeholderGolden)).toBe(true);
    expect(html).not.toContain('u2-refused');
  });

  it('a strict hash refusal renders the server’s refusal element, and no body', () => {
    // CustomWrapperTests.fs "a strict hash refusal renders the server's refusal element";
    // SsrParityTests.fs "a strict mismatch: the shared refusal element, and no body".
    const invoked: string[] = [];
    const html = render(
      gauge('s1', hash('declared', 'StrictReplay'), []),
      gaugeRegistry(invoked, 'registered'),
    );
    expect(insideNodeWrapper('s1', html).startsWith(strictRefusalGolden)).toBe(true);
    expect(html).not.toContain('gauge-face');
    expect(invoked).toEqual([]);
  });

  it('a strict hash refusal with an OnError slot renders the slot, the client’s seam', () => {
    // CustomWrapperTests.fs "a strict hash refusal with an OnError slot renders the slot, the
    // client's seam" — the server emits the refusal element here; the client keeps the slot.
    const html = render(
      gauge('s2', hash('declared', 'StrictReplay'), [], true),
      gaugeRegistry([], 'registered'),
    );
    expect(insideNodeWrapper('s2', html).startsWith('<div id="s2-refused"')).toBe(true);
    expect(html).not.toContain('data-fuaran-custom-hash-mismatch');
  });
});

// ─── Phase 2916 — the refusal's reason, the sanitised class, the throw route ──

/** The open tag of the element a node's own wrapper holds first. */
const firstChildTag = (id: string, html: string): string => {
  const inside = insideNodeWrapper(id, html);
  return inside.slice(0, inside.indexOf('>') + 1);
};

describe('Custom markup parity — the refusal names its reason (reference Phase 2916)', () => {
  it('a mismatch under the shipped Enforced floor: the refusal names a mismatch, not StrictReplay', () => {
    // SsrParityTests.fs "a mismatch under the shipped Enforced floor: the refusal names a mismatch,
    // not StrictReplay"; CustomWrapperTests.fs "a mismatch under the shipped Enforced floor: the
    // refusal names a mismatch".
    const html = render(
      gauge('r1', hash('declared', 'AdvisoryWarning'), []),
      gaugeRegistry([], 'registered'),
    );
    expect(insideNodeWrapper('r1', html).startsWith(strictRefusalGolden)).toBe(true);
  });

  it('a hash the enforcing floor cannot verify: the refusal names it', () => {
    // SsrParityTests.fs and CustomWrapperTests.fs "a hash the enforcing floor cannot verify: the
    // refusal names it".
    const invoked: string[] = [];
    const html = render(
      gauge('r2', hash('declared', 'AdvisoryWarning'), []),
      gaugeRegistry(invoked),
    );
    expect(insideNodeWrapper('r2', html).startsWith(unverifiableRefusalGolden)).toBe(true);
    expect(invoked).toEqual([]);
  });
});

// Since Phase 2917 this host's sanitiser is the reference's rule (case and `_`
// kept, each other character `-`), so the reference goldens are copied as they
// are, and the placeholder is the corpus's.
describe('Custom markup parity — the per-component class is sanitised (reference Phase 2916)', () => {
  it.each(vectors.map((v) => [v.id, v] as const))(
    'the corpus vector %s: the wrapper opens with the kind class and holds the placeholder',
    (_, v) => {
      // SsrParityTests.fs / CustomWrapperTests.fs "an id needing sanitising: the placeholder's
      // class is sanitised, its attributes raw", now the corpus's `custom-placeholder/` family.
      const decoded = decodeNode(v.node);
      if (!decoded.ok)
        throw new Error(`${v.id} failed to decode: ${JSON.stringify(decoded.error)}`);
      const id = decoded.value.id;
      const html = render(decoded.value as Node<string>, createCustomRendererRegistry());
      const at = html.indexOf(`data-fuaran-node-id="${id}"`);
      const wrapperTag = html.slice(html.lastIndexOf('<', at), html.indexOf('>', at) + 1);
      const cls = /class="([^"]*)"/.exec(wrapperTag)?.[1] ?? '';
      expect(cls === v.kindClass || cls.startsWith(`${v.kindClass} `)).toBe(true);
      expect(insideNodeWrapper(id, html).startsWith(v.placeholder)).toBe(true);
    },
  );

  it('an id needing sanitising: the wrapper’s class is the sanitised fragment', () => {
    // SsrParityTests.fs "an id needing sanitising: the wrapper's class is the sanitised fragment";
    // CustomWrapperTests.fs "an id needing sanitising: the wrapper's class is sanitised".
    const html = render(
      gauge('f2', undefined, ['needle'], false, 'Gauge Face'),
      gaugeRegistry([], undefined, 'Gauge Face'),
    );
    expect(firstChildTag('f2', html)).toBe(
      '<div class="fuaran-custom-wrapper fuaran-custom-widgets-Gauge-Face" data-fuaran-exposed-node-ids="needle">',
    );
  });

  it('an id needing sanitising: the refusal’s class is the sanitised fragment, its text raw', () => {
    // SsrParityTests.fs "an id needing sanitising: the refusal's class is the sanitised fragment,
    // its text the raw ids"; CustomWrapperTests.fs "an id needing sanitising: the refusal's class
    // is sanitised, its text raw".
    const html = render(
      gauge('f3', hash('declared', 'StrictReplay'), [], false, 'Gauge Face'),
      gaugeRegistry([], 'registered', 'Gauge Face'),
    );
    expect(
      insideNodeWrapper('f3', html).startsWith(
        '<div class="fuaran-custom-hash-mismatch fuaran-custom-widgets-Gauge-Face" data-fuaran-custom-hash-mismatch="strict">[fuaran:custom widgets.Gauge Face — content-hash mismatch]</div>',
      ),
    ).toBe(true);
  });
});

// ─── The throw route (reference Phase 2041) ──────────────────────────────────
//
// The reference client sends a registered renderer's throw to its per-node
// guard: the enclosing `ErrorBoundary`'s fallback when one encloses the node,
// else the guard's failure element (`ElementPlan.renderFailure`, its text
// `RenderParity.renderFailureText`). This host's guard element is the one its
// `renderNode` emits for any kind that throws. Error boundaries do not run in a
// static render, so these cases mount.

/** A registry whose `widgets.gauge` throws when it renders. */
const throwingRegistry = () => {
  const registry = createCustomRendererRegistry();
  registerCustomRenderer(registry, 'widgets', 'gauge', () => {
    throw new Error('boom');
  });
  return registry;
};

const mount = async (tree: Node<string>): Promise<HTMLElement> => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <FuaranRenderer<string>
        tree={tree}
        runtime={{ registry: throwingRegistry(), warn: vi.fn() }}
      />,
    );
  });
  return container;
};

describe('Custom — a registered renderer that throws (reference Phase 2041)', () => {
  it('outside any ErrorBoundary: the per-node guard’s render-failure element', async () => {
    // RenderParity.fs `renderFailureText` — "[fuaran: render failed for '<id>' (<kind>) —
    // <message>]" — in the element `ElementPlan.renderFailure` plans (class `fuaran-node-fallback`,
    // `data-fuaran-render-failed="true"`); DomMountTests.fs "a mount that throws is reported and
    // shows the failure placeholder".
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const container = await mount(gauge('t1', undefined, []));
      const failure = container.querySelector('[data-fuaran-node-id="t1"] > .fuaran-node-fallback');
      expect(failure).not.toBeNull();
      expect(failure?.getAttribute('data-fuaran-render-failed')).toBe('true');
      expect(failure?.textContent).toBe(
        "[fuaran: render failed for 't1' (Custom.widgets.gauge) — boom]",
      );
      expect(container.querySelector('.fuaran-custom-placeholder')).toBeNull();
      expect(container.querySelector('.fuaran-custom-label')).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it('inside an ErrorBoundary: the boundary’s fallback, and no failure element', async () => {
    // DomMountTests.fs — inside an `ErrorBoundary`, a throwing renderer shows the fallback.
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const tree: Node<string> = {
        id: nodeId('eb'),
        kind: {
          kind: 'ErrorBoundary',
          spec: {
            child: gauge('t2', undefined, []),
            fallback: {
              id: nodeId('eb-fallback'),
              kind: {
                kind: 'Display',
                display: {
                  kind: 'Markdown',
                  spec: { citations: [], text: { kind: 'Literal', value: 'fallback shown' } },
                },
              },
              state: {},
              style: defaults.style,
            },
          },
        },
        state: {},
        style: defaults.style,
      };
      const container = await mount(tree);
      expect(container.querySelector('[data-fuaran-node-id="eb-fallback"]')).not.toBeNull();
      expect(container.querySelector('.fuaran-node-fallback')).toBeNull();
      expect(container.querySelector('.fuaran-custom-placeholder')).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });
});
