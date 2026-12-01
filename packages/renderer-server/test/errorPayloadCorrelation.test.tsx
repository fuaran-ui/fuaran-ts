// ============================================================================
//  A binding failure's `ErrorPayload` carries the same correlation id on the
//  server tier as on the client tier.
//
//  When a data-bound node's binding errors and the tree supplies `onError`, the
//  renderer builds the payload the slot receives. Phase 2929 moved the React
//  client onto the reference host's derivation: `deterministicCorrelationId`
//  seeded on the node id, for Metric / Progress / LabelValueRow / Grid / Chart /
//  Map. This tier counted instead (`s1`, `s2`, …), so a server-rendered fragment
//  carried an id the client would not give the same failure, and the same tree
//  rendered twice here carried different ids.
//
//  The expected ids are the ones the client's own test pins
//  (`packages/renderer/test/errorPayloadCorrelation.test.tsx`), taken there by
//  running the reference function; each case also compares against the client's
//  output for the same tree.
// ============================================================================

import { FuaranRenderer } from '@fuaran-ui/renderer';
import type { ErrorPayload, Node } from '@fuaran-ui/schema';
import { fuaran } from '@fuaran-ui/ui';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { renderToHtml } from '../src/index.js';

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

const server = (tree: Node<string>): string => renderToHtml(tree, { sources });
const client = (tree: Node<string>): string =>
  renderToStaticMarkup(<FuaranRenderer<string> tree={tree} sources={sources} />);

/** One case per site: the node and the reference id for its node-id seed. */
const cases: readonly {
  readonly site: string;
  readonly node: Node<string>;
  readonly id: string;
}[] = [
  {
    site: 'Metric',
    node: fuaran.metric({ id: 'metric-1', label: 'm', value: failing<number>() }),
    id: '7e3dd22f',
  },
  {
    site: 'Progress',
    node: fuaran.progress({ id: 'progress-1', fraction: failing<number>() }),
    id: '899cdac0',
  },
  {
    site: 'LabelValueRow',
    node: fuaran.labelValueRow({ id: 'lvr-1', label: 'l', value: failing<number>() }),
    id: 'e1d0d4f5',
  },
  {
    site: 'Grid',
    node: fuaran.dataGrid<unknown, string>({ id: 'grid-1', source: failing(), columns: [] }),
    id: '4f9f451f',
  },
  {
    site: 'Chart',
    node: fuaran.chart<string>({ id: 'chart-1', source: failing(), xField: 'x', yFields: ['y'] }),
    id: '06406e99',
  },
  {
    site: 'Map',
    node: fuaran.map<string>({ id: 'map-1', source: failing() }),
    id: '783cb9bf',
  },
];

describe("a binding failure payload carries the client's correlation id", () => {
  for (const c of cases) {
    it(`${c.site}: the server id equals the client id for the same tree`, () => {
      const serverSeen: ErrorPayload[] = [];
      const clientSeen: ErrorPayload[] = [];
      const html = server(withOnError(c.node, serverSeen));
      client(withOnError(c.node, clientSeen));
      expect(serverSeen.length).toBeGreaterThan(0);
      expect(clientSeen.length).toBeGreaterThan(0);
      for (const payload of serverSeen) {
        expect(payload.kind).toBe('BindingResolution');
        expect(payload.correlationId).toBe(c.id);
      }
      expect(clientSeen.map((p) => p.correlationId)).toContain(c.id);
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
    const a = server(tree(first));
    const b = server(tree(second));
    expect(b).toBe(a);
    expect(second.map((p) => p.correlationId)).toEqual(first.map((p) => p.correlationId));
    expect(new Set(first.map((p) => p.correlationId))).toEqual(new Set(cases.map((c) => c.id)));
  });
});
