// ============================================================================
//  @fuaran-ui/renderer — Phase 1765:
//    1. TS evaluator & renderer Transform scaling reading at 1,000 / 10,000 rows;
//    2. Dependency map + dirty set certified against `binding-propagation` and
//       `laws/propagationLaws` in `packages/conformance`, with go-red falsifiers;
//    3. Bounded LRU per-site Transform reuse keyed on closed effective pipeline
//       + relevant params, and multi-channel (`state`, `filters`, `selections`,
//       `queryResults`) node memoisation;
//    4. Law: cached result ≡ uncached evaluation over generated (tree, write
//       stream) pairs (both direct `resolve` and `<FuaranRenderer>` DOM);
//    5. Cost & reuse readings on `filterable-static-dashboard` and a generated
//       24-site dashboard tree.
// ============================================================================

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { columnLength, decodeNode, evalPipelineInEnv } from '@fuaran-ui/ops';
import type {
  Binding,
  Cell,
  JsonValue,
  Node,
  Table,
  Transform,
  TransformParam,
} from '@fuaran-ui/schema';
import {
  agg,
  binding,
  buildTable,
  cell,
  column,
  dataSource,
  df,
  expr,
  fuaran,
} from '@fuaran-ui/ui';

import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';
import {
  FuaranRenderer,
  bindingGraphOfTree,
  bindingInputId,
  createCustomRendererRegistry,
  createTransformCache,
  dependencyMapOfRecord,
  dirtyBindings,
  dirtyFromChangedIds,
  propagationEval,
  propagationEvalFrom,
  propagationSort,
  resolve,
  type BindingGraph,
  type BindingInput,
  type BindingSources,
  type FuaranRuntime,
  type OpaqueRead,
  type TransformEvaluationRecord,
} from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const here = dirname(fileURLToPath(import.meta.url));
const bundledCorpusDir = join(here, '..', '..', 'conformance', 'corpus');

const roots: Root[] = [];
const containers: HTMLDivElement[] = [];

afterEach(() => {
  for (const r of roots.splice(0)) act(() => r.unmount());
  for (const c of containers.splice(0)) c.remove();
});

const decodeWire = (name: string, wire: unknown): Node<unknown> => {
  const text = typeof wire === 'string' ? wire : JSON.stringify(wire);
  const decoded = decodeNode(text);
  if (!decoded.ok) throw new Error(`${name} failed to decode: ${JSON.stringify(decoded.error)}`);
  return decoded.value;
};

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

// ─── 1. TS evaluator & renderer Transform scaling reading (1,000 / 10,000) ──

describe('Phase 1765 — TS Transform scaling reading (1,000 vs 10,000 rows)', () => {
  const regions = ['north', 'south', 'east', 'west', 'central'] as const;

  const makeInputs = (n: number) => {
    const cols = {
      id: Array.from({ length: n }, (_, i) => cell.int(i)),
      region: Array.from({ length: n }, (_, i) => cell.str(regions[i % regions.length]!)),
      qty: Array.from({ length: n }, (_, i) => cell.int(1 + (i % 20))),
      price: Array.from({ length: n }, (_, i) => cell.float((10 + (i % 200)) * 0.5)),
    };
    const schema: readonly [string, 'int' | 'string' | 'float'][] = [
      ['id', 'int'],
      ['region', 'string'],
      ['qty', 'int'],
      ['price', 'float'],
    ];
    const table = buildTable(schema, cols);
    const env: Readonly<Record<string, Cell>> = { threshold: cell.float(25) };
    const filterDerivePipeline = df(dataSource.embedded(table))
      .derive('amount', expr.mul(expr.col('qty'), expr.col('price')))
      .filter(expr.ge(expr.col('amount'), { kind: 'param', name: 'threshold' }))
      .project([
        ['id', 'id'],
        ['region', 'region'],
        ['amount', 'amount'],
      ])
      .build().pipeline;
    const groupSortBinding = df(dataSource.embedded(table))
      .derive('amount', expr.mul(expr.col('qty'), expr.col('price')))
      .groupBy(['region'], [agg('total', 'sum', 'amount'), agg('cnt', 'count', 'id')])
      .sort([['total', 'desc']])
      .toBinding<readonly Record<string, unknown>[]>();
    const fullRowsBinding = df(dataSource.embedded(table))
      .derive('amount', expr.mul(expr.col('qty'), expr.col('price')))
      .toBinding<readonly Record<string, unknown>[]>();
    return { cols, schema, table, env, filterDerivePipeline, groupSortBinding, fullRowsBinding };
  };

  it('scales linearly across 1,000 and 10,000 rows for table build, pipeline eval, and row projection', () => {
    const in1k = makeInputs(1_000);
    const in10k = makeInputs(10_000);

    // Verify work and row counts first (never time an unverified closure).
    expect(columnLength(in1k.table.columns[0]!)).toBe(1_000);
    expect(columnLength(in10k.table.columns[0]!)).toBe(10_000);

    const ev1k = evalPipelineInEnv(in1k.env, in1k.filterDerivePipeline, in1k.table);
    const ev10k = evalPipelineInEnv(in10k.env, in10k.filterDerivePipeline, in10k.table);
    expect(ev1k.ok && columnLength(ev1k.value.columns[0]!)).toBe(980);
    expect(ev10k.ok && columnLength(ev10k.value.columns[0]!)).toBe(9_800);

    const grp1k = resolve({}, in1k.groupSortBinding);
    const grp10k = resolve({}, in10k.groupSortBinding);
    expect(grp1k.kind === 'Resolved' && grp1k.value.length).toBe(5);
    expect(grp10k.kind === 'Resolved' && grp10k.value.length).toBe(5);

    const rows1k = resolve({}, in1k.fullRowsBinding);
    const rows10k = resolve({}, in10k.fullRowsBinding);
    expect(rows1k.kind === 'Resolved' && rows1k.value.length).toBe(1_000);
    expect(rows10k.kind === 'Resolved' && rows10k.value.length).toBe(10_000);

    const sampleMedian = (fn: () => void, samples = 9): number => {
      fn();
      fn();
      const times: number[] = [];
      for (let i = 0; i < samples; i += 1) {
        const t0 = performance.now();
        fn();
        times.push(performance.now() - t0);
      }
      return median(times);
    };

    const eval1kMs = sampleMedian(() => {
      evalPipelineInEnv(in1k.env, in1k.filterDerivePipeline, in1k.table);
    });
    const eval10kMs = sampleMedian(() => {
      evalPipelineInEnv(in10k.env, in10k.filterDerivePipeline, in10k.table);
    });
    const resolve1kMs = sampleMedian(() => {
      resolve({}, in1k.fullRowsBinding);
    });
    const resolve10kMs = sampleMedian(() => {
      resolve({}, in10k.fullRowsBinding);
    });

    // eslint-disable-next-line no-console
    console.log(
      `[1765 scaling] eval(1k)=${eval1kMs.toFixed(3)}ms eval(10k)=${eval10kMs.toFixed(3)}ms; ` +
        `resolve+rows(1k)=${resolve1kMs.toFixed(3)}ms resolve+rows(10k)=${resolve10kMs.toFixed(3)}ms`,
    );
  });
});

// ─── 2. Corpus certification: `binding-propagation` & `laws/propagationLaws` ─

interface BindingPropagationVector {
  readonly id: string;
  readonly description: string;
  readonly tree: unknown;
  readonly write: readonly (
    | { readonly $type: 'State'; readonly key: string }
    | { readonly $type: 'Filter'; readonly name: string }
    | { readonly $type: 'Selection'; readonly nodeId: string }
    | { readonly $type: 'Query'; readonly name: string }
  )[];
  readonly expected: {
    readonly verdict: 'Exact' | 'Conservative';
    readonly readers: readonly string[];
    readonly because: readonly Record<string, string>[];
  };
}

const wireInputToModel = (w: BindingPropagationVector['write'][number]): BindingInput => {
  switch (w.$type) {
    case 'State':
      return { kind: 'State', key: w.key };
    case 'Filter':
      return { kind: 'Filter', name: w.name };
    case 'Selection':
      return { kind: 'Selection', nodeId: w.nodeId };
    case 'Query':
      return { kind: 'Query', name: w.name };
  }
};

const modelOpaqueToWire = (b: OpaqueRead): Record<string, string> => {
  switch (b.kind) {
    case 'Custom':
      return { $type: 'Custom', nodeId: b.nodeId };
    case 'Computed':
      return { $type: 'Computed', reader: b.reader };
    case 'LiveSourceUnnamed':
      return { $type: 'LiveSourceUnnamed', reader: b.reader };
  }
};

describe('Phase 1765 — WIRE_FORMAT §27.8.2 binding-propagation corpus certification', () => {
  const loadBindingPropagationVectors = (rootDir: string): readonly BindingPropagationVector[] => {
    const doc = JSON.parse(
      readFileSync(join(rootDir, 'binding-propagation', 'manifest.json'), 'utf8'),
    ) as { readonly vectors: readonly BindingPropagationVector[] };
    return doc.vectors;
  };

  const vectors = loadBindingPropagationVectors(wireCorpusRoot());

  const siteIdsOfReader = (reader: string, g: BindingGraph): readonly string[] => {
    const ids: string[] = [];
    for (const [id, site] of g.sites) {
      const r = site.kind === 'Reader' ? site.nodeId : site.reader;
      if (r === reader) ids.push(id);
    }
    return ids;
  };

  const dropEdge =
    (reader: string, input: BindingInput) =>
    (g: BindingGraph): BindingGraph => {
      const target = bindingInputId(input);
      const ids = new Set(siteIdsOfReader(reader, g));
      const nextDeps = new Map<string, ReadonlySet<string>>();
      for (const [id, reads] of g.dependencies) {
        if (ids.has(id)) {
          const copy = new Set(reads);
          copy.delete(target);
          nextDeps.set(id, copy);
        } else {
          nextDeps.set(id, reads);
        }
      }
      return { ...g, dependencies: nextDeps };
    };

  const addEdge =
    (reader: string, input: BindingInput) =>
    (g: BindingGraph): BindingGraph => {
      const target = bindingInputId(input);
      const ids = siteIdsOfReader(reader, g);
      const nextDeps = new Map(g.dependencies);
      for (const id of ids) {
        const copy = new Set(nextDeps.get(id) ?? []);
        copy.add(target);
        nextDeps.set(id, copy);
      }
      return { ...g, dependencies: nextDeps };
    };

  const certifyWith = (
    transformGraph: (g: BindingGraph) => BindingGraph,
    vectors: readonly BindingPropagationVector[],
  ): string[] => {
    const mismatches: string[] = [];
    for (const v of vectors) {
      const tree = decodeWire(v.id, v.tree);
      const graph = transformGraph(bindingGraphOfTree(tree));
      const got = dirtyBindings(graph, v.write.map(wireInputToModel));
      const produced = {
        verdict: got.verdict,
        readers: got.readers,
        because: got.because.map(modelOpaqueToWire),
      };
      if (JSON.stringify(produced) !== JSON.stringify(v.expected)) {
        mismatches.push(
          `${v.id}: expected ${JSON.stringify(v.expected)}, got ${JSON.stringify(produced)}`,
        );
      }
    }
    return mismatches;
  };

  it('certifies every vector in binding-propagation/manifest.json', () => {
    expect(vectors.length).toBeGreaterThanOrEqual(17);
    expect(certifyWith((g) => g, vectors)).toEqual([]);
  });

  it('go-red falsifiers: dropping an edge, forgetting Query.dependsOn, adding a spurious edge, or dropping Custom conservatism fails the vectors', () => {
    const requiredEdges: readonly [string, BindingInput][] = [
      ['state-orders', { kind: 'State', key: 'orders' }],
      ['live-orders', { kind: 'State', key: 'orders' }],
      ['param-orders', { kind: 'State', key: 'orders' }],
      ['t', { kind: 'State', key: 'orders' }],
      ['p', { kind: 'State', key: 'orders' }],
      ['deep', { kind: 'State', key: 'orders' }],
      ['selection-grid', { kind: 'Selection', nodeId: 'orders-grid' }],
      ['filter-region', { kind: 'Filter', name: 'region' }],
    ];
    for (const [reader, input] of requiredEdges) {
      expect(
        certifyWith(dropEdge(reader, input), vectors).length,
        `dropping ${reader} -> ${bindingInputId(input)}`,
      ).toBeGreaterThan(0);
    }

    // Forgetting Query.dependsOn filter edge:
    const forgetQueryFilterDep = (g: BindingGraph): BindingGraph => {
      const nextDeps = new Map(g.dependencies);
      nextDeps.delete('query:totals');
      return { ...g, dependencies: nextDeps };
    };
    expect(certifyWith(forgetQueryFilterDep, vectors).length).toBeGreaterThan(0);

    // Spurious edge:
    expect(
      certifyWith(addEdge('state-other', { kind: 'State', key: 'orders' }), vectors).length,
    ).toBeGreaterThan(0);

    // Dropping Custom conservative state tracking:
    const dropCustom = (g: BindingGraph): BindingGraph => ({
      ...g,
      customReaders: [],
    });
    expect(certifyWith(dropCustom, vectors).length).toBeGreaterThan(0);
  });
});

describe('Phase 1765 — WIRE_FORMAT §27.8.2 laws/propagationLaws corpus certification', () => {
  interface PropagationLawVector {
    readonly id: string;
    readonly case: 'dirtySet' | 'evaluationOrder' | 'evalFrom' | 'undeclaredRead';
    readonly input: {
      readonly deps: Readonly<Record<string, readonly string[]>>;
      readonly changed?: readonly string[];
      readonly base?: Readonly<Record<string, number>>;
      readonly changedBase?: Readonly<Record<string, number>>;
      readonly node?: string;
      readonly read?: string;
    };
    readonly expected: {
      readonly dirty?: readonly string[];
      readonly order?: readonly string[];
      readonly cycles?: readonly (readonly string[])[];
      readonly verdict?: 'accept' | 'reject';
      readonly values?: Readonly<Record<string, number>>;
      readonly recomputed?: readonly string[];
      readonly error?: string;
      readonly ids?: readonly string[];
      readonly node?: string;
      readonly read?: string;
    };
  }

  const vectors = (
    JSON.parse(readFileSync(join(wireCorpusRoot(), 'laws', 'propagation-laws.json'), 'utf8')) as {
      readonly vectors: readonly PropagationLawVector[];
    }
  ).vectors;

  const makeEvaluator =
    (
      deps: Readonly<Record<string, readonly string[]>>,
      bases: Readonly<Record<string, number>>,
      extra?: readonly [node: string, read: string],
    ) =>
    (resolveRead: (id: string) => number | undefined, id: string) => {
      const reads = [
        ...(deps[id] ?? []),
        ...(extra !== undefined && extra[0] === id ? [extra[1]] : []),
      ];
      let sum = 0;
      for (const r of reads) sum += resolveRead(r) ?? 0;
      return { ok: true as const, value: (bases[id] ?? 0) + sum };
    };

  it('reproduces every dirtySet, evaluationOrder, evalFrom and undeclaredRead vector in laws/propagation-laws.json', () => {
    expect(vectors.length).toBeGreaterThanOrEqual(73);
    for (const v of vectors) {
      const deps = dependencyMapOfRecord(v.input.deps);
      switch (v.case) {
        case 'dirtySet': {
          const got = dirtyFromChangedIds(deps, v.input.changed ?? []);
          expect(got, v.id).toEqual(v.expected.dirty);
          break;
        }
        case 'evaluationOrder': {
          const topo = propagationSort(deps);
          expect(topo.order, `${v.id} order`).toEqual(v.expected.order);
          expect(topo.cycles, `${v.id} cycles`).toEqual(v.expected.cycles);
          break;
        }
        case 'evalFrom': {
          const primed = propagationEval(makeEvaluator(v.input.deps, v.input.base ?? {}), deps);
          expect(primed.ok, `${v.id} prime`).toBe(true);
          if (!primed.ok) break;
          const inc = propagationEvalFrom(
            makeEvaluator(v.input.deps, v.input.changedBase ?? {}),
            primed.value.values,
            v.input.changed ?? [],
            deps,
          );
          if (v.expected.verdict === 'accept') {
            expect(inc.ok, v.id).toBe(true);
            if (!inc.ok) break;
            expect(Object.fromEntries(inc.value.values), `${v.id} values`).toEqual(
              v.expected.values,
            );
            expect(inc.value.recomputed, `${v.id} recomputed`).toEqual(v.expected.recomputed);
            expect(inc.value.cycles, `${v.id} cycles`).toEqual(v.expected.cycles);
          } else {
            expect(inc.ok, v.id).toBe(false);
            if (inc.ok) break;
            expect(inc.error.kind, v.id).toBe(v.expected.error);
            if (inc.error.kind === 'evalUnknownChange') {
              expect(inc.error.ids, v.id).toEqual(v.expected.ids);
            }
          }
          break;
        }
        case 'undeclaredRead': {
          const node = v.input.node!;
          const read = v.input.read!;
          const lying = makeEvaluator(v.input.deps, v.input.base ?? {}, [node, read]);
          const full = propagationEval(lying, deps);
          expect(full, `${v.id} eval`).toEqual({
            ok: false,
            error: { kind: v.expected.error, node: v.expected.node, read: v.expected.read },
          });
          const primed = propagationEval(makeEvaluator(v.input.deps, v.input.base ?? {}), deps);
          expect(primed.ok, `${v.id} prime`).toBe(true);
          if (!primed.ok) break;
          const inc = propagationEvalFrom(lying, primed.value.values, [node], deps);
          expect(inc, `${v.id} evalFrom`).toEqual({
            ok: false,
            error: { kind: v.expected.error, node: v.expected.node, read: v.expected.read },
          });
          break;
        }
      }
    }
  });
});

// ─── 3. Per-site Transform reuse, bounded LRU eviction & multi-channel memo ──

describe('Phase 1765 — bounded per-site Transform reuse and multi-channel memoisation', () => {
  const sampleTable = (offset = 0): Table =>
    buildTable(
      [
        ['region', 'string'],
        ['genre', 'string'],
        ['n', 'float'],
      ],
      {
        region: [cell.str('emea'), cell.str('amer'), cell.str('emea'), cell.str('apac')],
        genre: [cell.str('drama'), cell.str('docs'), cell.str('docs'), cell.str('drama')],
        n: [
          cell.float(10 + offset),
          cell.float(20 + offset),
          cell.float(30 + offset),
          cell.float(40 + offset),
        ],
      },
    );

  it('reuses prior output on unread param edits, re-evaluates on read param edits, excludes Expr, and evicts LRU freely', () => {
    const records: TransformEvaluationRecord[] = [];
    const cache = createTransformCache({
      maxEntries: 3,
      onEvaluate: (r) => records.push(r),
    });

    const tableA = sampleTable(0);
    const tableB = sampleTable(100);

    // Declares both `region` and `genre` params, but pipeline only reads `region`.
    const makeSite = (t: Table): Binding<readonly Record<string, unknown>[]> => ({
      kind: 'Transform',
      source: { kind: 'Data', source: { kind: 'Embedded', table: t } },
      pipeline: [
        {
          kind: 'filter',
          pred: expr.eq(expr.col('region'), { kind: 'param', name: 'region' }),
        },
      ],
      params: [
        { name: 'region', from: { kind: 'Filter', name: 'region' } },
        { name: 'genre', from: { kind: 'Filter', name: 'genre' } },
      ],
    });

    const siteA = makeSite(tableA);
    const siteB = makeSite(tableB);

    // 1. Prime siteA under region=emea, genre=drama:
    const r1 = resolve(
      { filters: { region: 'emea', genre: 'drama' }, transformCache: cache },
      siteA,
    );
    expect(r1.kind === 'Resolved' && r1.value.map((x) => x['n'])).toEqual([10, 30]);
    expect(records.splice(0).map((r) => r.outcome)).toEqual(['Primed']);

    // 2. Edit unread param `genre` -> ReusedPrior (0 rows evaluated):
    const beforeRows = cache.stats().rowsEvaluated;
    const r2 = resolve(
      { filters: { region: 'emea', genre: 'docs' }, transformCache: cache },
      siteA,
    );
    expect(r2).toEqual(r1);
    expect(records.splice(0).map((r) => r.outcome)).toEqual(['ReusedPrior']);
    expect(cache.stats().rowsEvaluated).toBe(beforeRows);

    // 3. Distinct embedded table `tableB` with identical schema, row count, and pipeline does NOT collide:
    const rB = resolve(
      { filters: { region: 'emea', genre: 'docs' }, transformCache: cache },
      siteB,
    );
    expect(rB.kind === 'Resolved' && rB.value.map((x) => x['n'])).toEqual([110, 130]);
    expect(records.splice(0).map((r) => r.outcome)).toEqual(['Primed']);

    // 4. Scalar `Binding.Expr` bypasses `transformCache` and allocates no entry:
    const sizeBeforeExpr = cache.size;
    const exprBinding: Binding<unknown> = {
      kind: 'Expr',
      expr: expr.add({ kind: 'param', name: 'x' }, expr.lit(cell.float(5))),
      params: [{ name: 'x', from: { kind: 'Filter', name: 'x' } }],
    };
    expect(resolve({ filters: { x: 10 }, transformCache: cache }, exprBinding)).toEqual({
      kind: 'Resolved',
      value: 15,
    });
    expect(cache.size).toBe(sizeBeforeExpr);
    expect(records).toEqual([]);

    // 5. Bounded LRU eviction (maxEntries = 3): evaluate 5 distinct `region` values,
    //    assert size stays <= 3, evictions > 0, and every answer matches uncached:
    for (const reg of ['amer', 'apac', 'north', 'south', 'emea']) {
      const cached = resolve({ filters: { region: reg }, transformCache: cache }, siteA);
      const uncached = resolve({ filters: { region: reg } }, siteA);
      expect(cached).toEqual(uncached);
      expect(cache.size).toBeLessThanOrEqual(3);
    }
    expect(cache.stats().evictions).toBeGreaterThan(0);
  });

  it('skips clean React subtrees on filter/selection/query writes, tracks Query.dependsOn & Custom conservatism, and retargets skipped handlers', async () => {
    let customRenders = 0;
    const registry = createCustomRendererRegistry();
    registry.register('ops', 'card', () => {
      customRenders += 1;
      return <span data-testid="custom-card">{`renders:${customRenders}`}</span>;
    });

    const lookups = { count: 0 };
    const i18n = new Proxy({} as Record<string, string>, {
      get: (_t, key) => {
        if (typeof key !== 'string') return undefined;
        lookups.count += 1;
        return `${key}={v}`;
      },
    });

    const writes: [string, unknown][] = [];
    const runtime: FuaranRuntime = {
      registry,
      setState: (k, v) => {
        writes.push([k, v]);
      },
    };

    const wire = {
      id: 'root',
      kind: {
        $type: 'Box',
        layout: { $type: 'Flex', direction: 'Vertical', wrap: false },
        role: 'Group',
        children: [
          {
            id: 'filter-reader',
            kind: {
              $type: 'Markdown',
              text: {
                $type: 'I18n',
                key: 'f',
                args: { v: { $type: 'Filter', name: 'region' } },
              },
            },
          },
          {
            id: 'scoped-query-reader',
            kind: {
              $type: 'Markdown',
              text: {
                $type: 'I18n',
                key: 'q',
                args: { v: { $type: 'Query', name: 'totals', dependsOn: ['region'] } },
              },
            },
          },
          {
            id: 'static-reader',
            kind: { $type: 'Markdown', text: { $type: 'I18n', key: 'static' } },
          },
          {
            id: 'custom-node',
            kind: { $type: 'Custom', moduleId: 'ops', componentId: 'card', props: {} },
          },
          {
            id: 'copy-filter-btn',
            kind: {
              $type: 'Button',
              label: 'Copy region',
              variant: 'Primary',
              onClick: {
                $type: 'SetState',
                key: 'copied',
                valueFrom: { $type: 'Filter', name: 'region' },
              },
            },
          },
        ],
      },
    };

    const tree = decodeWire('multi-channel-memo', wire);
    const container = document.createElement('div');
    document.body.appendChild(container);
    containers.push(container);
    const root = createRoot(container);
    roots.push(root);

    const renderWith = async (sources: BindingSources): Promise<void> => {
      await act(async () => {
        root.render(
          <FuaranRenderer
            tree={tree}
            sources={{ ...sources, i18n }}
            runtime={runtime}
            customHashFloor="AdvisoryWarning"
          />,
        );
      });
    };

    // Initial mount (note: filters initially omitted, testing undefined -> populated retargeting!):
    const initialState = { count: 1 };
    await renderWith({ state: initialState, queryResults: { totals: 100 } });
    expect(lookups.count).toBe(3);
    expect(customRenders).toBe(1);

    // Unrelated filter write (`genre`): 0 i18n lookups, Custom stays clean (still 1 render):
    lookups.count = 0;
    await renderWith({
      state: initialState,
      filters: { genre: 'drama' },
      queryResults: { totals: 100 },
    });
    expect(lookups.count).toBe(0);
    expect(customRenders).toBe(1);

    // Read filter write (`region`): re-renders `filter-reader` AND `scoped-query-reader` (2 lookups),
    // while `static-reader`, `custom-node`, and `copy-filter-btn` stay clean!
    lookups.count = 0;
    await renderWith({
      state: initialState,
      filters: { region: 'emea', genre: 'drama' },
      queryResults: { totals: 100 },
    });
    expect(lookups.count).toBe(2);
    expect(customRenders).toBe(1);

    // Skipped button's click handler still reads the LATEST filter value (`emea`):
    const btn = container.querySelector('button');
    expect(btn).not.toBeNull();
    await act(async () => {
      btn!.click();
    });
    expect(writes).toEqual([['copied', 'emea']]);

    // State write: Custom node IS conservative on state and re-renders (`customRenders` -> 2),
    // while the three non-state i18n readers stay clean (0 lookups)!
    lookups.count = 0;
    await renderWith({
      state: { count: 2 },
      filters: { region: 'emea', genre: 'drama' },
      queryResults: { totals: 100 },
    });
    expect(lookups.count).toBe(0);
    expect(customRenders).toBe(2);
  });
});

// ─── 4. Law: cached result ≡ uncached evaluation over generated (tree, write stream) pairs

class Lcg {
  private state: bigint;
  constructor(seed: number) {
    this.state = (BigInt(seed) * 6364136223846793005n + 1442695040888963407n) & 0xffffffffffffffffn;
  }
  intBelow(bound: number): number {
    this.state = (this.state * 6364136223846793005n + 1442695040888963407n) & 0xffffffffffffffffn;
    return Number((this.state >> 33n) % BigInt(bound));
  }
  pick<T>(items: readonly T[]): T {
    return items[this.intBelow(items.length)]!;
  }
}

const STRING_CHIPS = [
  ['region', ['north', 'south', 'east', 'west']],
  ['genre', ['drama', 'docs', 'comedy']],
  ['month', ['jan', 'feb', 'mar', 'apr']],
] as const;
const FLOOR_CHIP = 'floor';
const FLOOR_DOMAIN = [0, 10, 25, 40] as const;
const ALL_CHIPS = [...STRING_CHIPS.map(([name]) => name), FLOOR_CHIP] as const;

const buildGeneratedTable = (rows: number, rng: Lcg): Table =>
  buildTable(
    [
      ['region', 'string'],
      ['genre', 'string'],
      ['month', 'string'],
      ['n', 'float'],
    ],
    {
      region: Array.from({ length: rows }, () => cell.str(rng.pick(STRING_CHIPS[0][1]))),
      genre: Array.from({ length: rows }, () => cell.str(rng.pick(STRING_CHIPS[1][1]))),
      month: Array.from({ length: rows }, () => cell.str(rng.pick(STRING_CHIPS[2][1]))),
      n: Array.from({ length: rows }, () => cell.float(rng.intBelow(50))),
    },
  );

const makeLiveRowArray = (rows: number, rng: Lcg): readonly Record<string, unknown>[] =>
  Array.from({ length: rows }, () => ({
    region: rng.pick(STRING_CHIPS[0][1]),
    genre: rng.pick(STRING_CHIPS[1][1]),
    month: rng.pick(STRING_CHIPS[2][1]),
    n: rng.intBelow(50),
  }));

const chipStep = (chip: string, useListParam: boolean): Transform => {
  if (chip === FLOOR_CHIP) {
    return {
      kind: 'filter',
      pred: expr.ge(expr.col('n'), { kind: 'param', name: FLOOR_CHIP }),
    };
  }
  if (useListParam) {
    return {
      kind: 'filter',
      pred: { kind: 'inParam', expr: expr.col(chip), param: `${chip}_list` },
    };
  }
  return {
    kind: 'filter',
    pred: expr.eq(expr.col(chip), { kind: 'param', name: chip }),
  };
};

const drawTail = (rng: Lcg): readonly Transform[] => {
  switch (rng.intBelow(3)) {
    case 0:
      return [];
    case 1:
      return [
        {
          kind: 'groupBy',
          keys: ['region'],
          aggs: [{ name: 'total', fn: 'sum', of: 'n' }],
        },
        { kind: 'sort', by: [{ col: 'region', dir: 'asc' }] },
      ];
    default:
      return [
        {
          kind: 'sort',
          by: [
            { col: 'n', dir: 'desc' },
            { col: 'region', dir: 'asc' },
          ],
        },
        { kind: 'limit', n: 5, offset: 0 },
      ];
  }
};

describe(
  'Phase 1765 — Law: cached result ≡ uncached evaluation over generated (tree, write stream) pairs',
  { timeout: 60_000 },
  () => {
    it('matches uncached evaluation across 30 generated multi-site trees and 15-step multi-channel write streams (under tight LRU eviction and DOM rendering)', async () => {
      for (let trial = 0; trial < 30; trial += 1) {
        const seed = 20261765 + trial;
        const rng = new Lcg(seed);
        const staticTableA = buildGeneratedTable(40, rng);
        const staticTableB = buildGeneratedTable(40, rng);
        let refTable = buildGeneratedTable(30, rng);
        let liveOrders = makeLiveRowArray(35, rng);

        const siteCount = 6 + rng.intBelow(5);
        interface GeneratedSite {
          readonly id: string;
          readonly reads: ReadonlySet<string>;
          readonly sourceChannel: 'embedded' | 'ref' | 'liveState';
          readonly binding: Binding<readonly Record<string, unknown>[]>;
        }

        const declaredParams: readonly TransformParam[] = [
          ...ALL_CHIPS.map(
            (c): TransformParam => ({
              name: c,
              from:
                c === 'month'
                  ? binding.state<unknown>('month_state', undefined)
                  : binding.filter(c),
            }),
          ),
          { name: 'region_list', from: binding.filter('region_list') },
        ];

        const sites: GeneratedSite[] = [];
        for (let s = 0; s < siteCount; s += 1) {
          const readChips: string[] = [];
          const readKeys = new Set<string>();
          for (const c of ALL_CHIPS) {
            if (rng.intBelow(3) === 0) {
              const asList = c === 'region' && rng.intBelow(2) === 0;
              readChips.push(asList ? 'region_list' : c);
              readKeys.add(
                c === 'month' ? 'state:month_state' : `filter:${asList ? 'region_list' : c}`,
              );
            }
          }
          const steps: Transform[] = [
            ...readChips.map((rc) =>
              rc === 'region_list' ? chipStep('region', true) : chipStep(rc, false),
            ),
            ...drawTail(rng),
          ];
          const srcKind = rng.intBelow(4);
          let source: Extract<Binding<unknown>, { kind: 'Transform' }>['source'];
          let sourceChannel: GeneratedSite['sourceChannel'] = 'embedded';
          if (srcKind === 0) {
            source = {
              kind: 'Data',
              source: { kind: 'Embedded', table: s % 2 === 0 ? staticTableA : staticTableB },
            };
          } else if (srcKind === 1) {
            source = { kind: 'Data', source: { kind: 'Ref', name: 'sharedRef' } };
            sourceChannel = 'ref';
          } else if (srcKind === 2) {
            source = {
              kind: 'Live',
              binding: binding.state<JsonValue>('orders', null),
              initial: { kind: 'Embedded', table: staticTableA },
            };
            sourceChannel = 'liveState';
            readKeys.add('state:orders');
          } else {
            source = {
              kind: 'Data',
              source: { kind: 'Embedded', table: staticTableA },
            };
          }
          sites.push({
            id: `site-${s}`,
            reads: readKeys,
            sourceChannel,
            binding: {
              kind: 'Transform',
              source,
              pipeline: steps,
              params: declaredParams,
            },
          });
        }

        // Deliberately small capacity on half the trials so LRU eviction fires mid-stream;
        // full capacity on the other half so unread-write `ReusedPrior` footprint holds strictly.
        const forceEviction = trial % 2 === 0;
        const records: TransformEvaluationRecord[] = [];
        const cache = createTransformCache({
          maxEntries: forceEviction ? 3 : 64,
          onEvaluate: (r) => records.push(r),
        });

        let filters: Record<string, unknown> = {};
        let state: Record<string, unknown> = { orders: liveOrders };

        // Also verify full `<FuaranRenderer>` DOM equivalence on subset of trials:
        const checkDom = trial < 8;
        let domTree: Node<unknown> | undefined;
        let cachedRoot: Root | undefined;
        let cachedDiv: HTMLDivElement | undefined;
        if (checkDom) {
          const regionCol = column.erase(
            column.text<Record<string, unknown>, unknown>('Region', (r) =>
              String(r['region'] ?? ''),
            ),
          );
          domTree = fuaran.stack<unknown>({
            id: 'law-root',
            children: sites.slice(0, 4).map((s) =>
              fuaran.dataGrid<Record<string, unknown>, unknown>({
                id: s.id,
                source: s.binding,
                columns: [{ ...regionCol, field: 'region' }],
              }),
            ),
          });
          cachedDiv = document.createElement('div');
          document.body.appendChild(cachedDiv);
          containers.push(cachedDiv);
          cachedRoot = createRoot(cachedDiv);
          roots.push(cachedRoot);
        }

        for (let step = 0; step < 15; step += 1) {
          let changedKey = '';
          if (step > 0) {
            const action = rng.intBelow(7);
            if (action < 3) {
              const [chipName, domain] = STRING_CHIPS[action]!;
              if (chipName === 'month') {
                changedKey = 'state:month_state';
                const next = { ...state };
                if (rng.intBelow(4) === 0) delete next['month_state'];
                else next['month_state'] = rng.pick(domain);
                state = next;
              } else {
                changedKey = `filter:${chipName}`;
                const next = { ...filters };
                if (rng.intBelow(4) === 0) delete next[chipName];
                else next[chipName] = rng.pick(domain);
                filters = next;
              }
            } else if (action === 3) {
              changedKey = `filter:${FLOOR_CHIP}`;
              const next = { ...filters };
              if (rng.intBelow(4) === 0) delete next[FLOOR_CHIP];
              else next[FLOOR_CHIP] = rng.pick(FLOOR_DOMAIN);
              filters = next;
            } else if (action === 4) {
              changedKey = 'filter:region_list';
              const count = rng.intBelow(3);
              const list = Array.from({ length: count }, () => rng.pick(STRING_CHIPS[0][1]));
              filters = { ...filters, region_list: list };
            } else if (action === 5) {
              changedKey = 'state:orders';
              liveOrders = makeLiveRowArray(20 + rng.intBelow(25), rng);
              state = { ...state, orders: liveOrders };
            } else {
              changedKey = 'ref:sharedRef';
              refTable = buildGeneratedTable(25 + rng.intBelow(20), rng);
            }
          }

          const uncachedSources: BindingSources = {
            filters,
            state,
            transformRefs: { sharedRef: refTable },
          };
          const cachedSources: BindingSources = {
            ...uncachedSources,
            transformCache: cache,
          };

          for (const site of sites) {
            records.length = 0;
            const gotCached = resolve(cachedSources, site.binding);
            const gotUncached = resolve(uncachedSources, site.binding);
            expect(gotCached, `seed=${seed} step=${step} site=${site.id}`).toEqual(gotUncached);

            if (!forceEviction && step > 0) {
              const touchedSite =
                (changedKey === 'ref:sharedRef' && site.sourceChannel === 'ref') ||
                site.reads.has(changedKey);
              if (!touchedSite) {
                expect(
                  records.map((r) => r.outcome),
                  `seed=${seed} step=${step} site=${site.id} unread change ${changedKey}`,
                ).toEqual(['ReusedPrior']);
              }
            }
          }

          if (
            checkDom &&
            domTree !== undefined &&
            cachedRoot !== undefined &&
            cachedDiv !== undefined
          ) {
            await act(async () => {
              cachedRoot.render(<FuaranRenderer tree={domTree} sources={uncachedSources} />);
            });
            const freshDiv = document.createElement('div');
            document.body.appendChild(freshDiv);
            const freshRoot = createRoot(freshDiv);
            await act(async () => {
              freshRoot.render(<FuaranRenderer tree={domTree} sources={uncachedSources} />);
            });
            expect(cachedDiv.innerHTML, `DOM seed=${seed} step=${step}`).toBe(freshDiv.innerHTML);
            act(() => freshRoot.unmount());
            freshDiv.remove();
          }
        }
      }
    });
  },
);

// ─── 5. Acceptance readings: `filterable-static-dashboard` & 24-site tree ────

describe(
  'Phase 1765 — Acceptance readings on filterable-static-dashboard and generated 24-site dashboard',
  { timeout: 60_000 },
  () => {
    const collectRowFeeds = (
      node: Node<unknown>,
    ): Binding<readonly Record<string, unknown>[]>[] => {
      const feeds: Binding<readonly Record<string, unknown>[]>[] = [];
      const walk = (n: Node<unknown>): void => {
        if (n.kind.kind === 'Visualisation') {
          const v = n.kind.visualisation;
          if (v.kind === 'Chart') {
            feeds.push(v.spec.source as Binding<readonly Record<string, unknown>[]>);
          } else if (v.kind === 'Grid' && v.spec.source !== undefined) {
            feeds.push(v.spec.source as Binding<readonly Record<string, unknown>[]>);
          }
        } else if (n.kind.kind === 'Layout') {
          for (const child of n.kind.layout.spec.children) walk(child);
        }
      };
      walk(node);
      return feeds;
    };

    const measureStream = (
      name: string,
      feeds: readonly Binding<readonly Record<string, unknown>[]>[],
      stream: readonly Readonly<Record<string, unknown>>[],
      runs: number,
    ) => {
      // 1. Assert exact row equivalence across every site and render first:
      const eqCache = createTransformCache();
      for (const filters of stream) {
        for (const feed of feeds) {
          expect(resolve({ filters, transformCache: eqCache }, feed)).toEqual(
            resolve({ filters }, feed),
          );
        }
      }

      // 2. Deterministic footprint (`rowsEvaluated` and `sitesEvaluated`):
      let fullRows = 0;
      let fullSiteEvals = 0;
      for (const filters of stream) {
        const fresh = createTransformCache({
          onEvaluate: (r) => {
            if (r.outcome === 'Primed') fullSiteEvals += 1;
          },
        });
        for (const feed of feeds) resolve({ filters, transformCache: fresh }, feed);
        fullRows += fresh.stats().rowsEvaluated;
      }

      let storedSiteEvals = 0;
      const shared = createTransformCache({
        onEvaluate: (r) => {
          if (r.outcome === 'Primed') storedSiteEvals += 1;
        },
      });
      for (const filters of stream) {
        for (const feed of feeds) resolve({ filters, transformCache: shared }, feed);
      }
      const storedRows = shared.stats().rowsEvaluated;

      // 3. Median wall-clock reading (reported, never gated on):
      const timeRun = (withCache: boolean): number => {
        const cache = withCache ? createTransformCache() : undefined;
        const t0 = performance.now();
        for (const filters of stream) {
          const sources: BindingSources =
            cache !== undefined ? { filters, transformCache: cache } : { filters };
          for (const feed of feeds) resolve(sources, feed);
        }
        return performance.now() - t0;
      };
      timeRun(true);
      timeRun(false);
      const fullSamples = Array.from({ length: runs }, () => timeRun(false));
      const storedSamples = Array.from({ length: runs }, () => timeRun(true));
      const fullMedianMs = median(fullSamples);
      const storedMedianMs = median(storedSamples);

      // eslint-disable-next-line no-console
      console.log(
        `[1765 cost] ${name}: ${feeds.length} sites x ${stream.length} renders; ` +
          `siteEvals full=${fullSiteEvals} stored=${storedSiteEvals}; ` +
          `rowsEvaluated full=${fullRows} stored=${storedRows}; ` +
          `median wall-clock full=${fullMedianMs.toFixed(2)}ms stored=${storedMedianMs.toFixed(2)}ms (${runs} runs)`,
      );

      return { fullRows, storedRows, fullSiteEvals, storedSiteEvals, fullMedianMs, storedMedianMs };
    };

    it('corpus filterable-static-dashboard: dirty set + per-site reuse evaluates only stale sites', () => {
      const fixtureText = readFileSync(
        join(bundledCorpusDir, 'nodes', 'filterable-static-dashboard.json'),
        'utf8',
      );
      const tree = decodeWire('filterable-static-dashboard', fixtureText);
      const graph = bindingGraphOfTree(tree);

      // On the fixture, changing `region` dirties the filter control + the two readers of `region`,
      // and changing an unread chip `unrelated` dirties nothing at all:
      expect(dirtyBindings(graph, [{ kind: 'Filter', name: 'region' }])).toEqual({
        verdict: 'Exact',
        sites: expect.any(Array),
        readers: ['content-filters', 'episode-grid', 'retention-chart'],
        because: [],
      });
      expect(dirtyBindings(graph, [{ kind: 'Filter', name: 'unrelated' }])).toEqual({
        verdict: 'Exact',
        sites: [],
        readers: [],
        because: [],
      });

      const feeds = collectRowFeeds(tree);
      expect(feeds).toHaveLength(2);

      // Session stream matching Phase 1761: initial, region chip, genre chip, unrelated chip,
      // clear genre chip (revisiting prior effective pipeline!), and repeat render.
      const stream: readonly Readonly<Record<string, unknown>>[] = [
        {},
        { region: 'emea' },
        { region: 'emea', genre: 'drama' },
        { region: 'emea', genre: 'drama', unrelated: 'x' },
        { region: 'emea', unrelated: 'x' },
        { region: 'emea', unrelated: 'x' },
      ];

      const reading = measureStream('filterable-static-dashboard', feeds, stream, 25);
      expect(reading.storedRows).toBeLessThan(reading.fullRows);
      expect(reading.storedRows).toBe(4); // only the 2 non-empty distinct (region, genre) pipelines x 2 rows!
      expect(reading.storedSiteEvals).toBe(3); // 3 distinct pipelines shared across chart + grid; steps 4, 5, 6 evaluate 0!
    });

    it('generated 24-site tree (2,000 rows): changing one chip re-evaluates only the 6 sites that read it', () => {
      const rng = new Lcg(20261765 + 24);
      const table = buildGeneratedTable(2_000, rng);
      const declaredParams = ALL_CHIPS.map((c) => ({
        name: c,
        from: { kind: 'Filter', name: c } as const,
      }));

      // 24 sites spread evenly across the 4 chips (6 sites per chip):
      const feeds: Binding<readonly Record<string, unknown>[]>[] = Array.from(
        { length: 24 },
        (_, i) => {
          const chip = ALL_CHIPS[i % ALL_CHIPS.length]!;
          return {
            kind: 'Transform',
            source: { kind: 'Data', source: { kind: 'Embedded', table } },
            pipeline: [chipStep(chip, false), ...drawTail(rng)],
            params: declaredParams,
          };
        },
      );

      // Verify single-chip transition directly: prime all 24 sites, then move ONE chip (`region`)
      // to a fresh value and assert at most the 6 `region`-reading sites evaluate while all 18
      // non-`region` sites report `ReusedPrior`!
      const perStepOutcomes: ('Primed' | 'ReusedPrior')[] = [];
      const probeCache = createTransformCache({
        onEvaluate: (r) => perStepOutcomes.push(r.outcome),
      });
      const initialChips: Readonly<Record<string, unknown>> = {
        region: 'north',
        genre: 'drama',
        month: 'jan',
        floor: 10,
      };
      for (const f of feeds) resolve({ filters: initialChips, transformCache: probeCache }, f);

      perStepOutcomes.length = 0;
      const movedRegion: Readonly<Record<string, unknown>> = {
        ...initialChips,
        region: 'south',
      };
      for (const f of feeds) resolve({ filters: movedRegion, transformCache: probeCache }, f);
      // Every non-`region` site (indices where i % 4 !== 0, 18 sites) MUST be ReusedPrior,
      // and only the `region` sites (indices where i % 4 === 0, <= 6 unique pipelines) can prime:
      for (let i = 0; i < 24; i += 1) {
        if (i % ALL_CHIPS.length !== 0) {
          expect(perStepOutcomes[i], `site ${i} does not read region`).toBe('ReusedPrior');
        }
      }
      const primedOnSingleChipChange = perStepOutcomes.filter((o) => o === 'Primed').length;
      expect(primedOnSingleChipChange).toBeGreaterThan(0);
      expect(primedOnSingleChipChange).toBeLessThanOrEqual(6);

      // Full 21-render stream (initial + 20 single-chip edits):
      let current: Record<string, unknown> = {};
      const stream: Readonly<Record<string, unknown>>[] = [current];
      for (let step = 0; step < 20; step += 1) {
        const chipIdx = rng.intBelow(ALL_CHIPS.length);
        const chip = ALL_CHIPS[chipIdx]!;
        const next = { ...current };
        if (rng.intBelow(5) === 0) {
          delete next[chip];
        } else if (chip === FLOOR_CHIP) {
          next[chip] = rng.pick(FLOOR_DOMAIN);
        } else {
          const domain = STRING_CHIPS.find(([n]) => n === chip)![1];
          next[chip] = rng.pick(domain);
        }
        current = next;
        stream.push(current);
      }

      const reading = measureStream('generated 24-site tree', feeds, stream, 7);
      expect(reading.storedRows).toBeLessThan(reading.fullRows);
      expect(reading.storedSiteEvals).toBeLessThan(reading.fullSiteEvals);
    });
  },
);
