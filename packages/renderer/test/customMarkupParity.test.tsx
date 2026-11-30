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
//  Every expected value below is copied from the reference host's own tests,
//  never derived here: the server goldens in `SsrParityTests.fs` and the client
//  goldens in `tests/fable-render/CustomWrapperTests.fs`. Each case names the
//  reference test it mirrors.
// ============================================================================

import type { ContentHash, HashStrictness, Node } from '@fuaran-ui/schema';
import { defaults, nodeId } from '@fuaran-ui/schema';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import {
  createCustomRendererRegistry,
  FuaranRenderer,
  registerCustomRenderer,
} from '../src/index.js';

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

/** `SsrParityTests.fs` — `placeholderGolden` (Phase 2897). */
const placeholderGolden =
  '<div class="fuaran-kind-custom-placeholder fuaran-custom-widgets-gauge" data-fuaran-custom-module="widgets" data-fuaran-custom-component="gauge">[fuaran:custom widgets.gauge]</div>';

/** `SsrParityTests.fs` — `strictRefusalGolden` (Phase 2897). */
const strictRefusalGolden =
  '<div class="fuaran-custom-hash-mismatch fuaran-custom-widgets-gauge" data-fuaran-custom-hash-mismatch="strict">[fuaran:custom widgets.gauge — content-hash mismatch (StrictReplay)]</div>';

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
): Node<string> => ({
  id: nodeId(id),
  kind: {
    kind: 'Custom',
    moduleId: 'widgets',
    componentId: 'gauge',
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
const gaugeRegistry = (invoked: string[], registeredHash?: string) => {
  const registry = createCustomRendererRegistry();
  registerCustomRenderer(
    registry,
    'widgets',
    'gauge',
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
