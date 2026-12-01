// ============================================================================
//  Phase 2920 — a render failure reaches the host's telemetry sink.
//
//  The reference host records every render failure through
//  `IFuaranTelemetrySink.RecordRenderFailure` (its `emitRenderFailureWithContext`):
//  the node id, the kind name, the message, the seam that caught it and the
//  correlation id `RenderParity.renderFailureCorrelationId nodeId kindName`.
//  This host records through the `telemetrySink` a host hands
//  `<FuaranRenderer>`, on each of its three routes:
//
//    1. the per-node guard in `renderNode` (`per-node-guard`);
//    2. an `ErrorBoundary` node catching its child (`error-boundary`), recorded
//       against the boundary's own id and kind, as the reference host does;
//    3. a registered Custom renderer that throws outside any boundary, which
//       shows the guard's element and so records as the guard (`per-node-guard`).
//
//  Each route records ONCE per failure shown, under StrictMode's double render
//  and double effect too, and a re-render of the same failure records nothing.
//  No sink, or a sink written before the member, records nothing and changes
//  nothing on the page; a sink that throws does not break the render.
// ============================================================================

import {
  InMemoryTelemetrySink,
  type FuaranTelemetrySink,
  type RenderFailureTelemetry,
} from '@fuaran-ui/telemetry';
import type { Node } from '@fuaran-ui/schema';
import { defaults, nodeId } from '@fuaran-ui/schema';
import { fuaran } from '@fuaran-ui/ui';
import { act, StrictMode, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { deterministicCorrelationId } from '../src/render/core.js';
import {
  createCustomRendererRegistry,
  FuaranRenderer,
  registerCustomRenderer,
} from '../src/index.js';

// ─── Trees ───────────────────────────────────────────────────────────────────

const node = (id: string, kind: unknown): Node<string> => ({
  id: nodeId(id),
  kind: kind as Node<string>['kind'],
  state: {},
  style: defaults.style,
});

/** A Markdown node with no spec: its kind throws while `renderNode` renders it. */
const throwingMarkdown = (id: string): Node<string> =>
  node(id, { kind: 'Display', display: { kind: 'Markdown', spec: null } });

const text = (id: string, value: string): Node<string> => fuaran.markdown<string>(id, value);

const stack = (id: string, children: Node<string>[]): Node<string> =>
  fuaran.stack<string>({ id, children });

const boundary = (id: string, child: Node<string>, fallback: Node<string>): Node<string> =>
  node(id, { kind: 'ErrorBoundary', spec: { child, fallback } });

const custom = (id: string): Node<string> =>
  node(id, {
    kind: 'Custom',
    moduleId: 'widgets',
    componentId: 'gauge',
    props: {},
    exposedNodeIds: [],
  });

const throwingRegistry = () => {
  const registry = createCustomRendererRegistry();
  registerCustomRenderer(registry, 'widgets', 'gauge', () => {
    throw new Error('gauge exploded');
  });
  return registry;
};

// ─── Mounting ────────────────────────────────────────────────────────────────

let mounted: { root: ReturnType<typeof createRoot>; container: HTMLElement }[] = [];
let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  // React logs a caught render error; the failure is the subject, not noise.
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(async () => {
  for (const { root, container } of mounted) {
    await act(async () => root.unmount());
    container.remove();
  }
  mounted = [];
  consoleError.mockRestore();
});

const mount = async (element: ReactElement) => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ root, container });
  await act(async () => root.render(element));
  return {
    container,
    rerender: async (next: ReactElement) => act(async () => root.render(next)),
  };
};

const shownCorrelations = (container: HTMLElement): string[] =>
  Array.from(container.querySelectorAll('[data-fuaran-render-correlation]'), (el) =>
    el.getAttribute('data-fuaran-render-correlation'),
  ).filter((v): v is string => v !== null);

const withoutTimestamp = (r: RenderFailureTelemetry) => {
  const { timestamp: _t, ...rest } = r;
  return rest;
};

// ─── Route 1 — the per-node guard ────────────────────────────────────────────

describe('the per-node guard records the failure it shows', () => {
  it('one record, carrying the id the failure element shows', async () => {
    const sink = new InMemoryTelemetrySink();
    const { container } = await mount(
      <FuaranRenderer<string> tree={throwingMarkdown('bad')} telemetrySink={sink} />,
    );

    expect(sink.renderFailureRecords).toHaveLength(1);
    const [record] = sink.renderFailureRecords;
    expect(withoutTimestamp(record!)).toEqual({
      nodeId: 'bad',
      nodeKindName: 'Display.Markdown',
      errorMessage: expect.any(String),
      caughtBy: 'per-node-guard',
      // `renderFailureCorrelationId "bad" "Display.Markdown"` (Phase 2919's vector).
      correlationId: 'aa51be7d',
    });
    expect(shownCorrelations(container)).toEqual([record!.correlationId]);
    expect(container.textContent).toContain(record!.errorMessage);
    expect(Number.isNaN(Date.parse(record!.timestamp))).toBe(false);
    // No session identity on this host: omitted, never fabricated.
    expect('promptId' in record!).toBe(false);
    expect('userId' in record!).toBe(false);
  });

  it('records once under StrictMode, and not again when the same failure re-renders', async () => {
    const sink = new InMemoryTelemetrySink();
    const tree = stack('root', [throwingMarkdown('bad'), text('ok', 'fine')]);
    const { rerender } = await mount(
      <StrictMode>
        <FuaranRenderer<string> tree={tree} telemetrySink={sink} sources={{ state: { a: 1 } }} />
      </StrictMode>,
    );
    expect(sink.renderFailureRecords).toHaveLength(1);

    await rerender(
      <StrictMode>
        <FuaranRenderer<string> tree={tree} telemetrySink={sink} sources={{ state: { a: 2 } }} />
      </StrictMode>,
    );
    expect(sink.renderFailureRecords).toHaveLength(1);
  });

  it('two failing nodes are two records, each with its own id', async () => {
    const sink = new InMemoryTelemetrySink();
    await mount(
      <FuaranRenderer<string>
        tree={stack('root', [throwingMarkdown('a'), throwingMarkdown('b')])}
        telemetrySink={sink}
      />,
    );

    expect(sink.renderFailureRecords.map((r) => [r.nodeId, r.correlationId])).toEqual([
      ['a', deterministicCorrelationId('a|Display.Markdown')],
      ['b', deterministicCorrelationId('b|Display.Markdown')],
    ]);
  });
});

// ─── Route 2 — the ErrorBoundary kind ────────────────────────────────────────

describe('an ErrorBoundary records the failure it caught', () => {
  it('one record against the boundary, caughtBy error-boundary', async () => {
    const sink = new InMemoryTelemetrySink();
    const { container } = await mount(
      <StrictMode>
        <FuaranRenderer<string>
          tree={boundary('eb', throwingMarkdown('inner'), text('fb', 'fallback shown'))}
          telemetrySink={sink}
        />
      </StrictMode>,
    );

    expect(container.textContent).toContain('fallback shown');
    expect(sink.renderFailureRecords.map(withoutTimestamp)).toEqual([
      {
        nodeId: 'eb',
        nodeKindName: 'ErrorBoundary',
        errorMessage: expect.any(String),
        caughtBy: 'error-boundary',
        correlationId: deterministicCorrelationId('eb|ErrorBoundary'),
      },
    ]);
    // The guard is suspended under the boundary: the child's throw is not
    // recorded a second time as a per-node failure.
    expect(sink.renderFailureRecords.every((r) => r.caughtBy === 'error-boundary')).toBe(true);
  });

  it('a throwing Custom renderer inside a boundary is recorded once, by the boundary', async () => {
    const sink = new InMemoryTelemetrySink();
    await mount(
      <StrictMode>
        <FuaranRenderer<string>
          tree={boundary('eb', custom('c1'), text('fb', 'fallback shown'))}
          runtime={{ registry: throwingRegistry(), warn: vi.fn() }}
          telemetrySink={sink}
        />
      </StrictMode>,
    );

    expect(sink.renderFailureRecords.map((r) => [r.nodeId, r.caughtBy, r.errorMessage])).toEqual([
      ['eb', 'error-boundary', 'gauge exploded'],
    ]);
  });
});

// ─── Route 3 — a registered Custom renderer that throws ──────────────────────

describe('a throwing Custom renderer records through the guard it shows', () => {
  it('one record, carrying the id the failure element shows', async () => {
    const sink = new InMemoryTelemetrySink();
    const { container } = await mount(
      <StrictMode>
        <FuaranRenderer<string>
          tree={custom('t1')}
          runtime={{ registry: throwingRegistry(), warn: vi.fn() }}
          telemetrySink={sink}
        />
      </StrictMode>,
    );

    expect(sink.renderFailureRecords.map(withoutTimestamp)).toEqual([
      {
        nodeId: 't1',
        nodeKindName: 'Custom.widgets.gauge',
        errorMessage: 'gauge exploded',
        caughtBy: 'per-node-guard',
        // `renderFailureCorrelationId "t1" "Custom.widgets.gauge"` (Phase 2919's vector).
        correlationId: 'bc8609c3',
      },
    ]);
    expect(shownCorrelations(container)).toEqual(['bc8609c3']);
  });
});

// ─── No sink, an old sink, a throwing sink ───────────────────────────────────

const everyRoute = (): Node<string> =>
  stack('root', [
    throwingMarkdown('bad'),
    boundary('eb', throwingMarkdown('inner'), text('fb', 'fallback shown')),
    custom('t1'),
    text('ok', 'still here'),
  ]);

const markupWith = async (telemetrySink?: FuaranTelemetrySink): Promise<string> => {
  const { container } = await mount(
    <FuaranRenderer<string>
      tree={everyRoute()}
      runtime={{ registry: throwingRegistry(), warn: vi.fn() }}
      {...(telemetrySink !== undefined ? { telemetrySink } : {})}
    />,
  );
  return container.innerHTML;
};

describe('the page does not depend on the sink', () => {
  it('no sink: nothing recorded, and the page is the page a recording sink sees', async () => {
    const sink = new InMemoryTelemetrySink();
    const recorded = await markupWith(sink);
    const unrecorded = await markupWith();

    expect(sink.renderFailureRecords).toHaveLength(3);
    expect(unrecorded).toBe(recorded);
    expect(unrecorded).toContain('still here');
  });

  it('a sink written before the member compiles, records nothing, and changes nothing', async () => {
    const recordDeny = vi.fn();
    // The pre-2920 shape: this assignment is the compile check.
    const old: FuaranTelemetrySink = { recordDeny };

    const page = await markupWith(old);

    expect(recordDeny).not.toHaveBeenCalled();
    expect(page).toBe(await markupWith());
  });

  it('a sink that throws does not break the render', async () => {
    const recordRenderFailure = vi.fn(() => {
      throw new Error('sink exploded');
    });
    const throwing: FuaranTelemetrySink = { recordDeny: vi.fn(), recordRenderFailure };

    const page = await markupWith(throwing);

    expect(recordRenderFailure).toHaveBeenCalledTimes(3);
    expect(page).toBe(await markupWith());
  });
});
