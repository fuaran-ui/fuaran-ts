// ============================================================================
//  Phase 2929 — a binding failure's `ErrorPayload` carries the reference
//  host's correlation id.
//
//  When a data-bound node's binding errors and the tree supplies `onError`, the
//  renderer builds the payload the slot receives. The reference host derives
//  that payload's `correlationId` with `Ids.deterministicCorrelationId` over a
//  seed: the node id for Metric / Progress / LabelValueRow / Grid / Chart / Map
//  (`ElementPlan.DisplayPlan.stateSlot` and `VisPlan`'s `stateSlot`, and the
//  client grid's own arm), and `nodeId + "|custom-hash"` for a refused Custom
//  node. This host counted instead (`c1`, `d2`, `v3`, …), so the same tree
//  rendered twice carried different ids, and neither matched the reference.
//
//  Every expected value below was taken by RUNNING the reference function: a
//  copy of fuaran-dotnet's `src/Fuaran.UI.Renderer.Core/Ids.fs` (its
//  `deterministicCorrelationId`) loaded into `dotnet fsi` and applied to each
//  seed. The same run gave "a" => e40c292c, the reference suite's pinned vector.
// ============================================================================

import type { ContentHash, ErrorPayload, Node } from '@fuaran-ui/schema';
import { defaults, nodeId } from '@fuaran-ui/schema';
import { fuaran } from '@fuaran-ui/ui';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import {
  createCustomRendererRegistry,
  FuaranRenderer,
  registerCustomRenderer,
} from '../src/index.js';

/** A query binding whose accessor throws: it resolves `Errored` under `sources` below. */
const failing = <T,>(): { kind: 'Query'; name: string; accessor: (raw: unknown) => T } => ({
  kind: 'Query',
  name: 'q',
  accessor: () => {
    throw new Error('boom');
  },
});
const sources = { queryResults: { q: 1 } };

/** The node with an `onError` slot that records each payload and renders its id. */
const withOnError = (node: Node<string>, seen: ErrorPayload[]): Node<string> => ({
  ...node,
  state: {
    onError: (payload) => {
      seen.push(payload);
      return fuaran.heading({ id: `${node.id}-error`, text: `ERR ${payload.correlationId}` });
    },
  },
});

const render = (tree: Node<string>, runtime = {}): string =>
  renderToStaticMarkup(<FuaranRenderer<string> tree={tree} sources={sources} runtime={runtime} />);

const hash = (h: string): ContentHash => ({
  algorithm: 'sha256',
  hash: h,
  strictness: 'StrictReplay',
});

const customNode: Node<string> = {
  id: nodeId('custom-1'),
  kind: {
    kind: 'Custom',
    moduleId: 'charts',
    componentId: 'sparkline',
    props: {},
    contentHash: hash('aaa'),
    exposedNodeIds: [],
  },
  state: {},
  style: defaults.style,
};

const customRuntime = () => {
  const registry = createCustomRendererRegistry();
  registerCustomRenderer(registry, 'charts', 'sparkline', () => <span />, hash('bbb'));
  return { registry, warn: vi.fn() };
};

/** One case per site: the node, the reference seed, and the reference id for that seed. */
const cases: readonly {
  readonly site: string;
  readonly node: Node<string>;
  readonly seed: string;
  readonly id: string;
  readonly runtime?: () => object;
}[] = [
  {
    // Display.tsx renderMetric <- Render.fs `NodeKind.Metric` (stateSlot parentNodeId) -> ElementPlan.fs DisplayPlan.stateSlot.
    site: 'Metric',
    node: fuaran.metric({ id: 'metric-1', label: 'm', value: failing<number>() }),
    seed: 'metric-1',
    id: '7e3dd22f',
  },
  {
    // Display.tsx renderProgress <- Render.fs `NodeKind.Progress` (stateSlot parentNodeId).
    site: 'Progress',
    node: fuaran.progress({ id: 'progress-1', fraction: failing<number>() }),
    seed: 'progress-1',
    id: '899cdac0',
  },
  {
    // Display.tsx renderLabelValueRow <- Render.fs `NodeKind.LabelValueRow` (stateSlot parentNodeId).
    site: 'LabelValueRow',
    node: fuaran.labelValueRow({ id: 'lvr-1', label: 'l', value: failing<number>() }),
    seed: 'lvr-1',
    id: 'e1d0d4f5',
  },
  {
    // Visualisation.tsx renderGrid <- Render.fs grid fallback arm (`correlationId parentNodeId`).
    site: 'Grid',
    node: fuaran.dataGrid<unknown, string>({ id: 'grid-1', source: failing(), columns: [] }),
    seed: 'grid-1',
    id: '4f9f451f',
  },
  {
    // Visualisation.tsx renderChart <- ElementPlan.fs VisPlan.chart (stateSlot pc, pc.NodeId = the node id).
    site: 'Chart',
    node: fuaran.chart<string>({ id: 'chart-1', source: failing(), xField: 'x', yFields: ['y'] }),
    seed: 'chart-1',
    id: '06406e99',
  },
  {
    // Visualisation.tsx renderMap <- ElementPlan.fs VisPlan.map (stateSlot pc, pc.NodeId = the node id).
    site: 'Map',
    node: fuaran.map<string>({ id: 'map-1', source: failing() }),
    seed: 'map-1',
    id: '783cb9bf',
  },
  {
    // Custom.tsx refuse <- Render.fs `refuse` (`correlationId (parentNodeId + "|custom-hash")`).
    site: 'Custom (strict hash refusal)',
    node: customNode,
    seed: 'custom-1|custom-hash',
    id: 'cfc80da2',
    runtime: customRuntime,
  },
];

describe('a binding failure payload carries the reference correlation id (Phase 2929)', () => {
  for (const c of cases) {
    it(`${c.site}: the id is deterministicCorrelationId("${c.seed}")`, () => {
      const seen: ErrorPayload[] = [];
      const html = render(withOnError(c.node, seen), c.runtime?.());
      expect(seen.length).toBeGreaterThan(0);
      for (const payload of seen) {
        expect(payload.kind).toBe('BindingResolution');
        expect(payload.correlationId).toBe(c.id);
      }
      expect(html).toContain(`ERR ${c.id}`);
    });
  }

  it('the same tree rendered twice gives the same ids', () => {
    const tree = (seen: ErrorPayload[]): Node<string> =>
      fuaran.stack<string>({
        id: 'root',
        children: cases.map((c) => withOnError(c.node, seen)),
      });
    const first: ErrorPayload[] = [];
    const second: ErrorPayload[] = [];
    const runtime = customRuntime();
    const a = render(tree(first), runtime);
    const b = render(tree(second), runtime);
    expect(b).toBe(a);
    expect(second.map((p) => p.correlationId)).toEqual(first.map((p) => p.correlationId));
    expect(new Set(first.map((p) => p.correlationId))).toEqual(new Set(cases.map((c) => c.id)));
  });
});
